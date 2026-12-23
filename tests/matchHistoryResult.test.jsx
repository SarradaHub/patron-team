import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import MatchHistory from '../src/components/MatchHistory.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const match = {
  id: 'm1',
  roundId: 'r1',
  status: 'scheduled',
  teamA: 'ta',
  teamB: 'tb',
  timestamp: '2026-12-17T22:00:00Z',
};
const teams = [
  { id: 'ta', players: ['p1'] },
  { id: 'tb', players: ['p2'] },
];

describe('resultado no histórico', () => {
  let container;
  let root;

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it.each([
    ['Com camisa venceu', 'A_win'],
    ['Sem camisa venceu', 'B_win'],
    ['Empate', 'draw'],
  ])('%s finaliza na hora, sem diálogo', async (label, result) => {
    const onFinalizeResult = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MatchHistory
          matches={[match]}
          teams={teams}
          matchScores={{ m1: { scoreA: 0, scoreB: 0 } }}
          onEditStats={() => {}}
          onFinalizeResult={onFinalizeResult}
        />
      );
    });

    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label
    );
    await act(async () => {
      button.click();
    });

    expect(onFinalizeResult).toHaveBeenCalledWith(match, result);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
