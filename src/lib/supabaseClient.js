import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && key ? createClient(url, key) : null;

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

export const OAUTH_PROVIDERS = [
  { id: 'google', label: 'Google' },
  { id: 'github', label: 'GitHub' },
  { id: 'facebook', label: 'Facebook' },
];

/** Provedores sociais ligados no painel do Supabase (Authentication → Sign In / Providers). */
export async function fetchEnabledProviders() {
  if (!url || !key) return [];
  try {
    const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    if (!response.ok) return [];
    const settings = await response.json();
    return OAUTH_PROVIDERS.filter((provider) => settings?.external?.[provider.id] === true);
  } catch {
    return [];
  }
}
