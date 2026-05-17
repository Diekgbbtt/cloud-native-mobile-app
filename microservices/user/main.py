import logging
import os
import re
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import quote
from enum import Enum
from botocore.exceptions import ClientError
from boto3.dynamodb.conditions import Attr, Key
from fastapi import FastAPI, APIRouter, Depends, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from _shared.authn import get_caller_id
from _shared.authorization import authorize
from _shared.authorization_entities import entity_ref, friend_group_containers, string_attr, user_entity
from _shared.metrics import LatencyMiddleware, metrics_response
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)


def _sanitize_filename(name: str) -> str:
    """Strip directory traversal and restrict to safe characters."""
    return re.sub(r"[^a-zA-Z0-9._-]", "_", os.path.basename(name))


from dynamo import (
    users_table,
    verification_codes_table,
    s3,
    cognito_client,
    user_media_bucket,
    media_public_base_url,
)


# ---------------------------------------------------------
# Models
# ---------------------------------------------------------

class UserType(str, Enum):
    NORMAL = "NORMAL"
    INFLUENCER = "INFLUENCER"
    BUSINESS = "BUSINESS"


class RegisterRequest(BaseModel):
    user_id: str
    username: str = Field(..., max_length=50)
    email: str
    location_lat: float
    location_lon: float
    event_discovery_radius_km: int
    account_type: UserType
    profile_picture_url: str
    created_at: str | None = None
    first_name: str = Field("", max_length=100)
    last_name: str = Field("", max_length=100)
    is_public: bool | None = False


class ProfileMediaUploadUrlRequest(BaseModel):
    user_id: str
    file_name: str
    content_type: str = "image/jpeg"
    file_size_bytes: int = 0


class ProfilePatchRequest(BaseModel):
    """Partial profile update - all fields are optional"""
    username: str | None = Field(None, max_length=50)
    first_name: str | None = Field(None, max_length=100)
    last_name: str | None = Field(None, max_length=100)
    bio: str | None = Field(None, max_length=300)
    profile_picture_url: str | None = None
    event_discovery_radius_km: int | None = None
    account_type: UserType | None = None
    is_public: bool | None = None


class VisibilityType(str, Enum):
    PRIVATE = "private"
    PUBLIC = "public"


class PaidAccountType(str, Enum):
    INFLUENCER = "INFLUENCER"
    BUSINESS = "BUSINESS"


class CompleteRegistrationRequest(BaseModel):
    user_id: str
    username: str = Field(..., max_length=50)
    first_name: str | None = Field(None, max_length=100)
    last_name: str | None = Field(None, max_length=100)
    account_type: UserType
    visibility: VisibilityType
    location_lat: float | None = None
    location_lon: float | None = None
    profile_picture_url: str | None = None
    is_public: bool | None = None


class MockPaymentRequest(BaseModel):
    user_id: str
    account_type: PaidAccountType
    is_public: bool
    first_name: str | None = None
    last_name: str | None = None
    location_lat: float | None = None
    location_lon: float | None = None
    profile_picture_url: str | None = None


class LocationPatchRequest(BaseModel):
    lat: float
    lon: float
    captured_at: str


class SendVerificationCodeRequest(BaseModel):
    username: str


class VerifyCodeRequest(BaseModel):
    username: str
    code: str


class SendPasswordResetRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    email: str
    code: str
    new_password: str


class PublicKeyRequest(BaseModel):
    """JWK-encoded RSA-OAEP public key uploaded from the device after keygen."""
    public_key: str = Field(
        ...,
        description="JSON-serialised JWK of the user's RSA-OAEP-2048 public key",
        min_length=10,
    )


# ---------------------------------------------------------
# Router
# ---------------------------------------------------------

router = APIRouter(prefix="/user")


def _public_media_url(bucket_name: str, object_key: str) -> str:
    return f"{media_public_base_url.rstrip('/')}/{bucket_name}/{quote(object_key)}"


def _normalize_media_url(value: str | None) -> str | None:
    if not value:
        return value

    if value.startswith("s3://"):
        bucket_and_key = value.removeprefix("s3://")
        if "/" not in bucket_and_key:
            return value
        bucket_name, object_key = bucket_and_key.split("/", 1)
        return _public_media_url(bucket_name, object_key)

    return value


def _parse_query_value(value: str):
    lowered = value.lower()
    if lowered in {"true", "false"}:
        return lowered == "true"

    try:
        return Decimal(value)
    except (InvalidOperation, ValueError):
        return value


def _user_id_from_item(item: dict) -> str:
    return item.get("user_id") or item.get("PK", "").removeprefix("USER#")


def _friend_sets_for_user(user_id: str) -> tuple[list[str], list[str]]:
    try:
        from dynamo import social_graph_table  # local import to avoid circular assumptions

        graph_resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            FilterExpression=Attr("status").eq("FRIENDS"),
        )
        friends = []
        close_friends = []
        for item in graph_resp.get("Items", []):
            friend_id = item.get("SK", "").removeprefix("FRIEND#")
            if not friend_id:
                continue
            friends.append(friend_id)
            if item.get("close") is True:
                close_friends.append(friend_id)
        return friends, close_friends
    except Exception:
        return [], []


def _load_user_for_authz(user_id: str) -> dict:
    item = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}).get("Item")
    if not item:
        raise HTTPException(status_code=404, detail="User profile not found")
    friends, close_friends = _friend_sets_for_user(user_id)
    result = dict(item)
    result["user_id"] = _user_id_from_item(item)
    result["friends"] = friends
    result["close_friends"] = close_friends
    return result


def _authorize_user_read(caller_id: str, target_item: dict) -> None:
    principal_user = _load_user_for_authz(caller_id)
    target_user = dict(target_item)
    target_user["user_id"] = _user_id_from_item(target_item)
    target_uid = target_user["user_id"]
    principal_friends: list[str] = principal_user.get("friends", [])
    principal_close_friends: list[str] = principal_user.get("close_friends", [])
    target_parents = []
    if target_uid in principal_friends:
        target_parents.append(entity_ref("FriendGroup", caller_id))
    if target_uid in principal_close_friends:
        target_parents.append(entity_ref("CloseFriendGroup", caller_id))
    authorize(
        principal=entity_ref("User", caller_id),
        action="UserRead",
        resource=entity_ref("User", target_uid),
        entities=[
            user_entity(principal_user),
            *friend_group_containers(caller_id),
            user_entity(target_user, parents=target_parents),
        ],
    )


@router.put("/profile")
def update_profile(req: RegisterRequest, caller_id: str = Depends(get_caller_id)):
    """
    Idempotent profile update endpoint.
    Creates profile if not exists, updates if exists.
    Used by complete-profile screen to set/update username after Google OAuth.
    PK = USER#<user_id>
    SK = PROFILE
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    print(f"[USER_SVC] Upserting profile for user_id: {req.user_id}")

    created_at = req.created_at or datetime.now(timezone.utc).isoformat()

    item = {
        "PK": f"USER#{req.user_id}",
        "SK": "PROFILE",
        "username": req.username,
        "email": req.email,
        "location_lat": Decimal(str(req.location_lat)),
        "location_lon": Decimal(str(req.location_lon)),
        "event_discovery_radius_km": req.event_discovery_radius_km,
        "account_type": req.account_type.value,
        "profile_picture_url": _normalize_media_url(req.profile_picture_url),
        "created_at": created_at,
        "first_name": req.first_name,
        "last_name": req.last_name,
        "is_public": bool(req.is_public),
        "visibility": "public" if bool(req.is_public) else "private",
    }

    users_table.put_item(Item=item)
    print(f"[USER_SVC] ✓ Profile upserted successfully")
    return item


@router.post("/complete-registration")
def complete_registration(req: CompleteRegistrationRequest, caller_id: str = Depends(get_caller_id)):
    """
    Transition a DISABLED user stub to ENABLED after onboarding.
    PK = USER#{user_id}, SK = PROFILE
    Location is optional - user can complete registration without location.
    """
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    item = users_table.get_item(
        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
    ).get("Item")

    if not item:
        raise HTTPException(status_code=404, detail="User profile not found")

    if item.get("status") == "ENABLED":
        raise HTTPException(status_code=409, detail="Registration already complete")

    resolved_is_public = bool(req.is_public)
    if req.is_public is None:
        resolved_is_public = req.visibility == VisibilityType.PUBLIC

    # Build SET and REMOVE expressions
    set_parts = [
        "#st = :status",
        "username = :username",
        "account_type = :account_type",
        "visibility = :visibility",
        "is_public = :is_public",
    ]
    expr_values: dict = {
        ":status": "ENABLED",
        ":username": req.username,
        ":account_type": req.account_type.value,
        ":visibility": req.visibility.value,
        ":is_public": resolved_is_public,
    }
    expr_names = {"#st": "status"}

    # Set first_name and last_name if provided
    if req.first_name is not None:
        set_parts.append("first_name = :first_name")
        expr_values[":first_name"] = req.first_name
    
    if req.last_name is not None:
        set_parts.append("last_name = :last_name")
        expr_values[":last_name"] = req.last_name

    # Only set location if provided
    if req.location_lat is not None:
        set_parts.append("location_lat = :lat")
        expr_values[":lat"] = Decimal(str(req.location_lat))
    
    if req.location_lon is not None:
        set_parts.append("location_lon = :lon")
        expr_values[":lon"] = Decimal(str(req.location_lon))

    if req.profile_picture_url is not None:
        set_parts.append("profile_picture_url = :pic")
        expr_values[":pic"] = _normalize_media_url(req.profile_picture_url)

    update_expr = "SET " + ", ".join(set_parts) + " REMOVE #ttl"
    expr_names["#ttl"] = "ttl"

    response = users_table.update_item(
        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"},
        UpdateExpression=update_expr,
        ExpressionAttributeValues=expr_values,
        ExpressionAttributeNames=expr_names,
        ReturnValues="ALL_NEW",
    )
    return response.get("Attributes", {})


@router.post("/subscription/mock-pay")
def mock_pay_subscription(req: MockPaymentRequest, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    print("[PAYMENT] Processing dummy payment for $10.00... Success!")

    item = users_table.get_item(
        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"}
    ).get("Item")

    if not item:
        raise HTTPException(status_code=404, detail="User profile not found")

    visibility_value = "public" if req.is_public else "private"

    # Build SET expression dynamically
    set_parts = [
        "account_type = :account_type",
        "is_public = :is_public",
        "visibility = :visibility",
        "#st = :status",
    ]
    expr_values = {
        ":account_type": req.account_type.value,
        ":is_public": req.is_public,
        ":visibility": visibility_value,
        ":status": "ENABLED",
    }
    expr_names = {"#st": "status", "#ttl": "ttl"}

    # Add optional fields if provided
    if req.first_name is not None:
        set_parts.append("first_name = :first_name")
        expr_values[":first_name"] = req.first_name
    
    if req.last_name is not None:
        set_parts.append("last_name = :last_name")
        expr_values[":last_name"] = req.last_name
    
    if req.location_lat is not None:
        set_parts.append("location_lat = :lat")
        expr_values[":lat"] = Decimal(str(req.location_lat))
    
    if req.location_lon is not None:
        set_parts.append("location_lon = :lon")
        expr_values[":lon"] = Decimal(str(req.location_lon))
    
    if req.profile_picture_url is not None:
        set_parts.append("profile_picture_url = :pic")
        expr_values[":pic"] = _normalize_media_url(req.profile_picture_url)

    response = users_table.update_item(
        Key={"PK": f"USER#{req.user_id}", "SK": "PROFILE"},
        UpdateExpression="SET " + ", ".join(set_parts) + " REMOVE #ttl",
        ExpressionAttributeNames=expr_names,
        ExpressionAttributeValues=expr_values,
        ReturnValues="ALL_NEW",
    )

    return {
        "message": "Mock payment successful. Subscription upgraded.",
        "user_id": req.user_id,
        "account_type": req.account_type.value,
        "is_public": req.is_public,
        "profile": response.get("Attributes", {}),
    }


@router.patch("/profile")
def patch_profile(user_id: str, updates: ProfilePatchRequest, caller_id: str = Depends(get_caller_id)):
    """
    Partial profile update endpoint.
    Only updates fields that are provided in the request.
    Does NOT overwrite existing fields that are not in the request.
    Query parameter: user_id
    """
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    
    print(f"[USER_SVC] Patching profile for user_id: {user_id}")
    
    try:
        # Check if profile exists
        existing = users_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
        ).get("Item")
        
        if not existing:
            print(f"[USER_SVC] Profile not found for user_id: {user_id}")
            raise HTTPException(status_code=404, detail="User profile not found")
        
        # Build update expression dynamically based on provided fields
        update_expression_parts = []
        expression_values = {}
        attribute_names = {}
        
        if updates.username is not None:
            update_expression_parts.append("username = :username")
            expression_values[":username"] = updates.username
        
        if updates.first_name is not None:
            update_expression_parts.append("first_name = :first_name")
            expression_values[":first_name"] = updates.first_name
        
        if updates.last_name is not None:
            update_expression_parts.append("last_name = :last_name")
            expression_values[":last_name"] = updates.last_name
        
        if updates.bio is not None:
            update_expression_parts.append("bio = :bio")
            expression_values[":bio"] = updates.bio
        
        if updates.profile_picture_url is not None:
            normalized_url = _normalize_media_url(updates.profile_picture_url)
            update_expression_parts.append("profile_picture_url = :profile_picture_url")
            expression_values[":profile_picture_url"] = normalized_url
        
        if updates.event_discovery_radius_km is not None:
            update_expression_parts.append("event_discovery_radius_km = :event_discovery_radius_km")
            expression_values[":event_discovery_radius_km"] = updates.event_discovery_radius_km

        if updates.account_type is not None:
            update_expression_parts.append("account_type = :account_type")
            expression_values[":account_type"] = updates.account_type.value
        
        if updates.is_public is not None:
            update_expression_parts.append("is_public = :is_public")
            expression_values[":is_public"] = updates.is_public
            update_expression_parts.append("visibility = :visibility")
            expression_values[":visibility"] = "public" if updates.is_public else "private"
        
        # If no fields to update, return existing profile
        if not update_expression_parts:
            print(f"[USER_SVC] No fields to update, returning existing profile")
            return existing
        
        # Execute the update
        update_expression = "SET " + ", ".join(update_expression_parts)
        print(f"[USER_SVC] Update expression: {update_expression}")
        print(f"[USER_SVC] Expression values: {expression_values}")
        
        response = users_table.update_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"},
            UpdateExpression=update_expression,
            ExpressionAttributeValues=expression_values,
            ReturnValues="ALL_NEW"
        )
        
        updated_item = response.get("Attributes", {})
        # Normalize returned URLs
        if "profile_picture_url" in updated_item:
            updated_item["profile_picture_url"] = _normalize_media_url(updated_item["profile_picture_url"])
        
        print(f"[USER_SVC] ✓ Profile patched successfully")
        return updated_item
    
    except HTTPException:
        raise
    except Exception as e:
        print(f"[USER_SVC] Profile patch error: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to update profile: {str(e)}")


@router.get("/profile")
def public_profile(user_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Fetch a user's PUBLIC profile by user_id (query parameter).
    Returns only non-sensitive fields for display on another user's profile screen.
    API Gateway route: GET /user/profile?user_id={user_id}
    """
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    
    print(f"[USER_SVC] Fetching public profile for user_id: {user_id}")
    try:
        resp = users_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
        )
        item = resp.get("Item")
        if not item:
            print(f"[USER_SVC] Profile not found for user_id: {user_id}")
            raise HTTPException(status_code=404, detail="User profile not found")
        
        try:
            _authorize_user_read(caller_id, item)
        except HTTPException as authz_exc:
            if authz_exc.status_code == 403:
                return {
                    "user_id": user_id,
                    "username": item.get("username", ""),
                    "profile_picture_url": _normalize_media_url(item.get("profile_picture_url")),
                    "visibility": "private",
                }

        # Return only public-facing fields
        public_item = {
            "user_id": item.get("user_id") or user_id,
            "username": item.get("username", ""),
            "first_name": item.get("first_name", ""),
            "last_name": item.get("last_name", ""),
            "account_type": item.get("account_type", "NORMAL"),
            "profile_picture_url": _normalize_media_url(item.get("profile_picture_url")),
            "created_at": item.get("created_at", ""),
            "is_public": bool(item.get("is_public", item.get("visibility") == "public")),
            "visibility": item.get("visibility", "public" if bool(item.get("is_public", False)) else "private"),
        }
        
        print(f"[USER_SVC] ✓ Public profile retrieved for {user_id}")
        return public_item
    
    except HTTPException:
        raise
    except Exception as e:
        print(f"[USER_SVC] Public profile error: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to fetch profile: {str(e)}")


_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png"}
_MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


@router.post("/media/profile-upload-url")
def profile_upload_url(req: ProfileMediaUploadUrlRequest, caller_id: str = Depends(get_caller_id)):
    if req.user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if req.content_type not in _ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Only image/jpeg and image/png are supported")
    if req.file_size_bytes > _MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="File size must not exceed 5 MB")

    object_key = f"{req.user_id}/{_sanitize_filename(req.file_name)}"

    upload_url = s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": user_media_bucket,
            "Key": object_key,
            "ContentType": req.content_type,
        },
        ExpiresIn=900,
    )

    # Replace internal docker hostname with localhost so browsers can reach it
    upload_url = upload_url.replace("host.docker.internal", "localhost")
    
    print(f"[USER_SVC] Generated presigned URL for {req.user_id}: {upload_url}")

    return {
        "bucket": user_media_bucket,
        "object_key": object_key,
        "upload_url": upload_url,
        "public_url": _public_media_url(user_media_bucket, object_key),
        "expires_in_seconds": 900,
    }


@router.delete("/profile")
def delete_profile(user_id: str, caller_id: str = Depends(get_caller_id)):
    """
    GDPR-compliant user account deletion endpoint.
    Requires authentication (Cognito authorizer).
    Deletes the user's profile from DynamoDB and their Cognito identity.
    Query parameter: user_id
    """
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    
    print(f"[USER_SVC] Deleting account for user_id: {user_id}")
    
    try:
        # Step 1: Fetch profile first so we have the email (Cognito username) before deletion
        import os
        existing = users_table.get_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
        ).get("Item")
        cognito_username = (existing or {}).get("email") or user_id

        # Step 2: Delete from DynamoDB — frees the username for re-use
        print(f"[USER_SVC] Deleting DynamoDB profile: USER#{user_id}")
        users_table.delete_item(
            Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
        )
        print(f"[USER_SVC] ✓ DynamoDB profile deleted")

        # Step 3: Delete from Cognito using the email as username — frees the email for re-use
        cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID")

        if cognito_user_pool_id:
            for username_attempt in [cognito_username, user_id]:
                try:
                    print(f"[USER_SVC] Deleting Cognito user: {username_attempt}")
                    cognito_client.admin_delete_user(
                        UserPoolId=cognito_user_pool_id,
                        Username=username_attempt,
                    )
                    print(f"[USER_SVC] ✓ Cognito user deleted")
                    break
                except ClientError as ce:
                    code = ce.response["Error"]["Code"]
                    if code == "UserNotFoundException":
                        if username_attempt == user_id:
                            print(f"[USER_SVC] User not found in Cognito — already deleted or never existed")
                        continue
                    print(f"[USER_SVC] Cognito deletion warning: {ce}")
                    break
        
        return {
            "message": "Account deleted successfully",
            "user_id": user_id,
            "deleted_at": datetime.now(timezone.utc).isoformat()
        }
    
    except Exception as e:
        print(f"[USER_SVC] Account deletion error: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to delete account: {str(e)}")


@router.get("/check-username")
def check_username(username: str):
    """
    Check whether a username is available.
    Returns { "available": bool }
    """
    if not username or not username.strip():
        raise HTTPException(status_code=400, detail="Username is required")

    username_lower = username.lower().strip()
    filter_expr = Attr("SK").eq("PROFILE") & Attr("username").eq(username_lower)
    resp = users_table.scan(FilterExpression=filter_expr)
    taken = len(resp.get("Items", [])) > 0
    return {"available": not taken}


@router.get("/search")
def search_users(q: str = "", limit: int = 50):
    """
    Search users by username, first_name, or last_name.
    Query format: GET /user/search?q=alice&limit=50
    Returns: { "count": int, "items": [{ user_id, username, first_name, last_name, profile_picture_url }] }
    """
    if not q or len(q.strip()) == 0:
        raise HTTPException(
            status_code=400,
            detail="Provide a search query via 'q' parameter",
        )
    
    q_lower = q.lower().strip()
    print(f"[USER_SVC] Searching for users matching: '{q_lower}'")
    
    # DynamoDB scan with filter for SK=PROFILE
    filter_expr = Attr("SK").eq("PROFILE")
    
    items = []
    scan_kwargs = {"FilterExpression": filter_expr}
    
    try:
        while len(items) < limit * 2:  # Scan more than needed since we'll filter in-memory
            resp = users_table.scan(**scan_kwargs)
            items.extend(resp.get("Items", []))
            
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            scan_kwargs["ExclusiveStartKey"] = last_key
        
        print(f"[USER_SVC] Scanned {len(items)} profiles, filtering for matches...")
        
        # Filter in-memory for text matches across multiple fields
        matched_items = []
        for item in items:
            username = (item.get("username") or "").lower()
            first_name = (item.get("first_name") or "").lower()
            last_name = (item.get("last_name") or "").lower()
            
            # Match if query appears in any of these fields
            if (q_lower in username or 
                q_lower in first_name or 
                q_lower in last_name):
                matched_items.append(item)
        
        print(f"[USER_SVC] Found {len(matched_items)} matching profiles")
        
        # Return only essential fields
        result_items = []
        for item in matched_items[:limit]:
            result_items.append({
                "user_id": item.get("user_id") or item.get("PK", "").replace("USER#", ""),
                "username": item.get("username", ""),
                "first_name": item.get("first_name", ""),
                "last_name": item.get("last_name", ""),
                "profile_picture_url": _normalize_media_url(item.get("profile_picture_url"))
            })
        
        return {"count": len(result_items), "items": result_items}
    
    except Exception as e:
        print(f"[USER_SVC] Search error: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Search failed: {str(e)}")



@router.post("/send-verification-code")
def send_verification_code(req: SendVerificationCodeRequest):
    import os, time, random, smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID", "")

    try:
        user_resp = cognito_client.admin_get_user(
            UserPoolId=cognito_user_pool_id,
            Username=req.username,
        )
        email = next(
            (a["Value"] for a in user_resp.get("UserAttributes", []) if a["Name"] == "email"),
            None,
        )
        if not email:
            raise HTTPException(status_code=404, detail="User email not found in Cognito")
    except ClientError as e:
        if e.response["Error"]["Code"] == "UserNotFoundException":
            raise HTTPException(status_code=404, detail="User not found")
        raise HTTPException(status_code=500, detail=str(e))

    code = str(random.randint(100000, 999999))
    expires_at = int(time.time()) + 600  # 10-minute TTL

    verification_codes_table.put_item(Item={
        "username": req.username,
        "code": code,
        "expires_at": expires_at,
    })

    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_password = os.getenv("SMTP_PASSWORD", "")

    try:
        msg = MIMEMultipart()
        msg["From"] = smtp_user
        msg["To"] = email
        msg["Subject"] = "Confirm Your Account for Bubble"
        msg.attach(MIMEText(
            f"Your Bubble verification code is: {code}\n\n"
            "This code expires in 10 minutes.\n\n"
            "If you did not create a Bubble account, please ignore this email.",
            "plain",
        ))
        with smtplib.SMTP(smtp_host, smtp_port) as server:
            server.starttls()
            server.login(smtp_user, smtp_password)
            server.send_message(msg)
    except Exception as e:
        print(f"[USER_SVC] Failed to send verification email to {email}: {e}")
        raise HTTPException(status_code=500, detail="Failed to send verification email")

    print(f"[USER_SVC] Verification code sent to {email} for user {req.username}")
    return {"success": True}


@router.post("/verify-code")
def verify_code(req: VerifyCodeRequest):
    import os, time

    cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID", "")

    try:
        item = verification_codes_table.get_item(
            Key={"username": req.username}
        ).get("Item")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    if not item:
        raise HTTPException(status_code=400, detail="No verification code found. Request a new one.")

    if int(time.time()) > int(item.get("expires_at", 0)):
        verification_codes_table.delete_item(Key={"username": req.username})
        raise HTTPException(status_code=400, detail="Verification code expired. Request a new one.")

    if item.get("code") != req.code:
        raise HTTPException(status_code=400, detail="Invalid verification code.")

    try:
        cognito_client.admin_confirm_sign_up(
            UserPoolId=cognito_user_pool_id,
            Username=req.username,
        )
    except ClientError as e:
        # NotAuthorizedException fires when the user is already confirmed — safe to ignore
        if e.response["Error"]["Code"] != "NotAuthorizedException":
            raise HTTPException(status_code=500, detail=f"Cognito confirmation failed: {str(e)}")

    # LocalStack (and Cognito with auto_verified_attributes=["email"]) requires
    # email_verified=true for USER_PASSWORD_AUTH after admin_confirm_sign_up.
    # admin_confirm_sign_up only sets user status to CONFIRMED; it does not
    # mark the email attribute as verified, causing InitiateAuth to fail.
    try:
        cognito_client.admin_update_user_attributes(
            UserPoolId=cognito_user_pool_id,
            Username=req.username,
            UserAttributes=[{"Name": "email_verified", "Value": "true"}],
        )
    except ClientError as e:
        print(f"[USER_SVC] Warning: could not set email_verified for {req.username}: {e}")

    # Fetch sub and email from Cognito to create the DynamoDB profile stub.
    # complete-registration relies on this stub existing.
    try:
        user_info = cognito_client.admin_get_user(
            UserPoolId=cognito_user_pool_id,
            Username=req.username,
        )
        attrs = {a["Name"]: a["Value"] for a in user_info.get("UserAttributes", [])}
        user_id = attrs.get("sub", "")
        email = attrs.get("email", req.username)
        if user_id:
            existing = users_table.get_item(
                Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
            ).get("Item")
            if not existing:
                users_table.put_item(Item={
                    "PK": f"USER#{user_id}",
                    "SK": "PROFILE",
                    "email": email,
                    "status": "DISABLED",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                })
                print(f"[USER_SVC] Profile stub created for user {user_id}")
    except Exception as e:
        print(f"[USER_SVC] Warning: could not create profile stub: {e}")

    verification_codes_table.delete_item(Key={"username": req.username})

    print(f"[USER_SVC] Account verified for user {req.username}")
    return {"success": True}


@router.post("/send-password-reset")
def send_password_reset(req: SendPasswordResetRequest):
    import os, time, random, smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID", "")

    # Resolve the Cognito username for the given email
    cognito_username = None
    try:
        # When email is used as Cognito username this resolves directly
        user_resp = cognito_client.admin_get_user(
            UserPoolId=cognito_user_pool_id,
            Username=req.email,
        )
        cognito_username = user_resp["Username"]
    except ClientError as e:
        if e.response["Error"]["Code"] == "UserNotFoundException":
            # Fall back to searching by email attribute
            try:
                list_resp = cognito_client.list_users(
                    UserPoolId=cognito_user_pool_id,
                    Filter=f'email = "{req.email}"',
                    Limit=1,
                )
                users = list_resp.get("Users", [])
                if users:
                    cognito_username = users[0]["Username"]
            except ClientError:
                pass
        else:
            raise HTTPException(status_code=500, detail=str(e))

    if not cognito_username:
        raise HTTPException(status_code=404, detail="No account found with that email address.")

    code = str(random.randint(100000, 999999))
    expires_at = int(time.time()) + 600  # 10-minute TTL
    reset_key = f"RESET:{req.email}"

    verification_codes_table.put_item(Item={
        "username": reset_key,
        "code": code,
        "cognito_username": cognito_username,
        "expires_at": expires_at,
    })

    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_password = os.getenv("SMTP_PASSWORD", "")

    try:
        msg = MIMEMultipart()
        msg["From"] = smtp_user
        msg["To"] = req.email
        msg["Subject"] = "Reset Your Bubble Password"
        msg.attach(MIMEText(
            f"Your Bubble password reset code is: {code}\n\n"
            "This code expires in 10 minutes.\n\n"
            "If you did not request a password reset, please ignore this email.",
            "plain",
        ))
        with smtplib.SMTP(smtp_host, smtp_port) as server:
            server.starttls()
            server.login(smtp_user, smtp_password)
            server.send_message(msg)
    except Exception as e:
        print(f"[USER_SVC] Failed to send reset email to {req.email}: {e}")
        raise HTTPException(status_code=500, detail="Failed to send reset email")

    print(f"[USER_SVC] Password reset code sent to {req.email}")
    return {"success": True}


@router.post("/reset-password")
def reset_password(req: ResetPasswordRequest):
    import os, time

    cognito_user_pool_id = os.getenv("COGNITO_USER_POOL_ID", "")
    reset_key = f"RESET:{req.email}"

    try:
        item = verification_codes_table.get_item(
            Key={"username": reset_key}
        ).get("Item")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    if not item:
        raise HTTPException(status_code=400, detail="No reset code found. Request a new one.")

    if int(time.time()) > int(item.get("expires_at", 0)):
        verification_codes_table.delete_item(Key={"username": reset_key})
        raise HTTPException(status_code=400, detail="Reset code expired. Request a new one.")

    if item.get("code") != req.code:
        raise HTTPException(status_code=400, detail="Invalid reset code.")

    cognito_username = item.get("cognito_username", req.email)

    try:
        cognito_client.admin_set_user_password(
            UserPoolId=cognito_user_pool_id,
            Username=cognito_username,
            Password=req.new_password,
            Permanent=True,
        )
    except ClientError as e:
        raise HTTPException(status_code=500, detail=f"Failed to reset password: {str(e)}")

    verification_codes_table.delete_item(Key={"username": reset_key})

    print(f"[USER_SVC] Password reset successful for {req.email}")
    return {"success": True}


# ---------------------------------------------------------
# Public Key Infrastructure (E2EE — Sprint 1)
# ---------------------------------------------------------

@router.put("/public-key", status_code=204)
def upsert_public_key(user_id: str, req: PublicKeyRequest, caller_id: str = Depends(get_caller_id)):
    """
    Store the caller's RSA-OAEP public key.  Called once after first login
    (or when the device regenerates a key pair).  The private key never
    leaves the device; only the JWK-encoded public key is stored here.

    Query parameter:  user_id  (the authenticated user's Cognito sub)
    Body:             { "public_key": "<JWK JSON string>" }
    """
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    existing = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    ).get("Item")
    if not existing:
        raise HTTPException(status_code=404, detail="User profile not found")

    users_table.put_item(Item={
        "PK": f"USER#{user_id}",
        "SK": "PUBLIC_KEY",
        "public_key": req.public_key,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    })
    logger.info("[E2EE] Public key upserted for user %s", user_id)
    return Response(status_code=204)


@router.get("/public-key")
def get_public_key(user_id: str, caller_id: str = Depends(get_caller_id)):
    """
    Retrieve any user's RSA-OAEP public key so the caller can encrypt a
    message AES key for that recipient.  Accessible to any authenticated user.

    Query parameter:  user_id  (the target user whose public key is needed)
    Returns:          { "user_id": str, "public_key": str }
    """
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    _ = caller_id

    resp = users_table.get_item(Key={"PK": f"USER#{user_id}", "SK": "PUBLIC_KEY"})
    item = resp.get("Item")
    if not item:
        raise HTTPException(
            status_code=404,
            detail=f"No public key registered for user {user_id}. "
                   "The recipient may not have upgraded to the E2EE client yet.",
        )

    return {"user_id": user_id, "public_key": item["public_key"]}


# ---------------------------------------------------------
# FastAPI App
# ---------------------------------------------------------

app = FastAPI(title="User Service")

_allowed_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:8081").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LatencyMiddleware, service_name="user")

@router.patch("/location", status_code=204)
def patch_location(payload: LocationPatchRequest, user_id: str, caller_id: str = Depends(get_caller_id)):
    """Persist user's most-recent coordinates and capture timestamp."""
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id query parameter is required")
    if user_id != caller_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if not (-90.0 <= payload.lat <= 90.0) or not (-180.0 <= payload.lon <= 180.0):
        raise HTTPException(status_code=400, detail="lat/lon out of range")

    existing = users_table.get_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"}
    ).get("Item")
    if not existing:
        raise HTTPException(status_code=404, detail="User profile not found")

    users_table.update_item(
        Key={"PK": f"USER#{user_id}", "SK": "PROFILE"},
        UpdateExpression="SET location_lat = :la, location_lon = :lo, location_updated_at = :ts",
        ExpressionAttributeValues={
            ":la": Decimal(str(payload.lat)),
            ":lo": Decimal(str(payload.lon)),
            ":ts": datetime.now(timezone.utc).isoformat(),
        },
    )
    return Response(status_code=204)


app.include_router(router)


@app.get("/")
def root():
    return {"service": "user", "status": "running"}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/metrics")
def metrics():
    return metrics_response()
