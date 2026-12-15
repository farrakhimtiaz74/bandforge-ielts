import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/** True only when both public environment variables are present. */
export const isSupabaseConfigured: boolean = url.length > 0 && anonKey.length > 0;

/**
 * Single shared client. Null when unconfigured, which switches the whole app
 * into guest (localStorage) mode. Only the public anon key is ever used here.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
      },
    })
  : null;

export const supabaseUrl = url;
export const supabaseAnonKey = anonKey;
