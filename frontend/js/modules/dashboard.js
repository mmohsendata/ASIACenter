/* Dashboard filters, statistics and chart data. */

function dashboardSubtab(subpage) {
  document.querySelectorAll('.dashboard-subnav-item').forEach(item =>
    item.classList.toggle('active', item.dataset.dashboardSubpage === subpage));
  document.querySelectorAll('.dashboard-subpage').forEach(page =>
    page.style.display = page.id === `dashboard-page-${subpage}` ? 'block' : 'none');
  // The focus page has its own selectors, so the period/filter banner is hidden there.
  document.querySelectorAll('#tab-dashboard .dashboard-hero, #dashboard-active-filters').forEach(el =>
    el.style.display = subpage === 'focus' ? 'none' : '');
  renderDashboard();
  requestAnimationFrame(() => renderDashboard());
  if (subpage === 'focus' && typeof renderFocusPage === 'function') renderFocusPage();
}

function setDashboardMode(mode) {
  dashboardMode = mode;
  document.querySelectorAll('[data-dashboard-mode]').forEach(button =>
    button.classList.toggle('active', button.dataset.dashboardMode === mode));
  if (mode === 'filter' && dashboardHighlightFilter) {
    applyDashboardCrossFilter(dashboardHighlightFilter.type, dashboardHighlightFilter.value, null, true);
  }
  renderDashboard();
}

function clearDashboardFilters() {
  document.getElementById('dashboard-from').value = '';
  document.getElementById('dashboard-to').value = '';
  document.getElementById('dashboard-status').value = 'all';
  document.getElementById('dashboard-course').value = '';
  document.getElementById('dashboard-method').value = '';
  document.getElementById('dashboard-expense-category').value = '';
  dashboardHighlightFilter = null;
  dashboardHighlightCard = null;
  renderDashboard();
}

function removeDashboardFilter(type) {
  if (type === 'from') document.getElementById('dashboard-from').value = '';
  if (type === 'to') document.getElementById('dashboard-to').value = '';
  if (type === 'status') document.getElementById('dashboard-status').value = 'all';
  if (type === 'course') document.getElementById('dashboard-course').value = '';
  if (type === 'method') document.getElementById('dashboard-method').value = '';
  if (type === 'expense') document.getElementById('dashboard-expense-category').value = '';
  if (type === 'highlight') dashboardHighlightFilter = null;
  renderDashboard();
}

function applyDashboardCrossFilter(type, value, cardId, forceFilter = false) {
  const shouldFilter = dashboardMode === 'filter' || forceFilter;
  if (shouldFilter) {
    const selectMap = {
      status: 'dashboard-status',
      course: 'dashboard-course',
      method: 'dashboard-method',
      expense: 'dashboard-expense-category'
    };
    const select = document.getElementById(selectMap[type]);
    if (select) {
      if (select.value === value) {
        select.value = type === 'status' ? 'all' : '';
        renderDashboard();
        return;
      }
      select.value = value;
      renderDashboard();
    }
    return;
  }
  if (dashboardHighlightFilter?.type === type && dashboardHighlightFilter?.value === value) {
    dashboardHighlightFilter = null;
    dashboardHighlightCard = null;
    renderDashboard();
    return;
  }
  dashboardHighlightFilter = { type, value };
  dashboardHighlightCard = cardId;
  renderDashboard();
}

function dashboardFilterLabel(type, value) {
  const labels = {
    status: { paid: 'مسدد بالكامل', partial: 'مسدد جزئياً', unpaid: 'غير مسدد' },
    method: { cash: 'نقداً', transfer: 'تحويل' },
    course: {},
    expense: {}
  };
  return labels[type]?.[value] || value || 'كل القيم';
}

function renderDashboardActiveFilters() {
  const filters = [];
  const from = document.getElementById('dashboard-from').value;
  const to = document.getElementById('dashboard-to').value;
  const status = document.getElementById('dashboard-status').value;
  const course = document.getElementById('dashboard-course').value;
  const method = document.getElementById('dashboard-method').value;
  const expense = document.getElementById('dashboard-expense-category').value;
  if (from) filters.push({ label: `من: ${from}`, remove: 'from' });
  if (to) filters.push({ label: `إلى: ${to}`, remove: 'to' });
  if (status !== 'all') filters.push({ label: `السداد: ${dashboardFilterLabel('status', status)}`, remove: 'status' });
  if (course) filters.push({ label: `المادة: ${dashboardFilterLabel('course', course)}`, remove: 'course' });
  if (method) filters.push({ label: `الدفع: ${dashboardFilterLabel('method', method)}`, remove: 'method' });
  if (expense) filters.push({ label: `المصروف: ${dashboardFilterLabel('expense', expense)}`, remove: 'expense' });
  if (dashboardMode === 'highlight' && dashboardHighlightFilter) {
    const item = dashboardHighlightFilter;
    filters.push({ label: `تمييز ${dashboardFilterLabel(item.type, item.value)}`, remove: 'highlight', highlight: true });
  }
  document.getElementById('dashboard-active-filters').innerHTML = filters.map(item =>
    `<button type="button" class="dashboard-filter-chip ${item.highlight ? 'highlight' : ''}" onclick="removeDashboardFilter('${item.remove}')">${escapeHtml(item.label)} <i class="fa-solid fa-xmark"></i></button>`
  ).join('');
}

function populateDashboardFilterOptions() {
  const courseSelect = document.getElementById('dashboard-course');
  const selectedCourse = courseSelect.value;
  const courses = [...new Set((db.courses || []).map(course => course.name).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ar'));
  courseSelect.innerHTML = '<option value="">كل المواد</option>' +
    courses.map(course => `<option value="${escapeHtml(course)}">${escapeHtml(course)}</option>`).join('');
  courseSelect.value = courses.includes(selectedCourse) ? selectedCourse : '';
  const expenseSelect = document.getElementById('dashboard-expense-category');
  const selectedExpense = expenseSelect.value;
  const categories = [...new Set([...(db.expenseCategories || []), ...(db.expenses || []).map(entry => entry.type)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ar'));
  expenseSelect.innerHTML = '<option value="">كل أنواع المصروفات</option>' +
    categories.map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('');
  expenseSelect.value = categories.includes(selectedExpense) ? selectedExpense : '';
}

function dashboardDateInRange(value, from, to) {
  if (!value) return false;
  return (!from || value >= from) && (!to || value <= to);
}

function dashboardEnrollmentStatus(student, course) {
  const fee = Number(student.fee ?? course.fee ?? 0);
  const paid = Number(student.paid || 0);
  if (paid >= fee && fee > 0) return 'paid';
  if (paid > 0) return 'partial';
  return 'unpaid';
}

function setDashboardThisMonth() {
  const now = new Date();
  const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const to = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;
  document.getElementById('dashboard-from').value = from;
  document.getElementById('dashboard-to').value = to;
  renderDashboard();
}

function renderDashboard() {
  populateDashboardFilterOptions();
  const fromInput = document.getElementById('dashboard-from');
  const toInput = document.getElementById('dashboard-to');
  if (!fromInput.value && !toInput.value) setDashboardThisMonth();
  const from = fromInput.value;
  const to = toInput.value;
  const status = document.getElementById('dashboard-status').value || 'all';
  const courseFilter = document.getElementById('dashboard-course').value;
  const methodFilter = document.getElementById('dashboard-method').value;
  const expenseCategoryFilter = document.getElementById('dashboard-expense-category').value;
  const inRange = value => dashboardDateInRange(value, from, to);
  const allCourses = db.courses || [];
  const courses = courseFilter
    ? allCourses.filter(course => course.name === courseFilter)
    : allCourses;
  const enrollments = [];
  courses.forEach(course => {
    (course.students || []).forEach(student => {
      const enrollmentStatus = dashboardEnrollmentStatus(student, course);
      if (status !== 'all' && status !== enrollmentStatus) return;
      if (status === 'all' || status === enrollmentStatus) {
        enrollments.push({ course, student, status: enrollmentStatus });
      }
    });
  });

  let attendanceCount = 0;
  let sessionIncome = 0;
  let cashSession = 0;
  let transferSession = 0;
  courses.forEach(course => {
    (course.students || []).forEach(student => {
      (student.sessions || []).forEach(session => {
        const date = session.date || '';
        if (!inRange(date)) return;
        const enrollmentStatus = dashboardEnrollmentStatus(student, course);
        if (status !== 'all' && status !== enrollmentStatus) return;
        if (session.present) attendanceCount += 1;
        if (session.paid50) {
          if (methodFilter && session.paid50Method !== methodFilter) return;
          sessionIncome += 50;
          if (session.paid50Method === 'transfer') transferSession += 50;
          else cashSession += 50;
        }
      });
    });
  });

  const statusStudentKeys = new Set(enrollments.map(item =>
    `${item.course.name || ''}___${item.student.name || ''}`
  ));
  const enrollmentStatusFor = (courseName, studentName) =>
    statusStudentKeys.has(`${courseName || ''}___${studentName || ''}`);
  let courseGross = 0;
  let instructorShare = 0;
  let cashCourse = 0;
  let transferCourse = 0;
  const courseGrossByCourse = new Map();
  if (from || to) {
    activePayments().forEach(payment => {
      if (!inRange(payment.date || '')) return;
      if (status !== 'all' && !enrollmentStatusFor(payment.courseName, payment.studentName)) return;
      if (courseFilter && payment.courseName !== courseFilter) return;
      if (methodFilter && (payment.paymentMethod || 'cash') !== methodFilter) return;
      const amount = Number(payment.amount || 0);
      const course = courses.find(item => item.name === payment.courseName);
      const rate = payment.instructorPercentage !== undefined
        ? Number(payment.instructorPercentage)
        : course ? getCourseInstructorPercentage(course) : 0;
      if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new Error('توجد دفعة كورس بمبلغ أو نسبة معيد غير صالحة. صحح البيانات قبل عرض التحليلات.');
      }
      courseGross += amount;
      instructorShare += amount * rate / 100;
      if (payment.paymentMethod === 'transfer') transferCourse += amount;
      else cashCourse += amount;
      courseGrossByCourse.set(payment.courseName || 'بدون اسم',
        (courseGrossByCourse.get(payment.courseName || 'بدون اسم') || 0) + amount);
    });
  } else {
    enrollments.forEach(item => {
      const amount = Number(item.student.paid || 0);
      const rate = getCourseInstructorPercentage(item.course);
      courseGross += amount;
      instructorShare += amount * rate / 100;
      courseGrossByCourse.set(item.course.name || 'بدون اسم',
        (courseGrossByCourse.get(item.course.name || 'بدون اسم') || 0) + amount);
    });
  }
  const coursePayments = courseGross;
  const courseCenterIncome = courseGross - instructorShare;

  const workspaceIncome = (db.workspace || []).reduce((sum, entry) =>
    inRange(entry.date || '') ? sum + Number(entry.total || 0) : sum, 0);
  const workspaceCount = (db.workspace || []).filter(entry => inRange(entry.date || '')).length;
  const expenses = (db.expenses || []).reduce((sum, entry) =>
    inRange(entry.date || '') &&
    (!expenseCategoryFilter || (entry.type || 'غير مصنف') === expenseCategoryFilter)
      ? sum + Number(entry.amount || 0) : sum, 0);
  const totalCenterIncome = courseCenterIncome + sessionIncome + workspaceIncome;
  const net = totalCenterIncome - expenses;
  const netMargin = totalCenterIncome > 0 ? net / totalCenterIncome * 100 : 0;
  const expenseRatio = totalCenterIncome > 0 ? expenses / totalCenterIncome * 100 : 0;
  const instructorShareRatio = courseGross > 0 ? instructorShare / courseGross * 100 : 0;
  let targetPaid = 0;
  let actualPaid = 0;
  let outstanding = 0;
  enrollments.forEach(item => {
    const fee = Number(item.student.fee ?? item.course.fee ?? 0);
    const paid = Number(item.student.paid || 0);
    targetPaid += fee;
    actualPaid += paid;
    outstanding += Math.max(0, fee - paid);
  });
  const collectionEfficiency = targetPaid > 0 ? actualPaid / targetPaid * 100 : 0;
  const expenseCategories = new Map();
  (db.expenses || []).forEach(entry => {
    if (!inRange(entry.date || '')) return;
    if (expenseCategoryFilter && (entry.type || 'غير مصنف') !== expenseCategoryFilter) return;
    const category = entry.type || 'غير مصنف';
    expenseCategories.set(category, (expenseCategories.get(category) || 0) + Number(entry.amount || 0));
  });
  const financeMetrics = {
    courseGross,
    instructorShare,
    courseCenterIncome,
    sessionIncome,
    workspaceIncome,
    totalCenterIncome,
    expenses,
    net,
    netMargin,
    expenseRatio,
    instructorShareRatio,
    collectionEfficiency,
    outstanding,
    cashCourse,
    transferCourse,
    cashSession,
    transferSession,
    courseGrossByCourse,
    expenseCategories
  };

  document.getElementById('dashboard-courses').textContent = courses.length.toLocaleString();
  document.getElementById('dashboard-enrollments').textContent = enrollments.length.toLocaleString();
  document.getElementById('dashboard-attendance').textContent = attendanceCount.toLocaleString();
  document.getElementById('dashboard-course-payments').textContent = `${coursePayments.toLocaleString()} ج.م`;
  document.getElementById('dashboard-session-income').textContent = `${sessionIncome.toLocaleString()} ج.م`;
  document.getElementById('dashboard-workspace-income').textContent = `${workspaceIncome.toLocaleString()} ج.م`;
  document.getElementById('dashboard-expenses').textContent = `${expenses.toLocaleString()} ج.م`;
  document.getElementById('dashboard-net').textContent = `${net.toLocaleString()} ج.م`;
  document.getElementById('dashboard-net').style.color = net >= 0 ? 'var(--green-fg2)' : 'var(--red-fg2)';
  document.getElementById('finance-course-payments').textContent = `${coursePayments.toLocaleString()} ج.م`;
  document.getElementById('finance-instructor-share').textContent = `${instructorShare.toLocaleString()} ج.م`;
  document.getElementById('finance-course-center-income').textContent = `${courseCenterIncome.toLocaleString()} ج.م`;
  document.getElementById('finance-session-income').textContent = `${sessionIncome.toLocaleString()} ج.م`;
  document.getElementById('finance-workspace-income').textContent = `${workspaceIncome.toLocaleString()} ج.م`;
  document.getElementById('finance-expenses').textContent = `${expenses.toLocaleString()} ج.م`;
  document.getElementById('finance-total-center-income').textContent = `${totalCenterIncome.toLocaleString()} ج.م`;
  document.getElementById('finance-net').textContent = `${net.toLocaleString()} ج.م`;
  document.getElementById('finance-net').style.color = net >= 0 ? 'var(--green-fg2)' : 'var(--red-fg2)';
  document.getElementById('finance-net-margin').textContent = `${netMargin.toFixed(1)}%`;
  document.getElementById('finance-expense-ratio').textContent = `${expenseRatio.toFixed(1)}%`;
  document.getElementById('finance-collection-efficiency').textContent = `${collectionEfficiency.toFixed(1)}%`;
  document.getElementById('finance-outstanding').textContent = `${outstanding.toLocaleString()} ج.م`;
  document.getElementById('operations-courses').textContent = courses.length.toLocaleString();
  document.getElementById('operations-enrollments').textContent = enrollments.length.toLocaleString();
  document.getElementById('operations-attendance').textContent = attendanceCount.toLocaleString();
  document.getElementById('operations-workspace').textContent = workspaceCount.toLocaleString();
  const statusCounts = { paid: 0, partial: 0, unpaid: 0 };
  courses.forEach(course => (course.students || []).forEach(student =>
    statusCounts[dashboardEnrollmentStatus(student, course)] += 1
  ));
  document.getElementById('students-total').textContent = (statusCounts.paid + statusCounts.partial + statusCounts.unpaid).toLocaleString();
  document.getElementById('students-paid').textContent = statusCounts.paid.toLocaleString();
  document.getElementById('students-partial').textContent = statusCounts.partial.toLocaleString();
  document.getElementById('students-unpaid').textContent = statusCounts.unpaid.toLocaleString();

  const rows = [
    ['المواد والكورسات', courses.length, '', 'إجمالي المواد المسجلة في النظام'],
    ['تسجيلات الطلاب', enrollments.length, '', status === 'all' ? 'كل حالات السداد' : `حالة السداد: ${status}`],
    ['الحضور', attendanceCount, '', 'سجلات حضور بتاريخ ضمن الفترة'],
    ['دفعات الكورسات (إجمالي)', '', coursePayments, from || to ? 'دفعات مسجلة بتاريخ ضمن الفترة' : 'إجمالي المدفوع من ملفات الطلاب'],
    ['حصة المعيدين', '', instructorShare, 'نسبة المعيد المطبقة على تحصيلات الكورسات'],
    ['حصة المركز من الكورسات', '', courseCenterIncome, 'إجمالي تحصيل الكورسات - حصة المعيدين'],
    ['دخل حصص الطلاب', '', sessionIncome, 'مدفوعات الحصص 50 ج.م بتاريخ ضمن الفترة'],
    ['دخل الورك سبيس', '', workspaceIncome, 'سجلات الورك سبيس بتاريخ ضمن الفترة'],
    ['المصروفات', '', expenses, 'مصروفات بتاريخ ضمن الفترة'],
    ['صافي النتيجة', '', net, 'حصة المركز من الكورسات + حصص الطلاب + الورك سبيس - المصروفات']
  ];
  document.getElementById('dashboard-details').innerHTML = rows.map(row =>
    `<tr><td style="font-weight:700;">${escapeHtml(row[0])}</td><td>${row[1] !== '' ? Number(row[1]).toLocaleString() : '-'}</td><td style="font-weight:800;color:${row[2] < 0 ? 'var(--red-fg2)' : 'var(--green-fg2)'};">${row[2] !== '' ? `${Number(row[2]).toLocaleString()} ج.م` : '-'}</td><td>${escapeHtml(row[3])}</td></tr>`
  ).join('');
  document.getElementById('finance-insights').innerHTML = [
    ['إجمالي تحصيل الكورسات', courseGross, 'المبالغ المسددة للكورسات قبل خصم حصة المعيدين'],
    ['حصة المعيدين', instructorShare, 'المبلغ المستحق للمعيدين حسب النسبة المطبقة'],
    ['حصة المركز من الكورسات', courseCenterIncome, 'تحصيل الكورسات بعد خصم حصة المعيدين'],
    ['دخل حصص الطلاب', sessionIncome, 'رسوم الحصص 50 ج.م للسجلات المؤرخة'],
    ['دخل الورك سبيس', workspaceIncome, 'إجمالي سجلات الورك سبيس بالفترة'],
    ['إجمالي دخل المركز', totalCenterIncome, 'حصة المركز من الكورسات + حصص الطلاب + الورك سبيس'],
    ['المصروفات', expenses, 'مصروفات الفترة المحددة'],
    ['صافي الربح / الخسارة', net, 'إجمالي دخل المركز - المصروفات'],
    ['هامش صافي الربح', `${netMargin.toFixed(1)}%`, 'صافي الربح كنسبة من إجمالي دخل المركز'],
    ['نسبة المصروفات للدخل', `${expenseRatio.toFixed(1)}%`, 'المصروفات كنسبة من إجمالي دخل المركز'],
    ['كفاءة تحصيل الكورسات', `${collectionEfficiency.toFixed(1)}%`, 'المحصل من الطلاب كنسبة من إجمالي المستحقات'],
    ['المتبقي على الطلاب', outstanding, 'إجمالي المستحقات غير المسددة للتسجيلات المطابقة'],
    ['نسبة حصة المعيدين', `${instructorShareRatio.toFixed(1)}%`, 'حصة المعيدين كنسبة من إجمالي تحصيل الكورسات']
  ].map(row =>
    `<tr><td style="font-weight:700;">${escapeHtml(row[0])}</td><td style="font-weight:800;color:${typeof row[1] === 'number' && row[1] < 0 ? 'var(--red-fg2)' : 'var(--green-fg2)'};">${typeof row[1] === 'number' ? `${row[1].toLocaleString()} ج.م` : escapeHtml(row[1])}</td><td>${escapeHtml(row[2])}</td></tr>`
  ).join('');
  renderDashboardActiveFilters();
  document.querySelectorAll('.dashboard-chart-card').forEach(card =>
    card.classList.toggle('dashboard-highlight-active',
      dashboardMode === 'highlight' && dashboardHighlightCard && card.contains(document.getElementById(dashboardHighlightCard))));
  dashboardSnapshot = {
    courses, enrollments, status, from, to, attendanceCount, workspaceCount, statusCounts, coursePayments,
    fm: financeMetrics, courseCount: courses.length
  };
  drawDashboardCharts(courses, enrollments, status, from, to, coursePayments, sessionIncome, workspaceIncome, expenses, financeMetrics);
  if (typeof renderBoard === 'function') renderBoard();
}

function buildDashboardTrend(from, to, status) {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const diffDays = Math.floor((end - start) / 86400000);
  const monthly = diffDays > 90;
  const buckets = [];
  const bucketMap = {};
  const cursor = new Date(start);
  while (cursor <= end) {
    const key = monthly
      ? `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
      : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (!bucketMap[key]) {
      bucketMap[key] = { income: 0, expenses: 0 };
      buckets.push(key);
    }

    cursor.setDate(cursor.getDate() + (monthly ? 1 : 1));
  }
  const bucketFor = date => {
    const value = new Date(`${date}T00:00:00`);
    return monthly
      ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
      : `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  };
  const addIncome = (date, amount) => {
    const key = bucketFor(date);
    if (bucketMap[key]) bucketMap[key].income += amount;
  };
  const addExpense = (date, amount) => {
    const key = bucketFor(date);
    if (bucketMap[key]) bucketMap[key].expenses += amount;
  };
  const statusStudentKeys = new Set();
  (db.courses || []).forEach(course => (course.students || []).forEach(student => {
    if (status === 'all' || dashboardEnrollmentStatus(student, course) === status) {
      statusStudentKeys.add(`${course.name || ''}___${student.name || ''}`);
    }
  }));
  const statusMatches = (courseName, studentName) =>
    status === 'all' || statusStudentKeys.has(`${courseName || ''}___${studentName || ''}`);
  activePayments().forEach(payment => {
    if (statusMatches(payment.courseName, payment.studentName)) addIncome(payment.date || '', Number(payment.amount || 0));
  });
  (db.courses || []).forEach(course => (course.students || []).forEach(student => {
    if (!statusMatches(course.name, student.name)) return;
    (student.sessions || []).forEach(session => {
      if (session.paid50) addIncome(session.date || '', 50);
    });
  }));
  (db.workspace || []).forEach(entry => addIncome(entry.date || '', Number(entry.total || 0)));
  (db.expenses || []).forEach(entry => addExpense(entry.date || '', Number(entry.amount || 0)));
  return {
    labels: buckets.map(key => monthly ? key : key.slice(5)),
    income: buckets.map(key => bucketMap[key].income),
    expenses: buckets.map(key => bucketMap[key].expenses)
  };
}

function buildDashboardAttendanceTrend(from, to, status) {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const monthly = Math.floor((end - start) / 86400000) > 90;
  const buckets = [];
  const bucketMap = {};
  const cursor = new Date(start);
  while (cursor <= end) {
    const key = monthly
      ? `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
      : `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (!bucketMap[key]) {
      bucketMap[key] = { attendance: 0, paidSessions: 0 };
      buckets.push(key);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const bucketFor = date => {
    const value = new Date(`${date}T00:00:00`);
    return monthly
      ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
      : `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  };
  (db.courses || []).forEach(course => (course.students || []).forEach(student => {
    const enrollmentStatus = dashboardEnrollmentStatus(student, course);
    if (status !== 'all' && status !== enrollmentStatus) return;
    (student.sessions || []).forEach(session => {
      const key = bucketFor(session.date || '');
      if (!bucketMap[key]) return;
      if (session.present) bucketMap[key].attendance += 1;
      if (session.paid50) bucketMap[key].paidSessions += 1;
    });
  }));
  return {
    labels: buckets.map(key => monthly ? key : key.slice(5)),
    attendance: buckets.map(key => bucketMap[key].attendance),
    paidSessions: buckets.map(key => bucketMap[key].paidSessions)
  };
}
