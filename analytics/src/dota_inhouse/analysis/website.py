"""Build the common website document from an offline match report."""
import json
from collections import defaultdict

from .spatial import map_position
from ..parser.patches import map_family


def report_patch(match):
    if match.get('patch'):
        return map_family(match['patch'])
    date = match['played_date']
    return '7.41' if date and '2026-03-25' <= date < '2026-11-18' else None


def history_index(paths):
    history = defaultdict(list)
    for path in paths:
        report = json.loads(path.read_text(encoding="utf-8"))
        date = report["global_data"]["played_date"]
        if not date:
            continue
        for player in report["players"].values():
            history[report_patch(report['global_data']), player['hero']].append((date, player["economy"]["gpm"], player["economy"]["xpm"]))
    return history


def analysis_document(report, history=None):
    match = report["global_data"]
    patch = report_patch(match)
    players = {}
    for player_id, player in report["players"].items():
        positions = {}
        for sample in player["positions"]:
            seconds = sample["seconds"]
            if patch and seconds is not None and 0 <= seconds <= match['duration']:
                point = map_position(sample['x'], sample['y'], patch)
                if point is not None:
                    positions.setdefault(int(seconds // 10), [round(seconds, 1), *point])
        players[player_id] = {
            **{key: player[key] for key in ("economy", "combat", "progression")},
            "positions": list(positions.values()),
        }
        date = match["played_date"]
        if date and patch and history is not None:
            earlier = [entry for entry in history.get((patch, player['hero']), []) if entry[0] < date]
            benchmarks = {}
            for i, metric in enumerate(("gpm", "xpm"), start=1):
                samples = [entry[i] for entry in earlier if entry[i] is not None]
                current = player["economy"][metric]
                benchmarks[metric] = {"samples": len(samples), "average": round(sum(samples) / len(samples), 1) if samples else None,
                                      "percentile": round(100 * (sum(v < current for v in samples) + sum(v == current for v in samples) / 2)
                                                          / len(samples)) if samples and current is not None else None}
            players[player_id]["benchmarks"] = benchmarks
    return {"version": 1, "matchId": report["match_id"], "players": players,
            "advantage": match["advantage"], "vision": match["vision"], "fights": match["teamfights"]}
