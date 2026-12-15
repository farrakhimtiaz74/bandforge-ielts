import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  createLocalRepository,
  createSupabaseRepository,
  LocalRepository,
  loadSettings,
  newMistake,
  saveSettings,
  type DataRepository,
} from '../services/repository';
import type {
  AppSettings,
  MistakeItem,
  MistakeNote,
  Profile,
  Submission,
} from '../types/ielts';
import { newId } from '../lib/utils';

export type AppMode = 'guest' | 'cloud';

export interface Toast {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

interface AppState {
  mode: AppMode;
  cloudAvailable: boolean;
  userEmail: string | null;
  ready: boolean;
  profile: Profile | null;
  submissions: Submission[];
  mistakes: MistakeItem[];
  settings: AppSettings;
  toasts: Toast[];
  pushToast: (tone: Toast['tone'], message: string) => void;
  dismissToast: (id: string) => void;

  saveProfile: (profile: Profile) => Promise<void>;
  addSubmission: (submission: Submission) => Promise<void>;
  recordMistakes: (notes: MistakeNote[]) => Promise<number>;
  updateMistake: (item: MistakeItem) => Promise<void>;
  deleteMistake: (id: string) => Promise<void>;
  resetProgress: () => Promise<void>;
  updateSettings: (settings: AppSettings) => void;

  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, displayName: string) => Promise<string | null>;
  sendMagicLink: (email: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppState | null>(null);

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [repo, setRepo] = useState<DataRepository | null>(null);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [authResolved, setAuthResolved] = useState(!isSupabaseConfigured);
  const loadToken = useRef(0);

  const pushToast = useCallback((tone: Toast['tone'], message: string) => {
    const id = newId();
    setToasts((t) => [...t.slice(-2), { id, tone, message }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  // --- Auth bootstrap ------------------------------------------------------
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setAuthResolved(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // --- Choose the repository (cloud when signed in, otherwise local) ------
  useEffect(() => {
    if (!authResolved) return;
    const token = ++loadToken.current;
    let cancelled = false;

    async function load() {
      setReady(false);
      const local = createLocalRepository() as LocalRepository;
      let active: DataRepository = local;
      let migrationNote: string | null = null;

      if (session && supabase) {
        const remote = createSupabaseRepository(session.user.id);
        if (remote) {
          try {
            // One-time migration: guest data is copied up only when the cloud is empty,
            // so it never duplicates on later sign-ins.
            const [remoteProfile, remoteSubs, remoteMistakes] = await Promise.all([
              remote.getProfile(),
              remote.listSubmissions(),
              remote.listMistakes(),
            ]);
            const localProfile = await local.getProfile();
            const localSubs = await local.listSubmissions();
            const localMistakes = await local.listMistakes();
            if (!remoteProfile && localProfile) await remote.saveProfile(localProfile);
            if (remoteSubs.length === 0 && localSubs.length > 0) {
              for (const s of [...localSubs].reverse()) await remote.addSubmission(s);
              migrationNote = `Synced ${localSubs.length} guest attempt(s) to your account.`;
            }
            if (remoteMistakes.length === 0 && localMistakes.length > 0) {
              await remote.upsertMistakes(localMistakes);
            }
            active = remote;
          } catch (err) {
            if (!cancelled && token === loadToken.current) {
              pushToast('error', `Cloud sync unavailable, using this browser only. ${errorMessage(err)}`);
            }
            active = local;
          }
        }
      }

      try {
        const [p, s, m] = await Promise.all([
          active.getProfile(),
          active.listSubmissions(),
          active.listMistakes(),
        ]);
        if (cancelled || token !== loadToken.current) return;
        setRepo(active);
        setProfile(p);
        setSubmissions(s);
        setMistakes(m);
        setReady(true);
        if (migrationNote) pushToast('success', migrationNote);
      } catch (err) {
        if (!cancelled && token === loadToken.current) {
          pushToast('error', errorMessage(err));
          setReady(true);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // pushToast is stable; session identity is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authResolved, session?.user?.id]);

  // --- Actions -------------------------------------------------------------
  const requireRepo = useCallback((): DataRepository => {
    if (!repo) throw new Error('Storage is still loading. Please try again in a moment.');
    return repo;
  }, [repo]);

  const saveProfileAction = useCallback(
    async (next: Profile) => {
      await requireRepo().saveProfile(next);
      setProfile(next);
      pushToast('success', 'Targets saved.');
    },
    [requireRepo, pushToast],
  );

  const addSubmissionAction = useCallback(
    async (submission: Submission) => {
      await requireRepo().addSubmission(submission);
      setSubmissions((prev) => [submission, ...prev]);
    },
    [requireRepo],
  );

  const recordMistakes = useCallback(
    async (notes: MistakeNote[]): Promise<number> => {
      const store = requireRepo();
      const now = new Date().toISOString();
      const next = [...mistakes];
      const changed: MistakeItem[] = [];
      let added = 0;
      for (const note of notes) {
        const idx = next.findIndex(
          (m) => m.original === note.original && m.correction === note.correction,
        );
        if (idx >= 0) {
          const updated = { ...next[idx], timesSeen: next[idx].timesSeen + 1 };
          next[idx] = updated;
          changed.push(updated);
        } else {
          const created = newMistake({
            category: note.category,
            original: note.original,
            correction: note.correction,
            explanation: note.explanation,
          });
          created.createdAt = now;
          next.unshift(created);
          changed.push(created);
          added += 1;
        }
      }
      if (changed.length > 0) {
        await store.upsertMistakes(changed);
        setMistakes(next);
      }
      return added;
    },
    [mistakes, requireRepo],
  );

  const updateMistakeAction = useCallback(
    async (item: MistakeItem) => {
      await requireRepo().upsertMistakes([item]);
      setMistakes((prev) => prev.map((m) => (m.id === item.id ? item : m)));
    },
    [requireRepo],
  );

  const deleteMistakeAction = useCallback(
    async (id: string) => {
      await requireRepo().deleteMistake(id);
      setMistakes((prev) => prev.filter((m) => m.id !== id));
    },
    [requireRepo],
  );

  const resetProgressAction = useCallback(async () => {
    await requireRepo().resetProgress();
    setSubmissions([]);
    setMistakes([]);
    pushToast('info', 'Progress reset.');
  }, [requireRepo, pushToast]);

  const updateSettings = useCallback((next: AppSettings) => {
    saveSettings(next);
    setSettings(next);
    pushToast('success', 'Settings saved on this device.');
  }, [pushToast]);

  // --- Auth actions --------------------------------------------------------
  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return 'Cloud sync is not configured for this build.';
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return error ? error.message : null;
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string) => {
    if (!supabase) return 'Cloud sync is not configured for this build.';
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { display_name: displayName.trim().slice(0, 80) },
        emailRedirectTo: window.location.href.split('#')[0],
      },
    });
    if (error) return error.message;
    if (!data.session) {
      return 'Account created. Check your inbox to confirm your email, then sign in.';
    }
    return null;
  }, []);

  const sendMagicLink = useCallback(async (email: string) => {
    if (!supabase) return 'Cloud sync is not configured for this build.';
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.href.split('#')[0] },
    });
    return error ? error.message : 'Magic link sent. Open it on this device to sign in.';
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    pushToast('info', 'Signed out. You are now in guest mode on this device.');
  }, [pushToast]);

  const value = useMemo<AppState>(
    () => ({
      mode: session && repo?.kind === 'supabase' ? 'cloud' : 'guest',
      cloudAvailable: isSupabaseConfigured,
      userEmail: session?.user?.email ?? null,
      ready,
      profile,
      submissions,
      mistakes,
      settings,
      toasts,
      pushToast,
      dismissToast,
      saveProfile: saveProfileAction,
      addSubmission: addSubmissionAction,
      recordMistakes,
      updateMistake: updateMistakeAction,
      deleteMistake: deleteMistakeAction,
      resetProgress: resetProgressAction,
      updateSettings,
      signIn,
      signUp,
      sendMagicLink,
      signOut,
    }),
    [
      session,
      repo,
      ready,
      profile,
      submissions,
      mistakes,
      settings,
      toasts,
      pushToast,
      dismissToast,
      saveProfileAction,
      addSubmissionAction,
      recordMistakes,
      updateMistakeAction,
      deleteMistakeAction,
      resetProgressAction,
      updateSettings,
      signIn,
      signUp,
      sendMagicLink,
      signOut,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
