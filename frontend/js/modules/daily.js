/* Daily income report and course-fee helpers. */

// Set Today Date helper
function setTodayDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth()+1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  document.getElementById('filter-date').value = todayStr;
  loadDailyReport();
}

function getCourseInstructorPercentage(course) {
  if (course.instructorPercentage !== undefined && Number.isFinite(Number(course.instructorPercentage))) {
    return Number(course.instructorPercentage);
  }

  const fee = Number(course.fee || course.students[0]?.fee || 2200);
  return getDefaultCourseInstructorPercentage(fee);
}

function getDefaultCourseInstructorPercentage(fee) {
  fee = Number(fee);
  const centerShare = fee >= 2500 ? 500 : fee <= 2200 ? 400 : Math.round(fee * (400 / 2200));
  return fee > 0 ? ((fee - centerShare) / fee) * 100 : 0;
}

function updateNewCourseInstructorPercentage() {
  const feeType = document.getElementById('new-course-fee-type').value;
  const fee = feeType === 'custom'
    ? Number(document.getElementById('custom-course-fee').value)
    : Number(feeType);
  document.getElementById('new-course-instructor-percentage').value =
    getDefaultCourseInstructorPercentage(fee).toFixed(2);
}

// ================= DAILY REPORT LOGIC =================
function loadDailyReport() {
  const chosenDate = document.getElementById('filter-date').value || '2026-10-15';
  let totalSessionMoney = 0;
  let totalSessionCashMoney = 0;
  let totalSessionTransferMoney = 0;
  let totalCourseMoney = 0;
  let totalWSMoney = 0;
  let attendanceList = [];

  // 1. Workspace entries on that date
  db.workspace.forEach(w => {
    if (w.date === chosenDate) {
      totalWSMoney += parseFloat(w.total || 0);
      attendanceList.push({
        name: w.name,
        phone: w.phone || '-',
        type: 'ورك سبيس',
        status: 'جلسة عمل',
        amount: parseFloat(w.total || 0)
      });
    }
  });

  // 2. Course session attendances and 50 EGP payments on that date
  db.courses.forEach(c => {
    c.students.forEach(s => {
      if (s.sessions) {
        s.sessions.forEach(sess => {
          if (sess.date === chosenDate || (!sess.date && chosenDate === '2026-10-15' && sess.present)) {
            const paid50 = sess.paid50 ? 50 : 0;
            if (paid50 > 0) {
              totalSessionMoney += paid50;
              if (sess.paid50Method === 'transfer') totalSessionTransferMoney += paid50;
              else totalSessionCashMoney += paid50;
            }
            attendanceList.push({
              name: s.name,
              phone: s.phone || '-',
              type: c.name,
              status: sess.paid50
                ? `حضر ودفع 50ج ${sess.paid50Method === 'transfer' ? 'بالتحويل' : 'نقداً'}`
                : 'حاضر فقط',
              amount: paid50
            });
          }
        });
      }
    });
  });

  // 3. Course installments recorded
  if (db.dailyPayments) {
    db.dailyPayments.forEach(p => {
      if (!p.cancelled && p.date === chosenDate) {
        totalCourseMoney += parseFloat(p.amount);
        attendanceList.push({
          name: p.studentName,
          phone: p.phone || '-',
          type: p.courseName,
          status: 'دفعة اشتراك كورس',
          amount: parseFloat(p.amount)
        });
      }
    });
  }

  const grandTotal = totalSessionMoney + totalCourseMoney + totalWSMoney;
  document.getElementById('daily-total-income').innerText = grandTotal.toLocaleString() + ' ج.م';
  document.getElementById('daily-session-income').innerText = totalSessionMoney.toLocaleString() + ' ج.م';
  document.getElementById('daily-session-cash-income').innerText = totalSessionCashMoney.toLocaleString() + ' ج.م';
  document.getElementById('daily-session-transfer-income').innerText = totalSessionTransferMoney.toLocaleString() + ' ج.م';
  document.getElementById('daily-course-income').innerText = totalCourseMoney.toLocaleString() + ' ج.م';
  document.getElementById('daily-ws-income').innerText = totalWSMoney.toLocaleString() + ' ج.م';
  document.getElementById('daily-students-count').innerText = attendanceList.length + ' عملية / حضور';

  const tbody = document.getElementById('daily-table-body');
  if (attendanceList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 2rem; color:var(--text-muted);">لا توجد سجلات حضور أو دفع مسجلة في تاريخ ${chosenDate}</td></tr>`;
  } else {
    tbody.innerHTML = attendanceList.map(item => `
      <tr>
        <td style="font-weight: 700;">${item.name}</td>
        <td>${item.phone}</td>
        <td><span class="badge badge-primary">${item.type}</span></td>
        <td>${item.status}</td>
        <td style="font-weight: 700; color: var(--green-fg);">${item.amount} ج.م</td>
      </tr>
    `).join('');
  }
}
