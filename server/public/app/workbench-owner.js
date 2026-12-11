const ownerKey = (id) => `dota.workbench.owner.${id}`;

export function rememberReportOwner(id, token) {
  try {
    localStorage.setItem(ownerKey(id), token);
    return true;
  } catch {
    return false;
  }
}

export function reportDeleteAction(id, onDelete) {
  let token;
  try { token = localStorage.getItem(ownerKey(id)); } catch { return null; }
  if (!token) return null;

  const action = document.createElement('span');
  action.className = 'report-delete-action';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '删除报告';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  action.append(button, status);
  button.addEventListener('click', async () => {
    if (!confirm('删除这份分析报告？删除后，其他成员也无法查看。')) return;
    button.disabled = true;
    status.textContent = '';
    try {
      const response = await fetch(`/api/workbench/jobs/${id}`, {
        method: 'DELETE',
        headers: { 'X-Workbench': '1', 'X-Upload-Token': token },
      });
      if (response.status !== 204 && response.status !== 404) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error);
      }
    } catch (error) {
      status.textContent = error.message || '删除失败，请重试。';
      button.disabled = false;
      return;
    }
    try { localStorage.removeItem(ownerKey(id)); } catch { /* The report has already been deleted. */ }
    onDelete();
  });
  return action;
}
