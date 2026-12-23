import { describe, it, expect } from 'vitest';
import {
  buildTeamLabelById,
  teamLabelAtIndex,
  labelMatchSide,
  matchSideName,
  nextFreeLabelIndex,
  shirtLabelChanges,
} from '../src/domain/teamLabels.js';

describe('teamLabels', () => {
  it('teamLabelAtIndex: Com camisa, Sem camisa, depois letras C–Z', () => {
    expect(teamLabelAtIndex(0)).toBe('Com camisa');
    expect(teamLabelAtIndex(1)).toBe('Sem camisa');
    expect(teamLabelAtIndex(2)).toBe('Time C');
    expect(teamLabelAtIndex(25)).toBe('Time Z');
  });

  it('buildTeamLabelById: sem rótulo gravado, em campo primeiro, depois aguardando', () => {
    const map = buildTeamLabelById([{ id: 'a' }, { id: 'b' }], [{ id: 'c' }]);
    expect(map).toEqual({ a: 'Com camisa', b: 'Sem camisa', c: 'Time C' });
  });

  it('buildTeamLabelById: o rótulo gravado não muda com a posição', () => {
    const map = buildTeamLabelById(
      [{ id: 'b', labelIndex: 1 }],
      [{ id: 'c', labelIndex: 2 }, { id: 'old' }]
    );
    expect(map).toEqual({ b: 'Sem camisa', c: 'Time C', old: 'Com camisa' });
  });

  it('nextFreeLabelIndex reaproveita o menor índice livre', () => {
    expect(nextFreeLabelIndex([])).toBe(0);
    expect(
      nextFreeLabelIndex([
        { id: 'b', labelIndex: 1, status: 'in_field' },
        { id: 'c', labelIndex: 2, status: 'waiting' },
      ])
    ).toBe(0);
    expect(nextFreeLabelIndex([{ id: 'old', status: 'in_field' }])).toBe(1);
  });

  it('matchSideName usa o rótulo do time, não o lado do placar', () => {
    const match = { teamA: 'x', teamB: 'y' };
    const byId = {
      x: { id: 'x', labelIndex: 2, players: [1, 2, 3] },
      y: { id: 'y', displayName: 'Verde', labelIndex: 0, players: [4] },
    };
    expect(matchSideName(match, 'A', byId)).toBe('Time C');
    expect(matchSideName(match, 'B', byId)).toBe('Verde');
    expect(labelMatchSide('x', 'A', byId, match)).toBe('Time C (3 jog.)');
    expect(labelMatchSide('y', 'B', byId, match)).toBe('Verde (1 jog.)');
  });

  it('matchSideName de time que já saiu usa o nome gravado na partida', () => {
    const match = { teamA: 'gone', teamB: 'y', teamALabel: 'Time D' };
    expect(matchSideName(match, 'A', {})).toBe('Time D');
    expect(matchSideName({ teamA: 'gone', teamB: 'y' }, 'A', {})).toBe('Com camisa');
    expect(matchSideName({ teamA: 'gone', teamB: 'gone2' }, 'B', {})).toBe('Sem camisa');
  });

  describe('shirtLabelChanges', () => {
    it('quem entra em campo assume o nome de camisa livre', () => {
      const teams = [
        { id: 'stay', labelIndex: 0, status: 'in_field', createdAt: '1' },
        { id: 'in', labelIndex: 2, status: 'in_field', createdAt: '2' },
      ];
      expect(shirtLabelChanges(['stay', 'in'], teams)).toEqual({ in: 1 });
    });

    it('se ficou o Sem camisa, quem entra vira Com camisa', () => {
      const teams = [
        { id: 'stay', labelIndex: 1, status: 'in_field', createdAt: '1' },
        { id: 'in', labelIndex: 3, status: 'in_field', createdAt: '2' },
      ];
      expect(shirtLabelChanges(['stay', 'in'], teams)).toEqual({ in: 0 });
    });

    it('troca com o time da espera que estava com o nome livre', () => {
      const teams = [
        { id: 'stay', labelIndex: 0, status: 'in_field', createdAt: '1' },
        { id: 'in', labelIndex: 2, status: 'in_field', createdAt: '2' },
        { id: 'wait', labelIndex: 1, status: 'waiting', createdAt: '3' },
      ];
      expect(shirtLabelChanges(['stay', 'in'], teams)).toEqual({ in: 1, wait: 2 });
    });

    it('não muda nada quando os dois já são Com/Sem camisa', () => {
      const teams = [
        { id: 'a', labelIndex: 1, status: 'in_field', createdAt: '1' },
        { id: 'b', labelIndex: 0, status: 'in_field', createdAt: '2' },
      ];
      expect(shirtLabelChanges(['a', 'b'], teams)).toEqual({});
    });

    it('dois times novos em campo ficam com Com e Sem camisa', () => {
      const teams = [
        { id: 'c', labelIndex: 2, status: 'in_field', createdAt: '1' },
        { id: 'd', labelIndex: 3, status: 'in_field', createdAt: '2' },
      ];
      expect(shirtLabelChanges(['c', 'd'], teams)).toEqual({ c: 0, d: 1 });
    });
  });
});
