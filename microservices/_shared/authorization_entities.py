from decimal import Decimal


def entity_ref(entity_type: str, entity_id: str) -> dict:
    return {"entityType": f"Bubble::{entity_type}", "entityId": str(entity_id)}


def string_attr(value: str) -> dict:
    return {"string": str(value)}


def long_attr(value: int | str | Decimal | None) -> dict:
    if value is None:
        return {"long": 0}
    return {"long": int(value)}


def boolean_attr(value: bool) -> dict:
    return {"boolean": bool(value)}


def entity_identifier_attr(entity_type: str, entity_id: str) -> dict:
    return {"entityIdentifier": entity_ref(entity_type, entity_id)}


def entity_set_attr(entity_type: str, values: list[str]) -> dict:
    return {
        "set": [
            entity_identifier_attr(entity_type, value)
            for value in sorted({str(value) for value in values if value})
        ]
    }


def string_set_attr(values: list[str]) -> dict:
    return {"set": [{"string": str(v)} for v in sorted({str(v) for v in values if v})]}


def user_entity(user: dict, *, friends: list[str] | None = None, close_friends: list[str] | None = None, parents: list[dict] | None = None) -> dict:
    user_id = (
        user.get("user_id")
        or user.get("id")
        or str(user.get("PK", "")).removeprefix("USER#")
    )
    return {
        "identifier": entity_ref("User", user_id),
        "attributes": {
            "account_type": string_attr(user.get("account_type", "NORMAL")),
            "visibility": string_attr(
                str(user.get("visibility") or ("PUBLIC" if user.get("is_public") else "PRIVATE")).upper()
            ),
            "status": string_attr(user.get("status", "ENABLED")),
            "user_id": string_attr(user_id),
            "friend_group": entity_identifier_attr("FriendGroup", user_id),
            "close_friend_group": entity_identifier_attr("CloseFriendGroup", user_id),
        },
        "parents": parents or [],
    }


def friend_group_containers(user_id: str) -> list[dict]:
    """Returns just the FriendGroup and CloseFriendGroup container entities for a user."""
    return [
        {"identifier": entity_ref("FriendGroup", user_id), "attributes": {}, "parents": []},
        {"identifier": entity_ref("CloseFriendGroup", user_id), "attributes": {}, "parents": []},
    ]


def friend_group_entities(principal_user: dict) -> list[dict]:
    """Returns FriendGroup + CloseFriendGroup container entities plus stub User entities for each friend.

    Each friend User stub gets the principal's FriendGroup (or CloseFriendGroup) as a parent,
    enabling Cedar's entity-hierarchy `in` operator to resolve friendship checks like
    `resource.created_by in principal.friend_group`.
    """
    user_id = (
        principal_user.get("user_id")
        or principal_user.get("id")
        or str(principal_user.get("PK", "")).removeprefix("USER#")
    )
    friends: list[str] = principal_user.get("friends", [])
    close_friends: list[str] = principal_user.get("close_friends", [])

    fg = entity_ref("FriendGroup", user_id)
    cfg = entity_ref("CloseFriendGroup", user_id)

    entities: list[dict] = [
        {"identifier": fg, "attributes": {}, "parents": []},
        {"identifier": cfg, "attributes": {}, "parents": []},
    ]

    seen: set[str] = set()
    for fid in friends:
        if not fid or fid in seen:
            continue
        seen.add(fid)
        parents = [fg]
        if fid in close_friends:
            parents.append(cfg)
        entities.append({
            "identifier": entity_ref("User", fid),
            "attributes": {
                "account_type": string_attr("NORMAL"),
                "visibility": string_attr("PUBLIC"),
                "status": string_attr("ENABLED"),
                "user_id": string_attr(fid),
                "friend_group": entity_identifier_attr("FriendGroup", fid),
                "close_friend_group": entity_identifier_attr("CloseFriendGroup", fid),
            },
            "parents": parents,
        })

    for fid in close_friends:
        if not fid or fid in seen:
            continue
        seen.add(fid)
        entities.append({
            "identifier": entity_ref("User", fid),
            "attributes": {
                "account_type": string_attr("NORMAL"),
                "visibility": string_attr("PUBLIC"),
                "status": string_attr("ENABLED"),
                "user_id": string_attr(fid),
                "friend_group": entity_identifier_attr("FriendGroup", fid),
                "close_friend_group": entity_identifier_attr("CloseFriendGroup", fid),
            },
            "parents": [cfg],
        })

    return entities


def event_entity(event: dict, *, participants: list[str] | None = None) -> dict:
    event_id = event.get("event_id") or str(event.get("PK", "")).removeprefix("EVENT#")
    created_by = event.get("created_by") or event.get("creator_user_id") or ""
    visibility = event.get("visibility") or event.get("event_scope") or "FRIEND_CIRCLE"
    participant_values = participants if participants is not None else event.get("participants", [])
    attrs = {
        "created_by": entity_identifier_attr("User", created_by),
        "created_by_str": string_attr(created_by),
        "visibility": string_attr(str(visibility).upper()),
        "participant_ids": string_set_attr(participant_values),
    }
    if event.get("event_type") is not None:
        attrs["event_type"] = string_attr(event["event_type"])
    if event.get("participant_limit") is not None:
        attrs["participant_limit"] = long_attr(event["participant_limit"])
    return {
        "identifier": entity_ref("Event", event_id),
        "attributes": attrs,
        "parents": [],
    }


def daily_post_entity(post: dict, *, owner_visibility: str | None = None) -> dict:
    post_id = post.get("post_id") or str(post.get("SK", "")).removeprefix("POST#")
    attrs = {
        "created_by": entity_identifier_attr("User", post["user_id"]),
    }
    if post.get("expires_at") is not None:
        attrs["expires_at"] = long_attr(post["expires_at"])
    if owner_visibility is not None:
        attrs["owner_visibility"] = string_attr(str(owner_visibility).upper())
    return {
        "identifier": entity_ref("DailyPost", post_id),
        "attributes": attrs,
        "parents": [],
    }


def events_container_entity() -> dict:
    return {"identifier": entity_ref("EventsContainer", "events"), "attributes": {}, "parents": []}


def daily_posts_container_entity() -> dict:
    return {
        "identifier": entity_ref("DailyPostsContainer", "daily-posts"),
        "attributes": {},
        "parents": [],
    }
