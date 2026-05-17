permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { principal == resource };
