permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "FRIEND_CIRCLE" &&
  resource.created_by in principal.friend_group
};
