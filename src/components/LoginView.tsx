import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  MoreHorizontal,
  Palette,
  ShieldCheck,
  Split,
  UserCheck,
  Users,
} from 'lucide-react';
import heroClassroomImg from '../assets/images/smart_classroom_hero_1798707879584.jpg';
import { apiRequest, setCsrfToken } from '../lib/api';
import { ThemePickerGrid } from '../lib/theme';
import type { AuthUser, FacultyEmailOption, UserRole } from '../types';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser) => void;
  sessionNotice?: string | null;
  noticeTone?: 'warning' | 'success';
  onClearNotice: () => void;
}

const ROLE_OPTIONS: Array<{ id: UserRole; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'student', label: 'Student', icon: GraduationCap },
  { id: 'faculty', label: 'Faculty', icon: UserCheck },
  { id: 'admin', label: 'Admin', icon: ShieldCheck },
];

const WEEKLY_DISTRIBUTION = [
  { day: 'Mon', count: 12, width: '100%' },
  { day: 'Tue', count: 12, width: '100%' },
  { day: 'Wed', count: 11, width: '92%' },
  { day: 'Thu', count: 11, width: '92%' },
  { day: 'Fri', count: 11, width: '92%' },
  { day: 'Sat', count: 4, width: '34%' },
];

const WORKFLOW_STEPS = [
  {
    number: '01',
    title: 'Structure departments, sections, and rooms',
    desc: 'Register classrooms and specialized labs with exact seat capacities. Students are grouped by department and year into 50 Regular + 10 Lateral Entry sections.',
  },
  {
    number: '02',
    title: 'Publish conflict-free weekly schedules',
    desc: 'Build Monday–Saturday timetables verified against room availability and instructor load. Oversized 60-student labs split automatically into parallel B1 and B2 batches.',
  },
  {
    number: '03',
    title: 'Handle leaves and period pacing live',
    desc: 'Run three independent timers for classes, labs, and breaks. Sick and Emergency leaves auto-approve with substitutes while Casual leaves request administrator permission.',
  },
];

function SmartScheduleLogo() {
  return (
    <div className="relative w-36 h-36 sm:w-44 sm:h-44 shrink-0 select-none" aria-hidden="true">
      <svg viewBox="0 0 220 220" className="w-full h-full drop-shadow-[0_18px_36px_rgba(14,165,233,0.42)]">
        <defs>
          <linearGradient id="schedRingBlue" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id="schedRingCyan" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.45" />
          </linearGradient>
          <radialGradient id="schedCore" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#1E3A8A" />
            <stop offset="60%" stopColor="#0A1733" />
            <stop offset="100%" stopColor="#040916" />
          </radialGradient>
          <linearGradient id="schedCalFill" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>

        {/* Back orbital arcs */}
        <ellipse
          cx="110"
          cy="112"
          rx="98"
          ry="34"
          fill="none"
          stroke="url(#schedRingCyan)"
          strokeWidth="2.5"
          transform="rotate(-18 110 112)"
          opacity="0.72"
        />
        <ellipse
          cx="110"
          cy="112"
          rx="96"
          ry="24"
          fill="none"
          stroke="url(#schedRingBlue)"
          strokeWidth="2.5"
          transform="rotate(14 110 112)"
          opacity="0.82"
        />

        {/* Circular Badge Core */}
        <circle cx="110" cy="110" r="64" fill="url(#schedCore)" stroke="url(#schedRingBlue)" strokeWidth="3.5" />
        <circle cx="110" cy="110" r="56" fill="none" stroke="#7DD3FC" strokeWidth="1.2" opacity="0.5" />

        {/* Smart Schedule Calendar Icon */}
        <g transform="translate(76, 75)">
          {/* Calendar binding rings */}
          <rect x="16" y="0" width="6" height="14" rx="3" fill="#E0F2FE" />
          <rect x="46" y="0" width="6" height="14" rx="3" fill="#E0F2FE" />

          {/* Main calendar frame */}
          <rect
            x="2"
            y="8"
            width="64"
            height="58"
            rx="11"
            fill="#0B1936"
            stroke="#7DD3FC"
            strokeWidth="2.8"
          />

          {/* Top calendar header bar */}
          <path
            d="M 2 20 Q 2 8 14 8 L 54 8 Q 66 8 66 20 L 66 25 L 2 25 Z"
            fill="url(#schedCalFill)"
          />

          {/* Conflict-free schedule grid blocks */}
          <rect x="11" y="32" width="14" height="9" rx="2.5" fill="#38BDF8" opacity="0.95" />
          <rect x="29" y="32" width="28" height="9" rx="2.5" fill="#93C5FD" opacity="0.38" />
          <rect x="11" y="45" width="26" height="9" rx="2.5" fill="#93C5FD" opacity="0.45" />

          {/* Live timer / clock badge on bottom-right */}
          <circle cx="51" cy="51" r="13" fill="#0F172A" stroke="#38BDF8" strokeWidth="2.5" />
          <path
            d="M 51 44 L 51 51 L 56 54"
            fill="none"
            stroke="#E0F2FE"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Subtle label inside bottom curve */}
        <text
          x="110"
          y="156"
          textAnchor="middle"
          fill="#BAE6FD"
          fontSize="7.5"
          fontWeight="700"
          letterSpacing="1.8"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          SMARTSCHED
        </text>

        {/* Foreground luminous orbital highlight */}
        <path
          d="M 16 122 Q 110 154 204 102"
          fill="none"
          stroke="#7DD3FC"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.88"
        />

        {/* Hexagonal pedestal base plate */}
        <polygon
          points="84,192 136,192 148,200 136,208 84,208 72,200"
          fill="#0B1936"
          fillOpacity="0.82"
          stroke="#38BDF8"
          strokeWidth="2"
        />
      </svg>
    </div>
  );
}

export function LoginView({
  onAuthenticated,
  sessionNotice,
  noticeTone = 'warning',
  onClearNotice,
}: LoginViewProps) {
  const [role, setRole] = useState<UserRole>('faculty');
  const [email, setEmail] = useState('');
  const [credential, setCredential] = useState('');
  const [confirmSecret, setConfirmSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [facultyEmails, setFacultyEmails] = useState<FacultyEmailOption[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const signInCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ adminSetupRequired: boolean; envAdminConfigured: boolean }>(
      '/api/auth/setup-status',
      {},
      true,
    )
      .then((data) => {
        if (active) {
          setAdminSetupRequired(data.adminSetupRequired);
        }
      })
      .catch(() => {
        // Keep default sign-in UI if status check fails
      });

    apiRequest<{ faculty: FacultyEmailOption[] }>('/api/auth/faculty-emails', {}, true)
      .then((data) => {
        if (active && Array.isArray(data.faculty)) {
          setFacultyEmails(data.faculty);
          if (data.faculty.length > 0) {
            setEmail((prev) => prev || data.faculty[0].email);
          }
        }
      })
      .catch(() => {
        // Allow manual entry if directory fetch fails
      });

    return () => {
      active = false;
    };
  }, []);

  function switchRole(nextRole: UserRole) {
    setRole(nextRole);
    setCredential('');
    setConfirmSecret('');
    setError(null);
    onClearNotice();
    if (nextRole === 'faculty' && facultyEmails.length > 0) {
      setEmail(facultyEmails[0].email);
    } else if (nextRole !== 'faculty') {
      setEmail('');
    }
  }

  function focusSignIn(nextRole?: UserRole) {
    if (nextRole) {
      switchRole(nextRole);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 240);
  }

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    onClearNotice();
    setSubmitting(true);

    try {
      if (role === 'admin' && adminSetupRequired) {
        if (credential !== confirmSecret) {
          setError('Secret key confirmation does not match.');
          setSubmitting(false);
          return;
        }
        const res = await apiRequest<{ csrfToken: string; user: AuthUser }>(
          '/api/auth/setup-admin',
          {
            method: 'POST',
            body: JSON.stringify({
              email,
              secret: credential,
              confirmSecret,
            }),
          },
          true,
        );
        setCsrfToken(res.csrfToken);
        setAdminSetupRequired(false);
        onAuthenticated(res.user);
        return;
      }

      if (role === 'student') {
        const res = await apiRequest<{ csrfToken: string; user: AuthUser }>(
          '/api/auth/login/student',
          {
            method: 'POST',
            body: JSON.stringify({ email, password: credential }),
          },
          true,
        );
        setCsrfToken(res.csrfToken);
        onAuthenticated(res.user);
      } else if (role === 'faculty') {
        const res = await apiRequest<{ csrfToken: string; user: AuthUser }>(
          '/api/auth/login/faculty',
          {
            method: 'POST',
            body: JSON.stringify({ email, accessKey: credential }),
          },
          true,
        );
        setCsrfToken(res.csrfToken);
        onAuthenticated(res.user);
      } else {
        const res = await apiRequest<{ csrfToken: string; user: AuthUser }>(
          '/api/auth/login/admin',
          {
            method: 'POST',
            body: JSON.stringify({ email, secretKey: credential }),
          },
          true,
        );
        setCsrfToken(res.csrfToken);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-white text-[#0F172A] flex flex-col">
      {/* Slim Translucent Top Institutional Bar matching the reference interface */}
      <header className="sticky top-0 z-40 h-14 px-4 sm:px-6 lg:px-10 bg-white/94 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-[1400px] mx-auto h-full grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-left text-[11px] sm:text-xs font-medium text-slate-600 hover:text-slate-900 truncate whitespace-nowrap justify-self-start transition-colors"
          >
            <span className="font-bold text-slate-900">ANITS</span>
            <span className="hidden sm:inline"> · Dept. of Computer Science &amp; Data Science (CSD)</span>
          </button>

          <div className="text-[11px] sm:text-xs font-semibold tracking-wide text-slate-500 whitespace-nowrap shrink-0 text-center">
            SPIRIT 2027 · SmartSched AI
          </div>

          <div className="flex items-center justify-end gap-1.5 relative">
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="hidden md:inline-flex items-center h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Explore Platform
            </button>
            <button
              type="button"
              aria-label="Change theme color"
              onClick={() => {
                setThemeOpen((prev) => !prev);
                setMenuOpen(false);
              }}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Portal options"
              onClick={() => {
                setMenuOpen((prev) => !prev);
                setThemeOpen(false);
              }}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {themeOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 surface-3d rounded-lg py-1.5 text-xs bg-white border border-slate-200 shadow-lg">
                <ThemePickerGrid onSelected={() => setThemeOpen(false)} />
              </div>
            )}

            {menuOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 surface-3d rounded-lg py-1.5 text-xs bg-white border border-slate-200 shadow-lg">
                <ThemePickerGrid onSelected={() => setMenuOpen(false)} />
                <div className="my-1 border-t border-slate-200" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    scrollToSection('features');
                  }}
                  className="w-full text-left px-3.5 py-2 text-slate-700 hover:bg-slate-50"
                >
                  Explore Platform
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    scrollToSection('how-it-works');
                  }}
                  className="w-full text-left px-3.5 py-2 text-slate-700 hover:bg-slate-50"
                >
                  How It Works
                </button>
                <div className="px-3.5 py-2 text-[11px] text-slate-500 leading-relaxed">
                  Sign in with your own Student, Faculty, or Admin credentials to access your dashboard.
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* FULL-BLEED SMART CLASSROOM HERO + FLOATING FROSTED PORTAL SIGN IN CARD */}
      <section className="relative min-h-[calc(100vh-3.5rem)] flex items-center overflow-hidden landing-hero-bg">
        {/* Background smart lecture hall image with graceful fallback */}
        {!heroImgFailed && (
          <img
            src={heroClassroomImg}
            alt="Modern ANITS smart lecture hall interior"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
          />
        )}

        {/* Measured scrim for crisp text & floating card separation */}
        <div aria-hidden="true" className="absolute inset-0 classroom-hero-scrim pointer-events-none" />

        <div className="relative z-10 w-full max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-12 py-10 lg:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-8">
            {/* LEFT BRANDING: Floating ANITS Crest Emblem + SmartSched AI Title & Tagline */}
            <div className="lg:col-span-7 text-white space-y-6 animate-panel-enter">
              <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
                <SmartScheduleLogo />

                <div className="space-y-2.5 min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-sky-300 tracking-wide">
                    Anil Neerukonda Institute of Technology and Sciences
                  </p>
                  <h1 className="text-[clamp(2.4rem,4.6vw,3.9rem)] font-bold tracking-tight leading-[1.06] text-white">
                    SmartSched <span className="text-sky-400">AI</span>
                  </h1>
                  <p className="text-base sm:text-lg font-medium text-slate-100">
                    Smarter Scheduling. Brighter Future.
                  </p>
                </div>
              </div>

              <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed max-w-xl">
                Conflict-free Monday–Saturday timetables, automatic parallel lab batch splitting for
                60-student cohorts, three live session timers, and categorized leave coverage with
                admin permission controls.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => scrollToSection('features')}
                  className="h-11 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white rounded-lg landing-cta-gradient whitespace-nowrap shrink-0"
                >
                  Explore Platform
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('how-it-works')}
                  className="h-11 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-slate-100 rounded-lg border border-white/25 bg-white/10 hover:bg-white/15 backdrop-blur-sm transition-colors whitespace-nowrap shrink-0"
                >
                  How It Works
                </button>
              </div>

              <div className="pt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-200/85 tabular-nums">
                <span>61 weekly sessions</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span>13 rooms &amp; labs</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span>50 + 10 section capacity</span>
              </div>
            </div>

            {/* RIGHT FLOATING FROSTED-WHITE PORTAL SIGN IN CARD */}
            <div ref={signInCardRef} className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="w-full max-w-[430px] portal-glass-card rounded-2xl p-6 sm:p-7 text-[#0F172A] animate-panel-enter">
                {/* Card Title Row */}
                <div className="flex items-start justify-between gap-3 mb-5">
                  <div>
                    <h2 className="text-xl font-bold tracking-tight text-[#0F172A]">
                      Portal Sign In
                    </h2>
                    <p className="text-xs text-[#475569] mt-0.5">
                      ANITS · Smart Campus Scheduling
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-[#475569] whitespace-nowrap pt-1">
                    Argon2id Protected
                  </span>
                </div>

                {/* Role Tabs (Student / Faculty / Admin) */}
                <div
                  role="tablist"
                  aria-label="Select portal role"
                  className="grid grid-cols-3 p-1 bg-slate-200/70 rounded-xl mb-5 border border-slate-300/60"
                >
                  {ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = role === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => switchRole(opt.id)}
                        className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-white text-[#0F172A] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#1D4ED8]' : ''}`} />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {sessionNotice && (
                  <div
                    role="alert"
                    className={`mb-4 p-3 text-xs rounded-lg border ${
                      noticeTone === 'success'
                        ? 'text-[#166534] bg-[#F0FDF4] border-[#BBF7D0]'
                        : 'text-[#9A3412] bg-[#FFF7ED] border-[#FED7AA]'
                    }`}
                  >
                    {sessionNotice}
                  </div>
                )}

                {role === 'admin' && adminSetupRequired && (
                  <div className="mb-4 p-3 text-xs text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg leading-relaxed">
                    One-time initial admin setup is open. Configure <code className="font-mono">ADMIN_EMAIL</code> and{' '}
                    <code className="font-mono">ADMIN_SECRET</code> below to lock the administrator account.
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Faculty Account Dropdown (matches reference screenshot!) */}
                  {role === 'faculty' && facultyEmails.length > 0 && (
                    <>
                      <div>
                        <label
                          htmlFor="faculty-account-select"
                          className="block text-xs font-semibold text-[#334155] mb-1.5"
                        >
                          Faculty Account
                        </label>
                        <div className="relative">
                          <select
                            id="faculty-account-select"
                            value={
                              facultyEmails.some((f) => f.email === email) ? email : ''
                            }
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full h-11 pl-3.5 pr-9 text-sm bg-white/95 border border-slate-300 rounded-lg text-[#0F172A] appearance-none focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                          >
                            <option value="" disabled>
                              Select faculty account...
                            </option>
                            {facultyEmails.map((fac) => (
                              <option key={fac.email} value={fac.email}>
                                {fac.name} · {fac.department}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-px bg-slate-300/80" />
                        <span className="text-[10px] font-semibold tracking-wider text-slate-500 whitespace-nowrap">
                          ENTER ACCESS KEY
                        </span>
                        <div className="flex-1 h-px bg-slate-300/80" />
                      </div>
                    </>
                  )}

                  {/* Email Address Input */}
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-[#334155] mb-1.5"
                    >
                      {role === 'admin'
                        ? 'Administrator Email'
                        : role === 'student'
                          ? 'Official College Email'
                          : 'Email Address'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={emailInputRef}
                        id="login-email"
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          role === 'student'
                            ? 'fullname.year.branch@email.com'
                            : role === 'faculty'
                              ? 'name@anits.edu.in'
                              : 'admin@smartsched.edu'
                        }
                        className="w-full h-11 pl-10 pr-3.5 text-sm bg-white/95 border border-slate-300 rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                      />
                    </div>
                  </div>

                  {/* Password / Access Key / Secret Key Input */}
                  <div>
                    <label
                      htmlFor="login-credential"
                      className="block text-xs font-semibold text-[#334155] mb-1.5"
                    >
                      {role === 'student' && 'Password'}
                      {role === 'faculty' && 'Access Key'}
                      {role === 'admin' &&
                        (adminSetupRequired
                          ? 'Create Administrator Secret Key'
                          : 'Administrator Secret Key')}
                    </label>
                    <div className="relative">
                      {role === 'student' ? (
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      ) : (
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                      <input
                        id="login-credential"
                        type={showSecret ? 'text' : 'password'}
                        required
                        autoComplete={
                          role === 'admin' && adminSetupRequired
                            ? 'new-password'
                            : 'current-password'
                        }
                        value={credential}
                        onChange={(e) => setCredential(e.target.value)}
                        placeholder={
                          role === 'student'
                            ? 'Default: Your Registration Number'
                            : role === 'faculty'
                              ? 'SSK-XXXX-XXXX-XXXX-XXXX-XXXX'
                              : 'Enter secure secret key'
                        }
                        className={`w-full h-11 pl-10 pr-10 text-sm bg-white/95 border border-slate-300 rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 ${
                          role === 'faculty' ? 'font-mono tracking-wide' : ''
                        }`}
                      />
                      <button
                        type="button"
                        aria-label={showSecret ? 'Hide credential' : 'Show credential'}
                        onClick={() => setShowSecret((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                      >
                        {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {role === 'admin' && adminSetupRequired && (
                    <div>
                      <label
                        htmlFor="confirm-admin-secret"
                        className="block text-xs font-semibold text-[#334155] mb-1.5"
                      >
                        Confirm Administrator Secret Key
                      </label>
                      <input
                        id="confirm-admin-secret"
                        type={showSecret ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={confirmSecret}
                        onChange={(e) => setConfirmSecret(e.target.value)}
                        placeholder="Minimum 12 chars with upper, lower, number, symbol"
                        className="w-full h-11 px-3.5 text-sm bg-white/95 border border-slate-300 rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                      />
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="p-3 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg shadow-[0_8px_20px_-8px_rgba(29,78,216,0.65)] transition-colors"
                  >
                    {submitting
                      ? 'Verifying...'
                      : role === 'admin' && adminSetupRequired
                        ? 'Initialize Admin Account'
                        : 'Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="mt-4 pt-3.5 border-t border-slate-300/70 text-[11px] text-[#475569] leading-relaxed">
                  {role === 'student' && (
                    <>
                      Initial password is your unique <strong>registration number</strong>. You will
                      be prompted to set a personal password on first login.
                    </>
                  )}
                  {role === 'faculty' && (
                    <>
                      Access keys are issued, revoked, and reissued exclusively by the campus
                      administrator.
                    </>
                  )}
                  {role === 'admin' && (
                    <>
                      Protected by Argon2id hashing, HttpOnly sessions, CSRF tokens, and immutable
                      audit logs.
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* WHITE FEATURE SECTIONS: Clean Hackathon Presentation Showcase */}
      <section id="features" className="bg-white py-20 lg:py-24 px-5 sm:px-8 lg:px-12 scroll-mt-14">
        <div className="max-w-[1280px] mx-auto space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold tracking-wide text-[#1D4ED8]">
              Platform Capabilities
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
              Engineered for real college scheduling constraints.
            </h2>
            <p className="text-base text-[#475569] leading-relaxed">
              Every workflow replaces manual spreadsheets with validated rules for room capacities,
              lab specializations, section limits, and faculty leave coverage.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-7 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#1D4ED8]">
                    01. Conflict-Free Weekly Timetable
                  </span>
                  <CalendarDays className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A]">
                  Monday–Saturday schedules with zero double-bookings
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed max-w-xl">
                  Every slot is checked against room capacity, lab suitability, lunch breaks, and
                  instructor availability across Computer Science, Electronics, and Mechanical
                  departments.
                </p>
              </div>
              <div className="grid grid-cols-6 gap-2 pt-2">
                {WEEKLY_DISTRIBUTION.map((item) => (
                  <div key={item.day} className="space-y-1.5">
                    <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9]"
                        style={{ width: item.width }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#475569] tabular-nums">
                      <span className="font-medium text-[#0F172A]">{item.day}</span>
                      <span>{item.count}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-[#E2E6EC] bg-white p-7 sm:p-8 flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#1D4ED8]">
                    02. Parallel 2-Batch Lab Splitting
                  </span>
                  <Split className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A]">
                  Split 60-student cohorts cleanly
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  When no single lab holds 60 seats and two faculty are available, CN and OS labs
                  split into parallel Sec-A-B1 and Sec-A-B2 batches in separate rooms.
                </p>
              </div>
              <div className="pt-3 border-t border-[#E2E6EC] flex items-center justify-between text-xs text-[#334155] tabular-nums">
                <span className="font-semibold text-[#0F172A]">Sec-A-B1 · 30 seats</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">|</span>
                <span className="font-semibold text-[#0F172A]">Sec-A-B2 · 30 seats</span>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-[#E2E6EC] bg-white p-7 sm:p-8 flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#1D4ED8]">
                    03. Three Live Session Timers
                  </span>
                  <Clock className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A]">
                  Independent pacing above the timetable
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Dedicated countdown timers for lecture periods, multi-hour labs, and breaks keep
                  classes synchronized across the day.
                </p>
              </div>
              <div className="pt-3 border-t border-[#E2E6EC] grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div>
                  <div className="text-[#64748B]">Class</div>
                  <div className="font-semibold text-[#0F172A] mt-0.5">50 / 60m</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Lab</div>
                  <div className="font-semibold text-[#0F172A] mt-0.5">2 / 3 hr</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Break</div>
                  <div className="font-semibold text-[#0F172A] mt-0.5">15 / 45m</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-7 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#1D4ED8]">
                    04. Categorized Leaves &amp; Admin Permission
                  </span>
                  <Bell className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A]">
                  Instant coverage for urgent leaves, review for planned ones
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed max-w-xl">
                  Sick and Emergency leaves auto-approve with subject-matched substitutes and live
                  alerts. Casual leaves are held pending administrator permission before any
                  timetable update occurs.
                </p>
              </div>
              <div className="pt-3 border-t border-[#E2E6EC] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#0F172A]">
                <span>Sick Leave · Auto</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>Emergency Leave · Auto</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span className="text-[#1D4ED8]">Casual Leave · Admin approval</span>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-[#E2E6EC] bg-white p-7 sm:p-8 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#1D4ED8]">
                  05. 50 + 10 Section Governance
                </span>
                <Users className="w-5 h-5 text-[#1D4ED8] shrink-0" />
              </div>
              <h3 className="text-xl font-bold text-[#0F172A]">
                Structured enrollment by department and year
              </h3>
              <p className="text-sm text-[#475569] leading-relaxed">
                Students are assigned unique registration numbers and placed automatically into
                sections capped at 50 Regular and 10 Lateral Entry seats.
              </p>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-[#E2E6EC] bg-white p-7 sm:p-8 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#1D4ED8]">
                  06. Role-Based Argon2id Security
                </span>
                <ShieldCheck className="w-5 h-5 text-[#1D4ED8] shrink-0" />
              </div>
              <h3 className="text-xl font-bold text-[#0F172A]">
                Strict isolation across Student, Faculty, and Admin
              </h3>
              <p className="text-sm text-[#475569] leading-relaxed">
                Students see only their personal timetable, notifications, and password change.
                Faculty and Admin manage rooms, leaves, substitutions, and revocable access keys.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        id="how-it-works"
        className="bg-[#F8FAFC] border-y border-[#E2E6EC] py-20 lg:py-24 px-5 sm:px-8 lg:px-12 scroll-mt-14"
      >
        <div className="max-w-[1280px] mx-auto space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold tracking-wide text-[#1D4ED8]">How It Works</p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
                From room capacities to live daily coverage.
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {ROLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => focusSignIn(opt.id)}
                  className={`h-9 px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    opt.id === 'faculty'
                      ? 'text-white bg-[#1D4ED8] hover:bg-[#1E40AF]'
                      : 'text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#EFF6FF]'
                  }`}
                >
                  {opt.label} Sign In
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.number} className="pt-6 border-t border-[#CBD5E1] space-y-3">
                <span className="text-sm font-mono font-semibold text-[#1D4ED8] tabular-nums">
                  {step.number}
                </span>
                <h3 className="text-lg font-bold text-[#0F172A] leading-snug">{step.title}</h3>
                <p className="text-sm text-[#475569] leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-[#050B18] text-slate-400 border-t border-white/10 px-5 sm:px-8 lg:px-12 py-9">
        <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-5 text-xs">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-white">SmartSched AI</div>
            <div>
              Anil Neerukonda Institute of Technology and Sciences (ANITS) · SPIRIT 2027 Hackathon
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              Features
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => focusSignIn('student')}
              className="text-sky-300 hover:text-sky-200 font-medium transition-colors whitespace-nowrap"
            >
              Portal Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
