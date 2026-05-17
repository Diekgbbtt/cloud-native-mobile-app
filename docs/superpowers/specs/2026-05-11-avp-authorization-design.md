# AVP Authorization Design

## Goal

Introduce centralized business authorization across backend services using Amazon Verified Permissions (AVP) and Cedar policies. This extends existing Cognito-backed authentication with application-level authorization decisions based on the PARC model.

Target services:
- `user`
- `event`
- `social`
- `dailypost`
- `feed` (self-scope only, no AVP decision calls)

The system is for development settings only at this stage and will be deployed directly as a complete cutover.

## Current State

The backend currently relies primarily on authentication and inconsistent caller handling:
- `event` decodes the bearer token and extracts `sub`
- `user`, `social`, `dailypost`, and `feed` still accept caller-controlled `user_id` inputs on many endpoints
- business authorization rules are implemented ad hoc in service code, if at all

This leaves read operations especially exposed, which is part of the primary threat model:
- unauthorized reads of events
- unauthorized reads of daily posts
- unauthorized reads of user profiles

## Chosen Architecture

### Authentication boundary

Authentication remains outside AVP:
- API/authentication validates the Cognito JWT
- each service decodes the JWT locally and extracts `sub`
- the decoded `sub` becomes the application principal identifier

### Authorization boundary

Authorization is centralized in AVP:
- services load the relevant domain facts from DynamoDB
- services construct explicit Cedar principal/resource/entities/context inputs
- services call `verifiedpermissions.is_authorized(...)`
- AVP returns `ALLOW` or `DENY`
- denied requests return `403`

### Why `IsAuthorized`

The design uses `IsAuthorized`, not `IsAuthorizedWithToken`.

Reasons:
- the application already has trusted JWT validation upstream
- the services already decode `sub`
- the application owns the business entity graph and relationship facts
- the design keeps authentication and business authorization cleanly separated

This means a Cognito AVP identity source is not required at runtime in phase 1.

## Domain Model

### Core Cedar entities

- `User`
- `Event`
- `DailyPost`
- `EventsContainer`
- `DailyPostsContainer`
- `AdsContainer`
- `CategoriesContainer`
- `LogContainer`

### Entity attributes

#### `User`

- `account_type`
- `visibility`
- `status`
- `friends`
- `close_friends`

`friends` and `close_friends` are core authorization attributes and must be populated from the application social graph at request time.

#### `Event`

- `created_by`
- `visibility`
- `event_type`
- `participant_limit`
- `participants`

There is no separate `Invite` entity in phase 1. Event interaction decisions derive from:
- event attributes
- friendship relationships
- participation state

#### `DailyPost`

- `created_by`
- `expires_at`

### Containers

Stable containers are used to avoid synthetic ephemeral resources for collection-level create semantics:
- `EventsContainer`
- `DailyPostsContainer`
- `AdsContainer`
- `CategoriesContainer`
- `LogContainer`

## PARC Mapping

Every AVP authorization call follows:
- `Principal`: authenticated caller from JWT `sub`
- `Action`: explicit Cedar action id
- `Resource`: concrete entity or stable container
- `Context`: transient request-only values

Core relationship facts like friendship and ownership belong in entities, not just in context.

## Action Model

### User actions

- `Action::"UserRead"`
- `Action::"UserUpdate"`
- `Action::"UserDelete"`
- `Action::"UserUpdateLocation"`
- `Action::"UserUploadProfileMedia"`

### Event actions

- `Action::"EventCreate"`
- `Action::"EventRead"`
- `Action::"EventUpdate"`
- `Action::"EventDelete"`
- `Action::"EventRSVP"`
- `Action::"EventUploadMedia"`

### Daily post actions

- `Action::"DailyPostCreate"`
- `Action::"DailyPostReadOwn"`
- `Action::"DailyPostReadUserPost"`
- `Action::"DailyPostUploadMedia"`

### Social actions

- `Action::"SocialSendRequest"`
- `Action::"SocialAcceptRequest"`
- `Action::"SocialRejectRequest"`
- `Action::"SocialDeleteFriend"`
- `Action::"SocialReadFriends"`

## Service Responsibilities

### `user`

Protected by AVP for reads and mutations.

Rules:
- self read allowed
- public user read allowed
- friend read allowed
- self update/delete/location/media only

### `event`

Protected by AVP for reads and mutations.

Rules:
- any authenticated user may create events, subject to capability checks
- creator may update/delete/upload media
- event reads depend on visibility and friendship structure
- RSVP depends on readable event access and non-creator status

### `dailypost`

Protected by AVP for reads and mutations.

Rules:
- authenticated users may create
- own post reads allowed
- target post reads allowed for self, public owner, or friend owner

### `social`

Protected by AVP for social-graph actions.

Rules:
- cannot send request to self
- accept/reject only for incoming requests
- friendship deletion only for valid friendship counterpart

### `feed`

The `feed` service does not call AVP.

Reason:
- it assembles feed structures from the caller's own friend/close-friend graph
- the checks are structural and self-scoped, not independent business authorization over arbitrary resources

Required behavior:
- derive effective `user_id` from JWT `sub`
- reject or ignore caller-supplied user identity
- do not expose another user's feed surface

## Feed Semantics

Current `feed` behavior:
- `/inner-circle` aggregates active daily posts from close friends and upcoming `CLOSE_CIRCLE` events
- `/friend-circle` aggregates upcoming `FRIEND_CIRCLE` events from friends
- `/around` and `/beyond` aggregate globally visible events using location/radius logic

Because these structures are built from the caller's own graph and location scope, feed authorization remains:
- authenticated self-scope only

No dedicated Cedar feed actions are required.

## Shared Python Contract

Add shared authorization support under:
- `microservices/_shared/authn.py`
- `microservices/_shared/authorization.py`
- `microservices/_shared/authorization_entities.py`

### `authn.py`

Responsibilities:
- extract bearer token
- decode JWT payload
- return caller `sub`

### `authorization.py`

Responsibilities:
- create boto3 Verified Permissions client
- expose one high-level `authorize(...)` helper
- translate AVP denials into `403`
- centralize endpoint config, timeouts, and audit logging

Suggested interface:

```python
authorize(
    principal: dict,
    action: str,
    resource: dict,
    entities: list[dict] | None = None,
    context: dict | None = None,
) -> None
```

### `authorization_entities.py`

Responsibilities:
- build Cedar entity payloads for `User`, `Event`, `DailyPost`, and containers
- convert domain values into AVP-compatible typed values

## Cedar Policy Strategy

Policies should be organized by reusable rule family, not by endpoint.

### User rules

- self-read permit
- public-user read permit
- friend-read permit
- self-mutation permit

### Event rules

- authenticated create permit on `EventsContainer`
- creator mutation permit
- read permit for:
  - creator
  - friend-circle visibility when creator is in `principal.friends`
  - close-circle visibility when creator is in `principal.close_friends`
  - global-bubble visibility
- RSVP permit if caller is not creator and may access the event

### Daily post rules

- authenticated create permit on `DailyPostsContainer`
- own-read permit
- target-post read permit for:
  - self
  - public owner
  - friend owner

### Social rules

- send-request permit when principal != target
- accept/reject permit when request direction is valid
- delete-friend permit when target is in principal friendship set

### Keep out of Cedar in phase 1

The following stay in service code:
- payload validation
- duplicate RSVP protection
- participant-limit enforcement
- event expiry checks
- pagination logic
- geographic calculations

## Terraform and LocalStack

Create a dedicated Terraform module:
- `terraform/modules/verifiedpermissions/main.tf`
- `terraform/modules/verifiedpermissions/variables.tf`
- `terraform/modules/verifiedpermissions/outputs.tf`

Add checked-in AVP assets:
- `terraform/modules/verifiedpermissions/schema/cedar-schema.json`
- `terraform/modules/verifiedpermissions/policies/*.cedar`

Provision:
- one `aws_verifiedpermissions_policy_store`
- one `aws_verifiedpermissions_schema`
- multiple `aws_verifiedpermissions_policy`

No AVP identity source is required for phase 1 runtime.

### LocalStack behavior

The LocalStack deployment must still be full, direct, and atomic in development.

Important nuance:
- LocalStack documents limited schema/policy validation support
- this affects validation confidence, not rollout strategy

Therefore:
- AVP provisioning is still applied as one coherent change
- services are deployed directly against the new authorization stack
- semantic verification should come from smoke tests rather than provider validation alone

## Runtime Configuration

Protected services require:
- `AVP_POLICY_STORE_ID`
- `AVP_ENABLED`
- `AVP_ENDPOINT_URL`
- `AWS_REGION`

Target services:
- `user`
- `event`
- `social`
- `dailypost`

`feed` only needs the shared caller extraction logic.

## Direct Deployment Strategy

Because this is a development environment, there is no staged rollout plan.

Expected cutover shape:
- add Terraform AVP resources
- add Cedar schema and policies
- add shared Python authorization support
- instrument target services
- deploy directly in one full environment update

## Risks and Constraints

### Main correctness risk

LocalStack may accept schema/policy combinations that AWS would reject under stricter validation.

Mitigation:
- keep the schema small and explicit
- keep policies modular
- add allow/deny smoke tests using `is_authorized`

### Main application risk

If caller identity remains accepted from request parameters after the cutover, authorization correctness is undermined.

Mitigation:
- derive caller identity from JWT in all protected services
- reject mismatches during transition
- remove public `user_id` inputs where possible

## Summary

The final design is:
- Cognito remains the authentication mechanism
- services decode JWT `sub`
- services call AVP `IsAuthorized`
- Cedar policies express business authorization rules
- friendships are modeled as first-class `User` attributes
- feed remains self-scoped and does not call AVP
- LocalStack deployment is direct and atomic in development
