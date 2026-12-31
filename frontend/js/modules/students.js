/* Student directory and student editing. */

// ================= GLOBAL STUDENT DIRECTORY =================
function renderStudentsDirectory() {
  const query = (document.getElementById('global-student-search').value || '').trim().toLowerCase();
  const container = document.getElementById('students-directory-results');

  const studentMap = {};
  let totalSessionCashIncome = 0;
  let totalSessionTransferIncome = 0;
  db.courses.forEach(c => {
    c.students.forEach(s => {
      const key = (s.name + '___' + (s.phone || '')).toLowerCase();
      if (!studentMap[key]) {
        studentMap[key] = {
          name: s.name,
          phone: s.phone || '',
          courses: []
        };
      }
      studentMap[key].courses.push({
        courseName: c.name,
        courseIndex: db.courses.indexOf(c),
        studentIndex: c.students.indexOf(s),
        fee: s.fee || c.fee || 2200,
        paid: s.paid || 0,
        sessionsCount: s.sessions ? s.sessions.filter(x => x.present).length : 0,
        sessionCashIncome: s.sessions ? s.sessions.filter(x => x.paid50 && x.paid50Method !== 'transfer').length * 50 : 0,
        sessionTransferIncome: s.sessions ? s.sessions.filter(x => x.paid50 && x.paid50Method === 'transfer').length * 50 : 0
      });
      (s.sessions || []).forEach(session => {
        if (!session.paid50) return;
        if (session.paid50Method === 'transfer') totalSessionTransferIncome += 50;
        else totalSessionCashIncome += 50;
      });
    });
  });
  document.getElementById('students-session-cash-income').innerText = totalSessionCashIncome.toLocaleString() + ' ج.م';
  document.getElementById('students-session-transfer-income').innerText = totalSessionTransferIncome.toLocaleString() + ' ج.م';

  const students = Object.values(studentMap);
  const filtered = query ? students.filter(st => st.name.toLowerCase().includes(query) || st.phone.includes(query)) : students.slice(0, 30);

  if (filtered.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding: 2.5rem; color:var(--text-muted);">لم يتم العثور على أي طالب بهذا الاسم أو الرقم</div>';
    return;
  }

  container.innerHTML = filtered.map(st => {
    const totalFee = st.courses.reduce((a, b) => a + b.fee, 0);
    const totalPaid = st.courses.reduce((a, b) => a + b.paid, 0);
    const totalRem = totalFee - totalPaid;

    return `
      <div style="border: 1px solid var(--border); border-radius: var(--radius); padding: 1.2rem; margin-bottom: 1rem; background: var(--card);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.8rem;">
          <div>
            <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--primary-dark);">${st.name}</h3>
            <span style="font-size: 0.85rem; color: var(--text-muted);"><i class="fa-solid fa-phone"></i> ${st.phone || 'بدون رقم'}</span>
          </div>
          <div style="text-align: left;">
            <span class="badge badge-primary">مسجل في ${st.courses.length} مواد</span>
            <div style="font-size: 0.85rem; margin-top: 4px;">
              المسدد: <b style="color:var(--green-fg);">${totalPaid} ج.م</b> | الباقي: <b style="color:var(--red-fg);">${totalRem} ج.م</b>
            </div>
          </div>
        </div>
        <div class="table-responsive">
          <table class="student-course-table" style="font-size: 0.85rem;">
            <thead>
              <tr style="background: var(--surface-3);">
                <th>المادة المسجلة</th>
                <th>سعر الكورس</th>
                <th>المبلغ المدفوع</th>
                <th>المتبقي عليه</th>
                <th>عدد الحصص الحاضرة</th>
                <th>مدفوع حصص نقداً</th>
                <th>مدفوع حصص تحويلاً</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${st.courses.map(co => `
                <tr>
                  <td style="font-weight: 700;">${co.courseName}</td>
                  <td>${co.fee} ج.م</td>
                  <td style="color:var(--green-fg); font-weight:700;">${co.paid} ج.م</td>
                  <td style="color:${co.fee-co.paid>0?'var(--red-fg)':'var(--green-fg)'}; font-weight:700;">${co.fee - co.paid} ج.م</td>
                  <td>${co.sessionsCount} حصة</td>
                  <td style="color:var(--green-fg); font-weight:700;">${co.sessionCashIncome.toLocaleString()} ج.م</td>
                  <td style="color:var(--blue-fg); font-weight:700;">${co.sessionTransferIncome.toLocaleString()} ج.م</td>
                  <td>
                    ${currentPermissions.has('students.edit') ? `<button class="btn btn-outline" style="padding: 0.3rem 0.6rem; font-size: 0.8rem;" onclick="editStudentFromDirectory(${co.courseIndex}, ${co.studentIndex})">
                      <i class="fa-solid fa-pen-to-square"></i> تعديل
                    </button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }).join('');
}

function editStudentFromDirectory(courseIndex, studentIndex) {
  switchTab('courses');
  openCourseSessionManager(courseIndex);
  openEditStudentModalWithLock(studentIndex);
}

// ================= EDIT STUDENT & PRINT SHEET LOGIC =================
function openEditStudentModalWithLock(sIdx) {
  requirePermission('students.manage', () => {
    const course = db.courses[currentCourseIndex];
    const s = course.students[sIdx];
    document.getElementById('edit-stu-idx').value = sIdx;
    document.getElementById('edit-stu-name').value = s.name;
    document.getElementById('edit-stu-phone').value = s.phone || '';
    document.getElementById('edit-stu-fee').value = s.fee || course.fee || 2200;
    document.getElementById('edit-stu-move').innerHTML = '<option value="">— اختر المادة —</option>' +
      db.courses.map((c, i) => i === currentCourseIndex ? '' : `<option value="${i}">${escapeHtml(c.name)}</option>`).join('');
    document.getElementById('edit-stu-merge').innerHTML = '<option value="">— اختر الطالب —</option>' +
      course.students.map((x, i) => i === Number(sIdx) ? '' : `<option value="${i}">${escapeHtml(x.name)}${x.phone ? ' — ' + escapeHtml(x.phone) : ''}</option>`).join('');
    document.getElementById('modal-edit-student').classList.add('open');
  });
}

function saveEditedStudent() {
  if (!hasPermission('students.manage')) return;
  const sIdx = document.getElementById('edit-stu-idx').value;
  const name = document.getElementById('edit-stu-name').value.trim();
  const phone = document.getElementById('edit-stu-phone').value.trim();
  const fee = Number(document.getElementById('edit-stu-fee').value);

  if (!name || !Number.isFinite(fee) || fee <= 0) {
    alert('يرجى إدخال اسم الطالب وسعر صحيح أكبر من صفر');
    return;
  }

  const course = db.courses[currentCourseIndex];
  const s = course.students[sIdx];
  const oldName = s.name;
  if ((oldName !== name || s.phone !== phone) &&
      db.dailyPayments.some(payment => payment.courseName === course.name && payment.studentName === oldName) &&
      !hasPermission('payments.manage')) return;

  s.name = name;
  s.phone = phone;
  s.fee = fee;
  db.dailyPayments.forEach(payment => {
    if (payment.courseName === course.name && payment.studentName === oldName) {
      payment.studentName = name;
      payment.phone = phone;
    }
  });

  // Also update phone/name in other courses for this student if user wishes to keep unified
  if (phone) {
    db.courses.forEach(c => {
      c.students.forEach(otherS => {
        if (otherS.name.trim() === oldName.trim() && (!otherS.phone || otherS.phone === '')) {
          otherS.phone = phone;
        }
      });
    });
  }

  saveDB();
  closeModal('modal-edit-student');
  renderCourseStudents(currentCourseIndex);
  renderStudentsDirectory();
  renderCoursesTable();
  renderProfessorsTable();
  loadDailyReport();
  alert('تم تحديث بيانات الطالب ورقم الهاتف بنجاح!');
}


/* ---------- corrections: move and merge ---------- */

function moveStudentFromModal() {
  const sIdx = Number(document.getElementById('edit-stu-idx').value);
  const targetIdx = document.getElementById('edit-stu-move').value;
  if (targetIdx === '') { alert('اختر المادة المراد النقل إليها.'); return; }
  if (!hasPermission('students.manage') || !hasPermission('attendance.manage') || !hasPermission('payments.manage')) return;
  const from = db.courses[currentCourseIndex];
  const to = db.courses[Number(targetIdx)];
  const student = from?.students[sIdx];
  if (!student || !to) return;
  if (to.students.some(x => x.name.trim() === student.name.trim() && (x.phone || '') === (student.phone || ''))) {
    alert(`يوجد طالب بنفس الاسم ورقم الهاتف في مادة "${to.name}". استخدم «دمج» بدلًا من النقل.`);
    return;
  }
  if (!confirm(`نقل الطالب "${student.name}" من "${from.name}" إلى "${to.name}" مع كل دفعاته وحضوره؟`)) return;
  db.dailyPayments.forEach(payment => {
    if (paymentBelongsTo(payment, from, student)) payment.courseName = to.name;
  });
  from.students.splice(sIdx, 1);
  to.students.push(student);
  closeModal('modal-edit-student');
  saveDB();
  refreshAllViews();
}

function mergeStudentFromModal() {
  const sIdx = Number(document.getElementById('edit-stu-idx').value);
  const targetIdx = document.getElementById('edit-stu-merge').value;
  if (targetIdx === '') { alert('اختر الطالب الذي سيتم الدمج فيه.'); return; }
  if (!hasPermission('students.manage') || !hasPermission('students.delete') ||
      !hasPermission('attendance.manage') || !hasPermission('payments.manage')) return;
  const course = db.courses[currentCourseIndex];
  const source = course?.students[sIdx];
  const target = course?.students[Number(targetIdx)];
  if (!source || !target || source === target) return;
  if (!confirm(`دمج "${source.name}" في "${target.name}"؟\nسيُجمع الرصيد (${Number(source.paid || 0)} + ${Number(target.paid || 0)}) والحضور والدفعات، ثم يُنقل "${source.name}" إلى المحذوفات.`)) return;

  target.paid = Number(target.paid || 0) + Number(source.paid || 0);
  if (!target.phone && source.phone) target.phone = source.phone;
  target.sessions = target.sessions || [];
  (source.sessions || []).forEach(session => {
    const existing = target.sessions.find(x => x.date === session.date);
    if (!existing) { target.sessions.push(session); return; }
    existing.present = Boolean(existing.present || session.present);
    if (!existing.paid50 && session.paid50) {
      existing.paid50 = true;
      existing.paid50Method = session.paid50Method || 'cash';
      if (session.paid50RecordedAt) existing.paid50RecordedAt = session.paid50RecordedAt;
    }
  });
  db.dailyPayments.forEach(payment => {
    if (paymentBelongsTo(payment, course, source)) {
      payment.studentName = target.name;
      payment.phone = target.phone || '';
      if (target.id) payment.studentId = target.id;
    }
  });
  course.students.splice(sIdx, 1);
  closeModal('modal-edit-student');
  saveDB();
  refreshAllViews();
}
