from math import isfinite

from gem import is_active_fight_participant

from ..config import TEAMFIGHT_MIN_DEATHS, TEAMFIGHT_MIN_PLAYERS


def fight_reports(match, player_ids, heroes, sides, seconds):
    reports = []
    windows = []
    for fight in match.fights:
        active = [p for p in fight.players if p.player_id in player_ids and is_active_fight_participant(p)]
        if fight.deaths < TEAMFIGHT_MIN_DEATHS or len(active) < TEAMFIGHT_MIN_PLAYERS:
            continue
        players = {
            player_ids[p.player_id]: {
                "deaths": p.deaths, "buybacks": p.buybacks,
                "damage": p.damage_dealt, "damage_taken": p.damage_taken, "healing": p.healing,
                "gold_delta": p.gold_delta, "xp_delta": p.xp_delta,
                "abilities": p.ability_uses, "items": p.item_uses,
            }
            for p in active
        }
        report = {
            "start_seconds": seconds(fight.start_tick), "end_seconds": seconds(fight.end_tick),
            "deaths": fight.deaths, "winner": fight.winner, "players": list(players),
            "kills": {"radiant": fight.radiant_kills, "dire": fight.dire_kills},
            "player_stats": players, "controls": [],
        }
        reports.append(report)
        if report["start_seconds"] is not None and report["end_seconds"] is not None:
            windows.append(report)

    teams = {pid: sides[slot] for slot, pid in player_ids.items()}
    seen = set()
    for event in match.combat_log if windows else ():
        if event.log_type != "MODIFIER_REMOVE" or event.stun_duration <= 0 or event.target_is_illusion or event.attacker_is_illusion:
            continue
        elapsed = event.modifier_elapsed_duration_s
        if elapsed is None or not isfinite(elapsed) or elapsed <= 0 or not event.inflictor_name:
            continue
        caster, target = heroes.get(event.attacker_name), heroes.get(event.target_name)
        if not caster or not target or teams[caster] == teams[target]:
            continue
        end = seconds(event.tick)
        if end is None:
            continue
        start = end - elapsed
        matching = [report for report in windows if report["start_seconds"] <= start <= report["end_seconds"]
                    and caster in report["player_stats"] and target in report["player_stats"]]
        identity = (event.tick, caster, target, event.inflictor_name)
        if len(matching) != 1 or identity in seen:
            continue
        seen.add(identity)
        matching[0]["controls"].append({
            "seconds": round(start, 2), "caster_id": caster, "target_id": target,
            "effect": event.inflictor_name, "duration": round(elapsed, 2), "dispelled": event.modifier_purged,
        })
    for report in reports:
        report["controls"].sort(key=lambda event: event["seconds"])
    return reports
