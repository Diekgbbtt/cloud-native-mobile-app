def point_within_bbox(lat: float, lon: float, bbox: list[float]) -> bool:
    min_lon, min_lat, max_lon, max_lat = bbox
    return min_lat <= lat <= max_lat and min_lon <= lon <= max_lon


def point_within_tolerance(lat: float, lon: float, point: dict, tolerance_deg: float) -> bool:
    return (
        abs(float(lat) - float(point["lat"])) <= tolerance_deg
        and abs(float(lon) - float(point["lon"])) <= tolerance_deg
    )


def _point_on_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> bool:
    cross = (py - ay) * (bx - ax) - (px - ax) * (by - ay)
    if abs(cross) > 1e-12:
        return False
    dot = (px - ax) * (px - bx) + (py - ay) * (py - by)
    return dot <= 1e-12


def _point_in_ring(lat: float, lon: float, ring: list[list[float]]) -> bool:
    inside = False
    x = lon
    y = lat
    for idx in range(len(ring) - 1):
        x1, y1 = ring[idx]
        x2, y2 = ring[idx + 1]
        if _point_on_segment(x, y, x1, y1, x2, y2):
            return True
        intersects = ((y1 > y) != (y2 > y)) and (x <= (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1)
        if intersects:
            inside = not inside
    return inside


def _point_in_polygon_rings(lat: float, lon: float, rings: list[list[list[float]]]) -> bool:
    if not rings:
        return False
    if not _point_in_ring(lat, lon, rings[0]):
        return False
    return not any(_point_in_ring(lat, lon, hole) for hole in rings[1:])


def point_in_geometry(lat: float, lon: float, geometry: dict) -> bool:
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates") or []
    if geometry_type == "Polygon":
        return _point_in_polygon_rings(lat, lon, coordinates)
    if geometry_type == "MultiPolygon":
        return any(_point_in_polygon_rings(lat, lon, polygon_rings) for polygon_rings in coordinates)
    return False
