import { ArrowRight, CalendarClock, Flame, Mic, PenLine, Target } from 'lucide-react';
import { BandBadge, Button, Card, EmptyState, ProgressBar, SectionTitle, Stat } from './ui';
import { useApp } from '../context/AppContext';
import type { Submission, WritingEvaluation, SpeakingEvaluation } from '../types/ielts';
import { average, daysUntil, formatBand, roundHalf } from '../lib/utils';
import type { View } from '../App';

const WINDOW = 5;

function recentScores(subs: Submission[], module: 'writing' | 'speaking'): Submission[] {
  return subs.filter((s) => s.module === module).slice(0, WINDOW);
}

export function Dashboard({ onNavigate }: { onNavigate: (view: View) => void }) {
  const { profile, submissions, mistakes, mode, userEmail } = useApp();

  if (!profile) return null;

  const writing = recentScores(submissions, 'writing');
  const speaking = recentScores(submissions, 'speaking');
  const writingAvg = average(writing.map((s) => s.overall));
  const speakingAvg = average(speaking.map((s) => s.overall));
  const overallParts = [writingAvg, speakingAvg].filter((v): v is number => v !== null);
  const overallEstimate = overallParts.length ? roundHalf(average(overallParts) ?? 0) : null;

  const gap = (current: number | null, target: number): number | null =>
    current === null ? null : Math.round((current - target) * 10) / 10;

  const gaps = [
    { label: 'Overall', current: overallEstimate, target: profile.targets.overall, note: 'Writing + Speaking estimate' },
    { label: 'Writing', current: writingAvg === null ? null : roundHalf(writingAvg), target: profile.targets.writing, note: `${writing.length} recent attempt(s)` },
    { label: 'Speaking', current: speakingAvg === null ? null : roundHalf(speakingAvg), target: profile.targets.speaking, note: `${speaking.length} recent part(s)` },
  ];

  // Criteria averages from writing evaluations (weakness radar).
  const writingEvals = writing.map((s) => s.evaluation).filter((e): e is WritingEvaluation => e.kind === 'writing');
  const criteriaRows = [
    { label: 'Task Response', key: 'taskResponse' as const },
    { label: 'Coherence & Cohesion', key: 'coherence' as const },
    { label: 'Lexical Resource', key: 'lexical' as const },
    { label: 'Grammar', key: 'grammar' as const },
  ].map((row) => ({
    ...row,
    value: average(writingEvals.map((e) => e.criteria[row.key])),
  }));
  const weakest = criteriaRows
    .filter((r) => r.value !== null)
    .sort((a, b) => (a.value ?? 0) - (b.value ?? 0))[0];

  const speakingEvals = speaking.map((s) => s.evaluation).filter((e): e is SpeakingEvaluation => e.kind === 'speaking');
  const fillerAvg = average(speakingEvals.map((e) => e.fillerCount));

  const openMistakes = mistakes.filter((m) => m.mastery < 3).length;
  const mastered = mistakes.length - openMistakes;
  const days = daysUntil(profile.examDate);
  const greeting = profile.displayName ? `Hello, ${profile.displayName.split(' ')[0]}` : 'Your readiness';

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            {profile.targetCountry} · {profile.targetUniversity || 'Target university'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-navy sm:text-3xl">{greeting}</h1>
          <p className="text-sm text-slate-500">
            {mode === 'cloud' ? `Synced to your account${userEmail ? ` (${userEmail})` : ''}` : 'Guest mode: progress is saved on this device only.'}
          </p>
        </div>
        <Button variant="secondary" onClick={() => onNavigate('setup')} className="self-start sm:self-auto">
          <Target size={16} /> Edit targets
        </Button>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Exam countdown" value={days === null ? '—' : days >= 0 ? `${days} d` : 'Past'} sub={profile.examDate ? new Date(`${profile.examDate}T00:00:00`).toLocaleDateString() : 'Set an exam date'} />
        <Stat label="Estimated overall" value={overallEstimate === null ? '—' : formatBand(overallEstimate)} sub="Last 5 attempts" />
        <Stat label="Open mistakes" value={openMistakes} sub={`${mastered} mastered`} />
        <Stat label="Attempts" value={submissions.length} sub={`${writing.length} writing · ${speaking.length} speaking`} />
      </div>

      <Card>
        <SectionTitle eyebrow="Readiness gap" title="Current vs. university cutoff" />
        {submissions.length === 0 ? (
          <EmptyState title="No attempts yet" body="Complete a writing task or speaking session to see how far you are from your targets." />
        ) : (
          <ul className="space-y-4">
            {gaps.map((g) => {
              const d = gap(g.current, g.target);
              const ok = d !== null && d >= 0;
              return (
                <li key={g.label}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-navy">{g.label}</p>
                      <p className="text-xs text-slate-500">{g.note}</p>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      {g.current === null ? (
                        <span className="text-slate-400">No data</span>
                      ) : (
                        <BandBadge band={g.current} />
                      )}
                      <span className="text-slate-400">/</span>
                      <span className="font-semibold text-navy">{formatBand(g.target)}</span>
                      {d !== null && (
                        <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${ok ? 'bg-emerald/10 text-emerald' : 'bg-amber/10 text-amber'}`}>
                          {ok ? `+${d.toFixed(1)}` : d.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2">
                    <ProgressBar value={g.current ?? 0} max={9} tone={ok ? 'emerald' : 'amber'} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle eyebrow="Weakness map" title="Writing criteria" />
          {criteriaRows.every((r) => r.value === null) ? (
            <p className="text-sm text-slate-500">Submit a writing task to map your criteria.</p>
          ) : (
            <ul className="space-y-3">
              {criteriaRows.map((r) => (
                <li key={r.key}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium text-navy">{r.label}</span>
                    <span className="font-bold tabular-nums">{r.value === null ? '—' : formatBand(roundHalf(r.value))}</span>
                  </div>
                  <ProgressBar value={r.value ?? 0} max={9} tone={r.value !== null && r.value >= 7 ? 'emerald' : 'amber'} />
                </li>
              ))}
            </ul>
          )}
          {weakest && (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-amber/10 p-3 text-sm text-slate-700">
              <Flame size={16} className="text-amber" />
              Focus area: <strong>{weakest.label}</strong>
            </p>
          )}
        </Card>

        <Card>
          <SectionTitle eyebrow="Speaking" title="Fluency check" />
          {speakingEvals.length === 0 ? (
            <p className="text-sm text-slate-500">Complete a speaking session to see fluency and filler trends.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Avg. speaking band" value={speakingAvg === null ? '—' : formatBand(roundHalf(speakingAvg))} />
              <Stat label="Avg. fillers / part" value={fillerAvg === null ? '—' : fillerAvg.toFixed(1)} sub="Aim for under 3" />
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => onNavigate('writing')}><PenLine size={16} /> Write</Button>
            <Button variant="secondary" onClick={() => onNavigate('speaking')}><Mic size={16} /> Speak</Button>
          </div>
          <Button block className="mt-3" onClick={() => onNavigate('drills')} disabled={openMistakes === 0}>
            <CalendarClock size={16} /> 5-minute drill {openMistakes > 0 ? `(${openMistakes} open)` : ''} <ArrowRight size={16} />
          </Button>
        </Card>
      </div>
    </div>
  );
}
