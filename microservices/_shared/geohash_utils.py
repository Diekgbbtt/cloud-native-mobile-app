import math

import pygeohash


def encode5(lat: float, lon: float) -> str:
    return pygeohash.encode(lat, lon, precision=5)


def neighbours9(lat: float, lon: float) -> list[str]:
    c = encode5(lat, lon)
    n = pygeohash.get_adjacent(c, "top")
    s = pygeohash.get_adjacent(c, "bottom")
    e = pygeohash.get_adjacent(c, "right")
    w = pygeohash.get_adjacent(c, "left")
    ne = pygeohash.get_adjacent(n, "right")
    nw = pygeohash.get_adjacent(n, "left")
    se = pygeohash.get_adjacent(s, "right")
    sw = pygeohash.get_adjacent(s, "left")
    return [c, n, s, e, w, ne, nw, se, sw]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))
