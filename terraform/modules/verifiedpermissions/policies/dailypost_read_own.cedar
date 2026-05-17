permit (
  principal,
  action == Bubble::Action::"DailyPostReadOwn",
  resource
)
when { resource.created_by == principal };
