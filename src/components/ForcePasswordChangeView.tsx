import React, { useState } from 'react';
import { ShieldCheck, Eye, EyeOff, ArrowRight, LogOut, MoreHorizontal } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ThemePickerGrid } from '../lib/theme';
import type { AuthUser } from '../types';

interface ForcePasswordChangeViewProps {
  user: AuthUser;
  onPasswordChanged: () => void;
  onLogout: () => void;
}

export function ForcePasswordChangeView({
  user,
  onPasswordChanged,
  onLogout,
}: ForcePasswordChangeViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const checks = [
    { label: 'At least 10 characters', ok: newPassword.length >= 10 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(newPassword) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(newPassword) },
    { label: 'One number', ok: /[0-9]/.test(newPassword) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      onPasswordChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen theme-canvas flex flex-col">
      <header className="min-h-16 py-2 theme-surface border-b theme-border px-4 sm:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3 relative z-30">
        <span className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap shrink-0">
          SmartSched AI
        </span>
        <div className="flex flex-col items-center justify-center text-center leading-tight min-w-0">
          <span className="text-sm sm:text-base font-bold tracking-[0.2em] theme-accent-text whitespace-nowrap shrink-0">
            ANITS
          </span>
          <span className="text-[9px] sm:text-[10px] font-medium theme-text-secondary tracking-tight whitespace-nowrap">
            Anil Neerukonda Institute of Technology and Sciences
          </span>
        </div>
        <div className="flex items-center justify-end gap-2 relative">
          <button
            type="button"
            onClick={onLogout}
            aria-label="Logout"
            className="h-9 px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] transition-colors shrink-0 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Logout</span>
          </button>
          <button
            type="button"
            aria-label="Options menu"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="h-9 w-9 inline-flex items-center justify-center rounded-md theme-text-secondary hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-11 z-40 w-64 surface-3d rounded-lg py-1.5 text-xs">
              <ThemePickerGrid onSelected={() => setMenuOpen(false)} />
              <div className="my-1 border-t theme-border" />
              <button
                type="button"
                onClick={onLogout}
                className="w-full text-left px-3.5 py-2 inline-flex items-center gap-2 text-[#B91C1C] hover:bg-[#FEF2F2] font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12 perspective-stage">
        <div className="w-full max-w-[520px] surface-3d rounded-xl p-8 md:p-10">
          <div className="flex items-center gap-2.5 theme-accent-text mb-4">
            <ShieldCheck className="w-5 h-5" />
            <span className="text-sm font-semibold">First-Login Security Step</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Update your temporary password
          </h1>
          <p className="mt-2 text-sm theme-text-secondary leading-relaxed">
            Welcome, {user.userName}. Your account ({user.userEmail}) was created with a temporary
            password by the administrator. Set a personal password before accessing your{' '}
            {user.department} timetable.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label
                htmlFor="first-current-pw"
                className="block text-sm font-medium mb-1.5"
              >
                Current temporary password
              </label>
              <input
                id="first-current-pw"
                type={showPasswords ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-md text-[#0F172A] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
                placeholder="Enter assigned temporary password"
              />
            </div>

            <div>
              <label
                htmlFor="first-new-pw"
                className="block text-sm font-medium mb-1.5"
              >
                New password
              </label>
              <input
                id="first-new-pw"
                type={showPasswords ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-md text-[#0F172A] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
                placeholder="Create a strong password"
              />
            </div>

            <div>
              <label
                htmlFor="first-confirm-pw"
                className="block text-sm font-medium mb-1.5"
              >
                Confirm new password
              </label>
              <input
                id="first-confirm-pw"
                type={showPasswords ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-md text-[#0F172A] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
                placeholder="Re-enter new password"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium theme-text-secondary"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPasswords ? 'Hide passwords' : 'Show passwords'}
              </button>
            </div>

            <div className="border-t theme-border pt-4">
              <p className="text-xs font-medium theme-text-secondary mb-2">Password requirements</p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                {checks.map((c) => (
                  <li
                    key={c.label}
                    className={c.ok ? 'text-[#15803D] font-medium' : 'theme-text-muted'}
                  >
                    {c.ok ? 'Met' : 'Required'} · {c.label}
                  </li>
                ))}
              </ul>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 inline-flex items-center justify-center gap-2 btn-3d disabled:opacity-60 text-sm font-semibold rounded-md"
            >
              {submitting ? 'Updating password...' : 'Save password and continue'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
