import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

const {
  signInMock,
  signOutMock,
  getSessionMock,
  onAuthStateChangeMock,
  resetPasswordMock,
  updateUserMock,
  oauthMock,
  providersMock,
} = vi.hoisted(() => ({
  signInMock: vi.fn(),
  signOutMock: vi.fn(),
  getSessionMock: vi.fn(),
  onAuthStateChangeMock: vi.fn(),
  resetPasswordMock: vi.fn(),
  updateUserMock: vi.fn(),
  oauthMock: vi.fn(),
  providersMock: vi.fn(),
}));

vi.mock('../src/lib/supabaseClient.js', () => ({
  supabase: {
    auth: {
      signInWithPassword: signInMock,
      signOut: signOutMock,
      getSession: getSessionMock,
      onAuthStateChange: onAuthStateChangeMock,
      resetPasswordForEmail: resetPasswordMock,
      updateUser: updateUserMock,
      signInWithOAuth: oauthMock,
    },
  },
  isSupabaseConfigured: () => true,
  fetchEnabledProviders: providersMock,
}));

import AdminGate from '../src/components/AdminGate.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const admin = { id: 'u1', email: 'org@pelada.test', app_metadata: { role: 'admin' } };
const stranger = { id: 'u2', email: 'fora@pelada.test', app_metadata: {} };

function setNativeValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
    clear: () => items.clear(),
  };
}

async function flush(ms = 20) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe('AdminGate', () => {
  let container;
  let root;

  beforeEach(() => {
    signInMock.mockReset();
    signOutMock.mockReset().mockResolvedValue({ error: null });
    getSessionMock.mockReset().mockResolvedValue({ data: { session: null } });
    onAuthStateChangeMock.mockReset().mockReturnValue({
      data: { subscription: { unsubscribe() {} } },
    });
    resetPasswordMock.mockReset().mockResolvedValue({ error: null });
    updateUserMock.mockReset();
    oauthMock.mockReset().mockResolvedValue({ error: null });
    providersMock.mockReset().mockResolvedValue([]);
    vi.stubGlobal('localStorage', memoryStorage());
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
  });

  async function renderGate() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <AdminGate>
          <p data-testid="app">app</p>
        </AdminGate>
      );
    });
    await flush();
  }

  function buttonByText(text) {
    return [...container.querySelectorAll('button')].find((button) => button.textContent.trim() === text);
  }

  async function submitWith(fields) {
    await act(async () => {
      for (const [selector, value] of Object.entries(fields)) {
        setNativeValue(container.querySelector(selector), value);
      }
    });
    await act(async () => {
      container.querySelector('form').requestSubmit();
    });
    await flush();
  }

  async function signIn(email, password) {
    await act(async () => {
      setNativeValue(container.querySelector('#admin-email'), email);
      setNativeValue(container.querySelector('#admin-password'), password);
    });
    await act(async () => {
      container.querySelector('form').requestSubmit();
    });
    await flush();
  }

  it('mostra só o login para quem não entrou', async () => {
    await renderGate();
    expect(container.querySelector('[data-testid="app"]')).toBeNull();
    expect(container.querySelector('#admin-email')).not.toBeNull();
  });

  it('abre o app para a sessão de admin salva no aparelho', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: admin } } });
    await renderGate();
    expect(container.querySelector('[data-testid="app"]')).not.toBeNull();
  });

  it('desconecta e recusa uma sessão salva sem papel admin', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: stranger } } });
    await renderGate();
    expect(container.querySelector('[data-testid="app"]')).toBeNull();
    expect(signOutMock).toHaveBeenCalled();
  });

  it('recusa o login de uma conta sem papel admin', async () => {
    signInMock.mockResolvedValue({ data: { session: { user: stranger } }, error: null });
    await renderGate();
    await signIn('fora@pelada.test', 'senha');
    expect(container.querySelector('[role="alert"]').textContent).toBe('Esta conta não é de administrador.');
    expect(signOutMock).toHaveBeenCalled();
    expect(container.querySelector('[data-testid="app"]')).toBeNull();
  });

  it('mostra o erro do Supabase quando a senha está errada', async () => {
    signInMock.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid login credentials' } });
    await renderGate();
    await signIn('org@pelada.test', 'errada');
    expect(container.querySelector('[role="alert"]').textContent).toBe('Invalid login credentials');
  });

  it('mantém o app aberto sem internet para o admin que já entrou neste aparelho', async () => {
    localStorage.setItem('patron.admin-user-id', admin.id);
    getSessionMock.mockResolvedValue({ data: { session: null }, error: { name: 'AuthRetryableFetchError' } });
    await renderGate();
    expect(container.querySelector('[data-testid="app"]')).not.toBeNull();
  });

  it('envia o link de nova senha de volta para o próprio app', async () => {
    await renderGate();
    await act(async () => buttonByText('Esqueci minha senha').click());
    await submitWith({ '#admin-email': ' org@pelada.test ' });

    expect(resetPasswordMock).toHaveBeenCalledWith('org@pelada.test', {
      redirectTo: `${window.location.origin}/`,
    });
    expect(container.querySelector('[role="status"]').textContent).toContain('enviamos um link');
  });

  it('pede a nova senha ao voltar do e-mail e abre o app para o admin', async () => {
    window.history.replaceState(null, '', '/#access_token=t&type=recovery');
    getSessionMock.mockResolvedValue({ data: { session: { user: admin } } });
    updateUserMock.mockResolvedValue({ data: { user: admin }, error: null });
    await renderGate();

    expect(container.querySelector('[data-testid="app"]')).toBeNull();
    await submitWith({ '#admin-password': 'curta' });
    expect(container.querySelector('[role="alert"]').textContent).toContain('pelo menos 8');
    expect(updateUserMock).not.toHaveBeenCalled();

    await submitWith({ '#admin-password': 'senha-nova-123' });
    expect(updateUserMock).toHaveBeenCalledWith({ password: 'senha-nova-123' });
    expect(container.querySelector('[data-testid="app"]')).not.toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('mostra só os provedores ligados no Supabase e volta para o app depois', async () => {
    providersMock.mockResolvedValue([{ id: 'google', label: 'Google' }]);
    await renderGate();

    expect(buttonByText('Google')).toBeDefined();
    expect(buttonByText('GitHub')).toBeUndefined();
    await act(async () => buttonByText('Google').click());
    expect(oauthMock).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/` },
    });
  });

  it('recusa com aviso quem volta do login social sem papel admin', async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: stranger } } });
    await renderGate();

    expect(container.querySelector('[role="alert"]').textContent).toBe('Esta conta não é de administrador.');
    expect(container.querySelector('[data-testid="app"]')).toBeNull();
  });
});
