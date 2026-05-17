permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource in principal.friend_group };
