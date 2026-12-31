import type { Request, Response, NextFunction } from 'express';
import { db, logAuthEvent, revokeUserSessions } from './db.ts';
import type { UserRole } from './db.ts';
import {
  clearSessionCookie,
  constantTimeEqual,
  getSessionCookieToken,
  sha256Hex,
  verifyOriginOrCustomHeader,
} from './security.ts';

export interface AuthContext {
  sessionId: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  department: string | null;
  batchId: string | null;
  registrationNumber: string | null;
  section: string | null;
  entryType: 'regular' | 'lateral' | null;
  year: number | null;
  semester: number | null;
  expertise: string | null;
  mustChangePassword: boolean;
  credentialId: string | null;
  csrfToken: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface SessionRow {
  session_id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  user_role: UserRole;
  credential_id: string | null;
  department: string | null;
  csrf_token: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const rawToken = getSessionCookieToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const sessionId = sha256Hex(rawToken);
  const session = db
    .prepare(
      `SELECT session_id, user_id, user_email, user_name, user_role, credential_id, department,
              csrf_token, expires_at, revoked_at, revoked_reason
       FROM sessions WHERE session_id = ?`,
    )
    .get(sessionId) as SessionRow | undefined;

  if (!session) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session not found. Please sign in again.' });
    return;
  }

  if (session.revoked_at) {
    clearSessionCookie(res);
    res.status(401).json({
      error:
        session.revoked_reason === 'credential_revoked'
          ? 'Your faculty access key has been revoked by the administrator. Session terminated.'
          : 'Your session has been revoked. Please sign in again.',
    });
    return;
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  let department: string | null = session.department;
  let batchId: string | null = null;
  let registrationNumber: string | null = null;
  let section: string | null = null;
  let entryType: 'regular' | 'lateral' | null = null;
  let year: number | null = null;
  let semester: number | null = null;
  let expertise: string | null = null;
  let mustChangePassword = false;

  if (session.user_role === 'student') {
    const student = db
      .prepare(
        `SELECT student_name, college_email, department, year, semester, batch_id,
                registration_number, section, entry_type, must_change_password, account_status
         FROM students WHERE student_id = ?`,
      )
      .get(session.user_id) as
      | {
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
        }
      | undefined;

    if (!student || student.account_status !== 'active') {
      revokeUserSessions(session.user_id, 'student', 'account_deactivated');
      clearSessionCookie(res);
      res.status(401).json({ error: 'Your student account is deactivated.' });
      return;
    }

    department = student.department;
    section = student.section || student.batch_id;
    batchId = section;
    registrationNumber = student.registration_number || null;
    entryType = student.entry_type === 'lateral' ? 'lateral' : 'regular';
    year = student.year;
    semester = student.semester;
    mustChangePassword = student.must_change_password === 1;
  } else if (session.user_role === 'faculty') {
    const faculty = db
      .prepare(
        `SELECT faculty_name, college_email, department, expertise, account_status
         FROM faculty WHERE faculty_id = ?`,
      )
      .get(session.user_id) as
      | {
          faculty_name: string;
          college_email: string;
          department: string;
          expertise: string;
          account_status: string;
        }
      | undefined;

    if (!faculty || faculty.account_status !== 'active') {
      revokeUserSessions(session.user_id, 'faculty', 'account_deactivated');
      clearSessionCookie(res);
      res.status(401).json({ error: 'Your faculty account is deactivated.' });
      return;
    }

    // CRITICAL: Re-validate that the exact faculty access key used for this session is still active
    if (!session.credential_id) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Invalid faculty credential binding.' });
      return;
    }
    const cred = db
      .prepare('SELECT key_status FROM faculty_credentials WHERE credential_id = ? AND faculty_id = ?')
      .get(session.credential_id, session.user_id) as { key_status: string } | undefined;

    if (!cred || cred.key_status !== 'active') {
      db.prepare('UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE session_id = ?').run(
        new Date().toISOString(),
        'credential_revoked',
        session.session_id,
      );
      clearSessionCookie(res);
      res.status(401).json({
        error: 'Your faculty access key has been revoked by the administrator. Session terminated.',
      });
      return;
    }

    department = faculty.department;
    expertise = faculty.expertise;
  } else if (session.user_role === 'admin') {
    const admin = db
      .prepare('SELECT admin_email, account_status FROM administrators WHERE admin_id = ?')
      .get(session.user_id) as { admin_email: string; account_status: string } | undefined;
    if (!admin || admin.account_status !== 'active') {
      revokeUserSessions(session.user_id, 'admin', 'account_deactivated');
      clearSessionCookie(res);
      res.status(401).json({ error: 'Administrator account is inactive.' });
      return;
    }
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE session_id = ?').run(
    new Date().toISOString(),
    session.session_id,
  );

  req.auth = {
    sessionId: session.session_id,
    userId: session.user_id,
    userEmail: session.user_email,
    userName: session.user_name,
    userRole: session.user_role,
    department,
    batchId,
    registrationNumber,
    section,
    entryType,
    year,
    semester,
    expertise,
    mustChangePassword,
    credentialId: session.credential_id,
    csrfToken: session.csrf_token,
  };

  next();
}

export function requireRole(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.auth.userRole)) {
      logAuthEvent({
        userId: req.auth.userId,
        userEmail: req.auth.userEmail,
        userRole: req.auth.userRole,
        action: 'UNAUTHORIZED_ACCESS',
        status: 'blocked',
        details: `Attempted to access ${req.method} ${req.path} (requires ${allowed.join('/')})`,
      });
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

export function requirePasswordChanged(req: Request, res: Response, next: NextFunction): void {
  if (req.auth && req.auth.userRole === 'student' && req.auth.mustChangePassword) {
    res.status(403).json({
      error: 'You must change your temporary password before accessing the dashboard.',
      code: 'MUST_CHANGE_PASSWORD',
    });
    return;
  }
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  if (!verifyOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Request origin verification failed.' });
    return;
  }
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const tokenHeader = req.headers['x-csrf-token'];
  if (typeof tokenHeader !== 'string' || !constantTimeEqual(tokenHeader, req.auth.csrfToken)) {
    res.status(403).json({ error: 'Invalid CSRF token. Please refresh and try again.' });
    return;
  }
  next();
}
