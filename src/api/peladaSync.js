import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import { attendanceRole, brasiliaDate } from '../../supabase/functions/_shared/peladaRecords.js';

export { attendanceRole };

const CLOUD_OFF =
  'Supabase não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY.';

export function planRosterMerge(localPlayers, remotePlayers) {
  const localIds = new Set((localPlayers || []).map((player) => player.id));
  const toInsertLocal = (remotePlayers || []).filter((player) => player?.id && !localIds.has(player.id));
  return { toInsertLocal, toUpsertRemote: localPlayers || [] };
}

async function callPelada(action, payload = {}) {
  if (!isSupabaseConfigured() || !supabase) {
    throw new Error(CLOUD_OFF);
  }
  const { data, error } = await supabase.functions.invoke('sync-pelada', {
    body: { action, ...payload },
  });
  if (error) {
    throw new Error(error.message || 'Falha ao sincronizar a pelada.');
  }
  if (data && typeof data === 'object' && data.ok === false) {
    throw new Error(data.error || 'Falha ao sincronizar a pelada.');
  }
  return data ?? { ok: true };
}

export function pullRemotePlayers() {
  return callPelada('pull').then((data) => data.players || []);
}

export function pushPlayers(players) {
  const rows = (players || []).filter((player) => player?.id && player?.name);
  if (rows.length === 0) return Promise.resolve({ ok: true, count: 0 });
  return callPelada('upsert', { players: rows });
}

export function deleteRemotePlayer(playerId) {
  return callPelada('delete', { playerId });
}

export function registerPelada(players, playedOn = brasiliaDate()) {
  return callPelada('register', {
    playedOn,
    players: players || [],
  });
}
