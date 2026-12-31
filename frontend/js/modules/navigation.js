/* Tab navigation. */

// Tab switcher
function switchTab(tabId) {
  const requiredPermission = TAB_PERMISSIONS[tabId];
  if (requiredPermission) {
    if (tabId !== 'admin' && tabId !== 'allocation' && !currentPermissions.has('data.view')) return;
    const hasTabPermission = Array.isArray(requiredPermission)
      ? requiredPermission.some(permission => currentPermissions.has(permission))
      : currentPermissions.has(requiredPermission);
    if (!hasTabPermission) return;
  }

  if (tabId === 'access-denied' && currentPermissions.has('data.view')) return;
  document.querySelectorAll('section').forEach(s => s.style.display = 'none');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelectorAll('.bottom-bar-item').forEach(b => b.classList.remove('active'));

  const activeSec = document.getElementById('tab-' + tabId);
  if (activeSec) activeSec.style.display = 'block';

  const tabs = ['dashboard', 'daily', 'courses', 'allocation', 'students', 'professors', 'workspace', 'expenses', 'closing', 'admin', 'paymentHistory', 'trash', 'audit', 'ai'];
  const idx = tabs.indexOf(tabId);
  if (idx !== -1) {
    if (document.querySelectorAll('.nav-item')[idx]) document.querySelectorAll('.nav-item')[idx].classList.add('active');
    if (document.querySelectorAll('.bottom-bar-item')[idx]) document.querySelectorAll('.bottom-bar-item')[idx].classList.add('active');
  }

  if (tabId === 'dashboard') renderDashboard();
  if (tabId === 'daily') loadDailyReport();
  if (tabId === 'courses') renderCoursesTable();
  if (tabId === 'allocation') renderAllocationPage();
  if (tabId === 'students') renderStudentsDirectory();
  if (tabId === 'professors') renderProfessorsTable();
  if (tabId === 'workspace') renderWorkspaceTable();
  if (tabId === 'expenses') {
    const dateInput = document.getElementById('expense-date');
    if (!dateInput.value) {
      const now = new Date();
      dateInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    renderExpensesTable();
  }
  if (tabId === 'closing') {
    setDefaultClosingDates();
    renderOwnersTable();
    renderClosings();
  }
  if (tabId === 'admin') loadAdminPage();
  if (tabId === 'paymentHistory') renderPaymentHistory();
  if (tabId === 'trash') loadTrash();
  if (tabId === 'audit') loadAudit(true);
  if (tabId === 'ai') renderAiPage();
}
