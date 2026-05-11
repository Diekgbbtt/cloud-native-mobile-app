permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "FRIEND_CIRCLE" &&
  resource.created_by in principal.friends
};

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when {
  resource.visibility == "CLOSE_CIRCLE" &&
  resource.created_by in principal.close_friends
};

permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.visibility == "GLOBAL_BUBBLE" };
