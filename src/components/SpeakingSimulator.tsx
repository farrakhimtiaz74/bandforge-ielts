import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Mic, MicOff, Play, RotateCcw, SkipForward, Square, Timer } from 'lucide-react';
import { BandBadge, Button, Card, Field, SectionTitle, Stat, TextArea } from './ui';
import { useApp } from '../context/AppContext';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { evaluateSpeaking } from '../services/evaluator';
import { PART1_QUESTIONS, PART2_CUE_CARDS, PART3_QUESTIONS, randomItem, taskLabel } from '../data/prompts';
import { average, formatBand, formatClock, newId, roundHalf } from '../lib/utils';
import type { SpeakingEvaluation, Submission } from '../types/ielts';

type Stage = 'intro' | 'p1' | 'p2prep' | 'p2speak' | 'p3' | 'review';

const PREP_SECONDS = 60;
const SPEAK_SECONDS = 120;
const QUESTION_SECONDS = 45;

interface PartResult {
  part: 'part1' | 'part2' | 'part3';
  evaluation: SpeakingEvaluation;
  fallbackReason: string | null;
}

export function SpeakingSimulator() {
  const { settings, addSubmission, recordMistakes, pushToast } = useApp();

  const [stage, setStage] = useState<Stage>('intro');
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [cue] = useState(() => randomItem(PART2_CUE_CARDS));
  const [part1, setPart1] = useState<string[]>(() => PART1_QUESTIONS.map(() => ''));
  const [part2, setPart2] = useState('');
  const [part3, setPart3] = useState<string[]>(() => PART3_QUESTIONS.map(() => ''));
  const [seconds, setSeconds] = useState({ part1: 0, part2: 0, part3: 0 });
  const [results, setResults] = useState<PartResult[]>([]);
  const [evaluating, setEvaluating] = useState(false);
  const [saved, setSaved] = useState(false);

  // Where the next voice phrase should land.
  const targetRef = useRef<{ stage: Stage; index: number }>({ stage: 'intro', index: 0 });
  targetRef.current = { stage, index };

  const appendVoice = useCallback((chunk: string) => {
    const { stage: s, index: i } = targetRef.current;
    const join = (prev: string) => (prev ? `${prev.trimEnd()} ${chunk}` : chunk);
    if (s === 'p1') setPart1((prev) => prev.map((v, k) => (k === i ? join(v) : v)));
    else if (s === 'p2prep' || s === 'p2speak') setPart2((prev) => join(prev));
    else if (s === 'p3') setPart3((prev) => prev.map((v, k) => (k === i ? join(v) : v)));
  }, []);

  const speech = useSpeechRecognition(appendVoice);

  const talking = stage === 'p1' || stage === 'p2speak' || stage === 'p3';
  const timed = stage === 'p1' || stage === 'p2prep' || stage === 'p2speak' || stage === 'p3';

  // Stage clock: counts down the active question/prep/speaking window.
  useEffect(() => {
    if (!timed) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      if (talking) {
        const key = stage === 'p1' ? 'part1' : stage === 'p2speak' ? 'part2' : 'part3';
        setSeconds((prev) => ({ ...prev, [key]: prev[key] + 1 }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [timed, talking, stage]);

  // Automatic transitions when the cue-card timers run out.
  useEffect(() => {
    if (stage === 'p2prep' && secondsLeft === 0) {
      setStage('p2speak');
      setSecondsLeft(SPEAK_SECONDS);
      pushToast('info', 'Speaking time: 2 minutes. Start talking now.');
    }
    if (stage === 'p2speak' && secondsLeft === 0) {
      speech.stop();
      goToPart3();
    }
    // goToPart3 is stable within this render cycle and intentionally excluded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, secondsLeft]);

  function startPart1() {
    setStage('p1');
    setIndex(0);
    setSecondsLeft(QUESTION_SECONDS);
  }

  function startPart2Prep() {
    speech.stop();
    setStage('p2prep');
    setSecondsLeft(PREP_SECONDS);
  }

  function goToPart3() {
    setStage('p3');
    setIndex(0);
    setSecondsLeft(QUESTION_SECONDS);
  }

  function nextPart1() {
    speech.stop();
    if (index < PART1_QUESTIONS.length - 1) {
      setIndex(index + 1);
      setSecondsLeft(QUESTION_SECONDS);
    } else {
      startPart2Prep();
    }
  }

  function nextPart3() {
    speech.stop();
    if (index < PART3_QUESTIONS.length - 1) {
      setIndex(index + 1);
      setSecondsLeft(QUESTION_SECONDS);
    } else {
      setStage('review');
    }
  }

  function finishPart2() {
    speech.stop();
    goToPart3();
  }

  function toggleMic() {
    if (speech.listening) speech.stop();
    else speech.start();
  }

  // Evaluate all three parts once the candidate reaches the review screen.
  // Refs guard against double-runs (React StrictMode mounts effects twice in development).
  const evaluationStarted = useRef(false);
  const persistStarted = useRef(false);

  useEffect(() => {
    if (stage !== 'review' || evaluationStarted.current) return;
    evaluationStarted.current = true;
    async function run() {
      setEvaluating(true);
      try {
        const specs: Array<{ part: PartResult['part']; questions: string[]; transcript: string; duration: number }> = [
          { part: 'part1', questions: PART1_QUESTIONS, transcript: part1.join('\n'), duration: seconds.part1 },
          { part: 'part2', questions: [cue.topic, ...cue.bullets], transcript: part2, duration: seconds.part2 },
          { part: 'part3', questions: PART3_QUESTIONS, transcript: part3.join('\n'), duration: seconds.part3 },
        ];
        const out: PartResult[] = [];
        for (const spec of specs) {
          const outcome = await evaluateSpeaking(
            { part: spec.part, questions: spec.questions, transcript: spec.transcript, durationSeconds: spec.duration },
            settings,
          );
          out.push({ part: spec.part, evaluation: outcome.result, fallbackReason: outcome.fallbackReason });
        }
        setResults(out);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Evaluation failed.');
      } finally {
        setEvaluating(false);
      }
    }
    run();
    // Runs once when the review stage is entered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // Persist each part as its own submission, then mine mistakes.
  useEffect(() => {
    if (results.length === 0 || persistStarted.current) return;
    persistStarted.current = true;
    async function persist() {
      const prompts: Record<PartResult['part'], string> = {
        part1: PART1_QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join('\n'),
        part2: `${cue.topic}\n- ${cue.bullets.join('\n- ')}`,
        part3: PART3_QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join('\n'),
      };
      const responses: Record<PartResult['part'], string> = {
        part1: part1.join('\n\n'),
        part2,
        part3: part3.join('\n\n'),
      };
      try {
        for (const r of results) {
          const submission: Submission = {
            id: newId(),
            module: 'speaking',
            task: r.part,
            prompt: prompts[r.part],
            response: responses[r.part],
            overall: r.evaluation.overall,
            evaluation: r.evaluation,
            wordCount: r.evaluation.wordCount,
            createdAt: new Date().toISOString(),
          };
          await addSubmission(submission);
          await recordMistakes(r.evaluation.mistakes);
        }
        setSaved(true);
      } catch (err) {
        persistStarted.current = false;
        pushToast('error', err instanceof Error ? err.message : 'Could not save your session.');
      }
    }
    persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  function restart() {
    evaluationStarted.current = false;
    persistStarted.current = false;
    speech.stop();
    setStage('intro');
    setIndex(0);
    setSecondsLeft(0);
    setPart1(PART1_QUESTIONS.map(() => ''));
    setPart2('');
    setPart3(PART3_QUESTIONS.map(() => ''));
    setSeconds({ part1: 0, part2: 0, part3: 0 });
    setResults([]);
    setSaved(false);
    setEvaluating(false);
  }

  // ------------------------------------------------------------- shared UI
  const partLabel = stage === 'p1' || stage === 'intro' ? 'Part 1 · Interview' : stage === 'p2prep' || stage === 'p2speak' ? 'Part 2 · Long turn' : 'Part 3 · Discussion';

  const voiceBar = (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="min-w-0 text-xs text-slate-600">
        {speech.supported ? (
          <span className="font-semibold text-navy">{speech.listening ? 'Listening…' : 'Voice input ready'}</span>
        ) : (
          <span>Voice input unavailable here. Type your answer.</span>
        )}
        {speech.interim && <span className="ml-2 italic text-slate-500">{speech.interim}</span>}
        {speech.error && <span className="mt-0.5 block text-rose-600">{speech.error}</span>}
      </div>
      {speech.supported && (
        <Button variant={speech.listening ? 'danger' : 'secondary'} onClick={toggleMic} className="shrink-0 px-3" aria-pressed={speech.listening}>
          {speech.listening ? <><MicOff size={16} /> Stop</> : <><Mic size={16} /> Speak</>}
        </Button>
      )}
    </div>
  );

  const timerBadge = (label: string, value: number, danger = false) => (
    <div className={`flex items-center gap-2 rounded-xl px-3 py-2 ring-1 ${danger ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-white text-navy ring-slate-200'}`}>
      <Timer size={16} />
      <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
      <span className="font-mono text-lg font-bold tabular-nums">{formatClock(value)}</span>
    </div>
  );

  // ----------------------------------------------------------------- intro
  if (stage === 'intro') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <SectionTitle eyebrow="Speaking" title="Three-part interview" />
        <Card>
          <ol className="space-y-3 text-sm text-slate-700">
            <li><strong>Part 1:</strong> {PART1_QUESTIONS.length} quick questions about familiar topics.</li>
            <li><strong>Part 2:</strong> A cue card with 1 minute to prepare, then up to 2 minutes of speaking.</li>
            <li><strong>Part 3:</strong> {PART3_QUESTIONS.length} deeper discussion questions.</li>
          </ol>
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            Voice input uses your browser's speech recognition (Chrome, Edge or Safari work best). You can always type or edit the transcript.
          </p>
          <Button block className="mt-5" onClick={startPart1}><Play size={16} /> Begin Part 1</Button>
        </Card>
      </div>
    );
  }

  // ---------------------------------------------------------------- part 1
  if (stage === 'p1') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{partLabel} · Question {index + 1} of {PART1_QUESTIONS.length}</p>
          {timerBadge('Answer', secondsLeft, secondsLeft === 0)}
        </div>
        <Card>
          <p className="text-lg font-semibold leading-snug text-navy">{PART1_QUESTIONS[index]}</p>
        </Card>
        {voiceBar}
        <Field label="Your answer (editable transcript)" htmlFor="p1-answer">
          <TextArea
            id="p1-answer"
            value={part1[index]}
            onChange={(e) => setPart1((prev) => prev.map((v, k) => (k === index ? e.target.value : v)))}
            className="min-h-[160px]"
          />
        </Field>
        <Button block onClick={nextPart1}>
          {index < PART1_QUESTIONS.length - 1 ? <>Next question <ArrowRight size={16} /></> : <>Continue to Part 2 <ArrowRight size={16} /></>}
        </Button>
      </div>
    );
  }

  // ---------------------------------------------------------------- part 2
  if (stage === 'p2prep' || stage === 'p2speak') {
    const prepping = stage === 'p2prep';
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{partLabel}</p>
          {prepping ? timerBadge('Prep', secondsLeft, secondsLeft <= 10) : timerBadge('Speak', secondsLeft, secondsLeft <= 15)}
        </div>
        <Card className="border-l-4 border-l-navy">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cue card</p>
          <p className="mt-1 text-lg font-bold text-navy">{cue.topic}</p>
          <p className="mt-2 text-sm text-slate-600">You should say:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {cue.bullets.map((b) => <li key={b}>{b}</li>)}
          </ul>
        </Card>
        {prepping ? (
          <>
            <p className="rounded-xl bg-amber/10 p-3 text-sm text-slate-700">Make notes if you like. You will speak for up to two minutes.</p>
            <Button block onClick={() => { setStage('p2speak'); setSecondsLeft(SPEAK_SECONDS); }}>
              <SkipForward size={16} /> Start speaking now
            </Button>
          </>
        ) : (
          <>
            {voiceBar}
            <Field label="Your talk (editable transcript)" htmlFor="p2-answer">
              <TextArea id="p2-answer" value={part2} onChange={(e) => setPart2(e.target.value)} className="min-h-[200px]" />
            </Field>
            <Button block variant="secondary" onClick={finishPart2}><Square size={16} /> Finish Part 2</Button>
          </>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- part 3
  if (stage === 'p3') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{partLabel} · Question {index + 1} of {PART3_QUESTIONS.length}</p>
          {timerBadge('Answer', secondsLeft, secondsLeft === 0)}
        </div>
        <Card>
          <p className="text-lg font-semibold leading-snug text-navy">{PART3_QUESTIONS[index]}</p>
        </Card>
        {voiceBar}
        <Field label="Your answer (editable transcript)" htmlFor="p3-answer">
          <TextArea
            id="p3-answer"
            value={part3[index]}
            onChange={(e) => setPart3((prev) => prev.map((v, k) => (k === index ? e.target.value : v)))}
            className="min-h-[160px]"
          />
        </Field>
        <Button block onClick={nextPart3}>
          {index < PART3_QUESTIONS.length - 1 ? <>Next question <ArrowRight size={16} /></> : <>Finish and get feedback <ArrowRight size={16} /></>}
        </Button>
      </div>
    );
  }

  // ----------------------------------------------------------------- review
  const overallParts = results.map((r) => r.evaluation.overall);
  const overall = overallParts.length ? roundHalf(average(overallParts) ?? 0) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <SectionTitle
        eyebrow="Speaking report"
        title={evaluating ? 'Scoring your session…' : 'Session feedback'}
        action={<Button variant="secondary" onClick={restart}><RotateCcw size={16} /> New session</Button>}
      />

      {evaluating && <p className="text-sm text-slate-500">Grading each part against the speaking descriptors…</p>}

      {overall !== null && (
        <Card>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Overall" value={<BandBadge band={overall} size="lg" />} />
            {results.map((r) => (
              <Stat
                key={r.part}
                label={taskLabel(r.part)}
                value={formatBand(r.evaluation.overall)}
                sub={`${r.evaluation.wordsPerMinute} wpm · ${r.evaluation.fillerCount} fillers`}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">{saved ? 'Saved to your history and mistake bank.' : 'Saving…'}</p>
        </Card>
      )}

      {results.map((r) => (
        <Card key={r.part}>
          <SectionTitle eyebrow={taskLabel(r.part)} title={`Band ${formatBand(r.evaluation.overall)}`} />
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">Fluency</p><p className="font-bold">{formatBand(r.evaluation.fluency)}</p></div>
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">Lexical</p><p className="font-bold">{formatBand(r.evaluation.lexical)}</p></div>
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-500">Grammar</p><p className="font-bold">{formatBand(r.evaluation.grammar)}</p></div>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            {r.evaluation.feedback.map((f, i) => <li key={i}>{f}</li>)}
          </ul>
          {Object.keys(r.evaluation.fillers).length > 0 && (
            <p className="mt-3 text-xs text-slate-500">
              Fillers: {Object.entries(r.evaluation.fillers).map(([k, v]) => `"${k}" ×${v}`).join(', ')}
            </p>
          )}
          {r.fallbackReason && <p className="mt-3 rounded-lg bg-amber/10 p-2 text-xs text-slate-700">{r.fallbackReason}</p>}
          <ul className="mt-3 space-y-1 text-xs text-slate-500">
            {r.evaluation.warnings.map((w, i) => <li key={i}>• {w}</li>)}
          </ul>
        </Card>
      ))}
    </div>
  );
}
