# Location Service

Provides place autocomplete for the event creation form by proxying the Geoapify Places API. Caches footprint data for event discovery optimisation. Runs on port **3008**.

---

## Responsibilities

- Proxy place autocomplete queries to Geoapify, stripping the API key server-side.
- Return structured place suggestions (name, formatted address, city, country, lat/lon).
- Cache footprints (geohash cells recently active) for Discovery tab optimisation.

---

## Why a proxy?

Geoapify requires an API key. Embedding the key in the mobile app binary exposes it to extraction. By routing autocomplete through this service, the key stays server-side and requests can be rate-limited per user.

---

## API Endpoints

All routes require a valid Cognito `IdToken` in `Authorization: Bearer <token>`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/location/autocomplete` | Place autocomplete (proxied Geoapify) |
| `GET` | `/metrics` | Prometheus metrics |

### `GET /location/autocomplete`

Query params:

| Param | Required | Description |
|---|---|---|
| `q` | Yes | Search text (e.g. "Zurich Central") |
| `lat` | No | Bias results toward this latitude |
| `lon` | No | Bias results toward this longitude |
| `limit` | No | Max results (default 5, max 10) |

Response:

```json
{
  "results": [
    {
      "name": "Zurich HB",
      "formatted_address": "Bahnhofplatz, 8001 Zürich, Switzerland",
      "city": "Zurich",
      "country": "Switzerland",
      "lat": 47.3779,
      "lon": 8.5402,
      "source": "geoapify"
    }
  ]
}
```

---

## Frontend Integration

The `PlaceAutocomplete` component in `components/PlaceAutocomplete.tsx` calls this endpoint with a **2-second debounce** and **abort-on-keystroke** using `AbortController`. This avoids sending a query for every character typed and cancels in-flight requests when the user continues typing.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `GEOAPIFY_API_KEY` | — | Geoapify Places API key |
| `GEOAPIFY_BASE_URL` | `https://api.geoapify.com` | Geoapify API base URL |
| `AWS_REGION` | `eu-west-3` | AWS region |

---

## Running Locally

```bash
cd microservices/location
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3008 --reload
```

Requires a valid `GEOAPIFY_API_KEY` environment variable. Autocomplete will return empty results if the key is missing or invalid.

OpenAPI docs at `http://localhost:3008/docs`.
