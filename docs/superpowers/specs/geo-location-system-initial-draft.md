### 1. Core APIs you need (mapped to your use cases)
✅ Use case A — “Get coordinates + address from place name”

👉 Use: Geocoding API (forward geocoding)

Endpoint

GET https://api.geoapify.com/v1/geocode/search

Why

Converts name / address → coordinates + structured address
✅ Use case B — “Autocomplete / fast search by name”

👉 Use: Address Autocomplete API

Endpoint

GET https://api.geoapify.com/v1/geocode/autocomplete

Why

Returns fast suggestions for partial input (places + addresses)
Designed for real-time search UX
✅ Use case C — “Fetch multiple places efficiently”

👉 Use: Places API (optional but powerful)

Endpoint

GET https://api.geoapify.com/v2/places

Why

Query multiple POIs by category + location filters
Supports radius, bounding box, etc.
### 2. API contracts (your backend abstraction)

I’ll define clean contracts you can expose internally.

### Contract 1 — Resolve place by name
Input
type GetPlaceRequest = {
  query: string;          // "ETH Zurich", "Starbucks Zurich"
  limit?: number;         // default: 5
  bias?: {
    lat: number;
    lon: number;
    radiusMeters?: number;
  };
};
External call
GET /v1/geocode/search
  ?text={query}
  &limit={limit}
  &bias=proximity:{lon},{lat}
  &apiKey=KEY

👉 Free-form search supported (name, address, etc.)

Response (normalized)
type Place = {
  name: string;
  formattedAddress: string;
  lat: number;
  lon: number;
  country?: string;
  city?: string;
  confidence?: number;
};

type GetPlaceResponse = Place[];
Notes
Returns:
coordinates
formatted + structured address
confidence score
Works even with imprecise input
### Contract 2 — Autocomplete (fast search UX)
Input
type AutocompleteRequest = {
  text: string;       // partial input: "eth zuri"
  limit?: number;
  bias?: {
    lat: number;
    lon: number;
  };
};
External call
GET /v1/geocode/autocomplete
  ?text={text}
  &limit={limit}
  &apiKey=KEY

Example:

.../autocomplete?text=Gabelsbergerstr%2014%2C%20Regensburg

Response
type AutocompleteSuggestion = {
  name: string;
  formatted: string;
  lat: number;
  lon: number;
  category?: string;   // POI type (restaurant, university, etc.)
};

type AutocompleteResponse = AutocompleteSuggestion[];
Key behavior
Returns both addresses + places (POIs)
Supports real-time typing UX
Includes category for places
### Contract 3 — Fetch multiple places (filtered search)
Input
type SearchPlacesRequest = {
  categories: string[];     // e.g. ["catering.restaurant"]
  center: {
    lat: number;
    lon: number;
  };
  radiusMeters: number;
  limit?: number;
};
External call
GET /v2/places
  ?categories={categories}
  &filter=circle:{lon},{lat},{radius}
  &limit={limit}
  &apiKey=KEY
Response
type PlaceSearchResult = {
  name: string;
  address: string;
  lat: number;
  lon: number;
  categories: string[];
};

type SearchPlacesResponse = PlaceSearchResult[];
Notes
Requires at least one category filter
Ideal for:
“restaurants near X”
“all cafes in radius”
### 3. Performance strategy (important for your use case)

You said: “fetch fast multiple places filtering by name”

👉 Best architecture:

🔥 Combine APIs
Autocomplete API 
fast prefix search
Geocoding API
precise resolution
(Optional) Places API
bulk retrieval
⚡ Optimization tips
Use autocomplete for typing (debounced ~200ms)
Cache results (Geoapify allows storage)
Use bias=proximity for relevance
Limit results (limit=5–10)
### 4. TypeScript integration
Option A — raw REST (recommended)
const res = await fetch(
  `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(q)}&apiKey=KEY`
);
const data = await res.json();
Option B — UI library (if frontend)

👉 Geoapify Geocoder Autocomplete

TS/JS autocomplete widget
wraps the API
plug-and-play UI
Option C — generate client

👉 Use OpenAPI spec

auto-generate TS client
fully typed contracts
### 5. Minimal architecture (recommended)
Frontend
  ↓
Your Backend (API gateway)
  ↓
Geoapify APIs

Expose:

/places/search
/places/autocomplete
/places/resolve

👉 This avoids vendor lock-in and keeps contracts stable.

API key: 0c48fab2e2fb4f6dbb6351d73ca8be14