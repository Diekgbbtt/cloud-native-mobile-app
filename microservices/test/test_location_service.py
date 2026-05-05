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
