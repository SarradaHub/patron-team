/**
 * indexeddb.js — Camada de acesso a dados com IndexedDB
 *
 * Database: teamQueueDB (versão 3)
 * Stores: players, teams, matches, rounds, meta, player_stats
 *
 * Política: players.goals/assists ficam no registro para import/export.
 * As telas leem os gols e assistências em player_stats.
 */

import { validateMatchPlayerStats } from '../domain/playerStatRules.js';
import {
  getFieldRosterIds,
  isEligibleExternalGoalkeeper,
  isOnEitherFieldRoster,
  isOnFieldRosterForTeam,
  matchRosterIds,
} from '../domain/goalkeeperEligibility.js';
import { suggestNextMatch as computeSuggestNextMatch } from '../domain/nextMatchEngine.js';
import { planNextMatch, drawNeedsWinnerPick } from '../domain/postMatchFlow.js';
import { assertValidTeamSize, rosterMeetsTeamSize } from '../domain/teamSize.js';
import { sortWaitingTeamsForRound } from '../domain/waitingQueueOrder.js';
import { skillByPlayerId, sortIdsBySkill } from '../domain/skillLevel.js';
import {
  buildTeamLabelById,
  nextFreeLabelIndex,
  shirtLabelChanges,
} from '../domain/teamLabels.js';

const DB_NAME = 'teamQueueDB';
const DB_VERSION = 4;

const EXPORT_SCHEMA_VERSION = 3;

let broadcastChannel = null;
try {
  broadcastChannel = new BroadcastChannel('team-queue-sync');
} catch {
  console.warn('BroadcastChannel não disponível neste ambiente.');
}

function notifyChange(type) {
  if (broadcastChannel) {
    broadcastChannel.postMessage({ type, timestamp: Date.now() });
  }
}

let dbInstance = null;

export function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      const oldVersion = event.oldVersion;
      const tx = event.target.transaction;

      if (oldVersion < 1) {
        const playersStore = db.createObjectStore('players', { keyPath: 'id' });
        playersStore.createIndex('joinedAt', 'joinedAt', { unique: false });
        playersStore.createIndex('status', 'status', { unique: false });
        const teamsStore = db.createObjectStore('teams', { keyPath: 'id' });
        teamsStore.createIndex('status', 'status', { unique: false });
        db.createObjectStore('matches', { keyPath: 'id' });
      }

      if (oldVersion < 2 && oldVersion >= 1) {
        const playersStore = tx.objectStore('players');
        const cursorReq = playersStore.openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const player = cursor.value;
            if (player.goals === undefined) player.goals = 0;
            if (player.assists === undefined) player.assists = 0;
            cursor.update(player);
            cursor.continue();
          }
        };
      }

      if (oldVersion < 3) {
        if (!db.objectStoreNames.contains('rounds')) {
          db.createObjectStore('rounds', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('player_stats')) {
          const ps = db.createObjectStore('player_stats', { keyPath: 'id' });
          ps.createIndex('matchId', 'matchId', { unique: false });
          ps.createIndex('roundId', 'roundId', { unique: false });
        }

        const teamsStore = tx.objectStore('teams');
        if (!teamsStore.indexNames.contains('roundId')) {
          teamsStore.createIndex('roundId', 'roundId', { unique: false });
        }
        const matchesStore = tx.objectStore('matches');
        if (!matchesStore.indexNames.contains('roundId')) {
          matchesStore.createIndex('roundId', 'roundId', { unique: false });
        }

        const roundId = crypto.randomUUID();
        const ts = Date.now();
        const now = new Date(ts).toISOString();
        const defaultRound = {
          id: roundId,
          name: `Rodada ${new Date(ts).toLocaleString('pt-BR')}`,
          createdAt: now,
          updatedAt: now,
          status: 'active',
        };
        tx.objectStore('rounds').add(defaultRound);
        tx.objectStore('meta').put({ key: 'activeRoundId', value: roundId });

        const teamsGetAll = teamsStore.getAll();
        teamsGetAll.onsuccess = () => {
          for (const t of teamsGetAll.result) {
            t.roundId = roundId;
            if (t.isBlocked === undefined) t.isBlocked = false;
            teamsStore.put(t);
          }
        };

        const matchesGetAll = matchesStore.getAll();
        matchesGetAll.onsuccess = () => {
          for (const m of matchesGetAll.result) {
            m.roundId = roundId;
            if (m.result == null) {
              m.status = 'scheduled';
            } else {
              m.status = 'finalized';
              m.draw = m.result === 'draw';
              if (m.result === 'A_win') m.winningTeamId = m.teamA;
              else if (m.result === 'B_win') m.winningTeamId = m.teamB;
              else m.winningTeamId = null;
            }
            matchesStore.put(m);
          }
        };
      }

      if (oldVersion < 4 && oldVersion >= 1) {
        const cursorReq = tx.objectStore('players').openCursor();
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          if (cursor.value.status === 'injured') {
            cursor.update({ ...cursor.value, status: 'tired' });
          }
          cursor.continue();
        };
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };
    request.onerror = () => reject(request.error);
  });
}

export function closeDB() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---------- Meta / rodadas ----------

async function metaGet(key) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  const row = await promisify(tx.objectStore('meta').get(key));
  return row ? row.value : null;
}

async function metaSet(key, value) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getActiveRoundId() {
  return metaGet('activeRoundId');
}

export async function setActiveRoundId(roundId) {
  await metaSet('activeRoundId', roundId);
  notifyChange('active_round_changed');
}

/** Rótulo padrão da rodada com instante único (Date.now). */
export function defaultRoundLabel() {
  const ts = Date.now();
  return `Rodada ${new Date(ts).toLocaleString('pt-BR')}`;
}

/** Garante meta activeRoundId (ex.: após import antigo sem meta). */
export async function ensureDefaultActiveRound() {
  let id = await getActiveRoundId();
  if (id) {
    const r = await getRound(id);
    if (r) return id;
  }
  const rounds = await getRounds();
  if (rounds.length === 0) {
    const created = await createRound();
    return created.id;
  }
  await setActiveRoundId(rounds[0].id);
  return rounds[0].id;
}

export async function createRound(name) {
  const ts = Date.now();
  const nowIso = new Date(ts).toISOString();
  const label =
    name != null && String(name).trim() ? String(name).trim() : defaultRoundLabel();
  const db = await openDB();
  const round = {
    id: crypto.randomUUID(),
    name: label,
    createdAt: nowIso,
    updatedAt: nowIso,
    status: 'active',
  };
  const tx = db.transaction('rounds', 'readwrite');
  tx.objectStore('rounds').add(round);
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await setActiveRoundId(round.id);
  notifyChange('round_created');
  return round;
}

export async function getRounds() {
  const db = await openDB();
  const tx = db.transaction('rounds', 'readonly');
  const all = await promisify(tx.objectStore('rounds').getAll());
  return all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function getRound(roundId) {
  const db = await openDB();
  const tx = db.transaction('rounds', 'readonly');
  return promisify(tx.objectStore('rounds').get(roundId));
}

/** Grava `rounds.name`. Vazio volta ao rótulo com data. Não muda o schema. */
export async function updateRoundName(roundId, name) {
  if (!roundId) throw new Error('Rodada não encontrada.');
  const trimmed = name != null ? String(name).trim() : '';
  const label = trimmed || defaultRoundLabel();
  const db = await openDB();
  const tx = db.transaction('rounds', 'readwrite');
  const store = tx.objectStore('rounds');
  const round = await promisify(store.get(roundId));
  if (!round) throw new Error('Rodada não encontrada.');
  round.name = label;
  round.updatedAt = new Date().toISOString();
  store.put(round);
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyChange('round_renamed');
  return round;
}

// ---------- Jogadores ----------

export async function addPlayer(name, { goalkeeperOnly = false } = {}) {
  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new Error('Nome do jogador é obrigatório.');
  }

  const db = await openDB();
  const gkOnly = Boolean(goalkeeperOnly);
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');

  const player = await new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const cursorReq = store.index('joinedAt').openCursor(null, 'prev');
    cursorReq.onerror = () => fail(cursorReq.error);
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      let joinedMs = Date.now();
      if (cursor?.value?.joinedAt) {
        const lastMs = Date.parse(cursor.value.joinedAt);
        if (!Number.isNaN(lastMs)) {
          joinedMs = Math.max(joinedMs, lastMs + 1);
        }
      }
      const created = {
        id: crypto.randomUUID(),
        name: name.trim(),
        status: 'available',
        joinedAt: new Date(joinedMs).toISOString(),
        goals: 0,
        assists: 0,
        preferGoalkeeper: gkOnly,
        goalkeeperOnly: gkOnly,
      };
      store.add(created);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        notifyChange('player_added');
        resolve(created);
      };
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error || new Error('Transação abortada.'));
  });

  return player;
}

export async function getPlayers(orderByJoinedAt = true) {
  const db = await openDB();
  const tx = db.transaction('players', 'readonly');
  const store = tx.objectStore('players');

  return new Promise((resolve, reject) => {
    let request;
    if (orderByJoinedAt) {
      request = store.index('joinedAt').openCursor(null, 'next');
    } else {
      request = store.openCursor();
    }
    const results = [];
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        results.push(cursor.value);
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    request.onerror = () => reject(request.error);
  });
}

export async function updatePlayerProfile(
  playerId,
  { name, preferGoalkeeper, goalkeeperOnly } = {}
) {
  const hasName = typeof name === 'string';
  const hasPreferGoalkeeper = typeof preferGoalkeeper === 'boolean';
  const hasGoalkeeperOnly = typeof goalkeeperOnly === 'boolean';
  if (!hasName && !hasPreferGoalkeeper && !hasGoalkeeperOnly) {
    throw new Error('Nada para atualizar no jogador.');
  }
  if (hasName && !name.trim()) {
    throw new Error('Nome do jogador é obrigatório.');
  }
  const db = await openDB();
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');
  return new Promise((resolve, reject) => {
    const g = store.get(playerId);
    g.onsuccess = () => {
      const p = g.result;
      if (!p) {
        tx.abort();
        reject(new Error('Jogador não encontrado.'));
        return;
      }
      if (hasName) p.name = name.trim();
      if (hasGoalkeeperOnly) {
        p.goalkeeperOnly = goalkeeperOnly;
        if (goalkeeperOnly) p.preferGoalkeeper = true;
      } else if (hasPreferGoalkeeper && !p.goalkeeperOnly) {
        p.preferGoalkeeper = preferGoalkeeper;
      }
      store.put(p);
    };
    g.onerror = () => reject(g.error);
    tx.oncomplete = () => {
      notifyChange('player_updated');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function updatePlayerName(playerId, name) {
  return updatePlayerProfile(playerId, { name });
}

function rosterRecord(player) {
  return {
    id: player.id,
    name: player.name,
    status: 'available',
    joinedAt: player.joinedAt || new Date().toISOString(),
    goals: 0,
    assists: 0,
    preferGoalkeeper: Boolean(player.preferGoalkeeper || player.goalkeeperOnly),
    goalkeeperOnly: Boolean(player.goalkeeperOnly),
  };
}

export async function ensurePlayerRecord(player) {
  if (!player?.id || !player?.name) return false;
  const db = await openDB();
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');
  const existing = await promisify(store.get(player.id));
  if (existing) return false;
  store.add(rosterRecord(player));
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyChange('player_ensured');
  return true;
}

export async function upsertRosterPlayer(player) {
  if (!player?.id || !String(player?.name || '').trim()) {
    throw new Error('Jogador sem id ou nome.');
  }
  const db = await openDB();
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');
  const existing = await promisify(store.get(player.id));
  if (existing) {
    existing.name = String(player.name).trim();
    existing.goalkeeperOnly = Boolean(player.goalkeeperOnly);
    existing.preferGoalkeeper = Boolean(player.preferGoalkeeper || player.goalkeeperOnly);
    if (player.joinedAt) existing.joinedAt = player.joinedAt;
    store.put(existing);
  } else {
    store.add(rosterRecord({ ...player, name: String(player.name).trim() }));
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyChange(existing ? 'player_updated' : 'player_upserted');
}

// ---------- Times ----------

/**
 * Lista times, opcionalmente filtrados por rodada (índice roundId).
 */
export async function getTeams(roundId = null) {
  const db = await openDB();
  const tx = db.transaction('teams', 'readonly');
  const store = tx.objectStore('teams');
  if (roundId) {
    return new Promise((resolve, reject) => {
      const req = store.index('roundId').getAll(roundId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
  return promisify(store.getAll());
}

function enrichMatchRecord(match) {
  const m = { ...match };
  if (!m.result) {
    m.draw = false;
    m.winningTeamId = null;
    return m;
  }
  m.draw = m.result === 'draw';
  if (m.result === 'A_win') m.winningTeamId = m.teamA;
  else if (m.result === 'B_win') m.winningTeamId = m.teamB;
  else m.winningTeamId = null;
  return m;
}

function sortPlayersByJoinedAtThenId(a, b) {
  const ta = new Date(a.joinedAt).getTime();
  const tb = new Date(b.joinedAt).getTime();
  if (ta !== tb) return ta - tb;
  return String(a.id).localeCompare(String(b.id));
}

function maxJoinedAtMsFromPlayerMap(playerMap) {
  let maxMs = 0;
  for (const p of Object.values(playerMap)) {
    if (!p?.joinedAt) continue;
    const t = Date.parse(p.joinedAt);
    if (!Number.isNaN(t)) maxMs = Math.max(maxMs, t);
  }
  return maxMs;
}

/** Próximo slot temporal depois do fim atual da fila (joinedAt). */
function nextRequeueSlotMs(playerMap) {
  return Math.max(Date.now(), maxJoinedAtMsFromPlayerMap(playerMap) + 1);
}

/** joinedAt ISO no fim da fila global; exclui um jogador do cálculo (ex.: vítima). */
function joinedAtIsoEndOfQueueExcluding(playerMap, excludePlayerId) {
  const filtered = {};
  const ex = String(excludePlayerId);
  for (const [k, v] of Object.entries(playerMap)) {
    if (String(k) !== ex) filtered[k] = v;
  }
  return new Date(nextRequeueSlotMs(filtered)).toISOString();
}

/**
 * Volta jogadores ao fim da fila global preservando ordem do array (1 ms entre cada).
 * @returns {number} próximo ms livre após o último atribuído
 */
function rejoinPlayersToQueuePreservingOrder(playerMap, playerIdsInOrder, startSlotMs) {
  let slot = startSlotMs;
  for (const pid of playerIdsInOrder || []) {
    const p = playerMap[pid] ?? playerMap[String(pid)];
    if (!p) continue;
    p.status = 'available';
    p.joinedAt = new Date(slot).toISOString();
    slot += 1;
  }
  return slot;
}

/** Só atualiza joinedAt em ordem (ex.: elenco in_field). */
function stampJoinedAtStagger(playerMap, playerIdsInOrder, startSlotMs) {
  let slot = startSlotMs;
  for (const pid of playerIdsInOrder || []) {
    const p = playerMap[pid];
    if (!p) continue;
    p.joinedAt = new Date(slot).toISOString();
    slot += 1;
  }
  return slot;
}

/** Só goleiro: fora da fila de linha e da formação automática / substituição em campo. */
function isGoalkeeperOnlyPlayer(p) {
  return Boolean(p?.goalkeeperOnly);
}

function sortRosterIdsByJoinedAt(ids, playerById) {
  return [...(ids || [])].sort((pa, pb) => {
    const a = playerById[String(pa)] ?? playerById[pa];
    const b = playerById[String(pb)] ?? playerById[pb];
    if (!a?.joinedAt && !b?.joinedAt) return String(pa).localeCompare(String(pb));
    const ta = a?.joinedAt ? new Date(a.joinedAt).getTime() : Infinity;
    const tb = b?.joinedAt ? new Date(b.joinedAt).getTime() : Infinity;
    if (ta !== tb) return ta - tb;
    return String(pa).localeCompare(String(pb));
  });
}

function isStatusAvailable(v) {
  if (v === 'available') return true;
  if (typeof v === 'string' && v.toLowerCase() === 'available') return true;
  return false;
}

/** Primeiro do elenco na ordem do card (joinedAt crescente) entre disponiveis. */
function pickFirstAvailableFromRoster(orderedIdsAsc, playerById) {
  for (let i = 0; i < orderedIdsAsc.length; i += 1) {
    const pid = orderedIdsAsc[i];
    const p = playerById[String(pid)] ?? playerById[pid];
    if (p && isStatusAvailable(p.status) && !isGoalkeeperOnlyPlayer(p)) return pid;
  }
  return null;
}

/**
 * Jogador pode preencher vaga no último waiting vindo da “rua” (fora de elenco).
 * Aceita status legado vazio; rejeita lesionado/cansado/em campo.
 */
function canFillWaitingFromBench(p) {
  if (isGoalkeeperOnlyPlayer(p)) return false;
  const s = p?.status;
  if (s === 'in_field' || s === 'injured' || s === 'tired') return false;
  if (isStatusAvailable(s)) return true;
  if (s == null || s === '') return true;
  if (typeof s === 'string' && ['injured', 'tired', 'in_field'].includes(s.toLowerCase())) {
    return false;
  }
  return false;
}

function rosterPlayerIdsSetForRound(allTeams, roundId) {
  const s = new Set();
  for (const t of allTeams) {
    if (t.roundId !== roundId) continue;
    for (const pid of t.players || []) {
      if (pid != null && pid !== '') s.add(String(pid));
    }
  }
  return s;
}

/**
 * Após retirar o substituto do 1º waiting: cada time recebe o 1º disponível do elenco do seguinte
 * (ordem do card). O último waiting tenta receber o 1º da fila global fora de elenco; se não houver,
 * dissolve o último time da fila (jogadores voltam à fila na ordem do card), liberando o elenco.
 * @returns {Set<string>} ids de jogadores que precisam de playersStore.put após a cascata
 */
function cascadeWaitingTeamsAfterFieldSubstitution(
  allTeams,
  waitingSorted,
  playerById,
  allPlayersArr,
  roundId,
  subId
) {
  const playersToPut = new Set();

  if (!waitingSorted.length) {
    throw new Error('Cascata: lista de times em espera vazia.');
  }

  const W = waitingSorted;
  const t0 = W[0];
  t0.players = (t0.players || []).filter((id) => String(id) !== String(subId));

  for (let i = 0; i < W.length - 1; i += 1) {
    const recipient = W[i];
    const donor = W[i + 1];
    const orderedDonor = sortRosterIdsByJoinedAt(donor.players || [], playerById);
    const moved = pickFirstAvailableFromRoster(orderedDonor, playerById);
    if (!moved) {
      throw new Error(
        'Cascata: não há jogador disponível no time seguinte da fila para subir o elenco.'
      );
    }
    donor.players = (donor.players || []).filter((id) => String(id) !== String(moved));
    recipient.players = [...(recipient.players || []), moved];
  }

  const last = W[W.length - 1];
  const onRoster = rosterPlayerIdsSetForRound(allTeams, roundId);
  const subStr = String(subId);
  const freeCandidates = allPlayersArr
    .filter(
      (p) =>
        canFillWaitingFromBench(p) &&
        !onRoster.has(String(p.id)) &&
        String(p.id) !== subStr
    )
    .sort(sortPlayersByJoinedAtThenId);

  const freePick = freeCandidates[0];
  if (!freePick) {
    const victim = W[W.length - 1];
    const ids = [...(victim.players || [])];
    rejoinPlayersToQueuePreservingOrder(playerById, ids, nextRequeueSlotMs(playerById));
    for (const pid of ids) playersToPut.add(String(pid));
    victim.players = [];
    return playersToPut;
  }
  last.players = [...(last.players || []), freePick.id];
  return playersToPut;
}

/** Maior `waitingOrder` entre times `waiting` da rodada (0 se nenhum). */
function maxWaitingOrderForRound(teams, roundId) {
  let m = 0;
  for (const t of teams) {
    if (t.roundId !== roundId || t.status !== 'waiting') continue;
    const n = Number(t.waitingOrder);
    if (!Number.isNaN(n) && n > m) m = n;
  }
  return m;
}

function stripWaitingQueueFields(team) {
  if (!team) return team;
  delete team.waitingOrder;
  delete team.enteredWaitingAt;
  return team;
}

/**
 * Forma um time na rodada:
 * 1) Pool: jogadores `available` que não estão em time `in_field`.
 *    Podem estar em time `waiting` incompleto (fragmento) para serem absorvidos no novo time.
 *    Se o novo time será `waiting` (já há 2 em campo ou fila de espera), jogadores já alocados em
 *    times `waiting` com elenco completo (>= size) ficam fora do pool — evita “reformar” o mesmo
 *    time em vez de usar a fila livre.
 * 2) Ordena por joinedAt + id (mesma regra da lista “Fila de Jogadores”) e pega os `size` primeiros.
 * 3) Retira esses ids dos elencos `waiting` afetados; insere o novo time.
 * 4) Se não houver jogadores suficientes, falha sem gravar alterações parciais.
 */
export async function formTeam(size, roundId) {
  if (!roundId) throw new Error('roundId é obrigatório.');
  assertValidTeamSize(size);

  const db = await openDB();
  const tx = db.transaction(['players', 'teams', 'rounds'], 'readwrite');
  const playersStore = tx.objectStore('players');
  const teamsStore = tx.objectStore('teams');
  const roundsStore = tx.objectStore('rounds');

  return new Promise((resolve, reject) => {
    let settled = false;
    const safeReject = (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };
    const safeResolve = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const roundReq = roundsStore.get(roundId);
    roundReq.onsuccess = () => {
      if (!roundReq.result) {
        tx.abort();
        safeReject(new Error('Rodada não encontrada.'));
        return;
      }

      const teamsReq = teamsStore.index('roundId').getAll(roundId);
      teamsReq.onsuccess = () => {
        const roundTeamsSnapshot = teamsReq.result || [];
        const playersReq = playersStore.getAll();
        playersReq.onsuccess = () => {
          try {
            const rawPlayers = playersReq.result || [];
            const mutablePlayers = rawPlayers.map((p) => ({ ...p }));
            const playerById = Object.fromEntries(mutablePlayers.map((p) => [p.id, p]));

            const isOnInFieldRoster = (playerId) =>
              roundTeamsSnapshot.some(
                (t) => t.status === 'in_field' && (t.players || []).includes(playerId)
              );

            const inFieldBefore = roundTeamsSnapshot.filter(
              (t) => t.roundId === roundId && t.status === 'in_field'
            ).length;
            const hasWaitingTeams = roundTeamsSnapshot.some(
              (t) => t.roundId === roundId && t.status === 'waiting'
            );
            const asWaiting =
              inFieldBefore >= 2 || (hasWaitingTeams && inFieldBefore >= 1);

            const isOnCompleteWaitingRoster = (playerId) =>
              roundTeamsSnapshot.some(
                (t) =>
                  t.roundId === roundId &&
                  t.status === 'waiting' &&
                  (t.players || []).length >= size &&
                  (t.players || []).includes(playerId)
              );

            const formationPool = mutablePlayers
              .filter((p) => {
                if (isGoalkeeperOnlyPlayer(p)) return false;
                if (p.status !== 'available' || isOnInFieldRoster(p.id)) return false;
                if (asWaiting && isOnCompleteWaitingRoster(p.id)) return false;
                return true;
              })
              .sort(sortPlayersByJoinedAtThenId);

            const selected = [];
            const seen = new Set();

            const nextWaitingOrder = asWaiting
              ? maxWaitingOrderForRound(roundTeamsSnapshot, roundId) + 1
              : undefined;

            const tryAdd = (playerId) => {
              if (selected.length >= size || seen.has(playerId)) return;
              const pl = playerById[playerId];
              if (!pl || pl.status !== 'available') return;
              seen.add(playerId);
              selected.push(playerId);
              pl.status = asWaiting ? 'available' : 'in_field';
            };

            for (const p of formationPool) {
              if (selected.length >= size) break;
              tryAdd(p.id);
            }

            if (selected.length === 0) {
              safeReject(
                new Error(
                  'Nenhum jogador disponível na fila. Adicione jogadores ou aguarde retorno à fila.'
                )
              );
              return;
            }

            if (selected.length < size) {
              safeReject(
                new Error(
                  `Jogadores insuficientes para formar um time de ${size}. Necessário: ${size}, disponível: ${selected.length}.`
                )
              );
              return;
            }

            const emptiedTeamIds = new Set();
            for (const t of roundTeamsSnapshot) {
              if (t.status !== 'waiting') continue;
              const prev = t.players || [];
              const remaining = prev.filter((pid) => !selected.includes(pid));
              if (remaining.length === prev.length) continue;
              if (remaining.length === 0) {
                emptiedTeamIds.add(t.id);
                teamsStore.delete(t.id);
              } else {
                teamsStore.put({ ...t, players: remaining });
              }
            }

            for (const pid of selected) {
              playersStore.put(playerById[pid]);
            }

            const nowIso = new Date().toISOString();
            const team = {
              id: crypto.randomUUID(),
              roundId,
              players: selected,
              status: asWaiting ? 'waiting' : 'in_field',
              isBlocked: false,
              createdAt: nowIso,
              labelIndex: nextFreeLabelIndex(
                roundTeamsSnapshot.filter((t) => !emptiedTeamIds.has(t.id))
              ),
              ...(asWaiting && {
                enteredWaitingAt: nowIso,
                waitingOrder: nextWaitingOrder,
              }),
            };
            teamsStore.add(team);

            tx.oncomplete = () => {
              notifyChange('team_formed');
              safeResolve(team);
            };
          } catch (err) {
            tx.abort();
            safeReject(err);
          }
        };
        playersReq.onerror = () => safeReject(playersReq.error);
      };
      teamsReq.onerror = () => safeReject(teamsReq.error);
    };
    roundReq.onerror = () => safeReject(roundReq.error);
    tx.onerror = () => safeReject(tx.error);
    tx.onabort = () => safeReject(tx.error || new Error('Transação abortada.'));
  });
}

function isFormTeamQueueExhaustedError(err) {
  const msg = err?.message || '';
  return (
    msg.includes('Jogadores insuficientes para formar um time') ||
    msg.includes('Nenhum jogador disponível na fila')
  );
}

/**
 * Chama `formTeam` em sequência até não haver jogadores suficientes para mais um time completo.
 * @returns {Promise<Array<object>>} times criados (pode ser vazio só se o primeiro `formTeam` falhar)
 */
export async function formAllTeamsPossible(size, roundId) {
  const created = [];
  let lastErr = null;
  for (;;) {
    try {
      const team = await formTeam(size, roundId);
      created.push(team);
    } catch (err) {
      lastErr = err;
      if (isFormTeamQueueExhaustedError(err)) break;
      throw err;
    }
  }
  if (created.length === 0 && lastErr) throw lastErr;
  return created;
}

/**
 * Redistribui jogadores entre times em campo não bloqueados da rodada (round-robin).
 */
export async function rebalanceTeams(roundId, { activeTeamsOnly = true } = {}) {
  const globalStats = await getGlobalPlayerStatistics();
  const skillById = skillByPlayerId(globalStats);
  const db = await openDB();
  const playerById = Object.fromEntries(
    (await promisify(db.transaction('players', 'readonly').objectStore('players').getAll())).map(
      (p) => [String(p.id), p]
    )
  );
  const tx = db.transaction('teams', 'readwrite');
  const teamsStore = tx.objectStore('teams');

  return new Promise((resolve, reject) => {
    const idx = teamsStore.index('roundId');
    const req = idx.getAll(roundId);
    req.onsuccess = () => {
      let teams = req.result || [];
      teams = teams.filter((t) => t.status === 'in_field');
      if (activeTeamsOnly) {
        teams = teams.filter((t) => !t.isBlocked);
      }
      teams.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

      if (teams.length === 0) {
        tx.abort();
        reject(new Error('Nenhum time em campo para rebalancear.'));
        return;
      }

      const playerIdsOrdered = sortIdsBySkill(
        teams.flatMap((t) => t.players || []),
        skillById,
        playerById
      );

      const n = teams.length;
      const nextPlayers = teams.map(() => []);

      playerIdsOrdered.forEach((pid, i) => {
        nextPlayers[i % n].push(pid);
      });

      for (let i = 0; i < teams.length; i += 1) {
        teams[i].players = nextPlayers[i];
        teamsStore.put(teams[i]);
      }

      tx.oncomplete = () => {
        notifyChange('teams_rebalanced');
        resolve(teams);
      };
    };
    req.onerror = () => reject(req.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

export async function toggleTeamBlocked(teamId) {
  const db = await openDB();
  const tx = db.transaction('teams', 'readwrite');
  const store = tx.objectStore('teams');
  return new Promise((resolve, reject) => {
    const g = store.get(teamId);
    g.onsuccess = () => {
      const t = g.result;
      if (!t) {
        tx.abort();
        reject(new Error('Time não encontrado.'));
        return;
      }
      t.isBlocked = !t.isBlocked;
      store.put(t);
    };
    tx.oncomplete = () => {
      notifyChange('team_toggled');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateTeamDisplayName(teamId, displayName) {
  const db = await openDB();
  const tx = db.transaction('teams', 'readwrite');
  const store = tx.objectStore('teams');
  return new Promise((resolve, reject) => {
    const g = store.get(teamId);
    g.onsuccess = () => {
      const t = g.result;
      if (!t) {
        tx.abort();
        reject(new Error('Time não encontrado.'));
        return;
      }
      if (displayName == null || (typeof displayName === 'string' && !displayName.trim())) {
        delete t.displayName;
      } else if (typeof displayName === 'string') {
        t.displayName = displayName.trim();
      } else {
        tx.abort();
        reject(new Error('displayName inválido.'));
        return;
      }
      store.put(t);
    };
    g.onerror = () => reject(g.error);
    tx.oncomplete = () => {
      notifyChange('team_updated');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Substitui o elenco do time (ordem preservada). Jogadores que saem voltam à fila global
 * (`available`, novo joinedAt). Novos no elenco devem estar livres (não em outro time da rodada)
 * e com status adequado; quem já estava no elenco pode ser reordenado.
 * Partidas agendadas envolvendo este time têm stats rascunho limpas se o elenco mudar.
 * @param {string[]} nextPlayerIds — ids únicos, ordem do card
 * @param {object} [options] — { teamSize } para validar elenco mínimo se houver partida agendada
 */
export async function updateTeamRoster(teamId, nextPlayerIds, roundId, options = {}) {
  if (!roundId) throw new Error('roundId é obrigatório.');
  const teamSize = options.teamSize ?? 5;
  if (!Array.isArray(nextPlayerIds) || nextPlayerIds.length === 0) {
    throw new Error('O elenco deve ter pelo menos um jogador.');
  }
  const seen = new Set();
  for (const id of nextPlayerIds) {
    if (seen.has(id)) {
      throw new Error('Elenco não pode ter jogadores repetidos.');
    }
    seen.add(id);
  }

  const db = await openDB();
  const tx = db.transaction(['teams', 'players', 'matches', 'player_stats'], 'readwrite');
  const teamsStore = tx.objectStore('teams');
  const playersStore = tx.objectStore('players');
  const matchesStore = tx.objectStore('matches');
  const statsStore = tx.objectStore('player_stats');

  return new Promise((resolve, reject) => {
    const teamReq = teamsStore.get(teamId);
    teamReq.onsuccess = () => {
      const team = teamReq.result;
      if (!team || team.roundId !== roundId) {
        tx.abort();
        reject(new Error('Time não encontrado nesta rodada.'));
        return;
      }

      const teamsRoundReq = teamsStore.index('roundId').getAll(roundId);
      teamsRoundReq.onsuccess = () => {
        const roundTeams = teamsRoundReq.result || [];
        const playersReq = playersStore.getAll();
        playersReq.onsuccess = () => {
          const rawPlayers = playersReq.result || [];
          const playerMap = Object.fromEntries(rawPlayers.map((p) => [p.id, { ...p }]));

          const oldRoster = [...(team.players || [])];
          const oldSet = new Set(oldRoster);

          const otherTeamsRoster = new Set();
          for (const t of roundTeams) {
            if (t.id === teamId) continue;
            for (const pid of t.players || []) {
              otherTeamsRoster.add(pid);
            }
          }

          const rosterChanged =
            JSON.stringify(nextPlayerIds) !== JSON.stringify(oldRoster);

          for (const pid of nextPlayerIds) {
            const p = playerMap[pid];
            if (!p) {
              tx.abort();
              reject(new Error(`Jogador não encontrado: ${pid}.`));
              return;
            }
            if (otherTeamsRoster.has(pid)) {
              tx.abort();
              reject(new Error('Um ou mais jogadores já estão em outro time nesta rodada.'));
              return;
            }
            if (oldSet.has(pid)) continue;
            if (!isStatusAvailable(p.status)) {
              tx.abort();
              reject(
                new Error(
                  'Só é possível incluir jogadores disponíveis na fila (não lesionados, cansados ou em outro time em campo).'
                )
              );
              return;
            }
          }

          const matchesRoundReq = matchesStore.index('roundId').getAll(roundId);
          matchesRoundReq.onsuccess = () => {
            const roundMatches = matchesRoundReq.result || [];
            const schedInvolving = roundMatches.filter(
              (m) =>
                m.status === 'scheduled' &&
                (m.teamA === teamId || m.teamB === teamId)
            );
            if (schedInvolving.length > 0 && nextPlayerIds.length < teamSize) {
              tx.abort();
              reject(
                new Error(
                  `Com partida agendada, o elenco precisa de pelo menos ${teamSize} jogador(es).`
                )
              );
              return;
            }

            const targetStatus = team.status === 'in_field' ? 'in_field' : 'available';
            const removedIds = oldRoster.filter((pid) => !seen.has(pid));
            rejoinPlayersToQueuePreservingOrder(
              playerMap,
              removedIds,
              nextRequeueSlotMs(playerMap)
            );
            for (const pid of removedIds) {
              const p = playerMap[pid] ?? playerMap[String(pid)];
              if (p) playersStore.put(p);
            }

            for (const pid of nextPlayerIds) {
              const p = playerMap[pid];
              p.status = targetStatus;
              playersStore.put(p);
            }

            const updatedTeam = { ...team, players: [...nextPlayerIds] };
            teamsStore.put(updatedTeam);

            const finish = () => {
              tx.oncomplete = () => {
                notifyChange('team_roster_updated');
                resolve(updatedTeam);
              };
            };

            if (!rosterChanged || schedInvolving.length === 0) {
              finish();
              return;
            }

            let i = 0;
            const runClear = () => {
              if (i >= schedInvolving.length) {
                finish();
                return;
              }
              deletePlayerStatsByMatchCursor(
                statsStore,
                schedInvolving[i].id,
                () => {
                  i += 1;
                  runClear();
                },
                reject
              );
            };
            runClear();
          };
          matchesRoundReq.onerror = () => reject(matchesRoundReq.error);
        };
        playersReq.onerror = () => reject(playersReq.error);
      };
      teamsRoundReq.onerror = () => reject(teamsRoundReq.error);
    };
    teamReq.onerror = () => reject(teamReq.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

/**
 * Remove jogador do banco: tira de todos os elencos, apaga player_stats dele, apaga times vazios.
 */
export async function deletePlayerPermanently(playerId) {
  const db = await openDB();
  const tx = db.transaction(['players', 'teams', 'player_stats'], 'readwrite');
  const playersStore = tx.objectStore('players');
  const teamsStore = tx.objectStore('teams');
  const statsStore = tx.objectStore('player_stats');
  const idStr = String(playerId);

  return new Promise((resolve, reject) => {
    const pReq = playersStore.get(playerId);
    pReq.onsuccess = () => {
      if (!pReq.result) {
        tx.abort();
        reject(new Error('Jogador não encontrado.'));
        return;
      }

      const teamsReq = teamsStore.getAll();
      teamsReq.onsuccess = () => {
        const allTeams = teamsReq.result || [];
        for (const t of allTeams) {
          const orig = t.players || [];
          const next = orig.filter((pid) => String(pid) !== idStr);
          if (next.length === orig.length) continue;
          if (next.length === 0) {
            teamsStore.delete(t.id);
          } else {
            teamsStore.put({ ...t, players: next });
          }
        }

        const statsReq = statsStore.getAll();
        statsReq.onsuccess = () => {
          for (const row of statsReq.result || []) {
            if (String(row.playerId) === idStr) {
              statsStore.delete(row.id);
            }
          }
          playersStore.delete(playerId);
          tx.oncomplete = () => {
            notifyChange('player_deleted');
            resolve();
          };
        };
        statsReq.onerror = () => reject(statsReq.error);
      };
      teamsReq.onerror = () => reject(teamsReq.error);
    };
    pReq.onerror = () => reject(pReq.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

export const TEAM_IN_MATCH_DELETE_MESSAGE =
  'Este time está em uma partida. Use Excluir na partida antes de excluir o time.';

/** Verdadeiro se alguma partida (qualquer status ou rodada) lista este time como lado A ou B. */
export async function teamDeleteBlockedByMatch(teamId) {
  const db = await openDB();
  const readTx = db.transaction('matches', 'readonly');
  const matches = await promisify(readTx.objectStore('matches').getAll());
  return (matches || []).some((m) => m.teamA === teamId || m.teamB === teamId);
}

/**
 * Apaga time se não houver partida (qualquer status) referenciando teamA/teamB.
 * Jogadores do elenco voltam à fila (`available` + joinedAt), como em dissolver time após partida.
 */
export async function deleteTeam(teamId) {
  if (await teamDeleteBlockedByMatch(teamId)) {
    throw new Error(TEAM_IN_MATCH_DELETE_MESSAGE);
  }

  const db = await openDB();
  const writeTx = db.transaction(['teams', 'players'], 'readwrite');
  const teamsStore = writeTx.objectStore('teams');
  const playersStore = writeTx.objectStore('players');
  return new Promise((resolve, reject) => {
    const tReq = teamsStore.get(teamId);
    tReq.onsuccess = () => {
      const team = tReq.result;
      if (!team) {
        writeTx.abort();
        reject(new Error('Time não encontrado.'));
        return;
      }
      const roster = team.players || [];
      const pAll = playersStore.getAll();
      pAll.onsuccess = () => {
        const raw = pAll.result || [];
        const playerMap = Object.fromEntries(raw.map((p) => [p.id, { ...p }]));
        const startSlot = nextRequeueSlotMs(playerMap);
        rejoinPlayersToQueuePreservingOrder(playerMap, roster, startSlot);
        for (const pid of roster) {
          const p = playerMap[pid];
          if (p) playersStore.put(p);
        }
        teamsStore.delete(teamId);
        writeTx.oncomplete = () => {
          notifyChange('team_deleted');
          resolve();
        };
      };
      pAll.onerror = () => reject(pAll.error);
    };
    tReq.onerror = () => reject(tReq.error);
    writeTx.onerror = () => reject(writeTx.error);
    writeTx.onabort = () => reject(writeTx.error || new Error('Transação abortada.'));
  });
}

/** Remove jogador de todos os elencos na transação atual. Times com elenco vazio são apagados. */
function stripPlayerIdFromAllTeamsInTx(teamsStore, victimIdStr, onDone, onErr) {
  const req = teamsStore.getAll();
  req.onsuccess = () => {
    const ex = String(victimIdStr);
    for (const t of req.result || []) {
      const pl = t.players || [];
      if (!pl.some((pid) => String(pid) === ex)) continue;
      const filtered = pl.filter((pid) => String(pid) !== ex);
      if (filtered.length === 0) teamsStore.delete(t.id);
      else teamsStore.put({ ...t, players: filtered });
    }
    onDone();
  };
  req.onerror = () => onErr(req.error);
}

/**
 * Dissolve elenco de um time `waiting`: jogadores voltam à fila com joinedAt preservando ordem.
 */
function dissolveWaitingTeamRosterIntoQueue(team, playerMap, playersStore) {
  const ids = [...(team.players || [])];
  if (ids.length === 0) return;
  const idSet = new Set(ids.map((x) => String(x)));
  const othersMap = Object.fromEntries(
    Object.entries(playerMap).filter(([k]) => !idSet.has(String(k)))
  );
  let slot = nextRequeueSlotMs(othersMap);
  rejoinPlayersToQueuePreservingOrder(playerMap, ids, slot);
  for (const pid of ids) {
    const p = playerMap[String(pid)];
    if (p) playersStore.put(p);
  }
  team.players = [];
}

function persistWaitingTeamsAfterMutation(waitingSorted, teamsStore) {
  for (const t of waitingSorted) {
    if ((t.players || []).length === 0) teamsStore.delete(t.id);
    else teamsStore.put(t);
  }
}

/**
 * Lesão/cansaço em jogador que está no elenco de um time `waiting` (status available).
 * Mesma ideia que em campo: substituto do próximo waiting ou da fila global; cascata na fila.
 * Sem substituto: dissolve o time (elenco volta disponível). Se após operação o time ainda
 * ficar com menos de `rosterTargetSize` jogadores, dissolve o time.
 * @returns {'cascade'|'dissolved'}
 */
function applyInjuryOnWaitingTeamRoster({
  victimIdStr,
  reason,
  waitingSorted,
  teamIndex: k,
  allTeams,
  roundId,
  rosterTargetSize,
  playerMap,
  allPlayers,
  playersStore,
  teamsStore,
}) {
  const W = waitingSorted;
  const T = W[k];
  const victim = playerMap[victimIdStr];
  if (!T || !victim) throw new Error('Time ou jogador inconsistente na fila de espera.');

  T.players = (T.players || []).filter((id) => String(id) !== victimIdStr);
  victim.status = reason;
  victim.joinedAt = joinedAtIsoEndOfQueueExcluding(playerMap, victimIdStr);
  playersStore.put(victim);

  let subId = null;
  if (k < W.length - 1) {
    const donor = W[k + 1];
    const ordered = sortRosterIdsByJoinedAt(donor.players || [], playerMap);
    subId = pickFirstAvailableFromRoster(ordered, playerMap);
  }
  if (!subId) {
    const onRoster = rosterPlayerIdsSetForRound(allTeams, roundId);
    const freeCandidates = allPlayers
      .filter(
        (p) =>
          canFillWaitingFromBench(p) &&
          !onRoster.has(String(p.id)) &&
          String(p.id) !== victimIdStr
      )
      .sort(sortPlayersByJoinedAtThenId);
    subId = freeCandidates[0] ? freeCandidates[0].id : null;
  }

  if (!subId) {
    dissolveWaitingTeamRosterIntoQueue(T, playerMap, playersStore);
    teamsStore.delete(T.id);
    persistWaitingTeamsAfterMutation(W, teamsStore);
    return 'dissolved';
  }

  if (k < W.length - 1) {
    const donor = W[k + 1];
    donor.players = (donor.players || []).filter((id) => String(id) !== String(subId));
    T.players = [...(T.players || []), subId];
  } else {
    T.players = [...(T.players || []), subId];
  }

  for (let i = k + 1; i < W.length - 1; i += 1) {
    const recipient = W[i];
    const donor = W[i + 1];
    const orderedDonor = sortRosterIdsByJoinedAt(donor.players || [], playerMap);
    const moved = pickFirstAvailableFromRoster(orderedDonor, playerMap);
    if (!moved) {
      throw new Error(
        'Cascata (espera): não há jogador disponível no time seguinte da fila para subir o elenco.'
      );
    }
    donor.players = donor.players.filter((id) => String(id) !== String(moved));
    recipient.players = [...(recipient.players || []), moved];
  }

  const last = W[W.length - 1];
  const onRosterAfter = rosterPlayerIdsSetForRound(allTeams, roundId);
  const freeCandidates = allPlayers
    .filter((p) => canFillWaitingFromBench(p) && !onRosterAfter.has(String(p.id)))
    .sort(sortPlayersByJoinedAtThenId);
  const freePick = freeCandidates[0];
  if (!freePick) {
    const ids = [...(last.players || [])];
    rejoinPlayersToQueuePreservingOrder(playerMap, ids, nextRequeueSlotMs(playerMap));
    for (const pid of ids) {
      const p = playerMap[pid] ?? playerMap[String(pid)];
      if (p) playersStore.put(p);
    }
    last.players = [];
    teamsStore.delete(last.id);
  } else {
    last.players = [...(last.players || []), freePick.id];
  }

  if ((T.players || []).length > 0 && T.players.length < rosterTargetSize) {
    dissolveWaitingTeamRosterIntoQueue(T, playerMap, playersStore);
    teamsStore.delete(T.id);
    persistWaitingTeamsAfterMutation(W, teamsStore);
    return 'dissolved';
  }

  persistWaitingTeamsAfterMutation(W, teamsStore);
  return 'cascade';
}

// ---------- removePlayer ----------

/**
 * Marca jogador como lesionado/cansado. Se estava em campo, substitui pelo primeiro jogador
 * disponível do próximo time na fila (`waiting`). O substituto segue a ordem do card (joinedAt
 * crescente). Em seguida a fila de times sobe: cada waiting recebe um jogador do fundo do seguinte;
 * o último waiting recebe o próximo `available` que não está em nenhum elenco da rodada; se não
 * houver ninguém na fila global, o último time waiting é dissolvido (elenco volta à fila).
 * Se não houver time `waiting`, mas houver jogador na fila global fora de elenco, entra esse jogador direto no time em campo (sem cascata na fila de times).
 * Se estiver no elenco de um time `waiting` (jogador ainda `available`), aplica substituição/cascata
 * como na fila de espera após saída em campo; sem substituto ou elenco abaixo do mínimo, dissolve o time.
 * `substitute === false` só marca o status e tira o jogador do elenco, sem puxar outro.
 * `substitute === true` mantém a cascata automática.
 * @param {number} [rosterTargetSize] — alinhado ao “Jogadores por time” da UI (ordem da fila waiting).
 * @returns {Promise<{ substituted: boolean }>}
 */
export async function removePlayer(
  playerId,
  reason,
  substitute = false,
  roundId = null,
  rosterTargetSize = 5
) {
  if (reason !== 'tired') {
    throw new Error("Motivo deve ser 'tired'.");
  }

  const db = await openDB();
  const tx = db.transaction(['players', 'teams'], 'readwrite');
  const playersStore = tx.objectStore('players');
  const teamsStore = tx.objectStore('teams');

  return new Promise((resolve, reject) => {
    const finishNoSub = () => {
      tx.oncomplete = () => {
        notifyChange('player_removed');
        resolve({ substituted: false });
      };
    };

    const finishSub = () => {
      tx.oncomplete = () => {
        notifyChange('player_removed');
        resolve({ substituted: true });
      };
    };

    const getReq = playersStore.get(playerId);
    getReq.onsuccess = () => {
      const player = getReq.result;
      if (!player) {
        tx.abort();
        reject(new Error('Jogador não encontrado.'));
        return;
      }

      const previousStatus = player.status;

      if (previousStatus !== 'in_field') {
        const victimIdStr = String(playerId);
        if (!roundId) {
          const allReq = playersStore.getAll();
          allReq.onsuccess = () => {
            const allPl = allReq.result || [];
            const pmap = Object.fromEntries(allPl.map((p) => [String(p.id), p]));
            const vp = pmap[victimIdStr];
            vp.status = reason;
            vp.joinedAt = joinedAtIsoEndOfQueueExcluding(pmap, vp.id);
            playersStore.put(vp);
            stripPlayerIdFromAllTeamsInTx(teamsStore, victimIdStr, finishNoSub, reject);
          };
          allReq.onerror = () => reject(allReq.error);
          return;
        }

        const teamsEarlyReq = teamsStore.getAll();
        teamsEarlyReq.onsuccess = () => {
          const allTeamsEarly = teamsEarlyReq.result || [];
          const playersEarlyReq = playersStore.getAll();
          playersEarlyReq.onsuccess = () => {
            const allPl = playersEarlyReq.result || [];
            const pmap = Object.fromEntries(allPl.map((p) => [String(p.id), p]));
            const vp = pmap[victimIdStr];
            if (!vp) {
              tx.abort();
              reject(new Error('Jogador não encontrado.'));
              return;
            }

            const waitingSortedEarly = sortWaitingTeamsForRound(
              allTeamsEarly,
              roundId,
              allPl,
              rosterTargetSize
            );
            const kWait = waitingSortedEarly.findIndex((t) =>
              (t.players || []).some((pid) => String(pid) === victimIdStr)
            );

            if (kWait < 0) {
              vp.status = reason;
              vp.joinedAt = joinedAtIsoEndOfQueueExcluding(pmap, vp.id);
              playersStore.put(vp);
              stripPlayerIdFromAllTeamsInTx(teamsStore, victimIdStr, finishNoSub, reject);
              return;
            }

            if (!substitute) {
              const team = waitingSortedEarly[kWait];
              team.players = (team.players || []).filter((pid) => String(pid) !== victimIdStr);
              vp.status = reason;
              vp.joinedAt = joinedAtIsoEndOfQueueExcluding(pmap, vp.id);
              playersStore.put(vp);
              if ((team.players || []).length < rosterTargetSize) {
                dissolveWaitingTeamRosterIntoQueue(team, pmap, playersStore);
                teamsStore.delete(team.id);
              } else {
                teamsStore.put(team);
              }
              finishNoSub();
              return;
            }

            try {
              const outcome = applyInjuryOnWaitingTeamRoster({
                victimIdStr,
                reason,
                waitingSorted: waitingSortedEarly,
                teamIndex: kWait,
                allTeams: allTeamsEarly,
                roundId,
                rosterTargetSize,
                playerMap: pmap,
                allPlayers: allPl,
                playersStore,
                teamsStore,
              });
              if (outcome === 'cascade') finishSub();
              else finishNoSub();
            } catch (err) {
              tx.abort();
              reject(err);
            }
          };
          playersEarlyReq.onerror = () => reject(playersEarlyReq.error);
        };
        teamsEarlyReq.onerror = () => reject(teamsEarlyReq.error);
        return;
      }

      const teamsReq = teamsStore.getAll();
      teamsReq.onsuccess = () => {
        const allTeams = teamsReq.result || [];
        const playersReq = playersStore.getAll();
        playersReq.onsuccess = () => {
          const allPlayers = playersReq.result || [];
          const playerMap = Object.fromEntries(allPlayers.map((p) => [String(p.id), p]));
          const victimIdStr = String(playerId);

          const fieldTeam = allTeams.find(
            (t) =>
              t.status === 'in_field' &&
              (t.players || []).some((pid) => String(pid) === victimIdStr) &&
              (!roundId || t.roundId === roundId)
          );

          if (!fieldTeam) {
            player.status = reason;
            player.joinedAt = joinedAtIsoEndOfQueueExcluding(playerMap, player.id);
            playersStore.put(player);
            finishNoSub();
            return;
          }

          if (!substitute) {
            player.status = reason;
            player.joinedAt = joinedAtIsoEndOfQueueExcluding(playerMap, player.id);
            playersStore.put(player);
            const remaining = (fieldTeam.players || []).filter(
              (pid) => String(pid) !== victimIdStr
            );
            if (remaining.length === 0) teamsStore.delete(fieldTeam.id);
            else teamsStore.put({ ...fieldTeam, players: remaining });
            finishNoSub();
            return;
          }

          if (!roundId) {
            tx.abort();
            reject(new Error('Para substituir em campo, defina a rodada ativa.'));
            return;
          }

          const waitingSorted = sortWaitingTeamsForRound(
            allTeams,
            roundId,
            allPlayers,
            rosterTargetSize
          );
          const nextTeam = waitingSorted[0];

          let subId = null;
          if (nextTeam) {
            const orderedFirst = sortRosterIdsByJoinedAt(nextTeam.players || [], playerMap);
            subId = pickFirstAvailableFromRoster(orderedFirst, playerMap);
            if (!subId) {
              tx.abort();
              reject(
                new Error(
                  'Não há jogador disponível no próximo time da fila para entrar em campo.'
                )
              );
              return;
            }
          } else {
            const onRoster = rosterPlayerIdsSetForRound(allTeams, roundId);
            const freeCandidates = allPlayers
              .filter((p) => canFillWaitingFromBench(p) && !onRoster.has(String(p.id)))
              .sort(sortPlayersByJoinedAtThenId);
            const freePick = freeCandidates[0];
            if (!freePick) {
              tx.abort();
              reject(
                new Error(
                  'Não há time na fila de espera nem jogadores disponíveis fora de elenco. Forme um próximo time ou aguarde jogadores na fila antes de marcar lesão ou cansaço em jogo.'
                )
              );
              return;
            }
            subId = freePick.id;
          }

          const playerIdx = fieldTeam.players.findIndex((pid) => String(pid) === victimIdStr);
          if (playerIdx < 0) {
            tx.abort();
            reject(new Error('Jogador não encontrado no elenco do time em campo.'));
            return;
          }

          let cascadePersist;
          if (nextTeam) {
            try {
              cascadePersist = cascadeWaitingTeamsAfterFieldSubstitution(
                allTeams,
                waitingSorted,
                playerMap,
                allPlayers,
                roundId,
                subId
              );
            } catch (cascadeErr) {
              tx.abort();
              reject(cascadeErr);
              return;
            }
          } else {
            cascadePersist = new Set();
          }

          const subP = playerMap[String(subId)];
          subP.status = 'in_field';
          playersStore.put(subP);

          for (const sid of cascadePersist) {
            const p = playerMap[sid];
            if (p) playersStore.put(p);
          }

          const updatedFieldPlayers = [...fieldTeam.players];
          updatedFieldPlayers[playerIdx] = subId;
          fieldTeam.players = updatedFieldPlayers;
          teamsStore.put(fieldTeam);

          player.status = reason;
          player.joinedAt = joinedAtIsoEndOfQueueExcluding(playerMap, player.id);
          playersStore.put(player);

          for (const t of waitingSorted) {
            if ((t.players || []).length === 0) {
              teamsStore.delete(t.id);
            } else {
              teamsStore.put(t);
            }
          }

          finishSub();
        };
        playersReq.onerror = () => reject(playersReq.error);
      };
      teamsReq.onerror = () => reject(teamsReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

function detachFromOtherRosters({
  teams,
  playerId,
  exceptTeamId,
  roundId,
  rosterTargetSize,
  playerMap,
  playersStore,
  teamsStore,
}) {
  const id = String(playerId);
  for (const team of teams) {
    if (team.id === exceptTeamId) continue;
    if (roundId && team.roundId !== roundId) continue;
    if (!(team.players || []).some((pid) => String(pid) === id)) continue;
    team.players = team.players.filter((pid) => String(pid) !== id);
    if (team.status === 'waiting' && team.players.length < rosterTargetSize) {
      dissolveWaitingTeamRosterIntoQueue(team, playerMap, playersStore);
      teamsStore.delete(team.id);
    } else if (team.players.length === 0) {
      teamsStore.delete(team.id);
    } else {
      teamsStore.put(team);
    }
  }
}

function writeRosterSwap({
  outgoingId,
  replacementId,
  roundId,
  rosterTargetSize,
  markOutgoingTired,
}) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(['players', 'teams'], 'readwrite');
        const playersStore = tx.objectStore('players');
        const teamsStore = tx.objectStore('teams');
        const fail = (err) => {
          tx.abort();
          reject(err);
        };

        const teamsReq = teamsStore.getAll();
        teamsReq.onerror = () => fail(teamsReq.error);
        teamsReq.onsuccess = () => {
          const playersReq = playersStore.getAll();
          playersReq.onerror = () => fail(playersReq.error);
          playersReq.onsuccess = () => {
            try {
              const teams = teamsReq.result || [];
              const allPlayers = playersReq.result || [];
              const playerMap = Object.fromEntries(allPlayers.map((p) => [String(p.id), p]));
              const outgoing = playerMap[String(outgoingId)];
              const replacement = playerMap[String(replacementId)];
              if (!outgoing || !replacement) throw new Error('Jogador não encontrado.');
              if (String(outgoingId) === String(replacementId)) {
                throw new Error('Escolha outro jogador.');
              }
              if (!canFillWaitingFromBench(replacement)) {
                throw new Error('O jogador escolhido não está disponível.');
              }

              const destination = teams.find(
                (team) =>
                  (!roundId || team.roundId === roundId) &&
                  (team.players || []).some((pid) => String(pid) === String(outgoingId))
              );
              if (!destination) throw new Error('Jogador não está em um time.');
              if (markOutgoingTired && destination.status !== 'in_field') {
                throw new Error('Só um jogador em campo escolhe quem entra.');
              }
              if ((destination.players || []).some((pid) => String(pid) === String(replacementId))) {
                throw new Error('Esse jogador já está neste time.');
              }

              if (!markOutgoingTired) {
                const outgoingJoinedAt = outgoing.joinedAt;
                outgoing.joinedAt = replacement.joinedAt;
                replacement.joinedAt = outgoingJoinedAt;
              } else {
                outgoing.joinedAt = joinedAtIsoEndOfQueueExcluding(playerMap, outgoing.id);
                outgoing.status = 'tired';
              }

              detachFromOtherRosters({
                teams,
                playerId: replacementId,
                exceptTeamId: destination.id,
                roundId,
                rosterTargetSize,
                playerMap,
                playersStore,
                teamsStore,
              });

              destination.players = (destination.players || []).map((pid) =>
                String(pid) === String(outgoingId) ? replacementId : pid
              );
              teamsStore.put(destination);

              if (destination.status === 'in_field') replacement.status = 'in_field';
              if (!markOutgoingTired) outgoing.status = 'available';

              playersStore.put(outgoing);
              playersStore.put(replacement);

              tx.oncomplete = () => {
                notifyChange('player_removed');
                resolve();
              };
            } catch (err) {
              fail(err);
            }
          };
        };
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
      })
  );
}

/** Cansado em campo: o escolhido ocupa a vaga. O cansado não herda a posição dele na fila. */
export function replaceFieldPlayerWith(outgoingId, replacementId, roundId, rosterTargetSize = 5) {
  return writeRosterSwap({
    outgoingId,
    replacementId,
    roundId,
    rosterTargetSize,
    markOutgoingTired: true,
  });
}

/** Sub de escalação errada: troca a vaga e a posição na fila. Quem sai continua disponível. */
export function swapRosterPlayer(outgoingId, replacementId, roundId, rosterTargetSize = 5) {
  return writeRosterSwap({
    outgoingId,
    replacementId,
    roundId,
    rosterTargetSize,
    markOutgoingTired: false,
  });
}

/**
 * Lesionado/cansado → disponível, com joinedAt atual (fim da fila global).
 */
export async function restorePlayerToAvailable(playerId) {
  const db = await openDB();
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');
  const now = new Date().toISOString();

  return new Promise((resolve, reject) => {
    const r = store.get(playerId);
    r.onsuccess = () => {
      const p = r.result;
      if (!p) {
        tx.abort();
        reject(new Error('Jogador não encontrado.'));
        return;
      }
      if (!['injured', 'tired'].includes(p.status)) {
        tx.abort();
        reject(new Error('Só é possível liberar jogadores cansados.'));
        return;
      }
      p.status = 'available';
      p.joinedAt = now;
      store.put(p);
    };
    r.onerror = () => reject(r.error);
    tx.oncomplete = () => {
      notifyChange('player_restored');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

/**
 * Sobe (`up`) ou desce (`down`) um jogador na lista exibida (`orderedIds`, já em ordem de
 * chegada) trocando o `joinedAt` com o vizinho. Os demais jogadores não mudam de posição.
 * @returns {Promise<boolean>} false quando já está no topo/fim.
 */
export async function movePlayerInQueue(playerId, direction, orderedIds) {
  if (direction !== 'up' && direction !== 'down') {
    throw new Error("Direção deve ser 'up' ou 'down'.");
  }
  const ids = (orderedIds || []).map(String);
  const index = ids.indexOf(String(playerId));
  if (index < 0) throw new Error('Jogador não está nesta lista.');
  const neighborIndex = direction === 'up' ? index - 1 : index + 1;
  if (neighborIndex < 0 || neighborIndex >= ids.length) return false;

  const db = await openDB();
  const tx = db.transaction('players', 'readwrite');
  const store = tx.objectStore('players');
  return new Promise((resolve, reject) => {
    const allReq = store.getAll();
    allReq.onsuccess = () => {
      const byId = new Map((allReq.result || []).map((p) => [String(p.id), p]));
      const mover = byId.get(ids[index]);
      const neighbor = byId.get(ids[neighborIndex]);
      if (!mover || !neighbor) {
        tx.abort();
        reject(new Error('Jogador não encontrado.'));
        return;
      }
      let moverAt = neighbor.joinedAt;
      let neighborAt = mover.joinedAt;
      if (moverAt === neighborAt) {
        const ms = new Date(moverAt).getTime();
        const shift = direction === 'up' ? -1 : 1;
        moverAt = new Date(ms + shift).toISOString();
      }
      store.put({ ...mover, joinedAt: moverAt });
      store.put({ ...neighbor, joinedAt: neighborAt });
    };
    allReq.onerror = () => reject(allReq.error);
    tx.oncomplete = () => {
      notifyChange('queue_reordered');
      resolve(true);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

// ---------- Partidas ----------

export async function getMatches(roundId = null) {
  const db = await openDB();
  const tx = db.transaction('matches', 'readonly');
  const store = tx.objectStore('matches');
  if (roundId) {
    return new Promise((resolve, reject) => {
      const r = store.index('roundId').getAll(roundId);
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });
  }
  return promisify(store.getAll());
}

export async function getMatchById(matchId) {
  const db = await openDB();
  return promisify(db.transaction('matches', 'readonly').objectStore('matches').get(matchId));
}

export const SCHEDULED_MATCH_TIMER_MIN_MINUTES = 1;
export const SCHEDULED_MATCH_TIMER_MAX_MINUTES = 180;

const DEFAULT_SCHEDULED_MATCH_TIMER_MINUTES = 10;

/**
 * Lê a partida e grava só os campos do cronômetro na mesma transação,
 * e só enquanto status continua `scheduled`.
 */
async function patchScheduledMatchTimer(matchId, mutate) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('matches', 'readwrite');
    const store = tx.objectStore('matches');
    let abortReason = null;
    const fail = (err) => {
      abortReason = err;
      try {
        tx.abort();
      } catch {
        reject(err);
      }
    };
    const req = store.get(matchId);
    req.onsuccess = () => {
      const match = req.result;
      if (!match || match.status !== 'scheduled') {
        fail(new Error('Partida agendada não encontrada.'));
        return;
      }
      let next;
      try {
        next = mutate(match);
      } catch (err) {
        fail(err);
        return;
      }
      store.put(next);
      tx.oncomplete = () => {
        notifyChange('match_timer_updated');
        resolve();
      };
    };
    req.onerror = () => reject(req.error);
    tx.onerror = () => reject(abortReason || tx.error);
    tx.onabort = () => reject(abortReason || tx.error || new Error('Transação abortada.'));
  });
}

/**
 * Define duração do cronômetro (minutos) em partida agendada. Não permitido com countdown ativo.
 */
export async function setScheduledMatchTimerDuration(matchId, minutes) {
  const m = Math.round(Number(minutes));
  if (
    !Number.isFinite(m) ||
    m < SCHEDULED_MATCH_TIMER_MIN_MINUTES ||
    m > SCHEDULED_MATCH_TIMER_MAX_MINUTES
  ) {
    throw new Error(
      `Duração deve ser entre ${SCHEDULED_MATCH_TIMER_MIN_MINUTES} e ${SCHEDULED_MATCH_TIMER_MAX_MINUTES} minutos.`
    );
  }
  await patchScheduledMatchTimer(matchId, (match) => {
    if (match.countdownEndsAt) {
      throw new Error('Pare o cronômetro (Zerar) para alterar a duração.');
    }
    return { ...match, timerDurationMinutes: m };
  });
}

/**
 * Inicia contagem regressiva a partir de timerDurationMinutes (padrão 10 se ausente).
 */
export async function startScheduledMatchCountdown(matchId) {
  await patchScheduledMatchTimer(matchId, (match) => {
    const minsRaw = match.timerDurationMinutes ?? DEFAULT_SCHEDULED_MATCH_TIMER_MINUTES;
    const mins = Math.round(Number(minsRaw));
    if (
      !Number.isFinite(mins) ||
      mins < SCHEDULED_MATCH_TIMER_MIN_MINUTES ||
      mins > SCHEDULED_MATCH_TIMER_MAX_MINUTES
    ) {
      throw new Error('Defina uma duração válida antes de iniciar.');
    }
    const countdownEndsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
    return { ...match, timerDurationMinutes: mins, countdownEndsAt };
  });
}

/** Para o cronômetro sem alterar a duração configurada. */
export async function clearScheduledMatchCountdown(matchId) {
  await patchScheduledMatchTimer(matchId, (match) => ({ ...match, countdownEndsAt: null }));
}

/** Soma gols + gols contra do adversário em player_stats (placar na lista de partidas). */
function matchScoresForMatches(matches, allStats, roundId) {
  if (!matches.length) return {};
  const byMatchId = {};
  for (const m of matches) {
    byMatchId[m.id] = {
      teamA: m.teamA,
      teamB: m.teamB,
      scoreA: 0,
      scoreB: 0,
      goalkeeperA: null,
      goalkeeperB: null,
    };
  }
  for (const s of allStats || []) {
    if (s.roundId !== roundId) continue;
    const row = byMatchId[s.matchId];
    if (!row) continue;
    if (s.wasGoalkeeper && s.teamId === row.teamA) row.goalkeeperA = s.playerId;
    if (s.wasGoalkeeper && s.teamId === row.teamB) row.goalkeeperB = s.playerId;
    const g = Number(s.goals) || 0;
    const og = Number(s.ownGoals) || 0;
    if (s.teamId === row.teamA) {
      row.scoreA += g;
      row.scoreB += og;
    } else if (s.teamId === row.teamB) {
      row.scoreB += g;
      row.scoreA += og;
    }
  }
  return byMatchId;
}

export async function getMatchScoresForRound(roundId) {
  const matches = await getMatches(roundId);
  if (!matches.length) return {};
  const db = await openDB();
  const allStats = await promisify(
    db.transaction('player_stats', 'readonly').objectStore('player_stats').getAll()
  );
  return matchScoresForMatches(matches, allStats, roundId);
}

function fifoPreWaitingTeamIds(teams, roundId, players, rosterTargetSize) {
  return sortWaitingTeamsForRound(teams, roundId, players, rosterTargetSize).map((t) => t.id);
}

/**
 * Empate que pede escolha do admin:
 * - 'winner': a fila de espera não forma 1 time; o escolhido fica em campo e o outro vai para a fila.
 * - 'priority': há 1 time esperando; o escolhido volta à fila na frente do outro.
 */
function drawTiebreakerModeFor(teams, roundId, players, rosterTargetSize) {
  if (drawNeedsWinnerPick({ teams, players, roundId, teamSize: rosterTargetSize })) return 'winner';
  if (fifoPreWaitingTeamIds(teams, roundId, players, rosterTargetSize).length === 1) return 'priority';
  return null;
}

export async function getDrawTiebreakerMode(roundId, rosterTargetSize = 5) {
  const [teams, players] = await Promise.all([getTeams(roundId), getPlayers()]);
  return drawTiebreakerModeFor(teams, roundId, players, rosterTargetSize);
}

/** `liveTeams` são os objetos que serão gravados: o rótulo muda neles e no store. */
function applyShirtLabels(teamsStore, matchTeamIds, liveTeams) {
  const changes = shirtLabelChanges(matchTeamIds, liveTeams);
  for (const t of liveTeams) {
    if (!(t.id in changes)) continue;
    t.labelIndex = changes[t.id];
    teamsStore.put(t);
  }
}

function addScheduledMatchInStore(matchesStore, roundId, teamAId, teamBId, timestamp) {
  matchesStore.add({
    id: crypto.randomUUID(),
    roundId,
    teamA: teamAId,
    teamB: teamBId,
    result: null,
    status: 'scheduled',
    draw: false,
    winningTeamId: null,
    timestamp,
    timerDurationMinutes: DEFAULT_SCHEDULED_MATCH_TIMER_MINUTES,
    countdownEndsAt: null,
  });
}

/**
 * Grava o plano de próxima partida nas stores já abertas.
 * `byTeam` precisa ainda ter os times do resultado, mesmo que o store já os tenha apagado.
 */
function applyNextMatchPlan({
  plan,
  roundId,
  playerMap,
  byTeam,
  teamsStore,
  playersStore,
  matchesStore,
  now,
  dissolvedTeamIds = new Set(),
}) {
  if (!plan || plan.type === 'none') return;

  const liveTeams = () => Object.values(byTeam).filter((t) => !dissolvedTeamIds.has(t.id));
  const putPlayer = (pid) => {
    const p = playerMap[pid];
    if (p) playersStore.put(p);
  };

  if (plan.type === 'schedule') {
    const ta = byTeam[plan.teamAId];
    const tb = byTeam[plan.teamBId];
    if (!ta || !tb) throw new Error('Times do plano automático não encontrados.');
    ta.status = 'in_field';
    tb.status = 'in_field';
    stripWaitingQueueFields(ta);
    stripWaitingQueueFields(tb);
    teamsStore.put(ta);
    teamsStore.put(tb);
    for (const pid of ta.players || []) {
      const p = playerMap[pid];
      if (p) p.status = 'in_field';
      putPlayer(pid);
    }
    for (const pid of tb.players || []) {
      const p = playerMap[pid];
      if (p) p.status = 'in_field';
      putPlayer(pid);
    }
    applyShirtLabels(teamsStore, [plan.teamAId, plan.teamBId], liveTeams());
    addScheduledMatchInStore(matchesStore, roundId, plan.teamAId, plan.teamBId, now);
    return;
  }

  if (plan.type === 'resize_waiting_schedule') {
    const wt = byTeam[plan.waitingTeamId];
    const win = byTeam[plan.winnerId];
    if (!wt || !win) throw new Error('Times não encontrados para remontagem.');
    wt.players = [...plan.mergedPlayerIds];
    wt.status = 'in_field';
    stripWaitingQueueFields(wt);
    teamsStore.put(wt);
    win.status = 'in_field';
    stripWaitingQueueFields(win);
    teamsStore.put(win);
    const mergeStart = nextRequeueSlotMs(playerMap);
    stampJoinedAtStagger(playerMap, plan.mergedPlayerIds, mergeStart);
    for (const pid of wt.players) {
      const p = playerMap[pid];
      if (p) p.status = 'in_field';
      putPlayer(pid);
    }
    applyShirtLabels(teamsStore, [plan.winnerId, plan.waitingTeamId], liveTeams());
    addScheduledMatchInStore(matchesStore, roundId, plan.winnerId, plan.waitingTeamId, now);
    return;
  }

  if (plan.type === 'draw_one_waiting') {
    const w = byTeam[plan.waitingTeamId];
    if (!w) throw new Error('Time waiting não encontrado.');
    const loserTeamId =
      plan.match.teamA === plan.tiebreakerWinnerTeamId ? plan.match.teamB : plan.match.teamA;
    const wT = byTeam[plan.tiebreakerWinnerTeamId];
    const lT = byTeam[loserTeamId];
    if (!wT || !lT) throw new Error('Times do desempate não encontrados.');
    const earlierMs = Date.now() - 3_600_000;
    let slotAfterWinners = stampJoinedAtStagger(playerMap, wT.players || [], earlierMs);
    slotAfterWinners = Math.max(slotAfterWinners, Date.now());
    stampJoinedAtStagger(playerMap, lT.players || [], slotAfterWinners);
    for (const pid of [...(wT.players || []), ...(lT.players || [])]) putPlayer(pid);
    const newTeam = {
      id: crypto.randomUUID(),
      roundId,
      players: [...plan.newTeamPlayerIds],
      status: 'in_field',
      isBlocked: false,
      createdAt: now,
      labelIndex: nextFreeLabelIndex(
        Object.values(byTeam).filter((t) => t.id !== plan.match.teamA && t.id !== plan.match.teamB)
      ),
    };
    teamsStore.add(newTeam);
    w.status = 'in_field';
    stripWaitingQueueFields(w);
    teamsStore.put(w);
    for (const pid of newTeam.players) {
      const p = playerMap[pid];
      if (p) p.status = 'in_field';
      putPlayer(pid);
    }
    for (const pid of w.players || []) {
      const p = playerMap[pid];
      if (p) p.status = 'in_field';
      putPlayer(pid);
    }
    applyShirtLabels(teamsStore, [w.id, newTeam.id], [
      ...Object.values(byTeam).filter((t) => t.id !== plan.match.teamA && t.id !== plan.match.teamB),
      newTeam,
    ]);
    addScheduledMatchInStore(matchesStore, roundId, w.id, newTeam.id, now);
    return;
  }

  throw new Error('Plano de pós-partida desconhecido.');
}

export async function scheduleMatch(roundId, teamAId, teamBId, options = {}) {
  const teamSize = options.teamSize ?? 5;
  assertValidTeamSize(teamSize);
  const db = await openDB();
  const tx = db.transaction(['teams', 'matches'], 'readwrite');
  const teamsStore = tx.objectStore('teams');
  const matchesStore = tx.objectStore('matches');
  const now = new Date().toISOString();

  const rosterOk = (team) => rosterMeetsTeamSize(team, teamSize);

  return new Promise((resolve, reject) => {
    const a = teamsStore.get(teamAId);
    a.onsuccess = () => {
      const teamA = a.result;
      const b = teamsStore.get(teamBId);
      b.onsuccess = () => {
        const teamB = b.result;
        if (!teamA || !teamB || teamA.roundId !== roundId || teamB.roundId !== roundId) {
          tx.abort();
          reject(new Error('Times inválidos para a rodada.'));
          return;
        }
        if (!rosterOk(teamA) || !rosterOk(teamB)) {
          tx.abort();
          reject(
            new Error(
              `Cada time precisa de pelo menos ${teamSize} jogador(es) no elenco para agendar.`
            )
          );
          return;
        }
        const existingReq = matchesStore.index('roundId').getAll(roundId);
        existingReq.onsuccess = () => {
          const already = (existingReq.result || []).some((m) => m.status === 'scheduled');
          if (already) {
            tx.abort();
            reject(new Error('Já existe uma partida agendada nesta rodada.'));
            return;
          }
          const match = {
            id: crypto.randomUUID(),
            roundId,
            teamA: teamAId,
            teamB: teamBId,
            result: null,
            status: 'scheduled',
            draw: false,
            winningTeamId: null,
            timestamp: now,
            timerDurationMinutes: DEFAULT_SCHEDULED_MATCH_TIMER_MINUTES,
            countdownEndsAt: null,
          };
          matchesStore.add(match);
          const roundTeamsReq = teamsStore.getAll();
          roundTeamsReq.onsuccess = () => {
            const roundTeams = (roundTeamsReq.result || []).filter((t) => t.roundId === roundId);
            applyShirtLabels(teamsStore, [teamAId, teamBId], roundTeams);
          };
          tx.oncomplete = () => {
            notifyChange('match_scheduled');
            resolve(match);
          };
        };
        existingReq.onerror = () => reject(existingReq.error);
      };
      b.onerror = () => reject(b.error);
    };
    a.onerror = () => reject(a.error);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Finaliza partida agendada. O perdedor (ou os dois, no empate) volta para a fila.
 * O próximo jogo é planejado com os times ainda no banco e gravado na mesma transação.
 * @param {object} [options] — { teamSize, tiebreakerWinnerTeamId } — empate com 1 waiting exige desempate.
 */
export async function finalizeMatch(matchId, result, options = {}) {
  if (!['A_win', 'B_win', 'draw'].includes(result)) {
    throw new Error("Resultado deve ser 'A_win', 'B_win' ou 'draw'.");
  }

  const snapshot = await getMatchById(matchId);
  if (!snapshot || snapshot.status !== 'scheduled') {
    throw new Error('Partida agendada não encontrada.');
  }
  const roundId = snapshot.roundId;
  const teamsBefore = await getTeams(roundId);
  const playersBefore = await getPlayers(false);
  const rosterSz = options.teamSize ?? 5;
  assertValidTeamSize(rosterSz);
  if (
    result === 'draw' &&
    !options.tiebreakerWinnerTeamId &&
    drawTiebreakerModeFor(teamsBefore, roundId, playersBefore, rosterSz)
  ) {
    throw new Error('REQUIRES_TIEBREAKER');
  }

  const db = await openDB();
  const tx = db.transaction(['players', 'teams', 'matches'], 'readwrite');
  const playersStore = tx.objectStore('players');
  const teamsStore = tx.objectStore('teams');
  const matchesStore = tx.objectStore('matches');
  const now = new Date().toISOString();

  return new Promise((resolve, reject) => {
    let abortReason = null;
    const abortWith = (err) => {
      abortReason = err;
      try {
        tx.abort();
      } catch {
        reject(err);
      }
    };
    const mReq = matchesStore.get(matchId);
    mReq.onsuccess = () => {
      const match = mReq.result;
      if (!match || match.status !== 'scheduled') {
        abortWith(new Error('Partida agendada não encontrada.'));
        return;
      }

      const allP = playersStore.getAll();
          allP.onsuccess = () => {
            const teamsReq = teamsStore.getAll();
            teamsReq.onsuccess = () => {
              try {
                const playerMap = Object.fromEntries(allP.result.map((p) => [p.id, { ...p }]));
                const teamList = (teamsReq.result || [])
                  .filter((t) => t.roundId === roundId)
                  .map((t) => ({ ...t, players: [...(t.players || [])] }));
                const byTeam = Object.fromEntries(teamList.map((t) => [t.id, t]));
                const liveA = byTeam[match.teamA];
                const liveB = byTeam[match.teamB];
                if (!liveA || !liveB) {
                  abortWith(new Error('Times da partida não encontrados nesta rodada.'));
                  return;
                }

                const playersArr = Object.values(playerMap);
                const waitingNow = fifoPreWaitingTeamIds(teamList, roundId, playersArr, rosterSz);
                const reservedOnWaiting = new Set(
                  teamList
                    .filter((t) => t.status === 'waiting')
                    .flatMap((t) => t.players || [])
                );
                // Quem já está no time que espera não entra no time novo. O mapa real não muda.
                const playersForPlan = playersArr.map((p) =>
                  reservedOnWaiting.has(p.id) ? { ...p, status: 'in_field' } : p
                );
                const drawMode =
                  result === 'draw'
                    ? drawTiebreakerModeFor(teamList, roundId, playersArr, rosterSz)
                    : null;
                if (drawMode && !options.tiebreakerWinnerTeamId) {
                  abortWith(new Error('REQUIRES_TIEBREAKER'));
                  return;
                }
                const drawStayTeamId =
                  drawMode === 'winner' ? options.tiebreakerWinnerTeamId : null;
                if (drawStayTeamId && ![match.teamA, match.teamB].includes(drawStayTeamId)) {
                  abortWith(new Error('O time escolhido não está nesta partida.'));
                  return;
                }

                const plan = planNextMatch({
                  roundId,
                  match: { teamA: match.teamA, teamB: match.teamB },
                  result,
                  teams: teamList,
                  players: playersForPlan,
                  teamSize: rosterSz,
                  preWaitingTeamIds: waitingNow,
                  tiebreakerWinnerTeamId: options.tiebreakerWinnerTeamId ?? null,
                });

                const dissolvedTeamIds = new Set();
                const dissolveTeamToPlayerQueue = (team, startSlotMs) => {
                  if (!team) return startSlotMs;
                  dissolvedTeamIds.add(team.id);
                  const nextSlot = rejoinPlayersToQueuePreservingOrder(
                    playerMap,
                    team.players || [],
                    startSlotMs
                  );
                  teamsStore.delete(team.id);
                  return nextSlot;
                };

                const rosterA = [...liveA.players];
                const rosterB = [...liveB.players];
                const byCreated = [...teamList].sort((a, b) =>
                  String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
                );
                const labelById = buildTeamLabelById(
                  byCreated.filter((t) => t.status === 'in_field'),
                  byCreated.filter((t) => t.status !== 'in_field')
                );
                const teamALabel = liveA.displayName?.trim() || labelById[liveA.id];
                const teamBLabel = liveB.displayName?.trim() || labelById[liveB.id];
                let requeueSlot = nextRequeueSlotMs(playerMap);
                if (result === 'A_win' || drawStayTeamId === match.teamA) {
                  requeueSlot = dissolveTeamToPlayerQueue(liveB, requeueSlot);
                } else if (result === 'B_win' || drawStayTeamId === match.teamB) {
                  requeueSlot = dissolveTeamToPlayerQueue(liveA, requeueSlot);
                } else {
                  requeueSlot = dissolveTeamToPlayerQueue(liveA, requeueSlot);
                  requeueSlot = dissolveTeamToPlayerQueue(liveB, requeueSlot);
                }

                applyNextMatchPlan({
                  plan,
                  roundId,
                  playerMap,
                  byTeam,
                  teamsStore,
                  playersStore,
                  matchesStore,
                  now,
                  dissolvedTeamIds,
                });

                for (const p of Object.values(playerMap)) {
                  playersStore.put(p);
                }

                match.result = result;
                match.status = 'finalized';
                match.rosterA = rosterA;
                match.rosterB = rosterB;
                match.teamALabel = teamALabel;
                match.teamBLabel = teamBLabel;
                if (drawStayTeamId) match.drawStayTeamId = drawStayTeamId;
                Object.assign(match, enrichMatchRecord(match));
                match.timestamp = now;
                matchesStore.put({ ...match });
                const returned = { ...match };
                if (plan.type === 'none' && waitingNow.length > 0) {
                  returned.scheduleSkipped = true;
                }

                tx.oncomplete = () => {
                  notifyChange('match_finalized');
                  resolve(returned);
                };
              } catch (err) {
                abortWith(err);
              }
            };
            teamsReq.onerror = () => reject(teamsReq.error);
          };
      allP.onerror = () => reject(allP.error);
    };
    mReq.onerror = () => reject(mReq.error);
    tx.onerror = () => reject(abortReason || tx.error);
    tx.onabort = () => reject(abortReason || tx.error || new Error('Transação abortada.'));
  });
}

function deletePlayerStatsByMatchCursor(statsStore, matchId, onDone, onError) {
  const clearReq = statsStore.index('matchId').openCursor(matchId);
  clearReq.onsuccess = (e) => {
    const cursor = e.target.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    } else {
      onDone();
    }
  };
  clearReq.onerror = () => onError(clearReq.error);
}

/**
 * Troca os times de uma partida agendada. Remove stats rascunho dessa partida.
 */
export async function updateScheduledMatchTeams(matchId, teamAId, teamBId, options = {}) {
  const teamSize = options.teamSize ?? 5;
  assertValidTeamSize(teamSize);
  if (teamAId === teamBId) {
    throw new Error('Os dois times da partida devem ser diferentes.');
  }
  const db = await openDB();
  const tx = db.transaction(['matches', 'teams', 'player_stats'], 'readwrite');
  const matchesStore = tx.objectStore('matches');
  const teamsStore = tx.objectStore('teams');
  const statsStore = tx.objectStore('player_stats');

  return new Promise((resolve, reject) => {
    const mReq = matchesStore.get(matchId);
    mReq.onsuccess = () => {
      const match = mReq.result;
      if (!match || match.status !== 'scheduled') {
        tx.abort();
        reject(new Error('Partida agendada não encontrada.'));
        return;
      }
      const roundId = match.roundId;
      const a = teamsStore.get(teamAId);
      a.onsuccess = () => {
        const teamA = a.result;
        const b = teamsStore.get(teamBId);
        b.onsuccess = () => {
          const teamB = b.result;
          if (
            !teamA ||
            !teamB ||
            teamA.roundId !== roundId ||
            teamB.roundId !== roundId
          ) {
            tx.abort();
            reject(new Error('Times inválidos para a rodada.'));
            return;
          }
          if (!rosterMeetsTeamSize(teamA, teamSize) || !rosterMeetsTeamSize(teamB, teamSize)) {
            tx.abort();
            reject(
              new Error(
                `Cada time precisa de pelo menos ${teamSize} jogador(es) no elenco para a partida.`
              )
            );
            return;
          }
          match.teamA = teamAId;
          match.teamB = teamBId;
          matchesStore.put(match);
          deletePlayerStatsByMatchCursor(
            statsStore,
            matchId,
            () => {
              tx.oncomplete = () => {
                notifyChange('match_updated');
                resolve(match);
              };
            },
            reject
          );
        };
        b.onerror = () => reject(b.error);
      };
      a.onerror = () => reject(a.error);
    };
    mReq.onerror = () => reject(mReq.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

/**
 * Remove partida (agendada ou finalizada) e stats em player_stats dessa partida.
 */
export async function deleteMatch(matchId) {
  const db = await openDB();
  const tx = db.transaction(['matches', 'player_stats'], 'readwrite');
  const matchesStore = tx.objectStore('matches');
  const statsStore = tx.objectStore('player_stats');

  return new Promise((resolve, reject) => {
    const mReq = matchesStore.get(matchId);
    mReq.onsuccess = () => {
      const match = mReq.result;
      if (!match) {
        tx.abort();
        reject(new Error('Partida não encontrada.'));
        return;
      }
      matchesStore.delete(matchId);
      deletePlayerStatsByMatchCursor(
        statsStore,
        matchId,
        () => {
          tx.oncomplete = () => {
            notifyChange('match_deleted');
            resolve();
          };
        },
        reject
      );
    };
    mReq.onerror = () => reject(mReq.error);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

/**
 * Remove uma partida agendada e as stats associadas em player_stats.
 */
export async function cancelScheduledMatch(matchId) {
  const match = await getMatchById(matchId);
  if (!match || match.status !== 'scheduled') {
    throw new Error('Partida agendada não encontrada.');
  }
  return deleteMatch(matchId);
}

// ---------- Stats por partida ----------

export async function listPlayerStatsForMatch(matchId) {
  const db = await openDB();
  const tx = db.transaction('player_stats', 'readonly');
  const idx = tx.objectStore('player_stats').index('matchId');
  return new Promise((resolve, reject) => {
    const r = idx.getAll(matchId);
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Substitui todas as stats de uma partida (transação única + validação).
 * payload: { playerId, teamId, goals, assists, ownGoals, wasGoalkeeper? } (GK omitido na UI; default false)
 */
export async function bulkUpsertPlayerStats(matchId, roundId, payload) {
  const db = await openDB();
  const tx = db.transaction(['matches', 'teams', 'player_stats', 'players'], 'readwrite');
  const matchesStore = tx.objectStore('matches');
  const teamsStore = tx.objectStore('teams');
  const statsStore = tx.objectStore('player_stats');
  const playersStore = tx.objectStore('players');

  return new Promise((resolve, reject) => {
    const mReq = matchesStore.get(matchId);
    mReq.onsuccess = () => {
      const match = mReq.result;
      if (!match || match.roundId !== roundId) {
        tx.abort();
        reject(new Error('Partida não encontrada nesta rodada.'));
        return;
      }

      const tA = teamsStore.get(match.teamA);
      tA.onsuccess = () => {
        const teamA = tA.result;
        const tB = teamsStore.get(match.teamB);
        tB.onsuccess = () => {
          const teamB = tB.result;
          const teamsAllReq = teamsStore.getAll();
          teamsAllReq.onsuccess = () => {
            const roundTeams = (teamsAllReq.result || []).filter((t) => t.roundId === match.roundId);
            const playersReq = playersStore.getAll();
            playersReq.onsuccess = () => {
              const allPlayers = playersReq.result || [];
              const { idsA: idsAFromTeam, idsB: idsBFromTeam } = matchRosterIds(
                match,
                teamA,
                teamB
              );

              const lines = payload.map((row) => ({
                playerId: row.playerId,
                teamId: row.teamId,
                matchId,
                goals: Number(row.goals) || 0,
                assists: Number(row.assists) || 0,
                ownGoals: Number(row.ownGoals) || 0,
                wasGoalkeeper: Boolean(row.wasGoalkeeper),
              }));

              const fieldLinesOnly = lines.filter((l) => !l.wasGoalkeeper);
              const gkLines = lines.filter((l) => l.wasGoalkeeper);

              let idsA =
                idsAFromTeam.length > 0
                  ? idsAFromTeam
                  : [
                      ...new Set(
                        fieldLinesOnly
                          .filter((l) => l.teamId === match.teamA)
                          .map((l) => l.playerId)
                      ),
                    ];
              let idsB =
                idsBFromTeam.length > 0
                  ? idsBFromTeam
                  : [
                      ...new Set(
                        fieldLinesOnly
                          .filter((l) => l.teamId === match.teamB)
                          .map((l) => l.playerId)
                      ),
                    ];

              const { idsA: rosterA, idsB: rosterB } = matchRosterIds(match, teamA, teamB);

              const allowedField = new Set([...idsA, ...idsB]);

              const rosterHasFieldPlayer = (teamId, playerId) => {
                const roster = teamId === match.teamA ? idsA : idsB;
                return roster.includes(playerId);
              };

              for (const line of fieldLinesOnly) {
                if (!allowedField.has(line.playerId)) {
                  tx.abort();
                  reject(new Error(`Jogador ${line.playerId} não está nos times da partida.`));
                  return;
                }
                if (line.teamId !== match.teamA && line.teamId !== match.teamB) {
                  tx.abort();
                  reject(new Error('teamId deve ser um dos times da partida.'));
                  return;
                }
                if (!rosterHasFieldPlayer(line.teamId, line.playerId)) {
                  tx.abort();
                  reject(new Error('Jogador não pertence ao time indicado.'));
                  return;
                }
              }

              for (const line of gkLines) {
                if (line.teamId !== match.teamA && line.teamId !== match.teamB) {
                  tx.abort();
                  reject(new Error('teamId deve ser um dos times da partida.'));
                  return;
                }
                if (isOnFieldRosterForTeam(line.playerId, line.teamId, match, rosterA, rosterB)) {
                  tx.abort();
                  reject(
                    new Error(
                      'Goleiro externo não pode estar no elenco de campo do time que defende.'
                    )
                  );
                  return;
                }
                if (isOnEitherFieldRoster(line.playerId, rosterA, rosterB)) {
                  tx.abort();
                  reject(new Error('Goleiro externo não pode estar no elenco de campo da partida.'));
                  return;
                }
                if (
                  match.status !== 'finalized' &&
                  !isEligibleExternalGoalkeeper(line.playerId, match, roundTeams, allPlayers)
                ) {
                  tx.abort();
                  reject(
                    new Error(
                      'Goleiro deve estar disponível ou em um time de espera (fora desta partida).'
                    )
                  );
                  return;
                }
              }

              const valErrors = validateMatchPlayerStats(lines);
              if (valErrors.length) {
                tx.abort();
                reject(new Error(valErrors.join(' ')));
                return;
              }

              const clearReq = statsStore.index('matchId').openCursor(matchId);
              clearReq.onsuccess = (e) => {
                const cursor = e.target.result;
                if (cursor) {
                  cursor.delete();
                  cursor.continue();
                } else {
                  for (const line of lines) {
                    const id = `${matchId}-${line.teamId}-${line.playerId}`;
                    statsStore.put({
                      id,
                      roundId,
                      matchId,
                      teamId: line.teamId,
                      playerId: line.playerId,
                      goals: line.goals,
                      assists: line.assists,
                      ownGoals: line.ownGoals,
                      wasGoalkeeper: line.wasGoalkeeper,
                    });
                  }
                  tx.oncomplete = () => {
                    notifyChange('player_stats_updated');
                    resolve();
                  };
                }
              };
            };
            playersReq.onerror = () => reject(playersReq.error);
          };
          teamsAllReq.onerror = () => reject(teamsAllReq.error);
        };
        tB.onerror = () => reject(tB.error);
      };
      tA.onerror = () => reject(tA.error);
    };
    mReq.onerror = () => reject(mReq.error);
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Gol rápido (placar da partida agendada) ----------

function quickGoalStatId(matchId, teamId, playerId) {
  return `${matchId}-${teamId}-${playerId}`;
}

/**
 * Soma `delta` em `field` da linha do jogador (mapa já carregado da transação) e grava.
 * Linha vazia some; linha de goleiro só some se `dropEmptyGoalkeeper` (criada pelo gol rápido).
 */
function bumpStat(ctx, teamId, playerId, field, delta, { asGoalkeeper = false, dropEmptyGoalkeeper = false } = {}) {
  const { match, statsById, statsStore } = ctx;
  const id = quickGoalStatId(match.id, teamId, playerId);
  const existing = statsById.get(id);
  const row = existing || {
    id,
    roundId: match.roundId,
    matchId: match.id,
    teamId,
    playerId,
    goals: 0,
    assists: 0,
    ownGoals: 0,
    wasGoalkeeper: asGoalkeeper,
  };
  const next = { ...row, [field]: Math.max(0, (Number(row[field]) || 0) + delta) };
  const noNumbers = !next.goals && !next.assists && !next.ownGoals;
  if (noNumbers && (!next.wasGoalkeeper || dropEmptyGoalkeeper)) {
    if (existing) statsStore.delete(id);
    statsById.delete(id);
    return;
  }
  statsStore.put(next);
  statsById.set(id, next);
}

function quickGoalTx(matchId, mutate) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(['matches', 'teams', 'players', 'player_stats'], 'readwrite');
        const matchesStore = tx.objectStore('matches');
        const statsStore = tx.objectStore('player_stats');
        let failure = null;
        let outcome;
        const fail = (err) => {
          failure = err;
          tx.abort();
        };
        const mReq = matchesStore.get(matchId);
        mReq.onsuccess = () => {
          const match = mReq.result;
          if (!match || !['scheduled', 'finalized'].includes(match.status)) {
            fail(new Error('Gol rápido só vale para partida agendada ou finalizada.'));
            return;
          }
          const teamsReq = tx.objectStore('teams').getAll();
          teamsReq.onsuccess = () => {
            const playersReq = tx.objectStore('players').getAll();
            playersReq.onsuccess = () => {
              const statsReq = statsStore.index('matchId').getAll(match.id);
              statsReq.onsuccess = () => {
                const teams = teamsReq.result || [];
                const byId = (id) => teams.find((t) => t.id === id);
                const rosters = matchRosterIds(match, byId(match.teamA), byId(match.teamB));
                const statsById = new Map((statsReq.result || []).map((r) => [r.id, r]));
                try {
                  outcome = mutate({
                    match,
                    rosters,
                    teams: teams.filter((t) => t.roundId === match.roundId),
                    players: playersReq.result || [],
                    statsById,
                    matchesStore,
                    statsStore,
                  });
                } catch (err) {
                  fail(err);
                }
              };
            };
          };
        };
        tx.oncomplete = () => {
          notifyChange('player_stats_updated');
          resolve(outcome);
        };
        tx.onerror = () => reject(failure || tx.error);
        tx.onabort = () => reject(failure || tx.error || new Error('Transação abortada.'));
      })
  );
}

function goalkeeperOfSide(statsById, teamId) {
  for (const row of statsById.values()) {
    if (row.teamId === teamId && row.wasGoalkeeper) return row.playerId;
  }
  return null;
}

function putMatch(ctx, next) {
  ctx.matchesStore.put(next);
  ctx.match = next;
}

function applyRecordQuickGoal(ctx, { teamId, scorerId, assistId = null }) {
  if (!scorerId) throw new Error('Selecione quem marcou o gol.');
  const { match, rosters, teams, players, statsById } = ctx;
  if (teamId !== match.teamA && teamId !== match.teamB) {
    throw new Error('O gol tem de ser de um dos times da partida.');
  }
  const otherTeamId = teamId === match.teamA ? match.teamB : match.teamA;
  const roster = (teamId === match.teamA ? rosters.idsA : rosters.idsB).map(String);
  const finalized = match.status === 'finalized';
  let sideGoalkeeper = goalkeeperOfSide(statsById, teamId);

  const roleOf = (playerId) => {
    if (roster.includes(String(playerId))) return 'field';
    if (sideGoalkeeper && String(sideGoalkeeper) === String(playerId)) return 'goalkeeper';
    if (sideGoalkeeper) return null;
    if (isOnEitherFieldRoster(playerId, rosters.idsA, rosters.idsB)) return null;
    if (String(goalkeeperOfSide(statsById, otherTeamId)) === String(playerId)) return null;
    if (!finalized && !isEligibleExternalGoalkeeper(playerId, match, teams, players)) return null;
    return 'goalkeeper';
  };

  const scorerRole = roleOf(scorerId);
  if (!scorerRole) {
    throw new Error('Quem marcou tem de estar no elenco ou ser o goleiro desse time.');
  }
  if (scorerRole === 'goalkeeper') sideGoalkeeper = scorerId;
  const assist =
    assistId && String(assistId) !== String(scorerId) && roleOf(assistId) ? assistId : null;

  const goalkeeperRowsCreated = [];
  const bump = (playerId, field) => {
    const asGoalkeeper = !roster.includes(String(playerId));
    if (asGoalkeeper && !statsById.has(quickGoalStatId(match.id, teamId, playerId))) {
      goalkeeperRowsCreated.push(playerId);
    }
    bumpStat(ctx, teamId, playerId, field, 1, { asGoalkeeper });
  };
  bump(scorerId, 'goals');
  if (assist) bump(assist, 'assists');

  const event = { id: crypto.randomUUID(), teamId, scorerId, assistId: assist };
  if (goalkeeperRowsCreated.length) event.goalkeeperRowsCreated = goalkeeperRowsCreated;
  putMatch(ctx, { ...match, events: [...(match.events || []), event] });
  return event;
}

function applyRemoveQuickGoal(ctx, eventId) {
  const { match } = ctx;
  const event = (match.events || []).find((e) => e.id === eventId);
  if (!event) throw new Error('Gol não encontrado nesta partida.');
  const created = new Set((event.goalkeeperRowsCreated || []).map(String));
  const undo = (playerId, field) =>
    bumpStat(ctx, event.teamId, playerId, field, -1, {
      dropEmptyGoalkeeper: created.has(String(playerId)),
    });
  putMatch(ctx, { ...match, events: match.events.filter((e) => e.id !== eventId) });
  undo(event.scorerId, 'goals');
  if (event.assistId) undo(event.assistId, 'assists');
  return event;
}

/**
 * Grava um gol no placar da partida (agendada ou finalizada): evento em `match.events` e +1 em
 * player_stats (gol do autor, assistência do parceiro do mesmo lado). Autor ou assistência podem
 * ser o goleiro externo do lado (mesmas regras do modal de stats). Assistência igual ao autor é ignorada.
 */
export async function recordQuickGoal(matchId, goal) {
  return quickGoalTx(matchId, (ctx) => applyRecordQuickGoal(ctx, goal));
}

/** Remove um gol rápido e desfaz a soma em player_stats. */
export async function removeQuickGoal(matchId, eventId) {
  return quickGoalTx(matchId, (ctx) => applyRemoveQuickGoal(ctx, eventId));
}

/**
 * Corrige autor/assistência/lado de um gol já lançado, numa transação só.
 * O evento editado vai para o fim da lista (ordem dos gols não é placar).
 */
export async function updateQuickGoal(matchId, eventId, goal) {
  return quickGoalTx(matchId, (ctx) => {
    const previous = applyRemoveQuickGoal(ctx, eventId);
    return applyRecordQuickGoal(ctx, { teamId: previous.teamId, ...goal });
  });
}

/**
 * Corrige o resultado de uma partida finalizada (A/B/Empate). Recalcula V/E/D pelas stats;
 * não mexe em elencos, fila nem agenda a próxima partida.
 */
export async function updateFinalizedMatchResult(matchId, result) {
  if (!['A_win', 'B_win', 'draw'].includes(result)) {
    throw new Error('Resultado inválido.');
  }
  const db = await openDB();
  const tx = db.transaction('matches', 'readwrite');
  const store = tx.objectStore('matches');
  return new Promise((resolve, reject) => {
    let failure = null;
    let updated = null;
    const req = store.get(matchId);
    req.onsuccess = () => {
      const match = req.result;
      if (!match || match.status !== 'finalized') {
        failure = new Error('Só é possível corrigir o resultado de partida finalizada.');
        tx.abort();
        return;
      }
      updated = enrichMatchRecord({ ...match, result });
      store.put(updated);
    };
    tx.oncomplete = () => {
      notifyChange('match_result_updated');
      resolve(updated);
    };
    tx.onerror = () => reject(failure || tx.error);
    tx.onabort = () => reject(failure || tx.error || new Error('Transação abortada.'));
  });
}

// ---------- Estatísticas da rodada ----------

export async function getRoundStatistics(roundId) {
  const matches = await getMatches(roundId);
  const finalized = matches.filter((m) => m.status === 'finalized' && m.result);
  const db = await openDB();
  const tx = db.transaction(['player_stats', 'players'], 'readonly');
  const allStats = await promisify(tx.objectStore('player_stats').getAll());
  const players = await promisify(tx.objectStore('players').getAll());
  const teams = await getTeams(roundId);
  const playerIdsInRound = new Set();
  for (const t of teams) {
    for (const pid of t.players || []) playerIdsInRound.add(pid);
  }
  const statsForRound = (allStats || []).filter((s) => s.roundId === roundId);
  return aggregatePlayerStatistics({
    players,
    statsRows: statsForRound,
    finalizedMatches: finalized,
    seedPlayerIds: playerIdsInRound,
  });
}

function aggregatePlayerStatistics({ players, statsRows, finalizedMatches, seedPlayerIds = null }) {
  const playerById = Object.fromEntries((players || []).map((p) => [p.id, p]));
  const byPlayer = {};

  function ensurePlayerRow(pid) {
    if (!byPlayer[pid]) {
      byPlayer[pid] = {
        playerId: pid,
        name: playerById[pid]?.name || pid,
        goals: 0,
        assists: 0,
        ownGoals: 0,
        matches: new Set(),
        goalkeeperMatches: new Set(),
        wins: 0,
        losses: 0,
        draws: 0,
      };
    }
    return byPlayer[pid];
  }

  if (seedPlayerIds) {
    for (const pid of seedPlayerIds) ensurePlayerRow(pid);
  } else {
    for (const p of players || []) ensurePlayerRow(p.id);
  }

  const finalizedById = new Map((finalizedMatches || []).map((m) => [m.id, m]));
  const statsByMatch = {};
  for (const s of statsRows || []) {
    if (!finalizedById.has(s.matchId)) continue;
    const row = ensurePlayerRow(s.playerId);
    row.goals += Number(s.goals) || 0;
    row.assists += Number(s.assists) || 0;
    row.ownGoals += Number(s.ownGoals) || 0;
    row.matches.add(s.matchId);
    if (s.wasGoalkeeper) row.goalkeeperMatches.add(s.matchId);
    if (!statsByMatch[s.matchId]) statsByMatch[s.matchId] = [];
    statsByMatch[s.matchId].push(s);
  }

  for (const m of finalizedMatches || []) {
    const matchStats = statsByMatch[m.id] || [];
    const seen = new Set();
    for (const s of matchStats) {
      if (seen.has(s.playerId)) continue;
      seen.add(s.playerId);
      const row = ensurePlayerRow(s.playerId);
      if (m.draw) row.draws += 1;
      else if (m.winningTeamId === s.teamId) row.wins += 1;
      else row.losses += 1;
    }
  }

  return Object.values(byPlayer).map((row) => ({
    ...row,
    matches: row.matches.size,
    goalkeeperMatches: row.goalkeeperMatches.size,
  }));
}

export async function getGlobalPlayerStatistics() {
  const matches = await getMatches();
  const finalized = matches.filter((m) => m.status === 'finalized' && m.result);
  const db = await openDB();
  const tx = db.transaction(['player_stats', 'players'], 'readonly');
  const allStats = await promisify(tx.objectStore('player_stats').getAll());
  const players = await promisify(tx.objectStore('players').getAll());
  return aggregatePlayerStatistics({
    players,
    statsRows: allStats || [],
    finalizedMatches: finalized,
  });
}

const NIGHT_STORES = ['players', 'teams', 'matches', 'rounds', 'meta', 'player_stats'];

function metaValue(meta, key) {
  const row = (meta || []).find((item) => item.key === key);
  return row ? row.value : null;
}

function withMetaValue(meta, key, value) {
  const next = (meta || []).filter((item) => item.key !== key);
  next.push({ key, value });
  return next;
}

/**
 * Um momento da noite: as seis stores numa transação readonly.
 * Placar, estatísticas da rodada e estatísticas globais saem do mesmo array de stats.
 */
export async function loadNightSnapshot() {
  const db = await openDB();
  const tx = db.transaction(NIGHT_STORES, 'readonly');
  const [playersRaw, teamsRaw, matchesRaw, roundsRaw, metaRaw, statsRaw] = await Promise.all([
    promisify(tx.objectStore('players').getAll()),
    promisify(tx.objectStore('teams').getAll()),
    promisify(tx.objectStore('matches').getAll()),
    promisify(tx.objectStore('rounds').getAll()),
    promisify(tx.objectStore('meta').getAll()),
    promisify(tx.objectStore('player_stats').getAll()),
  ]);

  let rounds = [...(roundsRaw || [])].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );
  let meta = metaRaw || [];
  let activeRoundId = metaValue(meta, 'activeRoundId');
  const roundKnown = rounds.some((round) => round.id === activeRoundId);
  if (!activeRoundId || !roundKnown) {
    if (rounds.length === 0) {
      const created = await createRound();
      rounds = [created];
      activeRoundId = created.id;
    } else {
      activeRoundId = rounds[0].id;
      await setActiveRoundId(activeRoundId);
    }
    meta = withMetaValue(meta, 'activeRoundId', activeRoundId);
  }

  const players = [...(playersRaw || [])].sort(
    (a, b) => new Date(a.joinedAt) - new Date(b.joinedAt)
  );
  const teams = activeRoundId
    ? (teamsRaw || []).filter((team) => team.roundId === activeRoundId)
    : [...(teamsRaw || [])];
  const matches = activeRoundId
    ? (matchesRaw || []).filter((match) => match.roundId === activeRoundId)
    : [...(matchesRaw || [])];
  const playerStats = statsRaw || [];
  const finalizedRound = matches.filter((match) => match.status === 'finalized' && match.result);
  const finalizedAll = (matchesRaw || []).filter(
    (match) => match.status === 'finalized' && match.result
  );
  const playerIdsInRound = new Set();
  for (const team of teams) {
    for (const playerId of team.players || []) playerIdsInRound.add(playerId);
  }

  const roundStats = activeRoundId
    ? aggregatePlayerStatistics({
        players,
        statsRows: playerStats.filter((row) => row.roundId === activeRoundId),
        finalizedMatches: finalizedRound,
        seedPlayerIds: playerIdsInRound,
      })
    : [];
  const globalStats = aggregatePlayerStatistics({
    players,
    statsRows: playerStats,
    finalizedMatches: finalizedAll,
  });
  const matchScores = activeRoundId
    ? matchScoresForMatches(matches, playerStats, activeRoundId)
    : {};

  return {
    players,
    teams,
    matches,
    rounds,
    meta,
    player_stats: playerStats,
    activeRoundId,
    roundStats,
    globalStats,
    matchScores,
  };
}

// ---------- Próxima partida ----------

export async function suggestNextMatchForRound(roundId, teamSize = 5) {
  const teams = await getTeams(roundId);
  return computeSuggestNextMatch(teams, teamSize);
}

export async function runDatastoreMaintenance() {
  const db = await openDB();
  const readTx = db.transaction(['players', 'teams', 'matches', 'rounds', 'player_stats'], 'readonly');
  const players = await promisify(readTx.objectStore('players').getAll());
  const teams = await promisify(readTx.objectStore('teams').getAll());
  const matches = await promisify(readTx.objectStore('matches').getAll());
  const rounds = await promisify(readTx.objectStore('rounds').getAll());
  const stats = await promisify(readTx.objectStore('player_stats').getAll());

  const matchIds = new Set((matches || []).map((m) => m.id));
  const roundIds = new Set((rounds || []).map((r) => r.id));

  const orphanStatIds = [];
  for (const row of stats || []) {
    if (!matchIds.has(row.matchId) || !roundIds.has(row.roundId)) {
      orphanStatIds.push(row.id);
    }
  }

  const playerIdStrSet = new Set((players || []).map((p) => String(p.id)));
  const playerByIdMaint = Object.fromEntries((players || []).map((p) => [String(p.id), p]));

  const cleanedTeams = [];
  let scrubbedTeamPlayerSlots = 0;
  for (const team of teams || []) {
    const orig = team.players || [];
    const next = orig.filter((pid) => {
      if (!playerIdStrSet.has(String(pid))) return false;
      const p = playerByIdMaint[String(pid)];
      if (!p) return false;
      if (team.status === 'waiting') {
        return isStatusAvailable(p.status) && !isGoalkeeperOnlyPlayer(p);
      }
      if (team.status === 'in_field') {
        return p.status === 'in_field';
      }
      return true;
    });
    if (next.length !== orig.length) {
      scrubbedTeamPlayerSlots += orig.length - next.length;
      cleanedTeams.push({ ...team, players: next });
    }
  }

  const teamById = new Map((teams || []).map((t) => [t.id, { ...t }]));
  for (const c of cleanedTeams) {
    if ((c.players || []).length === 0) teamById.delete(c.id);
    else teamById.set(c.id, c);
  }
  const onRoster = new Set();
  for (const t of teamById.values()) {
    for (const pid of t.players || []) {
      onRoster.add(String(pid));
    }
  }
  const staleInFieldIds = (players || [])
    .filter((p) => p.status === 'in_field' && !onRoster.has(String(p.id)))
    .sort(sortPlayersByJoinedAtThenId)
    .map((p) => p.id);

  if (!orphanStatIds.length && !cleanedTeams.length && !staleInFieldIds.length) {
    return {
      removedStats: 0,
      scrubbedTeamPlayerSlots: 0,
      teamsUpdated: 0,
      requeuedGhostInField: 0,
    };
  }

  const writeTx = db.transaction(['player_stats', 'teams', 'players'], 'readwrite');
  const statsStore = writeTx.objectStore('player_stats');
  const teamsStore = writeTx.objectStore('teams');
  const playersStore = writeTx.objectStore('players');
  for (const statId of orphanStatIds) statsStore.delete(statId);
  for (const team of cleanedTeams) {
    if ((team.players || []).length === 0) teamsStore.delete(team.id);
    else teamsStore.put(team);
  }

  return new Promise((resolve, reject) => {
    const finish = () => {
      writeTx.oncomplete = () => {
        notifyChange('datastore_maintenance');
        resolve({
          removedStats: orphanStatIds.length,
          scrubbedTeamPlayerSlots,
          teamsUpdated: cleanedTeams.length,
          requeuedGhostInField: staleInFieldIds.length,
        });
      };
      writeTx.onerror = () => reject(writeTx.error);
    };

    if (!staleInFieldIds.length) {
      finish();
      return;
    }

    const pAll = playersStore.getAll();
    pAll.onsuccess = () => {
      const raw = pAll.result || [];
      const playerMap = Object.fromEntries(raw.map((p) => [p.id, { ...p }]));
      const startSlot = nextRequeueSlotMs(playerMap);
      rejoinPlayersToQueuePreservingOrder(playerMap, staleInFieldIds, startSlot);
      for (const pid of staleInFieldIds) {
        const p = playerMap[pid];
        if (p) playersStore.put(p);
      }
      finish();
    };
    pAll.onerror = () => reject(pAll.error);
  });
}

// ---------- Export / Import ----------

export async function exportData() {
  const db = await openDB();
  const tx = db.transaction(
    ['players', 'teams', 'matches', 'rounds', 'meta', 'player_stats'],
    'readonly'
  );
  const players = await promisify(tx.objectStore('players').getAll());
  const teams = await promisify(tx.objectStore('teams').getAll());
  const matches = await promisify(tx.objectStore('matches').getAll());
  const rounds = await promisify(tx.objectStore('rounds').getAll());
  const meta = await promisify(tx.objectStore('meta').getAll());
  const player_stats = await promisify(tx.objectStore('player_stats').getAll());
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    players,
    teams,
    matches,
    rounds,
    meta,
    player_stats,
    exportedAt: new Date().toISOString(),
  };
}

export async function importData(json) {
  if (
    !json ||
    !Array.isArray(json.players) ||
    !Array.isArray(json.teams) ||
    !Array.isArray(json.matches) ||
    (json.meta != null && !Array.isArray(json.meta)) ||
    (json.player_stats != null && !Array.isArray(json.player_stats))
  ) {
    throw new Error('JSON inválido. Deve conter players, teams e matches.');
  }

  const hasRounds = Array.isArray(json.rounds) && json.rounds.length > 0;
  const metaRows = json.meta || [];
  const statsRows = json.player_stats || [];

  const db = await openDB();
  const stores = ['players', 'teams', 'matches', 'rounds', 'meta', 'player_stats'];
  const tx = db.transaction(stores, 'readwrite');

  for (const name of stores) {
    tx.objectStore(name).clear();
  }

  for (const player of json.players) {
    tx.objectStore('players').add({
      ...player,
      ...(player.status === 'injured' ? { status: 'tired' } : {}),
      preferGoalkeeper: Boolean(player.preferGoalkeeper || player.goalkeeperOnly),
      goalkeeperOnly: Boolean(player.goalkeeperOnly),
    });
  }

  if (hasRounds) {
    for (const r of json.rounds) {
      tx.objectStore('rounds').add(r);
    }
    for (const team of json.teams) {
      tx.objectStore('teams').add(team);
    }
    for (const match of json.matches) {
      tx.objectStore('matches').add(match);
    }
  } else {
    const roundId = crypto.randomUUID();
    const ts = Date.now();
    const now = new Date(ts).toISOString();
    tx.objectStore('rounds').add({
      id: roundId,
      name: `Rodada ${new Date(ts).toLocaleString('pt-BR')}`,
      createdAt: now,
      updatedAt: now,
      status: 'active',
    });
    tx.objectStore('meta').put({ key: 'activeRoundId', value: roundId });
    for (const team of json.teams) {
      tx.objectStore('teams').add({
        ...team,
        roundId,
        isBlocked: team.isBlocked ?? false,
      });
    }
    for (const match of json.matches) {
      tx.objectStore('matches').add({
        ...match,
        roundId,
        status: match.status || 'finalized',
      });
    }
  }

  for (const row of metaRows) {
    tx.objectStore('meta').put(row);
  }
  for (const row of statsRows) {
    tx.objectStore('player_stats').put(row);
  }

  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      notifyChange('data_imported');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Regrava a noite exatamente como `exportData()` a capturou (Desfazer resultado).
 * Diferente de `importData`, não cria rodada nem normaliza registros.
 */
export async function restoreNightSnapshot(snapshot) {
  const stores = ['players', 'teams', 'matches', 'rounds', 'meta', 'player_stats'];
  if (!snapshot || stores.some((name) => !Array.isArray(snapshot[name]))) {
    throw new Error('Snapshot da noite inválido.');
  }
  const db = await openDB();
  const tx = db.transaction(stores, 'readwrite');
  for (const name of stores) {
    const store = tx.objectStore(name);
    store.clear();
    for (const row of snapshot[name]) store.put(row);
  }
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      notifyChange('night_restored');
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transação abortada.'));
  });
}

export function onChange(callback) {
  if (!broadcastChannel) {
    return () => {};
  }
  const handler = (event) => {
    callback(event.data);
  };
  broadcastChannel.addEventListener('message', handler);
  return () => {
    broadcastChannel.removeEventListener('message', handler);
  };
}

export async function deleteDatabase() {
  closeDB();
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      reject(new Error('A limpeza vai terminar quando as outras abas fecharem.'));
    };
  });
}
