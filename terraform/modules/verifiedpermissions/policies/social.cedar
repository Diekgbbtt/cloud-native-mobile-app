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
);

permit (
  principal,
  action == Bubble::Action::"SocialDeleteFriend",
  resource
)
when { resource in principal.friend_group };

permit (
  principal,
  action == Bubble::Action::"SocialReadFriends",
  resource
)
when { principal == resource };
