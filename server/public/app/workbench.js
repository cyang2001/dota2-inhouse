const get = (id) => document.getElementById(id);
const jobsPath = '/api/workbench/jobs';
const selected = () => /^[\da-f-]{36}$/.test(location.hash.slice(1)) ? location.hash.slice(1) : '';
const labels = { uploading: '上传中', queued: '排队中', parsing: '解析中', complete: '解析完成', failed: '解析失败' };
const sideNames = { radiant: '天辉', dire: '夜魇' };
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
let refreshNumber = 0;

function node(tag, value) {
  const result = document.createElement(tag);
  if (value != null) result.textContent = value;
  return result;
}

async function api(path, options) {
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function reportView(job) {
  const panel = get('report');
  panel.hidden = false;
  const report = job.report;
  panel.replaceChildren(node('h2', report ? `比赛 ${report.matchId}` : job.name));
  if (!report) {
    panel.append(node('p', job.error ?? labels[job.status]));
    return;
  }
  const time = `${Math.floor(report.duration / 60)} 分 ${report.duration % 60} 秒`;
  panel.append(node('p', `${sideNames[report.winner]}获胜 · ${report.radiantScore}–${report.direScore} · ${time} · ${report.patch ?? '版本待确认'}`));
  panel.append(node('p', `团战 ${report.teamfights} 次 · 报告保留至 ${date.format(job.expires_at * 1000)}`));
  for (const [side, title] of Object.entries(sideNames)) {
    const wrap = node('div');
    wrap.className = 'scroll';
    const table = node('table');
    table.createCaption().textContent = title;
    const columns = ['玩家', '英雄', 'K/D/A', 'GPM', 'XPM', '净资产', '正补', '英雄伤害'];
    for (const label of columns) {
      const header = node('th', label);
      header.scope = 'col';
      const head = table.tHead ?? table.createTHead();
      (head.rows[0] ?? head.insertRow()).append(header);
    }
    const body = table.createTBody();
    for (const player of report.players.filter(player => player.team === side)) {
      const row = body.insertRow();
      for (const value of [player.name, player.hero, `${player.kills}/${player.deaths}/${player.assists}`,
        player.gpm, player.xpm, player.net_worth, player.last_hits, player.heroDamage]) {
        row.append(node('td', value ?? '—'));
      }
    }
    wrap.append(table);
    const wards = report.wards[side];
    panel.append(wrap, node('p', `${title}眼位 · 假眼 ${wards.observer} · 真眼 ${wards.sentry}`));
  }
}

async function refresh() {
  const current = ++refreshNumber;
  const id = selected();
  try {
    const { jobs } = await api(jobsPath);
    if (current !== refreshNumber) return;
    get('jobs').replaceChildren(...jobs.map(job => {
      const link = node('a', job.name);
      link.href = '#' + job.id;
      const item = node('li');
      item.append(link, node('span', labels[job.status]));
      return item;
    }));
    if (!jobs.length) get('jobs').append(node('li', '暂无共享报告。'));
    if (!id) {
      get('report').hidden = true;
      return;
    }
    const job = await api(`${jobsPath}/${id}`);
    if (current === refreshNumber) reportView(job);
  } catch (error) {
    if (current !== refreshNumber) return;
    if (id) {
      get('report').hidden = false;
      get('report').replaceChildren(node('p', error.message));
    } else get('jobs').replaceChildren(node('li', '读取任务失败。'));
  }
}

get('upload').addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = get('replay').files[0];
  if (!file) return;
  const status = get('status');
  const progress = get('progress');
  const submit = get('submit');
  submit.disabled = true;
  progress.hidden = true;
  status.textContent = '正在准备上传…';
  try {
    const uploadHeaders = { 'X-Workbench': '1' };
    const job = await api(jobsPath, { method: 'POST', headers: { ...uploadHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, bytes: file.size }) });
    uploadHeaders['X-Upload-Token'] = job.uploadToken;
    progress.max = file.size;
    progress.value = 0;
    progress.hidden = false;
    for (let offset = 0; offset < file.size; offset += job.partSize) {
      const end = Math.min(file.size, offset + job.partSize);
      await api(`${jobsPath}/${job.id}/parts/${offset / job.partSize}`, {
        method: 'PUT', headers: uploadHeaders, body: file.slice(offset, end),
      });
      progress.value = end;
    }
    await api(`${jobsPath}/${job.id}/submit`, { method: 'POST', headers: uploadHeaders });
    status.textContent = '上传完成，已加入解析队列。现在可以关闭页面。';
    location.hash = job.id;
    get('upload').reset();
    refresh();
  } catch (error) {
    status.textContent = error.message || '上传失败，请重试。';
  } finally {
    submit.disabled = false;
  }
});

window.addEventListener('hashchange', refresh);
setInterval(refresh, 4000);
refresh();
