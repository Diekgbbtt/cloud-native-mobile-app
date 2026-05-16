permit (
  principal,
  action == Bubble::Action::"DailyPostCreate",
  resource == Bubble::DailyPostsContainer::"daily-posts"
);

permit (
  principal,
  action == Bubble::Action::"DailyPostUploadMedia",
  resource
)
when { resource.created_by == principal };
