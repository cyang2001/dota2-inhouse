"""Select the map generation from replay times and Valve major patch releases."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
import json
import re
import time
from urllib.request import urlopen


MAP_RELEASES = {
    # Use the first unambiguous UTC day for 7.41.
    '7.41': datetime(2026, 3, 25, tzinfo=timezone.utc),
    # Valve's Steam announcement gives the exact UTC release time for 7.42.
    '7.42': datetime(2026, 11, 18, 20, tzinfo=timezone.utc),
}
CATALOG_URL = 'https://www.dota2.com/datafeed/patchnoteslist'


def map_family(version):
    match = re.fullmatch(r'(\d+\.\d+)[a-z]?', version or '')
    return match[1] if match and match[1] in MAP_RELEASES else None


@lru_cache(maxsize=1)
def _patch_catalog(window):
    try:
        with urlopen(CATALOG_URL, timeout=5) as response:
            payload = json.loads(response.read(256 * 1024))
        releases = dict(MAP_RELEASES)
        for row in payload['patches']:
            version = row['patch_number']
            if re.fullmatch(r'\d+\.\d+', version) and version not in releases:
                # The public calendar is only precise to the day for other majors.
                release = datetime.fromtimestamp(row['patch_timestamp'], timezone.utc)
                releases[version] = release.replace(hour=0, minute=0, second=0, microsecond=0)
        return sorted((release, version) for version, release in releases.items())
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        return []


def replay_map_family(played, duration):
    if played is None or played.tzinfo is None or duration is None or duration <= 0:
        return None
    finished = played.astimezone(timezone.utc)
    started = finished - timedelta(seconds=duration)
    if finished < MAP_RELEASES['7.42']:
        return '7.41' if started >= MAP_RELEASES['7.41'] else None
    catalog = _patch_catalog(int(time.monotonic() // 300))
    latest = next(((release, version) for release, version in reversed(catalog) if release <= finished), None)
    if latest is not None:
        release, version = latest
        if release <= started:
            return map_family(version)
    return None
