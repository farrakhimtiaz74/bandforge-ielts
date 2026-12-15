// Rubric-aware local analyzer. Runs fully in the browser with zero API keys.
// It is deliberately transparent: every deduction maps to a visible rule, and
// the result is labelled engine 'heuristic' so students know its limits.

import type {
  CriteriaScores,
  MistakeNote,
  SentenceUpgrade,
  SpeakingEvaluation,
  WritingEvaluation,
} from '../types/ielts';
import { countWords, roundHalf } from '../lib/utils';

// ---------------------------------------------------------------------------
// Lexicons
// ---------------------------------------------------------------------------

const LINKERS = [
  'however', 'moreover', 'furthermore', 'in addition', 'consequently', 'therefore',
  'whereas', 'although', 'nevertheless', 'on the other hand', 'in contrast',
  'for instance', 'for example', 'as a result', 'in conclusion', 'overall',
  'similarly', 'likewise', 'nonetheless', 'by contrast', 'in summary', 'ultimately',
];

const POSITION_MARKERS = [
  'i believe', 'i agree', 'i disagree', 'in my opinion', 'in my view', 'i think',
  'this essay', 'in conclusion', 'to conclude', 'overall, i', 'on balance',
];

const OVERVIEW_MARKERS = [
  'overall', 'generally', 'in general', 'broadly', 'the most striking', 'the main',
  'the chart', 'the graph', 'the table', 'the diagram', 'the figure', 'the data',
  'the bar', 'the line', 'the process', 'the stages',
];

/** Weak, high-frequency lexis mapped to academic alternatives. Multi-word first. */
const PHRASE_UPGRADES: Array<[RegExp, string, string]> = [
  [/\bvery important\b/gi, 'crucial', 'Intensifier + basic adjective replaced by a single precise academic adjective.'],
  [/\bvery big\b/gi, 'substantial', 'Intensifier + basic adjective replaced by a single precise adjective.'],
  [/\bvery good\b/gi, 'excellent', 'Intensifier + basic adjective replaced by a stronger, precise adjective.'],
  [/\ba lot of\b/gi, 'a considerable number of', 'Informal quantifier replaced with a formal academic phrase.'],
  [/\blots of\b/gi, 'numerous', 'Informal quantifier replaced with a formal academic adjective.'],
  [/\bin the other hand\b/gi, 'on the other hand', 'Fixed collocation: "on the other hand".'],
];

const WORD_UPGRADES: Array<[RegExp, string, string]> = [
  [/\bgood\b/gi, 'beneficial', '"good" is generic; "beneficial" states the specific effect.'],
  [/\bbad\b/gi, 'detrimental', '"bad" is generic; "detrimental" signals a precise negative impact.'],
  [/\bbig\b/gi, 'substantial', '"big" is vague in academic writing; "substantial" quantifies scale.'],
  [/\bimportant\b/gi, 'crucial', '"important" is overused; "crucial" marks the degree of importance.'],
  [/\bshow\b/gi, 'demonstrate', '"show" is informal in analysis; "demonstrate" implies evidence.'],
  [/\balso\b/gi, 'additionally', '"also" is weak for adding points; "additionally" signals a new argument.'],
  [/\bthings\b/gi, 'factors', '"things" is vague; "factors" names the influences being discussed.'],
  [/\bthing\b/gi, 'aspect', '"thing" is vague; "aspect" names a specific dimension.'],
  [/\bkids\b/gi, 'children', '"kids" is informal; "children" is the formal register.'],
  [/\bthink\b/gi, 'contend', '"think" is subjective; "contend" frames a claim as an argued position.'],
];

const ADVANCED_WORDS = new Set([
  'consequently', 'substantial', 'detrimental', 'mitigate', 'unprecedented', 'disparity',
  'proliferation', 'inevitably', 'feasible', 'sustainable', 'predominantly', 'considerable',
  'undermine', 'exacerbate', 'paradigm', 'multifaceted', 'prevalent', 'beneficial', 'crucial',
  'notably', 'arguably', 'subsequently', 'fluctuate', 'surge', 'plummet', 'marginally',
  'considerably', 'significantly', 'remarkably', 'demonstrate', 'contend', 'facilitate',
  'implications', 'ramifications', 'equitable', 'constraints', 'incentive', 'innovation',
]);

const WEAK_WORDS = new Set([
  'good', 'bad', 'big', 'nice', 'thing', 'things', 'very', 'really', 'a lot', 'lots',
  'stuff', 'kids', 'get', 'got', 'important', 'show', 'think',
]);

interface GrammarRule {
  pattern: RegExp;
  category: MistakeNote['category'];
  replace: string;
  explanation: string;
}

const GRAMMAR_RULES: GrammarRule[] = [
  { pattern: /\b(people|children|many|several|police|women|men) is\b/gi, category: 'grammar', replace: '$1 are', explanation: 'Plural subjects take plural verbs.' },
  { pattern: /\bmore better\b/gi, category: 'grammar', replace: 'better', explanation: '"Better" is already comparative; "more" is redundant.' },
  { pattern: /\b(informations|advices|researchs|knowledges|furnitures|equipments)\b/gi, category: 'grammar', replace: '$1', explanation: 'Uncountable nouns have no plural. Use "information", "advice", "research", "knowledge", "furniture" or "equipment".' },
  { pattern: /\ba (information|advice|evidence|research|knowledge|furniture|equipment)\b/gi, category: 'grammar', replace: '$1', explanation: 'Uncountable nouns cannot take "a".' },
  { pattern: /\bis depend\b/gi, category: 'grammar', replace: 'depends', explanation: 'Use "depends on" or "it depends".' },
  { pattern: /\bin the other hand\b/gi, category: 'coherence', replace: 'on the other hand', explanation: 'The fixed phrase is "on the other hand".' },
  { pattern: /\baccording to me\b/gi, category: 'vocabulary', replace: 'in my view', explanation: '"In my view" is the standard academic opinion marker.' },
  { pattern: /\b(has|have) went\b/gi, category: 'grammar', replace: '$1 gone', explanation: 'Past participle of "go" is "gone".' },
  { pattern: /\bcomparing to\b/gi, category: 'grammar', replace: 'compared with', explanation: 'Use "compared with" or "compared to" for a contrast.' },
  { pattern: /\bdiscuss about\b/gi, category: 'grammar', replace: 'discuss', explanation: '"Discuss" takes no preposition.' },
  { pattern: /\b(dont|doesnt|cant|wont|isnt|arent)\b/gi, category: 'grammar', replace: '$1', explanation: 'Contractions need apostrophes in formal writing, or use the full negative form.' },
  { pattern: /\b(the the|a a|and and|of of|to to)\b/gi, category: 'grammar', replace: '$1', explanation: 'Duplicated word. Remove one occurrence.' },
  { pattern: /\bi (think|believe|am|have|feel|will|can)\b/g, category: 'grammar', replace: '$1', explanation: 'The pronoun "I" must be capitalised.' },
];

const FILLERS: Array<[string, RegExp]> = [
  ['um', /\bum+\b/gi],
  ['uh', /\buh+\b/gi],
  ['erm', /\berm+\b/gi],
  ['like', /\blike\b/gi],
  ['basically', /\bbasically\b/gi],
  ['actually', /\bactually\b/gi],
  ['you know', /\byou know\b/gi],
  ['i mean', /\bi mean\b/gi],
  ['kind of', /\bkind of\b/gi],
  ['sort of', /\bsort of\b/gi],
];

const SUBORDINATORS = /\b(although|whereas|which|who|because|if|while|unless|since|whenever|provided|despite)\b/gi;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

function countMatches(text: string, pattern: RegExp): number {
  const m = text.match(pattern);
  return m ? m.length : 0;
}

function clamp(value: number, min = 1, max = 9): number {
  return Math.min(max, Math.max(min, value));
}

function preserveCase(source: string, replacement: string): string {
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/** Applies lexical upgrades to a sentence and returns the rewrite plus the reasons used. */
export function upgradeSentence(sentence: string): { upgraded: string; reasons: string[] } {
  let upgraded = sentence;
  const reasons: string[] = [];

  for (const [pattern, replacement, reason] of PHRASE_UPGRADES) {
    if (pattern.test(upgraded)) {
      upgraded = upgraded.replace(pattern, (match) => preserveCase(match, replacement));
      reasons.push(reason);
    }
    pattern.lastIndex = 0;
  }
  for (const [pattern, replacement, reason] of WORD_UPGRADES) {
    if (pattern.test(upgraded)) {
      upgraded = upgraded.replace(pattern, (match) => preserveCase(match, replacement));
      reasons.push(reason);
    }
    pattern.lastIndex = 0;
  }

  return { upgraded, reasons: Array.from(new Set(reasons)) };
}

function findGrammarIssues(sentences: string[]): MistakeNote[] {
  const notes: MistakeNote[] = [];
  for (const sentence of sentences) {
    for (const rule of GRAMMAR_RULES) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(sentence)) {
        rule.pattern.lastIndex = 0;
        const correction = sentence.replace(rule.pattern, rule.replace);
        if (correction !== sentence) {
          notes.push({
            category: rule.category,
            original: sentence,
            correction,
            explanation: rule.explanation,
          });
        }
      }
      rule.pattern.lastIndex = 0;
    }
  }
  return dedupeNotes(notes);
}

function dedupeNotes(notes: MistakeNote[]): MistakeNote[] {
  const seen = new Set<string>();
  return notes.filter((n) => {
    const key = `${n.original}::${n.correction}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export function analyzeWriting(text: string, task: 'task1' | 'task2'): WritingEvaluation {
  const warnings: string[] = [];
  const feedback: string[] = [];
  const wordCount = countWords(text);
  const minWords = task === 'task1' ? 150 : 250;
  const lower = text.toLowerCase();
  const sentences = splitSentences(text);
  const paragraphs = splitParagraphs(text);

  if (wordCount === 0) {
    warnings.push('No text was submitted.');
  }

  // --- Task Response / Achievement -----------------------------------------
  let tr = 6.0;
  if (wordCount < minWords) {
    const shortfall = (minWords - wordCount) / minWords;
    tr -= Math.min(3, shortfall * 4);
    feedback.push(
      `Length: ${wordCount} words is below the ${minWords}-word minimum. Under-length responses are capped on Task Response.`,
    );
  } else if (wordCount >= minWords * 1.15) {
    tr += 0.5;
  }

  if (task === 'task2') {
    const hasPosition = POSITION_MARKERS.some((m) => lower.includes(m));
    if (!hasPosition) {
      tr -= 1;
      feedback.push('Position: state your opinion explicitly (e.g. "In my view…" or "I agree that…").');
    }
  } else {
    const hasOverview = OVERVIEW_MARKERS.some((m) => lower.includes(m));
    if (!hasOverview) {
      tr -= 1;
      feedback.push('Overview: include a clear overview sentence summarising the main trend before the detail.');
    }
    const hasNumbers = /\d/.test(text);
    if (!hasNumbers) {
      tr -= 0.5;
      feedback.push('Data: quote specific figures, percentages or comparative points from the chart.');
    }
  }

  // --- Coherence & Cohesion ------------------------------------------------
  let cc = 6.0;
  if (paragraphs.length <= 1) {
    cc -= 2;
    feedback.push('Paragraphing: split your answer into logical paragraphs (introduction, body, conclusion).');
  } else if (task === 'task2' && paragraphs.length >= 4) {
    cc += 0.5;
  }

  const linkerHits = LINKERS.filter((l) => new RegExp(`\\b${l}\\b`, 'i').test(text));
  const linkerTotal = LINKERS.reduce((sum, l) => sum + countMatches(text, new RegExp(`\\b${l}\\b`, 'gi')), 0);
  const linkersPer100 = wordCount > 0 ? (linkerTotal / wordCount) * 100 : 0;
  if (linkerHits.length === 0) {
    cc -= 1.5;
    feedback.push('Cohesion: no linking devices detected. Use a range of connectors such as "however", "consequently" or "in contrast".');
  } else if (linkersPer100 > 3.5) {
    cc -= 0.5;
    feedback.push('Cohesion: connectors are overused and sound mechanical. Vary your signposting.');
  } else if (linkerHits.length >= 4) {
    cc += 0.5;
  }

  // --- Lexical Resource ----------------------------------------------------
  let lr = 6.0;
  const tokens = lower.match(/[a-z']+/g) ?? [];
  const sampleTokens = tokens.slice(0, 200);
  const ttr = sampleTokens.length > 0 ? new Set(sampleTokens).size / sampleTokens.length : 0;
  if (sampleTokens.length >= 50) {
    if (ttr > 0.6) lr += 1;
    else if (ttr >= 0.5) lr += 0.5;
    else if (ttr < 0.4) {
      lr -= 1;
      feedback.push('Vocabulary range: you repeat the same words often. Use synonyms and precise nouns.');
    }
  }

  const weakHits = tokens.filter((t) => WEAK_WORDS.has(t)).length;
  const weakPer100 = tokens.length > 0 ? (weakHits / tokens.length) * 100 : 0;
  if (weakPer100 > 2) {
    lr -= 1;
    feedback.push('Register: generic words such as "good", "big", "thing" or "very" appear frequently. Replace them with precise academic vocabulary.');
  } else if (weakPer100 > 1) {
    lr -= 0.5;
  }

  const advancedHits = tokens.filter((t) => ADVANCED_WORDS.has(t)).length;
  const advancedPer100 = tokens.length > 0 ? (advancedHits / tokens.length) * 100 : 0;
  if (advancedPer100 >= 2) lr += 1;
  else if (advancedPer100 >= 1) lr += 0.5;

  // --- Grammatical Range & Accuracy ---------------------------------------
  const mistakes = findGrammarIssues(sentences);
  let gra = 6.5;
  const errorRate = sentences.length > 0 ? mistakes.length / sentences.length : 0;
  gra -= Math.min(4, mistakes.length * 0.6);
  if (errorRate > 0.25) {
    feedback.push('Accuracy: a high proportion of sentences contain errors. Re-read each sentence for agreement and articles.');
  }

  const avgLength = sentences.length > 0 ? wordCount / sentences.length : 0;
  if (avgLength >= 12 && avgLength <= 24) gra += 0.5;
  else if (avgLength > 0 && avgLength < 8) {
    gra -= 0.5;
    feedback.push('Sentence variety: most sentences are very short. Combine ideas with relative clauses and subordination.');
  }

  const subordinate = countMatches(text, SUBORDINATORS);
  const subPerSentence = sentences.length > 0 ? subordinate / sentences.length : 0;
  if (subPerSentence >= 0.5) gra += 0.5;
  else if (subPerSentence < 0.2) {
    feedback.push('Complexity: add more complex structures (e.g. "Although…", "which…", "whereas…") to show grammatical range.');
  }

  const criteria: CriteriaScores = {
    taskResponse: roundHalf(clamp(tr)),
    coherence: roundHalf(clamp(cc)),
    lexical: roundHalf(clamp(lr)),
    grammar: roundHalf(clamp(gra)),
  };
  const overall = roundHalf(
    (criteria.taskResponse + criteria.coherence + criteria.lexical + criteria.grammar) / 4,
  );

  // --- Sentence Upgrade Engine --------------------------------------------
  const candidates = sentences
    .map((s) => {
      const { upgraded, reasons } = upgradeSentence(s);
      const weakCount = reasons.length;
      const shortPenalty = countWords(s) < 7 ? 1 : 0;
      return { sentence: s, upgraded, reasons, score: weakCount * 2 + shortPenalty };
    })
    .filter((c) => c.upgraded !== c.sentence && c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const upgrades: SentenceUpgrade[] = candidates.map((c) => ({
    original: c.sentence,
    upgraded: c.upgraded,
    explanation: c.reasons.join(' ') || 'Replace the generic wording with a more precise academic expression.',
  }));

  if (upgrades.length < 3) {
    warnings.push(
      `Only ${upgrades.length} sentence(s) matched the local rewrite rules. Switch to an AI engine in Settings for full sentence-level rewrites.`,
    );
  }

  if (mistakes.length === 0 && wordCount >= minWords) {
    feedback.push('No rule-based grammar errors were detected. The local analyzer cannot judge subtle accuracy, so check with an AI engine for Band 8+ calibration.');
  }

  warnings.push('Heuristic engine: scores are estimates from transparent rules, not a certified examiner judgement.');

  return {
    kind: 'writing',
    engine: 'heuristic',
    overall,
    criteria,
    feedback: feedback.slice(0, 8),
    upgrades,
    mistakes: mistakes.slice(0, 12),
    wordCount,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Speaking
// ---------------------------------------------------------------------------

export function analyzeSpeaking(transcript: string, durationSeconds: number): SpeakingEvaluation {
  const warnings: string[] = [];
  const feedback: string[] = [];
  const wordCount = countWords(transcript);
  const lower = transcript.toLowerCase();
  const tokens = lower.match(/[a-z']+/g) ?? [];
  const minutes = Math.max(durationSeconds, 1) / 60;
  const wordsPerMinute = wordCount / minutes;
  const ttr = tokens.length > 0 ? new Set(tokens).size / tokens.length : 0;

  const fillers: Record<string, number> = {};
  let fillerCount = 0;
  for (const [label, pattern] of FILLERS) {
    const n = countMatches(lower, pattern);
    if (n > 0) {
      fillers[label] = n;
      fillerCount += n;
    }
  }
  const fillerPer100 = wordCount > 0 ? (fillerCount / wordCount) * 100 : 0;

  // Fluency & Coherence
  let fluency = 6.0;
  if (wordsPerMinute >= 110 && wordsPerMinute <= 170) fluency += 0.5;
  else if (wordsPerMinute < 80) {
    fluency -= 1;
    feedback.push(`Pace: about ${Math.round(wordsPerMinute)} words per minute. Aim for a steadier flow with fewer long pauses.`);
  }
  if (fillerPer100 > 5) {
    fluency -= 1.5;
    feedback.push(`Fillers: ${fillerCount} filler words detected (${fillerPer100.toFixed(1)} per 100 words). Pause silently instead of using "um", "like" or "basically".`);
  } else if (fillerPer100 > 3) {
    fluency -= 0.5;
    feedback.push(`Fillers: ${fillerCount} filler words detected. Reduce them by planning the next phrase while speaking.`);
  }

  // Lexical Resource
  let lexical = 6.0;
  if (tokens.length >= 40) {
    if (ttr > 0.55) lexical += 0.5;
    else if (ttr < 0.4) {
      lexical -= 1;
      feedback.push('Vocabulary: answers rely on a narrow set of words. Add topic-specific collocations and paraphrases.');
    }
  }
  const advanced = tokens.filter((t) => ADVANCED_WORDS.has(t)).length;
  if (advanced >= 3) lexical += 0.5;
  const weakHits = tokens.filter((t) => WEAK_WORDS.has(t)).length;
  if (tokens.length > 0 && (weakHits / tokens.length) * 100 > 3) {
    lexical -= 0.5;
    feedback.push('Precision: generic words such as "good", "thing" and "very" dominate. Swap them for specific descriptors.');
  }

  // Grammar (proxy: sentence complexity and rule-based errors)
  const sentences = splitSentences(transcript);
  const mistakes = findGrammarIssues(sentences);
  let grammar = 6.0;
  grammar -= Math.min(3, mistakes.length * 0.5);
  const subordinate = countMatches(transcript, SUBORDINATORS);
  if (sentences.length > 0 && subordinate / sentences.length >= 0.4) grammar += 0.5;
  if (sentences.length > 0 && subordinate / sentences.length < 0.15) {
    feedback.push('Grammar range: include conditionals and subordinate clauses to reach higher bands.');
  }

  // Filler-based mistake notes: show the sentence with the filler removed.
  const fillerMistakes: MistakeNote[] = [];
  for (const sentence of sentences) {
    const hasFiller = FILLERS.some(([, p]) => {
      p.lastIndex = 0;
      const hit = p.test(sentence);
      p.lastIndex = 0;
      return hit;
    });
    if (hasFiller && fillerMistakes.length < 3) {
      let correction = sentence;
      for (const [, p] of FILLERS) correction = correction.replace(p, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1');
      correction = correction.trim();
      if (correction && correction !== sentence) {
        fillerMistakes.push({
          category: 'speaking',
          original: sentence,
          correction,
          explanation: 'Remove filler words. A short silent pause sounds more controlled than a filler.',
        });
      }
    }
  }

  const clampSpeech = (v: number) => roundHalf(clamp(v));
  const fluencyBand = clampSpeech(fluency);
  const lexicalBand = clampSpeech(lexical);
  const grammarBand = clampSpeech(grammar);
  const overall = roundHalf((fluencyBand + lexicalBand + grammarBand) / 3);

  if (wordCount < 25) {
    warnings.push('Very short response. Examiners expect fuller answers; extend your reasoning with an example.');
  }
  warnings.push('Pronunciation is not assessed by the local analyzer. Record yourself to review it.');
  warnings.push('Heuristic engine: estimates from transparent rules, not a certified examiner judgement.');

  return {
    kind: 'speaking',
    engine: 'heuristic',
    overall,
    fluency: fluencyBand,
    lexical: lexicalBand,
    grammar: grammarBand,
    wordCount,
    wordsPerMinute: Math.round(wordsPerMinute),
    typeTokenRatio: Math.round(ttr * 100) / 100,
    fillerCount,
    fillers,
    feedback: feedback.slice(0, 6),
    mistakes: [...mistakes, ...fillerMistakes].slice(0, 6),
    warnings,
  };
}
