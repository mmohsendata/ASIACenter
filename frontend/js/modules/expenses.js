/* Expenses. */

let editingExpenseIndex = null;

function setExpenseEditMode(index) {
  editingExpenseIndex = index;
  const editing = index !== null;
  document.getElementById('expense-submit').innerHTML = editing
    ? '<i class="fa-solid fa-check"></i> حفظ التعديل' : '<i class="fa-solid fa-plus"></i> حفظ المصروف';
  document.getElementById('expense-cancel-edit').hidden = !editing;
}

function editExpense(index) {
  const expense = db.expenses[index];
  if (!expense || !hasPermission('expenses.edit')) return;
  document.getElementById('expense-date').value = expense.date || '';
  document.getElementById('expense-name').value = expense.name || '';
  document.getElementById('expense-amount').value = expense.amount;
  renderExpenseCategorySelect(expense.type || '');
  setExpenseEditMode(index);
  document.getElementById('expense-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('expense-name').focus();
}

function cancelExpenseEdit() {
  document.getElementById('expense-form').reset();
  setExpenseEditMode(null);
}

function saveExpense(event) {
  event.preventDefault();
  if (!hasPermission('expenses.manage')) return;
  const date = document.getElementById('expense-date').value;
  const name = document.getElementById('expense-name').value.trim();
  const amount = Number(document.getElementById('expense-amount').value);
  const type = document.getElementById('expense-type').value;

  if (!(db.expenseCategories || []).includes(type)) {
    alert('اختر تصنيفًا من القائمة. يمكنك إضافة تصنيف جديد من «إدارة التصنيفات».');
    return;
  }
  if (!date || !name || !type || !Number.isFinite(amount) || amount <= 0) {
    alert('يرجى إدخال التاريخ واسم المصروف والنوع ومبلغ صحيح أكبر من صفر');
    return;
  }

  if (!confirmUnusualDate(date)) return;
  if (editingExpenseIndex !== null && db.expenses[editingExpenseIndex]) {
    const expense = db.expenses[editingExpenseIndex];
    if (!confirmClosedPeriod(expense.date) || (date !== expense.date && !confirmClosedPeriod(date))) return;
    Object.assign(expense, { date, name, amount, type });
    setExpenseEditMode(null);
  } else {
    if (!confirmClosedPeriod(date)) return;
    db.expenses.push({ date, name, amount, type });
  }
  saveDB();
  document.getElementById('expense-form').reset();
  document.getElementById('expense-date').value = date;
  renderExpensesTable();
}

function renderExpensesTable() {
  const tbody = document.getElementById('expenses-table-body');
  renderExpenseCategorySelect();
  const category = document.getElementById('expense-filter-category').value;
  const from = document.getElementById('expense-filter-from').value;
  const to = document.getElementById('expense-filter-to').value;
  const inScope = expense => (!from || (expense.date || '') >= from) && (!to || (expense.date || '') <= to);
  renderExpenseCategorySummary(db.expenses.filter(inScope));
  const expenses = (db.expenses || []).map(expense =>
    inScope(expense) && (!category || expense.type === category) ? expense : null);
  const total = expenses.reduce((sum, expense) => sum + (expense ? Number(expense.amount || 0) : 0), 0);
  document.getElementById('expenses-total').innerText =
    `${category || from || to ? 'إجمالي المعروض' : 'إجمالي المصروفات'}: ${total.toLocaleString()} ج.م`;

  if (!expenses.some(Boolean)) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 2rem; color:var(--text-muted);">لا توجد مصروفات مسجلة حتى الآن</td></tr>';
    return;
  }

  tbody.innerHTML = expenses.map((expense, index) => ({ expense, index })).filter(item => item.expense)
    .sort((a, b) => String(b.expense.date || '').localeCompare(String(a.expense.date || '')) || b.index - a.index)
    .map(({ expense, index }) => `
      <tr>
        <td>${escapeHtml(expense.date || '')}</td>
        <td style="font-weight:700;">${escapeHtml(expense.name || '')}</td>
        <td><span class="badge badge-warning">${escapeHtml(expense.type || '')}</span></td>
        <td style="color:var(--red-fg); font-weight:800;">${Number(expense.amount || 0).toLocaleString()} ج.م</td>
        <td style="white-space:nowrap;">
          ${currentPermissions.has('expenses.edit') ? `<button class="btn btn-outline" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="editExpense(${index})" title="تعديل المصروف"><i class="fa-solid fa-pen"></i> تعديل</button>` : ''}
          ${currentPermissions.has('expenses.delete') ? `<button class="btn btn-danger" style="padding:0.25rem 0.6rem; font-size:0.8rem;" onclick="deleteExpenseWithLock(${index})" title="حذف المصروف">
            <i class="fa-solid fa-trash"></i> حذف
          </button>` : ''}
        </td>
      </tr>
    `).join('');
}

function deleteExpenseWithLock(index) {
  requireDeletePermission('expenses.manage', () => {
    if (!db.expenses[index] || !confirm('هل أنت متأكد من حذف هذا المصروف؟ (يمكن استرجاعه من صفحة المحذوفات)')) return;
    db.expenses.splice(index, 1);
    if (typeof cancelExpenseEdit === 'function' && editingExpenseIndex !== null) cancelExpenseEdit();
    saveDB();
    renderExpensesTable();
  });
}


/* ---------- categories: a managed list, so reports group cleanly ---------- */

function expenseCategoryUsage(name) {
  return (db.expenses || []).filter(expense => expense.type === name);
}

function renderExpenseCategorySelect(selected) {
  const select = document.getElementById('expense-type');
  const filter = document.getElementById('expense-filter-category');
  const categories = db.expenseCategories || [];
  const current = selected !== undefined ? selected : select.value;
  select.innerHTML = '<option value="">— اختر التصنيف —</option>' +
    categories.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('') +
    (currentPermissions.has('expenses.edit') ? '<option value="__manage__">＋ إضافة / تعديل التصنيفات…</option>' : '');
  select.value = categories.includes(current) ? current : '';
  const filterCurrent = filter.value;
  filter.innerHTML = '<option value="">كل التصنيفات</option>' +
    categories.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  filter.value = categories.includes(filterCurrent) ? filterCurrent : '';
}

function renderExpenseCategorySummary(expenses) {
  const totals = new Map();
  expenses.forEach(expense => {
    const key = expense.type || 'غير مصنف';
    const row = totals.get(key) || { count: 0, total: 0 };
    row.count += 1;
    row.total += Number(expense.amount || 0);
    totals.set(key, row);
  });
  const grand = [...totals.values()].reduce((sum, row) => sum + row.total, 0);
  const box = document.getElementById('expense-category-summary');
  box.innerHTML = totals.size
    ? [...totals.entries()].sort((a, b) => b[1].total - a[1].total).map(([name, row]) => `
        <button type="button" class="expense-category-chip" onclick="filterExpensesByCategory('${escapeHtml(name).replace(/'/g, '&#39;')}')">
          <strong>${escapeHtml(name)}</strong>
          <span>${row.total.toLocaleString()} ج.م · ${grand ? Math.round(row.total / grand * 100) : 0}% · ${row.count} مصروف</span>
        </button>`).join('')
    : '';
}

function filterExpensesByCategory(name) {
  const filter = document.getElementById('expense-filter-category');
  filter.value = filter.value === name ? '' : name;
  renderExpensesTable();
}

function openExpenseCategoryManager() {
  if (!hasPermission('expenses.edit')) return;
  renderExpenseCategoryList();
  document.getElementById('modal-expense-categories').classList.add('open');
  document.getElementById('new-expense-category').focus();
}

function renderExpenseCategoryList() {
  const categories = db.expenseCategories || [];
  document.getElementById('expense-categories-list').innerHTML = categories.length
    ? categories.map((name, index) => {
      const used = expenseCategoryUsage(name).length;
      const canDelete = currentPermissions.has('expenses.delete') && used === 0;
      return `
        <div class="admin-role-item">
          <div class="admin-role-info"><strong>${escapeHtml(name)}</strong><span>${used} مصروف</span></div>
          <div class="admin-role-actions">
            <button class="btn btn-outline" onclick="renameExpenseCategory(${index})"><i class="fa-solid fa-pen"></i> تعديل</button>
            <button class="btn btn-danger" ${canDelete ? '' : 'disabled'} onclick="deleteExpenseCategory(${index})"
              title="${used ? 'لا يمكن حذف تصنيف مستخدم. غيّر اسمه أو انقل مصروفاته أولًا.' : 'حذف'}"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>`;
    }).join('')
    : '<div class="admin-empty-state">لا توجد تصنيفات بعد. أضف أول تصنيف.</div>';
}

function validCategoryName(name, ignoreIndex = -1) {
  if (!name) return false;
  if (name.length > 60) { alert('اسم التصنيف طويل جدًا (الحد 60 حرفًا).'); return false; }
  if ((db.expenseCategories || []).some((item, i) => i !== ignoreIndex && item.toLowerCase() === name.toLowerCase())) {
    alert('يوجد تصنيف بنفس الاسم بالفعل.');
    return false;
  }
  return true;
}

function addExpenseCategory(event) {
  event.preventDefault();
  if (!hasPermission('expenses.edit')) return;
  const input = document.getElementById('new-expense-category');
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (!validCategoryName(name)) return;
  db.expenseCategories.push(name);
  input.value = '';
  saveDB();
  renderExpenseCategoryList();
  renderExpensesTable();
  document.getElementById('expense-type').value = name;
}

function renameExpenseCategory(index) {
  const oldName = db.expenseCategories[index];
  if (oldName === undefined || !hasPermission('expenses.edit')) return;
  const input = prompt(`الاسم الجديد للتصنيف "${oldName}":\n(سيتغير في كل المصروفات المسجلة به)`, oldName);
  if (input === null) return;
  const name = input.trim().replace(/\s+/g, ' ');
  if (name === oldName || !validCategoryName(name, index)) return;
  db.expenseCategories[index] = name;
  db.expenses.forEach(expense => { if (expense.type === oldName) expense.type = name; });
  saveDB();
  renderExpenseCategoryList();
  renderExpensesTable();
}

function deleteExpenseCategory(index) {
  const name = db.expenseCategories[index];
  if (name === undefined || !hasPermission('expenses.delete')) return;
  if (expenseCategoryUsage(name).length) { alert('لا يمكن حذف تصنيف مستخدم في مصروفات.'); return; }
  if (!confirm(`حذف التصنيف "${name}"؟ (يمكن استرجاعه من صفحة المحذوفات)`)) return;
  db.expenseCategories.splice(index, 1);
  saveDB();
  renderExpenseCategoryList();
  renderExpensesTable();
}
