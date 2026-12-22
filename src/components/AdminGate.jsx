import React, { useEffect, useRef, useState } from 'react';
import { fetchEnabledProviders, supabase } from '../lib/supabaseClient.js';
import { isAdmin } from '../../supabase/functions/_shared/adminAuth.js';

// Lembra o último admin que entrou neste aparelho: sem internet a sessão não renova,
// e a noite na quadra não pode travar por isso.
const ADMIN_CACHE_KEY = 'patron.admin-user-id';
const NOT_ADMIN = 'Esta conta não é de administrador.';
const MIN_PASSWORD_LENGTH = 8;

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

function returnUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

function arrivedFromRecoveryLink() {
  return /(^|[#&?])type=recovery(&|$)/.test(`${window.location.hash}${window.location.search}`);
}

/**
 * Só renderiza o app para a conta com papel admin no Supabase Auth.
 * Sem Supabase configurado (desenvolvimento e e2e), o app abre direto.
 */
export default function AdminGate({ children }) {
  const recovering = useRef(Boolean(supabase) && arrivedFromRecoveryLink());
  const [status, setStatus] = useState(() => {
    if (!supabase) return 'admin';
    return recovering.current ? 'recovery' : 'checking';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [providers, setProviders] = useState([]);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    fetchEnabledProviders().then((enabled) => {
      if (active) setProviders(enabled);
    });

    const applySession = (session) => {
      if (!active || recovering.current) return;
      if (session?.user && isAdmin(session.user)) {
        rememberAdmin(session.user);
        setStatus('admin');
      } else {
        if (session?.user) {
          supabase.auth.signOut({ scope: 'local' });
          setError(NOT_ADMIN);
        }
        forgetAdmin();
        setStatus('signed-out');
      }
    };

    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError && hasRememberedAdmin()) {
          if (active && !recovering.current) setStatus('admin');
          return;
        }
        applySession(data?.session);
      })
      .catch(() => {
        if (active && !recovering.current) setStatus(hasRememberedAdmin() ? 'admin' : 'signed-out');
      });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        recovering.current = true;
        if (active) setStatus('recovery');
      } else if (event === 'SIGNED_OUT') {
        forgetAdmin();
        if (active && !recovering.current) setStatus('signed-out');
      } else if (session) {
        applySession(session);
      }
    });

    return () => {
      active = false;
      data?.subscription?.unsubscribe();
    };
  }, []);

  const run = async (task) => {
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (err) {
      setError(err?.message || 'Não foi possível concluir.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignIn = (event) => {
    event.preventDefault();
    run(async () => {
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
    });
  };

  const handleForgot = (event) => {
    event.preventDefault();
    run(async () => {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: returnUrl(),
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setNotice('Se houver uma conta com esse e-mail, enviamos um link para criar uma nova senha.');
    });
  };

  const handleNewPassword = (event) => {
    event.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }
    run(async () => {
      const { data, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      recovering.current = false;
      window.history.replaceState(null, '', returnUrl());
      setPassword('');
      if (isAdmin(data?.user)) {
        rememberAdmin(data.user);
        setStatus('admin');
      } else {
        await supabase.auth.signOut({ scope: 'local' });
        setStatus('signed-out');
        setNotice('Senha alterada.');
        setError(NOT_ADMIN);
      }
    });
  };

  const handleOAuth = (provider) =>
    run(async () => {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: returnUrl() },
      });
      if (oauthError) setError(oauthError.message);
    });

  const switchTo = (next) => {
    setError('');
    setNotice('');
    setPassword('');
    setStatus(next);
  };

  if (status === 'admin') return children;

  const messages = (
    <>
      {notice ? (
        <p className="admin-gate-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="login-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  const emailField = (
    <>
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
    </>
  );

  const passwordField = (label, autoComplete) => (
    <>
      <label className="field-label" htmlFor="admin-password">
        {label}
      </label>
      <input
        id="admin-password"
        type="password"
        autoComplete={autoComplete}
        className="input-text"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
    </>
  );

  let content;
  if (status === 'checking') {
    content = <p>Carregando…</p>;
  } else if (status === 'forgot') {
    content = (
      <form className="cloud-login" onSubmit={handleForgot}>
        <p>Informe o e-mail da conta. Enviaremos um link para criar uma nova senha.</p>
        {emailField}
        {messages}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Enviando…' : 'Enviar link'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => switchTo('signed-out')}>
          Voltar para Entrar
        </button>
      </form>
    );
  } else if (status === 'recovery') {
    content = (
      <form className="cloud-login" onSubmit={handleNewPassword}>
        <p>Crie uma nova senha para a sua conta.</p>
        {passwordField('Nova senha', 'new-password')}
        {messages}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Salvando…' : 'Salvar nova senha'}
        </button>
      </form>
    );
  } else {
    content = (
      <>
        <form className="cloud-login" onSubmit={handleSignIn}>
          <p>Entre com a conta de administrador.</p>
          {emailField}
          {passwordField('Senha', 'current-password')}
          {messages}
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Entrando…' : 'Entrar'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => switchTo('forgot')}>
            Esqueci minha senha
          </button>
        </form>
        {providers.length > 0 ? (
          <div className="admin-gate-providers">
            <p>ou entre com</p>
            {providers.map((provider) => (
              <button
                key={provider.id}
                type="button"
                className="btn btn-outline"
                disabled={submitting}
                onClick={() => handleOAuth(provider.id)}
              >
                {provider.label}
              </button>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="app-container admin-gate" data-testid="admin-gate">
      <section className="panel admin-gate-panel" aria-labelledby="admin-gate-heading">
        <h1 id="admin-gate-heading">Fila de Times</h1>
        {content}
      </section>
    </div>
  );
}
