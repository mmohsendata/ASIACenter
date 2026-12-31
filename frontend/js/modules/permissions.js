/* Permission catalogue, labels and client-side permission checks. */

// ================= ACCESS CONTROL =================
const PERMISSION_LABELS = {
  "data.view": "عرض بيانات النظام",
  "audit.view": "عرض سجل التغييرات",
  "system.view": "عرض تحليلات النظام",
  "ai.use": "استخدام تحليلات الذكاء الاصطناعي",
  "courses.manage": "إدارة المواد والكورسات",
  "courses.view": "عرض المواد والكورسات",
  "courses.edit": "تعديل المواد والكورسات",
  "courses.delete": "حذف المواد والكورسات",
  "allocations.manage": "إدارة توزيع القاعات والجداول",
  "allocations.view": "عرض توزيع القاعات والجداول",
  "allocations.edit": "تعديل توزيع القاعات والجداول",
  "allocations.delete": "حذف تخصيصات وقاعات",
  "students.manage": "إدارة بيانات الطلاب",
  "students.view": "عرض بيانات الطلاب",
  "students.edit": "تعديل بيانات الطلاب",
  "students.delete": "حذف بيانات الطلاب",
  "attendance.manage": "إدارة الحضور",
  "attendance.view": "عرض سجلات الحضور",
  "attendance.edit": "تعديل سجلات الحضور",
  "attendance.delete": "حذف سجلات الحضور",
  "payments.manage": "إدارة المدفوعات",
  "payments.view": "عرض المدفوعات",
  "payments.edit": "تعديل المدفوعات",
  "payments.delete": "حذف المدفوعات",
  "workspace.manage": "إدارة الورك سبيس",
  "workspace.view": "عرض الورك سبيس",
  "workspace.edit": "تعديل الورك سبيس",
  "workspace.delete": "حذف سجلات الورك سبيس",
  "expenses.manage": "إدارة المصروفات",
  "expenses.view": "عرض المصروفات",
  "expenses.edit": "تعديل المصروفات",
  "expenses.delete": "حذف المصروفات",
  "closing.manage": "إدارة الأرباح والإقفالات",
  "closing.view": "عرض الأرباح والإقفالات",
  "closing.edit": "تعديل الأرباح والإقفالات",
  "closing.delete": "حذف الملاك والإقفالات",
  "backups.manage": "إدارة النسخ الاحتياطية",
  "backups.view": "عرض النسخ الاحتياطية",
  "backups.edit": "إرسال النسخ الاحتياطية",
  "backups.delete": "استبدال بيانات النظام من نسخة احتياطية",
  "users.manage": "إدارة المستخدمين والأدوار",
  "users.view": "عرض المستخدمين والأدوار",
  "users.edit": "إضافة وتعديل المستخدمين والأدوار",
  "users.delete": "حذف المستخدمين والأدوار"
};

const ROLE_MODULES = [
  { key: "courses", permission: "courses.manage", label: "المواد والكورسات" },
  { key: "allocations", permission: "allocations.manage", label: "توزيع القاعات والجداول" },
  { key: "students", permission: "students.manage", label: "الطلاب" },
  { key: "attendance", permission: "attendance.manage", label: "الحضور" },
  { key: "payments", permission: "payments.manage", label: "المدفوعات" },
  { key: "workspace", permission: "workspace.manage", label: "الورك سبيس" },
  { key: "expenses", permission: "expenses.manage", label: "المصروفات" },
  { key: "closing", permission: "closing.manage", label: "الأرباح والإقفالات" },
  { key: "backups", permission: "backups.manage", label: "النسخ الاحتياطية" },
  { key: "users", permission: "users.manage", label: "المستخدمون والأدوار" }
];

const TAB_PERMISSIONS = {
  dashboard: "data.view",
  daily: "data.view",
  courses: ["courses.view", "students.view", "attendance.view", "payments.view"],
  allocation: "allocations.view",
  students: "students.view",
  professors: "courses.view",
  workspace: "workspace.view",
  expenses: "expenses.view",
  closing: "closing.view",
  admin: "users.view",
  paymentHistory: "payments.view",
  trash: "data.view",
  audit: "audit.view",
  ai: "ai.use",
  system: "system.view"
};

const DATA_VIEW_REQUIRED_MODULES = new Set([
  "courses", "students", "attendance", "payments", "workspace", "expenses", "closing"
]);

function requirePermission(permission, callback) {
  if (!hasPermission(permission)) return;
  callback();
}

function requireAllocationPermission(callback) {
  requirePermission('allocations.manage', callback);
}

function requireDeletePermission(permission, callback) {
  requirePermission(permission.replace(/\.manage$/, '.delete'), callback);
}

function hasPermission(permission) {
  if (!currentPermissions.has(permission)) {
    alert(`ليس لديك صلاحية ${PERMISSION_LABELS[permission] || permission}.`);
    return false;
  }
  return true;
}
