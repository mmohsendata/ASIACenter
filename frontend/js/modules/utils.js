/* Small shared helpers: HTML escaping, modal control, currency rounding. */

function roundCurrency(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

// Modal Helpers
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

/* ---- Shared helpers for data corrections ---- */

/** Payments that count towards income (cancelled ones stay on record but are ignored). */
function activePayments() {
  return (db.dailyPayments || []).filter(payment => !payment.cancelled);
}

/** The closing that already covers `date`, if any (corrections there change closed figures). */
function closingCovering(date) {
  return (db.closings || []).find(closing => date && date >= closing.startDate && date <= closing.endDate) || null;
}

function confirmClosedPeriod(date) {
  const closing = closingCovering(date);
  if (!closing) return true;
  return confirm(`هذا التاريخ يقع ضمن فترة تم إقفالها (${closing.startDate} — ${closing.endDate}).\nالتعديل سيغيّر الأرقام الحالية لكن لن يغيّر الإقفال المحفوظ. هل تريد المتابعة؟`);
}

function confirmUnusualDate(date) {
  if (!date) return true;
  const limit = new Date();
  limit.setDate(limit.getDate() + 1);
  const today = limit.toISOString().slice(0, 10);
  return date <= today || confirm(`التاريخ ${date} في المستقبل. هل أنت متأكد؟`);
}

/** Re-draw every view that depends on money or students after a correction. */
function refreshAllViews() {
  const run = fn => { try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { console.error(fn, e); } };
  ['renderCoursesTable', 'renderProfessorsTable', 'renderStudentsDirectory', 'loadDailyReport',
   'renderPaymentHistory', 'renderExpensesTable', 'renderOwnersTable', 'renderClosings'].forEach(run);
  if (typeof currentCourseIndex !== 'undefined' && currentCourseIndex !== null && db.courses[currentCourseIndex]) {
    try { renderCourseStudents(currentCourseIndex); } catch (e) { console.error(e); }
  }
}

function paymentBelongsTo(payment, course, student) {
  if (payment.studentId && student.id) return payment.studentId === student.id && payment.courseName === course.name;
  return payment.courseName === course.name && payment.studentName === student.name &&
    (!payment.phone || !student.phone || payment.phone === student.phone);
}

function findPaymentStudent(payment) {
  const course = (db.courses || []).find(c => c.name === payment.courseName);
  if (!course) return null;
  const matches = (course.students || []).filter(s => paymentBelongsTo(payment, course, s));
  return matches.length ? { course, student: matches[0] } : null;
}
