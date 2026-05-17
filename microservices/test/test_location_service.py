import sys
import pathlib
from unittest.mock import patch

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "location"))

import geoapify_client  # noqa: E402


def test_autocomplete_normalises_and_caches(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client._cached_get.cache_clear()
    fake_payload = {
        "features": [
            {
                "properties": {
                    "place_id": "abc",
                    "name": "ETH Zurich",
                    "formatted": "Rämistrasse 101, 8092 Zürich",
                    "city": "Zürich",
                    "country": "Switzerland",
                    "lat": 47.3769,
                    "lon": 8.5417,
                }
            }
        ]
    }
    with patch.object(geoapify_client, "_http_get", return_value=fake_payload) as m:
        r1 = geoapify_client.autocomplete("eth zurich", lat=None, lon=None)
        r2 = geoapify_client.autocomplete("eth zurich", lat=None, lon=None)
    assert r1[0]["place_id"] == "abc"
    assert r1[0]["name"] == "ETH Zurich"
    assert r1[0]["city"] == "Zürich"
    assert r1[0]["lat"] == 47.3769
    assert r2 == r1
    assert m.call_count == 1


def test_autocomplete_missing_key_raises(monkeypatch):
    monkeypatch.delenv("GEOAPIFY_API_KEY", raising=False)
    geoapify_client._cached_get.cache_clear()
    with pytest.raises(RuntimeError):
        geoapify_client.autocomplete("eth", lat=None, lon=None)


def test_resolve_returns_none_on_empty(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client._cached_get.cache_clear()
    with patch.object(geoapify_client, "_http_get", return_value={"features": []}):
        assert geoapify_client.resolve("missing") is None


def test_get_footprint_polygon_cached(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {
        "features": [
            {
                "properties": {
                    "place_id": "poly-1",
                    "lat": 47.3769,
                    "lon": 8.5417,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[8.53, 47.37], [8.55, 47.37], [8.55, 47.38], [8.53, 47.38], [8.53, 47.37]]],
                },
            }
        ]
    }
    with patch.object(geoapify_client, "_http_get", return_value=payload) as mocked:
        first = geoapify_client.get_footprint("poly-1")
        second = geoapify_client.get_footprint("poly-1")
    assert first["mode"] == "polygon"
    assert first["bbox"] == [8.53, 47.37, 8.55, 47.38]
    assert second == first
    assert mocked.call_count == 1


def test_get_footprint_returns_point_when_geometry_missing(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {"features": [{"properties": {"place_id": "pt-1", "lat": 47.3769, "lon": 8.5417}}]}
    with patch.object(geoapify_client, "_http_get", return_value=payload):
        result = geoapify_client.get_footprint("pt-1")
    assert result["mode"] == "point"
    assert result["point"] == {"lat": 47.3769, "lon": 8.5417}


def test_get_footprint_uses_stale_cache_when_refresh_fails(monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    geoapify_client.reset_footprint_cache()
    payload = {"features": [{"properties": {"place_id": "poly-2", "lat": 47.3769, "lon": 8.5417}}]}
    with patch.object(geoapify_client, "_http_get", return_value=payload):
        first = geoapify_client.get_footprint("poly-2")
    geoapify_client._footprint_cache._data["poly-2"]["cached_at"] = "2000-01-01T00:00:00+00:00"
    with patch.object(geoapify_client, "_http_get", side_effect=OSError("upstream down")):
        second = geoapify_client.get_footprint("poly-2")
    assert second == first


def test_autocomplete_route_min_chars(location_client):
    r = location_client.get("/location/autocomplete", params={"text": "et"})
    assert r.status_code == 400


def test_autocomplete_route_happy_path(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    fake = {
        "features": [
            {
                "properties": {
                    "place_id": "abc",
                    "name": "ETH Zurich",
                    "formatted": "Rämistrasse 101",
                    "city": "Zürich",
                    "country": "Switzerland",
                    "lat": 47.37,
                    "lon": 8.54,
                }
            }
        ]
    }
    with patch.object(geo, "_http_get", return_value=fake):
        r = location_client.get("/location/autocomplete", params={"text": "eth"})
    assert r.status_code == 200
    body = r.json()
    assert body[0]["name"] == "ETH Zurich"
    assert body[0]["city"] == "Zürich"


def test_resolve_route_not_found(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    with patch.object(geo, "_http_get", return_value={"features": []}):
        r = location_client.get("/location/resolve", params={"place_id": "missing"})
    assert r.status_code == 404


def test_autocomplete_route_geoapify_5xx_returns_502(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()

    def boom(_url):
        raise OSError("upstream down")

    with patch.object(geo, "_http_get", side_effect=boom):
        r = location_client.get("/location/autocomplete", params={"text": "eth"})
    assert r.status_code == 502


def test_footprint_route_returns_422_when_provider_has_no_usable_coordinates(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "_http_get", return_value={"features": [{"properties": {"place_id": "bad"}}]}):
        r = location_client.get("/location/footprint", params={"place_id": "bad"})
    assert r.status_code == 422


def test_autocomplete_route_short_text_returns_400(location_client):
    r = location_client.get("/location/autocomplete", params={"text": "ab"})
    assert r.status_code == 400


def test_resolve_route_not_found_returns_404(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    with patch.object(geo, "_http_get", return_value={"features": []}):
        r = location_client.get("/location/resolve", params={"place_id": "nowhere"})
    assert r.status_code == 404


def test_resolve_route_runtime_error_returns_500(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo._cached_get.cache_clear()
    with patch.object(geo, "_http_get", side_effect=RuntimeError("config error")):
        r = location_client.get("/location/resolve", params={"place_id": "p1"})
    assert r.status_code == 500


def test_footprint_route_place_not_found_returns_404(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "get_footprint", side_effect=ValueError("place not found")):
        r = location_client.get("/location/footprint", params={"place_id": "none"})
    assert r.status_code == 404


def test_footprint_route_unsupported_geometry_returns_422(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "get_footprint", side_effect=ValueError("unsupported_provider_geometry")):
        r = location_client.get("/location/footprint", params={"place_id": "p2"})
    assert r.status_code == 422


def test_footprint_route_runtime_error_returns_500(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "get_footprint", side_effect=RuntimeError("downstream error")):
        r = location_client.get("/location/footprint", params={"place_id": "p3"})
    assert r.status_code == 500


def test_footprint_route_generic_exception_returns_502(location_client, monkeypatch):
    monkeypatch.setenv("GEOAPIFY_API_KEY", "test-key")
    import sys

    geo = sys.modules["geoapify_client"]
    geo.reset_footprint_cache()
    with patch.object(geo, "get_footprint", side_effect=ConnectionError("timeout")):
        r = location_client.get("/location/footprint", params={"place_id": "p4"})
    assert r.status_code == 502


def test_location_health(location_client):
    r = location_client.get("/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True


def test_location_metrics(location_client):
    r = location_client.get("/metrics")
    assert r.status_code == 200


# ---------------------------------------------------------------------------
# event/geo_search.py
# ---------------------------------------------------------------------------

import os as _os
import sys as _sys

_event_path = _os.path.abspath(_os.path.join(_os.path.dirname(__file__), "..", "event"))
if _event_path not in _sys.path:
    _sys.path.insert(0, _event_path)

import importlib as _il

geo_search = _il.import_module("geo_search")


class TestPointOnSegment:
    def test_point_not_on_segment_returns_false(self):
        # Point clearly not on the segment — cross product != 0
        assert geo_search._point_on_segment(5, 5, 0, 0, 10, 0) is False

    def test_point_on_segment_returns_true(self):
        assert geo_search._point_on_segment(5, 0, 0, 0, 10, 0) is True

    def test_point_beyond_segment_returns_false(self):
        assert geo_search._point_on_segment(15, 0, 0, 0, 10, 0) is False


class TestPointInRing:
    def _square_ring(self):
        return [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]

    def test_interior_point(self):
        assert geo_search._point_in_ring(5, 5, self._square_ring()) is True

    def test_exterior_point(self):
        assert geo_search._point_in_ring(15, 15, self._square_ring()) is False

    def test_point_on_edge_returns_true(self):
        assert geo_search._point_in_ring(0, 5, self._square_ring()) is True


class TestPointInPolygonRings:
    def test_empty_rings_returns_false(self):
        assert geo_search._point_in_polygon_rings(5, 5, []) is False

    def test_point_outside_outer_ring_returns_false(self):
        outer = [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]]
        assert geo_search._point_in_polygon_rings(20, 20, outer) is False


class TestPointInGeometry:
    def test_unknown_type_returns_false(self):
        assert geo_search.point_in_geometry(5, 5, {"type": "Point", "coordinates": []}) is False

    def test_multipolygon_match(self):
        poly = [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]]
        geom = {"type": "MultiPolygon", "coordinates": [poly]}
        assert geo_search.point_in_geometry(5, 5, geom) is True

    def test_multipolygon_no_match(self):
        poly = [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]]
        geom = {"type": "MultiPolygon", "coordinates": [poly]}
        assert geo_search.point_in_geometry(50, 50, geom) is False
