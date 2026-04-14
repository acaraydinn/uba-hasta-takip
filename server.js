const express = require('express');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database setup
const dbDir = path.join(__dirname, 'db');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.join(dbDir, 'hasta_takip.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    surname TEXT NOT NULL,
    tc TEXT NOT NULL UNIQUE,
    age INTEGER NOT NULL,
    phone TEXT DEFAULT '',
    procedure_name TEXT NOT NULL,
    procedure_date TEXT NOT NULL,
    week2_date TEXT NOT NULL,
    week4_date TEXT NOT NULL,
    week2_completed INTEGER DEFAULT 0,
    week4_completed INTEGER DEFAULT 0,
    notes_2w TEXT DEFAULT '',
    notes_4w TEXT DEFAULT '',
    notes_general TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_patients_tc ON patients(tc);
  CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(name, surname);
  CREATE INDEX IF NOT EXISTS idx_patients_week2 ON patients(week2_date, week2_completed);
  CREATE INDEX IF NOT EXISTS idx_patients_week4 ON patients(week4_date, week4_completed);
`);

// Helper: Calculate follow-up dates
function calcFollowUpDates(dateStr) {
  const d = new Date(dateStr);
  const w2 = new Date(d);
  w2.setDate(w2.getDate() + 14);
  const w4 = new Date(d);
  w4.setDate(w4.getDate() + 28);
  return {
    week2: w2.toISOString().split('T')[0],
    week4: w4.toISOString().split('T')[0]
  };
}

// Helper: Today string
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// Helper: Week boundaries
function getWeekBounds() {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const start = new Date(now);
  start.setDate(now.getDate() + diff);
  start.setHours(0,0,0,0);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23,59,59,999);
  return {
    start: start.toISOString().split('T')[0],
    end: end.toISOString().split('T')[0]
  };
}

// ===== API Routes =====

// GET /api/patients - List all patients (with search & filter)
app.get('/api/patients', (req, res) => {
  try {
    const { search, procedure, status } = req.query;
    let query = 'SELECT * FROM patients WHERE 1=1';
    const params = [];

    if (search) {
      query += ' AND (name LIKE ? OR surname LIKE ? OR tc LIKE ? OR phone LIKE ? OR (name || \' \' || surname) LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s, s);
    }

    if (procedure) {
      query += ' AND procedure_name = ?';
      params.push(procedure);
    }

    if (status === 'pending') {
      query += ' AND (week2_completed = 0 OR week4_completed = 0)';
    } else if (status === 'completed') {
      query += ' AND week2_completed = 1 AND week4_completed = 1';
    }

    query += ' ORDER BY created_at DESC';

    const patients = db.prepare(query).all(...params);
    res.json({ success: true, data: patients });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/patients/:id - Get single patient
app.get('/api/patients/:id', (req, res) => {
  try {
    const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
    if (!patient) return res.status(404).json({ success: false, error: 'Hasta bulunamadı' });
    res.json({ success: true, data: patient });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/patients - Create patient
app.post('/api/patients', (req, res) => {
  try {
    const { name, surname, tc, age, phone, procedure_name, procedure_date, notes_general } = req.body;

    // Validation
    if (!name || !surname || !tc || !age || !procedure_name || !procedure_date) {
      return res.status(400).json({ success: false, error: 'Tüm zorunlu alanları doldurun' });
    }

    if (!/^\d{11}$/.test(tc)) {
      return res.status(400).json({ success: false, error: 'TC kimlik numarası 11 haneli olmalıdır' });
    }

    // Check duplicate TC
    const existing = db.prepare('SELECT id FROM patients WHERE tc = ?').get(tc);
    if (existing) {
      return res.status(409).json({ success: false, error: 'Bu TC kimlik numarası ile kayıtlı hasta zaten mevcut' });
    }

    const dates = calcFollowUpDates(procedure_date);

    const stmt = db.prepare(`
      INSERT INTO patients (name, surname, tc, age, phone, procedure_name, procedure_date, week2_date, week4_date, notes_general)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(name.trim(), surname.trim(), tc.trim(), age, phone || '', procedure_name, procedure_date, dates.week2, dates.week4, notes_general || '');
    const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(result.lastInsertRowid);

    res.status(201).json({ success: true, data: patient });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/patients/:id - Update patient
app.put('/api/patients/:id', (req, res) => {
  try {
    const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
    if (!patient) return res.status(404).json({ success: false, error: 'Hasta bulunamadı' });

    const updates = req.body;
    const allowed = ['name', 'surname', 'tc', 'age', 'phone', 'procedure_name', 'procedure_date',
      'week2_completed', 'week4_completed', 'notes_2w', 'notes_4w', 'notes_general'];

    const setClauses = [];
    const params = [];

    for (const key of allowed) {
      if (updates[key] !== undefined) {
        setClauses.push(`${key} = ?`);
        params.push(updates[key]);
      }
    }

    // Recalculate follow-up dates if procedure_date changed
    if (updates.procedure_date) {
      const dates = calcFollowUpDates(updates.procedure_date);
      setClauses.push('week2_date = ?', 'week4_date = ?');
      params.push(dates.week2, dates.week4);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ success: false, error: 'Güncellenecek alan bulunamadı' });
    }

    setClauses.push("updated_at = datetime('now', 'localtime')");
    params.push(req.params.id);

    db.prepare(`UPDATE patients SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);
    const updated = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/patients/:id - Delete patient
app.delete('/api/patients/:id', (req, res) => {
  try {
    const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
    if (!patient) return res.status(404).json({ success: false, error: 'Hasta bulunamadı' });

    db.prepare('DELETE FROM patients WHERE id = ?').run(req.params.id);
    res.json({ success: true, message: 'Hasta silindi' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/stats - Dashboard statistics
app.get('/api/stats', (req, res) => {
  try {
    const today = todayStr();
    const week = getWeekBounds();

    const totalPatients = db.prepare('SELECT COUNT(*) as count FROM patients').get().count;

    // This week controls (both week2 and week4 that fall this week and are not completed)
    const thisWeekControls = db.prepare(`
      SELECT COUNT(*) as count FROM (
        SELECT id FROM patients WHERE week2_date BETWEEN ? AND ? AND week2_completed = 0
        UNION ALL
        SELECT id FROM patients WHERE week4_date BETWEEN ? AND ? AND week4_completed = 0
      )
    `).get(week.start, week.end, week.start, week.end).count;

    // Today's controls
    const todayControls = db.prepare(`
      SELECT COUNT(*) as count FROM (
        SELECT id FROM patients WHERE week2_date = ? AND week2_completed = 0
        UNION ALL
        SELECT id FROM patients WHERE week4_date = ? AND week4_completed = 0
      )
    `).get(today, today).count;

    // Pending 2w
    const pending2w = db.prepare('SELECT COUNT(*) as count FROM patients WHERE week2_completed = 0').get().count;

    // Pending 4w
    const pending4w = db.prepare('SELECT COUNT(*) as count FROM patients WHERE week4_completed = 0').get().count;

    // Overdue controls
    const overdueControls = db.prepare(`
      SELECT COUNT(*) as count FROM (
        SELECT id FROM patients WHERE week2_date < ? AND week2_completed = 0
        UNION ALL
        SELECT id FROM patients WHERE week4_date < ? AND week4_completed = 0
      )
    `).get(today, today).count;

    // Completed all
    const completedAll = db.prepare('SELECT COUNT(*) as count FROM patients WHERE week2_completed = 1 AND week4_completed = 1').get().count;

    // Procedures breakdown
    const procedures = db.prepare('SELECT procedure_name, COUNT(*) as count FROM patients GROUP BY procedure_name ORDER BY count DESC').all();

    // Recent patients (last 5)
    const recentPatients = db.prepare('SELECT * FROM patients ORDER BY created_at DESC LIMIT 5').all();

    res.json({
      success: true,
      data: {
        totalPatients,
        thisWeekControls,
        todayControls,
        pending2w,
        pending4w,
        overdueControls,
        completedAll,
        procedures,
        recentPatients
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/upcoming - Upcoming controls
app.get('/api/upcoming', (req, res) => {
  try {
    const { filter } = req.query;
    const today = todayStr();
    const week = getWeekBounds();

    let controls = [];

    // Get all incomplete week2 controls
    const w2Patients = db.prepare('SELECT * FROM patients WHERE week2_completed = 0').all();
    w2Patients.forEach(p => {
      controls.push({
        ...p,
        control_week: 2,
        control_date: p.week2_date,
        is_overdue: p.week2_date < today,
        is_today: p.week2_date === today,
        is_this_week: p.week2_date >= week.start && p.week2_date <= week.end
      });
    });

    // Get all incomplete week4 controls
    const w4Patients = db.prepare('SELECT * FROM patients WHERE week4_completed = 0').all();
    w4Patients.forEach(p => {
      controls.push({
        ...p,
        control_week: 4,
        control_date: p.week4_date,
        is_overdue: p.week4_date < today,
        is_today: p.week4_date === today,
        is_this_week: p.week4_date >= week.start && p.week4_date <= week.end
      });
    });

    // Filter
    if (filter === 'today') controls = controls.filter(c => c.is_today);
    else if (filter === 'this-week') controls = controls.filter(c => c.is_this_week);
    else if (filter === 'overdue') controls = controls.filter(c => c.is_overdue);

    // Sort: overdue first, then nearest date
    controls.sort((a, b) => {
      if (a.is_overdue && !b.is_overdue) return -1;
      if (!a.is_overdue && b.is_overdue) return 1;
      return a.control_date.localeCompare(b.control_date);
    });

    res.json({ success: true, data: controls });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/procedures - List unique procedures
app.get('/api/procedures', (req, res) => {
  try {
    const procedures = db.prepare('SELECT DISTINCT procedure_name FROM patients ORDER BY procedure_name').all();
    res.json({ success: true, data: procedures.map(p => p.procedure_name) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Catch-all: serve frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  🏥 Algoloji Hasta Takip Sistemi`);
  console.log(`  ─────────────────────────────────`);
  console.log(`  🌐 http://localhost:${PORT}`);
  console.log(`  📱 Ağdaki cihazlardan erişim için IP adresinizi kullanın`);
  console.log(`  💾 Veritabanı: ${path.join(dbDir, 'hasta_takip.db')}\n`);
});
