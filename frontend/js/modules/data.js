/* Data layer: loading and saving the application database via the API. */

/* Saves run one at a time, in order, so each one carries the version returned by the previous
   save. The server rejects a save built on stale data instead of silently overwriting it. */
let saveChain = Promise.resolve();

function saveDB() {
  saveChain = saveChain.then(performSave, performSave);
  return saveChain;
}

function newRecordId() {
  const bytes = new Uint8Array(8);
  (window.crypto || window.msCrypto).getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/* Records created in this session have no id yet. Stamp them before sending so the server
   can tell "same record, edited" from "new record" (otherwise every save looks like a re-create). */
function ensureClientIds() {
  const stamp = record => { if (record && typeof record === 'object' && !record.id) record.id = newRecordId(); };
  ['allocations', 'workspace', 'dailyPayments', 'expenses', 'owners', 'closings'].forEach(key =>
    (db[key] || []).forEach(stamp));
  (db.courses || []).forEach(course => { stamp(course); (course.students || []).forEach(stamp); });
}

async function performSave() {
  ensureClientIds();
  let accessDenied = false;
  try {
    const allocationOnly = !currentPermissions.has('data.view') &&
      currentPermissions.has('allocations.manage');
    const url = allocationOnly ? '/api/allocation-data' : '/api/data';
    const payload = allocationOnly
      ? { allocations: db.allocations, rooms: db.rooms, roomColors: db.roomColors }
      : db;
    const headers = { 'Content-Type': 'application/json' };
    if (dataVersion !== null) headers['If-Match'] = dataVersion;
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
    const result = await response.json();
    if (response.status === 409 && result.code === 'conflict') {
      alert('قام مستخدم آخر بتعديل البيانات أثناء عملك، فلم يتم حفظ آخر تعديل لك حتى لا تُمحى تعديلاته.\nسيتم تحديث الصفحة الآن، يرجى إعادة إدخال آخر تعديل.');
      location.reload();
      return;
    }
    if (!response.ok) {
      accessDenied = response.status === 401 || response.status === 403;
      throw new Error(result.error || 'تعذر حفظ البيانات');
    }
    const version = response.headers.get('X-Data-Version');
    if (version !== null) dataVersion = version;
  } catch (err) {
    console.error(err);
    alert(err.message || 'تعذر حفظ البيانات. تحقق من اتصال الإنترنت/الـ VPN ثم أعد المحاولة (فحص الاتصال: /diagnostics.html)');
    if (accessDenied) location.reload();
  }
}

async function initDB() {
  const sessionResponse = await fetch('/api/auth/session');
  const session = await sessionResponse.json();
  if (!session.authenticated) {
    showAuthForm(session.setupRequired);
    return false;
  }
  document.getElementById('modal-auth').classList.remove('open');
  currentPermissions = new Set(session.permissions || []);
  document.getElementById('current-user-label').textContent = `${session.username} (${session.role})`;
  applyPermissionsToUI();
  if (!currentPermissions.has('data.view')) {
    if (currentPermissions.has('allocations.view')) {
      const allocationResponse = await fetch('/api/allocation-data');
      if (!allocationResponse.ok) throw new Error('تعذر تحميل بيانات توزيع القاعات والجداول.');
      dataVersion = allocationResponse.headers.get('X-Data-Version');
      db = await allocationResponse.json();
      if (!Array.isArray(db.courses)) db.courses = [];
      if (!Array.isArray(db.allocations)) db.allocations = [];
      if (!Array.isArray(db.rooms)) db.rooms = [];
      if (!db.roomColors || typeof db.roomColors !== 'object' || Array.isArray(db.roomColors)) db.roomColors = {};
      if (ensureAllocationRoomColors() && currentPermissions.has('allocations.edit')) await saveDB();
      switchTab('allocation');
    } else if (currentPermissions.has('users.view')) switchTab('admin');
    else switchTab('access-denied');
    return true;
  }
  const dataRes = await fetch('/api/data');
  if (!dataRes.ok) throw new Error('ليس لديك صلاحية عرض البيانات.');
  dataVersion = dataRes.headers.get('X-Data-Version');
  db = await dataRes.json();
  if (!db.courses) db.courses = [];
  if (!db.allocations) db.allocations = [];
  if (!db.rooms) db.rooms = [];
  if (!db.roomColors || typeof db.roomColors !== 'object' || Array.isArray(db.roomColors)) db.roomColors = {};
  if (!db.workspace) db.workspace = [];
  if (!db.dailyPayments) db.dailyPayments = [];
  if (!db.expenses) db.expenses = [];
  if (!Array.isArray(db.expenseCategories)) db.expenseCategories = [];
  if (!db.owners) db.owners = [];
  if (!db.closings) db.closings = [];

  const local = localStorage.getItem('asia_center_db_v1');
  if (local) {
    try {
      const localDb = JSON.parse(local);
      const localPay = (localDb.dailyPayments || []).length;
      const filePay = (db.dailyPayments || []).length;
      const localCourses = (localDb.courses || []).length;
      const fileCourses = (db.courses || []).length;
      const localExpenses = (localDb.expenses || []).length;
      const fileExpenses = db.expenses.length;
      const localClosings = (localDb.closings || []).length;
      const fileClosings = db.closings.length;
      if (localPay > filePay || localCourses > fileCourses || localExpenses > fileExpenses || localClosings > fileClosings) {
        if (localExpenses < fileExpenses) localDb.expenses = db.expenses;
        if (localClosings < fileClosings) localDb.closings = db.closings;
        if ((localDb.owners || []).length < db.owners.length) localDb.owners = db.owners;
        if (!localDb.dailyPayments) localDb.dailyPayments = db.dailyPayments;
        if (!localDb.owners) localDb.owners = db.owners;
        localDb.roomColors = { ...(localDb.roomColors || {}), ...(db.roomColors || {}) };
        db = localDb;
        saveDB();
      }
    } catch (e) {
      console.error(e);
    }
  }
  if (!db.allocations) db.allocations = [];
  if (!db.rooms) db.rooms = [];
  if (!db.roomColors || typeof db.roomColors !== 'object' || Array.isArray(db.roomColors)) db.roomColors = {};
  if (ensureAllocationRoomColors() && currentPermissions.has('allocations.manage')) saveDB();

  return true;
}
