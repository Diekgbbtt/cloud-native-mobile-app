permit (
  principal,
  action == Bubble::Action::"SocialSendRequest",
  resource
)
when { principal != resource };

permit (
  principal,
  action in [Bubble::Action::"SocialAcceptRequest", Bubble::Action::"SocialRejectRequest"],
  resource
)
when { context.is_incoming_request };

permit (
  principal,
  action == Bubble::Action::"SocialDeleteFriend",
  resource
)
when { resource in principal.friends };

permit (
  principal,
  action == Bubble::Action::"SocialReadFriends",
  resource
)
when { principal == resource };
