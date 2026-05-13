permit (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
);

forbid (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
)
when {
  context.visibility == "GLOBAL_BUBBLE" &&
  !(principal.account_type in ["BUSINESS", "INFLUENCER"])
};

forbid (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
)
when {
  principal.account_type == "NORMAL" &&
  !context.has_posted_today
};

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

permit (
  principal,
  action == Bubble::Action::"EventRSVP",
  resource
)
when {
  resource.created_by != principal &&
  (
    (resource.visibility == "FRIEND_CIRCLE" && resource.created_by in principal.friends) ||
    (resource.visibility == "CLOSE_CIRCLE" && resource.created_by in principal.close_friends) ||
    resource.visibility == "GLOBAL_BUBBLE"
  )
};
