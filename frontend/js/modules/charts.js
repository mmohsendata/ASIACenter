/* Canvas chart rendering for the dashboard. */

/* Canvas can't read CSS variables directly, so resolve the theme tokens at draw time. */
function chartTheme() {
  const css = getComputedStyle(document.documentElement);
  const read = name => css.getPropertyValue(name).trim();
  return {
    strong: read('--text-strong'), muted: read('--text-muted'), text2: read('--text-2'),
    soft: read('--text-soft'), card: read('--card'), grid: read('--border'),
    blueText: read('--blue-fg'), redText: read('--red-fg2'),
  };
}

function dashboardContrastingText(hex) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return '#0f172a';
  const channels = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255);
  const linear = channels.map(channel =>
    channel <= .03928 ? channel / 12.92 : Math.pow((channel + .055) / 1.055, 2.4));
  const luminance = .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
  const darkContrast = (luminance + .05) / (.008 + .05);
  const whiteContrast = 1.05 / (luminance + .05);
  return darkContrast >= whiteContrast ? '#0f172a' : '#ffffff';
}

function dashboardRoundRect(context, x, y, width, height, radius) {
  if (typeof context.roundRect === 'function') {
    context.roundRect(x, y, width, height, radius);
    return;
  }
  context.rect(x, y, width, height);
}

function drawDashboardEmpty(canvas, message = 'لا توجد بيانات للفترة') {
  const T = chartTheme();
  const setup = dashboardCanvas(canvas);
  if (!setup) return;
  const { context, width, height } = setup;
  context.fillStyle = T.muted;
  context.font = '800 14px Cairo';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(message, width / 2, height / 2);
}

function dashboardCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const context = canvas.getContext('2d');
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);
  dashboardChartHitRegions.set(canvas.id, []);
  bindDashboardChartTooltip(canvas);
  return { context, width: rect.width, height: rect.height };
}

function ensureDashboardTooltip() {
  let tooltip = document.getElementById('dashboard-chart-tooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'dashboard-chart-tooltip';
    tooltip.className = 'dashboard-chart-tooltip';
    document.body.appendChild(tooltip);
  }
  return tooltip;
}

function bindDashboardChartTooltip(canvas) {
  if (canvas.dataset.tooltipBound) return;
  canvas.dataset.tooltipBound = 'true';
  const showTooltip = event => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let hit = null;
    const regions = dashboardChartHitRegions.get(canvas.id) || [];
    for (const region of regions) {
      if (region.type === 'rect' && x >= region.x && x <= region.x + region.width &&
          y >= region.y && y <= region.y + region.height) hit = region;
      if (region.type === 'point' && Math.hypot(x - region.x, y - region.y) <= 9) hit = region;
      if (region.type === 'arc') {
        const dx = x - region.cx;
        const dy = y - region.cy;
        const distance = Math.hypot(dx, dy);
        let angle = Math.atan2(dy, dx);
        if (angle < -Math.PI / 2) angle += Math.PI * 2;
        if (distance >= region.radius * (region.inner ?? .58) && distance <= region.radius &&
            angle >= region.start && angle <= region.end) hit = region;
      }
    }
    const tooltip = ensureDashboardTooltip();
    if (!hit) {
      tooltip.style.display = 'none';
      return;
    }
    tooltip.innerHTML = `<strong>${escapeHtml(hit.label)}</strong><span>${Number(hit.value).toLocaleString()}${hit.suffix || ''}</span>`;
    tooltip.style.display = 'block';
    // Keep the tooltip on screen (matters on phones, where charts span the full width).
    const left = Math.min(event.clientX + 14, window.innerWidth - tooltip.offsetWidth - 8);
    const top = Math.min(event.clientY + 14, window.innerHeight - tooltip.offsetHeight - 8);
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  };
  // Pointer events cover mouse, touch and pen, so tooltips also work on tablets and phones.
  canvas.addEventListener('pointermove', showTooltip);
  canvas.addEventListener('pointerdown', showTooltip);
  canvas.addEventListener('pointerleave', () => {
    ensureDashboardTooltip().style.display = 'none';
  });
}

function drawDashboardDoughnut(canvas, values, colors, highlightIndex = -1, labels = null) {
  const T = chartTheme();
  const setup = dashboardCanvas(canvas);
  if (!setup) return;
  const { context, width, height } = setup;
  const total = values.reduce((sum, value) => sum + value, 0);
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.min(width, height) * .34;
  let start = -Math.PI / 2;
  if (total <= 0) {
    context.fillStyle = T.strong;
    context.font = '800 22px Cairo';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('0', centerX, centerY - 5);
    context.fillStyle = T.muted;
    context.font = '700 11px Cairo';
    context.fillText('لا توجد بيانات', centerX, centerY + 16);
    return;
  }
  values.forEach((value, index) => {
    const angle = total ? (value / total) * Math.PI * 2 : 0;
    context.beginPath();
    context.moveTo(centerX, centerY);
    context.arc(centerX, centerY, radius, start, start + angle);
    context.closePath();
    context.fillStyle = colors[index];
    context.globalAlpha = highlightIndex >= 0 && index !== highlightIndex ? .25 : 1;
    context.fill();
    if (value > 0 && value / total >= .08) {
      const mid = start + angle / 2;
      const labelRadius = radius * .78;
      const textColor = dashboardContrastingText(colors[index]);
      context.fillStyle = textColor;
      context.font = '800 10px Cairo';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.shadowColor = textColor === '#0f172a' ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.65)';
      context.shadowBlur = 2;
      context.fillText(value.toLocaleString(), centerX + Math.cos(mid) * labelRadius, centerY + Math.sin(mid) * labelRadius);
      context.shadowBlur = 0;
      const regions = dashboardChartHitRegions.get(canvas.id) || [];
      regions.push({
        type: 'arc', cx: centerX, cy: centerY, radius, start, end: start + angle,
        label: labels?.[index] || `القيمة ${index + 1}`, value, suffix: ''
      });
    }
    start += angle;
  });
  context.globalAlpha = 1;
  context.beginPath();
  context.arc(centerX, centerY, radius * .58, 0, Math.PI * 2);
  context.fillStyle = T.card;
  context.fill();
  context.fillStyle = T.strong;
  context.font = '800 22px Cairo';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(total.toLocaleString(), centerX, centerY - 5);
  context.fillStyle = T.muted;
  context.font = '700 11px Cairo';
  context.fillText('تسجيل', centerX, centerY + 16);
}

function drawDashboardBars(canvas, labels, values, colors) {
  const T = chartTheme();
  const setup = dashboardCanvas(canvas);
  if (!setup) return;
  if (!values.length || values.every(value => value <= 0)) {
    drawDashboardEmpty(canvas);
    return;
  }
  const { context, width, height } = setup;
  const padding = { top: 25, right: 18, bottom: 45, left: 18 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const max = Math.max(...values, 1);
  const slot = chartWidth / values.length;
  const barWidth = Math.min(54, slot * .62);
  context.font = '700 11px Cairo';
  context.textAlign = 'center';
  context.textBaseline = 'top';
  values.forEach((value, index) => {
    const barHeight = (value / max) * chartHeight;
    const x = padding.left + slot * index + (slot - barWidth) / 2;
    const y = padding.top + chartHeight - barHeight;
    context.fillStyle = colors[index % colors.length];
    context.beginPath();
    dashboardRoundRect(context, x, y, barWidth, barHeight, 7);
    context.fill();
    context.fillStyle = T.text2;
    context.fillText(value.toLocaleString(), x + barWidth / 2, Math.max(5, y - 17));
    context.fillStyle = T.muted;
    context.fillText(labels[index], x + barWidth / 2, padding.top + chartHeight + 12);
    const regions = dashboardChartHitRegions.get(canvas.id) || [];
    regions.push({ type: 'rect', x, y, width: barWidth, height: barHeight,
      label: labels[index], value, suffix: ' ج.م' });
  });
}

function drawDashboardHorizontalBars(canvas, labels, values, color, highlightLabel = null) {
  const T = chartTheme();
  const setup = dashboardCanvas(canvas);
  if (!setup) return;
  if (!values.length || values.every(value => value <= 0)) {
    drawDashboardEmpty(canvas);
    return;
  }
  const { context, width, height } = setup;
  const padding = { top: 15, right: 55, bottom: 15, left: 115 };
  const chartWidth = width - padding.left - padding.right;
  const rowHeight = (height - padding.top - padding.bottom) / Math.max(values.length, 1);
  const max = Math.max(...values, 1);
  context.font = '700 11px Cairo';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  values.forEach((value, index) => {
    const y = padding.top + rowHeight * index + rowHeight / 2;
    const regions = dashboardChartHitRegions.get(canvas.id) || [];
    regions.push({ type: 'rect', x: padding.left, y: y - 9, width: chartWidth, height: 18,
      label: labels[index], value, suffix: '' });
    context.fillStyle = T.soft;
    context.globalAlpha = highlightLabel && labels[index] !== highlightLabel ? .25 : 1;
    context.fillText(labels[index].length > 15 ? `${labels[index].slice(0, 15)}…` : labels[index], padding.left - 8, y);
    context.fillStyle = T.grid;
    context.beginPath();
    dashboardRoundRect(context, padding.left, y - 9, chartWidth, 18, 9);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    dashboardRoundRect(context, padding.left, y - 9, (value / max) * chartWidth, 18, 9);
    context.fill();
    context.globalAlpha = 1;
    context.fillStyle = T.text2;
    context.textAlign = 'left';
    context.fillText(value.toLocaleString(), padding.left + chartWidth + 8, y);
    context.textAlign = 'right';
  });
}

function drawDashboardLine(canvas, labels, income, expenses, incomeLabel = 'الإيرادات', expenseLabel = 'المصروفات') {
  const T = chartTheme();
  const setup = dashboardCanvas(canvas);
  if (!setup) return;
  if ((!income.length || income.every(value => value <= 0)) &&
      (!expenses.length || expenses.every(value => value <= 0))) {
    drawDashboardEmpty(canvas);
    return;
  }
  const { context, width, height } = setup;
  const padding = { top: 25, right: 20, bottom: 42, left: 55 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const max = Math.max(...income, ...expenses, 1);
  const step = labels.length > 1 ? chartWidth / (labels.length - 1) : chartWidth;
  const point = (value, index) => ({
    x: padding.left + step * index,
    y: padding.top + chartHeight - (value / max) * chartHeight
  });
  context.strokeStyle = T.grid;
  context.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const y = padding.top + chartHeight * i / 4;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(padding.left + chartWidth, y);
    context.stroke();
  }
  const drawSeries = (values, color) => {
    context.strokeStyle = color;
    context.lineWidth = 3;
    context.beginPath();
    values.forEach((value, index) => {
      const p = point(value, index);
      if (index === 0) context.moveTo(p.x, p.y);
      else context.lineTo(p.x, p.y);
    });
    context.stroke();
    context.fillStyle = color;
    values.forEach((value, index) => {
      const p = point(value, index);
      context.beginPath();
      context.arc(p.x, p.y, 3, 0, Math.PI * 2);
      context.fill();
    });
  };
  drawSeries(income, '#2563eb');
  drawSeries(expenses, '#ef4444');
  const labelPoint = (value, index) => ({
    x: padding.left + step * index,
    y: padding.top + chartHeight - (value / max) * chartHeight
  });
  context.font = '700 9px Cairo';
  context.textAlign = 'center';
  context.textBaseline = 'bottom';
  income.forEach((value, index) => {
    if (income.length > 12 && index % Math.ceil(income.length / 8) !== 0 && index !== income.length - 1) return;
    const p = labelPoint(value, index);
    context.fillStyle = T.blueText;
    context.fillText(value.toLocaleString(), p.x, p.y - 7);
  });
  context.textBaseline = 'top';
  expenses.forEach((value, index) => {
    if (expenses.length > 12 && index % Math.ceil(expenses.length / 8) !== 0 && index !== expenses.length - 1) return;
    const p = labelPoint(value, index);
    context.fillStyle = T.redText;
    context.fillText(value.toLocaleString(), p.x, p.y + 8);
  });
  income.forEach((value, index) => {
    const p = labelPoint(value, index);
    const regions = dashboardChartHitRegions.get(canvas.id) || [];
    regions.push({ type: 'point', x: p.x, y: p.y, label: `${labels[index]} - الإيرادات`, value, suffix: ' ج.م' });
  });
  expenses.forEach((value, index) => {
    const p = labelPoint(value, index);
    const regions = dashboardChartHitRegions.get(canvas.id) || [];
    regions.push({ type: 'point', x: p.x, y: p.y, label: `${labels[index]} - المصروفات`, value, suffix: ' ج.م' });
  });
  context.fillStyle = T.muted;
  context.font = '700 10px Cairo';
  context.textAlign = 'center';
  context.textBaseline = 'top';
  labels.forEach((label, index) => {
    if (labels.length > 12 && index % Math.ceil(labels.length / 8) !== 0 && index !== labels.length - 1) return;
    context.fillText(label, padding.left + step * index, padding.top + chartHeight + 12);
  });
  context.fillStyle = '#2563eb';
  context.fillRect(padding.left, 4, 12, 3);
  context.fillStyle = T.soft;
  context.fillText(incomeLabel, padding.left + 48, 0);
  context.fillStyle = '#ef4444';
  context.fillRect(padding.left + 90, 4, 12, 3);
  context.fillStyle = T.soft;
  context.fillText(expenseLabel, padding.left + 135, 0);
}

function drawDashboardCharts(courses, enrollments, status, from, to, coursePayments, sessionIncome, workspaceIncome, expenses, financeMetrics) {
  const statusCounts = { paid: 0, partial: 0, unpaid: 0 };
  courses.forEach(course => (course.students || []).forEach(student =>
    statusCounts[dashboardEnrollmentStatus(student, course)] += 1
  ));
  const statusHighlight = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'status'
    ? { paid: 0, partial: 1, unpaid: 2 }[dashboardHighlightFilter.value] ?? -1
    : -1;
  drawDashboardDoughnut(document.getElementById('dashboard-status-chart'),
    [statusCounts.paid, statusCounts.partial, statusCounts.unpaid], ['#10b981', '#f59e0b', '#ef4444'], statusHighlight,
    ['مسدد بالكامل', 'مسدد جزئياً', 'غير مسدد']);
  const activeStatus = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'status'
    ? dashboardHighlightFilter.value : document.getElementById('dashboard-status').value;
  const statusButton = (value, label, count, color, cardId) =>
    `<button type="button" class="${activeStatus === value ? 'active' : ''}" onclick="applyDashboardCrossFilter('status','${value}','${cardId}')"><i style="background:${color}"></i>${label} ${count}${activeStatus === value ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>`;
  const statusLegend = (id, cardId) => document.getElementById(id).innerHTML =
    statusButton('paid', 'مسدد بالكامل', statusCounts.paid, '#10b981', cardId) +
    statusButton('partial', 'مسدد جزئياً', statusCounts.partial, '#f59e0b', cardId) +
    statusButton('unpaid', 'غير مسدد', statusCounts.unpaid, '#ef4444', cardId);
  statusLegend('dashboard-status-legend', 'dashboard-status-chart');
  ['finance-status-chart', 'operations-status-chart', 'students-status-chart'].forEach(id =>
    drawDashboardDoughnut(document.getElementById(id),
      [statusCounts.paid, statusCounts.partial, statusCounts.unpaid], ['#10b981', '#f59e0b', '#ef4444'], statusHighlight,
      ['مسدد بالكامل', 'مسدد جزئياً', 'غير مسدد']));
  statusLegend('finance-status-legend', 'finance-status-chart');
  statusLegend('operations-status-legend', 'operations-status-chart');
  statusLegend('students-status-legend', 'students-status-chart');
  drawDashboardBars(document.getElementById('dashboard-income-chart'),
    ['دفعات الكورسات', 'حصص الطلاب', 'ورك سبيس', 'مصروفات'],
    [coursePayments, sessionIncome, workspaceIncome, expenses],
    ['#2563eb', '#10b981', '#9333ea', '#ef4444']);
  drawDashboardBars(document.getElementById('finance-income-chart'),
    ['دفعات الكورسات', 'حصص الطلاب', 'ورك سبيس', 'مصروفات'],
    [coursePayments, sessionIncome, workspaceIncome, expenses],
    ['#2563eb', '#10b981', '#9333ea', '#ef4444']);
  const expenseEntries = [...financeMetrics.expenseCategories.entries()].sort((a, b) => b[1] - a[1]);
  const expenseChartEntries = expenseEntries.slice(0, 8);
  const otherExpenseTotal = expenseEntries.slice(8).reduce((sum, item) => sum + item[1], 0);
  if (otherExpenseTotal > 0) expenseChartEntries.push(['أخرى', otherExpenseTotal]);
  const expenseColors = ['#ef4444', '#f59e0b', '#9333ea', '#2563eb', '#10b981', '#64748b', '#0ea5e9', '#84cc16', '#c026d3'];
  const selectedExpense = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'expense'
    ? dashboardHighlightFilter.value : null;
  let expenseHighlightIndex = selectedExpense
    ? expenseChartEntries.findIndex(item => item[0] === selectedExpense) : -1;
  if (expenseHighlightIndex < 0 && selectedExpense &&
      expenseEntries.some(item => item[0] === selectedExpense)) {
    expenseHighlightIndex = expenseChartEntries.findIndex(item => item[0] === 'أخرى');
  }
  drawDashboardDoughnut(document.getElementById('finance-expense-chart'),
    expenseChartEntries.map(item => item[1]), expenseColors, expenseHighlightIndex,
    expenseChartEntries.map(item => item[0]));
  const activeExpense = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'expense'
    ? dashboardHighlightFilter.value : document.getElementById('dashboard-expense-category').value;
  document.getElementById('finance-expense-legend').innerHTML = expenseChartEntries.map((item, index) =>
    item[0] === 'أخرى'
      ? `<span><i style="background:${expenseColors[index % expenseColors.length]}"></i>أخرى ${item[1].toLocaleString()} ج.م</span>`
      : `<button type="button" class="${activeExpense === item[0] ? 'active' : ''}" onclick="applyDashboardCrossFilter('expense',${escapeHtml(JSON.stringify(item[0]))},'finance-expense-chart')"><i style="background:${expenseColors[index % expenseColors.length]}"></i>${escapeHtml(item[0])} ${item[1].toLocaleString()} ج.م${activeExpense === item[0] ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>`
  ).join('');
  const cashTotal = financeMetrics.cashCourse + financeMetrics.cashSession;
  const transferTotal = financeMetrics.transferCourse + financeMetrics.transferSession;
  drawDashboardDoughnut(document.getElementById('finance-method-chart'),
    [cashTotal, transferTotal], ['#10b981', '#2563eb'],
    dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'method'
      ? { cash: 0, transfer: 1 }[dashboardHighlightFilter.value] ?? -1
      : -1,
    ['نقداً', 'تحويل']);
  const activeMethod = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'method'
    ? dashboardHighlightFilter.value : document.getElementById('dashboard-method').value;
  document.getElementById('finance-method-legend').innerHTML =
    `<button type="button" class="${activeMethod === 'cash' ? 'active' : ''}" onclick="applyDashboardCrossFilter('method','cash','finance-method-chart')"><i style="background:#10b981"></i>نقداً ${cashTotal.toLocaleString()} ج.م${activeMethod === 'cash' ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>` +
    `<button type="button" class="${activeMethod === 'transfer' ? 'active' : ''}" onclick="applyDashboardCrossFilter('method','transfer','finance-method-chart')"><i style="background:#2563eb"></i>تحويل ${transferTotal.toLocaleString()} ج.م${activeMethod === 'transfer' ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>`;
  const topCourseCollections = [...financeMetrics.courseGrossByCourse.entries()]
    .sort((a, b) => b[1] - a[1]).slice(0, 5);
  drawDashboardHorizontalBars(document.getElementById('finance-courses-chart'),
    topCourseCollections.map(item => item[0]), topCourseCollections.map(item => item[1]), '#10b981',
    dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'course' ? dashboardHighlightFilter.value : null);
  const activeCourse = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'course'
    ? dashboardHighlightFilter.value : document.getElementById('dashboard-course').value;
  document.getElementById('finance-course-filter-buttons').innerHTML = topCourseCollections.map(item =>
    `<button type="button" class="${activeCourse === item[0] ? 'active' : ''}" onclick="applyDashboardCrossFilter('course',${escapeHtml(JSON.stringify(item[0]))},'finance-courses-chart')">${escapeHtml(item[0])} (${item[1].toLocaleString()} ج.م)${activeCourse === item[0] ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>`
  ).join('');

  const trend = buildDashboardTrend(from, to, status);
  drawDashboardLine(document.getElementById('dashboard-trend-chart'), trend.labels, trend.income, trend.expenses);
  drawDashboardLine(document.getElementById('finance-trend-chart'), trend.labels, trend.income, trend.expenses);

  const courseCounts = courses.map(course => ({
    name: course.name || 'بدون اسم',
    count: (course.students || []).filter(student =>
      status === 'all' || dashboardEnrollmentStatus(student, course) === status
    ).length
  })).sort((a, b) => b.count - a.count).slice(0, 5);
  const courseHighlight = dashboardMode === 'highlight' && dashboardHighlightFilter?.type === 'course'
    ? dashboardHighlightFilter.value : null;
  drawDashboardHorizontalBars(document.getElementById('dashboard-courses-chart'),
    courseCounts.map(item => item.name), courseCounts.map(item => item.count), '#2563eb', courseHighlight);
  drawDashboardHorizontalBars(document.getElementById('operations-courses-chart'),
    courseCounts.map(item => item.name), courseCounts.map(item => item.count), '#2563eb', courseHighlight);
  drawDashboardHorizontalBars(document.getElementById('students-courses-chart'),
    courseCounts.map(item => item.name), courseCounts.map(item => item.count), '#2563eb', courseHighlight);
  const courseButtons = courseCounts.map(item =>
    `<button type="button" class="${activeCourse === item.name ? 'active' : ''}" onclick="applyDashboardCrossFilter('course',${escapeHtml(JSON.stringify(item.name))},'dashboard-courses-chart')">${escapeHtml(item.name)} (${item.count})${activeCourse === item.name ? ' <i class="fa-solid fa-xmark"></i>' : ''}</button>`
  ).join('');
  document.getElementById('dashboard-course-filter-buttons').innerHTML = courseButtons;
  document.getElementById('operations-course-filter-buttons').innerHTML = courseButtons.replaceAll('dashboard-courses-chart', 'operations-courses-chart');
  document.getElementById('students-course-filter-buttons').innerHTML = courseButtons.replaceAll('dashboard-courses-chart', 'students-courses-chart');
  const attendanceTrend = buildDashboardAttendanceTrend(from, to, status);
  drawDashboardLine(document.getElementById('operations-attendance-chart'),
    attendanceTrend.labels, attendanceTrend.attendance, attendanceTrend.paidSessions, 'الحضور', 'حصص مدفوعة');
}
