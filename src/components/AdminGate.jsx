import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient.js';
import { isAdmin } from '../../supabase/functions/_shared/adminAuth.js';

// Lembra o último admin que entrou neste aparelho: sem internet a sessão não renova,
// e a noite na quadra não pode travar por isso.
const ADMIN_CACHE_KEY = 'patron.admin-user-id';
const NOT_ADMIN = 'Esta conta não é de administrador.';

function rememberAdmin(user) {
  try {
    localStorage.setItem(ADMIN_CACHE_KEY, user.id);
  } catch {
    // armazenamento indisponível: segue sem o modo offline
  }
}

function forgetAdmin() {
  try {
    localStorage.removeItem(ADMIN_CACHE_KEY);
  } catch {
    // nada a limpar
  }
}

function hasRememberedAdmin() {
  try {
    return Boolean(localStorage.getItem(ADMIN_CACHE_KEY));
  } catch {
    return false;
  }
}

/**
 * Só renderiza o app para a conta com papel admin no Supabase Auth.
 * Sem Supabase configurado (desenvolvimento e e2e), o app abre direto.
 */
export default function AdminGate({ children }) {
  const [status, setStatus] = useState(supabase ? 'checking' : 'admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    const applySession = (session) => {
      if (!active) return;
      if (session?.user && isAdmin(session.user)) {
        rememberAdmin(session.user);
        setStatus('admin');
      } else {
        if (session?.user) supabase.auth.signOut({ scope: 'local' });
        forgetAdmin();
        setStatus('signed-out');
      }
    };

    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError && hasRememberedAdmin()) {
          if (active) setStatus('admin');
          return;
        }
        applySession(data?.session);
      })
      .catch(() => {
        if (active) setStatus(hasRememberedAdmin() ? 'admin' : 'signed-out');
      });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        forgetAdmin();
        if (active) setStatus('signed-out');
      } else if (session) {
        applySession(session);
      }
    });

    return () => {
      active = false;
      data?.subscription?.unsubscribe();
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError || !data?.session) {
        setError(signInError?.message || 'Não foi possível entrar.');
      } else if (!isAdmin(data.session.user)) {
        await supabase.auth.signOut({ scope: 'local' });
        setError(NOT_ADMIN);
      }
    } catch (err) {
      setError(err?.message || 'Não foi possível entrar.');
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'admin') return children;

  return (
    <div className="app-container admin-gate" data-testid="admin-gate">
      <section className="panel admin-gate-panel" aria-labelledby="admin-gate-heading">
        <h1 id="admin-gate-heading">Fila de Times</h1>
        {status === 'checking' ? (
          <p>Carregando…</p>
        ) : (
          <form className="cloud-login" onSubmit={handleSubmit}>
            <p>Entre com a conta de administrador.</p>
            <label className="field-label" htmlFor="admin-email">
              E-mail
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              className="input-text"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <label className="field-label" htmlFor="admin-password">
              Senha
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              className="input-text"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {error ? (
              <p className="login-error" role="alert">
                {error}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Entrando…' : 'Entrar'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
