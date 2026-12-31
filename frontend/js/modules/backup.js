/* Backup export, restore and email delivery. */

function openBackupModal() {
  if (!currentPermissions.has('backups.view')) {
    alert('ليس لديك صلاحية إدارة النسخ الاحتياطية.');
    return;
  }
  document.getElementById('modal-backup-info').classList.add('open');
}

// ================= BACKUP & EXPORT/IMPORT =================
async function exportDataBackup() {
  if (!currentPermissions.has('backups.view')) {
    alert('ليس لديك صلاحية إدارة النسخ الاحتياطية.');
    return;
  }
  try {
    const response = await fetch('/api/data/export');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر تحميل النسخة الاحتياطية.');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `asia_center_backup_${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    alert(error.message || 'تعذر تحميل النسخة الاحتياطية.');
  }
}

function sendBackupToEmail() {
  if (!hasPermission('backups.edit')) return;
  const email = prompt('أدخل عنوان البريد الإلكتروني الذي تريد إرسال النسخة الاحتياطية إليه:');
  if (email === null) return;

  const recipient = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    alert('يرجى إدخال عنوان بريد إلكتروني صحيح.');
    return;
  }

  requirePermission('backups.edit', () => {
    deliverBackupEmail(recipient);
  });
}

async function deliverBackupEmail(recipient) {
  try {
    const response = await fetch('/api/send-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || 'تعذر إرسال النسخة الاحتياطية.');
    }
    alert(`تم إرسال النسخة الاحتياطية بنجاح إلى ${recipient}.`);
  } catch (err) {
    console.error(err);
    alert(err.message || 'تعذر إرسال النسخة الاحتياطية. تحقق من إعداد Gmail واتصال الإنترنت.');
  }
}

function importDataBackup(event) {
  const file = event.target.files[0];
  if (!file) return;

  requirePermission('backups.delete', () => {
    const reader = new FileReader();
    reader.onload = async function(e) {
      try {
        const imported = JSON.parse(e.target.result);
        const importedData = imported.format === 'asia-center-backup' ? imported.data : imported;
        if (importedData?.courses && importedData?.workspace) {
          if (!importedData.dailyPayments) importedData.dailyPayments = [];
          if (!importedData.expenses) importedData.expenses = [];
          if (!importedData.owners) importedData.owners = [];
          if (!importedData.closings) importedData.closings = [];
          if (!importedData.allocations) importedData.allocations = [];
          if (!importedData.rooms) importedData.rooms = [];
          if (!importedData.roomColors) importedData.roomColors = {};
          if (!confirm('سيتم استبدال جميع بيانات النظام. النسخة الكاملة ستستبدل أيضًا حسابات المستخدمين والأدوار، وستحتاج إلى تسجيل الدخول مجددًا ببيانات الحسابات الموجودة في النسخة. هل تريد المتابعة؟')) return;
          const response = await fetch('/api/data/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(imported)
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'تعذر استعادة النسخة الاحتياطية.');
          alert('تم استرجاع النسخة الاحتياطية بنجاح. سجّل الدخول مجددًا باستخدام بيانات الحسابات الموجودة في النسخة.');
          location.reload();
        } else {
          alert('الملف المختار غير صالح');
        }
      } catch(err) {
        alert('حدث خطأ أثناء قراءة الملف: ' + err.message);
      }
    };
    reader.readAsText(file);
  });
  event.target.value = '';
}
