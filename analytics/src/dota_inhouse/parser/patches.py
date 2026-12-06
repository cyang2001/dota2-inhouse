"""Resolve replay server builds and the map families supported by the site."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
import json
import re
import time
from urllib.request import urlopen


PATCH_VERSION = re.compile(r'(\d+\.\d+)[a-z]?')
LATEST_VERIFIED_BUILD = 7010
CATALOG_URL = 'https://www.dota2.com/datafeed/patchnoteslist'


def version_from_build(build):
    # Verified against Steam game-file history and the published Valve patches.
    if 6978 <= build < 6995:
        return '7.42'
    if 6995 <= build <= LATEST_VERIFIED_BUILD:
        return '7.42a'
    return None


def map_family(version):
    match = PATCH_VERSION.fullmatch(version or '')
    return match[1] if match and match[1] in ('7.41', '7.42') else None


@lru_cache(maxsize=1)
def _patch_catalog(window):
    try:
        with urlopen(CATALOG_URL, timeout=5) as response:
            payload = json.loads(response.read(256 * 1024))
        return sorted(
            (datetime.fromtimestamp(row['patch_timestamp'], timezone.utc).date(), row['patch_number'])
            for row in payload['patches'] if PATCH_VERSION.fullmatch(row['patch_number'])
        )
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        return []


def version_from_catalog(played, duration):
    if played is None or played.tzinfo is None or duration is None or duration <= 0:
        return None
    finished = played.astimezone(timezone.utc)
    started = finished - timedelta(seconds=duration)
    catalog = _patch_catalog(int(time.monotonic() // 300))
    end_day = finished.date()
    latest = next(((day, version) for day, version in reversed(catalog) if day <= end_day), None)
    if latest is None:
        return None
    release_day, version = latest
    # The catalog gives release dates, not reliable times within those dates.
    if release_day < started.date() and map_family(version):
        return version
    return None
