/* Payment history page: view, correct (edit / cancel) and reconcile payments. */

let paymentHistoryView = [];
let editingPaymentRecord = null;

function renderPaymentHistory() {
  const courseFilter = document.getElementById('payment-history-course');
  const selectedCourse = courseFilter.value;
  const courses = [...new Set((db.courses || []).map(course => course.name).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ar'));
  courseFilter.innerHTML = '<option value="">كل المواد</option>' +
    courses.map(course => `<option value="${escapeHtml(course)}">${escapeHtml(course)}</option>`).join('');
  courseFilter.value = courses.includes(selectedCourse) ? selectedCourse : '';

  const search = document.getElementById('payment-history-search').value.trim().toLocaleLowerCase();
  const dateFrom = document.getElementById('payment-history-from').value;
  const dateTo = document.getElementById('payment-history-to').value;
  const method = document.getElementById('payment-history-method').value;
  const records = [];

  (db.dailyPayments || []).forEach((payment, paymentIndex) => {
    records.push({
      kind: 'course', paymentIndex, cancelled: Boolean(payment.cancelled),
      cancelReason: payment.cancelReason || '', note: payment.note || '',
      date: payment.date || '',
      recordedAt: payment.recordedAt || '',
      studentName: payment.studentName || '',
      phone: payment.phone || '',
      courseName: payment.courseName || '',
      type: 'دفعة كورس',
      amount: Number(payment.amount || 0),
      method: payment.paymentMethod || 'cash'
    });
  });
  (db.courses || []).forEach((course, courseIndex) => {
    (course.students || []).forEach((student, studentIndex) => {
      (student.sessions || []).forEach(session => {
        if (!session.paid50) return;
        records.push({
          kind: 'session', courseIndex, studentIndex, sessionDate: session.date,
          date: session.date || '',
          recordedAt: session.paid50RecordedAt || '',
          studentName: student.name || '',
          phone: student.phone || '',
          courseName: course.name || '',
          type: 'رسوم حصة',
          amount: 50,
          method: session.paid50Method || 'cash'
        });
      });
    });
  });

  const filtered = records.filter(record => {
    if (dateFrom && (!record.date || record.date < dateFrom)) return false;
    if (dateTo && (!record.date || record.date > dateTo)) return false;
    if (courseFilter.value && record.courseName !== courseFilter.value) return false;
    if (method && record.method !== method) return false;
    const searchable = `${record.studentName} ${record.phone} ${record.courseName}`.toLocaleLowerCase();
    return !search || searchable.includes(search);
  }).sort((a, b) => {
    const dateOrder = b.date.localeCompare(a.date);
    if (dateOrder) return dateOrder;
    return (b.recordedAt || '').localeCompare(a.recordedAt || '');
  });

  paymentHistoryView = filtered;
  const counted = filtered.filter(record => !record.cancelled);
  document.getElementById('payment-history-count').textContent =
    `${counted.length} دفعة` + (counted.length !== filtered.length ? ` (+${filtered.length - counted.length} ملغاة)` : '');
  document.getElementById('payment-history-total').textContent =
    `${counted.reduce((total, record) => total + record.amount, 0).toLocaleString()} ج.م`;
  renderBalanceCheck();
  const tbody = document.getElementById('payment-history-body');
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td class="payment-history-empty" colspan="9">لا توجد مدفوعات مطابقة للفلاتر المحددة.</td></tr>';
    return;
  }
  tbody.innerHTML = filtered.map((record, viewIndex) => {
    let time = 'غير مسجل';
    if (record.recordedAt) {
      const timestamp = new Date(record.recordedAt);
      if (!Number.isNaN(timestamp.getTime())) {
        time = timestamp.toLocaleTimeString('ar-EG-u-nu-latn', {
          timeZone: 'Africa/Cairo',
          hour: '2-digit',
          minute: '2-digit'
        });
      }
    }
    const paymentMethod = record.method === 'transfer' ? 'تحويل' : 'نقداً';
    const canFix = currentPermissions.has('payments.edit') &&
      (record.kind === 'course' || currentPermissions.has('attendance.edit'));
    const actions = !canFix ? '' : record.cancelled
      ? `<button class="btn btn-outline" style="padding:.25rem .6rem;font-size:.8rem;" onclick="reactivatePayment(${viewIndex})"><i class="fa-solid fa-rotate-left"></i> إعادة تفعيل</button>`
      : `<button class="btn btn-outline" style="padding:.25rem .6rem;font-size:.8rem;" onclick="openEditPayment(${viewIndex})"><i class="fa-solid fa-pen"></i> تعديل</button>
         <button class="btn btn-danger" style="padding:.25rem .6rem;font-size:.8rem;" onclick="cancelPayment(${viewIndex})"><i class="fa-solid fa-ban"></i> إلغاء</button>`;
    const dim = record.cancelled ? 'opacity:.55;text-decoration:line-through;' : '';
    return `
      <tr style="${dim}">
        <td>${escapeHtml(record.date || '—')}</td>
        <td>${time}</td>
        <td><strong>${escapeHtml(record.studentName)}</strong></td>
        <td>${escapeHtml(record.phone || '—')}</td>
        <td>${escapeHtml(record.courseName)}</td>
        <td>${escapeHtml(record.type)}</td>
        <td><span class="badge ${record.method === 'transfer' ? 'badge-primary' : 'badge-success'}">${paymentMethod}</span></td>
        <td class="payment-history-amount">${record.amount.toLocaleString()} ج.م</td>
        <td style="text-decoration:none;white-space:nowrap;">${record.cancelled
          ? `<span class="badge badge-danger" title="${escapeHtml(record.cancelReason)}">ملغاة</span> `
          : ''}${actions}</td>
      </tr>`;
  }).join('');
}


/* ---------- corrections ---------- */

function refreshAfterPaymentFix() {
  saveDB();
  refreshAllViews();
}

function openEditPayment(viewIndex) {
  const record = paymentHistoryView[viewIndex];
  if (!record || !hasPermission('payments.edit')) return;
  editingPaymentRecord = record;
  const isCourse = record.kind === 'course';
  document.getElementById('edit-payment-info').textContent =
    `${record.studentName} — ${record.courseName} (${record.type})`;
  document.getElementById('edit-payment-amount-group').style.display = isCourse ? '' : 'none';
  document.getElementById('edit-payment-date-group').style.display = isCourse ? '' : 'none';
  document.getElementById('edit-payment-note-group').style.display = isCourse ? '' : 'none';
  document.getElementById('edit-payment-amount').value = record.amount;
  document.getElementById('edit-payment-date').value = record.date;
  document.getElementById('edit-payment-method').value = record.method;
  document.getElementById('edit-payment-note').value = record.note || '';
  document.getElementById('modal-edit-payment').classList.add('open');
}

function savePaymentEdit() {
  const record = editingPaymentRecord;
  if (!record || !hasPermission('payments.edit')) return;
  const method = document.getElementById('edit-payment-method').value;
  if (method !== 'cash' && method !== 'transfer') { alert('طريقة الدفع غير صحيحة'); return; }

  if (record.kind === 'session') {
    if (!hasPermission('attendance.edit')) return;
    if (!confirmClosedPeriod(record.sessionDate)) return;
    const session = db.courses[record.courseIndex]?.students[record.studentIndex]?.sessions.find(x => x.date === record.sessionDate);
    if (!session) { alert('تعذر العثور على الحصة.'); return; }
    session.paid50Method = method;
  } else {
    const payment = db.dailyPayments[record.paymentIndex];
    const amount = Number(document.getElementById('edit-payment-amount').value);
    const date = document.getElementById('edit-payment-date').value;
    if (!payment || !Number.isFinite(amount) || amount <= 0 || !date) {
      alert('يرجى إدخال مبلغ صحيح أكبر من صفر وتاريخ.');
      return;
    }
    if (!confirmUnusualDate(date) || !confirmClosedPeriod(payment.date) || !confirmClosedPeriod(date)) return;
    const owner = findPaymentStudent(payment);
    if (!owner && !confirm('لم يتم العثور على الطالب صاحب هذه الدفعة (ربما تغيّر اسمه أو حُذف). سيتم تعديل الدفعة فقط دون تغيير رصيد أي طالب. متابعة؟')) return;
    if (owner) owner.student.paid = Math.max(0, Number(owner.student.paid || 0) + amount - Number(payment.amount || 0));
    payment.amount = amount;
    payment.date = date;
    payment.paymentMethod = method;
    payment.note = document.getElementById('edit-payment-note').value.trim();
  }
  closeModal('modal-edit-payment');
  editingPaymentRecord = null;
  refreshAfterPaymentFix();
}

function cancelPayment(viewIndex) {
  const record = paymentHistoryView[viewIndex];
  if (!record || !hasPermission('payments.edit')) return;
  if (!confirmClosedPeriod(record.date)) return;
  const reason = prompt(`إلغاء دفعة ${record.amount.toLocaleString()} ج.م للطالب ${record.studentName}.\nاكتب سبب الإلغاء (اختياري):`);
  if (reason === null) return;
  if (record.kind === 'session') {
    if (!hasPermission('attendance.edit')) return;
    const session = db.courses[record.courseIndex]?.students[record.studentIndex]?.sessions.find(x => x.date === record.sessionDate);
    if (!session) return;
    session.paid50 = false;
    delete session.paid50Method;
    delete session.paid50RecordedAt;
  } else {
    const payment = db.dailyPayments[record.paymentIndex];
    if (!payment || payment.cancelled) return;
    const owner = findPaymentStudent(payment);
    if (owner) owner.student.paid = Math.max(0, Number(owner.student.paid || 0) - Number(payment.amount || 0));
    payment.cancelled = true;
    payment.cancelledAt = new Date().toISOString();
    payment.cancelReason = reason.trim();
  }
  refreshAfterPaymentFix();
}

function reactivatePayment(viewIndex) {
  const record = paymentHistoryView[viewIndex];
  if (!record || record.kind !== 'course' || !hasPermission('payments.edit')) return;
  const payment = db.dailyPayments[record.paymentIndex];
  if (!payment || !payment.cancelled || !confirm('إعادة تفعيل هذه الدفعة؟ سيُضاف مبلغها إلى رصيد الطالب مرة أخرى.')) return;
  if (!confirmClosedPeriod(payment.date)) return;
  const owner = findPaymentStudent(payment);
  if (owner) owner.student.paid = Number(owner.student.paid || 0) + Number(payment.amount || 0);
  delete payment.cancelled;
  delete payment.cancelledAt;
  delete payment.cancelReason;
  refreshAfterPaymentFix();
}

/* ---------- balance check: does each student's "paid" equal the sum of their payments? ---------- */

function computeBalanceMismatches() {
  const mismatches = [];
  (db.courses || []).forEach((course, courseIndex) => {
    (course.students || []).forEach((student, studentIndex) => {
      const recorded = activePayments()
        .filter(payment => paymentBelongsTo(payment, course, student))
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const paid = Number(student.paid || 0);
      if (Math.abs(paid - recorded) > 0.009) mismatches.push({ course, student, courseIndex, studentIndex, paid, recorded });
    });
  });
  return mismatches;
}

function renderBalanceCheck() {
  const box = document.getElementById('balance-check-body');
  if (!box) return;
  const mismatches = computeBalanceMismatches();
  document.getElementById('balance-check-count').textContent = mismatches.length ? `${mismatches.length} طالب` : 'سليم ✔';
  document.getElementById('balance-check-count').className = `badge ${mismatches.length ? 'badge-warning' : 'badge-success'}`;
  if (!mismatches.length) {
    box.innerHTML = '<tr><td colspan="6" class="admin-empty-state">رصيد كل طالب يطابق مجموع دفعاته المسجلة.</td></tr>';
    return;
  }
  const canFix = currentPermissions.has('payments.edit');
  box.innerHTML = mismatches.map(item => `
    <tr>
      <td><strong>${escapeHtml(item.student.name)}</strong></td>
      <td>${escapeHtml(item.course.name)}</td>
      <td>${item.paid.toLocaleString()} ج.م</td>
      <td>${item.recorded.toLocaleString()} ج.م</td>
      <td style="color:var(--red-fg);font-weight:800;">${(item.paid - item.recorded).toLocaleString()} ج.م</td>
      <td>${canFix ? `<button class="btn btn-outline" style="padding:.25rem .6rem;font-size:.8rem;" onclick="fixStudentBalance(${item.courseIndex}, ${item.studentIndex})">ضبط الرصيد على مجموع الدفعات</button>` : ''}</td>
    </tr>`).join('');
}

function fixStudentBalance(courseIndex, studentIndex) {
  if (!hasPermission('payments.edit')) return;
  const course = db.courses[courseIndex];
  const student = course?.students[studentIndex];
  if (!student) return;
  const item = computeBalanceMismatches().find(x => x.course === course && x.student === student);
  if (!item) return;
  if (!confirm(`سيتغير رصيد ${student.name} من ${item.paid.toLocaleString()} إلى ${item.recorded.toLocaleString()} ج.م (مجموع الدفعات المسجلة).\nإذا كان الرصيد الحالي هو الصحيح، أضف الدفعة الناقصة بدل ذلك. متابعة؟`)) return;
  student.paid = item.recorded;
  refreshAfterPaymentFix();
}
