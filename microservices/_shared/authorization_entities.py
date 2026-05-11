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


def user_entity(user: dict, *, friends: list[str] | None = None, close_friends: list[str] | None = None) -> dict:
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
            "friends": entity_set_attr("User", friends if friends is not None else user.get("friends", [])),
            "close_friends": entity_set_attr(
                "User",
                close_friends if close_friends is not None else user.get("close_friends", []),
            ),
        },
        "parents": [],
    }


def event_entity(event: dict, *, participants: list[str] | None = None) -> dict:
    event_id = event.get("event_id") or str(event.get("PK", "")).removeprefix("EVENT#")
    created_by = event.get("created_by") or event.get("creator_user_id") or ""
    visibility = event.get("visibility") or event.get("event_scope") or "FRIEND_CIRCLE"
    participant_values = participants if participants is not None else event.get("participants", [])
    attrs = {
        "created_by": entity_identifier_attr("User", created_by),
        "visibility": string_attr(str(visibility).upper()),
        "participants": entity_set_attr("User", participant_values),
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
