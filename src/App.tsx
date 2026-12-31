import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MoreHorizontal,
  Palette,
  Repeat2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, registerUnauthorizedHandler, setCsrfToken } from './lib/api';
import { ThemePickerGrid } from './lib/theme';
import { LoginView } from './components/LoginView';
import { ForcePasswordChangeView } from './components/ForcePasswordChangeView';
import { AdminCredentialManagement } from './components/AdminCredentialManagement';
import {
  FacultyCredentialStatusView,
  LeaveView,
  NotificationsView,
  RoomsView,
  StudentPasswordChangeView,
  SubstitutionsView,
  TimetableView,
} from './components/SchedulingViews';
import type { AdminOverview, AuthUser, NotificationRecord, RoomRecord } from './types';

type ViewKey =
  | 'overview'
  | 'credentials'
  | 'timetable'
  | 'rooms'
  | 'leaves'
  | 'substitutions'
  | 'notifications'
  | 'password'
  | 'faculty-key';

interface NavItem {
  id: ViewKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeView, setActiveView] = useState<ViewKey>('timetable');
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<'warning' | 'success'>('warning');
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [overviewRooms, setOverviewRooms] = useState<RoomRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [autoLeaveUnread, setAutoLeaveUnread] = useState(0);
  const [autoLeaveBannerDismissed, setAutoLeaveBannerDismissed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const loadSessionMeta = useCallback(async (activeUser: AuthUser) => {
    if (activeUser.userRole === 'student' && activeUser.mustChangePassword) {
      return;
    }
    try {
      const nRes = await apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications');
      setUnreadCount(nRes.notifications.filter((n) => n.is_read === 0).length);
      setAutoLeaveUnread(
        nRes.notifications.filter(
          (n) => n.is_read === 0 && n.category === 'AI Auto-Approved Leave',
        ).length,
      );
    } catch {
      // Ignore secondary count failures
    }
    if (activeUser.userRole === 'admin') {
      try {
        const [oRes, rRes] = await Promise.all([
          apiRequest<AdminOverview>('/api/admin/overview'),
          apiRequest<{ rooms: RoomRecord[] }>('/api/rooms'),
        ]);
        setAdminOverview(oRes);
        setOverviewRooms(rRes.rooms);
      } catch {
        // Ignore overview failures
      }
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler((msg) => {
      setUser(null);
      setAdminOverview(null);
      setOverviewRooms([]);
      setNoticeTone('warning');
      setSessionNotice(msg);
    });
    return () => registerUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest<{ csrfToken: string; user: AuthUser }>('/api/auth/me', {}, true)
      .then((res) => {
        if (!active) return;
        setCsrfToken(res.csrfToken);
        setUser(res.user);
        setActiveView(res.user.userRole === 'admin' ? 'overview' : 'timetable');
        loadSessionMeta(res.user);
      })
      .catch(() => {
        if (!active) return;
        setCsrfToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, [loadSessionMeta]);

  function handleAuthenticated(nextUser: AuthUser) {
    setSessionNotice(null);
    setUser(nextUser);
    setActiveView(nextUser.userRole === 'admin' ? 'overview' : 'timetable');
    loadSessionMeta(nextUser);
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' }, true);
    } catch {
      // Proceed with local sign-out state cleanup
    }
    setCsrfToken(null);
    setUser(null);
    setActiveView('timetable');
    setAdminOverview(null);
    setOverviewRooms([]);
    setUnreadCount(0);
    setAutoLeaveUnread(0);
    setAutoLeaveBannerDismissed(false);
    setMobileNavOpen(false);
    setHeaderMenuOpen(false);
    setThemeMenuOpen(false);
    setNoticeTone('success');
    setSessionNotice('You have been logged out securely.');
  }

  async function handlePasswordChangedFirstLogin() {
    try {
      const me = await apiRequest<{ csrfToken: string; user: AuthUser }>('/api/auth/me');
      setCsrfToken(me.csrfToken);
      setUser(me.user);
      setActiveView('timetable');
      loadSessionMeta(me.user);
    } catch {
      if (user) {
        setUser({ ...user, mustChangePassword: false });
      }
    }
  }

  if (booting) {
    return (
      <div className="min-h-screen theme-canvas flex items-center justify-center">
        <div className="text-sm theme-text-secondary">Verifying session...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onAuthenticated={handleAuthenticated}
        sessionNotice={sessionNotice}
        noticeTone={noticeTone}
        onClearNotice={() => setSessionNotice(null)}
      />
    );
  }

  if (user.userRole === 'student' && user.mustChangePassword) {
    return (
      <ForcePasswordChangeView
        user={user}
        onPasswordChanged={handlePasswordChangedFirstLogin}
        onLogout={handleLogout}
      />
    );
  }

  const navItems: NavItem[] =
    user.userRole === 'admin'
      ? [
          { id: 'overview', label: 'Overview', icon: LayoutDashboard },
          { id: 'credentials', label: 'Credential Management', icon: ShieldCheck },
          { id: 'timetable', label: 'Timetable', icon: CalendarDays },
          { id: 'rooms', label: 'Rooms & Labs', icon: Building2 },
          { id: 'leaves', label: 'Leave Requests', icon: ClipboardList },
          { id: 'substitutions', label: 'Substitutions', icon: Repeat2 },
          {
            id: 'notifications',
            label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications',
            icon: Bell,
          },
        ]
      : user.userRole === 'faculty'
        ? [
            { id: 'timetable', label: 'My Timetable', icon: CalendarDays },
            { id: 'rooms', label: 'Rooms & Labs', icon: Building2 },
            { id: 'leaves', label: 'Leave Requests', icon: ClipboardList },
            { id: 'substitutions', label: 'Substitutions', icon: Repeat2 },
            {
              id: 'notifications',
              label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications',
              icon: Bell,
            },
            { id: 'faculty-key', label: 'Access Credential', icon: KeyRound },
          ]
        : [
            { id: 'timetable', label: 'My Timetable', icon: CalendarDays },
            {
              id: 'notifications',
              label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications',
              icon: Bell,
            },
            { id: 'password', label: 'Change Password', icon: Lock },
          ];

  const activeLabel = navItems.find((i) => i.id === activeView)?.label || 'Dashboard';

  return (
    <div className="min-h-screen theme-canvas flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0F172A]/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Fixed Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[256px] shrink-0 theme-surface border-r theme-border flex flex-col transition-transform duration-150 shadow-sm ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="min-h-16 py-2 px-6 border-b theme-border flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            SmartSched AI
          </span>
          <button
            type="button"
            className="lg:hidden p-1 theme-text-muted"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full h-10 px-3 rounded-md flex items-center gap-3 text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'theme-nav-active'
                    : 'theme-text-secondary hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t theme-border space-y-3">
          <div className="px-2">
            <div className="text-sm font-semibold truncate">{user.userName}</div>
            <div className="text-xs theme-text-muted truncate">{user.userEmail}</div>
            <div className="mt-1 text-xs theme-text-secondary capitalize">
              {user.userRole}
              {user.department ? ` · ${user.department}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-md flex items-center justify-center gap-2 text-xs font-medium text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar: ANITS + full institute name centered at middle top on the exact same row as the 3 dots */}
        <header className="min-h-16 py-2 theme-surface border-b theme-border px-4 sm:px-6 md:px-8 grid grid-cols-[1fr_auto_1fr] items-center gap-3 shrink-0 shadow-xs relative z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden p-1.5 -ml-1.5 theme-text-secondary"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm theme-text-muted truncate whitespace-nowrap">
              <span className="capitalize hidden sm:inline">{user.userRole}</span>
              <span className="mx-2 opacity-50 hidden sm:inline">/</span>
              <span className="font-semibold text-[var(--text-primary)]">{activeLabel}</span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center text-center leading-tight min-w-0 px-1">
            <span className="text-sm sm:text-base font-bold tracking-[0.2em] theme-accent-text whitespace-nowrap shrink-0">
              ANITS
            </span>
            <span className="text-[9px] sm:text-[10px] font-medium theme-text-secondary tracking-tight whitespace-nowrap">
              Anil Neerukonda Institute of Technology and Sciences
            </span>
          </div>

          <div className="flex items-center justify-end gap-1.5 relative">
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Logout"
              title="Logout"
              className="h-9 px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] transition-colors shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Logout</span>
            </button>
            <button
              type="button"
              aria-label="Change theme color"
              onClick={() => {
                setThemeMenuOpen((prev) => !prev);
                setHeaderMenuOpen(false);
              }}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md theme-text-secondary hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Quick actions menu"
              onClick={() => {
                setHeaderMenuOpen((prev) => !prev);
                setThemeMenuOpen(false);
              }}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md theme-text-secondary hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>

            {themeMenuOpen && (
              <div className="absolute right-0 top-11 z-40 w-64 surface-3d rounded-lg py-1.5 text-xs">
                <ThemePickerGrid onSelected={() => setThemeMenuOpen(false)} />
              </div>
            )}

            {headerMenuOpen && (
              <div className="absolute right-0 top-11 z-40 w-64 surface-3d rounded-lg py-1.5 text-xs">
                <ThemePickerGrid onSelected={() => setHeaderMenuOpen(false)} />
                <div className="my-1 border-t theme-border" />
                {user.userRole !== 'student' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('rooms');
                      setHeaderMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 theme-text-secondary hover:bg-[var(--bg-subtle)]"
                  >
                    Open Rooms &amp; Labs
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveView(
                      user.userRole === 'admin'
                        ? 'credentials'
                        : user.userRole === 'student'
                          ? 'password'
                          : 'faculty-key',
                    );
                    setHeaderMenuOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2 theme-text-secondary hover:bg-[var(--bg-subtle)]"
                >
                  {user.userRole === 'admin' && 'Manage credentials'}
                  {user.userRole === 'student' && 'Change password'}
                  {user.userRole === 'faculty' && 'View key status'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('notifications');
                    setHeaderMenuOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2 theme-text-secondary hover:bg-[var(--bg-subtle)]"
                >
                  Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                </button>
                <div className="my-1 border-t theme-border" />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left px-3.5 py-2 inline-flex items-center gap-2 text-[#B91C1C] hover:bg-[#FEF2F2] font-medium"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 md:p-8 lg:p-10 max-w-[1320px] w-full mx-auto perspective-stage">
          {autoLeaveUnread > 0 &&
            !autoLeaveBannerDismissed &&
            activeView !== 'notifications' &&
            user.userRole !== 'student' && (
              <div
                role="status"
                className="mb-6 px-4 py-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[#1E3A8A]">
                    {autoLeaveUnread} unread AI auto-approved leave notification
                    {autoLeaveUnread > 1 ? 's' : ''}
                  </span>
                  <span className="text-[#334155]">
                    {' '}
                    · Review Sick and Emergency approvals, plus any pending Casual leave requests.
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveView('notifications')}
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap"
                  >
                    Open notifications
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoLeaveBannerDismissed(true)}
                    aria-label="Dismiss alert"
                    className="p-1 text-[#475569] hover:text-[#0F172A]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          {activeView === 'overview' && user.userRole === 'admin' && (
            <div className="space-y-7">
              <div className="border-b theme-border pb-5">
                <h1 className="text-2xl font-bold tracking-tight">
                  Administrator Overview
                </h1>
                <p className="mt-1 text-sm theme-text-secondary">
                  ANITS SmartSched AI summary of credential governance, room and lab capacities, and scheduling reviews.
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCell
                  label="Students"
                  value={adminOverview?.students ?? 0}
                  sub={`${adminOverview?.studentsPendingReset ?? 0} pending password change`}
                />
                <StatCell
                  label="Faculty Accounts"
                  value={adminOverview?.faculty ?? 0}
                  sub={`${adminOverview?.activeFacultyKeys ?? 0} active key(s)`}
                />
                <StatCell
                  label="Active Sessions"
                  value={adminOverview?.activeSessions ?? 0}
                  sub={`${adminOverview?.revokedFacultyKeys ?? 0} revoked key(s)`}
                />
                <StatCell
                  label="Failed Logins (24h)"
                  value={adminOverview?.failedLogins24h ?? 0}
                  sub={`${unreadCount} unread notification(s)`}
                />
              </div>

              <div className="surface-3d rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b theme-border flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold">
                      Rooms &amp; lab capacity snapshot
                    </h2>
                    <p className="text-xs theme-text-muted mt-0.5 tabular-nums">
                      {overviewRooms.length} facility records ·{' '}
                      {overviewRooms.filter((rm) => rm.status === 'available').length} available ·{' '}
                      {overviewRooms.filter((rm) => rm.room_type === 'Lab').length} laboratories
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveView('rooms')}
                    className="text-xs font-medium theme-accent-text hover:underline whitespace-nowrap shrink-0"
                  >
                    Manage Rooms &amp; Labs
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-color)]">
                  {overviewRooms.slice(0, 4).map((rm) => (
                    <button
                      key={rm.room_id}
                      type="button"
                      onClick={() => setActiveView('rooms')}
                      className="text-left px-6 py-4 hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--text-primary)] truncate">
                          {rm.room_name}
                        </span>
                        <span className="text-xs tabular-nums theme-text-muted shrink-0">
                          {rm.capacity} seats
                        </span>
                      </div>
                      <div className="mt-1 text-xs theme-text-secondary truncate">
                        {rm.room_type} · {rm.department}
                      </div>
                      <div
                        className={`mt-1.5 text-[11px] font-medium capitalize ${
                          rm.status === 'available'
                            ? 'text-[#15803D]'
                            : rm.status === 'interrupted'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {rm.status}
                      </div>
                    </button>
                  ))}
                  {overviewRooms.length === 0 && (
                    <div className="col-span-full px-6 py-5 text-xs theme-text-muted">
                      No rooms registered yet. Open Rooms &amp; Labs to configure classrooms and labs.
                    </div>
                  )}
                </div>
              </div>

              <div className="surface-3d rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b theme-border flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    Credential permissions policy
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveView('credentials')}
                    className="text-xs font-medium theme-accent-text hover:underline whitespace-nowrap"
                  >
                    Open Credential Management
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="theme-subtle border-b theme-border text-xs font-medium theme-text-secondary">
                      <tr>
                        <th className="py-2.5 px-6">Action</th>
                        <th className="py-2.5 px-6">Student</th>
                        <th className="py-2.5 px-6">Faculty</th>
                        <th className="py-2.5 px-6">Admin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {[
                        ['Login', 'Yes', 'Yes', 'Yes'],
                        ['Change own password', 'Yes', 'No', 'No'],
                        ['Assign or reset student password', 'No', 'No', 'Yes'],
                        ['Issue faculty access key', 'No', 'No', 'Yes'],
                        ['Self-change or regenerate faculty key', 'No', 'No', 'No'],
                        ['Revoke or reissue faculty access key', 'No', 'No', 'Yes'],
                        ['Deactivate account', 'No', 'No', 'Yes'],
                      ].map((row) => (
                        <tr key={row[0]}>
                          <td className="py-2.5 px-6 font-medium">{row[0]}</td>
                          <td className="py-2.5 px-6 theme-text-secondary">{row[1]}</td>
                          <td className="py-2.5 px-6 theme-text-secondary">{row[2]}</td>
                          <td className="py-2.5 px-6 theme-text-secondary">{row[3]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeView === 'credentials' && user.userRole === 'admin' && (
            <AdminCredentialManagement onDataChanged={() => loadSessionMeta(user)} />
          )}

          {activeView === 'timetable' && (
            <TimetableView user={user} onChanged={() => loadSessionMeta(user)} />
          )}

          {activeView === 'rooms' && user.userRole !== 'student' && (
            <RoomsView user={user} onChanged={() => loadSessionMeta(user)} />
          )}

          {activeView === 'leaves' && user.userRole !== 'student' && (
            <LeaveView user={user} onChanged={() => loadSessionMeta(user)} />
          )}

          {activeView === 'substitutions' && user.userRole !== 'student' && (
            <SubstitutionsView user={user} />
          )}

          {activeView === 'notifications' && (
            <NotificationsView onReadChange={() => loadSessionMeta(user)} />
          )}

          {activeView === 'password' && user.userRole === 'student' && (
            <StudentPasswordChangeView user={user} />
          )}

          {activeView === 'faculty-key' && user.userRole === 'faculty' && (
            <FacultyCredentialStatusView user={user} />
          )}
        </main>
      </div>
    </div>
  );
}

function StatCell({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="stat-3d rounded-xl p-5">
      <div className="text-xs font-medium theme-text-secondary">{label}</div>
      <div className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
        {value}
      </div>
      <div className="mt-1 text-xs theme-text-muted">{sub}</div>
    </div>
  );
}
