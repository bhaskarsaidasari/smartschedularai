import { Router } from 'express';
import { z } from 'zod';
import {
  db,
  getAdminCount,
  logAuditEvent,
  logAuthEvent,
  makeId,
} from '../db.ts';
import type { UserRole } from '../db.ts';
import {
  checkRateLimit,
  clearRateLimit,
  clearSessionCookie,
  generateOpaqueToken,
  getClientIp,
  getSessionExpiryIso,
  hashSecretArgon2id,
  recordRateLimitFailure,
  setSessionCookie,
  sha256Hex,
  validatePasswordStrength,
  verifyOriginOrCustomHeader,
  verifySecretArgon2id,
} from '../security.ts';
import { requireAuth, requireCsrf } from '../middleware.ts';

export const authRouter = Router();

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_IP_ATTEMPTS = 12;
const MAX_EMAIL_ATTEMPTS = 6;

const setupAdminSchema = z.object({
  email: z.string().trim().email().max(160),
  secret: z.string().min(12).max(200),
  confirmSecret: z.string().min(12).max(200),
});

const studentLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
});

const facultyLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  accessKey: z.string().trim().min(6).max(120),
});

const adminLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  secretKey: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
  confirmPassword: z.string().min(1).max(200),
});

function createSessionForUser(
  req: Parameters<typeof getClientIp>[0],
  res: Parameters<typeof setSessionCookie>[0],
  user: {
    userId: string;
    userEmail: string;
    userName: string;
    userRole: UserRole;
    department: string | null;
    credentialId?: string | null;
  },
): string {
  const rawToken = generateOpaqueToken();
  const sessionId = sha256Hex(rawToken);
  const csrfToken = generateOpaqueToken();
  const now = new Date().toISOString();
  const expiresAt = getSessionExpiryIso();
  const ip = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] || 'Unknown').slice(0, 240);

  db.prepare(`
    INSERT INTO sessions (
      session_id, user_id, user_email, user_name, user_role, credential_id, department,
      csrf_token, ip_address, user_agent, created_at, last_seen_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    user.userId,
    user.userEmail,
    user.userName,
    user.userRole,
    user.credentialId ?? null,
    user.department,
    csrfToken,
    ip,
    userAgent,
    now,
    now,
    expiresAt,
  );

  setSessionCookie(res, rawToken);
  return csrfToken;
}

authRouter.get('/setup-status', (_req, res) => {
  const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim();
  const envAdminSecret = process.env.ADMIN_SECRET || '';
  const envAdminConfigured = Boolean(envAdminEmail && envAdminSecret && envAdminSecret.length >= 12);
  const adminCount = getAdminCount();
  res.json({
    adminSetupRequired: !envAdminConfigured && adminCount === 0,
    envAdminConfigured,
  });
});

// Safe faculty email picker endpoint for login screen (zero credential/key data exposed)
authRouter.get('/faculty-emails', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT faculty_name, college_email, department
       FROM faculty
       WHERE account_status = 'active'
       ORDER BY department ASC, faculty_name ASC`,
    )
    .all() as Array<{ faculty_name: string; college_email: string; department: string }>;

  res.json({
    faculty: rows.map((r) => ({
      name: r.faculty_name,
      email: r.college_email,
      department: r.department,
    })),
  });
});

// One-time atomic bootstrap route when ADMIN_SECRET is not yet set in env and no admin exists
authRouter.post('/setup-admin', async (req, res) => {
  if (!verifyOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Request origin verification failed.' });
    return;
  }

  const envAdminConfigured = Boolean(
    (process.env.ADMIN_EMAIL || '').trim() && (process.env.ADMIN_SECRET || '').length >= 12,
  );
  if (envAdminConfigured || getAdminCount() > 0) {
    res.status(403).json({ error: 'Administrator account is already configured. Public registration is disabled.' });
    return;
  }

  const parsed = setupAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid email and secret key of at least 12 characters.' });
    return;
  }
  const { email, secret, confirmSecret } = parsed.data;
  if (secret !== confirmSecret) {
    res.status(400).json({ error: 'Secret key confirmation does not match.' });
    return;
  }

  const strengthErr = validatePasswordStrength(secret);
  if (strengthErr) {
    res.status(400).json({ error: strengthErr });
    return;
  }

  const normalizedEmail = email.toLowerCase();
  const secretHash = await hashSecretArgon2id(secret);
  const now = new Date().toISOString();
  const adminId = 'ADM-ROOT-01';

  // Atomic check-and-insert
  db.exec('BEGIN IMMEDIATE');
  try {
    const existingCount = getAdminCount();
    if (existingCount > 0) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: 'Administrator account has already been claimed.' });
      return;
    }
    db.prepare(`
      INSERT INTO administrators (admin_id, admin_email, secret_hash, account_status, created_at, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?)
    `).run(adminId, normalizedEmail, secretHash, now, now);
    logAuditEvent({
      adminId,
      targetUserId: adminId,
      targetRole: 'admin',
      action: 'INITIAL_ADMIN_SETUP',
      description: `Configured initial administrator account for ${normalizedEmail} with Argon2id secret hash.`,
    });
    logAuthEvent({
      userId: adminId,
      userEmail: normalizedEmail,
      userRole: 'admin',
      action: 'ADMIN_SETUP',
      status: 'success',
      details: 'First-run administrator configuration completed.',
    });
    db.exec('COMMIT');
  } catch {
    db.exec('ROLLBACK');
    res.status(409).json({ error: 'Unable to initialize administrator account.' });
    return;
  }

  const csrfToken = createSessionForUser(req, res, {
    userId: adminId,
    userEmail: normalizedEmail,
    userName: 'System Administrator',
    userRole: 'admin',
    department: 'Administration',
  });

  res.status(201).json({
    csrfToken,
    user: {
      userId: adminId,
      userEmail: normalizedEmail,
      userName: 'System Administrator',
      userRole: 'admin',
      department: 'Administration',
      mustChangePassword: false,
    },
  });
});

authRouter.post('/login/student', async (req, res) => {
  if (!verifyOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Request origin verification failed.' });
    return;
  }
  const parsed = studentLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid college email and password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const ip = getClientIp(req);
  const ipKey = `student:ip:${ip}`;
  const emailKey = `student:email:${email}`;

  const ipLimit = checkRateLimit(ipKey, MAX_IP_ATTEMPTS, RATE_WINDOW_MS);
  const emailLimit = checkRateLimit(emailKey, MAX_EMAIL_ATTEMPTS, RATE_WINDOW_MS);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    res.setHeader('Retry-After', String(retry));
    logAuthEvent({
      userEmail: email,
      userRole: 'student',
      action: 'STUDENT_LOGIN',
      status: 'blocked',
      details: `Rate limit triggered for ${ip}. Retry after ${retry}s.`,
    });
    res.status(429).json({ error: `Too many failed attempts. Try again in ${retry} seconds.` });
    return;
  }

  const student = db
    .prepare(
      `SELECT student_id, student_name, college_email, password_hash, department, year, semester,
              batch_id, registration_number, section, entry_type, must_change_password, account_status
       FROM students WHERE lower(college_email) = ?`,
    )
    .get(email) as
    | {
        student_id: string;
        student_name: string;
        college_email: string;
        password_hash: string;
        department: string;
        year: number;
        semester: number;
        batch_id: string;
        registration_number: string | null;
        section: string | null;
        entry_type: string | null;
        must_change_password: number;
        account_status: string;
      }
    | undefined;

  if (!student) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userEmail: email,
      userRole: 'student',
      action: 'STUDENT_LOGIN',
      status: 'failure',
      details: 'Invalid email or password.',
    });
    res.status(401).json({ error: 'Invalid college email or password.' });
    return;
  }

  const valid = await verifySecretArgon2id(parsed.data.password, student.password_hash);
  if (!valid) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userId: student.student_id,
      userEmail: email,
      userRole: 'student',
      action: 'STUDENT_LOGIN',
      status: 'failure',
      details: 'Password verification failed.',
    });
    res.status(401).json({ error: 'Invalid college email or password.' });
    return;
  }

  if (student.account_status !== 'active') {
    logAuthEvent({
      userId: student.student_id,
      userEmail: email,
      userRole: 'student',
      action: 'STUDENT_LOGIN',
      status: 'blocked',
      details: 'Login rejected because account is deactivated.',
    });
    res.status(403).json({ error: 'Your student account is deactivated. Contact your administrator.' });
    return;
  }

  clearRateLimit(emailKey);
  const csrfToken = createSessionForUser(req, res, {
    userId: student.student_id,
    userEmail: student.college_email,
    userName: student.student_name,
    userRole: 'student',
    department: student.department,
  });

  logAuthEvent({
    userId: student.student_id,
    userEmail: student.college_email,
    userRole: 'student',
    action: 'STUDENT_LOGIN',
    status: 'success',
    details: student.must_change_password === 1 ? 'First login (password change required).' : 'Authenticated successfully.',
  });

  res.json({
    csrfToken,
    user: {
      userId: student.student_id,
      userEmail: student.college_email,
      userName: student.student_name,
      userRole: 'student',
      department: student.department,
      year: student.year,
      semester: student.semester,
      batchId: student.section || student.batch_id,
      registrationNumber: student.registration_number,
      section: student.section || student.batch_id,
      entryType: student.entry_type === 'lateral' ? 'lateral' : 'regular',
      mustChangePassword: student.must_change_password === 1,
    },
  });
});

authRouter.post('/login/faculty', async (req, res) => {
  if (!verifyOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Request origin verification failed.' });
    return;
  }
  const parsed = facultyLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your official college email and admin-issued access key.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const submittedKey = parsed.data.accessKey.toUpperCase();
  const ip = getClientIp(req);
  const ipKey = `faculty:ip:${ip}`;
  const emailKey = `faculty:email:${email}`;

  const ipLimit = checkRateLimit(ipKey, MAX_IP_ATTEMPTS, RATE_WINDOW_MS);
  const emailLimit = checkRateLimit(emailKey, MAX_EMAIL_ATTEMPTS, RATE_WINDOW_MS);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    res.setHeader('Retry-After', String(retry));
    logAuthEvent({
      userEmail: email,
      userRole: 'faculty',
      action: 'FACULTY_LOGIN',
      status: 'blocked',
      details: `Rate limit triggered for ${ip}. Retry after ${retry}s.`,
    });
    res.status(429).json({ error: `Too many failed attempts. Try again in ${retry} seconds.` });
    return;
  }

  const faculty = db
    .prepare(
      `SELECT faculty_id, faculty_name, college_email, department, expertise, account_status
       FROM faculty WHERE lower(college_email) = ?`,
    )
    .get(email) as
    | {
        faculty_id: string;
        faculty_name: string;
        college_email: string;
        department: string;
        expertise: string;
        account_status: string;
      }
    | undefined;

  if (!faculty) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userEmail: email,
      userRole: 'faculty',
      action: 'FACULTY_LOGIN',
      status: 'failure',
      details: 'Faculty account not found.',
    });
    res.status(401).json({ error: 'Invalid college email or faculty access key.' });
    return;
  }

  if (faculty.account_status !== 'active') {
    logAuthEvent({
      userId: faculty.faculty_id,
      userEmail: email,
      userRole: 'faculty',
      action: 'FACULTY_LOGIN',
      status: 'blocked',
      details: 'Login rejected because faculty account is deactivated.',
    });
    res.status(403).json({ error: 'Your faculty account is deactivated. Contact the administrator.' });
    return;
  }

  const activeCred = db
    .prepare(
      `SELECT credential_id, key_hash
       FROM faculty_credentials
       WHERE faculty_id = ? AND key_status = 'active'
       ORDER BY issued_at DESC LIMIT 1`,
    )
    .get(faculty.faculty_id) as { credential_id: string; key_hash: string } | undefined;

  if (!activeCred) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userId: faculty.faculty_id,
      userEmail: email,
      userRole: 'faculty',
      action: 'FACULTY_LOGIN',
      status: 'failure',
      details: 'No active faculty access key found (unissued or revoked).',
    });
    res.status(401).json({ error: 'No active access key exists for this account. Contact the administrator.' });
    return;
  }

  const valid = await verifySecretArgon2id(submittedKey, activeCred.key_hash);
  if (!valid) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userId: faculty.faculty_id,
      userEmail: email,
      userRole: 'faculty',
      action: 'FACULTY_LOGIN',
      status: 'failure',
      details: 'Submitted faculty access key is invalid or revoked.',
    });
    res.status(401).json({ error: 'Invalid or revoked faculty access key.' });
    return;
  }

  clearRateLimit(emailKey);
  db.prepare('UPDATE faculty_credentials SET last_login_at = ? WHERE credential_id = ?').run(
    new Date().toISOString(),
    activeCred.credential_id,
  );

  const csrfToken = createSessionForUser(req, res, {
    userId: faculty.faculty_id,
    userEmail: faculty.college_email,
    userName: faculty.faculty_name,
    userRole: 'faculty',
    department: faculty.department,
    credentialId: activeCred.credential_id,
  });

  logAuthEvent({
    userId: faculty.faculty_id,
    userEmail: faculty.college_email,
    userRole: 'faculty',
    action: 'FACULTY_LOGIN',
    status: 'success',
    details: `Authenticated using active credential ${activeCred.credential_id}.`,
  });

  res.json({
    csrfToken,
    user: {
      userId: faculty.faculty_id,
      userEmail: faculty.college_email,
      userName: faculty.faculty_name,
      userRole: 'faculty',
      department: faculty.department,
      expertise: faculty.expertise,
      credentialId: activeCred.credential_id,
      mustChangePassword: false,
    },
  });
});

authRouter.post('/login/admin', async (req, res) => {
  if (!verifyOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Request origin verification failed.' });
    return;
  }
  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the configured administrator email and secret key.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const ip = getClientIp(req);
  const ipKey = `admin:ip:${ip}`;
  const emailKey = `admin:email:${email}`;

  const ipLimit = checkRateLimit(ipKey, 8, RATE_WINDOW_MS);
  const emailLimit = checkRateLimit(emailKey, 5, RATE_WINDOW_MS);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const retry = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    res.setHeader('Retry-After', String(retry));
    logAuthEvent({
      userEmail: email,
      userRole: 'admin',
      action: 'ADMIN_LOGIN',
      status: 'blocked',
      details: `Admin rate limit triggered for ${ip}. Retry after ${retry}s.`,
    });
    res.status(429).json({ error: `Too many failed attempts. Try again in ${retry} seconds.` });
    return;
  }

  const admin = db
    .prepare('SELECT admin_id, admin_email, secret_hash, account_status FROM administrators WHERE lower(admin_email) = ?')
    .get(email) as
    | { admin_id: string; admin_email: string; secret_hash: string; account_status: string }
    | undefined;

  if (!admin || admin.account_status !== 'active') {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userEmail: email,
      userRole: 'admin',
      action: 'ADMIN_LOGIN',
      status: 'failure',
      details: 'Administrator email not recognized or inactive.',
    });
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  const valid = await verifySecretArgon2id(parsed.data.secretKey, admin.secret_hash);
  if (!valid) {
    recordRateLimitFailure(ipKey, RATE_WINDOW_MS);
    recordRateLimitFailure(emailKey, RATE_WINDOW_MS);
    logAuthEvent({
      userId: admin.admin_id,
      userEmail: email,
      userRole: 'admin',
      action: 'ADMIN_LOGIN',
      status: 'failure',
      details: 'Administrator secret verification failed.',
    });
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  clearRateLimit(emailKey);
  const csrfToken = createSessionForUser(req, res, {
    userId: admin.admin_id,
    userEmail: admin.admin_email,
    userName: 'System Administrator',
    userRole: 'admin',
    department: 'Administration',
  });

  logAuthEvent({
    userId: admin.admin_id,
    userEmail: admin.admin_email,
    userRole: 'admin',
    action: 'ADMIN_LOGIN',
    status: 'success',
    details: 'Administrator session established.',
  });

  res.json({
    csrfToken,
    user: {
      userId: admin.admin_id,
      userEmail: admin.admin_email,
      userName: 'System Administrator',
      userRole: 'admin',
      department: 'Administration',
      mustChangePassword: false,
    },
  });
});

authRouter.get('/me', requireAuth, (req, res) => {
  const auth = req.auth!;
  let credentialInfo: {
    credentialId: string;
    keyStatus: string;
    issuedAt: string;
    revokedAt: string | null;
    lastLoginAt: string | null;
  } | null = null;

  if (auth.userRole === 'faculty' && auth.credentialId) {
    const cred = db
      .prepare(
        `SELECT credential_id, key_status, issued_at, revoked_at, last_login_at
         FROM faculty_credentials WHERE credential_id = ? AND faculty_id = ?`,
      )
      .get(auth.credentialId, auth.userId) as
      | {
          credential_id: string;
          key_status: string;
          issued_at: string;
          revoked_at: string | null;
          last_login_at: string | null;
        }
      | undefined;
    if (cred) {
      credentialInfo = {
        credentialId: cred.credential_id,
        keyStatus: cred.key_status,
        issuedAt: cred.issued_at,
        revokedAt: cred.revoked_at,
        lastLoginAt: cred.last_login_at,
      };
    }
  }

  res.json({
    csrfToken: auth.csrfToken,
    user: {
      userId: auth.userId,
      userEmail: auth.userEmail,
      userName: auth.userName,
      userRole: auth.userRole,
      department: auth.department,
      batchId: auth.batchId,
      registrationNumber: auth.registrationNumber,
      section: auth.section,
      entryType: auth.entryType,
      year: auth.year,
      semester: auth.semester,
      expertise: auth.expertise,
      mustChangePassword: auth.mustChangePassword,
      credentialInfo,
    },
  });
});

authRouter.post('/logout', requireAuth, requireCsrf, (req, res) => {
  const auth = req.auth!;
  db.prepare('UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE session_id = ?').run(
    new Date().toISOString(),
    'user_logout',
    auth.sessionId,
  );
  logAuthEvent({
    userId: auth.userId,
    userEmail: auth.userEmail,
    userRole: auth.userRole,
    action: 'LOGOUT',
    status: 'success',
    details: 'User signed out and session closed.',
  });
  clearSessionCookie(res);
  res.json({ ok: true });
});

// STUDENT ONLY password change endpoint
authRouter.post('/change-password', requireAuth, requireCsrf, async (req, res) => {
  const auth = req.auth!;
  if (auth.userRole !== 'student') {
    logAuthEvent({
      userId: auth.userId,
      userEmail: auth.userEmail,
      userRole: auth.userRole,
      action: 'PASSWORD_CHANGE_BLOCKED',
      status: 'blocked',
      details: `${auth.userRole} accounts cannot self-change credentials.`,
    });
    res.status(403).json({
      error: 'Only students can change their own password. Faculty keys and administrator secrets are admin-controlled.',
    });
    return;
  }

  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Complete current password, new password, and confirmation.' });
    return;
  }

  const { currentPassword, newPassword, confirmPassword } = parsed.data;
  if (newPassword !== confirmPassword) {
    res.status(400).json({ error: 'New password and confirmation do not match.' });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ error: 'New password must differ from your current password.' });
    return;
  }
  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) {
    res.status(400).json({ error: strengthErr });
    return;
  }

  const student = db
    .prepare('SELECT password_hash, student_name FROM students WHERE student_id = ?')
    .get(auth.userId) as { password_hash: string; student_name: string } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student record not found.' });
    return;
  }

  const valid = await verifySecretArgon2id(currentPassword, student.password_hash);
  if (!valid) {
    logAuthEvent({
      userId: auth.userId,
      userEmail: auth.userEmail,
      userRole: 'student',
      action: 'STUDENT_PASSWORD_CHANGE',
      status: 'failure',
      details: 'Current password verification failed.',
    });
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  const newHash = await hashSecretArgon2id(newPassword);
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE students SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE student_id = ?',
  ).run(newHash, now, auth.userId);

  // Revoke any other active sessions for this student
  db.prepare(
    `UPDATE sessions SET revoked_at = ?, revoked_reason = 'password_changed'
     WHERE user_id = ? AND user_role = 'student' AND session_id != ? AND revoked_at IS NULL`,
  ).run(now, auth.userId, auth.sessionId);

  logAuthEvent({
    userId: auth.userId,
    userEmail: auth.userEmail,
    userRole: 'student',
    action: 'STUDENT_PASSWORD_CHANGE',
    status: 'success',
    details: 'Password updated and stored with Argon2id hash.',
  });
  logAuditEvent({
    adminId: auth.userId,
    targetUserId: auth.userId,
    targetRole: 'student',
    action: 'SELF_PASSWORD_CHANGE',
    description: `Student ${student.student_name} updated their own password.`,
  });

  res.json({ ok: true, message: 'Password updated successfully.' });
});

// Helper re-exported so other modules can share makeId if needed
export { makeId };
