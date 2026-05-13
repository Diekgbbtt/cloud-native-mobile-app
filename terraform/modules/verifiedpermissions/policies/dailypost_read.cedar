permit (
  principal,
  action == Bubble::Action::"DailyPostReadOwn",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.created_by == principal };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.owner_visibility == "PUBLIC" };

permit (
  principal,
  action == Bubble::Action::"DailyPostReadUserPost",
  resource
)
when { resource.created_by in principal.friends };
