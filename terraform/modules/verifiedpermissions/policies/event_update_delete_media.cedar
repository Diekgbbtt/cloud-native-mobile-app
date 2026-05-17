permit (
  principal,
  action in [
    Bubble::Action::"EventUpdate",
    Bubble::Action::"EventDelete",
    Bubble::Action::"EventUploadMedia"
  ],
  resource
)
when { resource.created_by == principal };
