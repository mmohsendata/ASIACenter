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

  const tabs = ['dashboard', 'daily', 'courses', 'allocation', 'students', 'professors', 'workspace', 'expenses', 'closing', 'admin', 'paymentHistory', 'trash', 'audit', 'ai', 'system'];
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
  if (tabId === 'system') startSystemPage(); else stopSystemPage();
}


// Sidebar expand / collapse (remembered between visits).
function setSidebarCollapsed(collapsed) {
  const root = document.documentElement;
  if (collapsed) root.setAttribute('data-sidebar', 'collapsed'); else root.removeAttribute('data-sidebar');
  try { localStorage.setItem('asia-sidebar', collapsed ? 'collapsed' : 'expanded'); } catch (e) { /* ignore */ }
  const button = document.getElementById('nav-toggle');
  if (button) {
    const label = collapsed ? 'توسيع القائمة' : 'طي القائمة';
    button.setAttribute('aria-expanded', String(!collapsed));
    button.title = label;
    const text = button.querySelector('.nav-label');
    if (text) text.textContent = label;
    const icon = button.querySelector('i');
    if (icon) icon.className = collapsed ? 'fa-solid fa-angles-left' : 'fa-solid fa-angles-right';
  }
  // Charts are canvas based and need to be measured again at the new width.
  setTimeout(() => window.dispatchEvent(new Event('resize')), 260);
}

function toggleSidebar() {
  setSidebarCollapsed(document.documentElement.getAttribute('data-sidebar') !== 'collapsed');
}

function initSidebar() {
  document.querySelectorAll('.nav-item').forEach(item => {
    const label = item.querySelector('.nav-label');
    if (label) item.title = label.textContent.trim();
  });
  setSidebarCollapsed(document.documentElement.getAttribute('data-sidebar') === 'collapsed');
}
document.addEventListener('DOMContentLoaded', initSidebar);
