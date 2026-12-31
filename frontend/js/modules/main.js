/* Application bootstrap. */

// Start app
async function startAuthenticatedApp() {
  try {
    if (await initDB() && currentPermissions.has('data.view')) setTodayDate();
  } catch (e) {
    console.error(e);
    const offlineHint = e instanceof TypeError
      ? 'تعذر الوصول إلى الخادم. تحقق من الإنترنت أو الـ VPN/البروكسي، ولفحص الاتصال افتح: /diagnostics.html'
      : 'تعذر تحميل البيانات. أعد تحميل الصفحة، وإن استمرت المشكلة افتح: /diagnostics.html';
    alert(offlineHint);
  }
}

window.onload = startAuthenticatedApp;
