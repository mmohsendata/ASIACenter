/* Workspace sheet. */

// ================= WORKSPACE LOGIC =================
function renderWorkspaceTable() {
  const tbody = document.getElementById('workspace-table-body');
  if (db.workspace.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding: 2rem;">لا توجد بيانات مسجلة في الورك سبيس</td></tr>';
    return;
  }
  tbody.innerHTML = db.workspace.slice().reverse().map((w, rIdx) => {
    const realIdx = db.workspace.length - 1 - rIdx;
    return `
      <tr>
        <td style="font-weight:700;">${w.date || '2026-10-15'}</td>
        <td style="font-weight:800;">${w.name}</td>
        <td>${w.phone || '-'}</td>
        <td>${w.time_in || '-'}</td>
        <td>${w.time_out || '-'}</td>
        <td>${w.extra_item || '-'}</td>
        <td style="color:var(--green-fg); font-weight:800;">${w.total ?? 60} ج.م</td>
        <td>
          ${currentPermissions.has('workspace.edit') ? `<button class="btn btn-outline" style="padding: 0.2rem 0.5rem; font-size: 0.75rem;" onclick="openEditWorkspaceEntryWithLock(${realIdx})" title="تعديل السجل">
            <i class="fa-solid fa-pen-to-square"></i>
          </button>` : ''}
          ${currentPermissions.has('workspace.delete') ? `<button class="btn btn-danger" style="padding: 0.2rem 0.5rem; font-size: 0.75rem;" onclick="deleteWorkspaceEntryWithLock(${realIdx})">
            <i class="fa-solid fa-trash"></i>
          </button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
}

function openAddWorkspaceModal() {
  if (!hasPermission('workspace.edit')) return;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  document.getElementById('ws-new-date').value = todayStr;
  document.getElementById('ws-new-name').value = '';
  document.getElementById('ws-new-phone').value = '';
  document.getElementById('ws-new-time-in').value = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  document.getElementById('ws-new-total').value = '60';
  document.getElementById('ws-new-extra').value = '';
  document.getElementById('modal-add-workspace').classList.add('open');
}

function saveNewWorkspaceEntry() {
  if (!hasPermission('workspace.manage')) return;
  const date = document.getElementById('ws-new-date').value;
  const name = document.getElementById('ws-new-name').value.trim();
  const phone = document.getElementById('ws-new-phone').value.trim();
  const time_in = document.getElementById('ws-new-time-in').value;
  const total = Number(document.getElementById('ws-new-total').value);
  const extra = document.getElementById('ws-new-extra').value.trim();

  if (!date || !name || !Number.isFinite(total) || total < 0) {
    alert('يرجى إدخال تاريخ واسم ومبلغ صحيحين');
    return;
  }

  db.workspace.push({
    date: date,
    name: name,
    phone: phone,
    time_in: time_in,
    time_out: '',
    extra_item: extra,
    total: total
  });

  saveDB();
  closeModal('modal-add-workspace');
  renderWorkspaceTable();
  loadDailyReport();
  alert(`تم تسجيل دخول ${name} للورك سبيس بنجاح!`);
}

function deleteWorkspaceEntryWithLock(idx) {
  requireDeletePermission('workspace.manage', () => {
    if (confirm('هل أنت متأكد من حذف هذا السجل؟ (يمكن استرجاعه من صفحة المحذوفات)')) {
      db.workspace.splice(idx, 1);
      saveDB();
      renderWorkspaceTable();
      loadDailyReport();
    }
  });
}

function openEditWorkspaceEntryWithLock(idx) {
  requirePermission('workspace.manage', () => {
    const entry = db.workspace[idx];
    if (!entry) return;
    document.getElementById('edit-ws-idx').value = idx;
    document.getElementById('edit-ws-date').value = entry.date || '';
    document.getElementById('edit-ws-name').value = entry.name || '';
    document.getElementById('edit-ws-phone').value = entry.phone || '';
    document.getElementById('edit-ws-time-in').value = entry.time_in || '';
    document.getElementById('edit-ws-time-out').value = entry.time_out || '';
    document.getElementById('edit-ws-total').value = entry.total ?? 60;
    document.getElementById('edit-ws-extra').value = entry.extra_item || '';
    document.getElementById('modal-edit-workspace').classList.add('open');
  });
}

function saveEditedWorkspaceEntry() {
  if (!hasPermission('workspace.manage')) return;
  const idx = Number(document.getElementById('edit-ws-idx').value);
  const date = document.getElementById('edit-ws-date').value;
  const name = document.getElementById('edit-ws-name').value.trim();
  const total = Number(document.getElementById('edit-ws-total').value);

  if (!db.workspace[idx] || !date || !name || !Number.isFinite(total) || total < 0) {
    alert('يرجى إدخال تاريخ واسم ومبلغ صحيحين');
    return;
  }

  db.workspace[idx] = {
    ...db.workspace[idx],
    date,
    name,
    phone: document.getElementById('edit-ws-phone').value.trim(),
    time_in: document.getElementById('edit-ws-time-in').value,
    time_out: document.getElementById('edit-ws-time-out').value,
    total,
    extra_item: document.getElementById('edit-ws-extra').value.trim()
  };

  saveDB();
  closeModal('modal-edit-workspace');
  renderWorkspaceTable();
  loadDailyReport();
}
