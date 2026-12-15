import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button, Field, Modal, SelectInput, TextInput } from './ui';
import { useApp } from '../context/AppContext';
import type { AppSettings, EngineChoice } from '../types/ielts';
import { isSupabaseConfigured } from '../lib/supabase';

const ENGINE_OPTIONS: Array<{ value: EngineChoice; label: string; help: string }> = [
  { value: 'heuristic', label: 'Local rubric analyzer (no key)', help: 'Transparent rule-based scoring. Works offline.' },
  { value: 'anthropic', label: 'Anthropic (your API key)', help: 'Calls the Claude API directly from this browser.' },
  { value: 'openai', label: 'OpenAI (your API key)', help: 'Calls the OpenAI API directly from this browser.' },
  { value: 'edge', label: 'Supabase Edge Function (server key)', help: 'Routes through your deployed evaluate-ielts function.' },
];

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateSettings } = useApp();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (open) setDraft(settings);
  }, [open, settings]);

  const needsKey = draft.engine === 'anthropic' || draft.engine === 'openai';
  const edgeReady = isSupabaseConfigured;
  const selected = ENGINE_OPTIONS.find((o) => o.value === draft.engine);

  return (
    <Modal open={open} title="Evaluation settings" onClose={onClose}>
      <div className="space-y-5">
        <Field label="Grading engine" htmlFor="engine" hint={selected?.help}>
          <SelectInput id="engine" value={draft.engine} onChange={(e) => setDraft({ ...draft, engine: e.target.value as EngineChoice })}>
            {ENGINE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value} disabled={o.value === 'edge' && !edgeReady}>
                {o.label}{o.value === 'edge' && !edgeReady ? ' (needs Supabase)' : ''}
              </option>
            ))}
          </SelectInput>
        </Field>

        {needsKey && (
          <>
            <Field label={draft.engine === 'anthropic' ? 'Anthropic API key' : 'OpenAI API key'} htmlFor="apikey" hint="Stored only in this browser's localStorage. Never synced to the database.">
              <div className="flex gap-2">
                <TextInput
                  id="apikey"
                  type={showKey ? 'text' : 'password'}
                  value={draft.apiKey}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder={draft.engine === 'anthropic' ? 'sk-ant-…' : 'sk-…'}
                />
                <Button variant="secondary" onClick={() => setShowKey((s) => !s)} className="shrink-0 px-3">
                  {showKey ? 'Hide' : 'Show'}
                </Button>
              </div>
            </Field>
            <Field label="Model" htmlFor="model" hint={draft.engine === 'anthropic' ? 'e.g. claude-sonnet-5-5 or claude-opus-5-5' : 'e.g. gpt-4.1-mini'}>
              <TextInput id="model" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value.trim() })} spellCheck={false} />
            </Field>
            <p className="flex gap-2 rounded-xl bg-amber/10 p-3 text-xs text-slate-700">
              <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber" />
              Direct browser calls expose your key to this device. For shared or public devices, use the Edge Function engine instead.
            </p>
          </>
        )}

        <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <span>
            <span className="block text-sm font-semibold text-navy">Exam Strict Mode by default</span>
            <span className="block text-xs text-slate-500">Disables paste and spellcheck in the writing editor.</span>
          </span>
          <input
            type="checkbox"
            className="h-6 w-11 cursor-pointer accent-navy"
            checked={draft.strictModeDefault}
            onChange={(e) => setDraft({ ...draft, strictModeDefault: e.target.checked })}
          />
        </label>

        <Button block onClick={() => { updateSettings(draft); onClose(); }}>Save settings</Button>
      </div>
    </Modal>
  );
}
