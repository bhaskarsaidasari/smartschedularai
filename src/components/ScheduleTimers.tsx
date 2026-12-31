import React, { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

interface TimerPreset {
  label: string;
  seconds: number;
}

interface TimerConfig {
  id: 'lecture' | 'lab' | 'break';
  title: string;
  subtitle: string;
  presets: TimerPreset[];
}

const TIMER_CONFIGS: TimerConfig[] = [
  {
    id: 'lecture',
    title: 'Class Period Timer',
    subtitle: 'Track live lecture & seminar duration',
    presets: [
      { label: '50 min', seconds: 50 * 60 },
      { label: '60 min', seconds: 60 * 60 },
    ],
  },
  {
    id: 'lab',
    title: 'Lab Session Timer',
    subtitle: '2-hour or 3-hour practical block',
    presets: [
      { label: '2 hr', seconds: 120 * 60 },
      { label: '3 hr', seconds: 180 * 60 },
    ],
  },
  {
    id: 'break',
    title: 'Break & Transition Timer',
    subtitle: 'Short pause or midday lunch interval',
    presets: [
      { label: '15 min', seconds: 15 * 60 },
      { label: '45 min', seconds: 45 * 60 },
    ],
  },
];

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

interface TimerState {
  duration: number;
  remaining: number;
  running: boolean;
}

export function ScheduleTimers() {
  const [timers, setTimers] = useState<Record<TimerConfig['id'], TimerState>>({
    lecture: { duration: 60 * 60, remaining: 60 * 60, running: false },
    lab: { duration: 120 * 60, remaining: 120 * 60, running: false },
    break: { duration: 15 * 60, remaining: 15 * 60, running: false },
  });

  const anyRunning = timers.lecture.running || timers.lab.running || timers.break.running;

  useEffect(() => {
    if (!anyRunning) return;
    const handle = window.setInterval(() => {
      setTimers((prev) => {
        const next: Record<TimerConfig['id'], TimerState> = { ...prev };
        for (const cfg of TIMER_CONFIGS) {
          const cur = prev[cfg.id];
          if (cur.running) {
            const dec = Math.max(0, cur.remaining - 1);
            next[cfg.id] = {
              ...cur,
              remaining: dec,
              running: dec > 0,
            };
          }
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(handle);
  }, [anyRunning]);

  function toggleTimer(id: TimerConfig['id']) {
    setTimers((prev) => {
      const cur = prev[id];
      const nextRemaining = cur.remaining === 0 ? cur.duration : cur.remaining;
      return {
        ...prev,
        [id]: {
          ...cur,
          remaining: nextRemaining,
          running: !cur.running,
        },
      };
    });
  }

  function resetTimer(id: TimerConfig['id']) {
    setTimers((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        remaining: prev[id].duration,
        running: false,
      },
    }));
  }

  function setPreset(id: TimerConfig['id'], seconds: number) {
    setTimers((prev) => ({
      ...prev,
      [id]: {
        duration: seconds,
        remaining: seconds,
        running: false,
      },
    }));
  }

  return (
    <section
      aria-label="Academic session timers"
      className="surface-3d rounded-xl overflow-hidden"
    >
      <div className="px-5 py-3 border-b theme-border theme-subtle flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[var(--text-primary)]">
          Session Timers (Lecture · Lab · Break)
        </div>
        <div className="text-xs theme-text-muted">
          Run independent countdowns alongside the weekly schedule
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)]">
        {TIMER_CONFIGS.map((cfg) => {
          const state = timers[cfg.id];
          const progress = state.duration > 0 ? Math.min(1, Math.max(0, state.remaining / state.duration)) : 0;
          const isComplete = state.remaining === 0;
          const statusText = isComplete ? 'Completed' : state.running ? 'Running' : 'Ready';

          return (
            <div key={cfg.id} className="p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {cfg.title}
                  </div>
                  <div className="text-xs theme-text-muted truncate">{cfg.subtitle}</div>
                </div>
                <span
                  className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    isComplete
                      ? 'text-[#15803D]'
                      : state.running
                        ? 'theme-accent-text'
                        : 'theme-text-muted'
                  }`}
                >
                  {statusText}
                </span>
              </div>

              <div className="flex items-end justify-between gap-3">
                <div className="font-mono text-2xl sm:text-[26px] font-semibold tracking-tight tabular-nums leading-none text-[var(--text-primary)]">
                  {formatDuration(state.remaining)}
                </div>

                <div className="inline-flex items-center gap-0.5 p-0.5 theme-subtle border theme-border rounded-md shrink-0">
                  {cfg.presets.map((p) => {
                    const active = state.duration === p.seconds;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setPreset(cfg.id, p.seconds)}
                        className={`h-7 px-2 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'theme-surface text-[var(--text-primary)] shadow-xs'
                            : 'theme-text-secondary hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-1.5 w-full rounded-full overflow-hidden theme-subtle">
                <div
                  className="h-full origin-left transition-transform duration-300 ease-out"
                  style={{
                    transform: `scaleX(${progress})`,
                    backgroundColor: isComplete ? '#15803D' : 'var(--accent)',
                  }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleTimer(cfg.id)}
                  className={`flex-1 h-8 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                    state.running
                      ? 'theme-subtle text-[var(--text-primary)] border theme-border hover:opacity-90'
                      : 'btn-3d'
                  }`}
                >
                  {state.running ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      {isComplete ? 'Restart' : 'Start'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => resetTimer(cfg.id)}
                  aria-label={`Reset ${cfg.title}`}
                  className="h-8 px-2.5 inline-flex items-center justify-center gap-1 text-xs font-medium theme-text-secondary border theme-border hover:bg-[var(--bg-subtle)] rounded-md whitespace-nowrap shrink-0 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
