/* Owners, profit calculation and period closing. */

function setDefaultClosingDates() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const startInput = document.getElementById('closing-start-date');
  const endInput = document.getElementById('closing-end-date');
  if (!startInput.value) startInput.value = firstOfMonth;
  if (!endInput.value) endInput.value = today;
}

function addOwner(event) {
  event.preventDefault();
  const name = document.getElementById('owner-name').value.trim();
  const percentage = Number(document.getElementById('owner-percentage').value);
  const totalPercentage = db.owners.reduce((sum, owner) => sum + Number(owner.percentage || 0), 0);
  if (!name || !Number.isFinite(percentage) || percentage <= 0 || totalPercentage + percentage > 100.000001) {
    alert('أدخل اسم مالك ونسبة صحيحة. يجب ألا يتجاوز مجموع نسب الملاك 100%.');
    return;
  }

  requirePermission('closing.manage', () => {
    db.owners.push({
      id: window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      name,
      percentage
    });
    saveDB();
    document.getElementById('owner-form').reset();
    renderOwnersTable();
    renderClosings();
  });
}

function renderOwnersTable() {
  const tbody = document.getElementById('owners-table-body');
  const owners = db.owners || [];
  if (!owners.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:1.5rem; color:var(--text-muted);">أضف الملاك ونسبهم قبل إنشاء أول إقفال</td></tr>';
    return;
  }
  const totalPercentage = owners.reduce((sum, owner) => sum + Number(owner.percentage || 0), 0);
  tbody.innerHTML = owners.map((owner, index) => `
    <tr>
      <td style="font-weight:700;">${escapeHtml(owner.name)}</td>
      <td>${currentPermissions.has('closing.edit')
        ? `<input type="number" id="owner-rate-${index}" min="0.01" max="100" step="0.01" value="${Number(owner.percentage)}" aria-label="نسبة ${escapeHtml(owner.name)}">`
        : `${Number(owner.percentage).toFixed(2)}%`}</td>
      <td>
        ${currentPermissions.has('closing.edit') ? `<button class="btn btn-outline" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="renameOwner(${index})" title="تغيير اسم المالك"><i class="fa-solid fa-pen"></i></button>` : ''}
        ${currentPermissions.has('closing.edit') ? `<button class="btn btn-outline" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="updateOwnerPercentage(${index})" title="حفظ النسبة"><i class="fa-solid fa-check"></i></button>` : ''}
        ${currentPermissions.has('closing.delete') ? `<button class="btn btn-danger" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="deleteOwnerWithLock(${index})" title="حذف المالك"><i class="fa-solid fa-trash"></i></button>` : ''}
      </td>
    </tr>
  `).join('') + `
    <tr>
      <td style="font-weight:800;">إجمالي نسب الملاك</td>
      <td colspan="2" style="font-weight:800; color:${totalPercentage > 100 ? 'var(--red-fg)' : 'var(--primary-dark)'};">${totalPercentage.toFixed(2)}% — المتبقي للمركز ${(100 - totalPercentage).toFixed(2)}%</td>
    </tr>
  `;
}

function updateOwnerPercentage(index) {
  const owner = db.owners[index];
  const percentage = Number(document.getElementById(`owner-rate-${index}`).value);
  const otherOwnersPercentage = db.owners.reduce((sum, item, itemIndex) =>
    sum + (itemIndex === index ? 0 : Number(item.percentage || 0)), 0);
  if (!owner || !Number.isFinite(percentage) || percentage <= 0 || otherOwnersPercentage + percentage > 100.000001) {
    alert('يجب أن تكون نسبة المالك أكبر من صفر وألا يتجاوز مجموع النسب 100%.');
    renderOwnersTable();
    return;
  }

  requirePermission('closing.manage', () => {
    owner.percentage = percentage;
    saveDB();
    renderOwnersTable();
  });
}

function deleteOwnerWithLock(index) {
  requireDeletePermission('closing.manage', () => {
    if (!db.owners[index] || !confirm('سيبقى اسم المالك وتوزيعه محفوظين في الإقفالات السابقة. هل تريد حذف المالك من الإقفالات المستقبلية؟')) return;
    db.owners.splice(index, 1);
    saveDB();
    renderOwnersTable();
  });
}

function calculateClosing(startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) {
    throw new Error('حدد فترة صحيحة: تاريخ البداية يجب ألا يأتي بعد تاريخ النهاية.');
  }

  const courseByName = new Map(db.courses.map(course => [course.name, course]));
  let courseGross = 0;
  let instructorShare = 0;
  activePayments().forEach(payment => {
    if (!payment.date || payment.date < startDate || payment.date > endDate) return;
    const amount = Number(payment.amount || 0);
    const course = courseByName.get(payment.courseName);
    const rate = payment.instructorPercentage !== undefined
      ? Number(payment.instructorPercentage)
      : course ? getCourseInstructorPercentage(course) : 0;
    if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error('توجد دفعة كورس بمبلغ أو نسبة معيد غير صالحة. صحح البيانات قبل الإقفال.');
    }
    courseGross += amount;
    instructorShare += amount * rate / 100;
  });
  const collectedCourseCenter = roundCurrency(courseGross - instructorShare);

  let sessionIncome = 0;
  (db.courses || []).forEach(course => {
    (course.students || []).forEach(student => {
      (student.sessions || []).forEach(session => {
      if (session.date && session.date >= startDate && session.date <= endDate && session.paid50) {
          sessionIncome += 50;
        }
      });
    });
  });

  const workspaceIncome = (db.workspace || []).reduce((sum, item) =>
    item.date && item.date >= startDate && item.date <= endDate ? sum + Number(item.total || 0) : sum, 0);
  const expenses = (db.expenses || []).reduce((sum, item) =>
    item.date && item.date >= startDate && item.date <= endDate ? sum + Number(item.amount || 0) : sum, 0);
  const totalIncome = roundCurrency(collectedCourseCenter + sessionIncome + workspaceIncome);
  const netProfit = roundCurrency(totalIncome - expenses);
  const ownersPercentage = db.owners.reduce((sum, owner) => sum + Number(owner.percentage || 0), 0);
  if (ownersPercentage > 100.000001) {
    throw new Error('مجموع نسب الملاك يتجاوز 100%. صحح النسب قبل حساب الإقفال.');
  }

  const distributableProfit = Math.max(0, netProfit);
  const ownerDistributions = db.owners.map(owner => ({
    ownerId: owner.id,
    name: owner.name,
    percentage: Number(owner.percentage),
    amount: roundCurrency(distributableProfit * Number(owner.percentage) / 100)
  }));
  const totalOwnerDistribution = roundCurrency(ownerDistributions.reduce((sum, owner) => sum + owner.amount, 0));

  return {
    startDate,
    endDate,
    courseGross: roundCurrency(courseGross),
    instructorShare: roundCurrency(instructorShare),
    courseIncome: collectedCourseCenter,
    sessionIncome: roundCurrency(sessionIncome),
    workspaceIncome: roundCurrency(workspaceIncome),
    totalIncome,
    expenses: roundCurrency(expenses),
    netProfit,
    ownersPercentage: roundCurrency(ownersPercentage),
    ownerDistributions: ownerDistributions.map(owner => ({
      ...owner,
      status: owner.amount > 0 ? 'unpaid' : 'paid',
      distributionDate: ''
    })),
    retainedProfit: roundCurrency(netProfit - totalOwnerDistribution)
  };
}

function renderClosingSummary(closing) {
  const summaryRows = [
    ['حصة المركز من تحصيل الكورسات', closing.courseIncome],
    ['دخل الحصص المحصل', closing.sessionIncome],
    ['دخل الورك سبيس', closing.workspaceIncome],
    ['إجمالي دخل المركز', closing.totalIncome],
    ['المصروفات', -closing.expenses],
    ['صافي ربح / خسارة الفترة', closing.netProfit],
    ['إجمالي مستحقات الملاك', closing.ownerDistributions.reduce((sum, owner) => sum + owner.amount, 0)],
    ['الربح المحتجز للمركز', closing.retainedProfit]
  ];
  return `
    <div class="table-responsive">
      <table>
        <tbody>${summaryRows.map(([label, amount]) => `
          <tr><th>${label}</th><td style="font-weight:800;">${Number(amount).toLocaleString()} ج.م</td></tr>
        `).join('')}</tbody>
      </table>
    </div>
  `;
}

function previewClosing() {
  try {
    const result = calculateClosing(
      document.getElementById('closing-start-date').value,
      document.getElementById('closing-end-date').value
    );
    const preview = document.getElementById('closing-preview');
    preview.innerHTML = `
      ${renderClosingSummary(result)}
      <p style="font-size:0.82rem; color:var(--text-muted); margin-top:0.8rem;">
        حصة المعيد المحتسبة من التحصيلات: ${result.instructorShare.toLocaleString()} ج.م.
        هذه معاينة فقط؛ إنشاء الإقفال يحفظ لقطة ثابتة للفترة.
      </p>
    `;
    preview.style.display = 'block';
  } catch (error) {
    alert(error.message);
  }
}

function createClosingWithLock() {
  let snapshot;
  try {
    snapshot = calculateClosing(
      document.getElementById('closing-start-date').value,
      document.getElementById('closing-end-date').value
    );
  } catch (error) {
    alert(error.message);
    return;
  }
  if (!db.owners.length) {
    alert('أضف مالكاً ونسبته قبل إنشاء الإقفال.');
    return;
  }
  const overlaps = db.closings.some(closing =>
    snapshot.startDate <= closing.endDate && snapshot.endDate >= closing.startDate);
  if (overlaps) {
    alert('تتداخل هذه الفترة مع إقفال محفوظ. اختر فترة أخرى لتجنب احتساب الإيرادات أو المصروفات مرتين.');
    return;
  }

  requirePermission('closing.manage', () => {
    const now = new Date();
    snapshot.id = window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    snapshot.createdAt = now.toISOString();
    snapshot.status = 'open';
    snapshot.closedAt = '';
    db.closings.push(snapshot);
    saveDB();
    document.getElementById('closing-preview').style.display = 'none';
    renderClosings();
  });
}

function markOwnerDistributionPaid(closingIndex, ownerIndex) {
  const closing = db.closings[closingIndex];
  const distribution = closing?.ownerDistributions[ownerIndex];
  if (!closing || closing.status !== 'open' || !distribution || distribution.status === 'paid') return;
  const dateInput = document.getElementById(`distribution-date-${closingIndex}-${ownerIndex}`);
  const date = dateInput.value;
  if (!date) {
    alert('حدد تاريخ توزيع حصة المالك أولاً.');
    return;
  }

  requirePermission('closing.manage', () => {
    distribution.status = 'paid';
    distribution.distributionDate = date;
    saveDB();
    renderClosings();
  });
}

function closeFinancialPeriodWithLock(closingIndex) {
  const closing = db.closings[closingIndex];
  if (!closing || closing.status !== 'open') return;
  if (closing.ownerDistributions.some(distribution => distribution.status !== 'paid')) {
    alert('سجّل توزيع جميع حصص الملاك قبل إقفال الفترة.');
    return;
  }
  requirePermission('closing.manage', () => {
    closing.status = 'closed';
    closing.closedAt = new Date().toISOString();
    saveDB();
    renderClosings();
  });
}

function renderClosings() {
  const container = document.getElementById('closings-list');
  const closings = db.closings || [];
  if (!closings.length) {
    container.innerHTML = '<p style="text-align:center; padding:1.5rem; color:var(--text-muted);">لا توجد إقفالات محفوظة. اختر فترة وأضف الملاك لإنشاء أول إقفال.</p>';
    return;
  }

  container.innerHTML = closings.slice().reverse().map((closing, reverseIndex) => {
    const closingIndex = closings.length - 1 - reverseIndex;
    const closed = closing.status === 'closed';
    const distributions = closing.ownerDistributions.map((owner, ownerIndex) => `
      <tr>
        <td style="font-weight:700;">${escapeHtml(owner.name)}</td>
        <td>${Number(owner.percentage).toFixed(2)}%</td>
        <td>${Number(owner.amount).toLocaleString()} ج.م</td>
        <td>
          ${owner.status === 'paid'
            ? `<span class="badge badge-success">تم التوزيع ${owner.distributionDate ? `في ${escapeHtml(owner.distributionDate)}` : ''}</span>${!closed && currentPermissions.has('closing.edit') ? ` <button class="btn btn-outline" style="padding:0.2rem 0.5rem; font-size:0.75rem;" onclick="undoOwnerDistribution(${closingIndex}, ${ownerIndex})" title="التراجع عن تسجيل التوزيع"><i class="fa-solid fa-rotate-left"></i> تراجع</button>` : ''}`
            : currentPermissions.has('closing.edit')
              ? `<input type="date" id="distribution-date-${closingIndex}-${ownerIndex}" aria-label="تاريخ توزيع حصة ${escapeHtml(owner.name)}">
                 <button class="btn btn-success" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="markOwnerDistributionPaid(${closingIndex}, ${ownerIndex})">تسجيل التوزيع</button>`
              : '<span class="badge badge-warning">لم يتم التوزيع</span>'}
        </td>
      </tr>
    `).join('');

    return `
      <article class="box" style="border:1px solid var(--border);">
        <div class="box-header">
          <div>
            <div class="box-title">الفترة: ${escapeHtml(closing.startDate)} — ${escapeHtml(closing.endDate)}</div>
            <span class="badge ${closed ? 'badge-success' : 'badge-warning'}">${closed ? `مغلق بتاريخ ${escapeHtml(closing.closedAt.slice(0, 10))}` : 'مفتوح - بانتظار التوزيع والإقفال'}</span>
          </div>
          <div style="display:flex; gap:.5rem; flex-wrap:wrap;">
            ${closed && currentPermissions.has('closing.edit') ? `<button class="btn btn-outline" onclick="reopenClosing(${closingIndex})"><i class="fa-solid fa-lock-open"></i> إعادة فتح الإقفال</button>` : ''}
            ${currentPermissions.has('closing.delete') ? `<button class="btn btn-danger" onclick="cancelClosing(${closingIndex})"><i class="fa-solid fa-ban"></i> إلغاء هذا الإقفال</button>` : ''}
          </div>
        </div>
        ${renderClosingSummary(closing)}
        <h4 style="margin:1rem 0 0.5rem;">توزيعات الملاك</h4>
        <div class="table-responsive">
          <table>
            <thead><tr><th>المالك</th><th>النسبة</th><th>الحصة</th><th>تاريخ وحالة التوزيع</th></tr></thead>
            <tbody>${distributions || '<tr><td colspan="4">لا توجد حصص ملاك في هذا الإقفال</td></tr>'}</tbody>
          </table>
        </div>
        ${closed || !currentPermissions.has('closing.edit') ? '' : `<div style="text-align:left; margin-top:1rem;"><button class="btn btn-primary" onclick="closeFinancialPeriodWithLock(${closingIndex})"><i class="fa-solid fa-lock"></i> اعتماد وإقفال الفترة</button></div>`}
      </article>
    `;
  }).join('');
}


/* ---------- corrections ---------- */

function renameOwner(index) {
  const owner = db.owners[index];
  if (!owner || !hasPermission('closing.edit')) return;
  const input = prompt(`الاسم الجديد للمالك "${owner.name}":`, owner.name);
  if (input === null) return;
  const name = input.trim();
  if (!name || name === owner.name) return;
  if (db.owners.some((item, i) => i !== index && item.name.trim().toLowerCase() === name.toLowerCase())) {
    alert('يوجد مالك بنفس الاسم بالفعل.');
    return;
  }
  owner.name = name;
  saveDB();
  renderOwnersTable();
}

function undoOwnerDistribution(closingIndex, ownerIndex) {
  const closing = db.closings[closingIndex];
  const distribution = closing?.ownerDistributions[ownerIndex];
  if (!closing || closing.status !== 'open' || !distribution || distribution.status !== 'paid') return;
  if (!hasPermission('closing.edit') || !confirm(`التراجع عن تسجيل توزيع حصة ${distribution.name}؟`)) return;
  distribution.status = 'unpaid';
  delete distribution.distributionDate;
  saveDB();
  renderClosings();
}

function reopenClosing(closingIndex) {
  const closing = db.closings[closingIndex];
  if (!closing || closing.status !== 'closed' || !hasPermission('closing.edit')) return;
  if (!confirm(`إعادة فتح إقفال الفترة ${closing.startDate} — ${closing.endDate}؟\nيمكنك بعدها التراجع عن توزيع أي حصة ثم إقفاله من جديد.`)) return;
  closing.status = 'open';
  delete closing.closedAt;
  saveDB();
  renderClosings();
}

function cancelClosing(closingIndex) {
  const closing = db.closings[closingIndex];
  if (!closing || !hasPermission('closing.delete')) return;
  if (!confirm(`إلغاء إقفال الفترة ${closing.startDate} — ${closing.endDate}؟\nستصبح الفترة متاحة لإنشاء إقفال جديد، ويبقى هذا الإقفال في صفحة المحذوفات ويمكن استرجاعه.`)) return;
  db.closings.splice(closingIndex, 1);
  saveDB();
  renderClosings();
}
