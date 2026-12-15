import { useState, type FormEvent } from 'react';
import { Cloud, Mail, UserRound } from 'lucide-react';
import { Button, Field, Modal, TextInput } from './ui';
import { useApp } from '../context/AppContext';

type Tab = 'signin' | 'signup' | 'magic';

export function AuthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { cloudAvailable, signIn, signUp, sendMagicLink, pushToast } = useApp();
  const [tab, setTab] = useState<Tab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);

  if (!open) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (!email.includes('@')) {
      setMessage({ tone: 'error', text: 'Enter a valid email address.' });
      return;
    }
    setBusy(true);
    let error: string | null = null;
    if (tab === 'signin') error = await signIn(email, password);
    if (tab === 'signup') {
      if (password.length < 8) {
        setBusy(false);
        setMessage({ tone: 'error', text: 'Use at least 8 characters for your password.' });
        return;
      }
      const result = await signUp(email, password, name);
      if (result && result.startsWith('Account created')) {
        setBusy(false);
        setMessage({ tone: 'info', text: result });
        return;
      }
      error = result;
    }
    if (tab === 'magic') {
      const result = await sendMagicLink(email);
      setBusy(false);
      setMessage({ tone: result && result.startsWith('Magic link') ? 'info' : 'error', text: result ?? 'Link sent.' });
      return;
    }
    setBusy(false);
    if (error) {
      setMessage({ tone: 'error', text: error });
    } else {
      pushToast('success', tab === 'signup' ? 'Account created and signed in.' : 'Signed in. Your progress now syncs.');
      onClose();
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'signin', label: 'Sign in' },
    { id: 'signup', label: 'Create account' },
    { id: 'magic', label: 'Magic link' },
  ];

  return (
    <Modal open={open} title="Sync your progress" onClose={onClose}>
      {!cloudAvailable ? (
        <div className="space-y-3 text-sm text-slate-600">
          <p className="flex items-center gap-2 font-semibold text-navy">
            <Cloud size={18} /> Cloud sync is not configured yet
          </p>
          <p>
            Add <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_URL</code> and{' '}
            <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_ANON_KEY</code> to your build to enable accounts.
            Until then, BandForge runs fully in guest mode on this device.
          </p>
          <Button block onClick={onClose}>Continue as guest</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => {
                  setTab(t.id);
                  setMessage(null);
                }}
                className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold sm:text-sm ${tab === t.id ? 'bg-white text-navy shadow-sm' : 'text-slate-500'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'signup' && (
            <Field label="Display name" htmlFor="auth-name">
              <TextInput id="auth-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
            </Field>
          )}

          <Field label="Email" htmlFor="auth-email">
            <TextInput id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Field>

          {tab !== 'magic' && (
            <Field label="Password" htmlFor="auth-password" hint={tab === 'signup' ? 'At least 8 characters.' : undefined}>
              <TextInput
                id="auth-password"
                type="password"
                required
                minLength={tab === 'signup' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
              />
            </Field>
          )}

          {message && (
            <p role="status" className={`rounded-xl px-3 py-2 text-sm ${message.tone === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald/10 text-emerald'}`}>
              {message.text}
            </p>
          )}

          <Button type="submit" block disabled={busy}>
            {tab === 'magic' ? <Mail size={16} /> : <UserRound size={16} />}
            {busy ? 'Please wait…' : tab === 'magic' ? 'Send magic link' : tab === 'signup' ? 'Create account' : 'Sign in'}
          </Button>

          <Button variant="ghost" block onClick={onClose}>Continue as guest</Button>
        </form>
      )}
    </Modal>
  );
}
