import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Dumbbell, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { Button, Card, EmptyState, ProgressBar, SectionTitle, Stat, TextInput } from './ui';
import { useApp } from '../context/AppContext';
import type { MistakeCategory, MistakeItem } from '../types/ielts';
import { formatClock, tokenSimilarity } from '../lib/utils';

const DRILL_SECONDS = 5 * 60;
const DRILL_SIZE = 5;
const PASS_THRESHOLD = 0.85;

const CATEGORY_LABEL: Record<MistakeCategory, string> = {
  grammar: 'Grammar',
  vocabulary: 'Vocabulary',
  coherence: 'Coherence',
  speaking: 'Speaking',
};

interface DrillResult {
  id: string;
  correct: boolean;
}

/** Weakness-first ordering: lowest mastery, then the item drilled longest ago. */
function selectDrillSet(items: MistakeItem[]): MistakeItem[] {
  return items
    .filter((m) => m.mastery < 3)
    .sort((a, b) => {
      if (a.mastery !== b.mastery) return a.mastery - b.mastery;
      const at = a.lastDrilledAt ? new Date(a.lastDrilledAt).getTime() : 0;
      const bt = b.lastDrilledAt ? new Date(b.lastDrilledAt).getTime() : 0;
      return at - bt;
    })
    .slice(0, DRILL_SIZE);
}

export function MistakeBank() {
  const { mistakes, updateMistake, deleteMistake, pushToast } = useApp();
  const [mode, setMode] = useState<'list' | 'drill' | 'done'>('list');
  const [queue, setQueue] = useState<MistakeItem[]>([]);
  const [position, setPosition] = useState(0);
  const [answer, setAnswer] = useState('');
  const [checked, setChecked] = useState<null | { correct: boolean; score: number }>(null);
  const [remaining, setRemaining] = useState(DRILL_SECONDS);
  const [results, setResults] = useState<DrillResult[]>([]);
  const [filter, setFilter] = useState<MistakeCategory | 'all'>('all');

  const open = mistakes.filter((m) => m.mastery < 3).length;
  const mastered = mistakes.length - open;
  const counts = useMemo(() => {
    const base: Record<MistakeCategory, number> = { grammar: 0, vocabulary: 0, coherence: 0, speaking: 0 };
    mistakes.forEach((m) => {
      base[m.category] += 1;
    });
    return base;
  }, [mistakes]);

  const visible = filter === 'all' ? mistakes : mistakes.filter((m) => m.category === filter);

  // Drill clock
  useEffect(() => {
    if (mode !== 'drill') return;
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          window.clearInterval(id);
          setMode('done');
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  function startDrill() {
    const set = selectDrillSet(mistakes);
    if (set.length === 0) {
      pushToast('info', 'No open mistakes. Complete a writing or speaking session to add some.');
      return;
    }
    setQueue(set);
    setPosition(0);
    setAnswer('');
    setChecked(null);
    setResults([]);
    setRemaining(DRILL_SECONDS);
    setMode('drill');
  }

  async function check(e?: FormEvent) {
    e?.preventDefault();
    const item = queue[position];
    if (!item || checked) return;
    const score = tokenSimilarity(answer, item.correction);
    const correct = score >= PASS_THRESHOLD;
    setChecked({ correct, score });
    setResults((r) => [...r, { id: item.id, correct }]);
    const updated: MistakeItem = {
      ...item,
      mastery: correct ? (Math.min(3, item.mastery + 1) as MistakeItem['mastery']) : (Math.max(0, item.mastery - 1) as MistakeItem['mastery']),
      timesSeen: item.timesSeen + 1,
      lastDrilledAt: new Date().toISOString(),
    };
    try {
      await updateMistake(updated);
      setQueue((q) => q.map((x) => (x.id === item.id ? updated : x)));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save drill progress.');
    }
  }

  function next() {
    if (position + 1 >= queue.length) {
      setMode('done');
      return;
    }
    setPosition(position + 1);
    setAnswer('');
    setChecked(null);
  }

  async function remove(id: string) {
    try {
      await deleteMistake(id);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not delete.');
    }
  }

  // ------------------------------------------------------------- drill view
  if (mode === 'drill') {
    const item = queue[position];
    const low = remaining <= 60;
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Drill {position + 1} of {queue.length}</p>
          <span className={`font-mono text-xl font-bold tabular-nums ${low ? 'text-rose-600' : 'text-navy'}`}>{formatClock(remaining)}</span>
        </div>
        <ProgressBar value={position + (checked ? 1 : 0)} max={queue.length} />

        {item && (
          <Card>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{CATEGORY_LABEL[item.category]} · Rewrite the sentence correctly</p>
            <p className="mt-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 line-through decoration-rose-400">{item.original}</p>

            <form onSubmit={check} className="mt-4 space-y-3">
              <label htmlFor="drill-answer" className="block text-sm font-semibold text-navy">Your corrected version</label>
              <TextInput
                id="drill-answer"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                disabled={checked !== null}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="Type the corrected sentence…"
              />
              {checked === null ? (
                <Button type="submit" block disabled={answer.trim().length === 0}>Check answer</Button>
              ) : (
                <div className={`rounded-xl p-3 text-sm ${checked.correct ? 'bg-emerald/10 text-emerald' : 'bg-amber/10 text-slate-800'}`}>
                  <p className="flex items-center gap-2 font-semibold">
                    {checked.correct ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
                    {checked.correct ? 'Correct' : 'Close, but check the correction below'} · match {Math.round(checked.score * 100)}%
                  </p>
                  <p className="mt-2 font-medium text-navy">{item.correction}</p>
                  {item.explanation && <p className="mt-1 text-xs text-slate-600">{item.explanation}</p>}
                </div>
              )}
            </form>
          </Card>
        )}

        {checked !== null && (
          <Button block onClick={next}>
            {position + 1 >= queue.length ? 'See results' : <>Next <ArrowRight size={16} /></>}
          </Button>
        )}
        <Button variant="ghost" block onClick={() => setMode('list')}>End drill early</Button>
      </div>
    );
  }

  if (mode === 'done') {
    const correct = results.filter((r) => r.correct).length;
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SectionTitle eyebrow="Drill complete" title={`${correct} of ${results.length} correct`} />
        <Card>
          <p className="text-sm text-slate-600">
            {remaining === 0 ? 'Time is up. ' : ''}Mastered items move toward Level 3 and drop out of the rotation. Missed items return sooner.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Stat label="Attempted" value={results.length} />
            <Stat label="Accuracy" value={results.length ? `${Math.round((correct / results.length) * 100)}%` : '—'} />
          </div>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={() => setMode('list')}>Back to bank</Button>
          <Button onClick={startDrill}><RotateCcw size={16} /> Another drill</Button>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------- list view
  return (
    <div className="space-y-5">
      <SectionTitle eyebrow="Weakness-first" title="Mistake bank" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open" value={open} sub="Needs practice" />
        <Stat label="Mastered" value={mastered} sub="Level 3" />
        <Stat label="Grammar" value={counts.grammar} />
        <Stat label="Vocabulary" value={counts.vocabulary + counts.coherence + counts.speaking} sub="Vocab, coherence, speaking" />
      </div>

      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-navy">5-minute drill</p>
          <p className="text-sm text-slate-500">Up to {DRILL_SIZE} of your weakest items, timed.</p>
        </div>
        <Button onClick={startDrill} disabled={open === 0}><Dumbbell size={16} /> Start drill</Button>
      </Card>

      <div role="tablist" aria-label="Filter by category" className="flex gap-2 overflow-x-auto pb-1">
        {(['all', 'grammar', 'vocabulary', 'coherence', 'speaking'] as const).map((c) => (
          <button
            key={c}
            role="tab"
            aria-selected={filter === c}
            onClick={() => setFilter(c)}
            className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold ring-1 ${filter === c ? 'bg-navy text-white ring-navy' : 'bg-white text-slate-600 ring-slate-200'}`}
          >
            {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>

      {mistakes.length === 0 ? (
        <EmptyState title="Your mistake bank is empty" body="Submit a writing task or speaking session. Each error is logged here with a corrected version and a drill." />
      ) : (
        <ul className="space-y-3">
          {visible.map((m) => (
            <li key={m.id}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {CATEGORY_LABEL[m.category]} · seen {m.timesSeen}×
                    </p>
                    <p className="mt-1 text-sm text-slate-600 line-through decoration-rose-300">{m.original}</p>
                    <p className="mt-1 text-sm font-semibold text-navy">{m.correction}</p>
                    {m.explanation && <p className="mt-1 text-xs text-slate-500">{m.explanation}</p>}
                    <div className="mt-3 flex items-center gap-3">
                      <div className="flex-1"><ProgressBar value={m.mastery} max={3} tone={m.mastery === 3 ? 'emerald' : 'navy'} /></div>
                      <span className="text-xs font-semibold tabular-nums text-slate-500">L{m.mastery}/3</span>
                    </div>
                  </div>
                  <button
                    onClick={() => remove(m.id)}
                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Delete mistake"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
