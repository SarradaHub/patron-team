import { describe, it, expect } from 'vitest';
import {
  filterRosterOptions,
  findPlayerByName,
  normalizePlayerName,
  rosterOptions,
} from '../src/domain/playerSearch.js';

describe('busca de jogadores', () => {
  it('normaliza espaços, maiúsculas e acentos', () => {
    expect(normalizePlayerName('  João   Pedro ')).toBe('joao pedro');
    expect(normalizePlayerName(null)).toBe('');
  });

  it('acha jogador com o mesmo nome normalizado', () => {
    const players = [{ id: 'a', name: 'João' }];
    expect(findPlayerByName(players, ' joao ')).toEqual(players[0]);
    expect(findPlayerByName(players, 'Joana')).toBeNull();
    expect(findPlayerByName(players, '   ')).toBeNull();
  });

  it('junta aparelho e nuvem sem repetir id', () => {
    const options = rosterOptions(
      [{ id: 'a', name: 'Ana' }],
      [
        { id: 'a', name: 'Ana' },
        { id: 'b', name: 'Bruno' },
      ]
    );
    expect(options.map((o) => [o.value, o.source])).toEqual([
      ['a', 'local'],
      ['b', 'cloud'],
    ]);
  });

  it('filtra por trecho do nome em ordem alfabética', () => {
    const options = rosterOptions([
      { id: 'b', name: 'Mário' },
      { id: 'a', name: 'Amaro' },
      { id: 'c', name: 'Zeca' },
    ]);
    expect(filterRosterOptions(options, 'mar').map((o) => o.label)).toEqual(['Amaro', 'Mário']);
  });
});
