/* Runs in <head>, before first paint, so the page never flashes the wrong theme. */
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('asia-theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
    else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch (e) { /* storage blocked: fall back to light */ }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0a101e' : '#1e3a8a');
})();

/* Sidebar state is applied before first paint too, so it does not jump. */
(function () {
  try {
    if (localStorage.getItem('asia-sidebar') === 'collapsed') document.documentElement.setAttribute('data-sidebar', 'collapsed');
  } catch (e) { /* ignore */ }
})();
