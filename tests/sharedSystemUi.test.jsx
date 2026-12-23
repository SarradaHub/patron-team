import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import QueueList from '../src/components/QueueList.jsx';
import SubstitutePicker from '../src/components/SubstitutePicker.jsx';
import RoundStatistics from '../src/components/RoundStatistics.jsx';
import PlayerStats from '../src/components/PlayerStats.jsx';
import MatchHistory from '../src/components/MatchHistory.jsx';
import { buildStatsCsv } from '../src/domain/statsCsv.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

async function render(node) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(node);
  });
}

const byLabel = (label) => container.querySelector(`[aria-label="${label}"]`);
const byText = (text) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === text);

afterEach(() => {
  if (root) {
    act(() => {
      root.unmount();
    });
  }
  root = null;
  container?.remove();
});

const players = [
  { id: 'a', name: 'Ana', status: 'in_field' },
  { id: 'b', name: 'Bia', status: 'available' },
  { id: 'c', name: 'Caio', status: 'tired' },
];

describe('fila com setas e só Cansado', () => {
  it('primeiro não sobe, último não desce e o clique pede a troca', async () => {
    const onMove = vi.fn();
    await render(
      <QueueList players={players} onRemove={() => {}} onMove={onMove} skillById={new Map([['a', 7]])} />
    );
    expect(byLabel('Subir Ana na fila').disabled).toBe(true);
    expect(byLabel('Descer Caio na fila').disabled).toBe(true);
    await act(async () => {
      byLabel('Subir Bia na fila').click();
    });
    expect(onMove).toHaveBeenCalledWith(players[1], 'up');
    expect(container.textContent).toContain('Nível 7');
    expect(container.textContent).not.toMatch(/Lesion|Lesão/);
    expect(container.textContent).toContain('Cansado');
  });
});

describe('substituição na ordem da fila', () => {
  it('lista candidatos na ordem recebida com a posição', async () => {
    await render(
      <SubstitutePicker
        title="Quem entra no lugar?"
        message="."
        candidates={[players[1], { id: 'd', name: 'Duda' }]}
        queuePositionById={{ b: 2, d: 4 }}
        onPick={() => {}}
        onCancel={() => {}}
      />
    );
    const items = [...document.querySelectorAll('[data-testid="substitute-picker-list"] li')].map((li) =>
      li.textContent.replace(/\s+/g, ' ').trim()
    );
    expect(items).toEqual(['#2Bia', '#4Duda']);
  });
});

describe('estatísticas', () => {
  const rows = [
    { playerId: 'a', name: 'Ana', goals: 5, assists: 0, ownGoals: 0, matches: 2, wins: 0, draws: 1, losses: 1 },
    { playerId: 'b', name: 'Bia', goals: 0, assists: 1, ownGoals: 1, matches: 2, wins: 2, draws: 0, losses: 0 },
  ];

  it('rodada abre ordenada por Pts e mostra KPIs reais', async () => {
    await render(<RoundStatistics rows={rows} finalizedMatches={2} />);
    const names = [...container.querySelectorAll('tbody .stats-name')].map((td) => td.textContent);
    expect(names).toEqual(['Bia', 'Ana']);
    expect(container.querySelector('[data-testid="kpi-round-goals"] dd').textContent).toBe('6');
    expect(container.querySelector('[data-testid="kpi-round-average"] dd').textContent).toBe('3,0');
    const pts = container.querySelector('tbody tr td[data-label="Pts"]');
    expect(pts.textContent).toBe('6');
  });

  it('global filtra Só goleiro e mostra o Top 6 de G+A', async () => {
    await render(
      <PlayerStats
        players={[
          { id: 'a', name: 'Ana', status: 'available', goals: 3, assists: 1 },
          { id: 'g', name: 'Gol', status: 'available', goalkeeperOnly: true, goals: 0, assists: 0 },
        ]}
      />
    );
    expect(container.querySelector('[data-testid="top-contributors"]').textContent).toContain('Ana');
    await act(async () => {
      byText('Só goleiro').click();
    });
    const names = [...container.querySelectorAll('tbody .stats-name')].map((td) => td.textContent);
    expect(names).toEqual(['Gol']);
  });

  it('CSV sai com BOM, separador ; e aspas quando preciso', () => {
    const csv = buildStatsCsv(
      [
        { label: 'Jogador', value: (r) => r.name },
        { label: 'Gols', value: (r) => r.goals },
      ],
      [{ name: 'Zé; "Bola"', goals: 2 }]
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFJogador;Gols\r\n"Zé; ""Bola""";2\r\n');
  });
});

describe('editar jogo finalizado no histórico', () => {
  it('Editar jogo abre gols e correção do resultado sem finalizar de novo', async () => {
    const onCorrectResult = vi.fn();
    const match = {
      id: 'm1',
      roundId: 'r1',
      status: 'finalized',
      result: 'A_win',
      teamA: 'ta',
      teamB: 'tb',
      rosterA: ['p1'],
      rosterB: ['p2'],
      timestamp: '2026-12-17T22:00:00Z',
      events: [],
    };
    await render(
      <MatchHistory
        matches={[match]}
        teams={[]}
        players={[
          { id: 'p1', name: 'Ana' },
          { id: 'p2', name: 'Bia' },
        ]}
        matchScores={{ m1: { scoreA: 1, scoreB: 0 } }}
        onQuickGoal={() => true}
        onCorrectResult={onCorrectResult}
      />
    );
    expect(container.querySelector('[data-testid="quick-goal-board"]')).toBeNull();
    await act(async () => {
      container.querySelector('[data-testid="edit-finalized-m1"]').click();
    });
    expect(container.querySelector('[data-testid="quick-goal-board"]')).not.toBeNull();
    const current = container.querySelector('[data-testid="correct-result-m1-A_win"]');
    expect(current.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      container.querySelector('[data-testid="correct-result-m1-draw"]').click();
    });
    expect(onCorrectResult).toHaveBeenCalledWith(match, 'draw');
  });
});
