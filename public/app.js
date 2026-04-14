// ═══════════════════════════════════════════════════════
//  ALGOLOJI HASTA TAKİP – Frontend App (API-driven)
// ═══════════════════════════════════════════════════════

const API = '';  // same-origin, empty base

// ── State ──
let currentPage = 'dashboard';
let currentPatientId = null;
let upcomingFilter = 'all';

// ── Helpers ──
const $ = s => document.getElementById(s);
const $$ = s => document.querySelectorAll(s);

const MONTHS = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const DAYS = ['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];

function fmtDate(str) {
  if (!str) return '—';
  const d = new Date(str + 'T00:00:00');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${DAYS[d.getDay()]}`;
}
function fmtShort(str) {
  if (!str) return '—';
  const parts = str.split('-');
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function daysUntil(str) {
  const today = new Date(); today.setHours(0,0,0,0);
  const d = new Date(str + 'T00:00:00');
  return Math.ceil((d - today) / 86400000);
}

const COLORS = ['#6366f1','#8b5cf6','#a855f7','#ec4899','#f43f5e','#ef4444','#f97316','#84cc16','#22c55e','#10b981','#06b6d4','#0ea5e9','#3b82f6'];
function avatarColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}
function initials(n, s) { return (n.charAt(0) + s.charAt(0)).toUpperCase(); }

// ── API ──
async function api(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(API + path, opts);
  const data = await res.json();
  if (!res.ok || !data.success) throw new Error(data.error || 'İşlem başarısız');
  return data.data;
}

// ── Toast ──
function toast(msg, type = 'ok') {
  const c = $('toasts');
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  const icons = {
    ok: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    err: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
  };
  el.innerHTML = `${icons[type] || icons.info} <span>${msg}</span>`;
  c.appendChild(el);
  setTimeout(() => { el.classList.add('exit'); setTimeout(() => el.remove(), 250); }, 3500);
}

// ── Navigation ──
function goTo(page, id) {
  $$('.page').forEach(p => p.classList.remove('active'));
  $(`page-${page}`).classList.add('active');
  $$('.nav-link').forEach(l => l.classList.toggle('active', l.dataset.page === page));
  currentPage = page;

  if (page === 'dashboard') loadDashboard();
  if (page === 'patients') loadPatients();
  if (page === 'upcoming') loadUpcoming();
  if (page === 'detail' && id) { currentPatientId = id; loadDetail(id); }
  if (page === 'add-patient') resetForm();

  // Always refresh sidebar total
  refreshSidebarTotal();

  // close mobile sidebar
  $('sidebar').classList.remove('open');
  $('sidebar-overlay').classList.remove('show');
}

async function refreshSidebarTotal() {
  try {
    const stats = await api('GET', '/api/stats');
    $('sidebar-total').textContent = stats.totalPatients;
    // Update upcoming badge
    const badge = $('nav-badge-upcoming');
    if (stats.overdueControls > 0) {
      badge.style.display = 'inline-flex';
      badge.textContent = stats.overdueControls;
    } else {
      badge.style.display = 'none';
    }
  } catch(e) {}
}

// ── Dashboard ──
async function loadDashboard() {
  try {
    const stats = await api('GET', '/api/stats');
    $('m-total').textContent = stats.totalPatients;
    $('m-week').textContent = stats.thisWeekControls;
    $('m-today').textContent = stats.todayControls;
    $('m-overdue').textContent = stats.overdueControls;
    $('m-completed').textContent = stats.completedAll;
    $('sidebar-total').textContent = stats.totalPatients;

    // Upcoming badge
    const badge = $('nav-badge-upcoming');
    if (stats.overdueControls > 0) {
      badge.style.display = 'inline-flex';
      badge.textContent = stats.overdueControls;
    } else {
      badge.style.display = 'none';
    }

    // Procedure breakdown
    const procEl = $('procedure-breakdown');
    if (stats.procedures.length === 0) {
      procEl.innerHTML = '<div class="empty-mini">Henüz veri yok</div>';
    } else {
      const maxCount = Math.max(...stats.procedures.map(p => p.count));
      procEl.innerHTML = stats.procedures.map(p => `
        <div class="proc-bar-row">
          <span class="proc-bar-name" title="${p.procedure_name}">${p.procedure_name}</span>
          <div class="proc-bar-track"><div class="proc-bar-fill" style="width:${(p.count/maxCount)*100}%"></div></div>
          <span class="proc-bar-count">${p.count}</span>
        </div>
      `).join('');
    }

    // Recent patients
    const recentEl = $('recent-patients');
    if (stats.recentPatients.length === 0) {
      recentEl.innerHTML = '<div class="empty-mini">Henüz hasta eklenmedi</div>';
    } else {
      recentEl.innerHTML = stats.recentPatients.map(p => {
        const col = avatarColor(p.name + p.surname);
        return `<div class="mini-row" onclick="goTo('detail',${p.id})">
          <div class="mini-avatar" style="background:${col}">${initials(p.name, p.surname)}</div>
          <div class="mini-info">
            <div class="mini-name">${p.name} ${p.surname}</div>
            <div class="mini-sub">${p.procedure_name} · ${fmtShort(p.procedure_date)}</div>
          </div>
        </div>`;
      }).join('');
    }
  } catch (e) {
    console.error('Dashboard error:', e);
  }
}

// ── Patients List ──
async function loadPatients() {
  try {
    const search = $('f-search').value.trim();
    const procedure = $('f-procedure').value;
    const status = $('f-status').value;

    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (procedure) params.set('procedure', procedure);
    if (status) params.set('status', status);

    const patients = await api('GET', `/api/patients?${params}`);
    const tbody = $('patients-tbody');
    const empty = $('patients-empty');
    const table = $('patients-table');

    if (patients.length === 0) {
      table.style.display = 'none';
      empty.style.display = 'flex';
      return;
    }

    table.style.display = '';
    empty.style.display = 'none';

    tbody.innerHTML = patients.map(p => {
      const col = avatarColor(p.name + p.surname);
      const status = getStatus(p);
      const w2status = getCheckStatus(p.week2_date, p.week2_completed);
      const w4status = getCheckStatus(p.week4_date, p.week4_completed);
      return `<tr onclick="goTo('detail',${p.id})">
        <td><div class="cell-name"><div class="cell-avatar" style="background:${col}">${initials(p.name,p.surname)}</div><span class="cell-name-text">${p.name} ${p.surname}</span></div></td>
        <td class="cell-tc">${p.tc}</td>
        <td class="cell-phone">${p.phone || '—'}</td>
        <td>${p.age}</td>
        <td>${p.procedure_name}</td>
        <td>${fmtShort(p.procedure_date)}</td>
        <td>${fmtShort(p.week2_date)} ${badge(w2status)}</td>
        <td>${fmtShort(p.week4_date)} ${badge(w4status)}</td>
        <td>${badge(status)}</td>
      </tr>`;
    }).join('');

    // Update procedure filter
    loadProcedureFilter();
  } catch (e) {
    console.error('Patients error:', e);
    toast('Hastalar yüklenemedi', 'err');
  }
}

async function loadProcedureFilter() {
  try {
    const procs = await api('GET', '/api/procedures');
    const sel = $('f-procedure');
    const cur = sel.value;
    sel.innerHTML = '<option value="">Tüm İşlemler</option>' +
      procs.map(p => `<option value="${p}" ${p===cur?'selected':''}>${p}</option>`).join('');
  } catch(e) {}
}

// ── Status helpers ──
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function getCheckStatus(dateStr, completed) {
  if (completed) return 'completed';
  const today = todayStr();
  if (dateStr === today) return 'today';
  if (dateStr < today) return 'overdue';
  return 'pending';
}

function getStatus(p) {
  if (p.week2_completed && p.week4_completed) return 'completed';
  const today = todayStr();
  if ((!p.week2_completed && p.week2_date < today) || (!p.week4_completed && p.week4_date < today)) return 'overdue';
  if ((!p.week2_completed && (p.week2_date === today)) || (!p.week4_completed && (p.week4_date === today))) return 'today';
  return 'pending';
}

function badge(st) {
  const labels = { pending:'Bekliyor', completed:'Tamamlandı', overdue:'Gecikmiş', today:'Bugün' };
  return `<span class="badge badge--${st}"><span class="badge-dot"></span>${labels[st]}</span>`;
}

// ── Upcoming ──
async function loadUpcoming() {
  try {
    const controls = await api('GET', `/api/upcoming?filter=${upcomingFilter}`);
    const list = $('upcoming-list');
    const empty = $('upcoming-empty');

    if (controls.length === 0) {
      list.innerHTML = '';
      empty.style.display = 'flex';
      return;
    }

    empty.style.display = 'none';
    list.innerHTML = controls.map(c => {
      const col = avatarColor(c.name + c.surname);
      const days = daysUntil(c.control_date);
      let cls = '', bHtml = '';

      if (c.is_overdue) {
        cls = 'uc--overdue';
        bHtml = `<span class="badge badge--overdue"><span class="badge-dot"></span>${Math.abs(days)} gün gecikmiş</span>`;
      } else if (c.is_today) {
        cls = 'uc--today';
        bHtml = '<span class="badge badge--today"><span class="badge-dot"></span>Bugün</span>';
      } else if (c.is_this_week) {
        cls = 'uc--week';
        bHtml = `<span class="badge badge--pending"><span class="badge-dot"></span>${days} gün sonra</span>`;
      } else {
        bHtml = `<span class="badge badge--pending">${days} gün sonra</span>`;
      }

      return `<div class="upcoming-card ${cls}" onclick="goTo('detail',${c.id})">
        <div class="uc-left">
          <div class="uc-avatar" style="background:${col}">${initials(c.name,c.surname)}</div>
          <div class="uc-info">
            <span class="uc-name">${c.name} ${c.surname}</span>
            <span class="uc-proc">${c.procedure_name}</span>
          </div>
        </div>
        <div class="uc-right">
          <div class="uc-date-wrap">
            <span class="uc-date">${fmtShort(c.control_date)}</span>
            <span class="uc-week-lbl">${c.control_week}. Hafta Kontrol</span>
          </div>
          ${bHtml}
        </div>
      </div>`;
    }).join('');
  } catch (e) {
    console.error('Upcoming error:', e);
  }
}

// ── Detail ──
async function loadDetail(id) {
  try {
    const p = await api('GET', `/api/patients/${id}`);
    const col = avatarColor(p.name + p.surname);

    $('d-avatar').style.background = col;
    $('d-avatar').textContent = initials(p.name, p.surname);
    $('d-name').textContent = `${p.name} ${p.surname}`;
    $('d-tc').textContent = `TC: ${p.tc}`;

    $('d-fields').innerHTML = `
      <div class="d-row"><span class="d-row-label">Yaş</span><span class="d-row-val">${p.age}</span></div>
      <div class="d-row"><span class="d-row-label">Telefon</span><span class="d-row-val">${p.phone || '—'}</span></div>
      <div class="d-row"><span class="d-row-label">İşlem</span><span class="d-row-val">${p.procedure_name}</span></div>
      <div class="d-row"><span class="d-row-label">İşlem Tarihi</span><span class="d-row-val">${fmtDate(p.procedure_date)}</span></div>
      <div class="d-row"><span class="d-row-label">Kayıt</span><span class="d-row-val">${p.created_at || '—'}</span></div>
    `;

    // Week 2
    $('cc-2w-date').textContent = fmtDate(p.week2_date);
    $('cc-2w-status').innerHTML = badge(getCheckStatus(p.week2_date, p.week2_completed));
    $('notes-2w').value = p.notes_2w || '';
    $('chk-2w').checked = !!p.week2_completed;

    // Week 4
    $('cc-4w-date').textContent = fmtDate(p.week4_date);
    $('cc-4w-status').innerHTML = badge(getCheckStatus(p.week4_date, p.week4_completed));
    $('notes-4w').value = p.notes_4w || '';
    $('chk-4w').checked = !!p.week4_completed;

    // General
    $('notes-gen').value = p.notes_general || '';
  } catch (e) {
    toast('Hasta bilgileri yüklenemedi', 'err');
    goTo('patients');
  }
}

async function saveNote(week) {
  if (!currentPatientId) return;
  try {
    const updates = {};
    if (week === 2) updates.notes_2w = $('notes-2w').value;
    else if (week === 4) updates.notes_4w = $('notes-4w').value;
    else updates.notes_general = $('notes-gen').value;

    await api('PUT', `/api/patients/${currentPatientId}`, updates);
    toast(week === 'gen' ? 'Genel notlar kaydedildi' : `${week}. hafta notları kaydedildi`);
  } catch (e) {
    toast('Kaydetme hatası: ' + e.message, 'err');
  }
}

// ── Form ──
function resetForm() {
  $('patient-form').reset();
  $$('.err').forEach(el => el.classList.remove('err'));
  $('custom-proc-field').style.display = 'none';
  $('followup-preview').style.display = 'none';

  // Set today as default
  const today = new Date();
  $('f-date').value = today.toISOString().split('T')[0];
  $('f-date').dispatchEvent(new Event('change'));
}

async function handleSubmit(e) {
  e.preventDefault();

  // Reset errors
  $$('.err').forEach(el => el.classList.remove('err'));

  const name = $('f-name').value.trim();
  const surname = $('f-surname').value.trim();
  const tc = $('f-tc').value.trim();
  const age = $('f-age').value;
  const phone = $('f-phone').value.trim();
  const procSelect = $('f-proc').value;
  const customProc = $('f-custom-proc').value.trim();
  const date = $('f-date').value;
  const notes = $('f-notes').value.trim();

  let valid = true;
  if (!name) { $('f-name').classList.add('err'); valid = false; }
  if (!surname) { $('f-surname').classList.add('err'); valid = false; }
  if (!tc || !/^\d{11}$/.test(tc)) { $('f-tc').classList.add('err'); valid = false; }
  if (!age || age < 0 || age > 150) { $('f-age').classList.add('err'); valid = false; }
  if (!procSelect) { $('f-proc').classList.add('err'); valid = false; }
  if (procSelect === 'other' && !customProc) { $('f-custom-proc').classList.add('err'); valid = false; }
  if (!date) { $('f-date').classList.add('err'); valid = false; }

  if (!valid) { toast('Lütfen zorunlu alanları doldurun', 'err'); return; }

  const procedure_name = procSelect === 'other' ? customProc : procSelect;

  try {
    $('form-submit-btn').disabled = true;
    const patient = await api('POST', '/api/patients', {
      name, surname, tc, age: parseInt(age), phone,
      procedure_name, procedure_date: date, notes_general: notes
    });
    toast(`${patient.name} ${patient.surname} başarıyla kaydedildi`);
    goTo('patients');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    $('form-submit-btn').disabled = false;
  }
}

// ── Init ──
document.addEventListener('DOMContentLoaded', () => {
  // Set current date
  const now = new Date();
  $('header-date').textContent = `${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;

  // Navigation
  $$('.nav-link').forEach(link => {
    link.addEventListener('click', e => {
      e.preventDefault();
      goTo(link.dataset.page);
    });
  });

  // Mobile hamburger
  $('hamburger').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
    $('sidebar-overlay').classList.toggle('show');
  });
  $('sidebar-overlay').addEventListener('click', () => {
    $('sidebar').classList.remove('open');
    $('sidebar-overlay').classList.remove('show');
  });

  // Global search
  let searchTimeout;
  $('global-search').addEventListener('input', e => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      const val = e.target.value.trim();
      if (val.length > 0) {
        $('f-search').value = val;
        goTo('patients');
      }
    }, 300);
  });

  // Patient list filters
  $('f-search').addEventListener('input', debounce(loadPatients, 300));
  $('f-procedure').addEventListener('change', loadPatients);
  $('f-status').addEventListener('change', loadPatients);

  // Procedure select: show custom field
  $('f-proc').addEventListener('change', e => {
    $('custom-proc-field').style.display = e.target.value === 'other' ? 'flex' : 'none';
  });

  // Date change: show preview
  $('f-date').addEventListener('change', e => {
    const prev = $('followup-preview');
    if (e.target.value) {
      const d = new Date(e.target.value);
      const w2 = new Date(d); w2.setDate(w2.getDate() + 14);
      const w4 = new Date(d); w4.setDate(w4.getDate() + 28);
      $('prev-2w').textContent = fmtDate(w2.toISOString().split('T')[0]);
      $('prev-4w').textContent = fmtDate(w4.toISOString().split('T')[0]);
      prev.style.display = 'grid';
    } else {
      prev.style.display = 'none';
    }
  });

  // Form submit
  $('patient-form').addEventListener('submit', handleSubmit);

  // Checkboxes on detail
  $('chk-2w').addEventListener('change', async e => {
    if (!currentPatientId) return;
    try {
      await api('PUT', `/api/patients/${currentPatientId}`, { week2_completed: e.target.checked ? 1 : 0 });
      loadDetail(currentPatientId);
      toast(e.target.checked ? '2. hafta kontrol tamamlandı' : '2. hafta kontrol geri alındı', 'info');
    } catch (err) { toast(err.message, 'err'); }
  });

  $('chk-4w').addEventListener('change', async e => {
    if (!currentPatientId) return;
    try {
      await api('PUT', `/api/patients/${currentPatientId}`, { week4_completed: e.target.checked ? 1 : 0 });
      loadDetail(currentPatientId);
      toast(e.target.checked ? '4. hafta kontrol tamamlandı' : '4. hafta kontrol geri alındı', 'info');
    } catch (err) { toast(err.message, 'err'); }
  });

  // Delete patient
  $('btn-delete').addEventListener('click', () => $('modal-delete').classList.add('show'));
  $('modal-cancel').addEventListener('click', () => $('modal-delete').classList.remove('show'));
  $('modal-confirm').addEventListener('click', async () => {
    if (!currentPatientId) return;
    try {
      await api('DELETE', `/api/patients/${currentPatientId}`);
      $('modal-delete').classList.remove('show');
      toast('Hasta silindi', 'err');
      goTo('patients');
    } catch (e) { toast(e.message, 'err'); }
  });

  // Upcoming tabs
  $$('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      upcomingFilter = tab.dataset.filter;
      loadUpcoming();
    });
  });

  // Set initial default date
  $('f-date').value = now.toISOString().split('T')[0];
  $('f-date').dispatchEvent(new Event('change'));

  // Initial load
  loadDashboard();
});

function debounce(fn, ms) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}
