export type AppNotificationType =
  | 'EVENT_PING'
  | 'NEWSLETTER'
  | 'FRIEND_REQUEST'
  | 'DAILY_POST';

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

export type AppNotification =
  | EventPingNotification
  | NewsletterNotification
  | FriendRequestNotification
  | DailyPostNotification;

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
    default:
      return 'You have a new notification';
  }
}
