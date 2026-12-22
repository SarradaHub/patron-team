import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import Controls from '../src/components/Controls.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Adicionar jogador', () => {
  let container;
  let root;

  afterEach(() => {
    if (root) {
      act(() => {
        root.unmount();
      });
    }
    container?.remove();
  });

  it('shows an inline error when the name is empty', async () => {
    const onAddPlayer = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <Controls
          onAddPlayer={onAddPlayer}
          activeRoundId="round-1"
          teamSize={5}
          onTeamSizeChange={() => {}}
        />
      );
    });

    const submit = container.querySelector('[data-testid=add-player-submit]');
    await act(async () => {
      submit.click();
    });

    expect(container.querySelector('#add-player-error')?.textContent).toBe(
      'Informe o nome do jogador.'
    );
    expect(onAddPlayer).not.toHaveBeenCalled();
  });

  const renderControls = async (props) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <Controls activeRoundId="round-1" teamSize={5} onTeamSizeChange={() => {}} {...props} />
      );
    });
    return container.querySelector('[data-testid=add-player-input]');
  };

  const typeName = async (input, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const optionLabels = () =>
    [...container.querySelectorAll('.player-select__option')].map((el) => el.textContent);

  it('sugere jogadores do aparelho e da nuvem e não oferece cadastrar nome repetido', async () => {
    const input = await renderControls({
      onAddPlayer: vi.fn(),
      players: [{ id: 'a', name: 'João' }],
      loadRemotePlayers: async () => [{ id: 'b', name: 'Joana' }],
    });
    await typeName(input, 'joão');
    expect(optionLabels()).toEqual(['João']);

    await typeName(input, 'jo');
    expect(optionLabels()).toEqual(['Joananuvem', 'João', 'Cadastrar "jo"']);
  });

  it('escolher um jogador existente reaproveita o cadastro', async () => {
    const onAddPlayer = vi.fn();
    const onAddExistingPlayer = vi.fn();
    const player = { id: 'b', name: 'Joana' };
    const input = await renderControls({
      onAddPlayer,
      onAddExistingPlayer,
      loadRemotePlayers: async () => [player],
    });
    await typeName(input, 'joa');
    const option = container.querySelector('.player-select__option');
    await act(async () => {
      option.click();
    });
    expect(onAddExistingPlayer).toHaveBeenCalledWith(player);
    expect(onAddPlayer).not.toHaveBeenCalled();
  });

  it('aceita o próximo nome enquanto o anterior ainda está gravando', async () => {
    let finishFirst;
    const onAddPlayer = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValue(true);
    const input = await renderControls({ onAddPlayer });
    const submit = container.querySelector('[data-testid=add-player-submit]');

    await typeName(input, 'Carlos');
    await act(async () => {
      submit.click();
    });
    await typeName(input, 'Ana');
    await act(async () => {
      finishFirst(true);
    });
    expect(input.value).toBe('Ana');
    await act(async () => {
      submit.click();
    });

    expect(onAddPlayer.mock.calls.map(([name]) => name)).toEqual(['Carlos', 'Ana']);
  });

  it('mantém o nome digitado quando o cadastro é recusado', async () => {
    const onAddPlayer = vi.fn().mockResolvedValue(false);
    const input = await renderControls({ onAddPlayer });
    await typeName(input, 'Ana');
    await act(async () => {
      container.querySelector('[data-testid=add-player-submit]').click();
    });
    expect(onAddPlayer).toHaveBeenCalledWith('Ana', { goalkeeperOnly: false });
    expect(input.value).toBe('Ana');
  });
});
