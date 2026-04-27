import sys
import pathlib

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))

from _shared.geohash_utils import encode5, neighbours9, haversine_km  # noqa: E402


def test_encode5_zurich():
    assert encode5(47.3769, 8.5417) == "u0qjd"


def test_neighbours9_includes_self_and_eight_others():
    cells = neighbours9(47.3769, 8.5417)
    assert "u0qjd" in cells
    assert len(cells) == 9
    assert len(set(cells)) == 9


def test_haversine_zero_for_same_point():
    assert haversine_km(47.0, 8.0, 47.0, 8.0) == pytest.approx(0.0, abs=1e-6)


def test_haversine_zurich_to_bern_about_95km():
    d = haversine_km(47.3769, 8.5417, 46.9481, 7.4474)
    assert 90 <= d <= 100


def test_haversine_invalid_far_distance_above_radius():
    d = haversine_km(0.0, 0.0, 0.0, 180.0)
    assert d > 19000  # about half-circumference
