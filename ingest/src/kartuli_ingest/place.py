"""Is an event in Tbilisi? The ticketing sites list the whole country, and the site is for Tbilisi.

The answer is True, False, or None when nothing tells: coordinates decide first, then the street
address, then other cities named in the venue or title. Unknown events are kept, because losing a
real Tbilisi event is worse than showing a stray one.
"""

from __future__ import annotations

import re

from .models import Geo, SourceEvent

#: Tbilisi and its suburbs. Rustavi (41.55 N), Mtskheta (41.85 N) and Gori fall outside it.
LAT_RANGE = (41.62, 41.83)
LNG_RANGE = (44.65, 45.02)


def geo_in_tbilisi(geo: Geo) -> bool:
    return LAT_RANGE[0] <= geo.lat <= LAT_RANGE[1] and LNG_RANGE[0] <= geo.lng <= LNG_RANGE[1]


_TBILISI = re.compile(r"tbilisi|tiflis|თბილის|тбилис", re.IGNORECASE)

#: Latin and Russian names match as whole words; Georgian ones as prefixes of an inflected word.
#: "Rustavi" must not match "Rustaveli" (a Tbilisi avenue), nor რუსთავ- match რუსთაველი, so Rustavi is
#: left out in Georgian.
_OTHER_CITIES = re.compile(
    r"(?<![\w])(?:batumi|kutaisi|zugdidi|ozurgeti|telavi|rustavi|poti|gori|borjomi|mtskheta|gudauri|"
    r"bakuriani|kobuleti|sighnaghi|signagi|akhaltsikhe|marneuli|zestafoni|khashuri|senaki|samtredia|"
    r"tskaltubo|stepantsminda|kazbegi|mestia|sarpi|"
    r"батуми|кутаиси|зугдиди|озургети|телави|рустави|поти|гори|боржоми|мцхета|гудаури|бакуриани|"
    r"кобулети|сигнахи)(?![\w])"
    r"|(?<![\w])(?:ბათუმ|ქუთაის|ზუგდიდ|ოზურგეთ|თელავ|ბორჯომ|მცხეთ|გუდაურ|ბაკურიან|ქობულეთ|სიღნაღ|ფოთ(?:ი|ის|ში)(?![\w])|ახალციხ|ზესტაფონ|ხაშურ|სენაკ|წყალტუბო|მესტია|ყაზბეგ)",
    re.IGNORECASE,
)


def _texts(*values: dict[str, str] | None) -> str:
    return " | ".join(t for v in values if v for t in v.values())


def in_tbilisi(e: SourceEvent) -> bool | None:
    if e.geo:
        return geo_in_tbilisi(e.geo)
    address = _texts(e.venue_address)
    if address:
        if _TBILISI.search(address):
            return True
        if _OTHER_CITIES.search(address):
            return False
    if _OTHER_CITIES.search(_texts(e.venue, e.title)):
        return False
    return None
