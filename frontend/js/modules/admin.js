/* User and role administration page. */

async function loadAdminPage() {
  const [usersResponse, rolesResponse] = await Promise.all([
    fetch('/api/admin/users'),
    fetch('/api/admin/roles')
  ]);
  if (!usersResponse.ok || !rolesResponse.ok) {
    alert('تعذر تحميل إعدادات المستخدمين والأدوار.');
    return;
  }
  const usersData = await usersResponse.json();
  const rolesData = await rolesResponse.json();
  const roleNames = new Map(rolesData.roles.map(role => [role.id, role.name]));
  const roleSelect = document.getElementById('admin-user-role');
  roleSelect.innerHTML = rolesData.roles.length
    ? rolesData.roles.map(role => `<option value="${escapeHtml(role.id)}">${escapeHtml(role.name)}</option>`).join('')
    : '<option value="">أنشئ دورًا أولًا</option>';
  roleSelect.disabled = !rolesData.roles.length;
  document.getElementById('admin-users-body').innerHTML = usersData.users.map(user => `
    <tr>
      <td><strong>${escapeHtml(user.username)}</strong></td>
      <td>${escapeHtml(roleNames.get(user.roleId) || 'غير معروف')}</td>
      <td><span class="badge ${user.active ? 'badge-success' : 'badge-danger'}">${user.active ? 'نشط' : 'موقوف'}</span></td>
      <td>${currentPermissions.has('users.edit') ? `<button class="btn btn-outline" onclick="editAdminUser('${escapeHtml(user.username)}','${escapeHtml(user.roleId)}',${user.active})"><i class="fa-solid fa-pen"></i> تعديل</button>` : ''}
      ${currentPermissions.has('users.delete') ? `<button class="btn btn-danger" onclick="deleteAdminUser('${escapeHtml(user.username)}')"><i class="fa-solid fa-trash"></i> حذف</button>` : ''}</td>
    </tr>`).join('');

  document.getElementById('admin-permission-options').innerHTML = `
    ${ROLE_MODULES.map(module => `
      <label class="admin-permission-card">
        <span>${escapeHtml(module.label)}</span>
        <select data-role-module="${module.key}" aria-label="مستوى صلاحية ${escapeHtml(module.label)}">
          <option value="none">بدون صلاحية</option>
          <option value="read">قراءة</option>
          <option value="edit">قراءة وتعديل</option>
          <option value="delete">قراءة وتعديل وحذف</option>
        </select>
      </label>`).join('')}`;
  const assignedUsers = new Map();
  usersData.users.forEach(user => assignedUsers.set(user.roleId, (assignedUsers.get(user.roleId) || 0) + 1));
  document.getElementById('admin-roles-list').innerHTML = rolesData.roles.map(role => `
    <div class="admin-role-item">
      <div class="admin-role-info">
        <strong>${escapeHtml(role.name)}</strong>
        <span>${assignedUsers.get(role.id) || 0} مستخدم · ${ROLE_MODULES.filter(module => roleModuleLevel(role.permissions, module.key) !== 'none').length} وحدات مفعّلة</span>
      </div>
      <div class="admin-role-actions">
        ${currentPermissions.has('users.edit') ? `<button class="btn btn-outline" onclick="editAdminRole('${escapeHtml(role.id)}')"><i class="fa-solid fa-pen"></i> تعديل</button>` : ''}
        ${currentPermissions.has('users.delete') ? `<button class="btn btn-danger" onclick="deleteAdminRole('${escapeHtml(role.id)}')"><i class="fa-solid fa-trash"></i> حذف</button>` : ''}
      </div>
    </div>`).join('');
  if (!rolesData.roles.length) {
    document.getElementById('admin-roles-list').innerHTML = '<p class="admin-empty-state">لا توجد أدوار بعد. أنشئ دورًا لتتمكن من إضافة المستخدمين.</p>';
  }
  if (!usersData.users.length) {
    document.getElementById('admin-users-body').innerHTML = '<tr><td class="admin-empty-state" colspan="4">لا يوجد مستخدمون إضافيون مسجلون.</td></tr>';
  }
  applyPermissionsToUI();
}

function rolePermissionsFromForm() {
  const permissions = [];
  let needsDataView = false;
  for (const module of ROLE_MODULES) {
    const level = document.querySelector(`[data-role-module="${module.key}"]`).value;
    if (level === 'none') continue;
    permissions.push(`${module.key}.${level}`);
    if (DATA_VIEW_REQUIRED_MODULES.has(module.key)) needsDataView = true;
  }
  if (document.getElementById('role-data-view').checked || needsDataView) permissions.push('data.view');
  return [...new Set(permissions)];
}

function roleModuleLevel(permissions, moduleKey) {
  if (moduleKey === 'allocations' && permissions.includes('courses.manage') &&
      !permissions.some(permission => permission.startsWith('allocations.'))) return 'delete';
  if (permissions.includes(`${moduleKey}.delete`) || permissions.includes(`${moduleKey}.manage`)) return 'delete';
  if (permissions.includes(`${moduleKey}.edit`)) return 'edit';
  if (permissions.includes(`${moduleKey}.read`)) return 'read';
  return 'none';
}

function resetAdminUserForm() {
  document.getElementById('admin-user-form').reset();
  document.getElementById('admin-user-original').value = '';
  document.getElementById('admin-user-active').checked = true;
  document.getElementById('admin-user-name').disabled = false;
  document.getElementById('admin-user-password').required = true;
}

function editAdminUser(username, roleId, active) {
  if (!hasPermission('users.edit')) return;
  document.getElementById('admin-user-original').value = username;
  document.getElementById('admin-user-name').value = username;
  document.getElementById('admin-user-name').disabled = true;
  document.getElementById('admin-user-role').value = roleId;
  document.getElementById('admin-user-active').checked = active;
  document.getElementById('admin-user-password').value = '';
  document.getElementById('admin-user-password').required = false;
}

async function saveAdminUser(event) {
  event.preventDefault();
  if (!hasPermission('users.edit')) return;
  const original = document.getElementById('admin-user-original').value;
  const username = document.getElementById('admin-user-name').value.trim();
  const password = document.getElementById('admin-user-password').value;
  if (!original && password.length < 12) {
    alert('كلمة المرور يجب ألا تقل عن 12 حرفًا.');
    return;
  }
  const response = await fetch('/api/admin/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'save', username, password, roleId: document.getElementById('admin-user-role').value,
      active: document.getElementById('admin-user-active').checked
    })
  });
  const result = await response.json();
  if (!response.ok) {
    alert(result.error || 'تعذر حفظ المستخدم.');
    return;
  }
  resetAdminUserForm();
  await loadAdminPage();
}

async function deleteAdminUser(username) {
  if (!hasPermission('users.delete')) return;
  if (!confirm(`حذف المستخدم ${username}؟ (يمكن استرجاعه من صفحة المحذوفات)`)) return;
  const response = await fetch('/api/admin/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', username })
  });
  const result = await response.json();
  if (!response.ok) { alert(result.error || 'تعذر حذف المستخدم.'); return; }
  await loadAdminPage();
}

function resetAdminRoleForm() {
  document.getElementById('admin-role-form').reset();
  document.getElementById('admin-role-id').value = '';
  document.getElementById('role-data-view').checked = false;
  document.querySelectorAll('#admin-permission-options [data-role-module]').forEach(select => { select.value = 'none'; });
}

async function editAdminRole(roleId) {
  if (!hasPermission('users.edit')) return;
  const response = await fetch('/api/admin/roles');
  const data = await response.json();
  const role = data.roles.find(item => item.id === roleId);
  if (!role) return;
  document.getElementById('admin-role-id').value = role.id;
  document.getElementById('admin-role-name').value = role.name;
  document.getElementById('role-data-view').checked = role.permissions.includes('data.view');
  ROLE_MODULES.forEach(module => {
    document.querySelector(`[data-role-module="${module.key}"]`).value =
      roleModuleLevel(role.permissions, module.key);
  });
}

async function saveAdminRole(event) {
  event.preventDefault();
  if (!hasPermission('users.edit')) return;
  const permissions = rolePermissionsFromForm();
  const response = await fetch('/api/admin/roles', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: document.getElementById('admin-role-id').value,
      name: document.getElementById('admin-role-name').value.trim(), permissions
    })
  });
  const result = await response.json();
  if (!response.ok) { alert(result.error || 'تعذر حفظ الدور.'); return; }
  resetAdminRoleForm();
  await loadAdminPage();
}

async function deleteAdminRole(id) {
  if (!hasPermission('users.delete')) return;
  if (!confirm('حذف هذا الدور؟ (يمكن استرجاعه من صفحة المحذوفات)')) return;
  const response = await fetch('/api/admin/roles', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete', id })
  });
  const result = await response.json();
  if (!response.ok) { alert(result.error || 'تعذر حذف الدور.'); return; }
  await loadAdminPage();
}
