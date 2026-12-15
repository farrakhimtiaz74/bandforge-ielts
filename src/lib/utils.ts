import type { Band, Profile } from '../types/ielts';

/** RFC-4122 id. Falls back for older browsers without crypto.randomUUID. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** Round to the nearest IELTS half band (0.5 steps) and clamp to 0–9. */
export function roundHalf(value: number): Band {
  const clamped = Math.min(9, Math.max(0, value));
  return Math.round(clamped * 2) / 2;
}

export function formatBand(band: Band): string {
  return band.toFixed(1);
}

/** Tailwind colour classes for a band, following the design system. */
export function bandTone(band: Band): { text: string; bg: string; ring: string } {
  if (band >= 8) return { text: 'text-emerald', bg: 'bg-emerald/10', ring: 'ring-emerald/30' };
  if (band >= 7) return { text: 'text-navy', bg: 'bg-navy/5', ring: 'ring-navy/20' };
  if (band >= 6) return { text: 'text-amber', bg: 'bg-amber/10', ring: 'ring-amber/30' };
  return { text: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-200' };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Lower-case, strip punctuation and collapse whitespace for fair comparison. */
export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Token-set similarity (Jaccard) in [0, 1]. Used to grade typed drill answers. */
export function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(normalizeForCompare(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeForCompare(b).split(' ').filter(Boolean));
  if (ta.size === 0 && tb.size === 0) return 1;
  let intersection = 0;
  ta.forEach((token) => {
    if (tb.has(token)) intersection += 1;
  });
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function daysUntil(isoDate: string | null): number | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function emptyProfile(): Profile {
  return {
    displayName: '',
    targetCountry: '',
    targetUniversity: '',
    examDate: null,
    targets: { overall: 7.0, writing: 7.0, speaking: 7.0 },
  };
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}
