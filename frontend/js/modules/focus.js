/* Dashboard "تركيز" page: pick instructors, courses and/or students, then review and edit just those. */

const focusSel = { instructors: new Set(), courses: new Set(), students: new Set() };
const FOCUS_GROUPS = [
  { key: 'instructors', title: 'المعيدون', icon: 'fa-chalkboard-user' },
  { key: 'courses', title: 'المواد', icon: 'fa-book-open' },
  { key: 'students', title: 'الطلاب', icon: 'fa-user-graduate' }
];

function focusPersonKey(student) {
  return (student.phone && String(student.phone).trim()) || `name:${String(student.name || '').trim()}`;
}

function focusOptions(key) {
  if (key === 'instructors') {
    const names = [...new Set((db.courses || []).map(c => (c.professor || '').trim()).filter(Boolean))];
    return names.sort((a, b) => a.localeCompare(b, 'ar')).map(name => ({ value: name, label: name }));
  }
  if (key === 'courses') {
    return (db.courses || []).map(c => ({ value: c.name, label: c.name }));
  }
  const people = new Map();
  (db.courses || []).forEach(c => (c.students || []).forEach(s => {
    const k = focusPersonKey(s);
    if (!people.has(k)) people.set(k, { value: k, label: s.phone ? `${s.name} — ${s.phone}` : s.name });
  }));
  return [...people.values()].sort((a, b) => a.label.localeCompare(b.label, 'ar'));
}

function renderFocusPickers() {
  const host = document.getElementById('focus-pickers');
  if (!host) return;
  // Keep open state and search text while re-rendering.
  const open = new Set([...host.querySelectorAll('details[open]')].map(d => d.dataset.group));
  const queries = {};
  host.querySelectorAll('input[data-focus-search]').forEach(i => { queries[i.dataset.focusSearch] = i.value; });
  host.innerHTML = FOCUS_GROUPS.map(group => {
    const options = focusOptions(group.key);
    const chosen = focusSel[group.key];
    // Drop selections that no longer exist (renamed / deleted).
    [...chosen].forEach(v => { if (!options.some(o => o.value === v)) chosen.delete(v); });
    const query = (queries[group.key] || '').trim().toLowerCase();
    const shown = options.filter(o => !query || o.label.toLowerCase().includes(query));
    return `
      <details class="focus-picker" data-group="${group.key}" ${open.has(group.key) ? 'open' : ''}>
        <summary><i class="fa-solid ${group.icon}"></i> ${group.title}
          <span class="badge badge-primary">${chosen.size ? `${chosen.size} محدد` : 'الكل'}</span></summary>
        <div class="focus-picker-body">
          <input type="search" data-focus-search="${group.key}" value="${escapeHtml(queries[group.key] || '')}"
                 placeholder="بحث في ${group.title}..." oninput="renderFocusPickers(); focusRefocusSearch('${group.key}')">
          <div class="focus-options">
            ${shown.map(o => `<label class="focus-option"><input type="checkbox" ${chosen.has(o.value) ? 'checked' : ''}
                 onchange="toggleFocusItem('${group.key}', ${escapeHtml(JSON.stringify(o.value))}, this.checked)"> <span>${escapeHtml(o.label)}</span></label>`).join('') ||
              '<p class="focus-empty">لا توجد نتائج</p>'}
          </div>
        </div>
      </details>`;
  }).join('');
}

function focusRefocusSearch(key) {
  const input = document.querySelector(`input[data-focus-search="${key}"]`);
  if (input) { input.focus(); const v = input.value; input.value = ''; input.value = v; }
}

function toggleFocusItem(key, value, checked) {
  if (checked) focusSel[key].add(value); else focusSel[key].delete(value);
  renderFocusPage();
}

function clearFocusSelection() {
  Object.values(focusSel).forEach(set => set.clear());
  renderFocusPage();
}

function focusMatches() {
  const courses = [];
  (db.courses || []).forEach((course, index) => {
    if (focusSel.instructors.size && !focusSel.instructors.has((course.professor || '').trim())) return;
    if (focusSel.courses.size && !focusSel.courses.has(course.name)) return;
    const students = [];
    (course.students || []).forEach((student, sIdx) => {
      if (focusSel.students.size && !focusSel.students.has(focusPersonKey(student))) return;
      students.push({ student, sIdx });
    });
    if (focusSel.students.size && !students.length) return;
    courses.push({ course, index, students });
  });
  return courses;
}

function focusMoney(value) { return `${Number(value || 0).toLocaleString()} ج.م`; }

function renderFocusPage() {
  const page = document.getElementById('dashboard-page-focus');
  if (!page) return;
  renderFocusPickers();
  const matches = focusMatches();
  const canCourse = currentPermissions.has('courses.manage');
  const canStudent = currentPermissions.has('students.manage');
  const canAlloc = currentPermissions.has('allocations.manage');
  const canAllocDelete = currentPermissions.has('allocations.delete');

  let fees = 0, paid = 0, enrollments = 0;
  matches.forEach(m => m.students.forEach(({ student }) => {
    enrollments += 1;
    fees += Number(student.fee ?? m.course.fee ?? 0);
    paid += Number(student.paid || 0);
  }));
  const stats = [
    ['المواد', matches.length, 'fa-book-open', 'blue'],
    ['التسجيلات', enrollments, 'fa-user-graduate', 'green'],
    ['إجمالي الرسوم', focusMoney(fees), 'fa-file-invoice-dollar', 'purple'],
    ['المدفوع', focusMoney(paid), 'fa-money-bill-wave', 'green'],
    ['المتبقي', focusMoney(Math.max(fees - paid, 0)), 'fa-hourglass-half', 'red']
  ];
  document.getElementById('focus-stats').innerHTML = stats.map(([label, value, icon, tone]) =>
    `<div class="stat-card"><div class="stat-info"><h4>${label}</h4><div class="stat-val">${value}</div></div>
     <div class="stat-icon" style="background:var(--${tone}-bg);color:var(--${tone}-fg);"><i class="fa-solid ${icon}"></i></div></div>`).join('');

  // Instructors
  const byInstructor = new Map();
  matches.forEach(m => {
    const name = (m.course.professor || '').trim() || 'بدون معيد';
    const row = byInstructor.get(name) || { courses: 0, students: 0, paid: 0 };
    row.courses += 1; row.students += m.students.length;
    m.students.forEach(({ student }) => { row.paid += Number(student.paid || 0); });
    byInstructor.set(name, row);
  });
  document.getElementById('focus-instructors').innerHTML = byInstructor.size ? [...byInstructor].map(([name, row]) => `
    <div class="focus-card">
      <strong>${escapeHtml(name)}</strong>
      <span>${row.courses} مادة · ${row.students} طالب</span>
      <span class="focus-money">${focusMoney(row.paid)}</span>
      ${canCourse && name !== 'بدون معيد' ? `<button class="btn btn-outline" type="button" onclick="renameFocusInstructor(${escapeHtml(JSON.stringify(name))})"><i class="fa-solid fa-pen"></i> تعديل الاسم</button>` : ''}
    </div>`).join('') : '<p class="focus-empty">لا توجد نتائج مطابقة.</p>';

  // Courses
  document.getElementById('focus-courses-body').innerHTML = matches.map(m => {
    const c = m.course;
    const coursePaid = m.students.reduce((sum, { student }) => sum + Number(student.paid || 0), 0);
    return `<tr>
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td>${escapeHtml(c.professor || '-')}</td>
      <td>${m.students.length}</td>
      <td>${focusMoney(c.fee || c.students[0]?.fee || 0)}</td>
      <td>${getCourseInstructorPercentage(c).toFixed(2)}%</td>
      <td class="focus-money">${focusMoney(coursePaid)}</td>
      <td class="focus-actions">
        ${canCourse ? `<button class="btn btn-outline" type="button" onclick="openEditCourseModalWithLock(${m.index})"><i class="fa-solid fa-pen-to-square"></i> تعديل</button>` : ''}
        <button class="btn btn-primary" type="button" onclick="focusOpenCourse(${m.index})"><i class="fa-solid fa-clipboard-user"></i> الحضور</button>
        ${canAlloc ? `<button class="btn btn-outline" type="button" onclick="focusAddAllocation(${m.index})"><i class="fa-solid fa-calendar-plus"></i> تخصيص</button>` : ''}
      </td></tr>`;
  }).join('') || '<tr><td colspan="7" class="focus-empty">لا توجد مواد مطابقة.</td></tr>';

  // Allocations
  const names = new Set(matches.map(m => m.course.name));
  const slots = [];
  (db.allocations || []).forEach((slot, index) => { if (names.has(slot.courseName)) slots.push({ slot, index }); });
  document.getElementById('focus-allocations-body').innerHTML = slots.map(({ slot, index }) => `<tr>
      <td><strong>${escapeHtml(slot.courseName)}</strong></td>
      <td>${ALLOCATION_DAYS[slot.day] || '-'}</td>
      <td dir="ltr" style="text-align:right">${escapeHtml(slot.startTime)} - ${escapeHtml(slot.endTime)}</td>
      <td>${escapeHtml(slot.room)}</td>
      <td>${slot.weekStart ? `${escapeHtml(slot.weekStart)} → ${escapeHtml(slot.weekEnd)}` : 'مفتوحة'}</td>
      <td class="focus-actions">
        ${canAlloc ? `<button class="btn btn-outline" type="button" onclick="editAllocation(${index})"><i class="fa-solid fa-pen-to-square"></i> تعديل</button>` : ''}
        ${canAllocDelete ? `<button class="btn btn-danger" type="button" onclick="deleteAllocation(${index})"><i class="fa-solid fa-trash"></i></button>` : ''}
      </td></tr>`).join('') || '<tr><td colspan="6" class="focus-empty">لا توجد تخصيصات للمواد المحددة.</td></tr>';

  // Students
  const statusLabel = { paid: ['مسدد', 'paid'], partial: ['جزئي', 'partial'], unpaid: ['غير مسدد', 'unpaid'] };
  const rows = [];
  matches.forEach(m => m.students.forEach(({ student, sIdx }) => {
    const fee = Number(student.fee ?? m.course.fee ?? 0);
    const p = Number(student.paid || 0);
    const status = dashboardEnrollmentStatus(student, m.course);
    rows.push(`<tr>
      <td><strong>${escapeHtml(student.name)}</strong></td>
      <td>${escapeHtml(student.phone || '-')}</td>
      <td>${escapeHtml(m.course.name)}</td>
      <td>${focusMoney(fee)}</td>
      <td class="focus-money">${focusMoney(p)}</td>
      <td>${focusMoney(Math.max(fee - p, 0))}</td>
      <td><span class="focus-status ${statusLabel[status][1]}">${statusLabel[status][0]}</span></td>
      <td class="focus-actions">${canStudent ? `<button class="btn btn-outline" type="button" onclick="focusEditStudent(${m.index}, ${sIdx})"><i class="fa-solid fa-pen-to-square"></i> تعديل</button>` : ''}</td>
    </tr>`);
  }));
  document.getElementById('focus-students-body').innerHTML = rows.join('') || '<tr><td colspan="8" class="focus-empty">لا يوجد طلاب مطابقون.</td></tr>';
}

function focusOpenCourse(index) {
  switchTab('courses');
  openCourseSessionManager(index);
}

function focusEditStudent(courseIndex, studentIndex) {
  currentCourseIndex = courseIndex;
  openEditStudentModalWithLock(studentIndex);
}

function focusAddAllocation(courseIndex) {
  openAllocationModal();
  const select = document.getElementById('allocation-course');
  const course = db.courses[courseIndex];
  if (select && course) select.value = course.name;
}

function renameFocusInstructor(oldName) {
  if (!hasPermission('courses.manage')) return;
  const next = (prompt(`الاسم الجديد للمعيد "${oldName}" (سيُطبَّق على كل موادّه):`, oldName) || '').trim();
  if (!next || next === oldName) return;
  let changed = 0;
  db.courses.forEach(course => {
    if ((course.professor || '').trim() === oldName) { course.professor = next; changed += 1; }
  });
  if (focusSel.instructors.delete(oldName)) focusSel.instructors.add(next);
  if (changed) { saveDB(); refreshAllViews(); }
}

// Any save (from any modal or page) refreshes the focus page when it is on screen.
(function hookFocusRefresh() {
  const original = window.saveDB;
  if (typeof original !== 'function') return;
  window.saveDB = function (...args) {
    const result = original.apply(this, args);
    const page = document.getElementById('dashboard-page-focus');
    if (page && page.offsetParent !== null) { try { renderFocusPage(); } catch (e) { console.error(e); } }
    return result;
  };
})();
