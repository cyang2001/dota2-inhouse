import { practiceLobby } from '../domain/match.js';
import { verifiedMatches } from '../repositories/matches.js';
import { json, readBytes, sameSecret } from './request.js';

export async function getMatchAnalysis(db, matchId) {
  const row = await db.prepare('SELECT payload FROM match_analysis WHERE match_id = ?').bind(matchId).first();
  return row ? json(200, JSON.parse(row.payload)) : json(404, { error: 'Match analysis unavailable' });
}

export function validAnalysis(data, matchId) {
  return !(data?.version !== 1 || data.matchId !== matchId || Object.keys(data.players ?? {}).length !== 10 ||
      !Object.keys(data.players).every(id => /^[a-f0-9]{32}$/.test(id)) ||
      !['advantage', 'vision', 'fights'].every(key => Array.isArray(data[key])));
}

export async function uploadMatchAnalysis(request, env, matchId) {
  const token = request.headers.get('Authorization');
  if (!(token?.startsWith('Bearer ') && await sameSecret(token.slice(7), env.UPLOAD_TOKEN))) {
    return json(401, { error: 'Upload authorization required' });
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(request, 768 * 1024)));
  } catch (error) {
    return json(error instanceof RangeError ? 413 : 400, { error: 'Invalid match analysis body' });
  }
  if (!validAnalysis(data, matchId)) {
    return json(400, { error: 'Invalid match analysis structure' });
  }
  return await storeMatchAnalysis(env.DB, matchId, data)
    ? json(200, { matchId }) : json(409, { error: 'Analysis does not match verified roster' });
}

export async function storeMatchAnalysis(db, matchId, data, overwrite = true) {
  // Repeat submissions can fill in fight details while local imports refresh the rest of the report.
  const detailedFights = (payload) => `EXISTS (
    SELECT 1 FROM json_each(${payload}, '$.fights') WHERE json_type(value, '$.player_stats') = 'object'
  )`;
  const incoming = detailedFights('excluded.payload');
  const stored = detailedFights('match_analysis.payload');
  const result = await db.prepare(`INSERT INTO match_analysis (match_id, payload)
    SELECT verified.match_id, ?1 FROM (${verifiedMatches}) AS verified
    WHERE verified.match_id = ?3 AND NOT EXISTS (
      SELECT 1 FROM json_each(verified.summary, '$.players') AS roster
      WHERE json_type(?1, '$.players.' || json_extract(roster.value, '$.id')) IS NOT 'object'
    )
    ON CONFLICT(match_id) DO UPDATE SET payload = CASE
      WHEN ?4 AND ${stored} AND NOT ${incoming}
        THEN json_set(excluded.payload, '$.fights', json_extract(match_analysis.payload, '$.fights'))
      WHEN ?4 THEN excluded.payload
      WHEN ${incoming} AND NOT ${stored}
        THEN json_set(match_analysis.payload, '$.fights', json_extract(excluded.payload, '$.fights'))
      ELSE match_analysis.payload
    END
    RETURNING match_id`).bind(JSON.stringify(data), practiceLobby, matchId, Number(overwrite)).all();
  return result.results.length > 0;
}
