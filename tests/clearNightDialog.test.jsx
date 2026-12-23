import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import CloudPanel from '../src/components/CloudPanel.jsx';
import MaintenancePanel from '../src/components/MaintenancePanel.jsx';
import ConfirmDialog from '../src/components/ConfirmDialog.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const byText = (root, text) =>
  [...root.querySelectorAll('button')].find((button) => button.textContent.trim() === text);

function pressKey(target, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('nuvem progressiva e limpar noite local na manutenção', () => {
  let container;
  let root;

  afterEach(() => {
    if (root) {
      act(() => {
        root.unmount();
      });
    }
    root = null;
    container?.remove();
    document.body.style.overflow = '';
  });

  function renderCloud() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(<CloudPanel onExport={() => {}} onImport={() => {}} />);
    });
  }

  function renderMaintenance(onClearLocalCache = () => {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(<MaintenancePanel onClearLocalCache={onClearLocalCache} />);
    });
  }

  it('envio das estatísticas é o primário e as opções da rodada ficam no details', () => {
    renderCloud();
    const details = container.querySelector('[data-testid="cloud-more"]');
    expect(details.tagName).toBe('DETAILS');
    expect(details.open).toBe(false);
    expect(details.querySelector('summary').textContent).toBe('Mais opções da rodada');
    for (const id of ['export-players-button', 'import-players-button', 'register-pelada-button']) {
      expect(details.contains(container.querySelector(`[data-testid="${id}"]`))).toBe(true);
    }
    for (const id of ['export-data-button', 'import-data-button']) {
      expect(details.contains(container.querySelector(`[data-testid="${id}"]`))).toBe(false);
    }
    const send = container.querySelector('[data-testid="export-data-button"]');
    expect(send.textContent).toBe('Enviar estatísticas da rodada');
    expect(send.className).toContain('btn-primary');
    expect(container.querySelector('[data-testid="clear-local-cache-button"]')).toBeNull();
    expect(byText(container, 'Sair')).toBeUndefined();
    expect(container.querySelector('[data-testid="import-data-button"]').textContent).toBe(
      'Importar backup'
    );
  });

  it('abre o modal destrutivo com foco em Cancelar e só limpa no clique', async () => {
    const onClear = vi.fn();
    renderMaintenance(onClear);

    await act(async () => {
      container.querySelector('[data-testid="clear-local-cache-button"]').click();
    });
    expect(container.querySelector('#confirm-dialog-title').textContent).toBe(
      'Limpar noite local?'
    );
    expect(container.textContent).toContain(
      'Isso apaga a fila, os times formados e os resultados desta rodada salvos apenas neste navegador.'
    );
    const cancel = byText(container, 'Cancelar');
    const confirm = byText(container, 'Limpar noite local');
    expect(document.activeElement).toBe(cancel);
    expect(confirm.className).toContain('btn-danger-solid');

    confirm.focus();
    let event;
    await act(async () => {
      event = pressKey(confirm, 'Enter');
    });
    expect(event.defaultPrevented).toBe(true);
    expect(onClear).not.toHaveBeenCalled();

    await act(async () => {
      confirm.click();
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(container.querySelector('#confirm-dialog-title')).toBeNull();
  });

  it('fecha com Escape sem limpar', async () => {
    const onClear = vi.fn();
    renderMaintenance(onClear);
    await act(async () => {
      container.querySelector('[data-testid="clear-local-cache-button"]').click();
    });
    await act(async () => {
      pressKey(document, 'Escape');
    });
    expect(container.querySelector('#confirm-dialog-title')).toBeNull();
    expect(onClear).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog destrutivo', () => {
  let container;
  let root;

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.style.overflow = '';
  });

  it('prende o Tab entre Cancelar e confirmar', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <ConfirmDialog
          title="Apagar?"
          message="Sem volta."
          confirmLabel="Apagar"
          destructive
          onCancel={() => {}}
          onConfirm={() => {}}
        />
      );
    });
    const cancel = byText(container, 'Cancelar');
    const confirm = byText(container, 'Apagar');
    expect(document.activeElement).toBe(cancel);

    confirm.focus();
    await act(async () => {
      pressKey(confirm, 'Tab');
    });
    expect(document.activeElement).toBe(cancel);
  });

  it('não bloqueia Enter quando o diálogo não é destrutivo', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <ConfirmDialog title="Ok?" message="." onCancel={() => {}} onConfirm={() => {}} />
      );
    });
    const confirm = byText(container, 'Confirmar');
    confirm.focus();
    let event;
    await act(async () => {
      event = pressKey(confirm, 'Enter');
    });
    expect(event.defaultPrevented).toBe(false);
  });
});
