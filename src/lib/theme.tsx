import React, { createContext, useContext, useEffect, useState } from 'react';

export type ThemeId = 'white' | 'sky' | 'emerald' | 'indigo' | 'amber' | 'slate';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  swatch: string;
  accentHex: string;
  sceneBg: string;
  sceneGround: string;
  sceneGrid: string;
  isDark: boolean;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'white',
    label: 'White (Default)',
    swatch: '#FFFFFF',
    accentHex: '#1D4ED8',
    sceneBg: '#EEF2F7',
    sceneGround: '#E4EAF2',
    sceneGrid: '#CBD5E1',
    isDark: false,
  },
  {
    id: 'sky',
    label: 'Ocean Blue',
    swatch: '#0369A1',
    accentHex: '#0369A1',
    sceneBg: '#E7F1FA',
    sceneGround: '#DBE9F6',
    sceneGrid: '#B9CFE3',
    isDark: false,
  },
  {
    id: 'emerald',
    label: 'Forest Teal',
    swatch: '#0F766E',
    accentHex: '#0F766E',
    sceneBg: '#E6F1ED',
    sceneGround: '#D8E8E2',
    sceneGrid: '#B3CFC5',
    isDark: false,
  },
  {
    id: 'indigo',
    label: 'Royal Indigo',
    swatch: '#4338CA',
    accentHex: '#4338CA',
    sceneBg: '#ECEEF9',
    sceneGround: '#E0E3F4',
    sceneGrid: '#C2C6E2',
    isDark: false,
  },
  {
    id: 'amber',
    label: 'Warm Bronze',
    swatch: '#B45309',
    accentHex: '#B45309',
    sceneBg: '#F3EDE4',
    sceneGround: '#E9E0D3',
    sceneGrid: '#CFC2B0',
    isDark: false,
  },
  {
    id: 'slate',
    label: 'Slate Dark',
    swatch: '#0F172A',
    accentHex: '#3B82F6',
    sceneBg: '#0F172A',
    sceneGround: '#162033',
    sceneGrid: '#293548',
    isDark: true,
  },
];

const STORAGE_KEY = 'anits_smartsched_theme';

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeMeta;
  setThemeId: (id: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeId, setThemeIdState] = useState<ThemeId>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as ThemeId | null;
      if (saved && THEMES.some((t) => t.id === saved)) {
        return saved;
      }
    } catch {
      // Fall back to default white theme
    }
    return 'white';
  });

  const theme = THEMES.find((t) => t.id === themeId) || THEMES[0];

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', themeId);
    if (theme.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, themeId);
    } catch {
      // Ignore storage errors
    }
  }, [themeId, theme.isDark]);

  function setThemeId(id: ThemeId) {
    setThemeIdState(id);
  }

  return (
    <ThemeContext.Provider value={{ themeId, theme, setThemeId }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}

export function ThemePickerGrid({ onSelected }: { onSelected?: () => void }) {
  const { themeId, setThemeId } = useTheme();
  return (
    <div className="px-3 py-2">
      <div className="text-[11px] font-medium theme-text-muted mb-2">Theme color</div>
      <div className="grid grid-cols-3 gap-1.5">
        {THEMES.map((t) => {
          const active = themeId === t.id;
          return (
            <button
              key={t.id}
              type="button"
              title={t.label}
              onClick={() => {
                setThemeId(t.id);
                onSelected?.();
              }}
              className={`h-8 px-2 rounded-md border flex items-center gap-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-color)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <span
                className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                style={{ backgroundColor: t.swatch }}
              />
              <span className="truncate">{t.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
