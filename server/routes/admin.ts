import { Router } from 'express';
import { z } from 'zod';
import {
  assignStudentSection,
  createNotification,
  db,
  getSectionSummaries,
  logAuditEvent,
  logAuthEvent,
  makeId,
  revokeUserSessions,
  SECTION_LATERAL_CAPACITY,
  SECTION_REGULAR_CAPACITY,
  SECTION_TOTAL_CAPACITY,
} from '../db.ts';
import {
  generateFacultyAccessKey,
  hashSecretArgon2id,
  validatePasswordStrength,
} from '../security.ts';
import { requireAuth, requireCsrf, requireRole } from '../middleware.ts';

export const adminRouter = Router();

// Enforce strict admin-only access and CSRF across every endpoint in this router
adminRouter.use(requireAuth, requireRole('admin'), requireCsrf);

const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical', 'Civil'] as const;

const createStudentSchema = z.object({
  studentName: z.string().trim().min(2).max(120),
  collegeEmail: z.string().trim().email().max(160),
  department: z.enum(DEPARTMENTS),
  year: z.coerce.number().int().min(1).max(4),
  semester: z.coerce.number().int().min(1).max(8),
  registrationNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4,24}$/, 'Registration number is required (4–24 letters/digits, no spaces).'),
  entryType: z.enum(['regular', 'lateral']).default('regular'),
  section: z.string().trim().max(20).optional().nullable(),
  initialPassword: z.string().max(200).optional().default(''),
});

const statusUpdateSchema = z.object({
  status: z.enum(['active', 'deactivated']),
});

const resetStudentPasswordSchema = z.object({
  newTemporaryPassword: z.string().max(200).optional().default(''),
});

const createFacultySchema = z.object({
  facultyName: z.string().trim().min(2).max(120),
  collegeEmail: z.string().trim().email().max(160),
  department: z.enum(DEPARTMENTS),
  expertise: z.string().trim().min(2).max(200),
  issueKeyImmediately: z.boolean().optional(),
});

adminRouter.get('/overview', (_req, res) => {
  const students = (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c;
  const studentsPendingReset = (
    db.prepare('SELECT COUNT(*) as c FROM students WHERE must_change_password = 1').get() as { c: number }
  ).c;
  const faculty = (db.prepare('SELECT COUNT(*) as c FROM faculty').get() as { c: number }).c;
  const activeFacultyKeys = (
    db.prepare("SELECT COUNT(*) as c FROM faculty_credentials WHERE key_status = 'active'").get() as { c: number }
  ).c;
  const revokedFacultyKeys = (
    db.prepare("SELECT COUNT(*) as c FROM faculty_credentials WHERE key_status = 'revoked'").get() as { c: number }
  ).c;
  const activeSessions = (
    db.prepare('SELECT COUNT(*) as c FROM sessions WHERE revoked_at IS NULL AND expires_at > ?').get(
      new Date().toISOString(),
    ) as { c: number }
  ).c;
  const failedLogins24h = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM authentication_logs WHERE status IN ('failure', 'blocked') AND timestamp > ?",
      )
      .get(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()) as { c: number }
  ).c;
  const pendingLeaves = (
    db.prepare("SELECT COUNT(*) as c FROM leave_requests WHERE status = 'pending'").get() as { c: number }
  ).c;

  res.json({
    students,
    studentsPendingReset,
    faculty,
    activeFacultyKeys,
    revokedFacultyKeys,
    activeSessions,
    failedLogins24h,
    pendingLeaves,
  });
});

// SECTION CAPACITY SUMMARY (50 regular + 10 lateral = 60 per section)
adminRouter.get('/sections', (_req, res) => {
  res.json({
    sections: getSectionSummaries(),
    capacities: {
      regular: SECTION_REGULAR_CAPACITY,
      lateral: SECTION_LATERAL_CAPACITY,
      total: SECTION_TOTAL_CAPACITY,
    },
  });
});

// STUDENT MANAGEMENT
adminRouter.get('/students', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT student_id, student_name, college_email, department, year, semester, batch_id,
              registration_number, section, entry_type,
              must_change_password, account_status, created_at, updated_at
       FROM students ORDER BY department ASC, year ASC, section ASC, created_at DESC`,
    )
    .all() as Array<{
    student_id: string;
    student_name: string;
    college_email: string;
    department: string;
    year: number;
    semester: number;
    batch_id: string;
    registration_number: string | null;
    section: string | null;
    entry_type: string | null;
    must_change_password: number;
    account_status: string;
    created_at: string;
    updated_at: string;
  }>;

  res.json({
    students: rows.map((r) => ({
      studentId: r.student_id,
      studentName: r.student_name,
      collegeEmail: r.college_email,
      department: r.department,
      year: r.year,
      semester: r.semester,
      batchId: r.section || r.batch_id,
      registrationNumber: r.registration_number || '',
      section: r.section || r.batch_id,
      entryType: r.entry_type === 'lateral' ? 'lateral' : 'regular',
      mustChangePassword: r.must_change_password === 1,
      accountStatus: r.account_status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

adminRouter.post('/students', async (req, res) => {
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error:
        parsed.error.issues[0]?.message ||
        'Please provide valid student details and a unique registration number.',
    });
    return;
  }

  const normalizedRegNum = parsed.data.registrationNumber.trim().toUpperCase();
  const effectivePassword = parsed.data.initialPassword.trim() || normalizedRegNum;

  // Allow registration number as default temporary password; enforce full strength for custom passwords
  if (effectivePassword !== normalizedRegNum) {
    const strengthErr = validatePasswordStrength(effectivePassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }
  }

  const email = parsed.data.collegeEmail.toLowerCase();
  const exists = db.prepare('SELECT student_id FROM students WHERE lower(college_email) = ?').get(email);
  if (exists) {
    res.status(409).json({ error: 'A student account with this college email already exists.' });
    return;
  }

  const regExists = db
    .prepare('SELECT student_id FROM students WHERE upper(registration_number) = ?')
    .get(normalizedRegNum);
  if (regExists) {
    res.status(409).json({
      error: `Registration number ${normalizedRegNum} is already assigned to another student.`,
    });
    return;
  }

  const sectionAlloc = assignStudentSection(
    parsed.data.department,
    parsed.data.year,
    parsed.data.entryType,
    parsed.data.section,
  );
  if (!sectionAlloc.ok) {
    res.status(409).json({ error: sectionAlloc.error });
    return;
  }

  const studentId = makeId('STU');
  const passwordHash = await hashSecretArgon2id(effectivePassword);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO students (
      student_id, student_name, college_email, password_hash, department, year, semester,
      batch_id, registration_number, section, entry_type,
      must_change_password, account_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)
  `).run(
    studentId,
    parsed.data.studentName,
    email,
    passwordHash,
    parsed.data.department,
    parsed.data.year,
    parsed.data.semester,
    sectionAlloc.section,
    normalizedRegNum,
    sectionAlloc.section,
    parsed.data.entryType,
    now,
    now,
  );

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: studentId,
    targetRole: 'student',
    action: 'CREATE_STUDENT',
    description: `Created student ${parsed.data.studentName} (${email}, Reg ${normalizedRegNum}) in ${parsed.data.department} Year ${parsed.data.year} ${sectionAlloc.section} (${parsed.data.entryType}). Temporary password set to ${effectivePassword === normalizedRegNum ? 'registration number' : 'custom'} (Argon2id hash); forced change enabled.`,
  });

  createNotification({
    recipientId: studentId,
    recipientRole: 'student',
    department: parsed.data.department,
    category: 'Security',
    title: 'Welcome to SmartSched AI',
    message: `Assigned to ${parsed.data.department} Year ${parsed.data.year} ${sectionAlloc.section} (${parsed.data.entryType === 'lateral' ? 'Lateral Entry' : 'Regular'}). Change your temporary password on first login.`,
  });

  res.status(201).json({
    student: {
      studentId,
      studentName: parsed.data.studentName,
      collegeEmail: email,
      department: parsed.data.department,
      year: parsed.data.year,
      semester: parsed.data.semester,
      batchId: sectionAlloc.section,
      registrationNumber: normalizedRegNum,
      section: sectionAlloc.section,
      entryType: parsed.data.entryType,
      mustChangePassword: true,
      accountStatus: 'active',
      createdAt: now,
      updatedAt: now,
    },
    sectionCapacity: {
      section: sectionAlloc.section,
      regularCount: sectionAlloc.regularCount,
      regularCapacity: SECTION_REGULAR_CAPACITY,
      lateralCount: sectionAlloc.lateralCount,
      lateralCapacity: SECTION_LATERAL_CAPACITY,
    },
  });
});

adminRouter.patch('/students/:id/status', (req, res) => {
  const parsed = statusUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Status must be active or deactivated.' });
    return;
  }

  const studentId = req.params.id;
  const student = db
    .prepare('SELECT student_id, student_name, college_email FROM students WHERE student_id = ?')
    .get(studentId) as { student_id: string; student_name: string; college_email: string } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE students SET account_status = ?, updated_at = ? WHERE student_id = ?').run(
    parsed.data.status,
    now,
    studentId,
  );

  let revokedCount = 0;
  if (parsed.data.status === 'deactivated') {
    revokedCount = revokeUserSessions(studentId, 'student', 'account_deactivated');
  }

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: studentId,
    targetRole: 'student',
    action: parsed.data.status === 'deactivated' ? 'DEACTIVATE_STUDENT' : 'ACTIVATE_STUDENT',
    description: `${parsed.data.status === 'deactivated' ? 'Deactivated' : 'Activated'} student ${student.student_name} (${student.college_email}).${revokedCount > 0 ? ` Terminated ${revokedCount} active session(s).` : ''}`,
  });

  res.json({ ok: true, status: parsed.data.status, sessionsRevoked: revokedCount });
});

adminRouter.post('/students/:id/reset-password', async (req, res) => {
  const parsed = resetStudentPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid new temporary password.' });
    return;
  }

  const studentId = req.params.id;
  const student = db
    .prepare('SELECT student_id, student_name, college_email, department, registration_number, batch_id FROM students WHERE student_id = ?')
    .get(studentId) as
    | {
        student_id: string;
        student_name: string;
        college_email: string;
        department: string;
        registration_number: string | null;
        batch_id: string;
      }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student account not found.' });
    return;
  }

  const defaultTemp = (student.registration_number || student.batch_id).trim();
  const effectivePassword = parsed.data.newTemporaryPassword.trim() || defaultTemp;
  if (effectivePassword !== defaultTemp) {
    const strengthErr = validatePasswordStrength(effectivePassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }
  }

  const newHash = await hashSecretArgon2id(effectivePassword);
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE students SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE student_id = ?',
  ).run(newHash, now, studentId);

  const revokedCount = revokeUserSessions(studentId, 'student', 'password_reset_by_admin');

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: studentId,
    targetRole: 'student',
    action: 'RESET_STUDENT_PASSWORD',
    description: `Reset password for ${student.student_name} (${student.college_email}). Enforced change on next login. Revoked ${revokedCount} session(s).`,
  });

  createNotification({
    recipientId: studentId,
    recipientRole: 'student',
    department: student.department,
    category: 'Security',
    title: 'Temporary password reset by administrator',
    message: 'Your password was reset. Use your newly assigned temporary password and update it upon sign-in.',
  });

  res.json({ ok: true, sessionsRevoked: revokedCount });
});

// FACULTY MANAGEMENT & ACCESS KEY LIFECYCLE
adminRouter.get('/faculty', (_req, res) => {
  const facultyRows = db
    .prepare(
      `SELECT faculty_id, faculty_name, college_email, department, expertise, account_status, created_at
       FROM faculty ORDER BY created_at DESC`,
    )
    .all() as Array<{
    faculty_id: string;
    faculty_name: string;
    college_email: string;
    department: string;
    expertise: string;
    account_status: string;
    created_at: string;
  }>;

  const latestCredStmt = db.prepare(`
    SELECT credential_id, key_status, issued_at, revoked_at, issued_by_admin_id, last_login_at
    FROM faculty_credentials
    WHERE faculty_id = ?
    ORDER BY issued_at DESC
    LIMIT 1
  `);

  const activeSessionCountStmt = db.prepare(`
    SELECT COUNT(*) as c FROM sessions
    WHERE user_id = ? AND user_role = 'faculty' AND revoked_at IS NULL AND expires_at > ?
  `);

  const now = new Date().toISOString();

  const faculty = facultyRows.map((f) => {
    const cred = latestCredStmt.get(f.faculty_id) as
      | {
          credential_id: string;
          key_status: string;
          issued_at: string;
          revoked_at: string | null;
          issued_by_admin_id: string;
          last_login_at: string | null;
        }
      | undefined;
    const sessionRow = activeSessionCountStmt.get(f.faculty_id, now) as { c: number };

    return {
      facultyId: f.faculty_id,
      facultyName: f.faculty_name,
      collegeEmail: f.college_email,
      department: f.department,
      expertise: f.expertise,
      accountStatus: f.account_status,
      createdAt: f.created_at,
      activeSessions: sessionRow.c,
      credential: cred
        ? {
            credentialId: cred.credential_id,
            keyStatus: cred.key_status,
            issuedAt: cred.issued_at,
            revokedAt: cred.revoked_at,
            issuedByAdminId: cred.issued_by_admin_id,
            lastLoginAt: cred.last_login_at,
          }
        : null,
    };
  });

  res.json({ faculty });
});

adminRouter.post('/faculty', async (req, res) => {
  const parsed = createFacultySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide valid faculty details.' });
    return;
  }

  const email = parsed.data.collegeEmail.toLowerCase();
  const exists = db.prepare('SELECT faculty_id FROM faculty WHERE lower(college_email) = ?').get(email);
  if (exists) {
    res.status(409).json({ error: 'A faculty account with this college email already exists.' });
    return;
  }

  const facultyId = makeId('FAC');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO faculty (faculty_id, faculty_name, college_email, department, expertise, account_status, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?)
  `).run(facultyId, parsed.data.facultyName, email, parsed.data.department, parsed.data.expertise, now);

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: facultyId,
    targetRole: 'faculty',
    action: 'CREATE_FACULTY',
    description: `Created faculty profile ${parsed.data.facultyName} (${email}) in ${parsed.data.department}.`,
  });

  let issuedKeyOnce: { accessKey: string; credentialId: string; issuedAt: string } | null = null;

  if (parsed.data.issueKeyImmediately) {
    const plainKey = generateFacultyAccessKey();
    const keyHash = await hashSecretArgon2id(plainKey);
    const credentialId = makeId('KEY');
    db.prepare(`
      INSERT INTO faculty_credentials (credential_id, faculty_id, key_hash, key_status, issued_at, issued_by_admin_id)
      VALUES (?, ?, ?, 'active', ?, ?)
    `).run(credentialId, facultyId, keyHash, now, req.auth!.userId);

    logAuditEvent({
      adminId: req.auth!.userId,
      targetUserId: facultyId,
      targetRole: 'faculty',
      action: 'ISSUE_FACULTY_KEY',
      description: `Issued initial access key ${credentialId} for ${parsed.data.facultyName}. Stored as Argon2id hash.`,
    });

    issuedKeyOnce = { accessKey: plainKey, credentialId, issuedAt: now };
  }

  res.status(201).json({
    facultyId,
    facultyName: parsed.data.facultyName,
    collegeEmail: email,
    department: parsed.data.department,
    issuedKeyOnce,
  });
});

adminRouter.patch('/faculty/:id/status', (req, res) => {
  const parsed = statusUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Status must be active or deactivated.' });
    return;
  }

  const facultyId = req.params.id;
  const faculty = db
    .prepare('SELECT faculty_id, faculty_name, college_email FROM faculty WHERE faculty_id = ?')
    .get(facultyId) as { faculty_id: string; faculty_name: string; college_email: string } | undefined;
  if (!faculty) {
    res.status(404).json({ error: 'Faculty account not found.' });
    return;
  }

  db.prepare('UPDATE faculty SET account_status = ? WHERE faculty_id = ?').run(parsed.data.status, facultyId);

  let revokedCount = 0;
  if (parsed.data.status === 'deactivated') {
    revokedCount = revokeUserSessions(facultyId, 'faculty', 'account_deactivated');
  }

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: facultyId,
    targetRole: 'faculty',
    action: parsed.data.status === 'deactivated' ? 'DEACTIVATE_FACULTY' : 'ACTIVATE_FACULTY',
    description: `${parsed.data.status === 'deactivated' ? 'Deactivated' : 'Activated'} faculty ${faculty.faculty_name} (${faculty.college_email}).${revokedCount > 0 ? ` Terminated ${revokedCount} session(s).` : ''}`,
  });

  res.json({ ok: true, status: parsed.data.status, sessionsRevoked: revokedCount });
});

async function issueOrReissueKey(
  adminId: string,
  facultyId: string,
  mode: 'issue' | 'reissue',
): Promise<{
  error?: string;
  status?: number;
  accessKey?: string;
  credentialId?: string;
  issuedAt?: string;
  revokedSessions?: number;
}> {
  const faculty = db
    .prepare('SELECT faculty_id, faculty_name, college_email, department, account_status FROM faculty WHERE faculty_id = ?')
    .get(facultyId) as
    | { faculty_id: string; faculty_name: string; college_email: string; department: string; account_status: string }
    | undefined;
  if (!faculty) {
    return { error: 'Faculty account not found.', status: 404 };
  }
  if (faculty.account_status !== 'active') {
    return { error: 'Cannot issue an access key for a deactivated faculty account.', status: 400 };
  }

  const now = new Date().toISOString();
  const plainKey = generateFacultyAccessKey();
  const keyHash = await hashSecretArgon2id(plainKey);
  const newCredentialId = makeId('KEY');

  let revokedSessions = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    // Invalidate all previous active keys so old keys remain invalid permanently
    db.prepare(`
      UPDATE faculty_credentials
      SET key_status = 'revoked', revoked_at = ?
      WHERE faculty_id = ? AND key_status = 'active'
    `).run(now, facultyId);

    revokedSessions = revokeUserSessions(facultyId, 'faculty', 'credential_revoked');

    db.prepare(`
      INSERT INTO faculty_credentials (credential_id, faculty_id, key_hash, key_status, issued_at, issued_by_admin_id)
      VALUES (?, ?, ?, 'active', ?, ?)
    `).run(newCredentialId, facultyId, keyHash, now, adminId);

    if (revokedSessions > 0) {
      logAuthEvent({
        userId: facultyId,
        userEmail: faculty.college_email,
        userRole: 'faculty',
        action: 'SESSION_REVOKED',
        status: 'revoked',
        details: `${revokedSessions} active session(s) terminated on key ${mode}.`,
      });
    }

    logAuditEvent({
      adminId,
      targetUserId: facultyId,
      targetRole: 'faculty',
      action: mode === 'reissue' ? 'REISSUE_FACULTY_KEY' : 'ISSUE_FACULTY_KEY',
      description: `${mode === 'reissue' ? 'Reissued' : 'Issued'} access key ${newCredentialId} for ${faculty.faculty_name} (${faculty.college_email}). Previous keys invalidated; ${revokedSessions} session(s) terminated.`,
    });

    createNotification({
      recipientId: facultyId,
      recipientRole: 'faculty',
      department: faculty.department,
      category: 'Credential Lifecycle',
      title: mode === 'reissue' ? 'New faculty access key issued' : 'Faculty access key issued',
      message: `Administrator issued credential ${newCredentialId}. Collect your new key through a secure institutional channel. Previous keys are no longer valid.`,
    });

    db.exec('COMMIT');
  } catch {
    db.exec('ROLLBACK');
    return { error: 'Failed to issue faculty access key.', status: 500 };
  }

  return {
    accessKey: plainKey,
    credentialId: newCredentialId,
    issuedAt: now,
    revokedSessions,
  };
}

adminRouter.post('/faculty/:id/issue-key', async (req, res) => {
  const result = await issueOrReissueKey(req.auth!.userId, req.params.id, 'issue');
  if (result.error) {
    res.status(result.status || 400).json({ error: result.error });
    return;
  }
  res.json({
    accessKey: result.accessKey,
    credentialId: result.credentialId,
    issuedAt: result.issuedAt,
    revokedSessions: result.revokedSessions,
    warning: 'This access key is shown only once. Store or transmit it securely; only its Argon2id hash is kept.',
  });
});

adminRouter.post('/faculty/:id/reissue-key', async (req, res) => {
  const result = await issueOrReissueKey(req.auth!.userId, req.params.id, 'reissue');
  if (result.error) {
    res.status(result.status || 400).json({ error: result.error });
    return;
  }
  res.json({
    accessKey: result.accessKey,
    credentialId: result.credentialId,
    issuedAt: result.issuedAt,
    revokedSessions: result.revokedSessions,
    warning: 'Previous key permanently invalidated and active sessions terminated. Copy this new key now — it will not be shown again.',
  });
});

adminRouter.post('/faculty/:id/revoke-key', (req, res) => {
  const facultyId = req.params.id;
  const faculty = db
    .prepare('SELECT faculty_id, faculty_name, college_email, department FROM faculty WHERE faculty_id = ?')
    .get(facultyId) as
    | { faculty_id: string; faculty_name: string; college_email: string; department: string }
    | undefined;
  if (!faculty) {
    res.status(404).json({ error: 'Faculty account not found.' });
    return;
  }

  const now = new Date().toISOString();
  const activeKeys = db
    .prepare("SELECT credential_id FROM faculty_credentials WHERE faculty_id = ? AND key_status = 'active'")
    .all(facultyId) as Array<{ credential_id: string }>;

  if (activeKeys.length === 0) {
    res.status(400).json({ error: 'No active access key exists to revoke for this faculty member.' });
    return;
  }

  let revokedSessions = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE faculty_credentials
      SET key_status = 'revoked', revoked_at = ?
      WHERE faculty_id = ? AND key_status = 'active'
    `).run(now, facultyId);

    revokedSessions = revokeUserSessions(facultyId, 'faculty', 'credential_revoked');

    logAuthEvent({
      userId: facultyId,
      userEmail: faculty.college_email,
      userRole: 'faculty',
      action: 'FACULTY_KEY_REVOKED',
      status: 'revoked',
      details: `Revoked credential(s) ${activeKeys.map((k) => k.credential_id).join(', ')}. Terminated ${revokedSessions} active session(s).`,
    });

    logAuditEvent({
      adminId: req.auth!.userId,
      targetUserId: facultyId,
      targetRole: 'faculty',
      action: 'REVOKE_FACULTY_KEY',
      description: `Revoked active access key(s) for ${faculty.faculty_name} (${faculty.college_email}) and terminated ${revokedSessions} active session(s).`,
    });

    createNotification({
      recipientId: facultyId,
      recipientRole: 'faculty',
      department: faculty.department,
      category: 'Credential Revoked',
      title: 'Your faculty access key has been revoked',
      message: 'Your access key was revoked by the administrator and all active sessions were terminated. Contact the administrator for a replacement key.',
    });

    db.exec('COMMIT');
  } catch {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Failed to revoke faculty access key.' });
    return;
  }

  res.json({ ok: true, revokedAt: now, sessionsRevoked: revokedSessions });
});

adminRouter.get('/faculty/:id/history', (req, res) => {
  const facultyId = req.params.id;
  const credentials = db
    .prepare(
      `SELECT credential_id, key_status, issued_at, revoked_at, issued_by_admin_id, last_login_at
       FROM faculty_credentials WHERE faculty_id = ? ORDER BY issued_at DESC`,
    )
    .all(facultyId);
  const authHistory = db
    .prepare(
      `SELECT log_id, action, timestamp, status, details
       FROM authentication_logs WHERE user_id = ? AND user_role = 'faculty'
       ORDER BY timestamp DESC LIMIT 50`,
    )
    .all(facultyId);

  res.json({ credentials, authHistory });
});

// ACTIVE SESSIONS
adminRouter.get('/sessions', (_req, res) => {
  const now = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT session_id, user_id, user_email, user_name, user_role, department,
              credential_id, ip_address, user_agent, created_at, last_seen_at, expires_at
       FROM sessions
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY last_seen_at DESC`,
    )
    .all(now) as Array<{
    session_id: string;
    user_id: string;
    user_email: string;
    user_name: string;
    user_role: string;
    department: string | null;
    credential_id: string | null;
    ip_address: string;
    user_agent: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
  }>;

  res.json({
    sessions: rows.map((r) => ({
      sessionId: r.session_id,
      sessionPreview: r.session_id.slice(0, 12),
      userId: r.user_id,
      userEmail: r.user_email,
      userName: r.user_name,
      userRole: r.user_role,
      department: r.department,
      credentialId: r.credential_id,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at,
      expiresAt: r.expires_at,
    })),
  });
});

adminRouter.post('/sessions/:sessionId/revoke', (req, res) => {
  const targetSessionId = req.params.sessionId;
  const session = db
    .prepare('SELECT session_id, user_id, user_email, user_role FROM sessions WHERE session_id = ? AND revoked_at IS NULL')
    .get(targetSessionId) as
    | { session_id: string; user_id: string; user_email: string; user_role: string }
    | undefined;
  if (!session) {
    res.status(404).json({ error: 'Active session not found.' });
    return;
  }

  db.prepare('UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE session_id = ?').run(
    new Date().toISOString(),
    'revoked_by_admin',
    targetSessionId,
  );

  logAuthEvent({
    userId: session.user_id,
    userEmail: session.user_email,
    userRole: session.user_role,
    action: 'SESSION_REVOKED',
    status: 'revoked',
    details: `Session ${targetSessionId.slice(0, 12)} terminated by administrator ${req.auth!.userId}.`,
  });

  logAuditEvent({
    adminId: req.auth!.userId,
    targetUserId: session.user_id,
    targetRole: session.user_role,
    action: 'REVOKE_SESSION',
    description: `Manually terminated active session ${targetSessionId.slice(0, 12)} for ${session.user_email}.`,
  });

  res.json({ ok: true });
});

// IMMUTABLE AUTH & AUDIT LOGS
adminRouter.get('/auth-logs', (req, res) => {
  const roleFilter = typeof req.query.role === 'string' && req.query.role !== 'all' ? req.query.role : null;
  const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;

  const conditions: string[] = [];
  const params: Array<string> = [];
  if (roleFilter) {
    conditions.push('user_role = ?');
    params.push(roleFilter);
  }
  if (statusFilter) {
    conditions.push('status = ?');
    params.push(statusFilter);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const logs = db
    .prepare(
      `SELECT log_id, user_id, user_email, user_role, action, timestamp, status, details
       FROM authentication_logs ${where}
       ORDER BY timestamp DESC LIMIT 200`,
    )
    .all(...params);

  res.json({ logs });
});

adminRouter.get('/audit-logs', (_req, res) => {
  const logs = db
    .prepare(
      `SELECT log_id, admin_id, target_user_id, target_role, action, timestamp, description
       FROM credential_audit_logs
       ORDER BY timestamp DESC LIMIT 200`,
    )
    .all();

  res.json({ logs });
});
