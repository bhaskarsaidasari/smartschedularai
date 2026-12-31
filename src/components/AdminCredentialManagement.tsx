import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  UserPlus,
  X,
  History,
  Power,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../lib/api';
import type {
  AuditLogRecord,
  AuthLogRecord,
  FacultyHistoryResponse,
  FacultyRecord,
  SectionSummary,
  SessionRecord,
  StudentRecord,
} from '../types';

type SubTab = 'students' | 'faculty' | 'sessions' | 'auth-logs' | 'audit-logs';

const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical', 'Civil'] as const;

function getBranchCode(department: string): string {
  const lower = department.toLowerCase();
  if (lower.includes('computer') || lower.includes('cse')) return 'cse';
  if (lower.includes('electronic') || lower.includes('ece')) return 'ece';
  if (lower.includes('mechanical') || lower.includes('mech')) return 'mech';
  if (lower.includes('civil')) return 'civil';
  return lower.replace(/[^a-z0-9]/g, '').slice(0, 6) || 'gen';
}

function buildStudentEmail(fullName: string, year: string, department: string): string {
  const slug = fullName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!slug) return '';
  return `${slug}.${year}.${getBranchCode(department)}@email.com`;
}

interface RevealedKeyState {
  facultyName: string;
  collegeEmail: string;
  credentialId: string;
  accessKey: string;
  issuedAt: string;
  warning: string;
}

export function AdminCredentialManagement({ onDataChanged }: { onDataChanged: () => void }) {
  const [subTab, setSubTab] = useState<SubTab>('faculty');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [sections, setSections] = useState<SectionSummary[]>([]);
  const [faculty, setFaculty] = useState<FacultyRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [authLogs, setAuthLogs] = useState<AuthLogRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [logRoleFilter, setLogRoleFilter] = useState('all');
  const [logStatusFilter, setLogStatusFilter] = useState('all');

  // Modals
  const [showCreateStudent, setShowCreateStudent] = useState(false);
  const [resetTarget, setResetTarget] = useState<StudentRecord | null>(null);
  const [showCreateFaculty, setShowCreateFaculty] = useState(false);
  const [revealedKey, setRevealedKey] = useState<RevealedKeyState | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<FacultyRecord | null>(null);
  const [historyData, setHistoryData] = useState<FacultyHistoryResponse | null>(null);
  const [revokeConfirmTarget, setRevokeConfirmTarget] = useState<FacultyRecord | null>(null);

  // Student create form (NO default registration number — admin must enter each student's unique reg no.)
  const [stName, setStName] = useState('');
  const [stEmail, setStEmail] = useState('');
  const [stEmailTouched, setStEmailTouched] = useState(false);
  const [stDept, setStDept] = useState<string>('Computer Science');
  const [stYear, setStYear] = useState('3');
  const [stSemester, setStSemester] = useState('5');
  const [stRegNum, setStRegNum] = useState('');
  const [stEntryType, setStEntryType] = useState<'regular' | 'lateral'>('regular');
  const [stSection, setStSection] = useState('');
  const [stPassword, setStPassword] = useState('');
  const [stPasswordTouched, setStPasswordTouched] = useState(false);

  // Reset password form
  const [resetPassword, setResetPassword] = useState('');

  // Faculty create form
  const [facName, setFacName] = useState('');
  const [facEmail, setFacEmail] = useState('');
  const [facDept, setFacDept] = useState<string>('Computer Science');
  const [facExpertise, setFacExpertise] = useState('');
  const [facIssueNow, setFacIssueNow] = useState(true);

  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, secRes, fRes, sesRes, aRes, audRes] = await Promise.all([
        apiRequest<{ students: StudentRecord[] }>('/api/admin/students'),
        apiRequest<{ sections: SectionSummary[] }>('/api/admin/sections'),
        apiRequest<{ faculty: FacultyRecord[] }>('/api/admin/faculty'),
        apiRequest<{ sessions: SessionRecord[] }>('/api/admin/sessions'),
        apiRequest<{ logs: AuthLogRecord[] }>(
          `/api/admin/auth-logs?role=${encodeURIComponent(logRoleFilter)}&status=${encodeURIComponent(logStatusFilter)}`,
        ),
        apiRequest<{ logs: AuditLogRecord[] }>('/api/admin/audit-logs'),
      ]);
      setStudents(sRes.students);
      setSections(secRes.sections);
      setFaculty(fRes.faculty);
      setSessions(sesRes.sessions);
      setAuthLogs(aRes.logs);
      setAuditLogs(audRes.logs);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load credential records.',
      });
    } finally {
      setLoading(false);
    }
  }, [logRoleFilter, logStatusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusyId('create-student');
    try {
      const normalizedReg = stRegNum.trim().toUpperCase();
      const res = await apiRequest<{
        student: StudentRecord;
        sectionCapacity: {
          section: string;
          regularCount: number;
          regularCapacity: number;
          lateralCount: number;
          lateralCapacity: number;
        };
      }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          studentName: stName,
          collegeEmail: stEmail,
          department: stDept,
          year: Number(stYear),
          semester: Number(stSemester),
          registrationNumber: normalizedReg,
          entryType: stEntryType,
          section: stSection.trim() || null,
          initialPassword: stPassword.trim() || normalizedReg,
        }),
      });
      setShowCreateStudent(false);
      setStName('');
      setStEmail('');
      setStEmailTouched(false);
      setStRegNum('');
      setStEntryType('regular');
      setStSection('');
      setStPassword('');
      setStPasswordTouched(false);
      setFeedback({
        kind: 'ok',
        text: `Student created (${normalizedReg}) in ${stDept} Year ${stYear} ${res.sectionCapacity.section} (${res.sectionCapacity.regularCount}/${res.sectionCapacity.regularCapacity} Regular, ${res.sectionCapacity.lateralCount}/${res.sectionCapacity.lateralCapacity} Lateral). Default temporary password is the registration number.`,
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to create student.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStudentStatus(s: StudentRecord) {
    setFeedback(null);
    setBusyId(s.studentId);
    const nextStatus = s.accountStatus === 'active' ? 'deactivated' : 'active';
    try {
      const res = await apiRequest<{ sessionsRevoked: number }>(
        `/api/admin/students/${s.studentId}/status`,
        { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) },
      );
      setFeedback({
        kind: 'ok',
        text: `${s.studentName} marked ${nextStatus}.${res.sessionsRevoked > 0 ? ` ${res.sessionsRevoked} session(s) revoked.` : ''}`,
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to update account status.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetStudentPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback(null);
    setBusyId(resetTarget.studentId);
    try {
      const defaultReg = resetTarget.registrationNumber || resetTarget.batchId;
      const effectiveTemp = resetPassword.trim() || defaultReg;
      const res = await apiRequest<{ sessionsRevoked: number }>(
        `/api/admin/students/${resetTarget.studentId}/reset-password`,
        { method: 'POST', body: JSON.stringify({ newTemporaryPassword: effectiveTemp }) },
      );
      setFeedback({
        kind: 'ok',
        text: `Temporary password reset for ${resetTarget.studentName}${resetPassword.trim() ? '' : ` to registration number (${defaultReg})`}. Forced change enabled; ${res.sessionsRevoked} session(s) terminated.`,
      });
      setResetTarget(null);
      setResetPassword('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to reset password.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateFaculty(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusyId('create-faculty');
    try {
      const res = await apiRequest<{
        facultyName: string;
        collegeEmail: string;
        issuedKeyOnce: { accessKey: string; credentialId: string; issuedAt: string } | null;
      }>('/api/admin/faculty', {
        method: 'POST',
        body: JSON.stringify({
          facultyName: facName,
          collegeEmail: facEmail,
          department: facDept,
          expertise: facExpertise,
          issueKeyImmediately: facIssueNow,
        }),
      });
      setShowCreateFaculty(false);
      setFacName('');
      setFacEmail('');
      setFacExpertise('');
      if (res.issuedKeyOnce) {
        setCopiedKey(false);
        setRevealedKey({
          facultyName: res.facultyName,
          collegeEmail: res.collegeEmail,
          credentialId: res.issuedKeyOnce.credentialId,
          accessKey: res.issuedKeyOnce.accessKey,
          issuedAt: res.issuedKeyOnce.issuedAt,
          warning:
            'This access key is displayed only once. Deliver it securely to the faculty member; only its Argon2id hash is stored.',
        });
      } else {
        setFeedback({ kind: 'ok', text: `Faculty profile created for ${res.facultyName}.` });
      }
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to create faculty account.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleIssueOrReissueKey(f: FacultyRecord, mode: 'issue' | 'reissue') {
    setFeedback(null);
    setBusyId(f.facultyId);
    try {
      const endpoint = mode === 'reissue' ? 'reissue-key' : 'issue-key';
      const res = await apiRequest<{
        accessKey: string;
        credentialId: string;
        issuedAt: string;
        warning: string;
      }>(`/api/admin/faculty/${f.facultyId}/${endpoint}`, { method: 'POST' });

      setCopiedKey(false);
      setRevealedKey({
        facultyName: f.facultyName,
        collegeEmail: f.collegeEmail,
        credentialId: res.credentialId,
        accessKey: res.accessKey,
        issuedAt: res.issuedAt,
        warning: res.warning,
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Key issuance failed.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmRevokeKey() {
    if (!revokeConfirmTarget) return;
    const target = revokeConfirmTarget;
    setFeedback(null);
    setBusyId(target.facultyId);
    try {
      const res = await apiRequest<{ sessionsRevoked: number }>(
        `/api/admin/faculty/${target.facultyId}/revoke-key`,
        { method: 'POST' },
      );
      setRevokeConfirmTarget(null);
      setFeedback({
        kind: 'ok',
        text: `Revoked access key for ${target.facultyName}. ${res.sessionsRevoked} active session(s) terminated and faculty notified.`,
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to revoke key.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleFacultyStatus(f: FacultyRecord) {
    setFeedback(null);
    setBusyId(f.facultyId);
    const nextStatus = f.accountStatus === 'active' ? 'deactivated' : 'active';
    try {
      const res = await apiRequest<{ sessionsRevoked: number }>(
        `/api/admin/faculty/${f.facultyId}/status`,
        { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) },
      );
      setFeedback({
        kind: 'ok',
        text: `${f.facultyName} marked ${nextStatus}.${res.sessionsRevoked > 0 ? ` ${res.sessionsRevoked} session(s) terminated.` : ''}`,
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to update faculty status.' });
    } finally {
      setBusyId(null);
    }
  }

  async function openHistory(f: FacultyRecord) {
    setHistoryTarget(f);
    setHistoryData(null);
    try {
      const data = await apiRequest<FacultyHistoryResponse>(`/api/admin/faculty/${f.facultyId}/history`);
      setHistoryData(data);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load history.' });
    }
  }

  async function handleRevokeSession(session: SessionRecord) {
    setFeedback(null);
    setBusyId(session.sessionId);
    try {
      await apiRequest(`/api/admin/sessions/${session.sessionId}/revoke`, { method: 'POST' });
      setFeedback({ kind: 'ok', text: `Session ${session.sessionPreview} terminated.` });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to terminate session.' });
    } finally {
      setBusyId(null);
    }
  }

  async function copyRevealedKey() {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey.accessKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      setCopiedKey(false);
    }
  }

  const q = searchQuery.trim().toLowerCase();
  const filteredStudents = students.filter(
    (s) =>
      !q ||
      s.studentName.toLowerCase().includes(q) ||
      s.collegeEmail.toLowerCase().includes(q) ||
      s.department.toLowerCase().includes(q) ||
      s.registrationNumber.toLowerCase().includes(q) ||
      s.section.toLowerCase().includes(q),
  );
  const filteredFaculty = faculty.filter(
    (f) =>
      !q ||
      f.facultyName.toLowerCase().includes(q) ||
      f.collegeEmail.toLowerCase().includes(q) ||
      f.department.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Credential Management</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Manage student passwords, issue and revoke faculty access keys, monitor sessions, and inspect immutable audit logs.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadAll}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          {subTab === 'students' && (
            <button
              type="button"
              onClick={() => setShowCreateStudent(true)}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-semibold btn-3d rounded-md whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              New student
            </button>
          )}
          {subTab === 'faculty' && (
            <button
              type="button"
              onClick={() => setShowCreateFaculty(true)}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-semibold btn-3d rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New faculty
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-4 px-4 py-3 text-sm rounded-md border ${
            feedback.kind === 'ok'
              ? 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Credential management sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg"
        >
          {(
            [
              ['faculty', `Faculty Keys (${faculty.length})`],
              ['students', `Students (${students.length})`],
              ['sessions', `Active Sessions (${sessions.length})`],
              ['auth-logs', 'Auth Logs'],
              ['audit-logs', 'Audit Logs'],
            ] as Array<[SubTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={`h-8 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === id
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(subTab === 'students' || subTab === 'faculty') && (
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${subTab}...`}
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        )}

        {subTab === 'auth-logs' && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter logs by role"
              value={logRoleFilter}
              onChange={(e) => setLogRoleFilter(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-[#CBD5E1] rounded-md"
            >
              <option value="all">All roles</option>
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
              <option value="admin">Admin</option>
            </select>
            <select
              aria-label="Filter logs by status"
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-[#CBD5E1] rounded-md"
            >
              <option value="all">All statuses</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
              <option value="blocked">Blocked</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>
        )}
      </div>

      {/* Main Table Surface (Single-Elevation) */}
      <div className="surface-3d rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-[#F1F5F9] rounded animate-pulse" />
            ))}
          </div>
        ) : subTab === 'faculty' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Faculty Member</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Key Status</th>
                  <th className="py-3 px-4">Issued / Revoked</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {filteredFaculty.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                      No faculty records match your search.
                    </td>
                  </tr>
                ) : (
                  filteredFaculty.map((f) => {
                    const hasActiveKey = f.credential?.keyStatus === 'active';
                    const isRevokedKey = f.credential?.keyStatus === 'revoked';
                    return (
                      <tr key={f.facultyId} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#0F172A]">{f.facultyName}</div>
                          <div className="text-xs text-[#64748B]">
                            {f.collegeEmail} · <span className="font-mono">{f.facultyId}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#334155]">
                          <div>{f.department}</div>
                          <div className="text-[#64748B]">
                            Account: {f.accountStatus === 'active' ? 'Active' : 'Deactivated'}
                            {f.activeSessions > 0 ? ` · ${f.activeSessions} live session(s)` : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs tabular-nums">
                          {hasActiveKey && (
                            <span className="font-semibold text-[#15803D]">
                              Active key · {f.credential?.credentialId}
                            </span>
                          )}
                          {isRevokedKey && (
                            <span className="font-semibold text-[#B91C1C]">
                              Revoked · {f.credential?.credentialId}
                            </span>
                          )}
                          {!f.credential && (
                            <span className="font-medium text-[#B45309]">Pending issuance</span>
                          )}
                          <div className="text-[#64748B] mt-0.5">Hash only (Argon2id)</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#475569] tabular-nums">
                          <div>Issued: {formatDateTime(f.credential?.issuedAt)}</div>
                          {f.credential?.revokedAt && (
                            <div className="text-[#B91C1C]">
                              Revoked: {formatDateTime(f.credential.revokedAt)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#475569] tabular-nums">
                          {formatDateTime(f.credential?.lastLoginAt)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {!hasActiveKey ? (
                              <button
                                type="button"
                                disabled={busyId === f.facultyId || f.accountStatus !== 'active'}
                                onClick={() => handleIssueOrReissueKey(f, f.credential ? 'reissue' : 'issue')}
                                className="h-8 px-2.5 text-xs font-medium btn-3d disabled:opacity-50 rounded-md whitespace-nowrap"
                              >
                                {f.credential ? 'Reissue key' : 'Issue key'}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === f.facultyId}
                                  onClick={() => handleIssueOrReissueKey(f, 'reissue')}
                                  className="h-8 px-2.5 text-xs font-medium text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md whitespace-nowrap"
                                >
                                  Reissue
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === f.facultyId}
                                  onClick={() => setRevokeConfirmTarget(f)}
                                  className="h-8 px-2.5 text-xs font-medium text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] rounded-md whitespace-nowrap"
                                >
                                  Revoke
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="View credential and login history"
                              onClick={() => openHistory(f)}
                              className="h-8 px-2 text-xs text-[#475569] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md inline-flex items-center gap-1"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title={f.accountStatus === 'active' ? 'Deactivate account' : 'Activate account'}
                              disabled={busyId === f.facultyId}
                              onClick={() => handleToggleFacultyStatus(f)}
                              className="h-8 px-2 text-xs text-[#475569] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md inline-flex items-center"
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : subTab === 'students' ? (
          <div className="space-y-4">
            {sections.length > 0 && (
              <div className="px-4 pt-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                  Section Capacity (50 Regular + 10 Lateral Entry = 60 per section)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {sections.map((sec) => (
                    <div
                      key={`${sec.department}-${sec.year}-${sec.section}`}
                      className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-[#0F172A]">
                        <span>
                          {sec.department} · Year {sec.year} · {sec.section}
                        </span>
                        <span className="font-mono tabular-nums text-[#1D4ED8]">
                          {sec.totalCount}/{sec.totalCapacity}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[#475569] tabular-nums">
                        <span>
                          Regular: <strong>{sec.regularCount}</strong>/{sec.regularCapacity}
                        </span>
                        <span>
                          Lateral: <strong>{sec.lateralCount}</strong>/{sec.lateralCapacity}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F8FAFC] border-y border-[#E2E6EC] text-xs font-medium text-[#475569]">
                  <tr>
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Reg. No. / Section</th>
                    <th className="py-3 px-4">Password Status</th>
                    <th className="py-3 px-4">Account Status</th>
                    <th className="py-3 px-4">Last Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                        No student records match your search.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s) => (
                      <tr key={s.studentId} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#0F172A]">{s.studentName}</div>
                          <div className="text-xs text-[#64748B]">{s.collegeEmail}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#334155]">
                          <div className="font-mono font-semibold text-[#0F172A]">
                            {s.registrationNumber || '—'}
                          </div>
                          <div className="text-[#64748B] tabular-nums">
                            {s.department} · Year {s.year} · Sem {s.semester} · {s.section} ·{' '}
                            {s.entryType === 'lateral' ? 'Lateral Entry' : 'Regular'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          {s.mustChangePassword ? (
                            <span className="font-semibold text-[#B45309]">
                              Temporary password (change required)
                            </span>
                          ) : (
                          <span className="font-medium text-[#15803D]">Updated by student</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium">
                        <span
                          className={
                            s.accountStatus === 'active' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }
                        >
                          {s.accountStatus === 'active' ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#475569] tabular-nums">
                        {formatDateTime(s.updatedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(s);
                              setResetPassword('');
                            }}
                            className="h-8 px-2.5 text-xs font-medium text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md"
                          >
                            Reset password
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.studentId}
                            onClick={() => handleToggleStudentStatus(s)}
                            className="h-8 px-2.5 text-xs font-medium text-[#475569] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md"
                          >
                            {s.accountStatus === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        ) : subTab === 'sessions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role / Scope</th>
                  <th className="py-3 px-4">Session / Key ID</th>
                  <th className="py-3 px-4">Last Activity</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {sessions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                      No active sessions found.
                    </td>
                  </tr>
                ) : (
                  sessions.map((ses) => (
                    <tr key={ses.sessionId} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0F172A]">{ses.userName}</div>
                        <div className="text-xs text-[#64748B]">{ses.userEmail}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#334155]">
                        <span className="capitalize font-medium">{ses.userRole}</span>
                        {ses.department ? ` · ${ses.department}` : ''}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-[#475569]">
                        <div>{ses.sessionPreview}</div>
                        {ses.credentialId && (
                          <div className="text-[#64748B]">Key: {ses.credentialId}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] tabular-nums">
                        {formatDateTime(ses.lastSeenAt)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] tabular-nums">
                        {formatDateTime(ses.expiresAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={busyId === ses.sessionId}
                          onClick={() => handleRevokeSession(ses)}
                          className="h-8 px-2.5 text-xs font-medium text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] rounded-md whitespace-nowrap"
                        >
                          Revoke session
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : subTab === 'auth-logs' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Role / Email</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {authLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-[#64748B]">
                      No authentication events recorded for this filter.
                    </td>
                  </tr>
                ) : (
                  authLogs.map((log) => (
                    <tr key={log.log_id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 text-xs font-mono text-[#475569] tabular-nums whitespace-nowrap">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="text-[#0F172A] font-medium">{log.user_email}</div>
                        <div className="text-[#64748B] capitalize">{log.user_role}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono text-[#334155] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-semibold capitalize">
                        <span
                          className={
                            log.status === 'success'
                              ? 'text-[#15803D]'
                              : log.status === 'revoked'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                          }
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#475569]">{log.details}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4">Immutable Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-[#64748B]">
                      No credential audit records yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.log_id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 text-xs font-mono text-[#475569] tabular-nums whitespace-nowrap">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono text-[#334155] whitespace-nowrap">
                        {log.admin_id}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono font-medium text-[#1D4ED8] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                        <span className="font-mono">{log.target_user_id}</span> · {log.target_role}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#334155]">{log.description}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Student Modal */}
      {showCreateStudent && (
        <Modal title="Create student account" onClose={() => setShowCreateStudent(false)}>
          <form onSubmit={handleCreateStudent} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Full name</label>
              <input
                type="text"
                required
                value={stName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setStName(nextName);
                  if (!stEmailTouched) {
                    setStEmail(buildStudentEmail(nextName, stYear, stDept));
                  }
                }}
                placeholder="Aarav Kulkarni"
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Official college email
              </label>
              <input
                type="email"
                required
                value={stEmail}
                onChange={(e) => {
                  setStEmailTouched(true);
                  setStEmail(e.target.value);
                }}
                placeholder="fullname.year.branch@email.com"
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
              <p className="mt-1 text-xs text-[#64748B]">
                Auto-formatted as fullname.year.branch@email.com
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Department</label>
                <select
                  value={stDept}
                  onChange={(e) => {
                    const nextDept = e.target.value;
                    setStDept(nextDept);
                    if (!stEmailTouched) {
                      setStEmail(buildStudentEmail(stName, stYear, nextDept));
                    }
                  }}
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Registration Number (required · no default)
                </label>
                <input
                  type="text"
                  required
                  value={stRegNum}
                  onChange={(e) => {
                    const nextReg = e.target.value.toUpperCase().replace(/\s+/g, '');
                    setStRegNum(nextReg);
                    if (!stPasswordTouched) {
                      setStPassword(nextReg);
                    }
                  }}
                  placeholder="Enter unique registration number"
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Entry type</label>
                <select
                  value={stEntryType}
                  onChange={(e) => setStEntryType(e.target.value as 'regular' | 'lateral')}
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
                >
                  <option value="regular">Regular (50 seats / section)</option>
                  <option value="lateral">Lateral Entry (10 seats / section)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Section (optional · auto-assigned)
                </label>
                <input
                  type="text"
                  value={stSection}
                  onChange={(e) => setStSection(e.target.value)}
                  placeholder="Auto (Sec-A, Sec-B...)"
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Year</label>
                <select
                  value={stYear}
                  onChange={(e) => {
                    const nextYear = e.target.value;
                    setStYear(nextYear);
                    if (!stEmailTouched) {
                      setStEmail(buildStudentEmail(stName, nextYear, stDept));
                    }
                  }}
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
                >
                  {[1, 2, 3, 4].map((y) => (
                    <option key={y} value={y}>
                      Year {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Semester</label>
                <select
                  value={stSemester}
                  onChange={(e) => setStSemester(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                    <option key={sem} value={sem}>
                      Semester {sem}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Initial temporary password (defaults to registration number)
              </label>
              <input
                type="text"
                value={stPassword}
                onChange={(e) => {
                  setStPasswordTouched(true);
                  setStPassword(e.target.value);
                }}
                placeholder="Matches entered registration number"
                className="w-full h-10 px-3 text-sm font-mono border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
              <p className="mt-1 text-xs text-[#64748B]">
                Students of the same department &amp; year are grouped into sections of 50 Regular + 10
                Lateral Entry (60 total). Password is hashed with Argon2id; forced change on first login.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
              <button
                type="button"
                onClick={() => setShowCreateStudent(false)}
                className="h-9 px-4 text-sm font-medium text-[#475569] hover:text-[#0F172A]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'create-student'}
                className="h-9 px-4 text-sm font-semibold btn-3d disabled:opacity-60 rounded-md"
              >
                {busyId === 'create-student' ? 'Creating...' : 'Create student'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Reset Student Password Modal */}
      {resetTarget && (
        <Modal
          title={`Reset password · ${resetTarget.studentName}`}
          onClose={() => setResetTarget(null)}
        >
          <form onSubmit={handleResetStudentPassword} className="space-y-4">
            <p className="text-sm text-[#475569]">
              Assign a new temporary password for {resetTarget.collegeEmail}. Leave blank to reset
              to registration number{' '}
              <span className="font-mono font-semibold">
                {resetTarget.registrationNumber || resetTarget.batchId}
              </span>
              . Existing sessions will be terminated and a password change will be required on next
              login.
            </p>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                New temporary password (optional)
              </label>
              <input
                type="text"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder={`Blank resets to ${resetTarget.registrationNumber || resetTarget.batchId}`}
                className="w-full h-10 px-3 text-sm font-mono border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-9 px-4 text-sm font-medium text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === resetTarget.studentId}
                className="h-9 px-4 text-sm font-semibold btn-3d disabled:opacity-60 rounded-md"
              >
                Reset password
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Create Faculty Modal */}
      {showCreateFaculty && (
        <Modal title="Create faculty account" onClose={() => setShowCreateFaculty(false)}>
          <form onSubmit={handleCreateFaculty} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Full name</label>
              <input
                type="text"
                required
                value={facName}
                onChange={(e) => setFacName(e.target.value)}
                placeholder="Dr. Ada Lovelace"
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Official college email
              </label>
              <input
                type="email"
                required
                value={facEmail}
                onChange={(e) => setFacEmail(e.target.value)}
                placeholder="a.lovelace@smartsched.edu"
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Department</label>
              <select
                value={facDept}
                onChange={(e) => setFacDept(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Expertise</label>
              <input
                type="text"
                required
                value={facExpertise}
                onChange={(e) => setFacExpertise(e.target.value)}
                placeholder="Algorithms, Compilers"
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <label className="flex items-start gap-2.5 pt-1 text-xs text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={facIssueNow}
                onChange={(e) => setFacIssueNow(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD5E1]"
              />
              <span>
                Generate and issue a cryptographically random access key immediately (shown once).
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
              <button
                type="button"
                onClick={() => setShowCreateFaculty(false)}
                className="h-9 px-4 text-sm font-medium text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'create-faculty'}
                className="h-9 px-4 text-sm font-semibold btn-3d disabled:opacity-60 rounded-md"
              >
                {busyId === 'create-faculty' ? 'Creating...' : 'Create faculty'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* One-Time Faculty Key Reveal Modal */}
      {revealedKey && (
        <Modal
          title="One-time faculty access key"
          onClose={() => setRevealedKey(null)}
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 p-3 bg-[#FFF7ED] border border-[#FED7AA] rounded-md text-xs text-[#9A3412] leading-relaxed">
              <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{revealedKey.warning}</span>
            </div>

            <div className="text-xs text-[#475569] space-y-1">
              <div>
                <span className="font-medium text-[#0F172A]">Faculty:</span> {revealedKey.facultyName}
              </div>
              <div>
                <span className="font-medium text-[#0F172A]">Email:</span> {revealedKey.collegeEmail}
              </div>
              <div>
                <span className="font-medium text-[#0F172A]">Credential ID:</span>{' '}
                <span className="font-mono">{revealedKey.credentialId}</span>
              </div>
            </div>

            <div className="p-4 bg-[#0F172A] text-white rounded-md flex items-center justify-between gap-3">
              <code className="font-mono text-sm sm:text-base tracking-wider break-all select-all">
                {revealedKey.accessKey}
              </code>
              <button
                type="button"
                onClick={copyRevealedKey}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium bg-white/15 hover:bg-white/25 text-white rounded shrink-0"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex justify-end pt-3 border-t border-[#E2E6EC]">
              <button
                type="button"
                onClick={() => setRevealedKey(null)}
                className="h-9 px-4 text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-md"
              >
                I have stored this key securely
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Revoke Confirmation Modal */}
      {revokeConfirmTarget && (
        <Modal
          title="Revoke faculty access key"
          onClose={() => setRevokeConfirmTarget(null)}
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B] leading-relaxed">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Revoking this key immediately invalidates it, blocks all future logins, terminates{' '}
                {revokeConfirmTarget.activeSessions} active session(s), logs the revocation, and
                notifies {revokeConfirmTarget.facultyName}.
              </span>
            </div>
            <p className="text-sm text-[#334155]">
              Confirm immediate revocation for <strong>{revokeConfirmTarget.facultyName}</strong> (
              {revokeConfirmTarget.collegeEmail}).
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
              <button
                type="button"
                onClick={() => setRevokeConfirmTarget(null)}
                className="h-9 px-4 text-sm font-medium text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === revokeConfirmTarget.facultyId}
                onClick={handleConfirmRevokeKey}
                className="h-9 px-4 text-sm font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-60 rounded-md"
              >
                Revoke key now
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Faculty Credential & Auth History Modal */}
      {historyTarget && (
        <Modal
          title={`Credential history · ${historyTarget.facultyName}`}
          onClose={() => setHistoryTarget(null)}
          wide
        >
          {!historyData ? (
            <div className="py-8 text-center text-sm text-[#64748B]">Loading history...</div>
          ) : (
            <div className="space-y-6">
              <div>
                <h4 className="text-xs font-semibold text-[#475569] mb-2">Issued access keys</h4>
                <div className="border border-[#E2E6EC] rounded-md overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-[#475569]">
                      <tr>
                        <th className="py-2 px-3">Credential ID</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Issued</th>
                        <th className="py-2 px-3">Revoked</th>
                        <th className="py-2 px-3">Last Login</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {historyData.credentials.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 px-3 text-center text-[#64748B]">
                            No keys have been issued yet.
                          </td>
                        </tr>
                      ) : (
                        historyData.credentials.map((c) => (
                          <tr key={c.credential_id}>
                            <td className="py-2 px-3 font-mono">{c.credential_id}</td>
                            <td
                              className={`py-2 px-3 font-semibold capitalize ${
                                c.key_status === 'active' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                              }`}
                            >
                              {c.key_status}
                            </td>
                            <td className="py-2 px-3 tabular-nums">{formatDateTime(c.issued_at)}</td>
                            <td className="py-2 px-3 tabular-nums">{formatDateTime(c.revoked_at)}</td>
                            <td className="py-2 px-3 tabular-nums">{formatDateTime(c.last_login_at)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#475569] mb-2">Recent authentication events</h4>
                <div className="border border-[#E2E6EC] rounded-md overflow-hidden max-h-60 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-[#475569]">
                      <tr>
                        <th className="py-2 px-3">Timestamp</th>
                        <th className="py-2 px-3">Action</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {historyData.authHistory.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 px-3 text-center text-[#64748B]">
                            No login activity recorded yet.
                          </td>
                        </tr>
                      ) : (
                        historyData.authHistory.map((h) => (
                          <tr key={h.log_id}>
                            <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                              {formatDateTime(h.timestamp)}
                            </td>
                            <td className="py-2 px-3 font-mono">{h.action}</td>
                            <td className="py-2 px-3 capitalize font-medium">{h.status}</td>
                            <td className="py-2 px-3 text-[#475569]">{h.details}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4"
    >
      <div
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} surface-3d rounded-xl overflow-hidden`}
      >
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h3 className="text-base font-semibold text-[#0F172A]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-[#64748B] hover:text-[#0F172A] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
