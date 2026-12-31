/* Sign-in / first-run setup, logout, password change, permission-driven UI. */

function openChangePasswordModal() {
  document.getElementById('current-pwd-input').value = '';
  document.getElementById('new-pwd-input').value = '';
  document.getElementById('confirm-pwd-input').value = '';
  document.getElementById('modal-change-password').classList.add('open');
}

function saveNewPassword() {
  const cur = document.getElementById('current-pwd-input').value;
  const n1 = document.getElementById('new-pwd-input').value;
  const n2 = document.getElementById('confirm-pwd-input').value;

  if (!n1 || n1.length < 12) {
    alert('كلمة المرور الجديدة يجب ألا تقل عن 12 حرفًا أو رقمًا');
    return;
  }
  if (n1 !== n2) {
    alert('كلمة المرور الجديدة غير متطابقة!');
    return;
  }

  fetch('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oldPassword: cur, newPassword: n1 })
  }).then(async response => {
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'تعذر تغيير كلمة المرور');
    closeModal('modal-change-password');
    alert('تم تغيير كلمة المرور بنجاح.');
  }).catch(error => alert(error.message));
}

function showAuthForm(setupRequired) {
  authSetupRequired = setupRequired;
  document.getElementById('auth-title').textContent = setupRequired ? 'إنشاء حساب المدير' : 'تسجيل الدخول';
  document.getElementById('auth-description').textContent = setupRequired
    ? 'أنشئ حساب المدير الأول. كلمة المرور يجب أن تتكون من 12 حرفًا أو رقمًا على الأقل.'
    : 'سجل الدخول للمتابعة إلى نظام سنتر آسيا.';
  document.getElementById('auth-confirm-group').style.display = setupRequired ? 'block' : 'none';
  document.getElementById('auth-password').autocomplete = setupRequired ? 'new-password' : 'current-password';
  document.getElementById('auth-submit').textContent = setupRequired ? 'إنشاء المدير' : 'دخول';
  document.getElementById('modal-auth').classList.add('open');
}

async function submitAuthForm(event) {
  event.preventDefault();
  const password = document.getElementById('auth-password').value;
  if (authSetupRequired && password !== document.getElementById('auth-confirm-password').value) {
    document.getElementById('auth-error').textContent = 'كلمتا المرور غير متطابقتين.';
    return;
  }
  document.getElementById('auth-error').textContent = '';
  try {
    const response = await fetch(authSetupRequired ? '/api/auth/setup' : '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('auth-username').value.trim(),
        password
      })
    });
    const result = await response.json();
    if (!response.ok) {
      document.getElementById('auth-error').textContent = result.error || 'تعذر تسجيل الدخول.';
      return;
    }
  } catch (error) {
    console.error(error);
    document.getElementById('auth-error').textContent = 'تعذر الاتصال بالخادم. تحقق من تشغيل البرنامج.';
    return;
  }
  document.getElementById('auth-password').value = '';
  document.getElementById('auth-confirm-password').value = '';
  document.getElementById('modal-auth').classList.remove('open');
  await startAuthenticatedApp();
}

async function logoutUser() {
  await fetch('/api/auth/logout', { method: 'POST' });
  currentPermissions.clear();
  document.getElementById('current-user-label').textContent = '';
  showAuthForm(false);
}

function applyPermissionsToUI() {
  document.querySelectorAll('[data-permission], [data-page-permission]').forEach(element => {
    const elementPermissions = element.dataset.permission?.split(',') || [];
    const hasElementPermission = !elementPermissions.length ||
      elementPermissions.some(permission => currentPermissions.has(permission));
    const pagePermissions = element.dataset.pagePermission?.split(',') || [];
    const hasPagePermission = !pagePermissions.length ||
      ((currentPermissions.has('data.view') ||
        ((pagePermissions.includes('allocations.view') &&
          currentPermissions.has('allocations.view')) ||
         (pagePermissions.includes('users.view') &&
          currentPermissions.has('users.view')))) &&
        pagePermissions.some(permission => currentPermissions.has(permission)));
    element.hidden = !hasElementPermission || !hasPagePermission;
    if (!element.matches('section')) {
      // Only toggle the hiding; clearing the whole value would drop layout rules such as display:grid.
      if (element.hidden) element.style.display = 'none';
      else if (element.style.display === 'none') element.style.display = '';
    }
  });
}
