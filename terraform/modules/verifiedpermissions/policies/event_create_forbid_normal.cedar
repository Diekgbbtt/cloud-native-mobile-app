forbid (
  principal,
  action == Bubble::Action::"EventCreate",
  resource == Bubble::EventsContainer::"events"
)
when {
  context.visibility == "GLOBAL_BUBBLE" &&
  (principal.account_type == "NORMAL" || principal.account_type == "USER") &&
  !context.has_posted_today
};
