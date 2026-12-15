// Shared domain types for BandForge IELTS.

export type Band = number; // 0.0 – 9.0 in 0.5 steps

export type Module = 'writing' | 'speaking';
export type TaskKind = 'task1' | 'task2' | 'part1' | 'part2' | 'part3';
export type MistakeCategory = 'grammar' | 'vocabulary' | 'coherence' | 'speaking';
export type EvaluationEngine = 'heuristic' | 'anthropic' | 'openai' | 'edge';
export type EngineChoice = 'heuristic' | 'anthropic' | 'openai' | 'edge';

export const TARGET_COUNTRIES = [
  'United Kingdom',
  'Canada',
  'Australia',
  'Germany',
  'United States',
  'Ireland',
  'New Zealand',
  'Netherlands',
  'Other',
] as const;

export interface Targets {
  overall: Band;
  writing: Band;
  speaking: Band;
}

export interface Profile {
  displayName: string;
  targetCountry: string;
  targetUniversity: string;
  examDate: string | null; // ISO yyyy-mm-dd
  targets: Targets;
}

export interface CriteriaScores {
  /** Task Achievement (Task 1) or Task Response (Task 2). */
  taskResponse: Band;
  coherence: Band;
  lexical: Band;
  grammar: Band;
}

export interface SentenceUpgrade {
  original: string;
  upgraded: string;
  explanation: string;
}

export interface MistakeNote {
  category: MistakeCategory;
  original: string;
  correction: string;
  explanation: string;
}

export interface WritingEvaluation {
  kind: 'writing';
  engine: EvaluationEngine;
  overall: Band;
  criteria: CriteriaScores;
  feedback: string[];
  upgrades: SentenceUpgrade[];
  mistakes: MistakeNote[];
  wordCount: number;
  warnings: string[];
}

export interface SpeakingEvaluation {
  kind: 'speaking';
  engine: EvaluationEngine;
  overall: Band;
  fluency: Band;
  lexical: Band;
  grammar: Band;
  wordCount: number;
  wordsPerMinute: number;
  typeTokenRatio: number;
  fillerCount: number;
  fillers: Record<string, number>;
  feedback: string[];
  mistakes: MistakeNote[];
  warnings: string[];
}

export type Evaluation = WritingEvaluation | SpeakingEvaluation;

export interface Submission {
  id: string;
  module: Module;
  task: TaskKind;
  prompt: string;
  response: string;
  overall: Band;
  evaluation: Evaluation;
  wordCount: number;
  createdAt: string; // ISO timestamp
}

export interface MistakeItem {
  id: string;
  category: MistakeCategory;
  original: string;
  correction: string;
  explanation: string;
  mastery: 0 | 1 | 2 | 3; // 3 = mastered
  timesSeen: number;
  lastDrilledAt: string | null;
  createdAt: string;
}

export interface AppSettings {
  engine: EngineChoice;
  apiKey: string; // stored only in this browser's localStorage
  model: string;
  strictModeDefault: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  engine: 'heuristic',
  apiKey: '',
  model: 'claude-sonnet-5-5',
  strictModeDefault: true,
};

export const BAND_STEPS: Band[] = [
  4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0,
];
