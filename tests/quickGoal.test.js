/**
 * Gol rápido no placar: evento na partida + soma em player_stats, e o inverso ao remover.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  deleteDatabase,
  ensureDefaultActiveRound,
  getActiveRoundId,
  addPlayer,
  formTeam,
  scheduleMatch,
  finalizeMatch,
  getMatchById,
  getMatchScoresForRound,
  listPlayerStatsForMatch,
  recordQuickGoal,
  removeQuickGoal,
  bulkUpsertPlayerStats,
} from '../src/api/indexeddb.js';

async function scheduledMatch() {
  await ensureDefaultActiveRound();
  const roundId = await getActiveRoundId();
  for (let i = 1; i <= 10; i += 1) {
    await addPlayer(`Jogador ${i}`);
    await new Promise((r) => setTimeout(r, 2));
  }
  const teamA = await formTeam(5, roundId);
  const teamB = await formTeam(5, roundId);
  const match = await scheduleMatch(roundId, teamA.id, teamB.id, { teamSize: 5 });
  return { roundId, teamA, teamB, match };
}

async function statOf(matchId, playerId) {
  const rows = await listPlayerStatsForMatch(matchId);
  const row = rows.find((r) => r.playerId === playerId);
  return { goals: row?.goals ?? 0, assists: row?.assists ?? 0, exists: Boolean(row) };
}

beforeEach(async () => {
  await deleteDatabase();
});

describe('gol rápido', () => {
  it('sobe o placar do lado e o gol do autor', async () => {
    const { roundId, teamA, match } = await scheduledMatch();
    const scorer = teamA.players[0];

    const event = await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: scorer });

    expect(event).toMatchObject({ teamId: teamA.id, scorerId: scorer, assistId: null });
    const scores = await getMatchScoresForRound(roundId);
    expect(scores[match.id]).toMatchObject({ scoreA: 1, scoreB: 0 });
    expect(await statOf(match.id, scorer)).toMatchObject({ goals: 1, assists: 0 });
    const saved = await getMatchById(match.id);
    expect(saved.events).toEqual([event]);
  });

  it('soma a assistência do parceiro do mesmo lado', async () => {
    const { teamB, match } = await scheduledMatch();
    const [scorer, partner] = teamB.players;

    await recordQuickGoal(match.id, { teamId: teamB.id, scorerId: scorer, assistId: partner });

    expect(await statOf(match.id, scorer)).toMatchObject({ goals: 1, assists: 0 });
    expect(await statOf(match.id, partner)).toMatchObject({ goals: 0, assists: 1 });
  });

  it('remover o gol devolve placar e stats ao que eram', async () => {
    const { roundId, teamA, match } = await scheduledMatch();
    const [scorer, partner] = teamA.players;
    await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: scorer });
    const second = await recordQuickGoal(match.id, {
      teamId: teamA.id,
      scorerId: scorer,
      assistId: partner,
    });

    await removeQuickGoal(match.id, second.id);

    expect((await getMatchScoresForRound(roundId))[match.id]).toMatchObject({ scoreA: 1 });
    expect(await statOf(match.id, scorer)).toMatchObject({ goals: 1 });
    expect(await statOf(match.id, partner)).toEqual({ goals: 0, assists: 0, exists: false });
    expect((await getMatchById(match.id)).events).toHaveLength(1);
  });

  it('sem autor não grava nada', async () => {
    const { teamA, match } = await scheduledMatch();
    await expect(
      recordQuickGoal(match.id, { teamId: teamA.id, scorerId: null })
    ).rejects.toThrow('Selecione quem marcou o gol.');
    expect(await listPlayerStatsForMatch(match.id)).toEqual([]);
    expect((await getMatchById(match.id)).events).toBeUndefined();
  });

  it('assistência igual ao autor não conta', async () => {
    const { teamA, match } = await scheduledMatch();
    const scorer = teamA.players[0];
    const event = await recordQuickGoal(match.id, {
      teamId: teamA.id,
      scorerId: scorer,
      assistId: scorer,
    });
    expect(event.assistId).toBeNull();
    expect(await statOf(match.id, scorer)).toMatchObject({ goals: 1, assists: 0 });
  });

  it('recusa autor do outro time, também em partida finalizada', async () => {
    const { teamA, teamB, match } = await scheduledMatch();
    await expect(
      recordQuickGoal(match.id, { teamId: teamA.id, scorerId: teamB.players[0] })
    ).rejects.toThrow('elenco');
    expect(await listPlayerStatsForMatch(match.id)).toEqual([]);

    await finalizeMatch(match.id, 'A_win');
    await expect(
      recordQuickGoal(match.id, { teamId: teamA.id, scorerId: teamB.players[0] })
    ).rejects.toThrow('elenco');
  });
});

describe('gol rápido com goleiro', () => {
  async function withGoalkeepers() {
    const ctx = await scheduledMatch();
    const gk1 = await addPlayer('Goleiro Um', { goalkeeperOnly: true });
    const gk2 = await addPlayer('Goleiro Dois', { goalkeeperOnly: true });
    return { ...ctx, gk1, gk2 };
  }

  async function statRow(matchId, playerId) {
    return (await listPlayerStatsForMatch(matchId)).find((r) => r.playerId === playerId);
  }

  it('goleiro externo marca e vira o goleiro daquele lado', async () => {
    const { roundId, teamA, match, gk1 } = await withGoalkeepers();

    await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: gk1.id });

    expect(await statRow(match.id, gk1.id)).toMatchObject({
      teamId: teamA.id,
      goals: 1,
      wasGoalkeeper: true,
    });
    const scores = (await getMatchScoresForRound(roundId))[match.id];
    expect(scores).toMatchObject({ scoreA: 1, goalkeeperA: gk1.id, goalkeeperB: null });
  });

  it('goleiro dá assistência para jogador de linha', async () => {
    const { teamB, match, gk1 } = await withGoalkeepers();
    const scorer = teamB.players[0];
    const event = await recordQuickGoal(match.id, {
      teamId: teamB.id,
      scorerId: scorer,
      assistId: gk1.id,
    });
    expect(event.assistId).toBe(gk1.id);
    expect(await statRow(match.id, gk1.id)).toMatchObject({ assists: 1, wasGoalkeeper: true });
  });

  it('um goleiro por lado e não nos dois lados', async () => {
    const { teamA, teamB, match, gk1, gk2 } = await withGoalkeepers();
    await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: gk1.id });

    await expect(
      recordQuickGoal(match.id, { teamId: teamA.id, scorerId: gk2.id })
    ).rejects.toThrow('goleiro desse time');
    await expect(
      recordQuickGoal(match.id, { teamId: teamB.id, scorerId: gk1.id })
    ).rejects.toThrow('goleiro desse time');
    expect(await statRow(match.id, gk2.id)).toBeUndefined();
  });

  it('remover o gol apaga a linha de goleiro criada pelo gol rápido', async () => {
    const { roundId, teamA, match, gk1 } = await withGoalkeepers();
    const event = await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: gk1.id });

    await removeQuickGoal(match.id, event.id);

    expect(await statRow(match.id, gk1.id)).toBeUndefined();
    expect((await getMatchScoresForRound(roundId))[match.id].goalkeeperA).toBeNull();
  });

  it('goleiro escolhido no modal continua depois de remover o gol', async () => {
    const { roundId, teamA, match, gk1 } = await withGoalkeepers();
    await bulkUpsertPlayerStats(match.id, roundId, [
      { playerId: gk1.id, teamId: teamA.id, goals: 0, assists: 0, ownGoals: 0, wasGoalkeeper: true },
    ]);
    const event = await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: gk1.id });
    expect(event.goalkeeperRowsCreated).toBeUndefined();

    await removeQuickGoal(match.id, event.id);

    expect(await statRow(match.id, gk1.id)).toMatchObject({ goals: 0, wasGoalkeeper: true });
  });
});
