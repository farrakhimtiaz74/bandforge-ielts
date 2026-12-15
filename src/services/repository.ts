// Data layer. Two interchangeable implementations behind one interface:
//   LocalRepository    – localStorage (guest mode, offline, zero config)
//   SupabaseRepository – PostgreSQL via supabase-js, protected by RLS

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AppSettings,
  Evaluation,
  MistakeItem,
  Profile,
  Submission,
  TaskKind,
  Module,
} from '../types/ielts';
import { DEFAULT_SETTINGS } from '../types/ielts';
import { emptyProfile, newId } from '../lib/utils';
import { supabase } from '../lib/supabase';

export interface DataRepository {
  readonly kind: 'local' | 'supabase';
  getProfile(): Promise<Profile | null>;
  saveProfile(profile: Profile): Promise<void>;
  listSubmissions(): Promise<Submission[]>;
  addSubmission(submission: Submission): Promise<void>;
  listMistakes(): Promise<MistakeItem[]>;
  upsertMistakes(items: MistakeItem[]): Promise<void>;
  deleteMistake(id: string): Promise<void>;
  /** Clears mistake/submission data for the current scope (used by "Reset progress"). */
  resetProgress(): Promise<void>;
}

const KEYS = {
  profile: 'bandforge.v1.profile',
  submissions: 'bandforge.v1.submissions',
  mistakes: 'bandforge.v1.mistakes',
  settings: 'bandforge.v1.settings',
} as const;

// ---------------------------------------------------------------------------
// Settings (always local: API keys must never be synced to the database)
// ---------------------------------------------------------------------------

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.settings);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(KEYS.settings, JSON.stringify(settings));
}

// ---------------------------------------------------------------------------
// Local implementation
// ---------------------------------------------------------------------------

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value));
}

export class LocalRepository implements DataRepository {
  readonly kind = 'local' as const;

  async getProfile(): Promise<Profile | null> {
    return readJson<Profile | null>(KEYS.profile, null);
  }

  async saveProfile(profile: Profile): Promise<void> {
    writeJson(KEYS.profile, profile);
  }

  async listSubmissions(): Promise<Submission[]> {
    return readJson<Submission[]>(KEYS.submissions, []).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  async addSubmission(submission: Submission): Promise<void> {
    const current = readJson<Submission[]>(KEYS.submissions, []);
    writeJson(KEYS.submissions, [submission, ...current].slice(0, 500));
  }

  async listMistakes(): Promise<MistakeItem[]> {
    return readJson<MistakeItem[]>(KEYS.mistakes, []);
  }

  async upsertMistakes(items: MistakeItem[]): Promise<void> {
    const current = readJson<MistakeItem[]>(KEYS.mistakes, []);
    const byId = new Map(current.map((m) => [m.id, m]));
    items.forEach((m) => byId.set(m.id, m));
    writeJson(KEYS.mistakes, Array.from(byId.values()));
  }

  async deleteMistake(id: string): Promise<void> {
    const current = readJson<MistakeItem[]>(KEYS.mistakes, []);
    writeJson(KEYS.mistakes, current.filter((m) => m.id !== id));
  }

  async resetProgress(): Promise<void> {
    localStorage.removeItem(KEYS.submissions);
    localStorage.removeItem(KEYS.mistakes);
  }
}

// ---------------------------------------------------------------------------
// Supabase implementation
// ---------------------------------------------------------------------------

interface ProfileRow {
  display_name: string;
  target_country: string;
  target_university: string;
  exam_date: string | null;
  target_overall: number;
  target_writing: number;
  target_speaking: number;
}

interface SubmissionRow {
  id: string;
  module: Module;
  task: TaskKind;
  prompt: string;
  response: string;
  overall: number;
  evaluation: Evaluation;
  word_count: number;
  created_at: string;
}

interface MistakeRow {
  id: string;
  category: MistakeItem['category'];
  original: string;
  correction: string;
  explanation: string;
  mastery: number;
  times_seen: number;
  last_drilled_at: string | null;
  created_at: string;
}

function toSubmission(row: SubmissionRow): Submission {
  return {
    id: row.id,
    module: row.module,
    task: row.task,
    prompt: row.prompt,
    response: row.response,
    overall: Number(row.overall),
    evaluation: row.evaluation,
    wordCount: row.word_count,
    createdAt: row.created_at,
  };
}

function toMistake(row: MistakeRow): MistakeItem {
  return {
    id: row.id,
    category: row.category,
    original: row.original,
    correction: row.correction,
    explanation: row.explanation,
    mastery: Math.min(3, Math.max(0, row.mastery)) as MistakeItem['mastery'],
    timesSeen: row.times_seen,
    lastDrilledAt: row.last_drilled_at,
    createdAt: row.created_at,
  };
}

export class SupabaseRepository implements DataRepository {
  readonly kind = 'supabase' as const;

  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
  ) {}

  private fail(context: string, error: { message: string } | null): never {
    throw new Error(`${context}: ${error?.message ?? 'unknown error'}`);
  }

  async getProfile(): Promise<Profile | null> {
    const { data, error } = await this.client
      .from('profiles')
      .select('display_name,target_country,target_university,exam_date,target_overall,target_writing,target_speaking')
      .eq('id', this.userId)
      .maybeSingle();
    if (error) this.fail('Could not load profile', error);
    if (!data) return null;
    const row = data as ProfileRow;
    return {
      displayName: row.display_name,
      targetCountry: row.target_country,
      targetUniversity: row.target_university,
      examDate: row.exam_date,
      targets: {
        overall: Number(row.target_overall),
        writing: Number(row.target_writing),
        speaking: Number(row.target_speaking),
      },
    };
  }

  async saveProfile(profile: Profile): Promise<void> {
    const { error } = await this.client.from('profiles').upsert(
      {
        id: this.userId,
        display_name: profile.displayName.slice(0, 80),
        target_country: profile.targetCountry.slice(0, 60),
        target_university: profile.targetUniversity.slice(0, 120),
        exam_date: profile.examDate,
        target_overall: profile.targets.overall,
        target_writing: profile.targets.writing,
        target_speaking: profile.targets.speaking,
      },
      { onConflict: 'id' },
    );
    if (error) this.fail('Could not save profile', error);
  }

  async listSubmissions(): Promise<Submission[]> {
    const { data, error } = await this.client
      .from('submissions')
      .select('id,module,task,prompt,response,overall,evaluation,word_count,created_at')
      .eq('user_id', this.userId)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) this.fail('Could not load submissions', error);
    return ((data ?? []) as SubmissionRow[]).map(toSubmission);
  }

  async addSubmission(submission: Submission): Promise<void> {
    const { error } = await this.client.from('submissions').insert({
      id: submission.id,
      user_id: this.userId,
      module: submission.module,
      task: submission.task,
      prompt: submission.prompt,
      response: submission.response,
      overall: submission.overall,
      scores: submission.evaluation.kind === 'writing' ? submission.evaluation.criteria : {
        fluency: submission.evaluation.kind === 'speaking' ? submission.evaluation.fluency : null,
        lexical: submission.evaluation.kind === 'speaking' ? submission.evaluation.lexical : null,
        grammar: submission.evaluation.kind === 'speaking' ? submission.evaluation.grammar : null,
      },
      evaluation: submission.evaluation,
      word_count: submission.wordCount,
      created_at: submission.createdAt,
    });
    if (error) this.fail('Could not save submission', error);
  }

  async listMistakes(): Promise<MistakeItem[]> {
    const { data, error } = await this.client
      .from('mistake_bank')
      .select('id,category,original,correction,explanation,mastery,times_seen,last_drilled_at,created_at')
      .eq('user_id', this.userId)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) this.fail('Could not load mistake bank', error);
    return ((data ?? []) as MistakeRow[]).map(toMistake);
  }

  async upsertMistakes(items: MistakeItem[]): Promise<void> {
    if (items.length === 0) return;
    const { error } = await this.client.from('mistake_bank').upsert(
      items.map((m) => ({
        id: m.id,
        user_id: this.userId,
        category: m.category,
        original: m.original,
        correction: m.correction,
        explanation: m.explanation,
        mastery: m.mastery,
        times_seen: m.timesSeen,
        last_drilled_at: m.lastDrilledAt,
        created_at: m.createdAt,
      })),
      { onConflict: 'id' },
    );
    if (error) this.fail('Could not save mistakes', error);
  }

  async deleteMistake(id: string): Promise<void> {
    const { error } = await this.client.from('mistake_bank').delete().eq('id', id).eq('user_id', this.userId);
    if (error) this.fail('Could not delete mistake', error);
  }

  async resetProgress(): Promise<void> {
    const subs = await this.client.from('submissions').delete().eq('user_id', this.userId);
    if (subs.error) this.fail('Could not reset submissions', subs.error);
    const mistakes = await this.client.from('mistake_bank').delete().eq('user_id', this.userId);
    if (mistakes.error) this.fail('Could not reset mistake bank', mistakes.error);
  }
}

// ---------------------------------------------------------------------------
// Factory and helpers
// ---------------------------------------------------------------------------

export function createLocalRepository(): DataRepository {
  return new LocalRepository();
}

export function createSupabaseRepository(userId: string): DataRepository | null {
  if (!supabase) return null;
  return new SupabaseRepository(supabase, userId);
}

export function emptyLocalProfile(): Profile {
  return emptyProfile();
}

export function newMistake(
  partial: Pick<MistakeItem, 'category' | 'original' | 'correction' | 'explanation'>,
): MistakeItem {
  return {
    id: newId(),
    ...partial,
    mastery: 0,
    timesSeen: 1,
    lastDrilledAt: null,
    createdAt: new Date().toISOString(),
  };
}
