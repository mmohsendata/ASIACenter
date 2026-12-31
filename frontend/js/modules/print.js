/* Course sheet print and WhatsApp share. */

function openPrintCourseSheet() {
  if (currentCourseIndex === null) return;
  const course = db.courses[currentCourseIndex];
  document.getElementById('print-sheet-title').innerText = 'كشف حساب مادة: ' + course.name;
  
  const now = new Date();
  document.getElementById('print-sheet-date').innerText = now.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
  document.getElementById('print-sheet-count').innerText = course.students.length;

  let totalFee = 0;
  let totalPaid = 0;
  let totalRem = 0;
  let completedCount = 0;

  const tbody = document.getElementById('print-sheet-tbody');
  tbody.innerHTML = course.students.map((s, idx) => {
    const fee = s.fee || course.fee || 2200;
    const paid = s.paid || 0;
    const rem = fee - paid;
    totalFee += fee;
    totalPaid += paid;
    totalRem += rem;

    const isDone = rem <= 0;
    if (isDone) completedCount++;

    return `
      <tr>
        <td style="padding: 7px; border: 1px solid #cbd5e1; text-align: center;">${idx + 1}</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1; font-weight: bold;">${s.name}</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1; direction: ltr; text-align: right;">${s.phone || '<span style="color:#94a3b8;">-</span>'}</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1;">${fee} ج.م</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1; color: #16a34a; font-weight: bold;">${paid} ج.م</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1; color: ${rem > 0 ? '#dc2626' : '#16a34a'}; font-weight: bold;">${rem} ج.م</td>
        <td style="padding: 7px; border: 1px solid #cbd5e1; text-align: center;">
          ${isDone ? '<span style="color: #16a34a; font-weight: bold;">خالص ✔</span>' : `<span style="color: #dc2626; font-weight: bold;">باقي ${rem}</span>`}
        </td>
      </tr>
    `;
  }).join('');

  document.getElementById('print-total-fee').innerText = totalFee.toLocaleString() + ' ج.م';
  document.getElementById('print-total-paid').innerText = totalPaid.toLocaleString() + ' ج.م';
  document.getElementById('print-total-rem').innerText = totalRem.toLocaleString() + ' ج.م';
  document.getElementById('print-total-status').innerText = `${completedCount} من ${course.students.length} خالص`;

  document.getElementById('modal-print-course').classList.add('open');
}

function shareCourseSheetWhatsApp() {
  if (currentCourseIndex === null) return;
  const course = db.courses[currentCourseIndex];
  
  let text = `📋 *كشف حساب مادة: ${course.name}*\n`;
  text += `🏛️ *سنتر آسيا - ASIA CENTER*\n`;
  text += `📅 التاريخ: ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}\n`;
  text += `👥 عدد الطلاب: ${course.students.length}\n`;
  text += `------------------------------------\n`;

  let totalPaid = 0;
  let totalRem = 0;

  course.students.forEach((s, idx) => {
    const fee = s.fee || course.fee || 2200;
    const paid = s.paid || 0;
    const rem = fee - paid;
    totalPaid += paid;
    totalRem += rem;

    text += `${idx + 1}. *${s.name}*\n`;
    text += `   📱 موبايل: ${s.phone || 'غير مسجل'}\n`;
    text += `   💰 دفع: ${paid} ج.م | باقي: ${rem} ج.م | الحالة: ${rem <= 0 ? 'خالص ✔' : 'متبقي عليه ❌'}\n`;
  });

  text += `------------------------------------\n`;
  text += `💵 *إجمالي المحصل:* ${totalPaid.toLocaleString()} ج.م\n`;
  text += `⏳ *إجمالي المتبقي:* ${totalRem.toLocaleString()} ج.م\n`;

  const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank');
}
