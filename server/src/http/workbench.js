import { wardMapScale } from '../domain/spatial.js';
import { storeMatchAnalysis, validAnalysis } from './match-analysis.js';
import { validateMatch } from '../domain/match.js';
import { insertMatch } from '../repositories/matches.js';
import { insertSpatialMatch } from '../repositories/spatial.js';
import { json, readBytes, sameSecret } from './request.js';

const partSize = 16 * 1024 * 1024;
const maxBytes = 256 * 1024 * 1024;
const day = 86400;
const leaseSeconds = 15 * 60;
const now = () => Math.floor(Date.now() / 1000);
const prefix = (id) => `replays/${id}/`;
const partKey = (id, index) => prefix(id) + index;
const partCount = (bytes) => Math.ceil(bytes / partSize);

export function workbenchEnabled(env) {
  return Boolean(env.WORKBENCH_DB && env.WORKBENCH_FILES && env.WORKBENCH_TOKEN);
}

function publicJob(job) {
  const { id, name, bytes, status, created_at, expires_at, error, target } = job;
  const report = job.report && JSON.parse(job.report);
  return { id, name, bytes, status, created_at, expires_at, error, target, detail: Boolean(report?.match),
    matchId: target === 'inhouse' ? report?.matchId : undefined,
    alreadyImported: target === 'inhouse' ? report?.alreadyImported : undefined };
}

async function clearFiles(env, job) {
  await env.WORKBENCH_FILES.delete(Array.from({ length: partCount(job.bytes) }, (_, index) => partKey(job.id, index)));
}

export async function cleanWorkbench(env) {
  if (!workbenchEnabled(env)) return;
  const time = now();
  const db = env.WORKBENCH_DB;
  const expired = await db.prepare('SELECT id, bytes FROM replay_jobs WHERE expires_at <= ? LIMIT 30').bind(time).all();
  for (const job of expired.results) {
    await clearFiles(env, job);
    await db.prepare('DELETE FROM replay_jobs WHERE id = ? AND expires_at <= ?').bind(job.id, time).run();
  }
  const timedOut = await db.prepare(`UPDATE replay_jobs SET status = 'failed', lease_token = NULL, expires_at = ?,
    error = '解析多次中断，请重新上传。' WHERE status = 'parsing' AND lease_until <= ? AND attempts >= 2 RETURNING id, bytes`)
    .bind(time + day, time).all();
  for (const job of timedOut.results) await clearFiles(env, job);
}

export async function wakeWorkbench(env) {
  if (!env.WORKBENCH_RUNNER || !workbenchEnabled(env)) return;
  const time = now();
  const work = await env.WORKBENCH_DB.prepare(`SELECT 1 FROM replay_jobs WHERE expires_at > ? AND attempts < 2
    AND (status = 'queued' OR (status = 'parsing' AND lease_until <= ?)) LIMIT 1`).bind(time, time).first();
  if (!work) return;
  const response = await env.WORKBENCH_RUNNER.getByName('replay-parser').fetch('https://runner/start');
  if (!response.ok) throw new Error('Workbench parser failed to start');
}

export async function readWorkbenchReport(env, id) {
  const row = await env.WORKBENCH_DB.prepare("SELECT report FROM replay_jobs WHERE id = ? AND expires_at > ? AND status = 'complete' AND target = 'workbench'")
    .bind(id, now()).first();
  const report = row?.report && JSON.parse(row.report);
  return report?.match && report.analysis ? report : null;
}

async function input(request, max) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(request, max)));
}

export async function workbench(request, env, path) {
  if (!workbenchEnabled(env)) return json(404, { error: '分析台尚未启用。' });
  const db = env.WORKBENCH_DB;
  const time = now();
  const method = request.method;
  if (method !== 'GET' && request.headers.get('X-Workbench') !== '1') return json(403, { error: '无效上传请求。' });
  if (path === '/api/workbench/jobs') {
    if (method === 'GET') {
      const target = new URL(request.url).searchParams.get('target') === 'inhouse' ? 'inhouse' : 'workbench';
      const rows = await db.prepare(`SELECT id, name, bytes, status, created_at, expires_at, error, target,
        json_type(report, '$.match') IS 'object' AS detail, json_extract(report, '$.matchId') AS matchId,
        json_extract(report, '$.alreadyImported') AS alreadyImported
        FROM replay_jobs WHERE target = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 50`)
        .bind(target, time).all();
      return json(200, { jobs: rows.results });
    }
    if (method === 'POST') {
      let data;
      try { data = await input(request, 1024); } catch { return json(400, { error: '无效的录像信息。' }); }
      const { name, bytes, target = 'workbench' } = data ?? {};
      if (!['workbench', 'inhouse'].includes(target)) return json(400, { error: '无效上传入口。' });
      if (target === 'inhouse' && !env.INHOUSE_IDENTITY_KEY) {
        return json(503, { error: '内战录像投稿暂未启用。' });
      }
      if (typeof name !== 'string' || name.length > 150 || !/^[^\\/\x00-\x1f]+\.dem$/i.test(name)
        || !Number.isSafeInteger(bytes) || bytes < 16 || bytes > maxBytes) {
        return json(400, { error: '请选择不超过 256 MiB 的 .dem 文件。' });
      }
      const id = crypto.randomUUID();
      const uploadToken = crypto.randomUUID();
      const row = await db.prepare(`INSERT INTO replay_jobs (id, name, bytes, upload_token, status, created_at, expires_at, target)
        SELECT ?, ?, ?, ?, 'uploading', ?, ?, ? WHERE
        (SELECT COUNT(*) FROM replay_jobs WHERE status IN ('uploading','queued','parsing') AND expires_at > ?) < 8 RETURNING id`)
        .bind(id, name, bytes, uploadToken, time, time + day, target, time).first();
      return row ? json(201, { id, uploadToken, partSize }) : json(429, { error: '待处理任务已满，请稍后再试。' });
    }
  }

  const detail = /^\/api\/workbench\/jobs\/([0-9a-f-]{36})\/(analysis|wards)$/.exec(path);
  if (method === 'GET' && detail) {
    const report = await readWorkbenchReport(env, detail[1]);
    if (!report) return json(404, { error: '报告已过期或不存在。' });
    return json(200, detail[2] === 'analysis' ? report.analysis : {
      coordinateScale: wardMapScale,
      matches: [{ matchId: report.match.matchId, events: report.wardEvents }],
    });
  }

  const route = /^\/api\/workbench\/jobs\/([0-9a-f-]{36})(?:\/(parts\/(\d{1,2})|submit))?$/.exec(path);
  if (!route) return json(404, { error: '找不到分析任务。' });
  const [, id, action, indexText] = route;
  const job = await db.prepare('SELECT * FROM replay_jobs WHERE id = ? AND expires_at > ?').bind(id, time).first();
  if (!job) return json(404, { error: '报告已过期或不存在。' });
  if (!action && method === 'GET') return json(200, publicJob(job));
  if (!await sameSecret(request.headers.get('X-Upload-Token'), job.upload_token)) return json(403, { error: '上传凭据无效。' });
  if (!action && method === 'DELETE') {
    if (job.target !== 'workbench' || job.status !== 'complete') {
      return json(409, { error: '只能删除已完成的分析台报告。' });
    }
    try { await clearFiles(env, job); } catch { return json(503, { error: '暂时无法清理录像，请稍后重试。' }); }
    await db.prepare("DELETE FROM replay_jobs WHERE id = ? AND target = 'workbench' AND status = 'complete'").bind(id).run();
    return new Response(null, { status: 204 });
  }
  if (action === 'submit' && method === 'POST') {
    if (job.status !== 'uploading') return json(200, publicJob(job));
    for (let index = 0; index < partCount(job.bytes); index++) {
      if (!await env.WORKBENCH_FILES.head(partKey(id, index))) return json(409, { error: '录像尚未上传完整。' });
    }
    await db.prepare("UPDATE replay_jobs SET status = 'queued', expires_at = ? WHERE id = ? AND status = 'uploading'")
      .bind(time + day, id).run();
    return json(202, { id, status: 'queued' });
  }
  if (indexText != null && method === 'PUT' && job.status === 'uploading') {
    const index = Number(indexText);
    const length = Math.min(partSize, job.bytes - index * partSize);
    if (length <= 0) return json(400, { error: '录像分片编号无效。' });
    let bytes;
    try { bytes = await readBytes(request, length); } catch { return json(400, { error: '录像分片超出长度。' }); }
    if (bytes.length !== length) return json(400, { error: '录像分片长度无效。' });
    await env.WORKBENCH_FILES.put(partKey(id, index), bytes, { onlyIf: { etagDoesNotMatch: '*' } });
    return new Response(null, { status: 204 });
  }
  return json(409, { error: '当前状态无法执行这个操作。' });
}

export async function workbenchParser(request, env, path) {
  if (!workbenchEnabled(env)) return json(404, { error: '分析台尚未启用。' });
  if (!await sameSecret(request.headers.get('Authorization'), `Bearer ${env.WORKBENCH_TOKEN}`)) {
    return json(401, { error: 'Unauthorized parser.' });
  }
  const db = env.WORKBENCH_DB;
  const time = now();
  if (path === '/internal/workbench/claim' && request.method === 'POST') {
    await cleanWorkbench(env);
    const lease = crypto.randomUUID();
    const job = await db.prepare(`UPDATE replay_jobs SET status = 'parsing', lease_until = ?, lease_token = ?, attempts = attempts + 1
      WHERE id = (SELECT id FROM replay_jobs WHERE expires_at > ? AND attempts < 2 AND
        (status = 'queued' OR (status = 'parsing' AND lease_until <= ?)) ORDER BY created_at, id LIMIT 1)
      RETURNING id, bytes, target`).bind(time + leaseSeconds, lease, time, time).first();
    return json(200, { job: job ? { ...job, lease, parts: partCount(job.bytes) } : null });
  }
  const route = /^\/internal\/workbench\/([0-9a-f-]{36})\/(?:parts\/(\d{1,2})|(report))$/.exec(path);
  if (!route) return json(404, { error: 'Job not found.' });
  const [, id, indexText, reportRoute] = route;
  const lease = request.headers.get('X-Workbench-Lease');
  const job = await db.prepare(`SELECT id, bytes, target FROM replay_jobs WHERE id = ? AND status = 'parsing' AND
    lease_token = ? AND lease_until > ? AND expires_at > ?`).bind(id, lease, time, time).first();
  if (!job) return json(409, { error: 'Job lease expired.' });
  if (indexText != null && request.method === 'GET' && Number(indexText) < partCount(job.bytes)) {
    const part = await env.WORKBENCH_FILES.get(partKey(id, Number(indexText)));
    return part ? new Response(part.body, { headers: { 'Cache-Control': 'private, no-store' } }) : json(404, { error: 'Part missing.' });
  }
  if (reportRoute && request.method === 'POST') {
    let result;
    try { result = await input(request, 896 * 1024); } catch { return json(400, { error: 'Invalid report.' }); }
    const report = result?.report;
    if (report && (!/^[1-9]\d{0,19}$/.test(report.match?.matchId) || !validAnalysis(report.analysis, report.match.matchId)
      || !Array.isArray(report.match.players) || report.match.players.length !== 10
      || !report.match.players.every(player => Object.hasOwn(report.analysis.players, player.id))
      || !Array.isArray(report.wardEvents))) {
      return json(400, { error: 'Invalid report.' });
    }
    const reason = { invalid: job.target === 'inhouse' ? '需要一份有结算的真人 5v5 私人房间录像。'
      : '录像不完整、没有结算，或不属于支持的真人 5v5。', timeout: '解析超时，请尝试较短的录像。' };
    let stored = report;
    let error = report ? null : (Object.hasOwn(reason, result?.error) ? reason[result.error] : '解析运行失败，请重新上传。');
    if (report && job.target === 'inhouse') {
      let match;
      try { match = validateMatch(report.match); } catch { error = reason.invalid; }
      if (match) {
        const { spatial, ...summary } = match;
        const outcome = spatial ? await insertSpatialMatch(env.DB, summary, spatial) : { inserted: await insertMatch(env.DB, summary) };
        if (outcome.spatialAccepted === false || !await storeMatchAnalysis(env.DB, match.matchId, report.analysis, false)) {
          error = '这份录像与已收录比赛的阵容不一致。';
        } else {
          stored = { matchId: match.matchId, alreadyImported: !outcome.inserted };
        }
      }
      if (error) stored = null;
    }
    const saved = await db.prepare(`UPDATE replay_jobs SET status = ?, report = ?, error = ?, expires_at = ?, lease_token = NULL
      WHERE id = ? AND status = 'parsing' AND lease_token = ? AND lease_until > ? RETURNING id`)
      .bind(stored ? 'complete' : 'failed', stored ? JSON.stringify(stored) : null, error, now() + (stored ? 7 : 1) * day, id, lease, now()).first();
    if (!saved) return json(409, { error: 'Job lease expired.' });
    await clearFiles(env, job).catch(() => {});
    return json(200, { id });
  }
  return json(404, { error: 'Job not found.' });
}
