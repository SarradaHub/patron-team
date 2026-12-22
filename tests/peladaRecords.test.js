import { describe, it, expect } from 'vitest';
import {
  brasiliaDate,
  playedOnDate,
  playerRows,
  sessionLocation,
} from '../supabase/functions/_shared/peladaRecords.js';

describe('registros da pelada', () => {
  it('monta o elenco do dia', () => {
    const players = [
      { id: 'p1', name: 'Ana', preferGoalkeeper: true, joinedAt: '2026-01-01T00:00:00.000Z' },
      { id: '', name: 'Sem id' },
    ];
    expect(playerRows(players)).toEqual([
      {
        id: 'p1',
        name: 'Ana',
        goalkeeper_only: false,
        prefer_goalkeeper: true,
        joined_at: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('aceita só uma data AAAA-MM-DD', () => {
    expect(playedOnDate('2026-12-17')).toBe('2026-12-17');
    expect(playedOnDate('ontem')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('usa o dia civil de Brasília, mesmo depois das 21h', () => {
    expect(brasiliaDate(new Date('2026-12-23T01:30:00.000Z'))).toBe('2026-12-22');
    expect(brasiliaDate(new Date('2026-12-23T03:00:00.000Z'))).toBe('2026-12-23');
  });

  it('usa COPM quando o local não vem', () => {
    expect(sessionLocation(' Arena ')).toBe('Arena');
    expect(sessionLocation('')).toBe('COPM');
    expect(sessionLocation(undefined)).toBe('COPM');
  });
});
