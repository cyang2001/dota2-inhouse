import { rememberReportOwner, reportDeleteAction } from './workbench-owner.js';

const get = (id) => document.getElementById(id);
const jobsPath = '/api/workbench/jobs';
const inhouse = location.pathname === '/upload-replay';
if (inhouse) {
  document.title = '上传内战录像｜Dota 2';
  get('page-title').textContent = '上传内战录像';
  get('page-description').textContent = '上传已结算的真人 5v5 私人房间录像，通过校验后自动计入内战战绩。';
  get('list-title').textContent = '内战投稿';
}
function jobLink(job) {
  if (job.matchId) return '/#match/' + job.matchId;
  return job.detail ? `/workbench/${job.id}` : '#' + job.id;
}
const selected = () => /^[\da-f-]{36}$/.test(location.hash.slice(1)) ? location.hash.slice(1) : '';
const labels = { uploading: '上传中', queued: '排队中', parsing: '解析中', complete: '解析完成', failed: '解析失败' };
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
let refreshNumber = 0;
let renderedJobs = '';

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
  panel.replaceChildren(node('h2', job.name));
  if (inhouse && job.matchId) {
    const link = node('a', job.alreadyImported ? '比赛已收录，查看对局' : '已计入内战战绩，查看对局');
    link.href = jobLink(job);
    panel.append(link);
  } else if (job.detail) {
    const link = node('a', '打开报告');
    link.href = `/workbench/${job.id}`;
    panel.append(link, node('p', `报告保留至 ${date.format(job.expires_at * 1000)}`));
  } else {
    panel.append(node('p', job.error ?? (job.status === 'complete' ? '这份测试报告使用旧格式，请重新上传录像。' : labels[job.status])));
  }
}

function renderJobs(jobs) {
  const signature = JSON.stringify(jobs);
  if (renderedJobs === signature) return;
  renderedJobs = signature;
  const list = get('jobs');
  list.replaceChildren(...jobs.map(job => {
    const link = node('a', job.name);
    link.href = jobLink(job);
    const item = node('li');
    const actions = node('span');
    actions.append(node('span', labels[job.status]));
    if (!inhouse && job.status === 'complete') {
      const remove = reportDeleteAction(job.id, () => {
        if (selected() === job.id) history.replaceState(null, '', location.pathname + location.search);
        item.remove();
        renderedJobs = '';
        get('jobs-status').textContent = '报告已删除。';
        refresh();
      });
      if (remove) actions.append(remove);
    }
    item.append(link, actions);
    return item;
  }));
  if (!jobs.length) list.append(node('li', inhouse ? '暂无内战投稿。' : '暂无共享报告。'));
}

async function refresh() {
  const current = ++refreshNumber;
  const id = selected();
  try {
    const { jobs } = await api(jobsPath + (inhouse ? '?target=inhouse' : ''));
    if (current !== refreshNumber) return;
    renderJobs(jobs);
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
    } else {
      renderedJobs = '';
      get('jobs').replaceChildren(node('li', '读取任务失败。'));
    }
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
      body: JSON.stringify({ name: file.name, bytes: file.size, target: inhouse ? 'inhouse' : 'workbench' }) });
    uploadHeaders['X-Upload-Token'] = job.uploadToken;
    const canDelete = inhouse || rememberReportOwner(job.id, job.uploadToken);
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
    status.textContent = canDelete ? '上传完成，已加入解析队列。现在可以关闭页面。'
      : '上传完成，已加入解析队列。浏览器未能保存报告的删除凭据。';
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
