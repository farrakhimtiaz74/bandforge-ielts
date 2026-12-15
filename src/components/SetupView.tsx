import { useState, type FormEvent } from 'react';
import { Target } from 'lucide-react';
import { Button, Card, Field, SectionTitle, SelectInput, TextInput } from './ui';
import { useApp } from '../context/AppContext';
import { BAND_STEPS, TARGET_COUNTRIES, type Profile } from '../types/ielts';
import { emptyProfile } from '../lib/utils';

export function SetupView({ onDone }: { onDone?: () => void }) {
  const { profile, saveProfile, pushToast } = useApp();
  const base = profile ?? emptyProfile();
  const [form, setForm] = useState<Profile>(base);
  const [saving, setSaving] = useState(false);

  const bandSelect = (key: keyof Profile['targets'], label: string) => (
    <Field label={label} htmlFor={`target-${key}`}>
      <SelectInput
        id={`target-${key}`}
        value={form.targets[key]}
        onChange={(e) => setForm({ ...form, targets: { ...form.targets, [key]: Number(e.target.value) } })}
      >
        {BAND_STEPS.map((b) => (
          <option key={b} value={b}>{b.toFixed(1)}</option>
        ))}
      </SelectInput>
    </Field>
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.targetCountry) {
      pushToast('error', 'Choose a target country.');
      return;
    }
    setSaving(true);
    try {
      await saveProfile(form);
      onDone?.();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not save targets.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <SectionTitle
        eyebrow={profile ? 'Your targets' : 'Step 1 of 1'}
        title={profile ? 'Edit university targets' : 'Set your destination'}
      />
      <Card>
        <form onSubmit={submit} className="space-y-5">
          <Field label="Name (optional)" htmlFor="displayName">
            <TextInput id="displayName" maxLength={80} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} autoComplete="given-name" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Target country" htmlFor="country">
              <SelectInput id="country" required value={form.targetCountry} onChange={(e) => setForm({ ...form, targetCountry: e.target.value })}>
                <option value="">Select a country…</option>
                {TARGET_COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </SelectInput>
            </Field>
            <Field label="Target university" htmlFor="university" hint="Optional">
              <TextInput id="university" maxLength={120} value={form.targetUniversity} onChange={(e) => setForm({ ...form, targetUniversity: e.target.value })} />
            </Field>
          </div>

          <Field label="Exam date" htmlFor="examDate" hint="Used for your countdown.">
            <TextInput id="examDate" type="date" value={form.examDate ?? ''} onChange={(e) => setForm({ ...form, examDate: e.target.value || null })} />
          </Field>

          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy"><Target size={16} /> Required band scores</p>
            <p className="mb-3 text-xs text-slate-500">Check your university's current requirements. These are your targets, not official cutoffs.</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {bandSelect('overall', 'Overall')}
              {bandSelect('writing', 'Writing (min)')}
              {bandSelect('speaking', 'Speaking (min)')}
            </div>
          </div>

          <Button type="submit" block disabled={saving}>{saving ? 'Saving…' : profile ? 'Save targets' : 'Start training'}</Button>
        </form>
      </Card>
    </div>
  );
}
