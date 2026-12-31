/* Customizable dashboard board: widgets can be added, removed, dragged, resized, re-typed and re-sourced.
   Layouts are saved per user on the server, with named bookmarks and a reset to the default. */

const BOARD_COLORS = ['#2563eb', '#ef4444', '#10b981', '#f59e0b', '#9333ea', '#0ea5e9', '#64748b', '#84cc16', '#c026d3'];
const BOARD_STATUS_COLORS = ['#10b981', '#f59e0b', '#ef4444'];

const BOARD_TYPES = {
  bar: 'أعمدة', hbar: 'أعمدة أفقية', line: 'خطي', area: 'مساحة', donut: 'دائري مجوّف', pie: 'دائري', table: 'جدول', kpi: 'مؤشر'
};
const BOARD_CATEGORY_TYPES = ['bar', 'hbar', 'donut', 'pie', 'table'];
const BOARD_SERIES_TYPES = ['line', 'area', 'bar', 'table'];

const money = v => `${Number(v || 0).toLocaleString()} ج.م`;
const pct = v => `${Number(v || 0).toFixed(1)}%`;

/* ---------- data sources ---------- */

const BOARD_KPIS = {
  'kpi.net': ['صافي النتيجة', S => S.fm.net, money, 'fa-chart-pie', true],
  'kpi.totalCenterIncome': ['إجمالي دخل المركز', S => S.fm.totalCenterIncome, money, 'fa-sack-dollar'],
  'kpi.expenses': ['المصروفات', S => S.fm.expenses, money, 'fa-receipt'],
  'kpi.outstanding': ['المتبقي على الطلاب', S => S.fm.outstanding, money, 'fa-hourglass-half'],
  'kpi.courseGross': ['تحصيل الكورسات', S => S.fm.courseGross, money, 'fa-file-invoice-dollar'],
  'kpi.instructorShare': ['حصة المعيدين', S => S.fm.instructorShare, money, 'fa-chalkboard-user'],
  'kpi.courseCenterIncome': ['حصة المركز من الكورسات', S => S.fm.courseCenterIncome, money, 'fa-building-columns'],
  'kpi.sessionIncome': ['دخل حصص الطلاب', S => S.fm.sessionIncome, money, 'fa-money-bill-wave'],
  'kpi.workspaceIncome': ['دخل الورك سبيس', S => S.fm.workspaceIncome, money, 'fa-laptop-code'],
  'kpi.enrollments': ['تسجيلات الطلاب', S => S.enrollments.length, v => Number(v).toLocaleString(), 'fa-user-graduate'],
  'kpi.courses': ['عدد المواد', S => S.courseCount, v => Number(v).toLocaleString(), 'fa-book-open'],
  'kpi.attendance': ['سجلات الحضور', S => S.attendanceCount, v => Number(v).toLocaleString(), 'fa-user-check'],
  'kpi.netMargin': ['هامش صافي الربح', S => S.fm.netMargin, pct, 'fa-percent'],
  'kpi.collection': ['كفاءة التحصيل', S => S.fm.collectionEfficiency, pct, 'fa-bullseye']
};

function boardTop(map, limit) {
  const entries = [...map.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return limit ? entries.slice(0, limit) : entries;
}

function boardInstructorMap(S, valueOf) {
  const map = new Map();
  S.enrollments.forEach(item => {
    const name = (item.course.professor || '').trim() || 'بدون معيد';
    map.set(name, (map.get(name) || 0) + valueOf(item));
  });
  return map;
}

const BOARD_SOURCES = {
  income_vs_expenses: {
    label: 'الإيرادات مقابل المصروفات', kind: 'category', type: 'bar', suffix: ' ج.م',
    build: S => ({ labels: ['دفعات الكورسات', 'حصص الطلاب', 'ورك سبيس', 'مصروفات'],
      values: [S.coursePayments, S.fm.sessionIncome, S.fm.workspaceIncome, S.fm.expenses],
      colors: ['#2563eb', '#10b981', '#9333ea', '#ef4444'] })
  },
  income_composition: {
    label: 'مكونات دخل المركز', kind: 'category', type: 'donut', suffix: ' ج.م',
    build: S => ({ labels: ['حصة المركز من الكورسات', 'حصص الطلاب', 'الورك سبيس'],
      values: [S.fm.courseCenterIncome, S.fm.sessionIncome, S.fm.workspaceIncome], colors: ['#2563eb', '#10b981', '#9333ea'] })
  },
  payment_status: {
    label: 'حالات سداد الطلاب', kind: 'category', type: 'donut', suffix: '',
    build: S => ({ labels: ['مسدد بالكامل', 'مسدد جزئياً', 'غير مسدد'],
      values: [S.statusCounts.paid, S.statusCounts.partial, S.statusCounts.unpaid], colors: BOARD_STATUS_COLORS })
  },
  payment_methods: {
    label: 'نقداً مقابل التحويل', kind: 'category', type: 'donut', suffix: ' ج.م',
    build: S => ({ labels: ['نقداً', 'تحويل'],
      values: [S.fm.cashCourse + S.fm.cashSession, S.fm.transferCourse + S.fm.transferSession], colors: ['#10b981', '#2563eb'] })
  },
  expense_categories: {
    label: 'المصروفات حسب التصنيف', kind: 'category', type: 'donut', suffix: ' ج.م', limitable: true,
    build: (S, limit) => { const e = boardTop(S.fm.expenseCategories, limit);
      return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: BOARD_COLORS }; }
  },
  top_courses_collection: {
    label: 'أعلى المواد تحصيلاً', kind: 'category', type: 'hbar', suffix: ' ج.م', limitable: true,
    build: (S, limit) => { const e = boardTop(S.fm.courseGrossByCourse, limit);
      return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: ['#10b981'] }; }
  },
  top_courses_enrollment: {
    label: 'أعلى المواد تسجيلاً', kind: 'category', type: 'hbar', suffix: '', limitable: true,
    build: (S, limit) => { const m = new Map(); S.courses.forEach(c => m.set(c.name || 'بدون اسم',
        (c.students || []).filter(st => S.status === 'all' || dashboardEnrollmentStatus(st, c) === S.status).length));
      const e = boardTop(m, limit); return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: ['#2563eb'] }; }
  },
  outstanding_by_course: {
    label: 'المتبقي على الطلاب حسب المادة', kind: 'category', type: 'hbar', suffix: ' ج.م', limitable: true,
    build: (S, limit) => { const m = new Map(); S.enrollments.forEach(i => {
        const left = Math.max(0, Number(i.student.fee ?? i.course.fee ?? 0) - Number(i.student.paid || 0));
        m.set(i.course.name || 'بدون اسم', (m.get(i.course.name || 'بدون اسم') || 0) + left); });
      const e = boardTop(m, limit); return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: ['#ef4444'] }; }
  },
  instructor_collection: {
    label: 'تحصيل كل معيد', kind: 'category', type: 'hbar', suffix: ' ج.م', limitable: true,
    build: (S, limit) => { const e = boardTop(boardInstructorMap(S, i => Number(i.student.paid || 0)), limit);
      return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: ['#9333ea'] }; }
  },
  instructor_students: {
    label: 'عدد طلاب كل معيد', kind: 'category', type: 'bar', suffix: '', limitable: true,
    build: (S, limit) => { const e = boardTop(boardInstructorMap(S, () => 1), limit);
      return { labels: e.map(x => x[0]), values: e.map(x => x[1]), colors: ['#0ea5e9'] }; }
  },
  trend: {
    label: 'اتجاه الإيرادات والمصروفات', kind: 'series', type: 'line', suffix: ' ج.م',
    build: S => { const t = buildDashboardTrend(S.from, S.to, S.status);
      return { labels: t.labels, series: [{ name: 'الإيرادات', values: t.income, color: '#2563eb' },
        { name: 'المصروفات', values: t.expenses, color: '#ef4444' }] }; }
  },
  attendance_trend: {
    label: 'الحضور والحصص المدفوعة', kind: 'series', type: 'area', suffix: '',
    build: S => { const t = buildDashboardAttendanceTrend(S.from, S.to, S.status);
      return { labels: t.labels, series: [{ name: 'الحضور', values: t.attendance, color: '#10b981' },
        { name: 'حصص مدفوعة', values: t.paidSessions, color: '#f59e0b' }] }; }
  }
};

function boardSourceInfo(key) {
  if (BOARD_KPIS[key]) return { kind: 'kpi', label: BOARD_KPIS[key][0] };
  return BOARD_SOURCES[key] || null;
}

function boardTypesFor(key) {
  const info = boardSourceInfo(key);
  if (!info) return [];
  if (info.kind === 'kpi') return ['kpi'];
  return info.kind === 'series' ? BOARD_SERIES_TYPES : BOARD_CATEGORY_TYPES;
}

/* ---------- default layout (read top to bottom: headline numbers, trend + status, breakdowns, people) ---------- */

function boardDefaultLayout() {
  let n = 0;
  const w = (source, type, width, height, extra = {}) =>
    ({ id: `w${++n}`, source, type, title: '', w: width, h: height, limit: 5, ...extra });
  return { widgets: [
    w('kpi.net', 'kpi', 3, 2), w('kpi.totalCenterIncome', 'kpi', 3, 2), w('kpi.expenses', 'kpi', 3, 2), w('kpi.outstanding', 'kpi', 3, 2),
    w('trend', 'line', 8, 5), w('payment_status', 'donut', 4, 5),
    w('income_vs_expenses', 'bar', 4, 4), w('expense_categories', 'donut', 4, 4), w('payment_methods', 'donut', 4, 4),
    w('top_courses_collection', 'hbar', 6, 4), w('instructor_collection', 'hbar', 6, 4),
    w('attendance_trend', 'area', 8, 4), w('top_courses_enrollment', 'hbar', 4, 4)
  ] };
}

/* ---------- state + persistence ---------- */

let boardStore = { current: null, bookmarks: {} };
let boardLoaded = false;
let boardLoading = false;
let boardEdit = false;
let boardData = {};
let boardSaveTimer = null;
let boardObserver = null;

function boardWidgets() { return boardStore.current.widgets; }

async function boardLoad() {
  if (boardLoaded || boardLoading) return;
  boardLoading = true;
  try {
    const response = await fetch('/api/layouts');
    if (response.ok) {
      const { layouts } = await response.json();
      boardStore = { current: layouts.current || null, bookmarks: layouts.bookmarks || {} };
    }
  } catch (e) { /* offline: fall back to the default */ }
  if (!boardStore.current) boardStore.current = boardDefaultLayout();
  boardStore.current.widgets = boardStore.current.widgets.filter(w => boardSourceInfo(w.source));
  boardLoaded = true;
  boardLoading = false;
  renderBoard();
}

function boardStatus(text) {
  const el = document.getElementById('board-status');
  if (el) el.textContent = text;
}

function boardSaveSoon() {
  clearTimeout(boardSaveTimer);
  boardStatus('جارٍ الحفظ…');
  boardSaveTimer = setTimeout(async () => {
    try {
      const response = await fetch('/api/layouts', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ layouts: boardStore }) });
      boardStatus(response.ok ? 'تم الحفظ' : 'تعذر الحفظ');
    } catch (e) { boardStatus('تعذر الحفظ'); }
  }, 600);
}

/* ---------- rendering ---------- */

function boardColorsFor(data, index) { return (data.colors || BOARD_COLORS)[index % (data.colors || BOARD_COLORS).length]; }

function renderBoard() {
  const grid = document.getElementById('board-grid');
  if (!grid || !boardLoaded) { if (grid && !boardLoaded) boardLoad(); return; }
  if (!dashboardSnapshot) return;
  const visible = document.getElementById('dashboard-page-board');
  if (visible && visible.style.display === 'none') return;
  const S = dashboardSnapshot;
  boardData = {};
  grid.classList.toggle('editing', boardEdit);
  document.getElementById('board-edit-toggle').classList.toggle('active', boardEdit);
  document.getElementById('board-edit-tools').hidden = !boardEdit;
  refreshBoardBookmarks();
  const widgets = boardWidgets();
  grid.innerHTML = widgets.map(widget => {
    const info = boardSourceInfo(widget.source);
    const title = widget.title || info.label;
    const tools = boardEdit ? `
      <span class="bw-tools">
        <button type="button" class="bw-handle" title="اسحب لتغيير الترتيب" aria-label="اسحب لتغيير الترتيب" data-drag="${widget.id}"><i class="fa-solid fa-grip"></i></button>
        <button type="button" title="إعدادات الرسم" aria-label="إعدادات الرسم" onclick="openBoardWidget('${widget.id}')"><i class="fa-solid fa-sliders"></i></button>
        <button type="button" class="danger" title="إزالة" aria-label="إزالة" onclick="removeBoardWidget('${widget.id}')"><i class="fa-solid fa-xmark"></i></button>
      </span>` : '';
    return `<div class="bw bw-${widget.type}" data-id="${widget.id}" style="grid-column: span ${widget.w}; grid-row: span ${widget.h};">
      <div class="bw-head"><h3>${escapeHtml(title)}</h3>${tools}</div>
      <div class="bw-body" id="bw-body-${widget.id}"></div>
      ${boardEdit ? `<span class="bw-resize" title="اسحب لتغيير الحجم" data-resize="${widget.id}"><i class="fa-solid fa-up-right-and-down-left-from-center"></i></span>` : ''}
    </div>`;
  }).join('') || '<p class="focus-empty">اللوحة فارغة. اضغط «تعديل اللوحة» ثم «إضافة رسم».</p>';
  widgets.forEach(widget => {
    try {
      const info = boardSourceInfo(widget.source);
      if (info.kind === 'kpi') boardData[widget.id] = { kpi: BOARD_KPIS[widget.source] };
      else boardData[widget.id] = info.build(S, widget.limit);
      boardPaint(widget);
    } catch (e) { console.error(e); }
  });
  boardObserve();
}

function boardPaint(widget) {
  const body = document.getElementById(`bw-body-${widget.id}`);
  if (!body) return;
  const S = dashboardSnapshot;
  const data = boardData[widget.id];
  if (widget.type === 'kpi') {
    const [label, valueOf, format, icon, signed] = data.kpi;
    const value = valueOf(S);
    body.innerHTML = `<div class="bw-kpi"><i class="fa-solid ${icon}"></i><div><strong style="${signed ? `color:${value >= 0 ? 'var(--green-fg2)' : 'var(--red-fg2)'}` : ''}">${format(value)}</strong></div></div>`;
    return;
  }
  const info = boardSourceInfo(widget.source);
  const empty = info.kind === 'series'
    ? data.series.every(s => s.values.every(v => !v))
    : !data.values.length || data.values.every(v => !v);
  if (widget.type === 'table') { body.innerHTML = boardTable(info, data, empty); return; }
  let canvas = body.querySelector('canvas');
  if (!canvas) { body.innerHTML = `<canvas id="board-canvas-${widget.id}" class="bw-canvas"></canvas>`; canvas = body.firstChild; }
  const draw = { bar: boardBars, hbar: boardHBars, line: boardLines, area: boardLines, donut: boardPie, pie: boardPie }[widget.type];
  if (!draw) return;
  if (empty) { drawDashboardEmpty(canvas); return; }
  draw(canvas, widget.type, info, data);
}

function boardTable(info, data, empty) {
  if (empty) return '<p class="focus-empty">لا توجد بيانات للفترة.</p>';
  const fmt = v => `${Number(v).toLocaleString()}${info.suffix || ''}`;
  if (info.kind === 'series') {
    return `<div class="table-responsive"><table class="bw-table"><thead><tr><th>الفترة</th>${data.series.map(s => `<th>${escapeHtml(s.name)}</th>`).join('')}</tr></thead><tbody>${
      data.labels.map((l, i) => `<tr><td>${escapeHtml(l)}</td>${data.series.map(s => `<td>${fmt(s.values[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const total = data.values.reduce((a, b) => a + b, 0) || 1;
  return `<div class="table-responsive"><table class="bw-table"><thead><tr><th>البند</th><th>القيمة</th><th>النسبة</th></tr></thead><tbody>${
    data.labels.map((l, i) => `<tr><td>${escapeHtml(l)}</td><td>${fmt(data.values[i])}</td><td>${(data.values[i] / total * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table></div>`;
}

function boardShort(text, max) { text = String(text); return text.length > max ? `${text.slice(0, max)}…` : text; }
function boardCompact(v) { const a = Math.abs(v); return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(Math.round(v)); }

function boardBars(canvas, type, info, data) {
  const T = chartTheme(); const setup = dashboardCanvas(canvas); if (!setup) return;
  const { context: c, width, height } = setup;
  const series = info.kind === 'series' ? data.series : [{ name: '', values: data.values, color: null }];
  const labels = data.labels;
  const pad = { top: 22, right: 12, bottom: 34, left: 12 };
  const cw = width - pad.left - pad.right, ch = height - pad.top - pad.bottom;
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const slot = cw / Math.max(labels.length, 1);
  const group = Math.min(60, slot * .7), bar = group / series.length;
  c.font = '700 11px Cairo'; c.textAlign = 'center'; c.textBaseline = 'top';
  const step = Math.ceil(labels.length / Math.max(1, Math.floor(cw / 56)));
  labels.forEach((label, i) => {
    const x0 = pad.left + slot * i + (slot - group) / 2;
    series.forEach((s, k) => {
      const v = s.values[i] || 0, h = v / max * ch, x = x0 + bar * k, y = pad.top + ch - h;
      c.fillStyle = s.color || boardColorsFor(data, i);
      c.beginPath(); dashboardRoundRect(c, x, y, Math.max(2, bar - 2), h, 5); c.fill();
      dashboardChartHitRegions.get(canvas.id).push({ type: 'rect', x, y, width: bar, height: Math.max(h, 4),
        label: `${label}${s.name ? ' — ' + s.name : ''}`, value: v, suffix: info.suffix });
      if (series.length === 1 && slot > 44) { c.fillStyle = T.text2; c.fillText(boardCompact(v), x + bar / 2, Math.max(2, y - 16)); }
    });
    if (i % step === 0) { c.fillStyle = T.muted; c.fillText(boardShort(label, Math.max(6, Math.floor(slot / 6))), pad.left + slot * i + slot / 2, pad.top + ch + 10); }
  });
  if (series.length > 1) boardLegend(c, series, width, T);
}

function boardLegend(c, series, width, T) {
  c.font = '700 11px Cairo'; c.textBaseline = 'middle'; c.textAlign = 'right';
  let x = width - 8;
  series.forEach(s => {
    c.fillStyle = T.soft; c.fillText(s.name, x - 14, 8); x -= c.measureText(s.name).width + 14;
    c.fillStyle = s.color; c.fillRect(x - 8, 4, 10, 8); x -= 22;
  });
}

function boardHBars(canvas, type, info, data) {
  drawDashboardHorizontalBars(canvas, data.labels, data.values, (data.colors || ['#2563eb'])[0]);
  const regions = dashboardChartHitRegions.get(canvas.id) || [];
  regions.forEach(r => { r.suffix = info.suffix; });
}

function boardLines(canvas, type, info, data) {
  const T = chartTheme(); const setup = dashboardCanvas(canvas); if (!setup) return;
  const { context: c, width, height } = setup;
  const pad = { top: 26, right: 14, bottom: 28, left: 46 };
  const cw = width - pad.left - pad.right, ch = height - pad.top - pad.bottom;
  const max = Math.max(1, ...data.series.flatMap(s => s.values));
  const n = data.labels.length;
  const xAt = i => pad.left + (n <= 1 ? cw / 2 : cw * i / (n - 1));
  const yAt = v => pad.top + ch - v / max * ch;
  c.font = '700 10px Cairo'; c.textBaseline = 'middle'; c.textAlign = 'right';
  for (let g = 0; g <= 4; g++) {
    const y = pad.top + ch * g / 4;
    c.strokeStyle = T.grid; c.lineWidth = 1; c.beginPath(); c.moveTo(pad.left, y); c.lineTo(width - pad.right, y); c.stroke();
    c.fillStyle = T.muted; c.fillText(boardCompact(max * (1 - g / 4)), pad.left - 6, y);
  }
  const step = Math.ceil(n / Math.max(1, Math.floor(cw / 52)));
  c.textAlign = 'center'; c.textBaseline = 'top'; c.fillStyle = T.muted;
  data.labels.forEach((l, i) => { if (i % step === 0) c.fillText(l, xAt(i), pad.top + ch + 8); });
  data.series.forEach(s => {
    c.beginPath(); s.values.forEach((v, i) => i ? c.lineTo(xAt(i), yAt(v)) : c.moveTo(xAt(i), yAt(v)));
    if (type === 'area') {
      const line = new Path2D(); // fill under the curve
      c.save(); c.lineTo(xAt(n - 1), pad.top + ch); c.lineTo(xAt(0), pad.top + ch); c.closePath();
      c.globalAlpha = .16; c.fillStyle = s.color; c.fill(); c.restore();
      c.beginPath(); s.values.forEach((v, i) => i ? c.lineTo(xAt(i), yAt(v)) : c.moveTo(xAt(i), yAt(v)));
    }
    c.strokeStyle = s.color; c.lineWidth = 2.2; c.lineJoin = 'round'; c.stroke();
    if (n <= 45) s.values.forEach((v, i) => {
      c.fillStyle = s.color; c.beginPath(); c.arc(xAt(i), yAt(v), 2.6, 0, Math.PI * 2); c.fill();
      dashboardChartHitRegions.get(canvas.id).push({ type: 'point', x: xAt(i), y: yAt(v), label: `${data.labels[i]} — ${s.name}`, value: v, suffix: info.suffix });
    });
  });
  boardLegend(c, data.series, width, T);
}

function boardPie(canvas, type, info, data) {
  const T = chartTheme(); const setup = dashboardCanvas(canvas); if (!setup) return;
  const { context: c, width, height } = setup;
  const legendRows = Math.min(data.labels.length, 6);
  const side = width > height * 1.35;           // wide widget: legend beside the chart, otherwise underneath
  const area = side ? { w: width * .55, h: height } : { w: width, h: height - legendRows * 18 - 6 };
  const radius = Math.max(20, Math.min(area.w, area.h) / 2 - 8);
  const cx = side ? width - area.w / 2 : width / 2, cy = area.h / 2;
  const inner = type === 'donut' ? .58 : 0;
  const total = data.values.reduce((a, b) => a + b, 0) || 1;
  let angle = -Math.PI / 2;
  data.values.forEach((v, i) => {
    const sweep = v / total * Math.PI * 2; if (v <= 0) return;
    c.beginPath(); c.arc(cx, cy, radius, angle, angle + sweep); c.arc(cx, cy, radius * inner, angle + sweep, angle, true); c.closePath();
    c.fillStyle = boardColorsFor(data, i); c.fill(); c.strokeStyle = T.card; c.lineWidth = 2; c.stroke();
    dashboardChartHitRegions.get(canvas.id).push({ type: 'arc', cx, cy, radius, inner: inner || 0, start: angle, end: angle + sweep,
      label: `${data.labels[i]} (${(v / total * 100).toFixed(1)}%)`, value: v, suffix: info.suffix });
    angle += sweep;
  });
  if (type === 'donut') {
    c.fillStyle = T.strong; c.font = '800 15px Cairo'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(boardCompact(total), cx, cy);
  }
  c.font = '700 11px Cairo'; c.textBaseline = 'middle'; c.textAlign = 'right';
  const lx = side ? width * .42 : width - 10, ly = side ? Math.max(14, (height - legendRows * 20) / 2 + 10) : area.h + 10;
  data.labels.slice(0, 6).forEach((label, i) => {
    const y = ly + i * (side ? 20 : 18);
    c.fillStyle = boardColorsFor(data, i); c.fillRect(lx - 10, y - 5, 10, 10);
    c.fillStyle = T.soft; c.fillText(boardShort(label, side ? 24 : 34), lx - 16, y);
  });
}

/* redraw canvases when a widget's size changes (window, sidebar, resize handle) */
function boardObserve() {
  if (boardObserver) boardObserver.disconnect();
  if (typeof ResizeObserver === 'undefined') return;
  let timer;
  boardObserver = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => boardWidgets().forEach(w => { if (boardData[w.id] && w.type !== 'kpi' && w.type !== 'table') boardPaint(w); }), 80);
  });
  document.querySelectorAll('#board-grid .bw-body').forEach(el => boardObserver.observe(el));
}

/* ---------- editing ---------- */

function toggleBoardEdit() { boardEdit = !boardEdit; renderBoard(); }

function removeBoardWidget(id) {
  const w = boardWidgets().find(x => x.id === id);
  if (!w || !confirm('إزالة هذا الرسم من اللوحة؟ (يمكنك إعادته بالإضافة أو باستعادة الافتراضي)')) return;
  boardStore.current.widgets = boardWidgets().filter(x => x.id !== id);
  boardSaveSoon(); renderBoard();
}

function boardFillSourceOptions(selected) {
  const select = document.getElementById('board-w-source');
  select.innerHTML = `<optgroup label="مؤشرات">${Object.entries(BOARD_KPIS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</optgroup>
    <optgroup label="رسوم بيانية">${Object.entries(BOARD_SOURCES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</optgroup>`;
  select.value = selected;
}

function boardSourceChanged(resetType) {
  const key = document.getElementById('board-w-source').value;
  const info = boardSourceInfo(key);
  const types = boardTypesFor(key);
  const typeSelect = document.getElementById('board-w-type');
  const current = typeSelect.value;
  typeSelect.innerHTML = types.map(t => `<option value="${t}">${BOARD_TYPES[t]}</option>`).join('');
  typeSelect.value = !resetType && types.includes(current) ? current : (info.kind === 'kpi' ? 'kpi' : info.type);
  typeSelect.disabled = types.length === 1;
  document.getElementById('board-w-limit-row').hidden = !info.limitable;
}

function openBoardWidget(id) {
  const widget = id ? boardWidgets().find(x => x.id === id) : { id: '', source: 'trend', type: 'line', title: '', w: 6, h: 4, limit: 5 };
  document.getElementById('board-w-id').value = widget.id;
  document.getElementById('board-w-modal-title').textContent = id ? 'إعدادات الرسم' : 'إضافة رسم';
  document.getElementById('board-w-title').value = widget.title || '';
  document.getElementById('board-w-limit').value = widget.limit || 5;
  document.getElementById('board-w-w').value = widget.w;
  document.getElementById('board-w-h').value = widget.h;
  boardFillSourceOptions(widget.source);
  boardSourceChanged(false);
  document.getElementById('board-w-type').value = widget.type;
  document.getElementById('modal-board-widget').classList.add('open');
}

function saveBoardWidget() {
  const id = document.getElementById('board-w-id').value;
  const source = document.getElementById('board-w-source').value;
  const info = boardSourceInfo(source);
  const next = {
    id: id || `w${Date.now().toString(36)}`, source, type: document.getElementById('board-w-type').value,
    title: document.getElementById('board-w-title').value.trim().slice(0, 80),
    w: Math.max(2, Math.min(12, Number(document.getElementById('board-w-w').value) || 4)),
    h: Math.max(2, Math.min(14, Number(document.getElementById('board-w-h').value) || 4)),
    limit: info.limitable ? Math.max(1, Math.min(30, Number(document.getElementById('board-w-limit').value) || 5)) : 5
  };
  if (!boardTypesFor(source).includes(next.type)) next.type = info.kind === 'kpi' ? 'kpi' : info.type;
  const list = boardWidgets();
  const index = list.findIndex(x => x.id === id);
  if (index >= 0) list[index] = next; else list.push(next);
  closeModal('modal-board-widget');
  boardSaveSoon(); renderBoard();
}

/* drag to reorder + drag corner to resize (pointer events: mouse, touch and pen) */
document.addEventListener('pointerdown', event => {
  const handle = event.target.closest('[data-drag]');
  const resize = event.target.closest('[data-resize]');
  if (!handle && !resize) return;
  event.preventDefault();
  const grid = document.getElementById('board-grid');
  const el = (handle || resize).closest('.bw');
  const widget = boardWidgets().find(w => w.id === el.dataset.id);
  if (handle) boardStartDrag(event, grid, el);
  else boardStartResize(event, grid, el, widget);
});

function boardStartDrag(event, grid, el) {
  el.classList.add('dragging');
  const move = e => {
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.bw');
    if (!under || under === el || !grid.contains(under)) return;
    const r = under.getBoundingClientRect();
    const sameRow = Math.abs(e.clientY - (r.top + r.height / 2)) < r.height / 2;
    // RTL: the first half of a widget (measured from the right) is "before" it.
    const before = sameRow ? e.clientX > r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
    grid.insertBefore(el, before ? under : under.nextSibling);
  };
  const up = () => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
    el.classList.remove('dragging');
    const order = [...grid.querySelectorAll('.bw')].map(x => x.dataset.id);
    const byId = Object.fromEntries(boardWidgets().map(w => [w.id, w]));
    boardStore.current.widgets = order.map(id => byId[id]).filter(Boolean);
    boardSaveSoon(); renderBoard();
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
}

function boardStartResize(event, grid, el, widget) {
  const style = getComputedStyle(grid);
  const gap = parseFloat(style.columnGap) || 16;
  const colWidth = (grid.clientWidth - gap * 11) / 12;
  const rowHeight = parseFloat(style.gridAutoRows) || 80;
  const start = { x: event.clientX, y: event.clientY, w: el.offsetWidth, h: el.offsetHeight };
  const move = e => {
    // The handle sits on the bottom-left corner (RTL), so dragging left makes the widget wider.
    const width = start.w - (e.clientX - start.x), height = start.h + (e.clientY - start.y);
    widget.w = Math.max(2, Math.min(12, Math.round((width + gap) / (colWidth + gap))));
    widget.h = Math.max(2, Math.min(14, Math.round((height + gap) / (rowHeight + gap))));
    el.style.gridColumn = `span ${widget.w}`; el.style.gridRow = `span ${widget.h}`;
  };
  const up = () => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
    boardSaveSoon(); boardPaint(widget);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
}

/* ---------- bookmarks and reset ---------- */

function refreshBoardBookmarks() {
  const select = document.getElementById('board-bookmarks');
  if (!select) return;
  const names = Object.keys(boardStore.bookmarks);
  select.innerHTML = `<option value="">الإشارات المرجعية (${names.length})</option>` +
    names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
  document.getElementById('board-bookmark-delete').hidden = true;
}

function boardBookmarkPicked() {
  const name = document.getElementById('board-bookmarks').value;
  document.getElementById('board-bookmark-delete').hidden = !name;
  if (!name || !boardStore.bookmarks[name]) return;
  boardStore.current = JSON.parse(JSON.stringify(boardStore.bookmarks[name]));
  boardSaveSoon(); renderBoard();
  document.getElementById('board-bookmarks').value = name;
  document.getElementById('board-bookmark-delete').hidden = false;
}

function saveBoardBookmark() {
  const name = (prompt('اسم الإشارة المرجعية لحفظ التصميم الحالي:') || '').trim().slice(0, 60);
  if (!name) return;
  if (boardStore.bookmarks[name] && !confirm(`يوجد تصميم محفوظ باسم "${name}". استبداله؟`)) return;
  if (!boardStore.bookmarks[name] && Object.keys(boardStore.bookmarks).length >= 30) { alert('الحد الأقصى 30 إشارة مرجعية.'); return; }
  boardStore.bookmarks[name] = JSON.parse(JSON.stringify(boardStore.current));
  boardSaveSoon(); refreshBoardBookmarks();
  document.getElementById('board-bookmarks').value = name;
}

function deleteBoardBookmark() {
  const name = document.getElementById('board-bookmarks').value;
  if (!name || !confirm(`حذف الإشارة المرجعية "${name}"؟`)) return;
  delete boardStore.bookmarks[name];
  boardSaveSoon(); refreshBoardBookmarks();
}

function resetBoardDefault() {
  if (!confirm('استعادة التصميم الافتراضي؟ تصميمك الحالي سيُستبدل (الإشارات المرجعية المحفوظة لا تتأثر).')) return;
  boardStore.current = boardDefaultLayout();
  boardSaveSoon(); renderBoard();
}
