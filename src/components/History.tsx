import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { BandBadge, Card, EmptyState, SectionTitle } from './ui';
import { useApp } from '../context/AppContext';
import type { Submission, WritingEvaluation } from '../types/ielts';
import { formatBand, formatDate } from '../lib/utils';
import { taskLabel } from '../data/prompts';

type Filter = 'all' | 'writing' | 'speaking';

export function History() {
  const { submissions } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  const list = submissions.filter((s) => filter === 'all' || s.module === filter);

  return (
    <div className="space-y-5">
      <SectionTitle eyebrow="Progress" title="Attempt history" />

      <div role="tablist" aria-label="Filter attempts" className="flex gap-2">
        {(['all', 'writing', 'speaking'] as const).map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-2 text-xs font-semibold capitalize ring-1 ${filter === f ? 'bg-navy text-white ring-navy' : 'bg-white text-slate-600 ring-slate-200'}`}
          >
            {f}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState title="No attempts yet" body="Your scored writing and speaking attempts will appear here, newest first." />
      ) : (
        <ul className="space-y-3">
          {list.map((s) => {
            const open = openId === s.id;
            return (
              <li key={s.id}>
                <Card>
                  <button
                    onClick={() => setOpenId(open ? null : s.id)}
                    className="flex w-full items-center justify-between gap-3 text-left"
                    aria-expanded={open}
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{formatDate(s.createdAt)} · {s.module}</p>
                      <p className="truncate font-semibold text-navy">{taskLabel(s.task)} · {s.wordCount} words</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <BandBadge band={s.overall} />
                      {open ? <ChevronUp size={18} className="text-slate-400" /> : <ChevronDown size={18} className="text-slate-400" />}
                    </div>
                  </button>
                  {open && <Detail submission={s} />}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Detail({ submission }: { submission: Submission }) {
  const ev = submission.evaluation;
  return (
    <div className="mt-4 space-y-4 border-t border-slate-200 pt-4 text-sm">
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Prompt</p>
        <p className="whitespace-pre-line text-slate-700">{submission.prompt}</p>
      </div>
      {ev.kind === 'writing' ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ['Task Response', ev.criteria.taskResponse],
              ['Coherence', ev.criteria.coherence],
              ['Lexical', ev.criteria.lexical],
              ['Grammar', ev.criteria.grammar],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-2 text-center">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="font-bold">{formatBand(value)}</p>
              </div>
            ))}
          </div>
          <WritingFeedback ev={ev} />
        </>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">Fluency</p><p className="font-bold">{formatBand(ev.fluency)}</p></div>
          <div className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">Lexical</p><p className="font-bold">{formatBand(ev.lexical)}</p></div>
          <div className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">Grammar</p><p className="font-bold">{formatBand(ev.grammar)}</p></div>
        </div>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Your response</p>
        <p className="max-h-60 overflow-y-auto whitespace-pre-line rounded-xl bg-slate-50 p-3 text-slate-700">{submission.response || '—'}</p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-slate-700">
        {ev.feedback.map((f, i) => <li key={i}>{f}</li>)}
      </ul>
    </div>
  );
}

function WritingFeedback({ ev }: { ev: WritingEvaluation }) {
  if (ev.upgrades.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sentence upgrades</p>
      {ev.upgrades.map((u, i) => (
        <div key={i} className="rounded-xl bg-slate-50 p-3 text-xs">
          <p className="text-slate-500 line-through">{u.original}</p>
          <p className="mt-1 font-medium text-navy">{u.upgraded}</p>
        </div>
      ))}
    </div>
  );
}
