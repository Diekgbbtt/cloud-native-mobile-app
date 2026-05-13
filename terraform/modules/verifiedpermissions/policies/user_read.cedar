permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { principal == resource };

permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource.visibility == "PUBLIC" };

permit (
  principal,
  action == Bubble::Action::"UserRead",
  resource
)
when { resource in principal.friends };
