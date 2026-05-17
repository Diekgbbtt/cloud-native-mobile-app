permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.created_by in principal.friend_group };
