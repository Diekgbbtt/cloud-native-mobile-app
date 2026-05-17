permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.created_by == principal };
