permit (
  principal,
  action == Bubble::Action::"EventRead",
  resource
)
when { resource.visibility == "GLOBAL_BUBBLE" };
