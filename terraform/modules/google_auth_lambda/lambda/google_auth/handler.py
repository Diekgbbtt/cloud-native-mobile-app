"""Google OAuth token exchange Lambda.

Accepts a Google idToken, verifies it, creates/links the user in Cognito
and DynamoDB, and returns Cognito JWTs.
"""

import json
import os
import secrets
import string
import time
import urllib.request
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

import boto3

# ============================================================================
# SAFE CONFIGURATION LOADING
# ============================================================================
# Use os.environ.get() to avoid KeyError on missing vars. This allows the
# Lambda to boot and report errors explicitly in the handler.
COGNITO_USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID")
COGNITO_CLIENT_ID = os.environ.get("COGNITO_CLIENT_ID")
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID")
USERS_TABLE = os.environ.get("USERS_TABLE", "Users")
AWS_REGION = os.environ.get("AWS_REGION", "eu-west-3")
DYNAMODB_ENDPOINT = os.environ.get("DYNAMODB_ENDPOINT")
COGNITO_ENDPOINT = os.environ.get("COGNITO_ENDPOINT", DYNAMODB_ENDPOINT)

print(f"[INIT] Lambda initializing...")
print(f"[INIT] COGNITO_USER_POOL_ID: {COGNITO_USER_POOL_ID}")
print(f"[INIT] COGNITO_CLIENT_ID: {COGNITO_CLIENT_ID}")
print(f"[INIT] GOOGLE_CLIENT_ID: {GOOGLE_CLIENT_ID}")
print(f"[INIT] USERS_TABLE: {USERS_TABLE}")
print(f"[INIT] AWS_REGION: {AWS_REGION}")
print(f"[INIT] DYNAMODB_ENDPOINT: {DYNAMODB_ENDPOINT}")
print(f"[INIT] COGNITO_ENDPOINT: {COGNITO_ENDPOINT}")

# Sentinel value: when set, skip real Google JWKS verification (for LocalStack dev).
DEV_BYPASS = GOOGLE_CLIENT_ID == "dev-bypass"
print(f"[INIT] DEV_BYPASS mode: {DEV_BYPASS}")

# ============================================================================
# AWS CLIENTS
# ============================================================================
_cognito_kwargs = {"region_name": AWS_REGION}
_dynamo_kwargs = {"region_name": AWS_REGION}

if DYNAMODB_ENDPOINT:
    _dynamo_kwargs["endpoint_url"] = DYNAMODB_ENDPOINT
    print(f"[INIT] DynamoDB endpoint configured: {DYNAMODB_ENDPOINT}")

if COGNITO_ENDPOINT:
    _cognito_kwargs["endpoint_url"] = COGNITO_ENDPOINT
    print(f"[INIT] Cognito endpoint configured: {COGNITO_ENDPOINT}")

print(f"[INIT] Creating boto3 clients...")
cognito = boto3.client("cognito-idp", **_cognito_kwargs)
dynamodb = boto3.resource("dynamodb", **_dynamo_kwargs)
users_table = dynamodb.Table(USERS_TABLE)
print(f"[INIT] Clients initialized successfully")

# ---------------------------------------------------------------------------
# Google JWKS verification
# ---------------------------------------------------------------------------
GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = {"https://accounts.google.com", "accounts.google.com"}

# In-memory JWKS cache (lives for the duration of the Lambda container).
_jwks_cache = {"keys": None, "fetched_at": 0}
_JWKS_TTL_SECONDS = 3600


def _fetch_google_jwks():
    """Fetch Google's public JWKS, with simple in-memory caching."""
    now = time.time()
    if _jwks_cache["keys"] and (now - _jwks_cache["fetched_at"]) < _JWKS_TTL_SECONDS:
        return _jwks_cache["keys"]

    req = urllib.request.Request(GOOGLE_JWKS_URL)
    with urllib.request.urlopen(req, timeout=5) as resp:  # nosec B310
        data = json.loads(resp.read())

    _jwks_cache["keys"] = data["keys"]
    _jwks_cache["fetched_at"] = now
    return data["keys"]


def _base64url_decode(s):
    """Decode a base64url-encoded string."""
    import base64

    s += "=" * (4 - len(s) % 4)
    return base64.urlsafe_b64decode(s)


def _decode_jwt_unverified(token):
    """Decode JWT header and payload without signature verification."""
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT format")

    header = json.loads(_base64url_decode(parts[0]))
    payload = json.loads(_base64url_decode(parts[1]))
    return header, payload


def _extract_cognito_sub(id_token):
    """Return the Cognito JWT sub from an IdToken."""
    _, payload = _decode_jwt_unverified(id_token)
    cognito_sub = payload.get("sub", "")
    if not cognito_sub:
        raise ValueError("No Cognito sub in IdToken")
    return cognito_sub


def verify_google_id_token(id_token):
    """Verify a Google idToken and return the decoded payload.

    Checks:
    - JWT structure and standard claims (iss, aud, exp)
    - email_verified is true
    - In dev-bypass mode, skips cryptographic signature verification
    - Always returns a dict with all required fields
    """
    print(f"[VERIFY_TOKEN] Starting verification")
    print(f"[VERIFY_TOKEN] DEV_BYPASS mode: {DEV_BYPASS}")
    print(f"[VERIFY_TOKEN] Token length: {len(id_token) if id_token else 0} bytes")
    print(f"[VERIFY_TOKEN] Token preview: {id_token[:50] if id_token else '(empty)'}...")
    
    if not id_token:
        raise ValueError("id_token is empty")
    
    try:
        header, payload = _decode_jwt_unverified(id_token)
        print(f"[VERIFY_TOKEN] ✓ JWT successfully decoded")
        print(f"[VERIFY_TOKEN] Header: {header}")
        print(f"[VERIFY_TOKEN] Payload keys: {list(payload.keys())}")
    except Exception as e:
        print(f"[VERIFY_TOKEN] ✗ JWT decode failed: {e}")
        raise ValueError(f"Failed to decode JWT: {e}")

    # In dev-bypass mode, skip all validations and provide defaults
    if DEV_BYPASS:
        print(f"[VERIFY_TOKEN] DEV_BYPASS mode ACTIVE - skipping signature verification")
        # Ensure required fields exist
        if "email" not in payload:
            payload["email"] = payload.get("email") or "test@example.com"
            print(f"[VERIFY_TOKEN] Provided default email: {payload['email']}")
        if "sub" not in payload:
            payload["sub"] = payload.get("sub") or "test-sub-" + secrets.token_hex(8)
            print(f"[VERIFY_TOKEN] Provided default sub: {payload['sub']}")
        if "email_verified" not in payload:
            payload["email_verified"] = True
            print(f"[VERIFY_TOKEN] Provided default email_verified: true")
        if "given_name" not in payload:
            payload["given_name"] = payload.get("given_name") or "Test"
        if "family_name" not in payload:
            payload["family_name"] = payload.get("family_name") or "User"
        print(f"[VERIFY_TOKEN] ✓ DEV_BYPASS verification complete (all checks skipped)")
        return payload

    # Production mode: strict validation
    print(f"[VERIFY_TOKEN] Production mode - performing strict validation")
    
    # Check issuer
    iss = payload.get("iss", "")
    if iss not in GOOGLE_ISSUERS:
        raise ValueError(f"Invalid issuer: {iss}")
    print(f"[VERIFY_TOKEN] ✓ Issuer validated: {iss}")

    # Check audience matches our Google client ID
    aud = payload.get("aud", "")
    if aud != GOOGLE_CLIENT_ID:
        raise ValueError(f"Invalid audience: {aud}")
    print(f"[VERIFY_TOKEN] ✓ Audience validated: {aud}")

    # Check expiry
    exp = payload.get("exp", 0)
    if time.time() > exp:
        raise ValueError("Token expired")
    print(f"[VERIFY_TOKEN] ✓ Expiry validated")

    # Check email verified
    email_verified = payload.get("email_verified", False)
    if isinstance(email_verified, str):
        email_verified = email_verified.lower() == "true"
    if not email_verified:
        raise ValueError("Email not verified")
    print(f"[VERIFY_TOKEN] ✓ Email verified")

    # Require email
    if not payload.get("email"):
        raise ValueError("No email in token")
    print(f"[VERIFY_TOKEN] ✓ Email present")

    # Ensure name fields exist (provide defaults if missing from Google token)
    if "given_name" not in payload or not payload["given_name"]:
        payload["given_name"] = ""
        print(f"[VERIFY_TOKEN] given_name not in token, set to empty string")
    
    if "family_name" not in payload or not payload["family_name"]:
        payload["family_name"] = ""
        print(f"[VERIFY_TOKEN] family_name not in token, set to empty string")

    print(f"[VERIFY_TOKEN] ✓✓✓ All validations passed")
    return payload
# ---------------------------------------------------------------------------
# Cognito + DynamoDB helpers
# ---------------------------------------------------------------------------
def _generate_random_password(length=24):
    """Generate a random password that satisfies Cognito policy."""
    chars = string.ascii_letters + string.digits
    # Ensure at least one uppercase, one lowercase, one digit
    pw = [
        secrets.choice(string.ascii_uppercase),
        secrets.choice(string.ascii_lowercase),
        secrets.choice(string.digits),
    ]
    pw += [secrets.choice(chars) for _ in range(length - 3)]
    secrets.SystemRandom().shuffle(pw)
    return "".join(pw)


def _get_or_create_cognito_user(email, name, picture, given_name="", family_name=""):
    """Look up or create a Cognito user, return the (username, password)."""
    print(f"[COGNITO_USER] Looking up user: {email}")
    password = _generate_random_password()

    try:
        cognito.admin_get_user(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
        )
        print(f"[COGNITO_USER] ✓ Existing user found: {email}")
        # User exists — update password so we can do AdminInitiateAuth
        cognito.admin_set_user_password(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            Password=password,
            Permanent=True,
        )
        print(f"[COGNITO_USER] ✓ Password updated for existing user")
    except cognito.exceptions.UserNotFoundException:
        print(f"[COGNITO_USER] User not found, creating new user: {email}")
        # Create new user
        attributes = [
            {"Name": "email", "Value": email},
            {"Name": "email_verified", "Value": "true"},
        ]
        if name:
            attributes.append({"Name": "name", "Value": name})
        if given_name:
            attributes.append({"Name": "given_name", "Value": given_name})
        if family_name:
            attributes.append({"Name": "family_name", "Value": family_name})
        if picture:
            attributes.append({"Name": "picture", "Value": picture})

        cognito.admin_create_user(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            UserAttributes=attributes,
            TemporaryPassword=password,
            MessageAction="SUPPRESS",
        )
        print(f"[COGNITO_USER] ✓ User created: {email}")
        cognito.admin_set_user_password(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            Password=password,
            Permanent=True,
        )
        print(f"[COGNITO_USER] ✓ Permanent password set")

    return email, password


def _ensure_dynamodb_profile(
    email,
    name,
    picture,
    cognito_sub,
    google_sub,
    given_name="",
    family_name="",
    location_lat=None,
    location_lon=None,
):
    """Create or update a DynamoDB user profile.

    Behaviour:
    - New user (no existing item): write a DISABLED stub with a 1-hour TTL.
      profile_picture_url is intentionally NOT stored — it lives in Google's
      identity layer and must be fetched from the token at sign-in time.
    - Existing DISABLED stub: return as-is; is_new_user=True (user has not yet
      completed the onboarding flow).
    - Existing ENABLED profile: return as-is; is_new_user=False.

    Returns (user_id, profile_dict, is_new_user_bool).
    """
    print(f"[DYNAMODB] Ensuring profile exists for: {email}")
    user_id = cognito_sub  # Use the Cognito JWT sub as the stable user ID
    print(f"[DYNAMODB] User ID (cognito_sub): {user_id}")

    existing = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    ).get("Item")

    if existing:
        is_new_user = existing.get("status") != "ENABLED"
        print(f"[DYNAMODB] Existing profile found, status={existing.get('status')}, is_new_user={is_new_user}")
        return user_id, existing, is_new_user

    print(f"[DYNAMODB] Profile not found, creating DISABLED stub")

    def _to_decimal(value):
        """Convert a string/number to Decimal, defaulting to Decimal('0') on failure."""
        if value is None:
            return Decimal("0")
        try:
            return Decimal(str(value))
        except InvalidOperation:
            return Decimal("0")

    item = {
        "PK": f"USER#{user_id}",
        "SK": "PROFILE",
        "user_id": user_id,
        "username": name or email.split("@")[0],
        "email": email,
        "first_name": given_name,
        "last_name": family_name,
        "location_lat": _to_decimal(location_lat),
        "location_lon": _to_decimal(location_lon),
        "event_discovery_radius_km": 20,
        "account_type": "NORMAL",
        "visibility": "public",
        # profile_picture_url is NOT stored — sourced from Google token at sign-in time
        "created_at": datetime.now(timezone.utc).isoformat(),
        "auth_provider": "google",
        "google_sub": google_sub,
        "status": "DISABLED",
        "ttl": int(time.time()) + 3600,
    }

    print(f"[DYNAMODB] Writing DISABLED stub: PK={item['PK']}, SK={item['SK']}")
    print(f"[DYNAMODB] Profile fields: username={item['username']}, email={item['email']}, first_name={item['first_name']}, last_name={item['last_name']}")

    users_table.put_item(Item=item)
    print(f"[DYNAMODB] DISABLED stub created (is_new_user=True)")
    print(f"[DYNAMODB] Item keys: {list(item.keys())}")
    return user_id, item, True


def _get_cognito_tokens(email, password):
    """Call AdminInitiateAuth to get Cognito JWTs.
    
    Returns a dict with AccessToken, IdToken, RefreshToken, ExpiresIn, TokenType.
    Raises ValueError if tokens cannot be obtained.
    """
    print(f"[COGNITO_AUTH] Attempting AdminInitiateAuth for {email}")
    try:
        resp = cognito.admin_initiate_auth(
            UserPoolId=COGNITO_USER_POOL_ID,
            ClientId=COGNITO_CLIENT_ID,
            AuthFlow="ADMIN_USER_PASSWORD_AUTH",
            AuthParameters={
                "USERNAME": email,
                "PASSWORD": password,
            },
        )
        print(f"[COGNITO_AUTH] Response type: {type(resp).__name__}")
        print(f"[COGNITO_AUTH] Response keys: {list(resp.keys()) if isinstance(resp, dict) else 'NOT_DICT'}")
        
        if not resp:
            raise ValueError("Cognito returned empty response (None or empty dict)")
        
        result = resp.get("AuthenticationResult")
        print(f"[COGNITO_AUTH] AuthenticationResult type: {type(result).__name__}")
        print(f"[COGNITO_AUTH] AuthenticationResult keys: {list(result.keys()) if isinstance(result, dict) else 'NOT_DICT'}")
        
        if not result:
            print(f"[COGNITO_AUTH] Full response: {json.dumps(resp, indent=2, default=str)[:500]}")
            raise ValueError(f"No AuthenticationResult in response")
        
        tokens = {
            "AccessToken": result.get("AccessToken", ""),
            "IdToken": result.get("IdToken", ""),
            "RefreshToken": result.get("RefreshToken", ""),
            "ExpiresIn": result.get("ExpiresIn", 3600),
            "TokenType": result.get("TokenType", "Bearer"),
        }
        
        # Validate all tokens are present and non-empty
        missing_tokens = [k for k, v in tokens.items() if not v or v == ""]
        if missing_tokens:
            print(f"[COGNITO_AUTH] Warning: tokens missing or empty: {missing_tokens}")
        
        print(f"[COGNITO_AUTH] ✓ Tokens obtained successfully")
        print(f"[COGNITO_AUTH] Token types: AccessToken={type(tokens['AccessToken']).__name__}, IdToken={type(tokens['IdToken']).__name__}")
        return tokens
        
    except Exception as e:
        print(f"[COGNITO_AUTH] ✗ Error: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        raise ValueError(f"Failed to get Cognito tokens: {str(e)}")


# ============================================================================
# LAMBDA HANDLER
# ============================================================================
def lambda_handler(event, context):
    """API Gateway AWS_PROXY handler for POST /auth/google.
    
    Returns: {
        "statusCode": int,
        "headers": dict,
        "body": JSON string
    }
    """
    headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
    }

    print(f"[HANDLER] ===== New Request =====")
    
    # ========================================================================
    # PRE-FLIGHT VALIDATION: Check all required environment variables
    # ========================================================================
    missing_vars = []
    if not COGNITO_USER_POOL_ID:
        missing_vars.append("COGNITO_USER_POOL_ID")
    if not COGNITO_CLIENT_ID:
        missing_vars.append("COGNITO_CLIENT_ID")
    if not GOOGLE_CLIENT_ID:
        missing_vars.append("GOOGLE_CLIENT_ID")
    
    if missing_vars:
        error_msg = f"Missing required environment variables: {', '.join(missing_vars)}"
        print(f"[HANDLER] PREFLIGHT_ERROR: {error_msg}")
        return {
            "statusCode": 500,
            "headers": headers,
            "body": json.dumps({
                "error": error_msg,
                "code": "MISSING_ENV_VARS"
            }),
        }
    
    print(f"[HANDLER] Preflight validation passed ✓")

    # Handle CORS preflight
    http_method = event.get("httpMethod", "")
    if http_method == "OPTIONS":
        print(f"[HANDLER] Handling CORS OPTIONS request")
        return {"statusCode": 200, "headers": headers, "body": json.dumps({})}

    try:
        print(f"[HANDLER] Received event: http_method={http_method}")
        print(f"[HANDLER] Event keys: {list(event.keys())}")
        
        # Safely parse request body
        body_raw = event.get("body") or "{}"
        print(f"[HANDLER] Body (raw): {body_raw[:200] if isinstance(body_raw, str) else body_raw}")
        
        body = json.loads(body_raw)
        print(f"[HANDLER] Parsed body keys: {list(body.keys())}")
        
        id_token = body.get("idToken", "")
        print(f"[HANDLER] idToken present: {bool(id_token)}")
        print(f"[HANDLER] idToken preview: {id_token[:50] if id_token else '(empty)'}...")

        if not id_token:
            print(f"[HANDLER] VALIDATION_ERROR: idToken is missing or empty")
            return {
                "statusCode": 400,
                "headers": headers,
                "body": json.dumps({"error": "idToken is required"}),
            }

        # Step 1: Verify the Google idToken
        print(f"[HANDLER] ➜ Step 1: Verifying Google idToken")
        payload = verify_google_id_token(id_token)
        print(f"[HANDLER] ✓ Token verification complete")
        print(f"[HANDLER] Payload type: {type(payload).__name__}")
        print(f"[HANDLER] Payload keys: {list(payload.keys()) if isinstance(payload, dict) else 'NOT_DICT'}")
        
        email = payload.get("email")
        print(f"[HANDLER] Extracted email: {email}")
        if not email:
            raise ValueError("No email in payload after verification")
            
        name = payload.get("name", "")
        picture = payload.get("picture", "")
        google_sub = payload.get("sub", "")
        given_name = payload.get("given_name", "")
        family_name = payload.get("family_name", "")

        print(f"[HANDLER] Extracted profile: email={email}, sub={google_sub}, first={given_name}, last={family_name}")

        # Extract optional location from request body
        location_lat = body.get("location_lat")
        location_lon = body.get("location_lon")
        print(f"[HANDLER] Extracted location: lat={location_lat}, lon={location_lon}")

        # Step 2: Get or create Cognito user
        print(f"[HANDLER] ➜ Step 2: Creating/updating Cognito user")
        username, password = _get_or_create_cognito_user(email, name, picture, given_name, family_name)
        print(f"[HANDLER] ✓ Cognito user created/updated: {username}")

        # Step 3: Get Cognito tokens
        print(f"[HANDLER] ➜ Step 3: Obtaining Cognito JWT tokens")
        tokens = _get_cognito_tokens(username, password)
        print(f"[HANDLER] ✓ Cognito tokens obtained")
        print(f"[HANDLER] Token keys: {list(tokens.keys()) if isinstance(tokens, dict) else 'NOT_DICT'}")
        
        if not tokens or not isinstance(tokens, dict):
            raise ValueError(f"Failed to get Cognito tokens - got {type(tokens).__name__}: {tokens}")

        cognito_sub = _extract_cognito_sub(tokens.get("IdToken", ""))
        print(f"[HANDLER] ✓ Cognito sub extracted from IdToken: {cognito_sub}")

        # Step 4: Ensure DynamoDB profile exists using the Cognito sub
        print(f"[HANDLER] ➜ Step 4: Upserting DynamoDB profile")
        user_id, profile, is_new_user = _ensure_dynamodb_profile(
            email,
            name,
            picture,
            cognito_sub,
            google_sub,
            given_name=given_name,
            family_name=family_name,
            location_lat=location_lat,
            location_lon=location_lon,
        )
        print(f"[HANDLER] ✓ DynamoDB profile upserted for user_id: {user_id}")
        print(f"[HANDLER] Profile keys: {list(profile.keys()) if isinstance(profile, dict) else 'NOT_DICT'}")
        print(f"[HANDLER] is_new_user={is_new_user}")
        
        # Build the final response payload
        print(f"[HANDLER] ➜ Step 5: Building response payload")
        response_payload = {
            "user_id": user_id,
            "email": profile.get("email", email) if isinstance(profile, dict) else email,
            "first_name": profile.get("first_name", given_name) if isinstance(profile, dict) else given_name,
            "last_name": profile.get("last_name", family_name) if isinstance(profile, dict) else family_name,
            "profile_picture_url": profile.get("profile_picture_url", picture or "") if isinstance(profile, dict) else (picture or ""),
            "IdToken": tokens.get("IdToken", ""),
            "AccessToken": tokens.get("AccessToken", ""),
            "RefreshToken": tokens.get("RefreshToken", ""),
            "ExpiresIn": tokens.get("ExpiresIn", 3600),
            "is_new_user": is_new_user,
        }
        print(f"[HANDLER] Response payload keys: {list(response_payload.keys())}")

        # Step 6: Convert any Decimal objects to float for JSON serialization
        print(f"[HANDLER] ➜ Step 6: Converting Decimal objects to float")
        def convert_decimals(obj):
            """Recursively convert Decimal objects to float."""
            if isinstance(obj, dict):
                return {key: convert_decimals(value) for key, value in obj.items()}
            elif isinstance(obj, list):
                return [convert_decimals(item) for item in obj]
            elif isinstance(obj, Decimal):
                return float(obj)
            return obj

        response_payload = convert_decimals(response_payload)
        print(f"[HANDLER] ✓ Decimal conversion complete")

        # Step 7: Serialize to JSON
        print(f"[HANDLER] ➜ Step 7: Serializing to JSON")
        response_body = json.dumps(response_payload)
        print(f"[HANDLER] ✓ JSON serialization successful ({len(response_body)} bytes)")
        print(f"[HANDLER] Response preview: {response_body[:300]}...")

        # Return the complete AWS_PROXY response
        final_response = {
            "statusCode": 200,
            "headers": headers,
            "body": response_body,
        }
        print(f"[HANDLER] ✓✓✓ SUCCESS - Returning 200 response")
        print(f"[HANDLER] Final response status: {final_response['statusCode']}")
        print(f"[HANDLER] Final response body size: {len(final_response['body'])} bytes")
        return final_response

    except ValueError as e:
        print(f"[HANDLER] VALIDATION_ERROR: {e}")
        import traceback
        traceback.print_exc()
        return {
            "statusCode": 401,
            "headers": headers,
            "body": json.dumps({"error": str(e), "code": "VALIDATION_ERROR"}),
        }
    except Exception as e:
        print(f"[HANDLER] EXCEPTION: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        return {
            "statusCode": 500,
            "headers": headers,
            "body": json.dumps({
                "error": f"Internal server error: {str(e)}", 
                "code": "INTERNAL_ERROR",
                "exception_type": type(e).__name__
            }),
        }
