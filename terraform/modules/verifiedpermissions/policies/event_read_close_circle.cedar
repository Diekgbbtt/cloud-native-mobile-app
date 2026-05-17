permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "CLOSE_CIRCLE" &&
  resource.created_by in principal.close_friend_group
};
