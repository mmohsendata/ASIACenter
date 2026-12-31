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
