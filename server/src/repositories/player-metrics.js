export async function listProfileMetrics(db, slots) {
  // Archived observations belong to individual matches, even when the display snapshot is stale.
  const { results } = await db.prepare(`WITH archived AS MATERIALIZED (
    SELECT slot.key AS match_id, slot.value AS player_id,
      json_extract(display.payload, '$.profileMetrics."' || slot.key || '".' || slot.value) AS stats
    FROM json_each(?) AS slot LEFT JOIN display_state AS display ON display.id = 1
  ), economy AS MATERIALIZED (
    SELECT match_id, player_id, stats, CASE WHEN json_extract(stats, '$.gpm') IS NULL OR
      json_extract(stats, '$.xpm') IS NULL OR json_extract(stats, '$.lastHits10') IS NULL
      THEN json_extract(match_analysis.payload, '$.players.' || player_id || '.economy') END AS recorded
    FROM archived LEFT JOIN match_analysis USING (match_id)
  )
  SELECT match_id, player_id,
    COALESCE(json_extract(stats, '$.gpm'), json_extract(recorded, '$.gpm')) AS gpm,
    COALESCE(json_extract(stats, '$.xpm'), json_extract(recorded, '$.xpm')) AS xpm,
    COALESCE(json_extract(stats, '$.lastHits10'), (
      SELECT json_extract(sample.value, '$.last_hits') FROM json_each(recorded, '$.timeline') AS sample
      WHERE json_extract(sample.value, '$.seconds') = 600 LIMIT 1
    )) AS lastHits10,
    json_extract(stats, '$.laneWin') AS laneWin
  FROM economy`).bind(JSON.stringify(slots)).all();
  return Object.fromEntries(results.map(({ match_id, player_id, ...stats }) => [match_id, { [player_id]: stats }]));
}
