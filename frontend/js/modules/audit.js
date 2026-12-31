/* Change log viewer (read-only). */

const ACTION_LABELS = {
  create: 'إضافة', update: 'تعديل', delete: 'حذف', restore: 'استرجاع', login: 'تسجيل دخول',
  login_failed: 'محاولة دخول فاشلة', logout: 'تسجيل خروج', password_change: 'تغيير كلمة المرور',
  setup: 'إنشاء الحساب الأول', query: 'استعلام ذكاء اصطناعي', export: 'تصدير نسخة', email: 'إرسال نسخة بالبريد'
};
const ACTION_BADGES = {
  create: 'badge-success', update: 'badge-warning', delete: 'badge-danger', restore: 'badge-primary',
  login_failed: 'badge-danger'
};
const FIELD_LABELS = {
  name: 'الاسم', phone: 'الهاتف', fee: 'السعر', paid: 'المدفوع', professor: 'المعيد',
  instructorPercentage: 'نسبة المعيد', amount: 'المبلغ', date: 'التاريخ', type: 'النوع',
  paymentMethod: 'طريقة الدفع', paid50: 'دفع الحصة', paid50Method: 'طريقة دفع الحصة', present: 'حضور',
  studentName: 'الطالب', courseName: 'المادة', room: 'القاعة', day: 'اليوم', startTime: 'من',
  endTime: 'إلى', percentage: 'النسبة', color: 'اللون', extra: 'ملاحظات'
};

let auditOffset = 0;
let auditTimer = null;

function formatAuditValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (value === true) return 'نعم';
  if (value === false) return 'لا';
  return String(value);
}

function auditDetails(entry) {
  const parts = [];
  if (entry.context) parts.push(`<span style="color:var(--text-muted);">${escapeHtml(entry.context)}</span>`);
  (entry.changes || []).forEach(change => {
    const label = FIELD_LABELS[change.field] || change.field;
    if (entry.action === 'update') {
      parts.push(`<div><b>${escapeHtml(label)}:</b> <span style="color:var(--red-fg);text-decoration:line-through;">${escapeHtml(formatAuditValue(change.from))}</span> ← <span style="color:var(--green-fg);">${escapeHtml(formatAuditValue(change.to))}</span></div>`);
    } else {
      const value = entry.action === 'delete' ? change.from : change.to;
      parts.push(`<div><b>${escapeHtml(label)}:</b> ${escapeHtml(formatAuditValue(value))}</div>`);
    }
  });
  if (entry.client && entry.entity === 'auth') parts.push(`<span style="color:var(--text-muted);">IP: ${escapeHtml(entry.client)}</span>`);
  return parts.join('') || '—';
}

function fillSelect(id, values, labelOf) {
  const select = document.getElementById(id);
  const current = select.value;
  select.innerHTML = '<option value="">الكل</option>' +
    values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(labelOf ? labelOf(value) : value)}</option>`).join('');
  select.value = values.includes(current) ? current : '';
}

function loadAuditDebounced() {
  clearTimeout(auditTimer);
  auditTimer = setTimeout(() => loadAudit(true), 300);
}

async function loadAudit(reset) {
  if (reset) auditOffset = 0;
  const params = new URLSearchParams({ limit: 100, offset: auditOffset });
  [['from', 'audit-from'], ['to', 'audit-to'], ['user', 'audit-user'], ['entity', 'audit-entity'],
   ['action', 'audit-action'], ['q', 'audit-search']].forEach(([key, id]) => {
    const value = document.getElementById(id).value.trim();
    if (value) params.set(key, value);
  });
  const response = await fetch('/api/audit?' + params);
  if (!response.ok) { alert('تعذر تحميل سجل التغييرات.'); return; }
  const result = await response.json();
  if (reset) {
    fillSelect('audit-user', result.users || []);
    fillSelect('audit-entity', Object.keys(ENTITY_LABELS), key => ENTITY_LABELS[key]);
    fillSelect('audit-action', Object.keys(ACTION_LABELS), key => ACTION_LABELS[key]);
  }
  const rows = result.entries.map(entry => `
    <tr>
      <td style="white-space:nowrap;">${escapeHtml(formatDateTime(entry.ts))}</td>
      <td style="font-weight:700;">${escapeHtml(entry.user || '-')}</td>
      <td><span class="badge ${ACTION_BADGES[entry.action] || 'badge-primary'}">${escapeHtml(ACTION_LABELS[entry.action] || entry.action)}</span></td>
      <td>${escapeHtml(ENTITY_LABELS[entry.entity] || entry.entity || '-')}</td>
      <td>${escapeHtml(entry.label || '-')}</td>
      <td style="min-width:240px;">${auditDetails(entry)}</td>
    </tr>`).join('');
  const body = document.getElementById('audit-body');
  if (reset) body.innerHTML = '';
  body.insertAdjacentHTML('beforeend', rows);
  if (reset && !result.entries.length) body.innerHTML = '<tr><td colspan="6" class="admin-empty-state">لا توجد سجلات</td></tr>';
  auditOffset += result.entries.length;
  document.getElementById('audit-count').textContent = `${result.total} سجل`;
  document.getElementById('audit-more').hidden = auditOffset >= result.total;
}
