/* Room allocation and weekly schedule. */

// ================= COURSE ALLOCATION =================
const ALLOCATION_DAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

function allocationId() {
  return window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function renderAllocationPage() {
  if (!Array.isArray(db.allocations)) db.allocations = [];
  if (!Array.isArray(db.rooms)) db.rooms = [];
  if (!db.roomColors || typeof db.roomColors !== 'object' || Array.isArray(db.roomColors)) db.roomColors = {};
  renderAllocationRoomFilters();
  renderAllocationMatrix();
  renderAllocationRooms();
}

const ROOM_COLOR_PALETTE = [
  '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2',
  '#be123c', '#4d7c0f', '#6d28d9', '#0f766e', '#b45309', '#475569',
  '#c026d3', '#0284c7', '#65a30d', '#e11d48', '#7c3aed', '#0d9488',
  '#ca8a04', '#334155', '#4f46e5', '#059669', '#c2410c', '#a21caf'
];

function randomAllocationIndex(max) {
  if (window.crypto?.getRandomValues) {
    const value = new Uint32Array(1);
    window.crypto.getRandomValues(value);
    return value[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function generateRoomColor(usedColors) {
  const available = ROOM_COLOR_PALETTE.filter(color => !usedColors.has(color));
  if (available.length) return available[randomAllocationIndex(available.length)];
  let color;
  do {
    const channel = () => 48 + randomAllocationIndex(145);
    color = `#${[channel(), channel(), channel()].map(value => value.toString(16).padStart(2, '0')).join('')}`;
  } while (usedColors.has(color));
  return color;
}

function ensureAllocationRoomColors() {
  const existing = db.roomColors;
  const colors = Object.create(null);
  const usedColors = new Set();
  let changed = false;
  db.rooms.forEach(room => {
    const savedColor = existing[room];
    const color = typeof savedColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(savedColor) &&
      !usedColors.has(savedColor.toLowerCase())
      ? savedColor
      : generateRoomColor(usedColors);
    colors[room] = color;
    usedColors.add(color.toLowerCase());
    if (savedColor !== color) changed = true;
  });
  if (Object.keys(existing).some(room => !db.rooms.includes(room))) changed = true;
  db.roomColors = colors;
  return changed;
}

function roomColor(room) {
  const color = db.roomColors?.[room];
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#64748b';
}

function renderAllocationRoomFilters() {
  const container = document.getElementById('allocation-room-filters');
  if (!container) return;
  if (!db.rooms.length) {
    container.innerHTML = '<span style="color:var(--text-muted);">أضف قاعات لتصفية الجدول حسب القاعة.</span>';
    return;
  }
  const allRoomsSelected = selectedAllocationRooms === null;
  container.innerHTML = `
    <span style="font-size:.86rem;font-weight:700;">عرض القاعات:</span>
    <button type="button" class="btn btn-outline" style="padding:.3rem .65rem;font-size:.8rem;" onclick="showAllAllocationRooms()">عرض كل القاعات</button>
    ${db.rooms.map((room, index) => `
      <label class="allocation-filter-option" style="--room-color:${roomColor(room)}">
        <input type="checkbox" ${allRoomsSelected || selectedAllocationRooms.has(room) ? 'checked' : ''}
          onchange="setAllocationRoomFilter(${index}, this.checked)">
        ${escapeHtml(room)}
      </label>`).join('')}`;
}

function showAllAllocationRooms() {
  selectedAllocationRooms = null;
  renderAllocationPage();
}

function setAllocationRoomFilter(index, checked) {
  const room = db.rooms[index];
  if (!room) return;
  if (selectedAllocationRooms === null) selectedAllocationRooms = new Set(db.rooms);
  if (checked) selectedAllocationRooms.add(room);
  else selectedAllocationRooms.delete(room);
  if (selectedAllocationRooms.size === db.rooms.length) selectedAllocationRooms = null;
  renderAllocationPage();
}

function renderAllocationMatrix() {
  const matrix = document.getElementById('allocation-matrix');
  if (!matrix) return;
  const slotsByDay = ALLOCATION_DAYS.map((_, day) => db.allocations
    .map((slot, index) => ({ slot, index }))
    .filter(item => Number(item.slot.day) === day)
    .filter(item => selectedAllocationRooms === null || selectedAllocationRooms.has(item.slot.room))
    .sort((a, b) => a.slot.startTime.localeCompare(b.slot.startTime)));

  matrix.innerHTML = ALLOCATION_DAYS.map((dayName, day) => {
    const slots = slotsByDay[day].map(({ slot, index }) => {
      const course = db.courses.find(item => item.name === slot.courseName);
      const students = course?.students || [];
      const period = slot.weekStart && slot.weekEnd
        ? `<div style="font-size:.76rem;color:var(--text-muted);margin-top:.3rem;">${escapeHtml(slot.weekStart)} — ${escapeHtml(slot.weekEnd)}</div>`
        : '';
      const roster = students.length
        ? `<ul class="allocation-students">${students.map(student => `<li>${escapeHtml(student.name || '')}</li>`).join('')}</ul>`
        : '<div class="allocation-students">لا يوجد طلاب مسجلون</div>';
      const actions = currentPermissions.has('allocations.edit') || currentPermissions.has('allocations.delete') ? `
        <div style="display:flex;gap:.4rem;margin-top:.55rem;">
          ${currentPermissions.has('allocations.edit') ? `<button class="btn btn-outline" style="padding:.2rem .45rem;font-size:.75rem;" onclick="editAllocation(${index})" title="تعديل التخصيص"><i class="fa-solid fa-pen"></i></button>` : ''}
        ${currentPermissions.has('allocations.delete') ? `<button class="btn btn-danger" style="padding:.2rem .45rem;font-size:.75rem;" onclick="deleteAllocation(${index})" title="حذف التخصيص"><i class="fa-solid fa-trash"></i></button>` : ''}
        </div>` : '';
      const colorStyle = `--room-color:${roomColor(slot.room)}`;
      return `
        <article class="allocation-slot" style="${colorStyle}">
          <strong>${escapeHtml(slot.courseName)}</strong>
          <div style="font-size:.86rem;margin-top:.25rem;"><i class="fa-regular fa-clock"></i> ${escapeHtml(slot.startTime)} - ${escapeHtml(slot.endTime)}</div>
          <div class="allocation-slot-room" style="${colorStyle};font-size:.86rem;"><i class="fa-solid fa-door-open"></i> ${escapeHtml(slot.room)}</div>
          ${period}
          <div style="font-size:.8rem;margin-top:.35rem;">${students.length} طالب</div>
          ${roster}${actions}
        </article>`;
    }).join('');
    return `<div class="allocation-day"><div class="allocation-day-title">${dayName}</div>${slots || '<span style="color:var(--text-muted);font-size:.82rem;">لا توجد حصص</span>'}</div>`;
  }).join('');
}

function renderAllocationRooms() {
  const container = document.getElementById('allocation-rooms-list');
  if (!container) return;
  container.innerHTML = db.rooms.length
    ? db.rooms.map((room, index) => `
      <span class="allocation-room-chip" style="--room-color:${roomColor(room)}">
        <span class="allocation-room-name">${escapeHtml(room)}</span>
        ${currentPermissions.has('allocations.edit') ? `<button type="button" class="btn btn-outline" style="padding:.15rem .4rem;font-size:.72rem;" onclick="renameAllocationRoom(${index})" title="تغيير اسم القاعة" aria-label="تغيير اسم القاعة ${escapeHtml(room)}"><i class="fa-solid fa-pen"></i></button>` : ''}
        ${currentPermissions.has('allocations.delete') ? `<button type="button" class="btn btn-danger" style="padding:.15rem .4rem;font-size:.72rem;" onclick="deleteAllocationRoom(${index})" aria-label="حذف ${escapeHtml(room)}"><i class="fa-solid fa-xmark"></i></button>` : ''}
      </span>`).join('')
    : '<span style="color:var(--text-muted);">لم تتم إضافة قاعات بعد.</span>';
}

function addAllocationRoom(event) {
  event.preventDefault();
  requireAllocationPermission(() => {
    const input = document.getElementById('allocation-room-name');
    const room = input.value.trim();
    if (!room) return;
    if (db.rooms.some(existing => existing.toLocaleLowerCase() === room.toLocaleLowerCase())) {
      alert('هذه القاعة موجودة بالفعل.');
      return;
    }
    db.rooms.push(room);
    db.rooms.sort((a, b) => a.localeCompare(b, 'ar'));
    db.roomColors[room] = generateRoomColor(new Set(Object.values(db.roomColors).map(color => color.toLowerCase())));
    saveDB();
    input.value = '';
    renderAllocationPage();
  });
}

function deleteAllocationRoom(index) {
  if (!hasPermission('allocations.delete')) return;
  const room = db.rooms[index];
  if (!room) return;
  if (db.allocations.some(slot => slot.room === room)) {
    alert('لا يمكن حذف القاعة قبل نقل أو حذف التخصيصات المرتبطة بها.');
    return;
  }
  requireAllocationPermission(() => {
    if (!confirm(`حذف القاعة "${room}"؟ (يمكن استرجاعه من صفحة المحذوفات)`)) return;
    db.rooms.splice(index, 1);
    delete db.roomColors[room];
    if (selectedAllocationRooms !== null) selectedAllocationRooms.delete(room);
    saveDB();
    renderAllocationPage();
  });
}

function openAllocationModal(id = '') {
  if (!currentPermissions.has('allocations.manage')) {
    alert(`ليس لديك صلاحية ${PERMISSION_LABELS['allocations.manage']}.`);
    return;
  }
  if (!db.courses.length) {
    alert('أضف مادة أولاً قبل إنشاء تخصيص.');
    return;
  }
  if (!db.rooms.length) {
    alert('أضف قاعة واحدة على الأقل قبل إنشاء تخصيص.');
    return;
  }
  const courseSelect = document.getElementById('allocation-course');
  courseSelect.innerHTML = db.courses.map(course =>
    `<option value="${escapeHtml(course.name)}">${escapeHtml(course.name)}</option>`
  ).join('');
  document.getElementById('allocation-day').innerHTML = ALLOCATION_DAYS.map((day, index) =>
    `<option value="${index}">${day}</option>`
  ).join('');
  document.getElementById('allocation-room').innerHTML = db.rooms.map(room =>
    `<option value="${escapeHtml(room)}">${escapeHtml(room)}</option>`
  ).join('');
  document.getElementById('allocation-id').value = id;
  document.getElementById('allocation-modal-title').textContent = id ? 'تعديل تخصيص مادة' : 'إضافة تخصيص مادة';
  if (id) {
    const slot = db.allocations.find(item => item.id === id);
    if (!slot) return;
    courseSelect.value = slot.courseName;
    document.getElementById('allocation-day').value = String(slot.day);
    document.getElementById('allocation-start').value = slot.startTime;
    document.getElementById('allocation-end').value = slot.endTime;
    document.getElementById('allocation-room').value = slot.room;
    document.getElementById('allocation-week-start').value = slot.weekStart || '';
    document.getElementById('allocation-week-end').value = slot.weekEnd || '';
  } else {
    document.getElementById('allocation-start').value = '09:00';
    document.getElementById('allocation-end').value = '10:00';
    document.getElementById('allocation-week-start').value = '';
    document.getElementById('allocation-week-end').value = '';
  }
  document.getElementById('modal-allocation').classList.add('open');
}

function editAllocation(index) {
  const slot = db.allocations[index];
  if (slot) openAllocationModal(slot.id);
}

function allocationDateRangesOverlap(left, right) {
  const leftStart = left.weekStart || '0000-01-01';
  const rightStart = right.weekStart || '0000-01-01';
  const leftEnd = left.weekEnd || '9999-12-31';
  const rightEnd = right.weekEnd || '9999-12-31';
  return leftStart <= rightEnd && rightStart <= leftEnd;
}

function allocationConflicts(candidate, ignoredId = '') {
  return db.allocations.find(slot =>
    slot.id !== ignoredId &&
    Number(slot.day) === candidate.day &&
    slot.room === candidate.room &&
    candidate.startTime < slot.endTime &&
    slot.startTime < candidate.endTime &&
    allocationDateRangesOverlap(candidate, slot)
  );
}

function saveAllocation() {
  const id = document.getElementById('allocation-id').value;
  const slot = {
    id: id || allocationId(),
    courseName: document.getElementById('allocation-course').value,
    day: Number(document.getElementById('allocation-day').value),
    startTime: document.getElementById('allocation-start').value,
    endTime: document.getElementById('allocation-end').value,
    room: document.getElementById('allocation-room').value,
    weekStart: document.getElementById('allocation-week-start').value,
    weekEnd: document.getElementById('allocation-week-end').value
  };
  if (!slot.courseName || !Number.isInteger(slot.day) || slot.day < 0 || slot.day >= ALLOCATION_DAYS.length ||
      !slot.startTime || !slot.endTime || slot.startTime >= slot.endTime || !slot.room) {
    alert('أدخل المادة واليوم والقاعة ووقتًا صحيحًا (وقت النهاية بعد البداية).');
    return;
  }
  if (Boolean(slot.weekStart) !== Boolean(slot.weekEnd) ||
      (slot.weekStart && slot.weekStart > slot.weekEnd)) {
    alert('أدخل تاريخ بداية ونهاية الفترة معًا، واجعل البداية قبل النهاية أو مساوية لها.');
    return;
  }
  if (!db.courses.some(course => course.name === slot.courseName) || !db.rooms.includes(slot.room)) {
    alert('المادة أو القاعة المحددة لم تعد متاحة. حدّث الصفحة واختر من جديد.');
    return;
  }
  const conflict = allocationConflicts(slot, id);
  if (conflict) {
    alert(`تعارض في ${slot.room}: توجد حصة "${conflict.courseName}" في الوقت المتداخل نفسه يوم ${ALLOCATION_DAYS[slot.day]}.`);
    return;
  }

  requireAllocationPermission(() => {
    const index = db.allocations.findIndex(item => item.id === id);
    if (index >= 0) db.allocations[index] = slot;
    else db.allocations.push(slot);
    db.allocations.sort((a, b) => Number(a.day) - Number(b.day) || a.startTime.localeCompare(b.startTime));
    saveDB();
    closeModal('modal-allocation');
    renderAllocationPage();
  });
}

function deleteAllocation(index) {
  if (!hasPermission('allocations.delete')) return;
  const slot = db.allocations[index];
  if (!slot) return;
  requireAllocationPermission(() => {
    if (!confirm(`حذف تخصيص "${slot.courseName}" يوم ${ALLOCATION_DAYS[slot.day]}؟ (يمكن استرجاعه من صفحة المحذوفات)`)) return;
    db.allocations.splice(index, 1);
    saveDB();
    renderAllocationPage();
  });
}


function renameAllocationRoom(index) {
  const oldName = db.rooms[index];
  if (oldName === undefined || !hasPermission('allocations.edit')) return;
  const input = prompt(`الاسم الجديد للقاعة "${oldName}":`, oldName);
  if (input === null) return;
  const name = input.trim();
  if (!name || name === oldName) return;
  if (name.length > 80) { alert('اسم القاعة طويل جدًا.'); return; }
  if (db.rooms.some((room, i) => i !== index && room.toLowerCase() === name.toLowerCase())) {
    alert('توجد قاعة بنفس الاسم بالفعل.');
    return;
  }
  db.rooms[index] = name;
  db.allocations.forEach(slot => { if (slot.room === oldName) slot.room = name; });
  if (db.roomColors && db.roomColors[oldName]) {
    db.roomColors[name] = db.roomColors[oldName];
    delete db.roomColors[oldName];
  }
  if (selectedAllocationRooms) {
    selectedAllocationRooms = new Set([...selectedAllocationRooms].map(room => room === oldName ? name : room));
  }
  saveDB();
  renderAllocationPage();
}
