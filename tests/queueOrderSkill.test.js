/**
 * Setas da fila (troca de joinedAt com o vizinho), nível técnico e rebalancear por nível.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  deleteDatabase,
  closeDB,
  ensureDefaultActiveRound,
  getActiveRoundId,
  addPlayer,
  getPlayers,
  formTeam,
  movePlayerInQueue,
  rebalanceTeams,
  bulkUpsertPlayerStats,
  scheduleMatch,
  finalizeMatch,
  getTeams,
} from '../src/api/indexeddb.js';
import { skillPoints, sortIdsBySkill } from '../src/domain/skillLevel.js';

async function addMany(names) {
  const out = [];
  for (const name of names) {
    out.push(await addPlayer(name));
    await new Promise((r) => setTimeout(r, 2));
  }
  return out;
}

const names = async () => (await getPlayers()).map((p) => p.name);

beforeEach(async () => {
  await deleteDatabase();
});

describe('mover jogador na fila', () => {
  it('sobe e desce trocando só com o vizinho', async () => {
    await addMany(['Ana', 'Bia', 'Caio', 'Duda']);
    const ids = async () => (await getPlayers()).map((p) => p.id);

    const [, bia] = await getPlayers();
    expect(await movePlayerInQueue(bia.id, 'up', await ids())).toBe(true);
    expect(await names()).toEqual(['Bia', 'Ana', 'Caio', 'Duda']);

    const caio = (await getPlayers()).find((p) => p.name === 'Caio');
    await movePlayerInQueue(caio.id, 'down', await ids());
    expect(await names()).toEqual(['Bia', 'Ana', 'Duda', 'Caio']);
  });

  it('primeiro não sobe e último não desce', async () => {
    const [ana, , caio] = await addMany(['Ana', 'Bia', 'Caio']);
    const ids = (await getPlayers()).map((p) => p.id);
    expect(await movePlayerInQueue(ana.id, 'up', ids)).toBe(false);
    expect(await movePlayerInQueue(caio.id, 'down', ids)).toBe(false);
    expect(await names()).toEqual(['Ana', 'Bia', 'Caio']);
  });

  it('na lista de goleiros troca com o goleiro vizinho, pulando quem não é goleiro', async () => {
    await addMany(['Ana']);
    const [gk1] = await Promise.all([addPlayer('Gol 1', { goalkeeperOnly: true })]);
    await new Promise((r) => setTimeout(r, 2));
    await addMany(['Bia']);
    const gk2 = await addPlayer('Gol 2', { goalkeeperOnly: true });

    await movePlayerInQueue(gk2.id, 'up', [gk1.id, gk2.id]);

    const ordered = (await getPlayers()).filter((p) => p.goalkeeperOnly).map((p) => p.name);
    expect(ordered).toEqual(['Gol 2', 'Gol 1']);
  });

  it('formar time segue a nova ordem', async () => {
    await ensureDefaultActiveRound();
    const roundId = await getActiveRoundId();
    const [, , caio] = await addMany(['Ana', 'Bia', 'Caio']);
    let ids = (await getPlayers()).map((p) => p.id);
    await movePlayerInQueue(caio.id, 'up', ids);
    ids = (await getPlayers()).map((p) => p.id);
    await movePlayerInQueue(caio.id, 'up', ids);

    const team = await formTeam(2, roundId);
    const byId = Object.fromEntries((await getPlayers()).map((p) => [p.id, p.name]));
    expect(team.players.map((id) => byId[id])).toEqual(['Caio', 'Ana']);
  });

  it('rejeita direção inválida e jogador fora da lista', async () => {
    const [ana] = await addMany(['Ana']);
    await expect(movePlayerInQueue(ana.id, 'left', [ana.id])).rejects.toThrow('Direção');
    await expect(movePlayerInQueue(ana.id, 'up', [])).rejects.toThrow('lista');
  });
});

describe('nível técnico', () => {
  it('soma G + A + 3×V + E', () => {
    expect(skillPoints({ goals: 2, assists: 1, wins: 2, draws: 1, losses: 4 })).toBe(10);
    expect(skillPoints(null)).toBe(0);
  });

  it('ordena por nível, depois joinedAt e id', () => {
    const skill = new Map([
      ['a', 3],
      ['b', 7],
      ['c', 3],
    ]);
    const players = {
      a: { joinedAt: '2026-01-01T10:00:00Z' },
      b: { joinedAt: '2026-01-01T09:00:00Z' },
      c: { joinedAt: '2026-01-01T08:00:00Z' },
    };
    expect(sortIdsBySkill(['a', 'b', 'c'], skill, players)).toEqual(['b', 'c', 'a']);
  });

  it('rebalancear distribui em round-robin a partir do maior nível', async () => {
    await ensureDefaultActiveRound();
    const roundId = await getActiveRoundId();
    await addMany(['Ana', 'Bia', 'Caio', 'Duda', 'Eva', 'Fabi']);
    const teamA = await formTeam(2, roundId);
    const teamB = await formTeam(2, roundId);
    const byName = Object.fromEntries((await getPlayers()).map((p) => [p.name, p.id]));

    const match = await scheduleMatch(roundId, teamA.id, teamB.id, { teamSize: 2 });
    await bulkUpsertPlayerStats(match.id, roundId, [
      { playerId: byName.Bia, teamId: teamA.id, goals: 3, assists: 0, ownGoals: 0, wasGoalkeeper: false },
      { playerId: byName.Duda, teamId: teamB.id, goals: 1, assists: 0, ownGoals: 0, wasGoalkeeper: false },
    ]);
    await finalizeMatch(match.id, 'A_win', { teamSize: 2 });

    const inField = async () => (await getTeams(roundId)).filter((t) => t.status === 'in_field');
    if ((await inField()).length < 2) await formTeam(2, roundId);
    expect((await inField()).length).toBe(2);
    expect((await inField()).some((t) => t.players.includes(byName.Ana) && t.players.includes(byName.Bia))).toBe(true);
    const rebalanced = await rebalanceTeams(roundId);
    const [first, second] = rebalanced.map((t) => t.players);
    expect(first[0]).toBe(byName.Bia);
    expect(second[0]).toBe(byName.Ana);
  });
});

describe('migração v4', () => {
  it('lesionado gravado antes vira cansado ao abrir o banco', async () => {
    closeDB();
    await deleteDatabase();
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('teamQueueDB', 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        const players = db.createObjectStore('players', { keyPath: 'id' });
        players.createIndex('joinedAt', 'joinedAt', { unique: false });
        players.createIndex('status', 'status', { unique: false });
        const teams = db.createObjectStore('teams', { keyPath: 'id' });
        teams.createIndex('status', 'status', { unique: false });
        teams.createIndex('roundId', 'roundId', { unique: false });
        const matches = db.createObjectStore('matches', { keyPath: 'id' });
        matches.createIndex('roundId', 'roundId', { unique: false });
        db.createObjectStore('rounds', { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'key' });
        const ps = db.createObjectStore('player_stats', { keyPath: 'id' });
        ps.createIndex('matchId', 'matchId', { unique: false });
        ps.createIndex('roundId', 'roundId', { unique: false });
        players.put({
          id: 'p1',
          name: 'Lesionado',
          status: 'injured',
          joinedAt: '2026-01-01T10:00:00Z',
        });
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });

    const [player] = await getPlayers();
    expect(player.status).toBe('tired');
  });
});
