export interface DeletedEventRecord {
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
    deleted_at: string;
}

const deletedEventsByUser: Record<string, DeletedEventRecord[]> = {};

export function addDeletedEvent(userId: string, event: Omit<DeletedEventRecord, 'deleted_at'>) {
    const current = deletedEventsByUser[userId] ?? [];
    const withoutDuplicate = current.filter((item) => item.event_id !== event.event_id);
    deletedEventsByUser[userId] = [
        { ...event, deleted_at: new Date().toISOString() },
        ...withoutDuplicate,
    ];
}

export function getDeletedEvents(userId: string): DeletedEventRecord[] {
    return [...(deletedEventsByUser[userId] ?? [])];
}
