export type AppNotificationType =
  | 'EVENT_PING'
  | 'NEWSLETTER'
  | 'FRIEND_REQUEST'
  | 'DAILY_POST'
  | 'CHAT_MESSAGE'
  | 'EVENT_UPDATED'
  | 'EVENT_CANCELLED'
  | 'EVENT_RSVP';

interface BaseNotification {
  type: string;
  reference_id: string;
  [key: string]: unknown;
}

export interface EventPingNotification extends BaseNotification {
  type: 'EVENT_PING';
}

export interface NewsletterNotification extends BaseNotification {
  type: 'NEWSLETTER';
}

export interface FriendRequestNotification extends BaseNotification {
  type: 'FRIEND_REQUEST';
}

export interface DailyPostNotification extends BaseNotification {
  type: 'DAILY_POST';
}

export interface ChatMessageNotification extends BaseNotification {
  type: 'CHAT_MESSAGE';
}

export interface EventUpdatedNotification extends BaseNotification {
  type: 'EVENT_UPDATED';
}

export interface EventCancelledNotification extends BaseNotification {
  type: 'EVENT_CANCELLED';
}

export interface EventRsvpNotification extends BaseNotification {
  type: 'EVENT_RSVP';
}

export type AppNotification =
  | EventPingNotification
  | NewsletterNotification
  | FriendRequestNotification
  | DailyPostNotification
  | ChatMessageNotification
  | EventUpdatedNotification
  | EventCancelledNotification
  | EventRsvpNotification;

export default function formatNotificationMessage(type: string): string {
  switch (type as AppNotificationType) {
    case 'EVENT_PING':
      return 'A friend is going to a new event';
    case 'NEWSLETTER':
      return 'Your daily newsletter is ready';
    case 'FRIEND_REQUEST':
      return 'You have a new friend request';
    case 'DAILY_POST':
      return 'A friend shared a new post';
    case 'CHAT_MESSAGE':
      return 'You have a new message';
    case 'EVENT_UPDATED':
      return 'An event you are attending has been updated';
    case 'EVENT_CANCELLED':
      return 'An event you were attending has been cancelled';
    case 'EVENT_RSVP':
      return 'Someone is attending your event';
    default:
      return 'You have a new notification';
  }
}
