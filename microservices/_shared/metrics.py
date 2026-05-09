import time
from prometheus_client import Counter, Histogram, generate_latest, CONTENT_TYPE_LATEST
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from fastapi import Response

_SKIP_PATHS = {"/metrics", "/health"}

_REQUEST_TOTAL = Counter(
    "http_request_total",
    "Total number of HTTP requests indexable for response code and route",
    ["route", "status_code"],
)

_REQUEST_LATENCY = Histogram(
    "http_requests_latency",
    "Time in s taken to process a request end-to-end from the application, indexable for route and status_code",
    ["route", "status_code"],
    buckets=[0.0001, 0.0025, 0.005, 0.0075, 0.01, 0.025, 0.05, 0.075, 0.1, 0.2, 0.25, 0.5, 1],
)


class LatencyMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, service_name: str):
        super().__init__(app)
        self.service_name = service_name

    async def dispatch(self, request: Request, call_next):
        if request.url.path in _SKIP_PATHS:
            return await call_next(request)

        start = time.perf_counter()
        response = await call_next(request)
        labels = {
            "route": request.url.path,
            "status_code": str(response.status_code),
        }
        _REQUEST_TOTAL.labels(**labels).inc()
        _REQUEST_LATENCY.labels(**labels).observe(time.perf_counter() - start)
        return response


def metrics_response() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
