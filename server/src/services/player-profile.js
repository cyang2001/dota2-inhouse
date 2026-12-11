import { patchMatches, recordedPatch } from '../../public/app/patches.js';
import { listMatches } from '../repositories/matches.js';
import { listProfileMetrics } from '../repositories/player-metrics.js';
import { listProfileSpatial } from '../repositories/spatial.js';
import { playerStandings } from './analytics.js';
import { accountMatches, heroHistory } from './account-projection.js';
import { playerMaps } from './spatial.js';

export async function loadPlayerProfile(db, playerId, accountLinks, patch) {
  const allMatches = await listMatches(db);
  const matches = patchMatches(allMatches, patch);
  const projected = patchMatches(accountMatches(allMatches, accountLinks), patch);
  const player = playerStandings(projected).find(({ id }) => id === playerId);
  if (!player) return null;

  const slots = {};
  const spatialSlots = {};
  for (const [index, match] of projected.entries()) {
    const slot = match.players.findIndex(({ id }) => id === playerId);
    if (slot < 0) continue;
    const original = matches[index].players[slot].id;
    slots[match.matchId] = original;
    if (recordedPatch(match) === (patch ?? '7.41')) spatialSlots[match.matchId] = original;
  }
  const [metrics, spatial] = await Promise.all([listProfileMetrics(db, slots), listProfileSpatial(db, spatialSlots)]);
  const accountIds = [playerId, ...Object.keys(accountLinks).filter(id => accountLinks[id] === playerId)];
  return { player, accountIds, heroes: heroHistory(matches, projected, playerId, metrics), maps: playerMaps(spatial) };
}
