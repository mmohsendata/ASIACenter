/* Instructor accounts. */

// ================= PROFESSORS & SHARE LOGIC =================
function renderProfessorsTable() {
  const tbody = document.getElementById('professors-table-body');
  let html = '';

  db.courses.forEach(c => {
    const studentCount = c.students.length;
    const defaultFee = c.fee || c.students[0]?.fee || 2200;
    const instructorPercentage = getCourseInstructorPercentage(c);
    
    let totalTarget = 0;
    let totalActualPaid = 0;
    let centerShare = 0;
    let profShare = 0;

    c.students.forEach(s => {
      const fee = s.fee || defaultFee;
      totalTarget += fee;
      totalActualPaid += (s.paid || 0);
      const instructorAmount = roundCurrency(fee * instructorPercentage / 100);
      profShare += instructorAmount;
      centerShare += fee - instructorAmount;
    });
    centerShare = roundCurrency(centerShare);
    profShare = roundCurrency(profShare);

    html += `
      <tr>
        <td style="font-weight: 800;">${c.name}</td>
        <td>${c.professor || '-'}</td>
        <td>${defaultFee} ج.م</td>
        <td>${instructorPercentage.toFixed(2)}%</td>
        <td><span class="badge badge-primary">${studentCount} طالب</span></td>
        <td style="font-weight: 700;">${totalTarget.toLocaleString()} ج.م</td>
        <td style="color: var(--green-fg); font-weight: 700;">${totalActualPaid.toLocaleString()} ج.م</td>
        <td style="color: var(--blue-fg); font-weight: 800;">${centerShare.toLocaleString()} ج.م</td>
        <td style="color: var(--amber-fg); font-weight: 800;">${profShare.toLocaleString()} ج.م</td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}
