forbid (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
)
when {
  context.visibility == "GLOBAL_BUBBLE" &&
  !(principal.account_type in ["BUSINESS", "INFLUENCER"])
};
