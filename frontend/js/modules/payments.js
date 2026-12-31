/* Payment history page. */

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

  (db.dailyPayments || []).forEach(payment => {
    records.push({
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
  (db.courses || []).forEach(course => {
    (course.students || []).forEach(student => {
      (student.sessions || []).forEach(session => {
        if (!session.paid50) return;
        records.push({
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

  document.getElementById('payment-history-count').textContent = `${filtered.length} دفعة`;
  document.getElementById('payment-history-total').textContent =
    `${filtered.reduce((total, record) => total + record.amount, 0).toLocaleString()} ج.م`;
  const tbody = document.getElementById('payment-history-body');
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td class="payment-history-empty" colspan="8">لا توجد مدفوعات مطابقة للفلاتر المحددة.</td></tr>';
    return;
  }
  tbody.innerHTML = filtered.map(record => {
    let time = 'غير مسجل';
    if (record.recordedAt) {
      const timestamp = new Date(record.recordedAt);
      if (!Number.isNaN(timestamp.getTime())) {
        time = timestamp.toLocaleTimeString('ar-EG', {
          timeZone: 'Africa/Cairo',
          hour: '2-digit',
          minute: '2-digit'
        });
      }
    }
    const paymentMethod = record.method === 'transfer' ? 'تحويل' : 'نقداً';
    return `
      <tr>
        <td>${escapeHtml(record.date || '—')}</td>
        <td>${time}</td>
        <td><strong>${escapeHtml(record.studentName)}</strong></td>
        <td>${escapeHtml(record.phone || '—')}</td>
        <td>${escapeHtml(record.courseName)}</td>
        <td>${escapeHtml(record.type)}</td>
        <td><span class="badge ${record.method === 'transfer' ? 'badge-primary' : 'badge-success'}">${paymentMethod}</span></td>
        <td class="payment-history-amount">${record.amount.toLocaleString()} ج.م</td>
      </tr>`;
  }).join('');
}
