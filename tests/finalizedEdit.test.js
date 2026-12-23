/**
 * Jogo finalizado: eventos (incluir, corrigir, remover) e correção do resultado sem girar a fila.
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
  getMatches,
  getPlayers,
  getTeams,
  getRoundStatistics,
  getMatchScoresForRound,
  listPlayerStatsForMatch,
  recordQuickGoal,
  removeQuickGoal,
  updateQuickGoal,
  updateFinalizedMatchResult,
} from '../src/api/indexeddb.js';

async function finalizedMatch() {
  await ensureDefaultActiveRound();
  const roundId = await getActiveRoundId();
  for (let i = 1; i <= 10; i += 1) {
    await addPlayer(`Jogador ${i}`);
    await new Promise((r) => setTimeout(r, 2));
  }
  const teamA = await formTeam(5, roundId);
  const teamB = await formTeam(5, roundId);
  const match = await scheduleMatch(roundId, teamA.id, teamB.id, { teamSize: 5 });
  await recordQuickGoal(match.id, { teamId: teamA.id, scorerId: teamA.players[0] });
  await finalizeMatch(match.id, 'A_win', { teamSize: 5 });
  return { roundId, teamA, teamB, match };
}

const statOf = async (matchId, playerId) =>
  (await listPlayerStatsForMatch(matchId)).find((r) => r.playerId === playerId);

beforeEach(async () => {
  await deleteDatabase();
});

describe('editar jogo finalizado', () => {
  it('inclui gol no elenco gravado mesmo com o time perdedor dissolvido', async () => {
    const { roundId, teamB, match } = await finalizedMatch();
    expect((await getTeams(roundId)).some((t) => t.id === teamB.id)).toBe(false);

    await recordQuickGoal(match.id, {
      teamId: teamB.id,
      scorerId: teamB.players[1],
      assistId: teamB.players[2],
    });

    const scores = await getMatchScoresForRound(roundId);
    expect(scores[match.id]).toMatchObject({ scoreA: 1, scoreB: 1 });
    expect(await statOf(match.id, teamB.players[1])).toMatchObject({ goals: 1 });
    expect(await statOf(match.id, teamB.players[2])).toMatchObject({ assists: 1 });
    expect((await getMatchById(match.id)).status).toBe('finalized');
  });

  it('corrige autor e assistência de um gol numa transação', async () => {
    const { teamA, match } = await finalizedMatch();
    const [original] = (await getMatchById(match.id)).events;

    const edited = await updateQuickGoal(match.id, original.id, {
      scorerId: teamA.players[1],
      assistId: teamA.players[0],
    });

    expect(edited).toMatchObject({ teamId: teamA.id, scorerId: teamA.players[1] });
    expect(await statOf(match.id, teamA.players[1])).toMatchObject({ goals: 1, assists: 0 });
    expect(await statOf(match.id, teamA.players[0])).toMatchObject({ goals: 0, assists: 1 });
    const events = (await getMatchById(match.id)).events;
    expect(events).toHaveLength(1);
    expect(events[0].id).toBe(edited.id);
  });

  it('remove gol de finalizada e devolve as stats', async () => {
    const { roundId, teamA, match } = await finalizedMatch();
    const [goal] = (await getMatchById(match.id)).events;

    await removeQuickGoal(match.id, goal.id);

    expect(await statOf(match.id, teamA.players[0])).toBeUndefined();
    expect((await getMatchScoresForRound(roundId))[match.id]).toMatchObject({ scoreA: 0, scoreB: 0 });
  });

  it('corrige o resultado, recalcula V/E/D e não mexe em fila, times nem partidas', async () => {
    const { roundId, teamA, teamB, match } = await finalizedMatch();
    const playersBefore = await getPlayers();
    const teamsBefore = await getTeams(roundId);
    const matchesBefore = await getMatches(roundId);

    const saved = await updateFinalizedMatchResult(match.id, 'B_win');

    expect(saved).toMatchObject({ result: 'B_win', draw: false, winningTeamId: teamB.id });
    expect(await getPlayers()).toEqual(playersBefore);
    expect(await getTeams(roundId)).toEqual(teamsBefore);
    expect((await getMatches(roundId)).length).toBe(matchesBefore.length);

    const stats = await getRoundStatistics(roundId);
    const scorer = stats.find((row) => row.playerId === teamA.players[0]);
    expect(scorer).toMatchObject({ wins: 0, losses: 1 });

    await updateFinalizedMatchResult(match.id, 'draw');
    const afterDraw = await getRoundStatistics(roundId);
    expect(afterDraw.find((row) => row.playerId === teamA.players[0])).toMatchObject({
      draws: 1,
      losses: 0,
    });
  });

  it('recusa corrigir resultado de partida agendada', async () => {
    await ensureDefaultActiveRound();
    const roundId = await getActiveRoundId();
    for (let i = 1; i <= 4; i += 1) await addPlayer(`J${i}`);
    const a = await formTeam(2, roundId);
    const b = await formTeam(2, roundId);
    const match = await scheduleMatch(roundId, a.id, b.id, { teamSize: 2 });
    await expect(updateFinalizedMatchResult(match.id, 'A_win')).rejects.toThrow('finalizada');
    await expect(updateFinalizedMatchResult(match.id, 'x')).rejects.toThrow('inválido');
  });
});
