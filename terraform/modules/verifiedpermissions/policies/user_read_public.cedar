permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource.visibility == "PUBLIC" };
