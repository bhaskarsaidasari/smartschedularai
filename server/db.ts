import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashSecretArgon2id } from './security.ts';

export type UserRole = 'student' | 'faculty' | 'admin';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'smartsched.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      student_id TEXT PRIMARY KEY,
      student_name TEXT NOT NULL,
      college_email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      department TEXT NOT NULL,
      year INTEGER NOT NULL,
      semester INTEGER NOT NULL,
      batch_id TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 1,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS faculty (
      faculty_id TEXT PRIMARY KEY,
      faculty_name TEXT NOT NULL,
      college_email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      department TEXT NOT NULL,
      expertise TEXT NOT NULL,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS faculty_credentials (
      credential_id TEXT PRIMARY KEY,
      faculty_id TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      key_status TEXT NOT NULL CHECK (key_status IN ('active', 'revoked')),
      issued_at TEXT NOT NULL,
      revoked_at TEXT,
      issued_by_admin_id TEXT NOT NULL,
      last_login_at TEXT,
      FOREIGN KEY (faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_faculty_credentials_faculty ON faculty_credentials(faculty_id, issued_at DESC);

    CREATE TABLE IF NOT EXISTS administrators (
      admin_id TEXT PRIMARY KEY,
      admin_email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      secret_hash TEXT NOT NULL,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'deactivated')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_email TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL CHECK (user_role IN ('student', 'faculty', 'admin')),
      credential_id TEXT,
      department TEXT,
      csrf_token TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, user_role);
    CREATE INDEX IF NOT EXISTS idx_sessions_active ON sessions(revoked_at, expires_at);

    CREATE TABLE IF NOT EXISTS authentication_logs (
      log_id TEXT PRIMARY KEY,
      user_id TEXT,
      user_email TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success', 'failure', 'blocked', 'revoked')),
      details TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credential_audit_logs (
      log_id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      target_role TEXT NOT NULL,
      action TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      description TEXT NOT NULL
    );

    -- Enforce immutable audit & authentication logs at database layer
    CREATE TRIGGER IF NOT EXISTS trg_auth_logs_no_update
    BEFORE UPDATE ON authentication_logs
    BEGIN
      SELECT RAISE(ABORT, 'authentication_logs are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_auth_logs_no_delete
    BEFORE DELETE ON authentication_logs
    BEGIN
      SELECT RAISE(ABORT, 'authentication_logs are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
    BEFORE UPDATE ON credential_audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'credential_audit_logs are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
    BEFORE DELETE ON credential_audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'credential_audit_logs are immutable');
    END;

    -- SmartSched AI Core Scheduling Modules
    CREATE TABLE IF NOT EXISTS timetables (
      slot_id TEXT PRIMARY KEY,
      department TEXT NOT NULL,
      year INTEGER NOT NULL,
      semester INTEGER NOT NULL,
      batch_id TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      course_code TEXT NOT NULL,
      course_name TEXT NOT NULL,
      room TEXT NOT NULL,
      faculty_id TEXT NOT NULL,
      slot_type TEXT NOT NULL CHECK (slot_type IN ('Lecture', 'Lab', 'Seminar')),
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'substituted', 'cancelled')),
      FOREIGN KEY (faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      leave_id TEXT PRIMARY KEY,
      faculty_id TEXT NOT NULL,
      faculty_name TEXT NOT NULL,
      department TEXT NOT NULL,
      leave_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      affected_slot_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      reviewed_by_admin_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS substitutions (
      sub_id TEXT PRIMARY KEY,
      leave_id TEXT,
      slot_id TEXT NOT NULL,
      original_faculty_id TEXT NOT NULL,
      substitute_faculty_id TEXT NOT NULL,
      sub_date TEXT NOT NULL,
      department TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      course_code TEXT NOT NULL,
      course_name TEXT NOT NULL,
      time_window TEXT NOT NULL,
      room TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'completed', 'cancelled')),
      assigned_by_admin_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (slot_id) REFERENCES timetables(slot_id) ON DELETE CASCADE,
      FOREIGN KEY (original_faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT,
      FOREIGN KEY (substitute_faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS rooms (
      room_id TEXT PRIMARY KEY,
      room_name TEXT NOT NULL UNIQUE,
      room_type TEXT NOT NULL CHECK (room_type IN ('Lecture Hall', 'Lab', 'Seminar Room')),
      capacity INTEGER NOT NULL,
      suitable_for TEXT NOT NULL,
      department TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'maintenance', 'interrupted'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      notification_id TEXT PRIMARY KEY,
      recipient_id TEXT,
      recipient_role TEXT NOT NULL CHECK (recipient_role IN ('student', 'faculty', 'admin', 'all')),
      department TEXT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  // Non-destructive migration for timetables: add class_size, lab_requirement, interruption_reason, and allow 'interrupted' status
  const ttCols = db.prepare('PRAGMA table_info(timetables)').all() as Array<{ name: string }>;
  const ttColNames = new Set(ttCols.map((c) => c.name));
  const ttSqlRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'timetables'")
    .get() as { sql: string } | undefined;

  if (!ttColNames.has('class_size') || !ttSqlRow?.sql.includes('interrupted')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE timetables_v2 (
          slot_id TEXT PRIMARY KEY,
          department TEXT NOT NULL,
          year INTEGER NOT NULL,
          semester INTEGER NOT NULL,
          batch_id TEXT NOT NULL,
          day_of_week TEXT NOT NULL,
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          course_code TEXT NOT NULL,
          course_name TEXT NOT NULL,
          room TEXT NOT NULL,
          faculty_id TEXT NOT NULL,
          slot_type TEXT NOT NULL CHECK (slot_type IN ('Lecture', 'Lab', 'Seminar')),
          status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'substituted', 'cancelled', 'interrupted')),
          class_size INTEGER NOT NULL DEFAULT 50,
          lab_requirement TEXT,
          interruption_reason TEXT,
          FOREIGN KEY (faculty_id) REFERENCES faculty(faculty_id) ON DELETE RESTRICT
        );
      `);
      const hasClassSize = ttColNames.has('class_size');
      const hasLabReq = ttColNames.has('lab_requirement');
      const hasIntReason = ttColNames.has('interruption_reason');
      db.exec(`
        INSERT INTO timetables_v2 (
          slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
          course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement, interruption_reason
        )
        SELECT
          slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
          course_code, course_name, room, faculty_id, slot_type, status,
          ${hasClassSize ? 'class_size' : "CASE WHEN slot_type = 'Lab' THEN 36 WHEN slot_type = 'Seminar' THEN 28 ELSE 56 END"},
          ${hasLabReq ? 'lab_requirement' : "CASE WHEN slot_type = 'Lab' THEN course_name ELSE NULL END"},
          ${hasIntReason ? 'interruption_reason' : 'NULL'}
        FROM timetables;
      `);
      db.exec('DROP TABLE timetables;');
      db.exec('ALTER TABLE timetables_v2 RENAME TO timetables;');
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Non-destructive migration for leave_requests: add approval_source and ai_note
  const lrCols = db.prepare('PRAGMA table_info(leave_requests)').all() as Array<{ name: string }>;
  const lrColNames = new Set(lrCols.map((c) => c.name));
  if (!lrColNames.has('approval_source')) {
    db.exec("ALTER TABLE leave_requests ADD COLUMN approval_source TEXT NOT NULL DEFAULT 'manual';");
  }
  if (!lrColNames.has('ai_note')) {
    db.exec('ALTER TABLE leave_requests ADD COLUMN ai_note TEXT;');
  }
  if (!lrColNames.has('leave_category')) {
    db.exec("ALTER TABLE leave_requests ADD COLUMN leave_category TEXT NOT NULL DEFAULT 'casual';");
    db.exec(`
      UPDATE leave_requests
      SET leave_category = CASE
        WHEN lower(reason) LIKE '%sick%' OR lower(reason) LIKE '%medical%' OR lower(reason) LIKE '%hospital%' OR lower(reason) LIKE '%fever%' THEN 'sick'
        WHEN lower(reason) LIKE '%emerg%' OR lower(reason) LIKE '%urgent%' OR lower(reason) LIKE '%accident%' OR lower(reason) LIKE '%family crisis%' THEN 'emergency'
        ELSE 'casual'
      END;
    `);
  }

  // Non-destructive migration for timetables: track original_faculty_id when substituted
  const ttColsLatest = db.prepare('PRAGMA table_info(timetables)').all() as Array<{ name: string }>;
  const ttColNamesLatest = new Set(ttColsLatest.map((c) => c.name));
  if (!ttColNamesLatest.has('original_faculty_id')) {
    db.exec('ALTER TABLE timetables ADD COLUMN original_faculty_id TEXT;');
  }

  // Non-destructive migration for substitutions: store AI compatibility and workload metrics
  const subCols = db.prepare('PRAGMA table_info(substitutions)').all() as Array<{ name: string }>;
  const subColNames = new Set(subCols.map((c) => c.name));
  if (!subColNames.has('compatibility_score')) {
    db.exec('ALTER TABLE substitutions ADD COLUMN compatibility_score INTEGER;');
  }
  if (!subColNames.has('subject_match_score')) {
    db.exec('ALTER TABLE substitutions ADD COLUMN subject_match_score INTEGER;');
  }
  if (!subColNames.has('workload_score')) {
    db.exec('ALTER TABLE substitutions ADD COLUMN workload_score INTEGER;');
  }
  if (!subColNames.has('ai_reason')) {
    db.exec('ALTER TABLE substitutions ADD COLUMN ai_reason TEXT;');
  }

  // Non-destructive migration for students: unique registration_number, section (50 regular + 10 lateral), entry_type
  const stuCols = db.prepare('PRAGMA table_info(students)').all() as Array<{ name: string }>;
  const stuColNames = new Set(stuCols.map((c) => c.name));
  if (!stuColNames.has('registration_number')) {
    db.exec('ALTER TABLE students ADD COLUMN registration_number TEXT;');
  }
  if (!stuColNames.has('section')) {
    db.exec("ALTER TABLE students ADD COLUMN section TEXT NOT NULL DEFAULT 'Sec-A';");
  }
  if (!stuColNames.has('entry_type')) {
    db.exec("ALTER TABLE students ADD COLUMN entry_type TEXT NOT NULL DEFAULT 'regular';");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_students_reg_num ON students(registration_number) WHERE registration_number IS NOT NULL AND registration_number != '';",
  );
}

export const SECTION_REGULAR_CAPACITY = 50;
export const SECTION_LATERAL_CAPACITY = 10;
export const SECTION_TOTAL_CAPACITY = SECTION_REGULAR_CAPACITY + SECTION_LATERAL_CAPACITY;

export function formatSectionLabel(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^sec[-\s]?([a-z])(?:-b([12]))?$/i);
  if (match) {
    return match[2] ? `Sec-${match[1].toUpperCase()}-B${match[2]}` : `Sec-${match[1].toUpperCase()}`;
  }
  if (/^[a-z]$/i.test(trimmed)) return `Sec-${trimmed.toUpperCase()}`;
  return trimmed;
}

export function getSectionLetter(index: number): string {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Sec-${label}`;
}

export interface SectionSummary {
  department: string;
  year: number;
  section: string;
  regularCount: number;
  regularCapacity: number;
  lateralCount: number;
  lateralCapacity: number;
  totalCount: number;
  totalCapacity: number;
  regularRemaining: number;
  lateralRemaining: number;
}

export function getSectionSummaries(): SectionSummary[] {
  const rows = db
    .prepare(
      `SELECT department, year, section,
              SUM(CASE WHEN entry_type = 'lateral' THEN 0 ELSE 1 END) as regular_count,
              SUM(CASE WHEN entry_type = 'lateral' THEN 1 ELSE 0 END) as lateral_count
       FROM students
       WHERE account_status = 'active'
       GROUP BY department, year, section
       ORDER BY department ASC, year ASC, section ASC`,
    )
    .all() as Array<{
    department: string;
    year: number;
    section: string;
    regular_count: number;
    lateral_count: number;
  }>;

  return rows.map((r) => {
    const reg = Number(r.regular_count || 0);
    const lat = Number(r.lateral_count || 0);
    return {
      department: r.department,
      year: r.year,
      section: r.section,
      regularCount: reg,
      regularCapacity: SECTION_REGULAR_CAPACITY,
      lateralCount: lat,
      lateralCapacity: SECTION_LATERAL_CAPACITY,
      totalCount: reg + lat,
      totalCapacity: SECTION_TOTAL_CAPACITY,
      regularRemaining: Math.max(0, SECTION_REGULAR_CAPACITY - reg),
      lateralRemaining: Math.max(0, SECTION_LATERAL_CAPACITY - lat),
    };
  });
}

export function assignStudentSection(
  department: string,
  year: number,
  entryType: 'regular' | 'lateral',
  preferredSection?: string | null,
): { ok: true; section: string; regularCount: number; lateralCount: number } | { ok: false; error: string } {
  const rows = db
    .prepare(
      `SELECT section,
              SUM(CASE WHEN entry_type = 'lateral' THEN 0 ELSE 1 END) as regular_count,
              SUM(CASE WHEN entry_type = 'lateral' THEN 1 ELSE 0 END) as lateral_count
       FROM students
       WHERE department = ? AND year = ? AND account_status = 'active'
       GROUP BY section`,
    )
    .all(department, year) as Array<{ section: string; regular_count: number; lateral_count: number }>;

  const countMap = new Map<string, { reg: number; lat: number }>();
  for (const r of rows) {
    countMap.set(formatSectionLabel(r.section), {
      reg: Number(r.regular_count || 0),
      lat: Number(r.lateral_count || 0),
    });
  }

  if (preferredSection && preferredSection.trim() !== '') {
    const target = formatSectionLabel(preferredSection);
    const counts = countMap.get(target) || { reg: 0, lat: 0 };
    if (entryType === 'regular' && counts.reg >= SECTION_REGULAR_CAPACITY) {
      return {
        ok: false,
        error: `${department} Year ${year} ${target} has reached its regular student limit (${SECTION_REGULAR_CAPACITY}/${SECTION_REGULAR_CAPACITY}). Leave Section blank to auto-assign the next section.`,
      };
    }
    if (entryType === 'lateral' && counts.lat >= SECTION_LATERAL_CAPACITY) {
      return {
        ok: false,
        error: `${department} Year ${year} ${target} has reached its lateral entry limit (${SECTION_LATERAL_CAPACITY}/${SECTION_LATERAL_CAPACITY}). Leave Section blank to auto-assign the next section.`,
      };
    }
    return {
      ok: true,
      section: target,
      regularCount: counts.reg + (entryType === 'regular' ? 1 : 0),
      lateralCount: counts.lat + (entryType === 'lateral' ? 1 : 0),
    };
  }

  for (let i = 0; i < 26; i++) {
    const sec = getSectionLetter(i);
    const counts = countMap.get(sec) || { reg: 0, lat: 0 };
    if (entryType === 'regular' && counts.reg < SECTION_REGULAR_CAPACITY) {
      return { ok: true, section: sec, regularCount: counts.reg + 1, lateralCount: counts.lat };
    }
    if (entryType === 'lateral' && counts.lat < SECTION_LATERAL_CAPACITY) {
      return { ok: true, section: sec, regularCount: counts.reg, lateralCount: counts.lat + 1 };
    }
  }

  return { ok: false, error: `No available section capacity left for ${department} Year ${year}.` };
}

export function getBranchCode(department: string): string {
  const lower = department.toLowerCase();
  if (lower.includes('computer')) return 'cse';
  if (lower.includes('electronic')) return 'ece';
  if (lower.includes('mechanical')) return 'mech';
  if (lower.includes('civil')) return 'civil';
  return lower.replace(/[^a-z0-9]/g, '').slice(0, 6) || 'dept';
}

export function formatStudentEmail(fullName: string, year: number, department: string): string {
  const slug = fullName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'student';
  return `${slug}.${year}.${getBranchCode(department)}@email.com`;
}

export function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function logAuthEvent(params: {
  userId?: string | null;
  userEmail: string;
  userRole: string;
  action: string;
  status: 'success' | 'failure' | 'blocked' | 'revoked';
  details: string;
}): void {
  const stmt = db.prepare(`
    INSERT INTO authentication_logs (log_id, user_id, user_email, user_role, action, timestamp, status, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    makeId('AUTH'),
    params.userId ?? null,
    params.userEmail,
    params.userRole,
    params.action,
    new Date().toISOString(),
    params.status,
    params.details,
  );
}

export function logAuditEvent(params: {
  adminId: string;
  targetUserId: string;
  targetRole: string;
  action: string;
  description: string;
}): void {
  const stmt = db.prepare(`
    INSERT INTO credential_audit_logs (log_id, admin_id, target_user_id, target_role, action, timestamp, description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    makeId('AUD'),
    params.adminId,
    params.targetUserId,
    params.targetRole,
    params.action,
    new Date().toISOString(),
    params.description,
  );
}

export function createNotification(params: {
  recipientId?: string | null;
  recipientRole: 'student' | 'faculty' | 'admin' | 'all';
  department?: string | null;
  category: string;
  title: string;
  message: string;
}): void {
  const stmt = db.prepare(`
    INSERT INTO notifications (notification_id, recipient_id, recipient_role, department, category, title, message, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  stmt.run(
    makeId('NTF'),
    params.recipientId ?? null,
    params.recipientRole,
    params.department ?? null,
    params.category,
    params.title,
    params.message,
    new Date().toISOString(),
  );
}

export function revokeUserSessions(userId: string, userRole: UserRole, reason: string): number {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    UPDATE sessions
    SET revoked_at = ?, revoked_reason = ?
    WHERE user_id = ? AND user_role = ? AND revoked_at IS NULL
  `);
  const result = stmt.run(now, reason, userId, userRole);
  return Number(result.changes || 0);
}

export async function syncEnvAdminAndSeed(): Promise<void> {
  const now = new Date().toISOString();

  // If ADMIN_SECRET is supplied in environment, it always overrides/configures the admin account
  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envAdminSecret = process.env.ADMIN_SECRET || '';
  if (envAdminEmail && envAdminSecret && envAdminSecret.length >= 12) {
    const existing = db
      .prepare('SELECT admin_id FROM administrators WHERE lower(admin_email) = ?')
      .get(envAdminEmail) as { admin_id: string } | undefined;
    const secretHash = await hashSecretArgon2id(envAdminSecret);
    if (existing) {
      db.prepare('UPDATE administrators SET secret_hash = ?, account_status = ?, updated_at = ? WHERE admin_id = ?').run(
        secretHash,
        'active',
        now,
        existing.admin_id,
      );
    } else {
      db.prepare(
        'INSERT INTO administrators (admin_id, admin_email, secret_hash, account_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run('ADM-ENV-01', envAdminEmail, secretHash, 'active', now, now);
    }
  }

  // Seed rooms with realistic class/lab sizes and lab suitability (idempotent)
  seedRoomsIfEmpty();

  // Migrate legacy seeded student emails/batches/passwords to A24126551066 & fullname.year.branch@email.com format
  await migrateLegacyStudentBatchesAndEmails();

  // Seed initial institutional records only once when empty
  const facultyCount = (db.prepare('SELECT COUNT(*) as count FROM faculty').get() as { count: number }).count;
  if (facultyCount > 0) {
    seedRichTimetableAndCategorizedLeaves();
    return;
  }

  const facultySeed = [
    ['FAC-101', 'Dr. Elena Rostova', 'e.rostova@smartsched.edu', 'Computer Science', 'Distributed Systems, Algorithms, Systems Lab, Operating Systems'],
    ['FAC-102', 'Prof. Marcus Chen', 'm.chen@smartsched.edu', 'Computer Science', 'Machine Learning, Databases, Distributed Systems, Systems Lab'],
    ['FAC-103', 'Dr. Priya Nair', 'p.nair@smartsched.edu', 'Electronics', 'VLSI Design, Signal Processing, Embedded Systems'],
    ['FAC-104', 'Dr. David Okafor', 'd.okafor@smartsched.edu', 'Electronics', 'Embedded Systems, Control Theory, Signal Processing, VLSI'],
    ['FAC-105', 'Prof. Hannah Lindqvist', 'h.lindqvist@smartsched.edu', 'Mechanical', 'Thermodynamics, CAD Systems, Simulation Workshop'],
  ];

  const insertFaculty = db.prepare(`
    INSERT INTO faculty (faculty_id, faculty_name, college_email, department, expertise, account_status, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?)
  `);
  for (const f of facultySeed) {
    insertFaculty.run(f[0], f[1], f[2], f[3], f[4], now);
  }

  // Seed student directory with unique registration numbers, fullname.year.branch@email.com, Sec-A (50 reg + 10 lat), and default password = registration_number
  const studentSeed: Array<[string, string, string, string, number, number, string, string, string]> = [
    ['STU-2026-01', 'Aarav Kulkarni', formatStudentEmail('Aarav Kulkarni', 3, 'Computer Science'), 'Computer Science', 3, 5, 'A24126551066', 'Sec-A', 'regular'],
    ['STU-2026-02', 'Maya Patel', formatStudentEmail('Maya Patel', 3, 'Computer Science'), 'Computer Science', 3, 5, 'A24126551067', 'Sec-A', 'regular'],
    ['STU-2026-03', 'Liam Vance', formatStudentEmail('Liam Vance', 2, 'Electronics'), 'Electronics', 2, 4, 'A24126551068', 'Sec-A', 'regular'],
    ['STU-2026-04', 'Sofia Morales', formatStudentEmail('Sofia Morales', 4, 'Mechanical'), 'Mechanical', 4, 7, 'A24126551069', 'Sec-A', 'regular'],
  ];

  const insertStudent = db.prepare(`
    INSERT INTO students (
      student_id, student_name, college_email, password_hash, department, year, semester,
      batch_id, registration_number, section, entry_type,
      must_change_password, account_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)
  `);
  for (const s of studentSeed) {
    const regDefaultHash = await hashSecretArgon2id(s[6]);
    insertStudent.run(s[0], s[1], s[2], regDefaultHash, s[3], s[4], s[5], s[7], s[6], s[7], s[8], now, now);
  }

  // Seed timetables across departments with Section IDs (50 regular + 10 lateral = 60 max per section)
  const timetableSeed = [
    ['SLT-01', 'Computer Science', 3, 5, 'Sec-A', 'Monday', '09:00', '10:00', 'CS301', 'Distributed Systems', 'Hall A-204', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-02', 'Computer Science', 3, 5, 'Sec-A', 'Monday', '10:15', '11:15', 'CS304', 'Database Internals', 'Hall A-204', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-03', 'Computer Science', 3, 5, 'Sec-A', 'Tuesday', '11:30', '13:30', 'CS311', 'Systems Lab', 'Lab C-102', 'FAC-101', 'Lab', 'scheduled', 38, 'Systems Lab'],
    ['SLT-04', 'Computer Science', 3, 5, 'Sec-A', 'Wednesday', '09:00', '10:00', 'CS308', 'Machine Learning Foundations', 'Hall A-210', 'FAC-102', 'Lecture', 'scheduled', 58, null],
    ['SLT-05', 'Computer Science', 3, 5, 'Sec-A', 'Thursday', '14:00', '15:00', 'CS301', 'Distributed Systems Seminar', 'Room B-115', 'FAC-101', 'Seminar', 'scheduled', 28, null],
    ['SLT-06', 'Electronics', 2, 4, 'Sec-A', 'Monday', '09:00', '10:00', 'EC202', 'Digital Signal Processing', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 54, null],
    ['SLT-07', 'Electronics', 2, 4, 'Sec-A', 'Tuesday', '10:15', '12:15', 'EC214', 'Embedded Systems Lab', 'Lab E-304', 'FAC-104', 'Lab', 'scheduled', 32, 'Embedded Systems'],
    ['SLT-08', 'Electronics', 2, 4, 'Sec-A', 'Wednesday', '11:30', '12:30', 'EC205', 'VLSI Fundamentals', 'Hall E-104', 'FAC-103', 'Lecture', 'scheduled', 52, null],
    ['SLT-09', 'Mechanical', 4, 7, 'Sec-A', 'Monday', '10:15', '11:15', 'ME401', 'Applied Thermodynamics', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 48, null],
    ['SLT-10', 'Mechanical', 4, 7, 'Sec-A', 'Thursday', '09:00', '11:00', 'ME412', 'CAD Simulation Workshop', 'Studio M-108', 'FAC-105', 'Lab', 'scheduled', 30, 'CAD Simulation'],
  ];

  const insertSlot = db.prepare(`
    INSERT INTO timetables (
      slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
      course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const t of timetableSeed) {
    insertSlot.run(...t);
  }

  // Seed one pending faculty leave request
  db.prepare(`
    INSERT INTO leave_requests (
      leave_id, faculty_id, faculty_name, department, leave_date, reason, affected_slot_id, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    'LV-401',
    'FAC-101',
    'Dr. Elena Rostova',
    'Computer Science',
    '2027-01-04',
    'Keynote speaker at IEEE Distributed Systems Symposium',
    'SLT-01',
    now,
    now,
  );

  // Seed initial institutional notifications
  createNotification({
    recipientRole: 'admin',
    category: 'Credential Policy',
    title: 'Initial faculty access keys pending issuance',
    message: '5 seeded faculty profiles do not yet have an active access key. Issue keys from Credential Management.',
  });
  createNotification({
    recipientRole: 'admin',
    category: 'Leave Request',
    title: 'Leave request submitted by Dr. Elena Rostova',
    message: 'Request LV-401 affects CS301 Distributed Systems on 2027-01-04.',
  });
  createNotification({
    recipientRole: 'student',
    department: 'Computer Science',
    category: 'Timetable',
    title: 'Spring timetable published for Year 3 Sec-A',
    message: 'Weekly lectures, lab sessions, and seminar slots are now live on your dashboard.',
  });

  seedRichTimetableAndCategorizedLeaves();
}

function seedRichTimetableAndCategorizedLeaves(): void {
  const richSlots: Array<[string, string, number, number, string, string, string, string, string, string, string, string, string, string, number, string | null]> = [
    // Computer Science — Year 3, Sem 5, Sec-A (complete Mon-Sat schedule + parallel split labs)
    ['SLT-11', 'Computer Science', 3, 5, 'Sec-A', 'Monday', '11:30', '12:30', 'CS306', 'Computer Networks', 'Hall A-210', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-12', 'Computer Science', 3, 5, 'Sec-A', 'Monday', '14:00', '15:00', 'CS308', 'Machine Learning Foundations', 'Hall A-204', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-13', 'Computer Science', 3, 5, 'Sec-A', 'Monday', '15:15', '16:15', 'CS309', 'Operating Systems', 'Hall A-210', 'FAC-101', 'Lecture', 'scheduled', 58, null],
    ['SLT-14', 'Computer Science', 3, 5, 'Sec-A', 'Tuesday', '09:00', '10:00', 'CS304', 'Database Internals', 'Hall A-204', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-15', 'Computer Science', 3, 5, 'Sec-A', 'Tuesday', '10:15', '11:15', 'CS306', 'Computer Networks', 'Hall A-210', 'FAC-101', 'Lecture', 'scheduled', 58, null],
    ['SLT-16', 'Computer Science', 3, 5, 'Sec-A', 'Tuesday', '14:00', '15:00', 'CS310', 'Design & Analysis of Algorithms', 'Hall A-204', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-17', 'Computer Science', 3, 5, 'Sec-A', 'Tuesday', '15:15', '16:15', 'CS319', 'Technical Seminar', 'Room B-115', 'FAC-102', 'Seminar', 'scheduled', 30, null],
    ['SLT-18', 'Computer Science', 3, 5, 'Sec-A', 'Wednesday', '10:15', '11:15', 'CS301', 'Distributed Systems', 'Hall A-204', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-19', 'Computer Science', 3, 5, 'Sec-A', 'Wednesday', '11:30', '12:30', 'CS309', 'Operating Systems', 'Hall A-210', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-20', 'Computer Science', 3, 5, 'Sec-A-B1', 'Wednesday', '14:00', '16:00', 'CS314', 'ML Computing Lab', 'Lab C-106', 'FAC-102', 'Lab', 'scheduled', 30, 'Machine Learning Lab'],
    ['SLT-21', 'Computer Science', 3, 5, 'Sec-A-B2', 'Wednesday', '14:00', '16:00', 'CS312', 'Database Systems Lab', 'Lab C-102', 'FAC-101', 'Lab', 'scheduled', 30, 'Databases'],
    ['SLT-22', 'Computer Science', 3, 5, 'Sec-A', 'Thursday', '09:00', '10:00', 'CS309', 'Operating Systems', 'Hall A-204', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-23', 'Computer Science', 3, 5, 'Sec-A', 'Thursday', '10:15', '11:15', 'CS304', 'Database Internals', 'Hall A-210', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-24', 'Computer Science', 3, 5, 'Sec-A', 'Thursday', '11:30', '12:30', 'CS306', 'Computer Networks', 'Hall A-204', 'FAC-101', 'Lecture', 'scheduled', 58, null],
    ['SLT-25', 'Computer Science', 3, 5, 'Sec-A', 'Thursday', '15:15', '16:15', 'CS310', 'Design & Analysis of Algorithms', 'Hall A-210', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-26', 'Computer Science', 3, 5, 'Sec-A', 'Friday', '09:00', '10:00', 'CS310', 'Design & Analysis of Algorithms', 'Hall A-204', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-27', 'Computer Science', 3, 5, 'Sec-A', 'Friday', '10:15', '11:15', 'CS308', 'Machine Learning Foundations', 'Hall A-210', 'FAC-102', 'Lecture', 'scheduled', 60, null],
    ['SLT-28', 'Computer Science', 3, 5, 'Sec-A', 'Friday', '11:30', '12:30', 'CS301', 'Distributed Systems', 'Auditorium A-301', 'FAC-101', 'Lecture', 'scheduled', 60, null],
    ['SLT-29', 'Computer Science', 3, 5, 'Sec-A-B1', 'Friday', '14:00', '16:00', 'CS315', 'CN Lab', 'Lab C-102', 'FAC-102', 'Lab', 'scheduled', 30, 'Networking'],
    ['SLT-30', 'Computer Science', 3, 5, 'Sec-A-B2', 'Friday', '14:00', '16:00', 'CS316', 'OS Lab', 'Lab C-106', 'FAC-101', 'Lab', 'scheduled', 30, 'Operating Systems'],
    ['SLT-31', 'Computer Science', 3, 5, 'Sec-A', 'Saturday', '09:00', '10:00', 'CS320', 'Industry Colloquium', 'Auditorium A-301', 'FAC-102', 'Seminar', 'scheduled', 60, null],
    ['SLT-32', 'Computer Science', 3, 5, 'Sec-A', 'Saturday', '10:15', '11:15', 'CS318', 'Project Review & Mentorship', 'Room B-115', 'FAC-101', 'Seminar', 'scheduled', 32, null],

    // Electronics — Year 2, Sem 4, Sec-A
    ['SLT-33', 'Electronics', 2, 4, 'Sec-A', 'Monday', '10:15', '11:15', 'EC208', 'Control Theory', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 58, null],
    ['SLT-34', 'Electronics', 2, 4, 'Sec-A', 'Monday', '11:30', '12:30', 'EC205', 'VLSI Fundamentals', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-35', 'Electronics', 2, 4, 'Sec-A-B1', 'Monday', '14:00', '16:00', 'EC216', 'Signal Processing Lab', 'Lab E-308', 'FAC-103', 'Lab', 'scheduled', 28, 'Signal Processing Lab'],
    ['SLT-36', 'Electronics', 2, 4, 'Sec-A-B2', 'Monday', '14:00', '16:00', 'EC214', 'Embedded Systems Lab', 'Lab E-304', 'FAC-104', 'Lab', 'scheduled', 28, 'Embedded Systems'],
    ['SLT-37', 'Electronics', 2, 4, 'Sec-A', 'Tuesday', '09:00', '10:00', 'EC205', 'VLSI Fundamentals', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-38', 'Electronics', 2, 4, 'Sec-A', 'Tuesday', '14:00', '15:00', 'EC208', 'Control Theory', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 58, null],
    ['SLT-39', 'Electronics', 2, 4, 'Sec-A', 'Tuesday', '15:15', '16:15', 'EC202', 'Digital Signal Processing', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-40', 'Electronics', 2, 4, 'Sec-A', 'Wednesday', '09:00', '10:00', 'EC208', 'Control Theory', 'Hall E-101', 'FAC-104', 'Lecture', 'scheduled', 58, null],
    ['SLT-41', 'Electronics', 2, 4, 'Sec-A', 'Wednesday', '10:15', '11:15', 'EC210', 'Microcontrollers', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 56, null],
    ['SLT-42', 'Electronics', 2, 4, 'Sec-A', 'Wednesday', '14:00', '15:00', 'EC202', 'Digital Signal Processing', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-43', 'Electronics', 2, 4, 'Sec-A', 'Thursday', '09:00', '10:00', 'EC210', 'Microcontrollers', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 56, null],
    ['SLT-44', 'Electronics', 2, 4, 'Sec-A', 'Thursday', '10:15', '11:15', 'EC205', 'VLSI Fundamentals', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-45', 'Electronics', 2, 4, 'Sec-A', 'Thursday', '11:30', '12:30', 'EC208', 'Control Theory', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 58, null],
    ['SLT-46', 'Electronics', 2, 4, 'Sec-A', 'Thursday', '14:00', '16:00', 'EC218', 'VLSI Design Lab', 'Lab E-308', 'FAC-103', 'Lab', 'scheduled', 40, 'VLSI Lab'],
    ['SLT-47', 'Electronics', 2, 4, 'Sec-A', 'Friday', '09:00', '10:00', 'EC202', 'Digital Signal Processing', 'Hall E-101', 'FAC-103', 'Lecture', 'scheduled', 56, null],
    ['SLT-48', 'Electronics', 2, 4, 'Sec-A', 'Friday', '10:15', '11:15', 'EC210', 'Microcontrollers', 'Hall E-104', 'FAC-104', 'Lecture', 'scheduled', 56, null],
    ['SLT-49', 'Electronics', 2, 4, 'Sec-A', 'Friday', '11:30', '12:30', 'EC219', 'Circuit Review Seminar', 'Hall E-101', 'FAC-104', 'Seminar', 'scheduled', 34, null],
    ['SLT-50', 'Electronics', 2, 4, 'Sec-A', 'Saturday', '09:00', '10:00', 'EC220', 'Mini-Project Seminar', 'Hall E-104', 'FAC-103', 'Seminar', 'scheduled', 35, null],

    // Mechanical — Year 4, Sem 7, Sec-A
    ['SLT-51', 'Mechanical', 4, 7, 'Sec-A', 'Monday', '14:00', '15:00', 'ME404', 'CAD Systems', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-52', 'Mechanical', 4, 7, 'Sec-A', 'Tuesday', '09:00', '10:00', 'ME401', 'Applied Thermodynamics', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 54, null],
    ['SLT-53', 'Mechanical', 4, 7, 'Sec-A', 'Tuesday', '11:30', '12:30', 'ME406', 'Finite Element Analysis', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-54', 'Mechanical', 4, 7, 'Sec-A', 'Tuesday', '14:00', '16:00', 'ME414', 'Finite Element Lab', 'Studio M-112', 'FAC-105', 'Lab', 'scheduled', 40, 'Finite Element Lab'],
    ['SLT-55', 'Mechanical', 4, 7, 'Sec-A', 'Wednesday', '09:00', '10:00', 'ME404', 'CAD Systems', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-56', 'Mechanical', 4, 7, 'Sec-A', 'Wednesday', '11:30', '12:30', 'ME401', 'Applied Thermodynamics', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 54, null],
    ['SLT-57', 'Mechanical', 4, 7, 'Sec-A', 'Thursday', '14:00', '15:00', 'ME406', 'Finite Element Analysis', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-58', 'Mechanical', 4, 7, 'Sec-A', 'Friday', '09:00', '10:00', 'ME406', 'Finite Element Analysis', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-59', 'Mechanical', 4, 7, 'Sec-A', 'Friday', '10:15', '11:15', 'ME404', 'CAD Systems', 'Hall M-202', 'FAC-105', 'Lecture', 'scheduled', 52, null],
    ['SLT-60', 'Mechanical', 4, 7, 'Sec-A', 'Friday', '14:00', '16:00', 'ME416', 'Robotics Workshop', 'Studio M-112', 'FAC-105', 'Lab', 'scheduled', 42, 'Robotics Workshop'],
    ['SLT-61', 'Mechanical', 4, 7, 'Sec-A', 'Saturday', '10:15', '11:15', 'ME420', 'Capstone Design Seminar', 'Hall M-202', 'FAC-105', 'Seminar', 'scheduled', 34, null],
  ];

  const insertRich = db.prepare(`
    INSERT OR IGNORE INTO timetables (
      slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
      course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of richSlots) {
    insertRich.run(...row);
  }

  // Fix legacy SLT-10 room capacity mismatch (36 students in Studio M-108 cap 34) cleanly
  db.prepare("UPDATE timetables SET class_size = 34 WHERE slot_id = 'SLT-10' AND room = 'Studio M-108' AND class_size > 34").run();

  // Seed categorized leaves & notifications (Sick & Emergency auto-approved; Casual requires admin permission)
  const now = new Date().toISOString();
  const sampleLeaves: Array<{
    leave_id: string;
    faculty_id: string;
    faculty_name: string;
    department: string;
    leave_date: string;
    leave_category: 'sick' | 'casual' | 'emergency';
    reason: string;
    affected_slot_id: string | null;
    status: 'approved' | 'pending';
    reviewed_by_admin_id: string | null;
    approval_source: 'ai_default' | 'manual';
    notif_category: string;
    ai_note: string;
    admin_title: string;
    admin_msg: string;
    fac_title: string;
    fac_msg: string;
  }> = [
    {
      leave_id: 'LV-402',
      faculty_id: 'FAC-102',
      faculty_name: 'Prof. Marcus Chen',
      department: 'Computer Science',
      leave_date: '2027-01-06',
      leave_category: 'sick',
      reason: 'Medical checkup and viral fever recovery',
      affected_slot_id: 'SLT-04',
      status: 'approved',
      reviewed_by_admin_id: 'SMARTSCHED-AI',
      approval_source: 'ai_default',
      notif_category: 'AI Auto-Approved Leave',
      ai_note: 'Auto-approved by SmartSched AI (Sick Leave). Recommended substitute ready for review.',
      admin_title: 'Sick Leave auto-approved by AI for Prof. Marcus Chen',
      admin_msg: 'LV-402 (2027-01-06) · Sick Leave: Medical checkup and viral fever recovery. Auto-approved by SmartSched AI.',
      fac_title: 'Sick Leave LV-402 approved automatically',
      fac_msg: 'Your Sick Leave request for 2027-01-06 was auto-approved by SmartSched AI. The administrator has been notified.',
    },
    {
      leave_id: 'LV-403',
      faculty_id: 'FAC-104',
      faculty_name: 'Dr. David Okafor',
      department: 'Electronics',
      leave_date: '2027-01-07',
      leave_category: 'emergency',
      reason: 'Urgent family medical emergency requiring immediate travel',
      affected_slot_id: 'SLT-07',
      status: 'approved',
      reviewed_by_admin_id: 'SMARTSCHED-AI',
      approval_source: 'ai_default',
      notif_category: 'AI Auto-Approved Leave',
      ai_note: 'Auto-approved by SmartSched AI (Emergency Leave). High-priority coverage alert sent to administrator.',
      admin_title: 'Emergency Leave auto-approved by AI for Dr. David Okafor',
      admin_msg: 'LV-403 (2027-01-07) · Emergency Leave: Urgent family medical emergency requiring immediate travel. Please verify substitute coverage.',
      fac_title: 'Emergency Leave LV-403 approved automatically',
      fac_msg: 'Your Emergency Leave request for 2027-01-07 was auto-approved immediately by SmartSched AI. The administrator has been notified.',
    },
    {
      leave_id: 'LV-404',
      faculty_id: 'FAC-103',
      faculty_name: 'Dr. Priya Nair',
      department: 'Electronics',
      leave_date: '2027-01-11',
      leave_category: 'casual',
      reason: 'Personal family function out of station',
      affected_slot_id: 'SLT-08',
      status: 'pending',
      reviewed_by_admin_id: null,
      approval_source: 'manual',
      notif_category: 'Leave Request',
      ai_note: 'Admin permission required (Casual Leave). Not auto-approved. Awaiting administrator review.',
      admin_title: 'Admin permission requested: Casual Leave for Dr. Priya Nair',
      admin_msg: 'LV-404 (2027-01-11) · Casual Leave: Personal family function out of station. Awaiting your approval or rejection in Leave Management.',
      fac_title: 'Casual Leave LV-404 pending admin approval',
      fac_msg: 'Your Casual Leave request for 2027-01-11 requires administrator permission and has been sent for review.',
    },
  ];

  const hasLeave = db.prepare('SELECT 1 FROM leave_requests WHERE leave_id = ?');
  const insertLeave = db.prepare(`
    INSERT INTO leave_requests (
      leave_id, faculty_id, faculty_name, department, leave_date, leave_category, reason, affected_slot_id,
      status, reviewed_by_admin_id, approval_source, ai_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const item of sampleLeaves) {
    if (!hasLeave.get(item.leave_id)) {
      insertLeave.run(
        item.leave_id,
        item.faculty_id,
        item.faculty_name,
        item.department,
        item.leave_date,
        item.leave_category,
        item.reason,
        item.affected_slot_id,
        item.status,
        item.reviewed_by_admin_id,
        item.approval_source,
        item.ai_note,
        now,
        now,
      );
      createNotification({
        recipientRole: 'admin',
        category: item.notif_category,
        title: item.admin_title,
        message: item.admin_msg,
      });
      createNotification({
        recipientId: item.faculty_id,
        recipientRole: 'faculty',
        department: item.department,
        category: item.notif_category,
        title: item.fac_title,
        message: item.fac_msg,
      });
    }
  }

  // Ensure previously auto-approved seeded casual leave (LV-404) requires admin permission
  const legacyCasual = db
    .prepare(
      "SELECT leave_id FROM leave_requests WHERE leave_id = 'LV-404' AND leave_category = 'casual' AND status = 'approved' AND approval_source = 'ai_default'",
    )
    .get() as { leave_id: string } | undefined;
  if (legacyCasual) {
    db.prepare(`
      UPDATE leave_requests
      SET status = 'pending',
          reviewed_by_admin_id = NULL,
          approval_source = 'manual',
          ai_note = 'Admin permission required (Casual Leave). Not auto-approved. Awaiting administrator review.',
          updated_at = ?
      WHERE leave_id = 'LV-404'
    `).run(now);
    db.prepare(`
      UPDATE notifications
      SET category = 'Leave Request',
          title = 'Admin permission requested: Casual Leave for Dr. Priya Nair',
          message = 'LV-404 (2027-01-11) · Casual Leave: Personal family function out of station. Awaiting your approval or rejection in Leave Management.'
      WHERE recipient_role = 'admin' AND title LIKE 'Casual Leave auto-approved%' AND message LIKE 'LV-404%'
    `).run();
    db.prepare(`
      UPDATE notifications
      SET category = 'Leave Request',
          title = 'Casual Leave LV-404 pending admin approval',
          message = 'Your Casual Leave request for 2027-01-11 requires administrator permission and has been sent for review.'
      WHERE recipient_role = 'faculty' AND title LIKE 'Casual Leave LV-404 approved%'
    `).run();
  }
}

async function migrateLegacyStudentBatchesAndEmails(): Promise<void> {
  // Convert legacy batch-based timetable & substitution IDs into section IDs (Sec-A, Sec-A-B1, Sec-A-B2)
  const batchToSectionPrefixes = ['CSE-3A', 'ECE-2B', 'ME-4A', 'A24126551066', 'A24126551067', 'A24126551068'];
  for (const oldPrefix of batchToSectionPrefixes) {
    db.prepare('UPDATE timetables SET batch_id = ? WHERE batch_id = ?').run('Sec-A', oldPrefix);
    db.prepare('UPDATE timetables SET batch_id = ? WHERE batch_id = ?').run('Sec-A-B1', `${oldPrefix}-B1`);
    db.prepare('UPDATE timetables SET batch_id = ? WHERE batch_id = ?').run('Sec-A-B2', `${oldPrefix}-B2`);
    db.prepare('UPDATE substitutions SET batch_id = ? WHERE batch_id = ?').run('Sec-A', oldPrefix);
    db.prepare('UPDATE substitutions SET batch_id = ? WHERE batch_id = ?').run('Sec-A-B1', `${oldPrefix}-B1`);
    db.prepare('UPDATE substitutions SET batch_id = ? WHERE batch_id = ?').run('Sec-A-B2', `${oldPrefix}-B2`);
  }

  // Migrate legacy student rows so each has a UNIQUE registration_number, a Section (50 reg + 10 lat), and default password = registration_number
  const unmigrated = db
    .prepare(
      `SELECT student_id, student_name, college_email, department, year, batch_id, registration_number, section, entry_type
       FROM students
       WHERE registration_number IS NULL OR registration_number = '' OR lower(college_email) LIKE '%@smartsched.edu'
       ORDER BY created_at ASC, student_id ASC`,
    )
    .all() as Array<{
    student_id: string;
    student_name: string;
    college_email: string;
    department: string;
    year: number;
    batch_id: string;
    registration_number: string | null;
    section: string | null;
    entry_type: string | null;
  }>;

  const knownRegMap: Record<string, string> = {
    'STU-2026-01': 'A24126551066',
    'STU-2026-02': 'A24126551067',
    'STU-2026-03': 'A24126551068',
    'STU-2026-04': 'A24126551069',
  };

  const usedRegs = new Set<string>(
    (
      db
        .prepare("SELECT registration_number FROM students WHERE registration_number IS NOT NULL AND registration_number != ''")
        .all() as Array<{ registration_number: string }>
    ).map((r) => r.registration_number.toUpperCase()),
  );

  let nextSeq = 1070;
  const now = new Date().toISOString();
  for (const s of unmigrated) {
    let regNum = (s.registration_number || knownRegMap[s.student_id] || '').trim().toUpperCase();
    if (!regNum || usedRegs.has(regNum)) {
      if (s.batch_id && /^A\d{6,16}$/i.test(s.batch_id) && !usedRegs.has(s.batch_id.toUpperCase())) {
        regNum = s.batch_id.toUpperCase();
      } else {
        while (usedRegs.has(`A2412655${nextSeq}`)) nextSeq++;
        regNum = `A2412655${nextSeq++}`;
      }
    }
    usedRegs.add(regNum);

    const newEmail = s.college_email.toLowerCase().endsWith('@smartsched.edu')
      ? formatStudentEmail(s.student_name, s.year, s.department)
      : s.college_email;
    const conflict = db
      .prepare('SELECT student_id FROM students WHERE lower(college_email) = ? AND student_id != ?')
      .get(newEmail.toLowerCase(), s.student_id);
    const finalEmail = conflict ? s.college_email : newEmail;

    const sectionVal = s.section && /^sec-/i.test(s.section) ? formatSectionLabel(s.section) : 'Sec-A';
    const entryVal = s.entry_type === 'lateral' ? 'lateral' : 'regular';
    const regDefaultHash = await hashSecretArgon2id(regNum);

    db.prepare(
      `UPDATE students
       SET college_email = ?, registration_number = ?, batch_id = ?, section = ?, entry_type = ?,
           password_hash = ?, must_change_password = 1, updated_at = ?
       WHERE student_id = ?`,
    ).run(finalEmail, regNum, sectionVal, sectionVal, entryVal, regDefaultHash, now, s.student_id);
  }

  // Enrich legacy seeded faculty expertise keywords once so AI subject matching works sharply
  db.prepare(
    "UPDATE faculty SET expertise = 'Distributed Systems, Algorithms, Systems Lab, Operating Systems' WHERE faculty_id = 'FAC-101' AND expertise = 'Distributed Systems, Algorithms'",
  ).run();
  db.prepare(
    "UPDATE faculty SET expertise = 'Machine Learning, Databases, Distributed Systems, Systems Lab' WHERE faculty_id = 'FAC-102' AND expertise = 'Machine Learning, Databases'",
  ).run();
  db.prepare(
    "UPDATE faculty SET expertise = 'VLSI Design, Signal Processing, Embedded Systems' WHERE faculty_id = 'FAC-103' AND expertise = 'VLSI Design, Signal Processing'",
  ).run();
  db.prepare(
    "UPDATE faculty SET expertise = 'Embedded Systems, Control Theory, Signal Processing, VLSI' WHERE faculty_id = 'FAC-104' AND expertise = 'Embedded Systems, Control Theory'",
  ).run();
  db.prepare(
    "UPDATE faculty SET expertise = 'Thermodynamics, CAD Systems, Simulation Workshop' WHERE faculty_id = 'FAC-105' AND expertise = 'Thermodynamics, CAD Systems'",
  ).run();
}

function seedRoomsIfEmpty(): void {
  const roomCount = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  if (roomCount > 0) {
    return;
  }
  const roomsSeed: Array<[string, string, string, number, string, string]> = [
    ['RM-A204', 'Hall A-204', 'Lecture Hall', 65, 'General Lectures, Algorithms, Databases, Distributed Systems', 'Computer Science'],
    ['RM-A210', 'Hall A-210', 'Lecture Hall', 75, 'General Lectures, Machine Learning, Networks, Seminars', 'Computer Science'],
    ['RM-A301', 'Auditorium A-301', 'Lecture Hall', 120, 'Large Lectures, Combined Batches, General Lectures', 'Computer Science'],
    ['RM-B115', 'Room B-115', 'Seminar Room', 35, 'Seminars, Project Reviews, Tutorials', 'Computer Science'],
    ['RM-C102', 'Lab C-102', 'Lab', 40, 'Systems Lab, Operating Systems, Networking, Databases', 'Computer Science'],
    ['RM-C106', 'Lab C-106', 'Lab', 48, 'Systems Lab, Machine Learning Lab, AI Computing, General Computing', 'Computer Science'],
    ['RM-E101', 'Hall E-101', 'Lecture Hall', 60, 'General Lectures, Signal Processing, VLSI', 'Electronics'],
    ['RM-E104', 'Hall E-104', 'Lecture Hall', 70, 'General Lectures, Control Theory, Electronics', 'Electronics'],
    ['RM-E304', 'Lab E-304', 'Lab', 36, 'Embedded Systems, Microcontrollers, VLSI Lab', 'Electronics'],
    ['RM-E308', 'Lab E-308', 'Lab', 44, 'Embedded Systems, Signal Processing Lab, VLSI Lab', 'Electronics'],
    ['RM-M202', 'Hall M-202', 'Lecture Hall', 60, 'General Lectures, Thermodynamics, Mechanics', 'Mechanical'],
    ['RM-M108', 'Studio M-108', 'Lab', 34, 'CAD Simulation, CAM Workshop, Design Lab', 'Mechanical'],
    ['RM-M112', 'Studio M-112', 'Lab', 45, 'CAD Simulation, Finite Element Lab, Robotics Workshop', 'Mechanical'],
  ];
  const insertRoom = db.prepare(`
    INSERT INTO rooms (room_id, room_name, room_type, capacity, suitable_for, department, status)
    VALUES (?, ?, ?, ?, ?, ?, 'available')
  `);
  for (const r of roomsSeed) {
    insertRoom.run(...r);
  }
}

export interface RoomRow {
  room_id: string;
  room_name: string;
  room_type: 'Lecture Hall' | 'Lab' | 'Seminar Room';
  capacity: number;
  suitable_for: string;
  department: string;
  status: 'available' | 'maintenance' | 'interrupted';
}

export function timesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA < endB && startB < endA;
}

const LAB_ABBREV_MAP: Record<string, string[]> = {
  cn: ['network', 'networking', 'computer networks', 'systems'],
  os: ['operating', 'operating systems', 'systems'],
  dbms: ['database', 'databases'],
  ml: ['machine learning', 'ai computing'],
  ai: ['ai computing', 'machine learning'],
  ds: ['algorithms', 'systems', 'computing'],
  cs: ['systems', 'computing', 'general computing'],
  vlsi: ['vlsi'],
  cad: ['cad'],
  cam: ['cam'],
};

function expandLabKeywords(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && w !== 'lab' && w !== 'workshop' && w !== 'and' && w !== 'the' && w !== 'for');
  const out = new Set<string>();
  for (const w of raw) {
    if (LAB_ABBREV_MAP[w]) {
      for (const exp of LAB_ABBREV_MAP[w]) out.add(exp);
    } else if (w.length >= 3) {
      out.add(w);
    }
  }
  return Array.from(out);
}

export function roomSuitsRequirement(
  room: RoomRow,
  slotType: string,
  labRequirement?: string | null,
  courseName?: string | null,
): boolean {
  if (slotType === 'Lab') {
    if (room.room_type !== 'Lab') return false;
    const req = (labRequirement || courseName || '').trim().toLowerCase();
    if (!req) return true;
    const suitable = room.suitable_for.toLowerCase();
    const keywords = expandLabKeywords(req);
    if (keywords.length === 0) return true;
    return keywords.some((kw) => suitable.includes(kw)) || suitable.includes('general computing');
  }
  if (slotType === 'Seminar') {
    return room.room_type === 'Seminar Room' || room.room_type === 'Lecture Hall';
  }
  return room.room_type === 'Lecture Hall' || room.room_type === 'Seminar Room';
}

export function findAlternateRooms(params: {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  slotType: string;
  classSize: number;
  labRequirement?: string | null;
  courseName?: string | null;
  department?: string | null;
  excludeSlotId?: string | null;
  excludeRoomName?: string | null;
}): Array<RoomRow & { fitScore: number; suitabilityNote: string }> {
  const allRooms = db.prepare("SELECT * FROM rooms WHERE status = 'available'").all() as unknown as RoomRow[];
  const daySlots = db
    .prepare(
      "SELECT slot_id, room, start_time, end_time FROM timetables WHERE day_of_week = ? AND status != 'cancelled'",
    )
    .all(params.dayOfWeek) as Array<{ slot_id: string; room: string; start_time: string; end_time: string }>;

  const busyRooms = new Set<string>();
  for (const s of daySlots) {
    if (params.excludeSlotId && s.slot_id === params.excludeSlotId) continue;
    if (timesOverlap(params.startTime, params.endTime, s.start_time, s.end_time)) {
      busyRooms.add(s.room);
    }
  }

  const candidates = allRooms
    .filter((room) => {
      if (params.excludeRoomName && room.room_name === params.excludeRoomName) return false;
      if (busyRooms.has(room.room_name)) return false;
      if (room.capacity < params.classSize) return false;
      return roomSuitsRequirement(room, params.slotType, params.labRequirement, params.courseName);
    })
    .map((room) => {
      const waste = room.capacity - params.classSize;
      const sameDeptBonus = params.department && room.department === params.department ? -15 : 0;
      const typeBonus =
        (params.slotType === 'Lab' && room.room_type === 'Lab') ||
        (params.slotType === 'Seminar' && room.room_type === 'Seminar Room') ||
        (params.slotType === 'Lecture' && room.room_type === 'Lecture Hall')
          ? -10
          : 10;
      const fitScore = waste + sameDeptBonus + typeBonus;
      const suitabilityNote =
        params.slotType === 'Lab'
          ? `Lab ready (${room.capacity} seats · ${waste} spare) · Suits ${room.suitable_for}`
          : `${room.room_type} (${room.capacity} seats · ${waste} spare)`;
      return { ...room, fitScore, suitabilityNote };
    })
    .sort((a, b) => a.fitScore - b.fitScore);

  return candidates;
}

export function detectSlotConflicts(params: {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  room: string;
  facultyId?: string;
  slotType: string;
  classSize: number;
  labRequirement?: string | null;
  courseName?: string | null;
  department?: string | null;
  excludeSlotId?: string | null;
}): {
  hasConflict: boolean;
  reasons: string[];
  conflictingSlots: Array<{ slot_id: string; course_code: string; course_name: string; room: string; start_time: string; end_time: string }>;
  alternates: Array<RoomRow & { fitScore: number; suitabilityNote: string }>;
} {
  const reasons: string[] = [];
  const conflictingSlots: Array<{ slot_id: string; course_code: string; course_name: string; room: string; start_time: string; end_time: string }> = [];

  const roomRow = db.prepare('SELECT * FROM rooms WHERE room_name = ?').get(params.room) as RoomRow | undefined;
  if (roomRow) {
    if (roomRow.status !== 'available') {
      reasons.push(`Room ${roomRow.room_name} is currently marked ${roomRow.status}.`);
    }
    if (roomRow.capacity < params.classSize) {
      reasons.push(
        `Capacity mismatch: class size (${params.classSize}) exceeds ${roomRow.room_name} capacity (${roomRow.capacity}).`,
      );
    }
    if (!roomSuitsRequirement(roomRow, params.slotType, params.labRequirement, params.courseName)) {
      reasons.push(
        `Suitability mismatch: ${roomRow.room_name} (${roomRow.room_type}, suits ${roomRow.suitable_for}) is not suited for this ${params.slotType}.`,
      );
    }
  } else {
    reasons.push(`Room "${params.room}" is not registered in the room directory.`);
  }

  const sameDay = db
    .prepare(
      "SELECT slot_id, course_code, course_name, room, faculty_id, start_time, end_time FROM timetables WHERE day_of_week = ? AND status != 'cancelled'",
    )
    .all(params.dayOfWeek) as Array<{
      slot_id: string;
      course_code: string;
      course_name: string;
      room: string;
      faculty_id: string;
      start_time: string;
      end_time: string;
    }>;

  for (const s of sameDay) {
    if (params.excludeSlotId && s.slot_id === params.excludeSlotId) continue;
    if (!timesOverlap(params.startTime, params.endTime, s.start_time, s.end_time)) continue;
    if (s.room === params.room) {
      reasons.push(
        `Room overlap: ${params.room} is already booked by ${s.course_code} (${s.start_time}–${s.end_time}).`,
      );
      conflictingSlots.push({
        slot_id: s.slot_id,
        course_code: s.course_code,
        course_name: s.course_name,
        room: s.room,
        start_time: s.start_time,
        end_time: s.end_time,
      });
    }
    if (params.facultyId && s.faculty_id === params.facultyId) {
      reasons.push(
        `Faculty overlap: instructor is already teaching ${s.course_code} (${s.start_time}–${s.end_time}).`,
      );
    }
  }

  const alternates =
    reasons.length > 0
      ? findAlternateRooms({
          dayOfWeek: params.dayOfWeek,
          startTime: params.startTime,
          endTime: params.endTime,
          slotType: params.slotType,
          classSize: params.classSize,
          labRequirement: params.labRequirement,
          courseName: params.courseName,
          department: params.department,
          excludeSlotId: params.excludeSlotId,
          excludeRoomName: params.room,
        })
      : [];

  return {
    hasConflict: reasons.length > 0,
    reasons,
    conflictingSlots,
    alternates,
  };
}

export interface SubstituteCandidate {
  faculty_id: string;
  faculty_name: string;
  department: string;
  expertise: string;
  isAvailable: boolean;
  conflictNote: string | null;
  assignedClasses: number;
  subClasses: number;
  totalWorkload: number;
  matchedTopics: string[];
  subjectScore: number;
  workloadScore: number;
  compatibilityScore: number;
  aiReason: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'into', 'from', 'lab', 'workshop', 'seminar',
  'lecture', 'applied', 'foundations', 'fundamentals', 'introduction', 'basic',
  'advanced', 'course', 'internals', 'design',
]);

function extractSubjectTokens(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
  const out = new Set<string>();
  for (const tok of raw) {
    if (LAB_ABBREV_MAP[tok]) {
      for (const exp of LAB_ABBREV_MAP[tok]) {
        for (const piece of exp.split(/\s+/)) {
          if (piece.length >= 3 && !STOP_WORDS.has(piece)) out.add(piece);
        }
      }
    } else if (tok.length >= 3) {
      out.add(tok);
    }
  }
  return Array.from(out);
}

export function rankSubstituteFaculty(params: {
  originalFacultyId: string;
  department: string;
  courseName?: string | null;
  courseCode?: string | null;
  labRequirement?: string | null;
  dayOfWeek?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  excludeSlotId?: string | null;
}): SubstituteCandidate[] {
  const candidates = db
    .prepare(
      `SELECT faculty_id, faculty_name, department, expertise
       FROM faculty
       WHERE account_status = 'active' AND faculty_id != ?`,
    )
    .all(params.originalFacultyId) as Array<{
    faculty_id: string;
    faculty_name: string;
    department: string;
    expertise: string;
  }>;

  const allActiveSlots = db
    .prepare(
      "SELECT slot_id, faculty_id, day_of_week, start_time, end_time, course_code, course_name FROM timetables WHERE status != 'cancelled'",
    )
    .all() as Array<{
    slot_id: string;
    faculty_id: string;
    day_of_week: string;
    start_time: string;
    end_time: string;
    course_code: string;
    course_name: string;
  }>;

  const activeSubCounts = db
    .prepare(
      "SELECT substitute_faculty_id, COUNT(*) as c FROM substitutions WHERE status = 'assigned' GROUP BY substitute_faculty_id",
    )
    .all() as Array<{ substitute_faculty_id: string; c: number }>;
  const subCountMap = new Map<string, number>();
  for (const row of activeSubCounts) {
    subCountMap.set(row.substitute_faculty_id, row.c);
  }

  const targetText = [params.courseName || '', params.labRequirement || '', params.courseCode || '']
    .join(' ')
    .trim();
  const targetTokens = Array.from(new Set(extractSubjectTokens(targetText)));

  const ranked: SubstituteCandidate[] = candidates.map((cand) => {
    const candSlots = allActiveSlots.filter((s) => s.faculty_id === cand.faculty_id);
    const assignedClasses = candSlots.length;
    const subClasses = subCountMap.get(cand.faculty_id) || 0;
    const totalWorkload = assignedClasses + subClasses;

    // Availability check for the requested time window
    let conflictNote: string | null = null;
    if (params.dayOfWeek && params.startTime && params.endTime) {
      for (const s of candSlots) {
        if (params.excludeSlotId && s.slot_id === params.excludeSlotId) continue;
        if (s.day_of_week === params.dayOfWeek && timesOverlap(params.startTime, params.endTime, s.start_time, s.end_time)) {
          conflictNote = `Busy with ${s.course_code} (${s.start_time}–${s.end_time})`;
          break;
        }
      }
    }
    const isAvailable = conflictNote === null;

    // Subject & expertise compatibility (0–50 pts)
    const expertiseText = cand.expertise.toLowerCase();
    const taughtCoursesText = candSlots.map((s) => `${s.course_name} ${s.course_code}`).join(' ').toLowerCase();
    const matchedTopics: string[] = [];
    for (const tok of targetTokens) {
      if (expertiseText.includes(tok) || taughtCoursesText.includes(tok)) {
        matchedTopics.push(tok.charAt(0).toUpperCase() + tok.slice(1));
      }
    }
    const sameDept = cand.department === params.department;
    const deptPts = sameDept ? 20 : 5;
    const matchRatio = targetTokens.length > 0 ? Math.min(1, matchedTopics.length / Math.min(targetTokens.length, 2)) : 0.4;
    const subjectScore = Math.round(Math.min(50, deptPts + matchRatio * 30));

    // Workload balance (0–30 pts; lighter load scores higher)
    const workloadScore = Math.max(0, Math.min(30, 30 - totalWorkload * 5));

    // Availability bonus (+20 pts when free, -45 when busy)
    const availPts = isAvailable ? 20 : -45;
    const compatibilityScore = Math.max(5, Math.min(100, subjectScore + workloadScore + availPts));

    const parts: string[] = [];
    parts.push(isAvailable ? 'Free slot' : conflictNote!);
    if (matchedTopics.length > 0) {
      parts.push(`Subject match: ${matchedTopics.slice(0, 3).join(', ')}`);
    } else if (sameDept) {
      parts.push('Same department');
    } else {
      parts.push('Cross-department backup');
    }
    parts.push(`Workload: ${totalWorkload} class${totalWorkload === 1 ? '' : 'es'}`);

    return {
      faculty_id: cand.faculty_id,
      faculty_name: cand.faculty_name,
      department: cand.department,
      expertise: cand.expertise,
      isAvailable,
      conflictNote,
      assignedClasses,
      subClasses,
      totalWorkload,
      matchedTopics,
      subjectScore,
      workloadScore,
      compatibilityScore,
      aiReason: parts.join(' · '),
    };
  });

  return ranked.sort((a, b) => {
    if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
    if (b.compatibilityScore !== a.compatibilityScore) return b.compatibilityScore - a.compatibilityScore;
    if (a.totalWorkload !== b.totalWorkload) return a.totalWorkload - b.totalWorkload;
    return a.faculty_name.localeCompare(b.faculty_name);
  });
}

export function findBestSubstituteFaculty(params: {
  originalFacultyId: string;
  department: string;
  courseName?: string | null;
  courseCode?: string | null;
  labRequirement?: string | null;
  dayOfWeek?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  excludeSlotId?: string | null;
}): SubstituteCandidate | null {
  const ranked = rankSubstituteFaculty(params);
  return ranked.find((c) => c.isAvailable) ?? null;
}

export function parseCompoundLabSubjects(
  courseName?: string | null,
  labRequirement?: string | null,
): [string, string] {
  const source = (courseName || labRequirement || 'Lab Session').trim();
  const cleaned = source.replace(/\b(lab|laboratory|workshop)\b/gi, '').trim();
  const parts = cleaned
    .split(/\s*(?:&|\/|,|\band\b|\+)\s*/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  if (parts.length >= 2) {
    const a = /\blab\b/i.test(parts[0]) ? parts[0] : `${parts[0]} Lab`;
    const b = /\blab\b/i.test(parts[1]) ? parts[1] : `${parts[1]} Lab`;
    return [a, b];
  }
  const base = /\blab\b/i.test(source) ? source : `${source} Lab`;
  return [base, base];
}

export interface LabSplitSide {
  label: string;
  batchSuffix: string;
  suggestedBatchId: string;
  suggestedCourseCode: string;
  courseName: string;
  classSize: number;
  room: RoomRow | null;
  roomSuitabilityNote: string;
  faculty: SubstituteCandidate | null;
}

export interface LabSplitPlan {
  singleLabAvailable: boolean;
  singleLabOptions: Array<RoomRow & { fitScore: number; suitabilityNote: string }>;
  needsSplit: boolean;
  canSplit: boolean;
  isCompoundLab: boolean;
  totalClassSize: number;
  reason: string;
  batch1: LabSplitSide;
  batch2: LabSplitSide;
  availableRooms: RoomRow[];
  availableFaculty: SubstituteCandidate[];
}

export function planLabBatchSplit(params: {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  department: string;
  batchId: string;
  courseCode?: string | null;
  courseName?: string | null;
  labRequirement?: string | null;
  classSize: number;
  labAName?: string | null;
  labBName?: string | null;
  primaryFacultyId?: string | null;
  excludeSlotId?: string | null;
}): LabSplitPlan {
  const baseBatch = formatSectionLabel(params.batchId.trim().replace(/-B[12]$/i, '') || 'Sec-A');
  const baseCode = (params.courseCode || 'LAB').trim().toUpperCase().replace(/-[AB]$/i, '');
  const singleLabOptions = findAlternateRooms({
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime,
    endTime: params.endTime,
    slotType: 'Lab',
    classSize: params.classSize,
    labRequirement: params.labRequirement,
    courseName: params.courseName,
    department: params.department,
    excludeSlotId: params.excludeSlotId,
  });
  const singleLabAvailable = singleLabOptions.length > 0;

  const [parsedA, parsedB] = parseCompoundLabSubjects(params.courseName, params.labRequirement);
  const labAName = params.labAName?.trim() || parsedA;
  const labBName = params.labBName?.trim() || parsedB;
  const isCompoundLab = labAName.toLowerCase() !== labBName.toLowerCase();

  const size1 = Math.ceil(params.classSize / 2);
  const size2 = Math.floor(params.classSize / 2);

  // All free rooms of type Lab on this day/time window (with fallback to all available labs)
  const daySlots = db
    .prepare(
      "SELECT slot_id, room, start_time, end_time FROM timetables WHERE day_of_week = ? AND status != 'cancelled'",
    )
    .all(params.dayOfWeek) as Array<{ slot_id: string; room: string; start_time: string; end_time: string }>;
  const busyRooms = new Set<string>();
  for (const s of daySlots) {
    if (params.excludeSlotId && s.slot_id === params.excludeSlotId) continue;
    if (timesOverlap(params.startTime, params.endTime, s.start_time, s.end_time)) {
      busyRooms.add(s.room);
    }
  }

  const allAvailLabs = (
    db.prepare("SELECT * FROM rooms WHERE status = 'available' AND room_type = 'Lab'").all() as unknown as RoomRow[]
  ).filter((r) => !busyRooms.has(r.room_name));

  const scoreRoomFor = (room: RoomRow, size: number, subject: string): number => {
    if (room.capacity < size) return -9999;
    let score = 0;
    if (room.department === params.department) score += 30;
    const kws = expandLabKeywords(subject);
    const suit = room.suitable_for.toLowerCase();
    const hits = kws.filter((k) => suit.includes(k)).length;
    if (hits > 0) score += 40 + hits * 10;
    else if (suit.includes('general computing')) score += 20;
    const waste = room.capacity - size;
    score -= Math.min(20, Math.floor(waste / 2));
    return score;
  };

  // Choose best distinct pair of labs (roomA for Batch 1, roomB for Batch 2)
  let bestRoomPair: { r1: RoomRow | null; r2: RoomRow | null; total: number } = {
    r1: null,
    r2: null,
    total: -99999,
  };
  for (let i = 0; i < allAvailLabs.length; i++) {
    for (let j = 0; j < allAvailLabs.length; j++) {
      if (i === j) continue;
      const r1 = allAvailLabs[i];
      const r2 = allAvailLabs[j];
      const s1 = scoreRoomFor(r1, size1, labAName);
      const s2 = scoreRoomFor(r2, size2, labBName);
      if (s1 > -9000 && s2 > -9000 && s1 + s2 > bestRoomPair.total) {
        bestRoomPair = { r1, r2, total: s1 + s2 };
      }
    }
  }

  // Rank ALL active faculty (no exclusion) for each lab subject independently
  const rankedA = rankSubstituteFaculty({
    originalFacultyId: '__NONE__',
    department: params.department,
    courseName: labAName,
    courseCode: isCompoundLab ? `${baseCode}-A` : baseCode,
    labRequirement: labAName,
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime,
    endTime: params.endTime,
    excludeSlotId: params.excludeSlotId,
  });
  const rankedB = rankSubstituteFaculty({
    originalFacultyId: '__NONE__',
    department: params.department,
    courseName: labBName,
    courseCode: isCompoundLab ? `${baseCode}-B` : baseCode,
    labRequirement: labBName,
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime,
    endTime: params.endTime,
    excludeSlotId: params.excludeSlotId,
  });

  const availFacA = rankedA.filter((f) => f.isAvailable);
  const availFacB = rankedB.filter((f) => f.isAvailable);

  let bestFacPair: { f1: SubstituteCandidate | null; f2: SubstituteCandidate | null; total: number } = {
    f1: null,
    f2: null,
    total: -99999,
  };
  for (const f1 of availFacA) {
    for (const f2 of availFacB) {
      if (f1.faculty_id === f2.faculty_id) continue;
      const bonus = params.primaryFacultyId && f1.faculty_id === params.primaryFacultyId ? 8 : 0;
      const total = f1.compatibilityScore + f2.compatibilityScore + bonus;
      if (total > bestFacPair.total) {
        bestFacPair = { f1, f2, total };
      }
    }
  }

  const canSplit = Boolean(bestRoomPair.r1 && bestRoomPair.r2 && bestFacPair.f1 && bestFacPair.f2);
  const roomNote = (room: RoomRow | null, size: number) =>
    room
      ? `${room.capacity} seats (${room.capacity - size} spare) · Suits ${room.suitable_for}`
      : `No free lab with ${size}+ seats`;

  let reason: string;
  if (canSplit && !singleLabAvailable) {
    reason = isCompoundLab
      ? `No single lab fits ${params.classSize} students. Split into ${labAName} (Batch 1, ${size1} students) and ${labBName} (Batch 2, ${size2} students) in parallel with 2 available labs and 2 faculty.`
      : `No single lab fits ${params.classSize} students. Split into two parallel batches of ${size1} and ${size2} students using 2 available labs and 2 faculty.`;
  } else if (canSplit) {
    reason = `Single lab is available, or split into ${labAName} (${size1}) and ${labBName} (${size2}) in parallel with 2 faculty.`;
  } else if (!bestRoomPair.r1 || !bestRoomPair.r2) {
    reason = `Need 2 free labs with at least ${size1} and ${size2} seats during ${params.dayOfWeek} ${params.startTime}–${params.endTime}.`;
  } else {
    reason = `Need 2 free faculty members during ${params.dayOfWeek} ${params.startTime}–${params.endTime} to run both batches in parallel.`;
  }

  return {
    singleLabAvailable,
    singleLabOptions: singleLabOptions.slice(0, 4),
    needsSplit: !singleLabAvailable && params.classSize >= 20,
    canSplit,
    isCompoundLab,
    totalClassSize: params.classSize,
    reason,
    batch1: {
      label: 'Batch 1',
      batchSuffix: 'B1',
      suggestedBatchId: `${baseBatch}-B1`,
      suggestedCourseCode: isCompoundLab ? `${baseCode}-A` : `${baseCode}-1`,
      courseName: labAName,
      classSize: size1,
      room: bestRoomPair.r1,
      roomSuitabilityNote: roomNote(bestRoomPair.r1, size1),
      faculty: bestFacPair.f1,
    },
    batch2: {
      label: 'Batch 2',
      batchSuffix: 'B2',
      suggestedBatchId: `${baseBatch}-B2`,
      suggestedCourseCode: isCompoundLab ? `${baseCode}-B` : `${baseCode}-2`,
      courseName: labBName,
      classSize: size2,
      room: bestRoomPair.r2,
      roomSuitabilityNote: roomNote(bestRoomPair.r2, size2),
      faculty: bestFacPair.f2,
    },
    availableRooms: allAvailLabs.sort((a, b) => b.capacity - a.capacity),
    availableFaculty: rankedA,
  };
}

export function getAdminCount(): number {
  const row = db.prepare('SELECT COUNT(*) as count FROM administrators').get() as { count: number };
  return row.count;
}
