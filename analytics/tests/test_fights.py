from types import SimpleNamespace
import unittest

from gem.combat.log import CombatLogEntry, CombatLogType
from gem.extractors.fights import Fight, FightPlayer

from dota_inhouse.analysis.fights import fight_reports


class FightReportTests(unittest.TestCase):
    def test_stats_and_confirmed_control_duration(self):
        players = [FightPlayer(i, damage_dealt=80 + i, gold_delta=-20 if i == 0 else 0, xp_delta=45)
                   for i in range(6)]
        fight = Fight(0, 300, 240, 3, radiant_kills=2, dire_kills=1, players=players)
        effect = dict(attacker_name="caster", target_name="victim", inflictor_name="modifier_stunned", stun_duration=2)
        ended = CombatLogEntry(150, CombatLogType.MODIFIER_REMOVE, **effect,
                               modifier_elapsed_duration_s=1.2, modifier_purged=True)
        unconfirmed = CombatLogEntry(180, CombatLogType.MODIFIER_REMOVE, **effect)
        illusion = CombatLogEntry(190, CombatLogType.MODIFIER_REMOVE, **effect, target_is_illusion=True,
                                  modifier_elapsed_duration_s=2)
        match = SimpleNamespace(fights=[fight], combat_log=[ended, ended, unconfirmed, illusion])
        ids = {i: f"p{i}" for i in range(6)}
        teams = {i: 2 if i < 3 else 3 for i in range(6)}
        heroes = {"caster": "p0", "victim": "p3"}

        report, = fight_reports(match, ids, heroes, teams, lambda tick: tick / 30)
        self.assertEqual(report["kills"], {"radiant": 2, "dire": 1})
        self.assertEqual(report["player_stats"]["p0"]["gold_delta"], -20)
        self.assertEqual(report["player_stats"]["p3"]["damage"], 83)
        self.assertEqual(report["controls"], [{
            "seconds": 3.8, "caster_id": "p0", "target_id": "p3", "effect": "modifier_stunned",
            "duration": 1.2, "dispelled": True,
        }])

        match.fights.append(Fight(30, 400, 290, 3, players=players))
        self.assertTrue(all(not row["controls"] for row in fight_reports(match, ids, heroes, teams, lambda tick: tick / 30)))
