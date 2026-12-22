import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { authorizeSnapshotExport } from '../_shared/exportAllowList.js';
import { playedOnDate, playerRows, sessionLocation } from '../_shared/peladaRecords.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function bearerToken(header: string | null): string {
  if (!header) return '';
  const match = /^Bearer\s+(\S+)/i.exec(header.trim());
  return match?.[1] ?? '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'server misconfigured' }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid json body' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : '';
  if (!['pull', 'upsert', 'delete', 'register'].includes(action)) {
    return jsonResponse({ ok: false, error: 'invalid action' }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = bearerToken(req.headers.get('Authorization'));
  let user: { email?: string | null } | null = null;
  if (token) {
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (!userError && userData?.user) user = userData.user;
  }

  // A presença do dia é aberta: o app envia sem login. Elenco e remoções exigem e-mail autorizado.
  if (action !== 'register') {
    const decision = authorizeSnapshotExport(user, Deno.env.get('EXPORT_ALLOWED_EMAILS'));
    if (!decision.allowed) {
      return jsonResponse({ ok: false, error: decision.error }, decision.status);
    }
  }

  if (action === 'pull') {
    const { data, error } = await supabase
      .from('people')
      .select('id,name,joined_at,goalkeepers(goalkeeper_only,prefer_goalkeeper)');
    if (error) return jsonResponse({ ok: false, error: error.message }, 500);
    return jsonResponse({
      ok: true,
      players: (data || []).map((row) => {
        const flags = Array.isArray(row.goalkeepers) ? row.goalkeepers[0] : row.goalkeepers;
        return {
          id: row.id,
          name: row.name,
          goalkeeperOnly: Boolean(flags?.goalkeeper_only),
          preferGoalkeeper: Boolean(flags?.prefer_goalkeeper),
          joinedAt: row.joined_at,
        };
      }),
    });
  }

  if (action === 'delete') {
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    if (!playerId) return jsonResponse({ ok: false, error: 'playerId required' }, 400);
    const { error } = await supabase.from('people').delete().eq('id', playerId);
    if (error) return jsonResponse({ ok: false, error: error.message }, 500);
    return jsonResponse({ ok: true });
  }

  const rows = playerRows(Array.isArray(body.players) ? body.players : []);
  if (action === 'upsert') {
    if (rows.length === 0) return jsonResponse({ ok: true, count: 0 });
    const { error } = await supabase.rpc('sync_people', { p_people: rows });
    if (error) return jsonResponse({ ok: false, error: error.message }, 500);
    return jsonResponse({ ok: true, count: rows.length });
  }

  const { data: session, error: registerError } = await supabase.rpc('register_attendance', {
    p_played_on: playedOnDate(body.playedOn),
    p_location: sessionLocation(body.location),
    p_people: rows,
  });
  if (registerError || !session) {
    return jsonResponse({ ok: false, error: registerError?.message ?? 'register failed' }, 500);
  }

  return jsonResponse({ ok: true, peladaId: session.session_id, count: session.count });
});
