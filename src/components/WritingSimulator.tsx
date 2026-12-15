import { useEffect, useMemo, useState, type ClipboardEvent, type DragEvent } from 'react';
import { AlertTriangle, ArrowRight, Lock, Play, RotateCcw, Send, ShieldCheck } from 'lucide-react';
import { BandBadge, Button, Card, Field, ProgressBar, SectionTitle, Stat, TextArea } from './ui';
import { useApp } from '../context/AppContext';
import { evaluateWriting } from '../services/evaluator';
import { WRITING_PROMPTS, promptsForTask, randomItem, type WritingPrompt } from '../data/prompts';
import { countWords, formatBand, formatClock, newId, bandTone } from '../lib/utils';
import type { CriteriaScores, Submission, WritingEvaluation } from '../types/ielts';

type Phase = 'setup' | 'write' | 'result';
type Task = 'task1' | 'task2';

const DURATION: Record<Task, number> = { task1: 20 * 60, task2: 40 * 60 };
const MIN_WORDS: Record<Task, number> = { task1: 150, task2: 250 };
const CRITERIA_LABELS: Array<{ key: keyof CriteriaScores; label: string }> = [
  { key: 'taskResponse', label: 'Task Response / Achievement' },
  { key: 'coherence', label: 'Coherence & Cohesion' },
  { key: 'lexical', label: 'Lexical Resource' },
  { key: 'grammar', label: 'Grammatical Range & Accuracy' },
];

export function WritingSimulator() {
  const { settings, addSubmission, recordMistakes, pushToast } = useApp();

  const [phase, setPhase] = useState<Phase>('setup');
  const [task, setTask] = useState<Task>('task2');
  const [prompt, setPrompt] = useState<WritingPrompt>(() => randomItem(promptsForTask('task2')));
  const [strict, setStrict] = useState<boolean>(settings.strictModeDefault);
  const [text, setText] = useState('');
  const [remaining, setRemaining] = useState<number>(DURATION.task2);
  const [running, setRunning] = useState(false);
  const [evaluation, setEvaluation] = useState<WritingEvaluation | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [newMistakeCount, setNewMistakeCount] = useState(0);

  const wordCount = useMemo(() => countWords(text), [text]);
  const timeUp = phase === 'write' && remaining <= 0;
  const minWords = MIN_WORDS[task];
  const wordProgress = Math.min(100, (wordCount / minWords) * 100);

  // Countdown: runs only while the exam is active.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          window.clearInterval(id);
          setRunning(false);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  // Warn before leaving the page mid-exam.
  useEffect(() => {
    if (phase !== 'write') return;
    const handler = (e: BeforeUnloadEvent) => {
      if (text.trim().length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [phase, text]);

  function changeTask(next: Task) {
    setTask(next);
    setPrompt(randomItem(promptsForTask(next)));
    setRemaining(DURATION[next]);
  }

  function begin() {
    setText('');
    setRemaining(DURATION[task]);
    setPhase('write');
    setRunning(true);
  }

  function blockPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (strict) {
      e.preventDefault();
      pushToast('info', 'Exam Strict Mode: pasting is disabled. Type your response.');
    }
  }

  function blockDrop(e: DragEvent<HTMLTextAreaElement>) {
    if (strict) e.preventDefault();
  }

  async function submit() {
    if (submitting) return;
    const response = text.trim();
    if (!response) {
      pushToast('error', 'Write something before submitting.');
      return;
    }
    setRunning(false);
    setSubmitting(true);
    try {
      const outcome = await evaluateWriting({ task, prompt: prompt.prompt, response }, settings);
      const result = outcome.result;
      const submission: Submission = {
        id: newId(),
        module: 'writing',
        task,
        prompt: prompt.prompt,
        response,
        overall: result.overall,
        evaluation: result,
        wordCount: result.wordCount,
        createdAt: new Date().toISOString(),
      };
      await addSubmission(submission);
      const added = await recordMistakes(result.mistakes);
      setNewMistakeCount(added);
      setEvaluation(result);
      setFallbackNote(outcome.fallbackReason);
      setPhase('result');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Evaluation failed. Your draft is still here.');
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setPhase('setup');
    setText('');
    setEvaluation(null);
    setFallbackNote(null);
    setRemaining(DURATION[task]);
    setPrompt(randomItem(promptsForTask(task)));
  }

  // ------------------------------------------------------------------ setup
  if (phase === 'setup') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <SectionTitle eyebrow="Academic Writing" title="Exam-realistic simulator" />
        <Card>
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-sm font-semibold text-navy">Choose a task</p>
              <div className="grid grid-cols-2 gap-2">
                {(['task1', 'task2'] as Task[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => changeTask(t)}
                    aria-pressed={task === t}
                    className={`min-h-[56px] rounded-xl px-3 text-left ring-1 transition ${task === t ? 'bg-navy text-white ring-navy' : 'bg-white text-navy ring-slate-200 hover:bg-slate-50'}`}
                  >
                    <span className="block text-sm font-bold">{t === 'task1' ? 'Task 1 · Report' : 'Task 2 · Essay'}</span>
                    <span className={`block text-xs ${task === t ? 'text-slate-300' : 'text-slate-500'}`}>
                      {t === 'task1' ? '20 min · 150+ words' : '40 min · 250+ words'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-navy">Prompt</p>
                <button type="button" onClick={() => setPrompt(randomItem(promptsForTask(task)))} className="text-xs font-semibold text-slate-500 underline-offset-2 hover:underline">
                  Shuffle
                </button>
              </div>
              <p className="rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{prompt.topic}</span>
                {prompt.prompt}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {promptsForTask(task).length} prompts for this task. {WRITING_PROMPTS.length} in total.
              </p>
            </div>

            <label className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <span>
                <span className="flex items-center gap-2 text-sm font-semibold text-navy"><ShieldCheck size={16} /> Exam Strict Mode</span>
                <span className="block text-xs text-slate-500">Disables paste, drag-and-drop and spellcheck, as in the test centre.</span>
              </span>
              <input type="checkbox" className="mt-1 h-6 w-11 cursor-pointer accent-navy" checked={strict} onChange={(e) => setStrict(e.target.checked)} />
            </label>

            <Button block onClick={begin}><Play size={16} /> Start {task === 'task1' ? '20' : '40'}-minute timer</Button>
          </div>
        </Card>
      </div>
    );
  }

  // ------------------------------------------------------------------ write
  if (phase === 'write') {
    const low = remaining <= 300;
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="sticky top-[60px] z-20 -mx-4 bg-slate-50/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:ring-1 sm:ring-slate-200">
          <div className="flex items-center justify-between gap-3">
            <div className={`font-mono text-2xl font-bold tabular-nums ${low ? 'text-rose-600' : 'text-navy'}`} aria-live="polite">
              {timeUp ? 'Time up' : formatClock(remaining)}
            </div>
            <div className="text-right text-sm">
              <span className={`font-bold tabular-nums ${wordCount >= minWords ? 'text-emerald' : 'text-amber'}`}>{wordCount}</span>
              <span className="text-slate-500"> / {minWords} words</span>
            </div>
          </div>
          <div className="mt-2"><ProgressBar value={wordProgress} max={100} tone={wordCount >= minWords ? 'emerald' : 'navy'} /></div>
        </div>

        <Card>
          <p className="mb-3 text-sm leading-relaxed text-slate-700">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{prompt.topic}</span>
            {prompt.prompt}
          </p>
          <Field label="Your response" htmlFor="essay">
            <TextArea
              id="essay"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={blockPaste}
              onDrop={blockDrop}
              readOnly={timeUp}
              spellCheck={!strict}
              autoCorrect={strict ? 'off' : 'on'}
              autoCapitalize="sentences"
              placeholder="Start writing here. Separate paragraphs with a blank line."
              className="min-h-[360px] font-serif text-[17px] sm:text-lg"
            />
          </Field>
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              {strict ? <><Lock size={14} /> Strict Mode on</> : 'Strict Mode off'}
            </span>
            {timeUp && <span className="font-semibold text-rose-600">Time is up. Submit your response.</span>}
          </div>
        </Card>

        <div className="flex gap-3">
          {running && (
            <Button variant="secondary" className="flex-1" onClick={() => setRunning(false)}>Pause</Button>
          )}
          {!running && !timeUp && phase === 'write' && (
            <Button variant="secondary" className="flex-1" onClick={() => setRunning(true)}><Play size={16} /> Resume</Button>
          )}
          <Button className="flex-[2]" onClick={submit} disabled={submitting || wordCount === 0}>
            <Send size={16} /> {submitting ? 'Grading…' : 'Submit for evaluation'}
          </Button>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------------------- result
  if (!evaluation) return null;
  const tone = bandTone(evaluation.overall);
  const belowMin = evaluation.wordCount < minWords;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <SectionTitle eyebrow="Evaluation" title={task === 'task1' ? 'Task 1 report' : 'Task 2 essay'} action={<Button variant="secondary" onClick={reset}><RotateCcw size={16} /> New attempt</Button>} />

      {fallbackNote && (
        <p className="flex gap-2 rounded-xl bg-amber/10 p-3 text-sm text-slate-700"><AlertTriangle size={18} className="shrink-0 text-amber" />{fallbackNote}</p>
      )}

      <Card className={`ring-2 ${tone.ring}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Overall band</p>
            <p className={`text-5xl font-extrabold tabular-nums ${tone.text}`}>{formatBand(evaluation.overall)}</p>
            <p className="mt-1 text-xs text-slate-500">
              {evaluation.wordCount} words · engine: {evaluation.engine === 'heuristic' ? 'local analyzer' : evaluation.engine}
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:grid-cols-4">
            {CRITERIA_LABELS.map((c) => (
              <Stat key={c.key} label={c.label.split(' ')[0]} value={<BandBadge band={evaluation.criteria[c.key]} />} />
            ))}
          </div>
        </div>
        {belowMin && (
          <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Below the {minWords}-word minimum. Task Response is capped accordingly.</p>
        )}
      </Card>

      <Card>
        <SectionTitle eyebrow="Examiner feedback" title="What to fix next" />
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
          {evaluation.feedback.map((f, i) => <li key={i}>{f}</li>)}
        </ul>
      </Card>

      <Card>
        <SectionTitle
          eyebrow="Sentence Upgrade Engine"
          title="Original → Band 8.5 rewrite"
        />
        {evaluation.upgrades.length === 0 ? (
          <p className="text-sm text-slate-500">No weak sentences were flagged. Your sentence-level range looks solid for this engine.</p>
        ) : (
          <ol className="space-y-4">
            {evaluation.upgrades.map((u, i) => (
              <li key={i} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
                <p className="text-xs font-semibold text-slate-500">Original</p>
                <p className="mt-0.5 text-sm text-slate-600 line-through decoration-rose-400 decoration-2">{u.original}</p>
                <p className="mt-3 text-xs font-semibold text-emerald">Band 8.5 rewrite</p>
                <p className="mt-0.5 text-sm font-medium text-navy">{u.upgraded}</p>
                {u.explanation && <p className="mt-3 border-t border-slate-200 pt-2 text-xs text-slate-600">{u.explanation}</p>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {evaluation.mistakes.length > 0 && (
        <Card>
          <SectionTitle
            eyebrow="Mistake bank"
            title={`${evaluation.mistakes.length} error(s) found`}
            action={newMistakeCount > 0 ? <span className="rounded-lg bg-emerald/10 px-2.5 py-1 text-xs font-bold text-emerald">+{newMistakeCount} new</span> : undefined}
          />
          <ul className="space-y-3">
            {evaluation.mistakes.map((m, i) => (
              <li key={i} className="text-sm">
                <p className="text-slate-600 line-through decoration-rose-300">{m.original}</p>
                <p className="flex items-start gap-1.5 font-medium text-navy"><ArrowRight size={14} className="mt-1 shrink-0" />{m.correction}</p>
                {m.explanation && <p className="ml-5 text-xs text-slate-500">{m.explanation}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {evaluation.warnings.length > 0 && (
        <ul className="space-y-1 text-xs text-slate-500">
          {evaluation.warnings.map((w, i) => <li key={i}>• {w}</li>)}
        </ul>
      )}
    </div>
  );
}
