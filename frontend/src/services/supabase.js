import { createClient } from '@supabase/supabase-js';

// The previous mock login treated failed credentials as success.
// Keep no fallback identity or privileged key; configuration failures fail closed.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
function publicKey(value) {
  if (!value) return false;
  if (value.startsWith('sb_publishable_')) return true;
  try {
    const raw = value.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(raw.padEnd(Math.ceil(raw.length / 4) * 4, '='))).role === 'anon';
  } catch { return false; }
}
export const authConfigured = Boolean(url && publicKey(key));
const client = authConfigured ? createClient(url, key) : null;
const unavailable = async () => ({ data: { session: null, user: null }, error: new Error('Authentication is not configured') });
export const supabase = client || {
  auth: {
    getSession: unavailable, signInWithPassword: unavailable, signUp: unavailable,
    signOut: unavailable,
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
};
