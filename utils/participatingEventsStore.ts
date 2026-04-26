export interface ParticipatingEventRecord {
    event_id: string;
    title: string;
    description?: string;
    location: string;
    start_time: string;
    event_type: string;
    created_by: string;
    created_by_username?: string;
    created_at: string;
    participant_limit?: number;
    radius?: number;
    viewer_rsvp?: 'ATTEND' | 'DECLINE' | 'MAYBE' | null;
}

const participatingEventsByUser: Record<string, ParticipatingEventRecord[]> = {};

export function addParticipatingEvent(userId: string, event: ParticipatingEventRecord) {
    const current = participatingEventsByUser[userId] ?? [];
    const withoutDuplicate = current.filter((item) => item.event_id !== event.event_id);
    participatingEventsByUser[userId] = [
        { ...event, viewer_rsvp: 'ATTEND' },
        ...withoutDuplicate,
    ];
}

export function removeParticipatingEvent(userId: string, eventId: string) {
    const current = participatingEventsByUser[userId] ?? [];
    participatingEventsByUser[userId] = current.filter((item) => item.event_id !== eventId);
}

export function getParticipatingEvents(userId: string): ParticipatingEventRecord[] {
    return [...(participatingEventsByUser[userId] ?? [])];
}