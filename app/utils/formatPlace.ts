export type PlaceForDisplay = {
    name: string;
    city?: string | null;
    country?: string | null;
};

export const formatPlace = (p: PlaceForDisplay): string =>
    [p.name, p.city || undefined, p.country || undefined].filter(Boolean).join(', ');
