permit (
  principal,
  action == Bubble::Action::"EventRSVP",
  resource
)
when {
  resource.created_by_str != principal.user_id &&
  (
    (resource.visibility == "FRIEND_CIRCLE" && resource.created_by in principal.friend_group) ||
    (resource.visibility == "CLOSE_CIRCLE" && resource.created_by in principal.close_friend_group) ||
    resource.visibility == "GLOBAL_BUBBLE"
  )
};
