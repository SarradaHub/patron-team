import React, { useState } from 'react';
import ConfirmDialog from './ConfirmDialog.jsx';

const CLEAR_NIGHT_CONFIRM_MESSAGE =
  'Isso apaga a fila, os times formados e os resultados desta rodada salvos apenas neste navegador. Se você não enviou um backup para a nuvem, esses dados serão perdidos.';

/**
 * Manutenção (details fechado): limpar referências órfãs e limpar a noite local.
 */
export default function MaintenancePanel({ onRunMaintenance, onClearLocalCache, disabled = false }) {
  const [confirm, setConfirm] = useState(null);

  return (
    <div className="maintenance-panel" data-testid="maintenance-panel">
      <div className="maintenance-row">
        <div>
          <h3 className="maintenance-title">Limpar referências</h3>
          <p className="info-message subtle">
            Limpa referências órfãs entre times, partidas e estatísticas.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline"
          disabled={disabled}
          data-testid="run-maintenance-button"
          onClick={() => setConfirm('maintenance')}
        >
          Limpar referências
        </button>
      </div>
      <div className="maintenance-row">
        <div>
          <h3 className="maintenance-title">Limpar cache local</h3>
          <p className="info-message subtle">
            Remove dados do navegador (IndexedDB). Não apaga o backup enviado para a nuvem.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirm('clear')}
          className="btn btn-danger-outline"
          data-testid="clear-local-cache-button"
        >
          Limpar cache local
        </button>
      </div>
      {confirm === 'maintenance' && (
        <ConfirmDialog
          title="Manutenção"
          message="Executar manutenção de dados agora?"
          confirmLabel="Confirmar"
          cancelLabel="Cancelar"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            onRunMaintenance?.();
          }}
        />
      )}
      {confirm === 'clear' && (
        <ConfirmDialog
          title="Limpar noite local?"
          message={CLEAR_NIGHT_CONFIRM_MESSAGE}
          confirmLabel="Limpar noite local"
          cancelLabel="Cancelar"
          destructive
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            onClearLocalCache?.();
          }}
        />
      )}
    </div>
  );
}
