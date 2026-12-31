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
  document.getElementById('expense-type').value = expense.type || '';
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
  const type = document.getElementById('expense-type').value.trim();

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
  const expenses = db.expenses || [];
  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  document.getElementById('expenses-total').innerText = `إجمالي المصروفات: ${total.toLocaleString()} ج.م`;

  if (!expenses.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 2rem; color:var(--text-muted);">لا توجد مصروفات مسجلة حتى الآن</td></tr>';
    return;
  }

  tbody.innerHTML = expenses.map((expense, index) => ({ expense, index }))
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
