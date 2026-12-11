"""Which of our districts (DISTRICTS in src/data/events.ts) a point in Tbilisi falls in.

Districts here are the neighbourhoods people name when they search ("Vera", "Sololaki"), not the
city's official boroughs, and their borders are fuzzy. A point is given the district with the
nearest centre, if it is within `MAX_KM`; further out (Digomi, Lisi, Gldani…) it gets none rather
than a wrong one. The centres are approximate: good for "somewhere in Vera", not for surveying.
"""

from __future__ import annotations

from math import cos, hypot, radians

from .models import Geo

#: (latitude, longitude) of each district's middle, matching the names in src/data/events.ts.
CENTRES: dict[str, tuple[float, float]] = {
    "Old Tbilisi": (41.6885, 44.8100),
    "Sololaki": (41.6935, 44.8040),
    "Mtatsminda": (41.6985, 44.7960),
    "Vera": (41.7050, 44.7880),
    "Vake": (41.7090, 44.7650),
    "Saburtalo": (41.7250, 44.7600),
    "Chugureti": (41.7105, 44.8000),
    "Didube": (41.7330, 44.7870),
    "Avlabari": (41.6945, 44.8230),
    "Samgori": (41.6938, 44.8858),  # Cavea East Point
}
#: Further middles for a district that is too spread out for one (the match radius is `MAX_KM`).
MORE_CENTRES: dict[str, list[tuple[float, float]]] = {
    "Samgori": [(41.6570, 44.9190)],  # Cavea Tbilisi Mall, on the Aghmashenebeli highway
}
#: Further than this from every centre: no district.
MAX_KM = 1.6


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    dy = (a[0] - b[0]) * 111.2
    dx = (a[1] - b[1]) * 111.2 * cos(radians((a[0] + b[0]) / 2))
    return hypot(dx, dy)


def district_for(geo: Geo | None) -> str | None:
    if geo is None:
        return None
    here = (geo.lat, geo.lng)
    points = ((n, c) for n, c in CENTRES.items())
    points = [*points, *((n, c) for n, extra in MORE_CENTRES.items() for c in extra)]
    name, dist = min(((n, _km(here, c)) for n, c in points), key=lambda x: x[1])
    return name if dist <= MAX_KM else None
