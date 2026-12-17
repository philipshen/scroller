import { createContext, useContext } from 'react';
import { Platform } from 'react-native';

export type Scheme = 'dark' | 'light';

/** Every color the app uses. One palette for dark mode, one for light mode. */
export type Palette = {
  scheme: Scheme;
  /** Behind everything (letterbox on wide screens) */
  bg: string;
  /** Background of a story and of most screens */
  page: string;
  surface: string;
  surface2: string;
  border: string;
  /** Titles and strong text */
  text: string;
  /** Article and comment text: a little softer than titles */
  body: string;
  dim: string;
  faint: string;
  accent: string;
  /** Links inside articles and comments */
  link: string;
  good: string;
  danger: string;
  /** Code blocks, image placeholders, skeletons */
  well: string;
  /** Text on the accent color */
  onAccent: string;
};

export const DARK: Palette = {
  scheme: 'dark',
  bg: '#000000',
  page: '#121212',
  surface: '#161616',
  surface2: '#202022',
  border: '#2a2a2c',
  text: '#f2f2f2',
  body: '#dcdcdc',
  dim: '#a1a1a6',
  faint: '#6f6f74',
  accent: '#ff6600',
  link: '#ff9a52',
  good: '#3ddc84',
  danger: '#ff6b6b',
  well: '#1c1c1e',
  onAccent: '#ffffff',
};

export const LIGHT: Palette = {
  scheme: 'light',
  bg: '#e9e9e6',
  page: '#ffffff',
  surface: '#f6f6f4',
  surface2: '#ececea',
  border: '#e2e2df',
  text: '#121212',
  body: '#262626',
  dim: '#5c5c60',
  faint: '#8e8e93',
  accent: '#ff6600',
  link: '#c2510b',
  good: '#1f9d55',
  danger: '#d93025',
  well: '#f1f1ef',
  onAccent: '#ffffff',
};

export const ThemeContext = createContext<Palette>(DARK);

/** The current palette (dark or light). */
export function useTheme(): Palette {
  return useContext(ThemeContext);
}

/**
 * Styles that depend on the palette. Each palette's styles are built once:
 *   const styles = themed((C) => StyleSheet.create({ ... C.text ... }));
 *   const C = useTheme(); const s = styles(C);
 */
export function themed<T>(make: (c: Palette) => T): (c: Palette) => T {
  const cache = new Map<Palette, T>();
  return (c) => {
    let v = cache.get(c);
    if (!v) {
      v = make(c);
      cache.set(c, v);
    }
    return v;
  };
}

/**
 * Hacker News's own font: Verdana (HN's CSS is `Verdana, Geneva, sans-serif`).
 * iOS, macOS, and Windows ship Verdana. Android does not, and Verdana's license
 * does not allow bundling it, so Android uses the system sans-serif.
 */
export const FONT = Platform.select({ ios: 'Verdana', android: 'sans-serif', default: 'Verdana, Geneva, sans-serif' })!;

export const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' });

/** Max width of the phone-like column on big screens. */
export const COLUMN = 640;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function hsl(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

export function avatarColor(name: string): string {
  return hsl(hash(name) % 360, 60, 45);
}

export function timeAgo(sec: number): string {
  const d = Math.max(0, Date.now() / 1000 - sec);
  if (d < 60) return 'now';
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
}

export function compact(n: number): string {
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'K';
}
