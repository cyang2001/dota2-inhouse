from datetime import datetime, timezone
import io
import json
import unittest
from unittest.mock import patch

from dota_inhouse.analysis.spatial import MAP_SCALE, map_position
from dota_inhouse.parser.patches import MAP_RELEASES, _patch_catalog, map_family, replay_map_family


class ReplayPatchTest(unittest.TestCase):
    def test_only_major_releases_change_map_generation(self):
        dates = [('7.42a', 1795507200), ('7.42b', 1796803200), ('7.43', 1800000000)]
        feed = {'patches': [dict(patch_number=name, patch_timestamp=stamp) for name, stamp in dates]}
        _patch_catalog.cache_clear()
        with patch('dota_inhouse.parser.patches.urlopen', return_value=io.BytesIO(json.dumps(feed).encode())):
            expected = {**MAP_RELEASES, '7.43': datetime(2027, 1, 15, tzinfo=timezone.utc)}
            self.assertEqual(_patch_catalog(1), sorted((day, version) for version, day in expected.items()))
        _patch_catalog.cache_clear()
        with patch('dota_inhouse.parser.patches._patch_catalog', return_value=sorted(
            (day, version) for version, day in expected.items()
        )):
            self.assertEqual(replay_map_family(datetime(2026, 11, 18, 19, tzinfo=timezone.utc), 2400), '7.41')
            self.assertIsNone(replay_map_family(datetime(2026, 11, 18, 20, 15, tzinfo=timezone.utc), 2400))
            self.assertEqual(replay_map_family(datetime(2026, 11, 18, 21, 45, tzinfo=timezone.utc), 2653), '7.42')
            self.assertEqual(replay_map_family(datetime(2026, 12, 9, 6, tzinfo=timezone.utc), 2400), '7.42')
            self.assertIsNone(replay_map_family(datetime(2027, 1, 16, tzinfo=timezone.utc), 2400))
        self.assertEqual(map_family('7.41f'), '7.41')
        self.assertEqual(map_family('7.42a'), '7.42')

    def test_unavailable_catalog_does_not_guess_at_the_current_map(self):
        with patch('dota_inhouse.parser.patches._patch_catalog', return_value=[]):
            self.assertIsNone(replay_map_family(datetime(2026, 12, 9, 6, tzinfo=timezone.utc), 2400))

    def test_new_map_center_and_fountains(self):
        self.assertEqual(map_position(16384, 16384, '7.42'), (8192, 8192))
        for (x, y), expected in (((-7456, -6938), (54, 444)), ((7152, 6592), (449, 78))):
            point = map_position(x + 16384, y + 16384, '7.42')
            self.assertEqual(tuple(round(p * 512 / MAP_SCALE) for p in point), expected)
        self.assertNotEqual(map_position(16384, 16384, '7.41'), (8192, 8192))
