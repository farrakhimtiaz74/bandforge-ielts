// Modular evaluation service.
// Routes a submission to the engine chosen in Settings:
//   heuristic  – local rubric analyzer (default, zero keys)
//   anthropic  – browser-direct call to the Anthropic Messages API (user key)
//   openai     – browser-direct call to the OpenAI Chat Completions API (user key)
//   edge       – Supabase Edge Function proxy (/functions/v1/evaluate-ielts)
// Any AI failure (network, bad JSON, schema mismatch) falls back to the heuristic
// engine and records a warning, so grading never silently breaks.

import type {
  AppSettings,
  CriteriaScores,
  EvaluationEngine,
  MistakeNote,
  SentenceUpgrade,
  SpeakingEvaluation,
  WritingEvaluation,
} from '../types/ielts';
import { analyzeSpeaking, analyzeWriting } from './heuristics';
import { roundHalf, countWords } from '../lib/utils';
import { supabaseAnonKey, supabaseUrl } from '../lib/supabase';

export interface WritingRequest {
  task: 'task1' | 'task2';
  prompt: string;
  response: string;
}

export interface SpeakingRequest {
  part: 'part1' | 'part2' | 'part3';
  questions: string[];
  transcript: string;
  durationSeconds: number;
}

export interface EvaluationOutcome<T> {
  result: T;
  /** Engine that actually produced the result (may differ from the requested one after fallback). */
  engineUsed: EvaluationEngine;
  fallbackReason: string | null;
}

// ---------------------------------------------------------------------------
// Prompt construction (shared by every AI engine)
// ---------------------------------------------------------------------------

const WRITING_SYSTEM = `You are a certified IELTS Academic Writing examiner. Grade strictly against the public IELTS band descriptors (0–9, half bands allowed). Do not inflate scores: a Band 9 requires near-native precision with no noticeable errors; most strong candidates land between 6.5 and 7.5.

Score four criteria:
- taskResponse: Task Achievement for Task 1 (overview, key features, data accuracy) or Task Response for Task 2 (clear position, fully developed ideas, relevant examples).
- coherence: logical organisation, paragraphing, cohesion devices used naturally.
- lexical: range, precision, collocation, spelling, word-form accuracy.
- grammar: range of structures and accuracy, punctuation.

Under-length responses (below 150 words for Task 1, 250 for Task 2) must be capped on taskResponse.

Return ONLY valid JSON, no prose, matching exactly:
{
  "criteria": {"taskResponse": number, "coherence": number, "lexical": number, "grammar": number},
  "overall": number,
  "feedback": ["string", ...],            // 3-6 specific, actionable points
  "upgrades": [{"original": "exact sentence from the essay", "upgraded": "Band 8.5 rewrite", "explanation": "brief grammatical or lexical reason"}],  // exactly up to 3, sentences copied verbatim
  "mistakes": [{"category": "grammar|vocabulary|coherence", "original": "exact sentence", "correction": "corrected sentence", "explanation": "short rule"}]  // up to 8
}
"overall" must equal the mean of the four criteria rounded to the nearest 0.5.`;

const SPEAKING_SYSTEM = `You are a certified IELTS Speaking examiner. Grade strictly against the public IELTS Speaking band descriptors (0–9, half bands). You are given a transcript produced by speech recognition, so ignore obvious recognition artefacts and do not penalise pronunciation (you cannot hear audio).

Score three criteria: fluency (Fluency and Coherence), lexical (Lexical Resource), grammar (Grammatical Range and Accuracy).

Return ONLY valid JSON, no prose, matching exactly:
{
  "fluency": number, "lexical": number, "grammar": number,
  "overall": number,                       // mean of the three, rounded to nearest 0.5
  "feedback": ["string", ...],             // 3-5 specific points
  "mistakes": [{"category": "grammar|vocabulary|speaking", "original": "exact sentence from transcript", "correction": "corrected sentence", "explanation": "short rule"}]  // up to 5
}`;

export function buildWritingPrompt(req: WritingRequest): { system: string; user: string } {
  const label = req.task === 'task1' ? 'Task 1 (Academic report)' : 'Task 2 (Essay)';
  return {
    system: WRITING_SYSTEM,
    user: `Question type: IELTS Academic Writing ${label}\n\nQUESTION:\n${req.prompt}\n\nCANDIDATE RESPONSE (${countWords(req.response)} words):\n<<<\n${req.response}\n>>>\n\nReturn the JSON object now.`,
  };
}

export function buildSpeakingPrompt(req: SpeakingRequest): { system: string; user: string } {
  return {
    system: SPEAKING_SYSTEM,
    user: `IELTS Speaking ${req.part.replace('part', 'Part ')}. Duration: ${Math.round(req.durationSeconds)} seconds.\n\nQUESTIONS ASKED:\n${req.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n\nCANDIDATE TRANSCRIPT:\n<<<\n${req.transcript}\n>>>\n\nReturn the JSON object now.`,
  };
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

async function callAnthropic(apiKey: string, model: string, prompt: { system: string; user: string }): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}`);
  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  return (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
}

async function callOpenAI(apiKey: string, model: string, prompt: { system: string; user: string }): Promise<string> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI returned HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? '';
}

async function callEdgeFunction(model: string, prompt: { system: string; user: string }): Promise<string> {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase is not configured for the Edge Function engine');
  }
  const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/evaluate-ielts`, {
    method: 'POST',
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model, system: prompt.system, user: prompt.user }),
  });
  if (!res.ok) throw new Error(`Edge function returned HTTP ${res.status}`);
  const data = (await res.json()) as { text?: string; error?: string };
  if (data.error) throw new Error(data.error);
  return data.text ?? '';
}

async function runModel(settings: AppSettings, prompt: { system: string; user: string }): Promise<string> {
  switch (settings.engine) {
    case 'anthropic':
      if (!settings.apiKey.trim()) throw new Error('No Anthropic API key saved in Settings');
      return callAnthropic(settings.apiKey.trim(), settings.model || 'claude-sonnet-5-5', prompt);
    case 'openai':
      if (!settings.apiKey.trim()) throw new Error('No OpenAI API key saved in Settings');
      return callOpenAI(settings.apiKey.trim(), settings.model || 'gpt-4.1-mini', prompt);
    case 'edge':
      return callEdgeFunction(settings.model || 'claude-sonnet-5-5', prompt);
    default:
      throw new Error('Heuristic engine does not call a model');
  }
}

// ---------------------------------------------------------------------------
// Parsing and validation of AI output
// ---------------------------------------------------------------------------

function extractJson(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(raw.slice(start, end + 1));
}

function asBand(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error('Non-numeric band score');
  return roundHalf(n);
}

function asStringArray(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, max);
}

function asMistakes(value: unknown, max: number): MistakeNote[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(['grammar', 'vocabulary', 'coherence', 'speaking']);
  const out: MistakeNote[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const category = typeof r.category === 'string' && allowed.has(r.category) ? r.category : 'grammar';
    const original = typeof r.original === 'string' ? r.original.trim() : '';
    const correction = typeof r.correction === 'string' ? r.correction.trim() : '';
    if (!original || !correction || original === correction) continue;
    out.push({
      category: category as MistakeNote['category'],
      original,
      correction,
      explanation: typeof r.explanation === 'string' ? r.explanation.trim() : '',
    });
    if (out.length >= max) break;
  }
  return out;
}

function asUpgrades(value: unknown, max: number): SentenceUpgrade[] {
  if (!Array.isArray(value)) return [];
  const out: SentenceUpgrade[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const original = typeof r.original === 'string' ? r.original.trim() : '';
    const upgraded = typeof r.upgraded === 'string' ? r.upgraded.trim() : '';
    if (!original || !upgraded) continue;
    out.push({
      original,
      upgraded,
      explanation: typeof r.explanation === 'string' ? r.explanation.trim() : '',
    });
    if (out.length >= max) break;
  }
  return out;
}

function parseWritingAi(raw: string, wordCount: number, engine: EvaluationEngine): WritingEvaluation {
  const data = extractJson(raw) as Record<string, unknown>;
  const c = (data.criteria ?? {}) as Record<string, unknown>;
  const criteria: CriteriaScores = {
    taskResponse: asBand(c.taskResponse),
    coherence: asBand(c.coherence),
    lexical: asBand(c.lexical),
    grammar: asBand(c.grammar),
  };
  const mean = (criteria.taskResponse + criteria.coherence + criteria.lexical + criteria.grammar) / 4;
  const feedback = asStringArray(data.feedback, 6);
  if (feedback.length === 0) throw new Error('Model returned no feedback');
  return {
    kind: 'writing',
    engine,
    overall: roundHalf(mean),
    criteria,
    feedback,
    upgrades: asUpgrades(data.upgrades, 3),
    mistakes: asMistakes(data.mistakes, 8),
    wordCount,
    warnings:
      engine === 'anthropic' || engine === 'openai' || engine === 'edge'
        ? ['AI-assisted estimate. Use it as calibrated practice feedback; official IELTS results come from IELTS test centres.']
        : [],
  };
}

function parseSpeakingAi(raw: string, req: SpeakingRequest, engine: EvaluationEngine): SpeakingEvaluation {
  const data = extractJson(raw) as Record<string, unknown>;
  const fluency = asBand(data.fluency);
  const lexical = asBand(data.lexical);
  const grammar = asBand(data.grammar);
  const words = countWords(req.transcript);
  const minutes = Math.max(req.durationSeconds, 1) / 60;
  const feedback = asStringArray(data.feedback, 5);
  if (feedback.length === 0) throw new Error('Model returned no feedback');
  const heuristic = analyzeSpeaking(req.transcript, req.durationSeconds);
  return {
    kind: 'speaking',
    engine,
    overall: roundHalf((fluency + lexical + grammar) / 3),
    fluency,
    lexical,
    grammar,
    wordCount: words,
    wordsPerMinute: Math.round(words / minutes),
    typeTokenRatio: heuristic.typeTokenRatio,
    fillerCount: heuristic.fillerCount,
    fillers: heuristic.fillers,
    feedback,
    mistakes: asMistakes(data.mistakes, 5),
    warnings: ['AI-assisted estimate. Pronunciation was not assessed.'],
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function aiAvailable(settings: AppSettings): boolean {
  if (settings.engine === 'anthropic' || settings.engine === 'openai') {
    return settings.apiKey.trim().length > 0;
  }
  if (settings.engine === 'edge') return Boolean(supabaseUrl && supabaseAnonKey);
  return false;
}

export async function evaluateWriting(
  req: WritingRequest,
  settings: AppSettings,
): Promise<EvaluationOutcome<WritingEvaluation>> {
  if (!aiAvailable(settings)) {
    const reason = settings.engine === 'heuristic' ? null : 'Engine not configured; used the local analyzer instead.';
    return { result: analyzeWriting(req.response, req.task), engineUsed: 'heuristic', fallbackReason: reason };
  }
  try {
    const raw = await runModel(settings, buildWritingPrompt(req));
    const result = parseWritingAi(raw, countWords(req.response), settings.engine);
    return { result, engineUsed: settings.engine, fallbackReason: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return {
      result: analyzeWriting(req.response, req.task),
      engineUsed: 'heuristic',
      fallbackReason: `AI engine failed (${message}). Used the local analyzer.`,
    };
  }
}

export async function evaluateSpeaking(
  req: SpeakingRequest,
  settings: AppSettings,
): Promise<EvaluationOutcome<SpeakingEvaluation>> {
  if (!aiAvailable(settings)) {
    const reason = settings.engine === 'heuristic' ? null : 'Engine not configured; used the local analyzer instead.';
    return { result: analyzeSpeaking(req.transcript, req.durationSeconds), engineUsed: 'heuristic', fallbackReason: reason };
  }
  try {
    const raw = await runModel(settings, buildSpeakingPrompt(req));
    const result = parseSpeakingAi(raw, req, settings.engine);
    return { result, engineUsed: settings.engine, fallbackReason: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return {
      result: analyzeSpeaking(req.transcript, req.durationSeconds),
      engineUsed: 'heuristic',
      fallbackReason: `AI engine failed (${message}). Used the local analyzer.`,
    };
  }
}
