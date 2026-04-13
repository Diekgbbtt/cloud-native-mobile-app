# Session Changelog: Social Network Backend & Frontend Integration

**Date:** April 12, 2026  
**Scope:** Multi-session debugging and implementation of friendship system, API error handling, and Docker/ECS deployment fixes

---

## Summary of Changes

This session addresses three critical issues:
1. **Frontend Routing & UI (Session 1):** Ghost route warnings, profile self-detection, friend request lifecycle
2. **Backend Error Handling (Session 2):** HTTP 500 errors, DynamoDB serialization, safe key access
3. **Docker/ECS Deployment (Session 3):** Missing dependencies, cross-service networking

---

## Session 1: Frontend Routing & UI Fixes

### 1. Removed Dead Profile Stack Route
**File:** `app/_layout.tsx`  
**Lines:** 105  
**Change:** Removed duplicate `<Stack.Screen>` declaration

```diff
  <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
    <Stack.Screen name="welcome" />
    <Stack.Screen name="login" options={{ presentation: 'fullScreenModal' }} />
    <Stack.Screen name="signup" options={{ presentation: 'fullScreenModal' }} />
    <Stack.Screen name="complete-profile" options={{ presentation: 'fullScreenModal' }} />
    <Stack.Screen name="(tabs)" />
-   <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
    <Stack.Screen name="user/[id]" options={{ presentation: 'modal' }} />
  </Stack>
```

**Reason:** Expo Router was warning `"No route named 'profile' exists"` because:
- Stack-level route `name="profile"` declared but no file at `app/profile.tsx`
- Actual profile screen is nested at `app/(tabs)/profile.tsx` (in tab group)
- Dead code causing routing confusion

**Impact:** ✅ Eliminates console warning spam on app startup

---

### 2. Fixed File Naming Convention (Discover → discover)
**Files Changed:**
- Renamed: `app/(tabs)/Discover.tsx` → `app/(tabs)/discover.tsx`
- Updated: `app/(tabs)/_layout.tsx` (line 92)

```diff
  <MaterialTopTabs.Screen name="index" options={{ title: "Feed" }} />
  <MaterialTopTabs.Screen name="search" options={{ title: "Search" }} />
  <MaterialTopTabs.Screen name="friends" options={{ title: "Friends" }} />
- <MaterialTopTabs.Screen name="Discover" options={{ title: "Discover" }} />
+ <MaterialTopTabs.Screen name="discover" options={{ title: "Discover" }} />
  <MaterialTopTabs.Screen name="profile" options={{ title: "Profile" }} />
```

**Reason:** Expo Router file names should be lowercase to match route names (convention)

**Impact:** ✅ Aligns with routing conventions, prevents future warnings

---

### 3. Self-Profile Detection & UI Fixes
**File:** `app/user/[id].tsx`  
**Lines:** 42-52, 133-146, 345-415

#### 3a. Added `isOwnProfile` Check
```typescript
// Line 42
const targetUserId = Array.isArray(id) ? id[0] : id;
const isOwnProfile = user?.user_id === targetUserId && !!user?.user_id;
```

#### 3b. Skip Friendship Status Fetch for Own Profile
```typescript
// Lines 133-146
// Fetch friendship status (only if viewing someone else's profile)
if (!isOwnProfile && user?.user_id && targetUserId) {
    try {
        console.log('[FRONTEND: Profile] Fetching friendship status');
        const statusData = await authenticatedFetch(
            `/social/status?user_id=${user.user_id}&other_user_id=${targetUserId}`,
            user.token
        );
        const status = (statusData.status || 'NONE') as FriendshipStatus;
        setFriendStatus(status);
    } catch (statusError: any) {
        console.warn('[FRONTEND: Profile] Failed to load status, defaulting to NONE:', statusError.message);
        setFriendStatus('NONE');
    }
} else if (isOwnProfile) {
    console.log('[FRONTEND: Profile] Viewing own profile, skipping status fetch');
}
```

#### 3c. Hide Action Buttons When Viewing Own Profile
```typescript
// Lines 345-360
{!isOwnProfile && (
    <View style={styles.actionSection}>
        {friendStatus === 'NONE' ? (
            <TouchableOpacity
                style={[styles.actionButton, styles.addButton]}
                onPress={handleAddFriend}
                disabled={isActionLoading}
            >
                {/* ... button content ... */}
            </TouchableOpacity>
        ) : friendStatus === 'PENDING_SENT' ? (
            // ... cancel request button
        ) : friendStatus === 'PENDING_RECEIVED' ? (
            // ... accept/reject side-by-side buttons
        ) : friendStatus === 'FRIENDS' ? (
            // ... remove friend button
        ) : null}
    </View>
)}
```

**Reason:** Prevents showing "Add Friend" button on user's own profile

**Impact:** ✅ Better UX, avoids nonsensical friend requests to self

---

### 4. Implemented Full Friend Request Lifecycle
**File:** `app/user/[id].tsx`  
**Lines:** 185-250

#### 4a. Cancel Request Handler (PENDING_SENT State)
```typescript
const handleCancelRequest = async () => {
    if (!user?.user_id || !targetUserId || !user?.token) return;

    setIsActionLoading(true);
    try {
        console.log('[FRONTEND: Profile] Cancelling friend request to:', targetUserId);

        await authenticatedFetch(
            `/social/friendship`,
            user.token,
            {
                method: 'DELETE',
                body: JSON.stringify({
                    user_id: user.user_id,
                    friend_id: targetUserId,
                }),
            }
        );

        console.log('[FRONTEND: Profile] ✓ Friend request cancelled');
        setFriendStatus('NONE');
        showToast('Request cancelled', 'success');
    } catch (error: any) {
        console.error('[FRONTEND: Profile] Cancel request error:', error.message);
        showToast(error.message || 'Failed to cancel request', 'error');
    } finally {
        setIsActionLoading(false);
    }
};
```

#### 4b. Accept Request Handler (PENDING_RECEIVED State)
```typescript
const handleAcceptRequest = async () => {
    if (!user?.user_id || !targetUserId || !user?.token) return;

    setIsActionLoading(true);
    try {
        console.log('[FRONTEND: Profile] Accepting friend request from:', targetUserId);

        await authenticatedFetch(
            `/social/accept`,
            user.token,
            {
                method: 'POST',
                body: JSON.stringify({
                    user_id: user.user_id,
                    friend_id: targetUserId,
                }),
            }
        );

        console.log('[FRONTEND: Profile] ✓ Friend request accepted');
        setFriendStatus('FRIENDS');
        showToast('Friend request accepted!', 'success');
    } catch (error: any) {
        console.error('[FRONTEND: Profile] Accept request error:', error.message);
        showToast(error.message || 'Failed to accept request', 'error');
    } finally {
        setIsActionLoading(false);
    }
};
```

#### 4c. UI State Buttons
```typescript
// Shows appropriate button based on friendship status
{friendStatus === 'NONE' ? (
    <TouchableOpacity ... onPress={handleAddFriend}>
        <Text>Add Friend</Text>
    </TouchableOpacity>
) : friendStatus === 'PENDING_SENT' ? (
    <TouchableOpacity ... onPress={handleCancelRequest}>
        <Text>Cancel Request</Text>
    </TouchableOpacity>
) : friendStatus === 'PENDING_RECEIVED' ? (
    <View style={styles.requestActions}>
        <TouchableOpacity ... onPress={handleAcceptRequest}>
            <Text>Accept</Text>
        </TouchableOpacity>
        <TouchableOpacity ... onPress={handleCancelRequest}>
            <Text>Reject</Text>
        </TouchableOpacity>
    </View>
) : friendStatus === 'FRIENDS' ? (
    <TouchableOpacity ... onPress={handleRemoveFriend}>
        <Text>Friends</Text>
    </TouchableOpacity>
) : null}
```

#### 4d. Updated Styles
**File:** `app/user/[id].tsx`  
**Lines:** ~500-530

Added missing button styles:
```typescript
cancelButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.borderColor,
},
cancelButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.lightText,
},
```

Also added `error` color to COLORS object:
```typescript
const COLORS = {
    background: '#000000',
    surface: '#111111',
    purple: '#8B2CFF',
    white: '#FFFFFF',
    greyText: '#444444',
    lightText: '#A0A0A0',
    borderColor: '#333333',
    error: '#EF4444',  // ← ADDED
};
```

**Impact:** ✅ Full bidirectional friend request flow with accept/reject

---

### 5. Quiet API Client Error Logging
**File:** `utils/apiClient.ts`  
**Lines:** 45-60

```diff
  if (!response.ok) {
      let errorMessage = responseText;
      try {
          const errorData = JSON.parse(responseText);
          errorMessage = errorData.detail || errorData.message || responseText;
      } catch (e) {
          // Response is not JSON, use raw text
      }

-     console.error(`[API_CLIENT] Error: HTTP ${response.status} - ${errorMessage}`);
+     // Only log 5xx errors as critical failures. 4xx are expected application-level errors.
+     if (response.status >= 500) {
+         console.error(`[API_CLIENT] Server Error: HTTP ${response.status} - ${errorMessage}`);
+     } else {
+         console.debug(`[API_CLIENT] HTTP ${response.status}: ${errorMessage}`);
+     }
      throw new Error(`HTTP ${response.status}: ${errorMessage}`);
  }
```

```diff
  } catch (error: any) {
-     console.error('[API_CLIENT] ✗ Request failed:', error.message);
+     // Don't double-log errors - they're already logged in the !response.ok check
      throw error;
  }
```

**Reason:** Reduces console noise - 4xx errors are normal application-level responses, not server failures

**Impact:** ✅ Cleaner console logs, easier debugging

---

## Session 2: Backend Error Handling & DynamoDB Fixes

### 1. Enhanced Imports & Error Handling Setup
**File:** `microservices/social/main.py`  
**Lines:** 1-13

```python
from datetime import datetime, timezone
from decimal import Decimal  # ← ADDED

from botocore.exceptions import ClientError
from boto3.dynamodb.conditions import Key, Attr
from fastapi import FastAPI, APIRouter, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import httpx                 # ← ADDED
import json                  # ← ADDED
import traceback             # ← ADDED
import os
from dynamo import social_graph_table
```

**Reason:** Required for Decimal serialization, comprehensive error tracing, and async HTTP calls

---

### 2. Added Decimal Conversion Utility
**File:** `microservices/social/main.py`  
**Lines:** 18-40

```python
def convert_decimals(obj):
    """
    Recursively convert Decimal objects to float/int for JSON serialization.
    DynamoDB returns numbers as Decimal, which json.dumps() cannot serialize.
    """
    if isinstance(obj, list):
        return [convert_decimals(i) for i in obj]
    elif isinstance(obj, dict):
        return {k: convert_decimals(v) for k, v in obj.items()}
    elif isinstance(obj, Decimal):
        # Convert Decimal to int if it's a whole number, otherwise float
        if obj % 1 == 0:
            return int(obj)
        return float(obj)
    return obj
```

**Reason:** DynamoDB returns numbers as `Decimal` objects which `json.dumps()` cannot serialize. This utility recursively converts them.

**Impact:** ✅ Prevents `TypeError: Object of type Decimal is not JSON serializable`

---

### 3. Enhanced GET /enriched-friends Endpoint
**File:** `microservices/social/main.py`  
**Lines:** 135-230

Complete rewrite with comprehensive error handling:

```python
@router.get("/enriched-friends")
async def get_friends_enriched(user_id: str):
    """
    Return all accepted friends for a user with enriched profile data.
    Fetches friend profiles from the user service.
    Endpoint: GET /social/enriched-friends?user_id={user_id}
    """
    print(f"[SOCIAL_SVC] Fetching enriched friends for user_id: {user_id}")
    
    try:
        # Validate input
        if not user_id:
            raise ValueError("user_id must be provided")
        
        # Get friend IDs from social graph
        print(f"[SOCIAL_SVC] Querying social graph for friends of {user_id}")
        resp = social_graph_table.query(
            KeyConditionExpression=Key("PK").eq(f"USER#{user_id}"),
            FilterExpression=Attr("status").eq("FRIENDS"),  # ← Only FRIENDS, not PENDING
        )
        
        # Extract friend IDs from DynamoDB items with safe key access
        items = resp.get("Items", [])
        print(f"[SOCIAL_SVC] Query returned {len(items)} items")
        
        friend_ids = []
        for item in items:
            try:
                sk = item.get("SK", "")  # ← Safe .get() instead of bracket access
                if sk:
                    friend_id = sk.removeprefix("FRIEND#")
                    friend_ids.append(friend_id)
            except Exception as item_err:
                print(f"[SOCIAL_SVC] Error parsing item: {item_err}, item: {item}")
        
        print(f"[SOCIAL_SVC] Extracted {len(friend_ids)} friend IDs, fetching profiles...")

        if not friend_ids:
            print(f"[SOCIAL_SVC] No friends found for user {user_id}")
            return {"user_id": user_id, "friends": []}

        # Fetch profiles from user service
        enriched_friends = []
        async with httpx.AsyncClient(timeout=10) as client:
            for friend_id in friend_ids:
                try:
                    profile_url = f"{USER_SERVICE_URL}/user/profile?user_id={friend_id}"
                    print(f"[SOCIAL_SVC] Fetching profile from: {profile_url}")
                    
                    profile_resp = await client.get(profile_url)
                    
                    if profile_resp.status_code == 200:
                        try:
                            profile = profile_resp.json()
                            print(f"[SOCIAL_SVC] Profile response for {friend_id}: {profile}")
                            
                            enriched_friends.append({
                                "user_id": profile.get("user_id", friend_id),
                                "username": profile.get("username", ""),
                                "first_name": profile.get("first_name", ""),
                                "last_name": profile.get("last_name", ""),
                                "profile_picture_url": profile.get("profile_picture_url") or None,
                                "created_at": profile.get("created_at"),
                            })
                            print(f"[SOCIAL_SVC] ✓ Fetched profile for friend {friend_id}")
                        except json.JSONDecodeError as json_err:
                            print(f"[SOCIAL_SVC] Failed to parse JSON: {json_err}")
                            enriched_friends.append({"user_id": friend_id})
                    else:
                        error_detail = profile_resp.text if profile_resp.text else "Unknown error"
                        print(f"[SOCIAL_SVC] Failed to fetch profile: HTTP {profile_resp.status_code} - {error_detail}")
                        enriched_friends.append({"user_id": friend_id})
                        
                except Exception as profile_err:
                    print(f"[SOCIAL_SVC] Error fetching profile: {type(profile_err).__name__}: {profile_err}")
                    traceback.print_exc()  # ← Full stack trace
                    enriched_friends.append({"user_id": friend_id})

        print(f"[SOCIAL_SVC] ✓ Enriched friends retrieved: {len(enriched_friends)} profiles")
        
        # Convert Decimals to JSON-serializable types
        result = {"user_id": user_id, "friends": enriched_friends}
        result = convert_decimals(result)  # ← Prevent Decimal serialization errors
        return result

    except Exception as e:
        error_msg = f"{type(e).__name__}: {str(e)}"
        print(f"[SOCIAL_SVC] ✗ Error fetching enriched friends: {error_msg}")
        traceback.print_exc()  # ← Full stack trace to logs
        
        # Return detailed error response
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch friends: {error_msg}"  # ← Actual error in response
        )
```

**Key Improvements:**
- ✅ Safe key access: `item.get("SK", "")` instead of `item["SK"]`
- ✅ Decimal conversion: `convert_decimals()` before JSON return
- ✅ Full error tracing: `traceback.print_exc()` captures stack trace
- ✅ Detailed error messages: HTTPException includes actual error type and message
- ✅ Handles JSON parse errors: Separate try/catch for profile response parsing
- ✅ Graceful degradation: Returns partial results if user service fails
- ✅ Validation: Checks user_id is provided before querying

---

### 4. Enhanced All Other Endpoints with Error Handling
**File:** `microservices/social/main.py`

Applied the same pattern to all 8 endpoints:
- `POST /request` (lines ~70-92)
- `POST /accept` (lines ~93-118)
- `POST /reject` (lines ~119-132)
- `DELETE /friendship` (lines ~233-244)
- `GET /friends` (lines ~109-127)
- `GET /pending` (lines ~245-274)
- `GET /status` (lines ~275-301)
- `GET /status/{target_user_id}` (lines ~302-342)

Each now has:
```python
try:
    # ... endpoint logic with safe .get() access ...
    result = convert_decimals(result)  # Before returning
    return result
except HTTPException:
    raise  # Re-raise known HTTP errors
except Exception as e:
    error_msg = f"{type(e).__name__}: {str(e)}"
    print(f"[SOCIAL_SVC] Error: {error_msg}")
    traceback.print_exc()
    raise HTTPException(status_code=500, detail=f"Failed: {error_msg}")
```

---

### 5. Improved Health Check Endpoints
**File:** `microservices/social/main.py`  
**Lines:** ~345-352

Enhanced root and health endpoints:
```python
@app.get("/")
def root():
    return {"service": "social", "status": "running", "version": "1.0.0"}

@app.get("/health")
def health():
    return {"ok": True, "service": "social"}
```

**Reason:** Better service identification when debugging

---

## Session 3: Docker/ECS Deployment Fixes

### 1. Added httpx to Dependencies
**File:** `microservices/social/requirements.txt`

```diff
  fastapi==0.115.12
  uvicorn[standard]==0.30.6
  boto3==1.37.11
  python-dotenv==1.0.1
+ httpx==0.27.0
```

**Reason:** Required for async HTTP calls to user service. Missing dependency caused `ModuleNotFoundError: No module named 'httpx'`

**Version Choice:** `0.27.0` is latest stable with full async/await support

---

### 2. Added Cross-Service URL to Terraform ECS Configuration
**File:** `terraform/environments/dev/main.tf`  
**Lines:** 440-461

```hcl
module "microservice_social" {
  source     = "../../modules/microservices/social"
  depends_on = [null_resource.build_microservice_images]

  service_name    = local.microservices.social.service_name
  image           = local.microservices.social.image
  port            = local.microservices.social.port
  cluster_id      = aws_ecs_cluster.dev.name
  subnets         = [aws_subnet.dev_a.id, aws_subnet.dev_b.id]
  security_groups = [aws_security_group.microservices.id]
  environment = {
    SERVICE_NAME          = local.microservices.social.service_name
    SERVICE_PORT          = tostring(local.microservices.social.port)
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    SOCIAL_GRAPH_TABLE    = "SocialGraph"
+   USER_SERVICE_URL      = "http://host.docker.internal:${local.microservices.user.port}"
  }
}
```

**Reason:** 
- Social microservice needs to know how to reach user service
- `host.docker.internal` allows ECS container to reach host services
- Uses terraform interpolation to get correct user service port dynamically

**Impact:** ✅ Enables cross-service HTTP communication in Docker/LocalStack

---

### 3. Verified Networking Logic
**File:** `microservices/social/main.py`  
**Line:** 16

```python
USER_SERVICE_URL = os.getenv("USER_SERVICE_URL", "http://localhost:3001")
```

**Why This Works:**
- Pulls environment variable from ECS task definition
- Defaults to localhost:3001 for local development
- Used safely in async HTTP calls (lines 247-255)

---

## Architecture Notes

### Bidirectional Friendship Model
The application implements a Facebook/BeReal-style mutual friendship model:

```
When User A sends friend request to User B:
┌─────────────────────────────┐
│ DynamoDB SocialGraph Table  │
├─────────────────────────────┤
│ PK: USER#A                  │
│ SK: FRIEND#B                │
│ status: PENDING             │
│ initiated_by: A             │
├─────────────────────────────┤
│ PK: USER#B                  │
│ SK: FRIEND#A                │
│ status: PENDING             │
│ initiated_by: A             │
└─────────────────────────────┘

When B accepts:
┌─────────────────────────────┐
│ Both records updated to:     │
│ status: FRIENDS             │
│ (initiated_by removed)      │
└─────────────────────────────┘

When querying enriched-friends:
- Only returns status = "FRIENDS"
- Fetches profiles from user service
- Returns: [{ user_id, username, first_name, last_name, profile_picture_url, created_at }]
```

---

## Testing Checklist

After deployment, verify:

- [ ] Frontend can view own profile without showing "Add Friend" button
- [ ] Can send friend requests (button shows "Cancel Request")
- [ ] Received friend requests show "Accept" and "Reject" buttons
- [ ] After accepting, shows "Friends" button with remove option
- [ ] `/social/enriched-friends` returns full friend profiles with pictures
- [ ] API errors include detailed error messages (not generic 500)
- [ ] No "No route named 'profile' exists" warnings on app startup
- [ ] Social microservice container starts without `ModuleNotFoundError`
- [ ] Cross-service HTTP calls succeed (no timeout errors)

---

## Files Modified Summary

| File | Changes | Type |
|------|---------|------|
| `app/_layout.tsx` | Removed dead `name="profile"` route | Bug fix |
| `app/(tabs)/discover.tsx` | Renamed from `Discover.tsx` | Convention |
| `app/(tabs)/_layout.tsx` | Updated route name to `"discover"` | Convention |
| `app/user/[id].tsx` | Added self-profile detection, full friend lifecycle, styles | Feature + Bug fix |
| `utils/apiClient.ts` | Reduced error logging for 4xx status codes | Enhancement |
| `microservices/social/main.py` | Added error handling, Decimal conversion, safe key access | Critical fix |
| `microservices/social/requirements.txt` | Added `httpx==0.27.0` | Dependency |
| `terraform/environments/dev/main.tf` | Added `USER_SERVICE_URL` to social service env | Deployment fix |

---

## Commits

See accompanying `GIT_COMMIT.md` for detailed commit messages.
