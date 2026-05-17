permit (
  principal,
  action in [
    Bubble::Action::"UserUpdate",
    Bubble::Action::"UserDelete",
    Bubble::Action::"UserUpdateLocation",
    Bubble::Action::"UserUploadProfileMedia"
  ],
  resource
)
when { principal == resource };
