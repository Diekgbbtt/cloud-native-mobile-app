permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.owner_visibility == "PUBLIC" };
