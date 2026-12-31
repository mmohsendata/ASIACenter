/* Courses, attendance and per-session payments. */

// ================= COURSES MANAGEMENT =================
function renderCoursesTable() {
  const query = (document.getElementById('course-search-input').value || '').toLowerCase();
  const tbody = document.getElementById('courses-table-body');
  
  let html = '';
  db.courses.forEach((c, idx) => {
    if (c.name.toLowerCase().includes(query)) {
      const studentCount = c.students.length;
      const fee = c.fee || c.students[0]?.fee || 2200;
      const instructorPercentage = getCourseInstructorPercentage(c);
      const hasCoursePayments = c.students.some(student =>
        student.paid || (student.sessions || []).some(session => session.paid50)
      );
      const hasAttendance = c.students.some(student => student.sessions?.length);
      const canDeleteCourse = currentPermissions.has('courses.delete') &&
        (!studentCount || currentPermissions.has('students.delete')) &&
        (!hasAttendance || currentPermissions.has('attendance.delete')) &&
        (!hasCoursePayments || currentPermissions.has('payments.delete'));
      let totalPaidCourse = 0;
      let totalSessionCashCollected = 0;
      let totalSessionTransferCollected = 0;

      c.students.forEach(s => {
        totalPaidCourse += (s.paid || 0);
        if (s.sessions) {
          s.sessions.forEach(sess => {
            if (sess.paid50) {
              if (sess.paid50Method === 'transfer') totalSessionTransferCollected += 50;
              else totalSessionCashCollected += 50;
            }
          });
        }
      });

      html += `
        <tr>
          <td style="font-weight: 800; font-size: 0.95rem;">${c.name}</td>
          <td>${c.professor || '-'}</td>
          <td><span class="badge badge-primary">${studentCount} طالب</span></td>
          <td>${fee} ج.م</td>
          <td>${instructorPercentage.toFixed(2)}%</td>
          <td style="color: var(--green-fg); font-weight: 700;">${totalPaidCourse.toLocaleString()} ج.م</td>
          <td style="color: var(--green-fg); font-weight: 700;">${totalSessionCashCollected.toLocaleString()} ج.م</td>
          <td style="color: var(--blue-fg); font-weight: 700;">${totalSessionTransferCollected.toLocaleString()} ج.م</td>
          <td>
            <button class="btn btn-primary" style="padding: 0.4rem 0.8rem; font-size: 0.82rem;" onclick="openCourseSessionManager(${idx})">
              <i class="fa-solid fa-clipboard-user"></i> فتح الحصة والحضور
            </button>
            ${currentPermissions.has('courses.edit') ? `<button class="btn btn-outline" style="padding: 0.4rem 0.65rem; font-size: 0.82rem;" onclick="openEditCourseModalWithLock(${idx})" title="تعديل المادة"><i class="fa-solid fa-pen-to-square"></i></button>` : ''}
            ${canDeleteCourse ? `<button class="btn btn-danger" style="padding: 0.4rem 0.65rem; font-size: 0.82rem;" onclick="deleteCourseWithLock(${idx})" title="حذف المادة"><i class="fa-solid fa-trash"></i></button>` : ''}
          </td>
        </tr>
      `;
    }
  });
  tbody.innerHTML = html;
}

function filterCoursesList() {
  renderCoursesTable();
}

function deleteCourseWithLock(idx) {
  requireDeletePermission('courses.manage', () => {
    const course = db.courses[idx];
    if (!course) return;
    if (course.students.length && !currentPermissions.has('students.delete')) {
      alert(`ليس لديك صلاحية ${PERMISSION_LABELS['students.delete']}.`);
      return;
    }
    if (course.students.some(student => student.sessions?.length) && !currentPermissions.has('attendance.delete')) {
      alert(`ليس لديك صلاحية ${PERMISSION_LABELS['attendance.delete']}.`);
      return;
    }
    const hasPayments = course.students.some(student =>
      student.paid || (student.sessions || []).some(session => session.paid50)
    );
    if (hasPayments && !currentPermissions.has('payments.delete')) {
      alert(`ليس لديك صلاحية ${PERMISSION_LABELS['payments.delete']}.`);
      return;
    }
    const message = `هل أنت متأكد من حذف مادة "${course.name}"؟ سيتم حذف ${course.students.length} طالبًا وسجلات الحضور ورسوم الحصص المرتبطة بها. ستظل دفعات الكورس المسجلة في سجل الإيرادات.\nيمكنك استرجاع المادة لاحقًا من صفحة المحذوفات.`;
    if (!confirm(message)) return;

    db.courses.splice(idx, 1);
    db.allocations = db.allocations.filter(slot => slot.courseName !== course.name);
    if (currentCourseIndex === idx) {
      document.getElementById('active-course-box').style.display = 'none';
      currentCourseIndex = null;
    } else if (currentCourseIndex !== null && currentCourseIndex > idx) {
      currentCourseIndex -= 1;
    }
    saveDB();
    renderCoursesTable();
    renderProfessorsTable();
    renderStudentsDirectory();
    loadDailyReport();
  });
}

function openCourseSessionManager(idx) {
  currentCourseIndex = idx;
  const course = db.courses[idx];
  document.getElementById('current-course-title').innerText = course.name;
  
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  document.getElementById('session-date-input').value = todayStr;

  document.getElementById('active-course-box').style.display = 'block';
  document.getElementById('active-course-box').scrollIntoView({ behavior: 'smooth' });
  renderCourseStudents(idx);
}

function closeCourseSession() {
  document.getElementById('active-course-box').style.display = 'none';
  currentCourseIndex = null;
  renderCoursesTable();
}

function renderCourseStudents(cIdx) {
  const course = db.courses[cIdx];
  const tbody = document.getElementById('course-students-body');
  const currentDate = document.getElementById('session-date-input').value;

  if (course.students.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding: 2rem;">لا يوجد طلاب مضافين حتى الآن، اضغط إضافة طالب للمادة</td></tr>';
    return;
  }

  let html = '';
  course.students.forEach((s, sIdx) => {
    const remaining = (s.fee || course.fee || 2200) - (s.paid || 0);
    const badgeRem = remaining <= 0 ? '<span class="badge badge-success">خالص</span>' : `<span class="badge badge-danger">${remaining} ج.م</span>`;

    const sessForDate = s.sessions ? s.sessions.find(x => x.date === currentDate) : null;
    const isAtt = sessForDate ? sessForDate.present : false;
    const isPaid50 = sessForDate ? sessForDate.paid50 : false;
    const paid50Method = isPaid50 ? (sessForDate.paid50Method || 'cash') : null;
    const canDeleteStudent = currentPermissions.has('students.delete') &&
      (!(s.sessions || []).length || currentPermissions.has('attendance.delete')) &&
      (!(s.paid || s.sessions?.some(session => session.paid50)) || currentPermissions.has('payments.delete'));

    html += `
      <tr>
        <td>${sIdx + 1}</td>
        <td style="font-weight: 700;">${s.name}</td>
        <td>${s.phone || '<span style="color:var(--text-muted);">غير مسجل</span>'}</td>
        <td>${s.fee || db.courses[cIdx].fee || 2200} ج.م</td>
        <td style="color:var(--green-fg); font-weight:700;">${s.paid || 0} ج.م</td>
        <td>${badgeRem}</td>
        <td>
          ${currentPermissions.has('payments.edit') ? `<button class="btn btn-outline" style="padding: 0.3rem 0.6rem; font-size: 0.8rem;" onclick="openPayCourseModalWithLock(${sIdx})">
            <i class="fa-solid fa-hand-holding-dollar"></i> تسديد 🔒
          </button>` : ''}
        </td>
        <td style="text-align: center;">
          ${currentPermissions.has('attendance.edit') ? `<div class="check-toggle ${isAtt ? 'checked' : ''}" onclick="handleAttendanceClick(${sIdx}, ${isAtt})"><i class="fa-solid fa-check"></i></div>` : (isAtt ? 'حاضر' : 'غائب')}
        </td>
        <td style="text-align: center;">
          ${currentPermissions.has('payments.edit') && currentPermissions.has('attendance.edit') ? `<div class="session-payment-options" role="group" aria-label="طريقة دفع رسوم الحصة">
            <button type="button" class="session-payment-option cash ${paid50Method === 'cash' ? 'selected' : ''}" aria-pressed="${paid50Method === 'cash'}" onclick="handleSessionPay50Click(${sIdx}, 'cash')">نقداً</button>
            <button type="button" class="session-payment-option transfer ${paid50Method === 'transfer' ? 'selected' : ''}" aria-pressed="${paid50Method === 'transfer'}" onclick="handleSessionPay50Click(${sIdx}, 'transfer')">تحويل</button>
          </div>` : (isPaid50 ? (paid50Method === 'transfer' ? 'تحويل' : 'نقداً') : '—')}
        </td>
        <td>
          ${currentPermissions.has('students.edit') ? `<button class="btn btn-outline" style="padding: 0.3rem 0.6rem; font-size: 0.8rem; color: var(--blue-fg);" title="تعديل الهاتف أو الاسم" onclick="openEditStudentModalWithLock(${sIdx})">
            <i class="fa-solid fa-pen-to-square"></i> تعديل
          </button>` : ''}
        </td>
        <td>
          ${canDeleteStudent ? `<button class="btn btn-danger" style="padding: 0.3rem 0.6rem; font-size: 0.75rem;" onclick="deleteStudentFromCourseWithLock(${sIdx})">
            <i class="fa-solid fa-trash"></i>
          </button>` : ''}
        </td>
      </tr>
    `;
  });
  tbody.innerHTML = html;
}

// Attendance Click with Lock on Uncheck/Modification
function handleAttendanceClick(sIdx, isCurrentlyChecked) {
  requirePermission('attendance.manage', () => toggleAttendanceExecute(sIdx));
}

function toggleAttendanceExecute(sIdx) {
  if (!hasPermission('attendance.manage')) return;
  const course = db.courses[currentCourseIndex];
  const s = course.students[sIdx];
  const curDate = document.getElementById('session-date-input').value;
  if (!s.sessions) s.sessions = [];
  
  let sess = s.sessions.find(x => x.date === curDate);
  if (!sess) {
    sess = { date: curDate, present: true, paid50: false };
    s.sessions.push(sess);
  } else {
    sess.present = !sess.present;
  }
  saveDB();
  renderCourseStudents(currentCourseIndex);
  renderCoursesTable();
  renderStudentsDirectory();
  loadDailyReport();
}

// Session 50 EGP payment Click with Lock on Uncheck/Modification
function handleSessionPay50Click(sIdx, method) {
  requirePermission('attendance.manage', () => {
    requirePermission('payments.manage', () => toggleSessionPay50Execute(sIdx, method));
  });
}

function toggleSessionPay50Execute(sIdx, method) {
  if (!hasPermission('attendance.manage')) return;
  if (!hasPermission('payments.manage')) return;
  if (method !== 'cash' && method !== 'transfer') {
    alert('طريقة الدفع غير صحيحة');
    return;
  }
  const course = db.courses[currentCourseIndex];
  const s = course.students[sIdx];
  const curDate = document.getElementById('session-date-input').value;
  const paymentRecordedAt = new Date().toISOString();
  if (!s.sessions) s.sessions = [];

  let sess = s.sessions.find(x => x.date === curDate);
  if (!sess) {
    sess = { date: curDate, present: true, paid50: true, paid50Method: method, paid50RecordedAt: paymentRecordedAt };
    s.sessions.push(sess);
  } else {
    if (sess.paid50 && (sess.paid50Method || 'cash') === method) {
      sess.paid50 = false;
      delete sess.paid50Method;
      delete sess.paid50RecordedAt;
    } else {
      sess.paid50 = true;
      sess.paid50Method = method;
      sess.paid50RecordedAt = paymentRecordedAt;
      sess.present = true;
    }
  }
  saveDB();
  renderCourseStudents(currentCourseIndex);
  renderCoursesTable();
  renderStudentsDirectory();
  loadDailyReport();
}

// Payment modal with lock
function openPayCourseModalWithLock(sIdx) {
  requirePermission('payments.manage', () => {
    const s = db.courses[currentCourseIndex].students[sIdx];
    document.getElementById('pay-student-idx').value = sIdx;
    document.getElementById('pay-student-name').value = s.name;
    document.getElementById('pay-amount-input').value = '';
    document.getElementById('pay-date-input').value = document.getElementById('session-date-input').value;
    document.getElementById('modal-pay-course').classList.add('open');
  });
}

function confirmPaymentCourse() {
  if (!hasPermission('payments.manage')) return;
  const sIdx = document.getElementById('pay-student-idx').value;
  const amt = parseFloat(document.getElementById('pay-amount-input').value);
  const date = document.getElementById('pay-date-input').value;
  if (!amt || amt <= 0 || !date) {
    alert('يرجى إدخال مبلغ صحيح وتاريخ الدفع');
    return;
  }
  const s = db.courses[currentCourseIndex].students[sIdx];
  if (!confirmUnusualDate(date)) return;
  s.paid = (s.paid || 0) + amt;

  if (!db.dailyPayments) db.dailyPayments = [];
  db.dailyPayments.push({
    date: date,
    recordedAt: new Date().toISOString(),
    studentName: s.name,
    phone: s.phone,
    courseName: db.courses[currentCourseIndex].name,
    amount: amt,
    paymentMethod: document.getElementById('pay-method-input').value,
    instructorPercentage: getCourseInstructorPercentage(db.courses[currentCourseIndex])
  });

  saveDB();
  closeModal('modal-pay-course');
  renderCourseStudents(currentCourseIndex);
  renderCoursesTable();
  renderProfessorsTable();
  renderStudentsDirectory();
  loadDailyReport();
  alert(`تم استلام وتسجيل ${amt} ج.م للطالب ${s.name} بنجاح!`);
}

// Delete student with lock
function deleteStudentFromCourseWithLock(sIdx) {
  requireDeletePermission('students.manage', () => {
    const student = db.courses[currentCourseIndex]?.students[sIdx];
    if (!student) return;
    if (student.sessions?.length && !hasPermission('attendance.delete')) return;
    if ((student.paid || student.sessions?.some(session => session.paid50)) &&
        !hasPermission('payments.delete')) return;
    if (confirm('هل أنت متأكد تماماً من حذف هذا الطالب من المادة؟ (يمكن استرجاعه من صفحة المحذوفات)')) {
      db.courses[currentCourseIndex].students.splice(sIdx, 1);
      saveDB();
      renderCourseStudents(currentCourseIndex);
      renderCoursesTable();
      renderProfessorsTable();
      renderStudentsDirectory();
    }
  });
}

// Add student modal with lock
function openAddStudentToCourseModalWithLock() {
  requirePermission('students.manage', () => {
    const course = db.courses[currentCourseIndex];
    document.getElementById('new-stu-name').value = '';
    document.getElementById('new-stu-phone').value = '';
    document.getElementById('new-stu-fee').value = course.fee || course.students[0]?.fee || 2200;
    document.getElementById('new-stu-paid').value = '0';
    document.getElementById('modal-add-student').classList.add('open');
  });
}

function saveNewStudentToCurrentCourse() {
  if (!hasPermission('students.manage')) return;
  const name = document.getElementById('new-stu-name').value.trim();
  const phone = document.getElementById('new-stu-phone').value.trim();
  const fee = parseFloat(document.getElementById('new-stu-fee').value);
  const paid = parseFloat(document.getElementById('new-stu-paid').value) || 0;
  if (paid > 0 && !hasPermission('payments.manage')) return;

  if (!name || !Number.isFinite(fee) || fee <= 0 || !Number.isFinite(paid) || paid < 0) {
    alert('يرجى إدخال اسم الطالب وسعر ومبلغ مدفوع صحيحين');
    return;
  }

  const duplicate = db.courses[currentCourseIndex].students.find(x => x.name.trim().toLowerCase() === name.toLowerCase());
  if (duplicate && !confirm(`يوجد طالب بنفس الاسم "${duplicate.name}" في هذه المادة بالفعل. هل تريد إضافة طالب جديد بنفس الاسم؟\n(إن كان نفس الطالب فألغِ واستخدم دفعة أو حضور له.)`)) return;
  if (paid > 0 && !confirmUnusualDate(document.getElementById('session-date-input').value)) return;

  const curDate = document.getElementById('session-date-input').value;
  const paymentRecordedAt = new Date().toISOString();
  const newStudent = {
    name: name,
    phone: phone,
    fee: fee,
    paid: paid,
    sessions: currentPermissions.has('attendance.edit')
      ? [{ date: curDate, present: true, paid50: false }]
      : []
  };

  if (paid > 0) {
    if (!db.dailyPayments) db.dailyPayments = [];
    db.dailyPayments.push({
      date: curDate,
      recordedAt: paymentRecordedAt,
      studentName: name,
      phone: phone,
      courseName: db.courses[currentCourseIndex].name,
      amount: paid,
      paymentMethod: document.getElementById('new-stu-paid-method').value,
      instructorPercentage: getCourseInstructorPercentage(db.courses[currentCourseIndex])
    });
  }

  db.courses[currentCourseIndex].students.push(newStudent);
  saveDB();
  closeModal('modal-add-student');
  renderCourseStudents(currentCourseIndex);
  renderCoursesTable();
  renderProfessorsTable();
  renderStudentsDirectory();
  loadDailyReport();
  alert(`تمت إضافة الطالب ${name} وتسجيله بنجاح!`);
}

// Add New Course Modal with Lock
function openAddCourseModalWithLock() {
  requirePermission('courses.manage', () => {
    document.getElementById('new-course-name').value = '';
    document.getElementById('new-course-prof').value = '';
    document.getElementById('new-course-fee-type').value = '2200';
    document.getElementById('custom-course-fee').value = '2200';
    document.getElementById('custom-fee-div').style.display = 'none';
    document.getElementById('new-course-instructor-percentage').value = getDefaultCourseInstructorPercentage(2200).toFixed(2);
    document.getElementById('modal-add-course').classList.add('open');
  });
}

function openEditCourseModalWithLock(idx) {
  requirePermission('courses.manage', () => {
    const course = db.courses[idx];
    if (!course) return;
    document.getElementById('edit-course-idx').value = idx;
    document.getElementById('edit-course-name').value = course.name || '';
    document.getElementById('edit-course-prof').value = course.professor || '';
    document.getElementById('edit-course-fee').value = course.fee || course.students[0]?.fee || 2200;
    document.getElementById('edit-course-instructor-percentage').value = getCourseInstructorPercentage(course).toFixed(2);
    document.getElementById('modal-edit-course').classList.add('open');
  });
}

function saveEditedCourse() {
  if (!hasPermission('courses.manage')) return;
  const idx = Number(document.getElementById('edit-course-idx').value);
  const course = db.courses[idx];
  const name = document.getElementById('edit-course-name').value.trim();
  const fee = Number(document.getElementById('edit-course-fee').value);
  const instructorPercentage = Number(document.getElementById('edit-course-instructor-percentage').value);
  if (!course || !name || !Number.isFinite(fee) || fee <= 0 || !Number.isFinite(instructorPercentage) || instructorPercentage < 0 || instructorPercentage > 100) {
    alert('يرجى إدخال اسم المادة وسعر صحيح ونسبة معيد من 0 إلى 100');
    return;
  }

  const oldName = course.name;
  if (oldName !== name && db.dailyPayments.some(payment => payment.courseName === oldName) &&
      !hasPermission('payments.manage')) return;
  course.name = name;
  course.professor = document.getElementById('edit-course-prof').value.trim();
  course.fee = fee;
  course.instructorPercentage = instructorPercentage;
  db.dailyPayments.forEach(payment => {
    if (payment.courseName === oldName) payment.courseName = name;
  });
  db.allocations.forEach(slot => {
    if (slot.courseName === oldName) slot.courseName = name;
  });
  renderAllocationPage();
  saveDB();
  closeModal('modal-edit-course');
  renderCoursesTable();
  renderProfessorsTable();
  renderStudentsDirectory();
  loadDailyReport();
  if (currentCourseIndex === idx) {
    document.getElementById('current-course-title').innerText = course.name;
    renderCourseStudents(idx);
  }
}

function saveNewCourse() {
  if (!hasPermission('courses.manage')) return;
  const name = document.getElementById('new-course-name').value.trim();
  const feeType = document.getElementById('new-course-fee-type').value;
  let fee = parseFloat(feeType);
  if (feeType === 'custom') {
    fee = parseFloat(document.getElementById('custom-course-fee').value);
  }
  const instructorPercentage = Number(document.getElementById('new-course-instructor-percentage').value);

  if (!name || !Number.isFinite(fee) || fee <= 0 || !Number.isFinite(instructorPercentage) || instructorPercentage < 0 || instructorPercentage > 100) {
    alert('يرجى إدخال اسم المادة وسعر صحيح ونسبة معيد من 0 إلى 100');
    return;
  }

  db.courses.push({
    name: name,
    professor: document.getElementById('new-course-prof').value.trim(),
    fee: fee,
    instructorPercentage,
    students: []
  });

  saveDB();
  closeModal('modal-add-course');
  renderCoursesTable();
  renderProfessorsTable();
  alert(`تمت إضافة المادة ${name} بنجاح!`);
}
