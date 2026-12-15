import { useState } from 'react';
import { BookOpenCheck, CloudOff, Cloud, GraduationCap, History as HistoryIcon, Home, Mic, PenLine, Settings, LogOut, Dumbbell, X } from 'lucide-react';
import { useApp } from './context/AppContext';
import { AuthModal } from './components/AuthModal';
import { SettingsModal } from './components/SettingsModal';
import { SetupView } from './components/SetupView';
import { Dashboard } from './components/Dashboard';
import { WritingSimulator } from './components/WritingSimulator';
import { SpeakingSimulator } from './components/SpeakingSimulator';
import { MistakeBank } from './components/MistakeBank';
import { History } from './components/History';
import { Button, Card } from './components/ui';

export type View = 'home' | 'writing' | 'speaking' | 'drills' | 'history' | 'setup';

const NAV: Array<{ id: View; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'writing', label: 'Write', icon: PenLine },
  { id: 'speaking', label: 'Speak', icon: Mic },
  { id: 'drills', label: 'Drills', icon: Dumbbell },
  { id: 'history', label: 'History', icon: HistoryIcon },
];

export default function App() {
  const { ready, profile, mode, userEmail, toasts, dismissToast, signOut, cloudAvailable } = useApp();
  const [view, setView] = useState<View>('home');
  const [authOpen, setAuthOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!ready) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-navy" />
          <p className="text-sm text-slate-500">Loading BandForge…</p>
        </div>
      </div>
    );
  }

  const needsSetup = !profile;
  const activeView: View = needsSetup ? 'setup' : view;

  return (
    <div className="min-h-[100dvh] bg-slate-50 pb-24 md:pb-10">
      <header className="sticky top-0 z-30 h-[60px] border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between gap-3 px-4">
          <button onClick={() => setView('home')} className="flex items-center gap-2 font-extrabold tracking-tight text-navy" aria-label="BandForge IELTS home">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy text-white"><GraduationCap size={18} /></span>
            <span className="hidden sm:inline">BandForge</span>
            <span className="text-slate-400">IELTS</span>
          </button>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((item) => (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                disabled={needsSetup}
                aria-current={activeView === item.id ? 'page' : undefined}
                className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40 ${activeView === item.id ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setAuthOpen(true)}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 ${mode === 'cloud' ? 'bg-emerald/10 text-emerald ring-emerald/30' : 'bg-white text-slate-600 ring-slate-200'}`}
              aria-label={mode === 'cloud' ? 'Cloud sync on' : 'Guest mode. Sign in to sync'}
            >
              {mode === 'cloud' ? <Cloud size={15} /> : <CloudOff size={15} />}
              <span className="hidden sm:inline">{mode === 'cloud' ? (userEmail ?? 'Synced') : cloudAvailable ? 'Guest · Sign in' : 'Guest'}</span>
            </button>
            <button onClick={() => setSettingsOpen(true)} className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Settings">
              <Settings size={20} />
            </button>
            {mode === 'cloud' && (
              <button onClick={() => signOut()} className="hidden h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 sm:flex" aria-label="Sign out">
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5 sm:py-8">
        {activeView === 'setup' && <SetupView onDone={() => setView('home')} />}
        {activeView === 'home' && <Dashboard onNavigate={setView} />}
        {activeView === 'writing' && <WritingSimulator />}
        {activeView === 'speaking' && <SpeakingSimulator />}
        {activeView === 'drills' && <MistakeBank />}
        {activeView === 'history' && <History />}
        {activeView === 'setup' && !needsSetup && (
          <Card className="mt-4"><Button variant="ghost" onClick={() => setView('home')}>Back to dashboard</Button></Card>
        )}
      </main>

      {!needsSetup && activeView !== 'setup' && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden safe-bottom" aria-label="Main mobile">
          <ul className="mx-auto grid max-w-md grid-cols-5">
            {NAV.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <li key={item.id}>
                  <button
                    onClick={() => setView(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${active ? 'text-navy' : 'text-slate-500'}`}
                  >
                    <Icon size={20} strokeWidth={active ? 2.5 : 2} />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md items-start gap-3 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${
              t.tone === 'error' ? 'bg-rose-600 text-white' : t.tone === 'success' ? 'bg-emerald text-white' : 'bg-navy text-white'
            }`}
          >
            <BookOpenCheck size={16} className="mt-0.5 shrink-0 opacity-80" />
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><X size={16} /></button>
          </div>
        ))}
      </div>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
