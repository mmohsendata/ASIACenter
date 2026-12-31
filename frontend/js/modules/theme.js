/* Light / dark theme switching. An explicit choice is remembered; otherwise the OS preference is followed. */

const THEME_STORAGE_KEY = 'asia-theme';

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0a101e' : '#1e3a8a');
  document.querySelectorAll('[data-theme-toggle]').forEach(button => {
    const dark = theme === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن');
    button.title = button.getAttribute('aria-label');
    const icon = button.querySelector('i');
    if (icon) icon.className = dark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    const label = button.querySelector('.theme-toggle-label');
    if (label) label.textContent = dark ? 'الوضع الفاتح' : 'الوضع الداكن';
  });
  // Canvas charts are painted with resolved colors, so they must be redrawn.
  const dashboard = document.getElementById('tab-dashboard');
  if (dashboard && dashboard.style.display !== 'none' && typeof renderDashboard === 'function') {
    try { renderDashboard(); } catch (e) { console.error(e); }
  }
}

function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (e) { /* ignore */ }
  applyTheme(next);
}

(function followSystemTheme() {
  if (!window.matchMedia) return;
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = event => {
    let saved = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch (e) { /* ignore */ }
    if (!saved) applyTheme(event.matches ? 'dark' : 'light');
  };
  if (query.addEventListener) query.addEventListener('change', onChange);
  else if (query.addListener) query.addListener(onChange);
})();

document.addEventListener('DOMContentLoaded', () => applyTheme(currentTheme()));
