/* Trash: everything deleted anywhere in the app lands here and can be restored by the user. */

const ENTITY_LABELS = {
  course: 'مادة', student: 'طالب', session: 'حصة مدفوعة', attendance: 'حضور', payment: 'دفعة',
  expense: 'مصروف', workspace: 'ورك سبيس', owner: 'مالك', closing: 'إقفال', allocation: 'تخصيص قاعة',
  room: 'قاعة', ai: 'ذكاء اصطناعي', expenseCategory: 'تصنيف مصروف', user: 'مستخدم', role: 'دور', auth: 'دخول', backup: 'نسخة احتياطية'
};

let trashItems = [];

function formatDateTime(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
}

async function loadTrash() {
  const response = await fetch('/api/trash');
  if (!response.ok) { alert('تعذر تحميل المحذوفات.'); return; }
  trashItems = (await response.json()).items || [];
  const select = document.getElementById('trash-entity');
  const current = select.value;
  const kinds = [...new Set(trashItems.map(item => item.entity))];
  select.innerHTML = '<option value="">كل الأنواع</option>' +
    kinds.map(kind => `<option value="${kind}">${escapeHtml(ENTITY_LABELS[kind] || kind)}</option>`).join('');
  select.value = kinds.includes(current) ? current : '';
  renderTrash();
}

function renderTrash() {
  const entity = document.getElementById('trash-entity').value;
  const state = document.getElementById('trash-state').value;
  const query = document.getElementById('trash-search').value.trim().toLowerCase();
  const rows = trashItems.filter(item =>
    (!entity || item.entity === entity) &&
    (state === '' || (state === 'restored') === Boolean(item.restoredAt)) &&
    (!query || [item.label, item.context, item.deletedBy].join(' ').toLowerCase().includes(query)));
  document.getElementById('trash-count').textContent = `${rows.length} عنصر`;
  document.getElementById('trash-body').innerHTML = rows.length ? rows.map(item => `
    <tr>
      <td><span class="badge badge-primary">${escapeHtml(ENTITY_LABELS[item.entity] || item.entity)}</span></td>
      <td style="font-weight:700;">${escapeHtml(item.label || '-')}</td>
      <td>${escapeHtml(item.context || '-')}</td>
      <td>${escapeHtml(item.deletedBy || '-')}</td>
      <td>${escapeHtml(formatDateTime(item.deletedAt))}</td>
      <td>${item.restoredAt
        ? `<span class="badge badge-success">تم الاسترجاع ${escapeHtml(formatDateTime(item.restoredAt))}</span>`
        : `<button class="btn btn-success" onclick="restoreTrashItem('${escapeHtml(item.id)}')"><i class="fa-solid fa-rotate-left"></i> استرجاع</button>`}</td>
    </tr>`).join('')
    : '<tr><td colspan="6" class="admin-empty-state">لا توجد عناصر</td></tr>';
}

async function restoreTrashItem(id) {
  const response = await fetch('/api/trash/restore', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id })
  });
  const result = await response.json();
  if (!response.ok) {
    const missing = result.permissions ? `\n(الصلاحيات المطلوبة: ${result.permissions.map(p => PERMISSION_LABELS[p] || p).join('، ')})` : '';
    alert((result.error === 'permission denied' ? 'ليس لديك صلاحية استرجاع هذا العنصر.' : result.error || 'تعذر الاسترجاع.') + missing);
    return;
  }
  // The restored record changes the live data, so reload it (this also refreshes the data version).
  await initDB();
  await loadTrash();
  alert('تم الاسترجاع بنجاح.');
}
