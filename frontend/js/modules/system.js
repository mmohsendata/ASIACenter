/* Administrator analytics: server health, storage and website usage (read-only). */

let systemTimer = null;

// Keep numbers with Latin units readable inside right-to-left text.
function sysLtr(text) { return `\u2066${text}\u2069`; }

function sysBytes(value) {
  if (value === null || value === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = Number(value), i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return sysLtr(`${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${units[i]}`);
}

function sysDuration(seconds) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return [d ? `${d} يوم` : '', h ? `${h} ساعة` : '', `${m} دقيقة`].filter(Boolean).join(' ');
}

function sysStat(label, value, icon, tone, hint) {
  return `<div class="stat-card"><div class="stat-info"><h4>${label}</h4><div class="stat-val">${value}</div>${hint ? `<small class="sys-hint">${hint}</small>` : ''}</div>
    <div class="stat-icon" style="background:var(--${tone}-bg);color:var(--${tone}-fg);"><i class="fa-solid ${icon}"></i></div></div>`;
}

// Vertical bars that stretch to the available width; values are shown on hover (title).
function sysColumns(items, unit) {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<div class="sys-columns">${items.map(i => `
    <div class="sys-col" title="${escapeHtml(i.label)}: ${i.value}${unit || ''}">
      <span class="sys-col-bar" style="height:${Math.max(i.value ? 4 : 0, (i.value / max) * 100)}%"></span>
      <span class="sys-col-label">${escapeHtml(i.short || i.label)}</span>
    </div>`).join('')}</div>`;
}

function sysRows(items, formatter) {
  const max = Math.max(1, ...items.map(i => i.value));
  if (!items.length) return '<p class="focus-empty">لا توجد بيانات بعد.</p>';
  return `<div class="sys-rows">${items.map(i => `
    <div class="sys-row"><span class="sys-row-label">${escapeHtml(i.label)}</span>
      <span class="sys-row-track"><span style="width:${(i.value / max) * 100}%"></span></span>
      <span class="sys-row-value">${formatter ? formatter(i.value) : i.value.toLocaleString()}</span></div>`).join('')}</div>`;
}

function sysBox(title, icon, content) {
  return `<div class="box"><div class="box-header"><div class="box-title"><i class="fa-solid ${icon}" style="color:var(--primary-light);"></i> ${title}</div></div>${content}</div>`;
}

function renderSystemStats(d) {
  const u = d.usage, s = d.server, st = d.storage;
  const disk = st.disk;
  const diskPct = disk ? Math.round((disk.used / disk.total) * 100) : null;

  // Health summary
  const checks = [];
  if (disk) checks.push(diskPct >= 90 ? ['danger', `المساحة شبه ممتلئة (${diskPct}%)`] : diskPct >= 75 ? ['warning', `استهلاك المساحة ${diskPct}%`] : ['ok', `المساحة المتاحة جيدة (${100 - diskPct}% فارغة)`]);
  checks.push(u.totals.serverErrors ? ['danger', `${u.totals.serverErrors} خطأ داخلي في الخادم خلال 30 يومًا`] : ['ok', 'لا توجد أخطاء داخلية في الخادم']);
  const latest = st.backups.latest && new Date(st.backups.latest.modified);
  if (!st.backups.count) checks.push(['danger', 'لا توجد نسخ احتياطية']);
  else if (latest && (Date.now() - latest.getTime()) > 48 * 3600 * 1000) checks.push(['warning', 'آخر نسخة احتياطية أقدم من 48 ساعة']);
  else checks.push(['ok', `آخر نسخة احتياطية: ${formatDateTime(st.backups.latest.modified)}`]);
  document.getElementById('system-health').innerHTML = checks.map(([tone, text]) =>
    `<span class="sys-pill ${tone}"><i class="fa-solid ${tone === 'ok' ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i> ${escapeHtml(text)}</span>`).join('');

  const load = s.load ? s.load.map(v => v.toFixed(2)).join(' / ') : '—';
  const serverCards = [
    sysStat('البيئة', escapeHtml(s.environment), 'fa-cloud', 'blue', `Python ${sysLtr(escapeHtml(s.python))}`),
    sysStat('مدة التشغيل', sysDuration(u.uptimeSeconds), 'fa-clock', 'green', `منذ ${escapeHtml(formatDateTime(u.startedAt))}`),
    sysStat('ذاكرة الخادم', sysBytes(s.memoryBytes), 'fa-memory', 'purple', `${s.threads} مسار تشغيل`),
    sysStat('حمل المعالج', sysLtr(load), 'fa-microchip', 'amber', `${s.cpus || '?'} نواة`),
    sysStat('الجلسات النشطة', s.sessions, 'fa-user-lock', 'blue', 'مستخدمون مسجلو الدخول الآن'),
    sysStat('سرعة الاستجابة', sysLtr(`${u.latency.p50} ms`), 'fa-gauge-high', 'green', `95%: ${sysLtr(u.latency.p95 + ' ms')} · الأعلى ${sysLtr(u.latency.max + ' ms')}`)
  ].join('');

  const usageCards = [
    sysStat('الطلبات (30 يومًا)', u.totals.requests.toLocaleString(), 'fa-arrow-right-arrow-left', 'blue', `API: ${u.totals.api.toLocaleString()} · ملفات: ${u.totals.static.toLocaleString()}`),
    sysStat('زوار فريدون', u.totals.uniqueVisitors.toLocaleString(), 'fa-users', 'green', 'عناوين مختلفة (مجهولة الهوية)'),
    sysStat('أخطاء العميل 4xx', u.totals.clientErrors.toLocaleString(), 'fa-circle-exclamation', 'amber', 'دخول خاطئ أو صلاحيات'),
    sysStat('أخطاء الخادم 5xx', u.totals.serverErrors.toLocaleString(), 'fa-bug', 'red', 'تحتاج مراجعة إن ظهرت')
  ].join('');

  const dayLabel = day => day.slice(5);
  const requestsSeries = u.days.map(x => ({ label: x.day, short: dayLabel(x.day), value: x.requests }));
  const visitorsSeries = u.days.map(x => ({ label: x.day, short: dayLabel(x.day), value: x.visitors }));
  const hoursSeries = u.hours.map((n, h) => ({ label: `${h}:00 UTC`, short: String(h), value: n }));
  const activitySeries = d.activity.perDay.map(x => ({ label: x.day, short: dayLabel(x.day), value: x.events }));

  const deviceLabels = { desktop: 'كمبيوتر', mobile: 'موبايل', tablet: 'تابلت' };
  const browsers = Object.entries(u.browsers).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v }));
  const devices = Object.entries(u.devices).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: deviceLabels[k] || k, value: v }));

  const diskBox = disk ? `
    <div class="sys-disk"><div class="sys-disk-bar ${diskPct >= 90 ? 'danger' : diskPct >= 75 ? 'warning' : ''}"><span style="width:${diskPct}%"></span></div>
    <div class="sys-disk-legend"><span>المستخدم ${sysBytes(disk.used)}</span><span>المتاح ${sysBytes(disk.free)}</span><span>الإجمالي ${sysBytes(disk.total)}</span></div></div>` :
    '<p class="focus-empty">تعذر قراءة مساحة القرص.</p>';
  const fileRows = st.files.map(f => `<tr><td><strong>${escapeHtml(f.label)}</strong><br><small dir="ltr" class="sys-hint">${escapeHtml(f.name)}</small></td>
    <td>${sysBytes(f.size)}</td><td>${escapeHtml(formatDateTime(f.modified))}</td></tr>`).join('');
  const recordRows = sysRows(d.records.map(r => ({ label: r.label, value: r.count })));
  const routeRows = d.usage.topRoutes.map(r => `<tr><td dir="ltr" style="text-align:right">${escapeHtml(r.route)}</td><td>${r.count.toLocaleString()}</td>
    <td>${sysLtr(r.avgMs + ' ms')}</td><td>${r.errors ? `<span class="badge badge-danger">${r.errors}</span>` : '0'}</td></tr>`).join('');
  const errorRows = u.recentErrors.length ? `<table><thead><tr><th>الوقت</th><th>المسار</th><th>الحالة</th></tr></thead><tbody>${u.recentErrors.map(e =>
    `<tr><td>${escapeHtml(formatDateTime(e.ts))}</td><td dir="ltr" style="text-align:right">${escapeHtml(e.path)}</td><td>${e.status}</td></tr>`).join('')}</tbody></table>` :
    '<p class="focus-empty">لا توجد أخطاء مسجلة منذ آخر تشغيل.</p>';

  document.getElementById('system-body').innerHTML = `
    <div class="stats-grid">${serverCards}</div>
    ${sysBox('استخدام الموقع', 'fa-chart-line', `<div class="stats-grid">${usageCards}</div>
      <div class="sys-grid">
        <div><h4 class="sys-title">الطلبات يوميًا</h4>${sysColumns(requestsSeries)}</div>
        <div><h4 class="sys-title">الزوار يوميًا</h4>${sysColumns(visitorsSeries)}</div>
      </div>
      <div class="sys-grid">
        <div><h4 class="sys-title">ساعات الذروة (UTC)</h4>${sysColumns(hoursSeries)}</div>
        <div><h4 class="sys-title">المتصفحات</h4>${sysRows(browsers)}<h4 class="sys-title" style="margin-top:1rem">الأجهزة</h4>${sysRows(devices)}</div>
      </div>
      <h4 class="sys-title">أكثر المسارات استخدامًا</h4>
      <div class="table-responsive"><table class="sys-table"><thead><tr><th>المسار</th><th>الطلبات</th><th>متوسط الزمن</th><th>أخطاء</th></tr></thead><tbody>${routeRows || '<tr><td colspan="4" class="focus-empty">لا توجد بيانات بعد.</td></tr>'}</tbody></table></div>
      <h4 class="sys-title" style="margin-top:1rem">آخر الأخطاء الداخلية</h4><div class="table-responsive">${errorRows}</div>`)}
    ${sysBox('التخزين', 'fa-hard-drive', `
      <p class="payment-history-hint">${escapeHtml(st.path)} — حجم ملفات التطبيق ${sysBytes(st.appDataBytes)}</p>
      ${diskBox}
      <div class="sys-grid">
        <div><h4 class="sys-title">الملفات</h4><div class="table-responsive"><table class="sys-table"><thead><tr><th>الملف</th><th>الحجم</th><th>آخر تعديل</th></tr></thead><tbody>${fileRows}
          <tr><td><strong>النسخ الاحتياطية</strong><br><small class="sys-hint">${st.backups.count} ملف</small></td><td>${sysBytes(st.backups.size)}</td><td>${st.backups.latest ? escapeHtml(formatDateTime(st.backups.latest.modified)) : '—'}</td></tr></tbody></table></div></div>
        <div><h4 class="sys-title">عدد السجلات</h4>${recordRows}<p class="sys-hint" style="margin-top:.6rem">عناصر في المحذوفات: ${d.trashItems}</p></div>
      </div>`)}
    ${sysBox('نشاط المستخدمين (سجل التغييرات)', 'fa-clock-rotate-left', `
      <p class="payment-history-hint">إجمالي الأحداث المسجلة: ${d.activity.total.toLocaleString()}</p>
      <div class="sys-grid">
        <div><h4 class="sys-title">الأحداث يوميًا</h4>${sysColumns(activitySeries)}</div>
        <div><h4 class="sys-title">حسب المستخدم</h4>${sysRows(d.activity.byUser.map(([k, v]) => ({ label: k, value: v })))}
          <h4 class="sys-title" style="margin-top:1rem">حسب نوع البيانات</h4>${sysRows(d.activity.byEntity.map(([k, v]) => ({ label: (typeof ENTITY_LABELS !== 'undefined' && ENTITY_LABELS[k]) || k, value: v })))}</div>
      </div>`)}`;
}

async function loadSystemStats() {
  try {
    const response = await fetch('/api/system/stats');
    if (!response.ok) throw new Error(String(response.status));
    renderSystemStats(await response.json());
  } catch (error) {
    document.getElementById('system-body').innerHTML = '<div class="box"><p class="focus-empty">تعذر تحميل التحليلات.</p></div>';
  }
}

function startSystemPage() {
  stopSystemPage();
  loadSystemStats();
  systemTimer = setInterval(() => {
    const section = document.getElementById('tab-system');
    if (section && section.style.display !== 'none' && !document.hidden) loadSystemStats();
  }, 30000);
}

function stopSystemPage() {
  if (systemTimer) { clearInterval(systemTimer); systemTimer = null; }
}
