import React, { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import ConfirmDialog from './ConfirmDialog.jsx';

const IMPORT_CONFIRM_MESSAGE =
  'Apagar todos os dados locais (fila, times, partidas)? Não afeta a nuvem. Exporte antes se precisar do backup.';

function readJsonFile(event, onJson) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (loaded) => {
    let json;
    try {
      json = JSON.parse(loaded.target.result);
    } catch {
      toast.error('Erro ao ler arquivo JSON. Verifique o formato.');
      return;
    }
    onJson(json);
  };
  reader.readAsText(file);
  event.target.value = '';
}

/**
 * Nuvem, Backup e Restore: envio das estatísticas em destaque, restore e extras da rodada no details.
 */
export default function CloudPanel({
  onExport,
  onImport,
  onExportPlayers,
  onImportPlayers,
  onRegisterPelada,
  loginOpen = false,
  loginError = '',
  cloudEmail = null,
  onCloudSignIn,
}) {
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [pendingImport, setPendingImport] = useState(null);
  const fileInputRef = useRef(null);
  const rosterInputRef = useRef(null);

  return (
    <div className="cloud-panel" data-testid="cloud-panel">
      <p className="info-message">
        Envia para o Supabase a pelada deste aparelho: jogadores, times, partidas e as estatísticas
        da rodada.
      </p>
      {cloudEmail ? (
        <p className="cloud-account">
          Conectado como <span data-testid="cloud-account-email">{cloudEmail}</span>
        </p>
      ) : null}
      <div className="backup-buttons">
        <button
          type="button"
          onClick={onExport}
          className="btn btn-primary"
          data-testid="export-data-button"
        >
          Enviar estatísticas da rodada
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="btn btn-outline"
          data-testid="import-data-button"
        >
          Importar backup
        </button>
      </div>
      <details className="cloud-more" data-testid="cloud-more">
        <summary>Mais opções da rodada</summary>
        <div className="backup-buttons">
          <button
            type="button"
            onClick={onExportPlayers}
            className="btn btn-ghost"
            data-testid="export-players-button"
          >
            Baixar jogadores
          </button>
          <button
            type="button"
            onClick={() => rosterInputRef.current?.click()}
            className="btn btn-ghost"
            data-testid="import-players-button"
          >
            Enviar jogadores
          </button>
          <button
            type="button"
            onClick={onRegisterPelada}
            className="btn btn-ghost"
            data-testid="register-pelada-button"
          >
            Presença de hoje
          </button>
        </div>
      </details>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        style={{ display: 'none' }}
        onChange={(event) => readJsonFile(event, setPendingImport)}
      />
      <input
        ref={rosterInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(event) => readJsonFile(event, (json) => onImportPlayers?.(json))}
      />
      {loginOpen && !cloudEmail ? (
        <form
          className="cloud-login"
          onSubmit={(event) => {
            event.preventDefault();
            onCloudSignIn?.(loginUser, loginPass);
          }}
        >
          <label className="field-label" htmlFor="login-user">
            E-mail
          </label>
          <input
            id="login-user"
            type="email"
            autoComplete="username"
            className="input-text"
            value={loginUser}
            onChange={(event) => setLoginUser(event.target.value)}
          />
          <label className="field-label" htmlFor="login-pass">
            Senha
          </label>
          <input
            id="login-pass"
            type="password"
            autoComplete="current-password"
            className="input-text"
            value={loginPass}
            onChange={(event) => setLoginPass(event.target.value)}
          />
          {loginError ? (
            <p className="login-error" role="alert">
              {loginError}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary">
            Entrar
          </button>
        </form>
      ) : null}
      {pendingImport && (
        <ConfirmDialog
          title="Importar backup"
          message={IMPORT_CONFIRM_MESSAGE}
          confirmLabel="Apagar dados locais"
          cancelLabel="Cancelar"
          destructive
          onCancel={() => setPendingImport(null)}
          onConfirm={() => {
            const json = pendingImport;
            setPendingImport(null);
            onImport(json);
          }}
        />
      )}
    </div>
  );
}
