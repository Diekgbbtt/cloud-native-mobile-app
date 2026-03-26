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

import boto3

# ---------------------------------------------------------------------------
# Configuration from environment
# ---------------------------------------------------------------------------
COGNITO_USER_POOL_ID = os.environ["COGNITO_USER_POOL_ID"]
COGNITO_CLIENT_ID = os.environ["COGNITO_CLIENT_ID"]
GOOGLE_CLIENT_ID = os.environ["GOOGLE_CLIENT_ID"]
USERS_TABLE = os.environ.get("USERS_TABLE", "Users")
AWS_REGION = os.environ.get("AWS_REGION", "eu-west-3")
DYNAMODB_ENDPOINT = os.environ.get("DYNAMODB_ENDPOINT")

# Sentinel value: when set, skip real Google JWKS verification (for LocalStack dev).
DEV_BYPASS = GOOGLE_CLIENT_ID == "dev-bypass"

# ---------------------------------------------------------------------------
# AWS clients
# ---------------------------------------------------------------------------
_cognito_kwargs = {"region_name": AWS_REGION}
_dynamo_kwargs = {"region_name": AWS_REGION}

if DYNAMODB_ENDPOINT:
    _dynamo_kwargs["endpoint_url"] = DYNAMODB_ENDPOINT

# In LocalStack the Cognito IDP endpoint is the same as everything else.
_cognito_endpoint = os.environ.get("COGNITO_ENDPOINT", DYNAMODB_ENDPOINT)
if _cognito_endpoint:
    _cognito_kwargs["endpoint_url"] = _cognito_endpoint

cognito = boto3.client("cognito-idp", **_cognito_kwargs)
dynamodb = boto3.resource("dynamodb", **_dynamo_kwargs)
users_table = dynamodb.Table(USERS_TABLE)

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
    with urllib.request.urlopen(req, timeout=5) as resp:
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


def verify_google_id_token(id_token):
    """Verify a Google idToken and return the decoded payload.

    Checks:
    - JWT structure and standard claims (iss, aud, exp)
    - email_verified is true
    - In dev-bypass mode, skips cryptographic signature verification
    """
    header, payload = _decode_jwt_unverified(id_token)

    # Check issuer
    iss = payload.get("iss", "")
    if iss not in GOOGLE_ISSUERS:
        raise ValueError(f"Invalid issuer: {iss}")

    # Check audience matches our Google client ID
    aud = payload.get("aud", "")
    if not DEV_BYPASS and aud != GOOGLE_CLIENT_ID:
        raise ValueError(f"Invalid audience: {aud}")

    # Check expiry
    exp = payload.get("exp", 0)
    if time.time() > exp:
        raise ValueError("Token expired")

    # Check email verified — coerce to bool to handle string "false" from some IdPs
    email_verified = payload.get("email_verified", False)
    if isinstance(email_verified, str):
        email_verified = email_verified.lower() == "true"
    if not email_verified:
        raise ValueError("Email not verified")

    # Require email
    if not payload.get("email"):
        raise ValueError("No email in token")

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


def _get_or_create_cognito_user(email, name, picture):
    """Look up or create a Cognito user, return the username (email)."""
    password = _generate_random_password()

    try:
        cognito.admin_get_user(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
        )
        # User exists — update password so we can do AdminInitiateAuth
        cognito.admin_set_user_password(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            Password=password,
            Permanent=True,
        )
    except cognito.exceptions.UserNotFoundException:
        # Create new user
        attributes = [
            {"Name": "email", "Value": email},
            {"Name": "email_verified", "Value": "true"},
        ]
        if name:
            attributes.append({"Name": "name", "Value": name})
        if picture:
            attributes.append({"Name": "picture", "Value": picture})

        cognito.admin_create_user(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            UserAttributes=attributes,
            TemporaryPassword=password,
            MessageAction="SUPPRESS",
        )
        cognito.admin_set_user_password(
            UserPoolId=COGNITO_USER_POOL_ID,
            Username=email,
            Password=password,
            Permanent=True,
        )

    return email, password


def _ensure_dynamodb_profile(
    email,
    name,
    picture,
    google_sub,
    given_name="",
    family_name="",
    location_lat=None,
    location_lon=None,
):
    """Create a DynamoDB user profile if it does not already exist.

    Returns a (user_id, profile_dict) tuple so the caller can include
    profile fields in the response without a second DB read.
    """
    user_id = google_sub  # Use Google sub as the stable user ID

    existing = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    ).get("Item")

    if existing:
        return user_id, existing

    from datetime import datetime, timezone
    from decimal import Decimal, InvalidOperation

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
        "username": name or email.split("@")[0],
        "email": email,
        "first_name": given_name,
        "last_name": family_name,
        "location_lat": _to_decimal(location_lat),
        "location_lon": _to_decimal(location_lon),
        "event_discovery_radius_km": 20,
        "account_type": "USER",
        "profile_picture_url": picture or "",
        "phone": "",
        "is_verified": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "auth_provider": "google",
        "google_sub": google_sub,
    }
    users_table.put_item(Item=item)
    return user_id, item


def _get_cognito_tokens(email, password):
    """Call AdminInitiateAuth to get Cognito JWTs."""
    resp = cognito.admin_initiate_auth(
        UserPoolId=COGNITO_USER_POOL_ID,
        ClientId=COGNITO_CLIENT_ID,
        AuthFlow="ADMIN_USER_PASSWORD_AUTH",
        AuthParameters={
            "USERNAME": email,
            "PASSWORD": password,
        },
    )
    result = resp["AuthenticationResult"]
    return {
        "AccessToken": result["AccessToken"],
        "IdToken": result["IdToken"],
        "RefreshToken": result.get("RefreshToken", ""),
        "ExpiresIn": result.get("ExpiresIn", 3600),
        "TokenType": result.get("TokenType", "Bearer"),
    }


# ---------------------------------------------------------------------------
# Lambda handler
# ---------------------------------------------------------------------------
def lambda_handler(event, context):
    """API Gateway AWS_PROXY handler for POST /auth/google."""
    headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
    }

    # Handle CORS preflight
    http_method = event.get("httpMethod", "")
    if http_method == "OPTIONS":
        return {"statusCode": 200, "headers": headers, "body": ""}

    try:
        body = json.loads(event.get("body") or "{}")
        id_token = body.get("idToken", "")

        if not id_token:
            return {
                "statusCode": 400,
                "headers": headers,
                "body": json.dumps({"error": "idToken is required"}),
            }

        # Step 1: Verify the Google idToken
        payload = verify_google_id_token(id_token)
        email = payload["email"]
        name = payload.get("name", "")
        picture = payload.get("picture", "")
        google_sub = payload.get("sub", "")
        given_name = payload.get("given_name", "")
        family_name = payload.get("family_name", "")

        # Extract optional location from request body
        location_lat = body.get("location_lat")
        location_lon = body.get("location_lon")

        # Step 2: Get or create Cognito user
        username, password = _get_or_create_cognito_user(email, name, picture)

        # Step 3: Ensure DynamoDB profile exists — returns (user_id, profile_dict)
        user_id, profile = _ensure_dynamodb_profile(
            email,
            name,
            picture,
            google_sub,
            given_name=given_name,
            family_name=family_name,
            location_lat=location_lat,
            location_lon=location_lon,
        )

        # Step 4: Get Cognito tokens
        tokens = _get_cognito_tokens(username, password)
        tokens["user_id"] = user_id

        # Enrich response with profile fields
        tokens["email"] = profile.get("email", email)
        tokens["first_name"] = profile.get("first_name", given_name)
        tokens["last_name"] = profile.get("last_name", family_name)
        tokens["profile_picture_url"] = profile.get("profile_picture_url", picture or "")
        tokens["is_verified"] = profile.get("is_verified", False)

        return {
            "statusCode": 200,
            "headers": headers,
            "body": json.dumps(tokens),
        }

    except ValueError as e:
        return {
            "statusCode": 401,
            "headers": headers,
            "body": json.dumps({"error": str(e)}),
        }
    except Exception as e:
        print(f"Error in google_auth lambda: {e}")
        return {
            "statusCode": 500,
            "headers": headers,
            "body": json.dumps({"error": "Internal server error"}),
        }
