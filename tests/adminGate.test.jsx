import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

const { signInMock, signOutMock, getSessionMock, onAuthStateChangeMock } = vi.hoisted(() => ({
  signInMock: vi.fn(),
  signOutMock: vi.fn(),
  getSessionMock: vi.fn(),
  onAuthStateChangeMock: vi.fn(),
}));

vi.mock('../src/lib/supabaseClient.js', () => ({
  supabase: {
    auth: {
      signInWithPassword: signInMock,
      signOut: signOutMock,
      getSession: getSessionMock,
      onAuthStateChange: onAuthStateChangeMock,
    },
  },
  isSupabaseConfigured: () => true,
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
    vi.stubGlobal('localStorage', memoryStorage());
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
});
