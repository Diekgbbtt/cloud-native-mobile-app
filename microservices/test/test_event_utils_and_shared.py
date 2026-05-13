"""Tests for event/utils.py, _shared/auth.py, and event/location_service_client.py."""

import base64
import json
import math
import os
import sys
from unittest.mock import MagicMock, patch

import pytest

# ---------------------------------------------------------------------------
# Path setup
# ---------------------------------------------------------------------------

_repo = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

_event_path = os.path.join(_repo, "event")
_shared_path = os.path.join(_repo, "_shared")

for p in (_event_path, _shared_path):
    if p not in sys.path:
        sys.path.insert(0, p)


# ---------------------------------------------------------------------------
# event/utils.py
# ---------------------------------------------------------------------------

import importlib

utils = importlib.import_module("utils")


class TestEncode5:
    def test_returns_5_char_geohash(self):
        result = utils.encode5(47.3769, 8.5417)
        assert len(result) == 5

    def test_known_zurich(self):
        result = utils.encode5(47.3769, 8.5417)
        assert result.startswith("u0qj")


class TestNeighbours9:
    def test_returns_nine_cells(self):
        cells = utils.neighbours9(47.3769, 8.5417)
        assert len(cells) == 9

    def test_first_element_is_center(self):
        center = utils.encode5(47.3769, 8.5417)
        cells = utils.neighbours9(47.3769, 8.5417)
        assert cells[0] == center

    def test_all_unique(self):
        cells = utils.neighbours9(47.3769, 8.5417)
        assert len(set(cells)) == 9


class TestHaversineKm:
    def test_same_point_is_zero(self):
        assert utils.haversine_km(0, 0, 0, 0) == pytest.approx(0.0, abs=1e-6)

    def test_known_distance_zurich_bern(self):
        # ~95 km apart
        dist = utils.haversine_km(47.3769, 8.5417, 46.9481, 7.4474)
        assert 90 < dist < 100

    def test_symmetry(self):
        d1 = utils.haversine_km(47.3769, 8.5417, 51.5074, -0.1278)
        d2 = utils.haversine_km(51.5074, -0.1278, 47.3769, 8.5417)
        assert d1 == pytest.approx(d2, rel=1e-9)

    def test_equatorial_quarter_circumference(self):
        # 0°N,0°E to 0°N,90°E ≈ 10007.5 km (quarter of Earth's circumference)
        dist = utils.haversine_km(0, 0, 0, 90)
        assert dist == pytest.approx(10007.5, abs=10)


# ---------------------------------------------------------------------------
# _shared/auth.py
# ---------------------------------------------------------------------------

import importlib as _il

# Import shared auth directly
_auth_mod = _il.import_module("auth")
_sub_from_bearer = _auth_mod._sub_from_bearer
get_caller_id = _auth_mod.get_caller_id


def _make_jwt(payload: dict) -> str:
    header = base64.urlsafe_b64encode(b'{"alg":"HS256"}').rstrip(b"=").decode()
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=").decode()
    return f"{header}.{body}.sig"


class TestSubFromBearer:
    def test_extracts_sub(self):
        token = _make_jwt({"sub": "user-123"})
        assert _sub_from_bearer(f"Bearer {token}") == "user-123"

    def test_returns_none_when_no_sub(self):
        token = _make_jwt({"email": "a@b.com"})
        assert _sub_from_bearer(f"Bearer {token}") is None

    def test_returns_none_on_bad_token(self):
        assert _sub_from_bearer("Bearer notavalidjwt") is None

    def test_adds_padding_when_needed(self):
        # payload length not divisible by 4 — coverage for padding branch
        payload = {"sub": "x" * 5}
        token = _make_jwt(payload)
        assert _sub_from_bearer(f"Bearer {token}") == "x" * 5

    def test_returns_none_on_empty_string(self):
        assert _sub_from_bearer("") is None


class TestGetCallerId:
    def test_raises_401_when_no_sub(self):
        from fastapi import HTTPException

        with pytest.raises(HTTPException) as exc_info:
            get_caller_id(authorization="Bearer notvalid")
        assert exc_info.value.status_code == 401

    def test_returns_sub_when_valid(self):
        token = _make_jwt({"sub": "real-user"})
        result = get_caller_id(authorization=f"Bearer {token}")
        assert result == "real-user"


# ---------------------------------------------------------------------------
# event/location_service_client.py
# ---------------------------------------------------------------------------

loc_client_mod = _il.import_module("location_service_client")
fetch_location_footprint = loc_client_mod.fetch_location_footprint


class TestFetchLocationFootprint:
    def _mock_response(self, status_code: int, body: dict):
        resp = MagicMock()
        resp.status_code = status_code
        resp.json.return_value = body
        resp.text = str(body)
        resp.raise_for_status = MagicMock()
        return resp

    def test_happy_path_returns_json(self):
        expected = {"mode": "polygon", "bbox": [0, 0, 1, 1]}
        resp = self._mock_response(200, expected)
        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.return_value = resp
            result = fetch_location_footprint("place-1")
        assert result == expected

    def test_404_raises_http_exception(self):
        from fastapi import HTTPException

        resp = self._mock_response(404, {"detail": "not found"})
        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.return_value = resp
            with pytest.raises(HTTPException) as exc_info:
                fetch_location_footprint("bad-place")
        assert exc_info.value.status_code == 404

    def test_422_raises_http_exception(self):
        from fastapi import HTTPException

        resp = self._mock_response(422, {"detail": "unsupported_provider_geometry"})
        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.return_value = resp
            with pytest.raises(HTTPException) as exc_info:
                fetch_location_footprint("bad-place")
        assert exc_info.value.status_code == 422

    def test_500_raises_502(self):
        from fastapi import HTTPException

        resp = self._mock_response(503, {})
        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.return_value = resp
            with pytest.raises(HTTPException) as exc_info:
                fetch_location_footprint("place")
        assert exc_info.value.status_code == 502

    def test_network_error_raises_502(self):
        from fastapi import HTTPException

        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.side_effect = OSError("timeout")
            with pytest.raises(HTTPException) as exc_info:
                fetch_location_footprint("place")
        assert exc_info.value.status_code == 502

    def test_404_with_no_detail_falls_back_to_text(self):
        from fastapi import HTTPException

        resp = MagicMock()
        resp.status_code = 404
        resp.json.side_effect = ValueError("no json")
        resp.text = "raw text"
        with patch("location_service_client.httpx.Client") as MockClient:
            MockClient.return_value.__enter__.return_value.get.return_value = resp
            with pytest.raises(HTTPException) as exc_info:
                fetch_location_footprint("place")
        assert exc_info.value.status_code == 404
        assert exc_info.value.detail == "raw text"
