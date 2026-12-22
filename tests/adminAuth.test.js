import { describe, it, expect } from 'vitest';
import { authorizeAdmin, isAdmin } from '../supabase/functions/_shared/adminAuth.js';

describe('quem pode usar a nuvem', () => {
  it('aceita a conta com papel admin', () => {
    expect(authorizeAdmin({ email: 'org@pelada.test', app_metadata: { role: 'admin' } })).toEqual({
      allowed: true,
    });
  });

  it('recusa quem não entrou', () => {
    expect(authorizeAdmin(null)).toEqual({
      allowed: false,
      status: 401,
      error: 'É preciso entrar como administrador.',
    });
  });

  it('recusa conta sem papel admin, inclusive com o papel só em user_metadata', () => {
    for (const user of [
      { email: 'fora@pelada.test' },
      { email: 'fora@pelada.test', app_metadata: {} },
      { email: 'fora@pelada.test', app_metadata: { role: 'editor' } },
      { email: 'fora@pelada.test', user_metadata: { role: 'admin' } },
    ]) {
      expect(authorizeAdmin(user)).toEqual({
        allowed: false,
        status: 403,
        error: 'Esta conta não é de administrador.',
      });
      expect(isAdmin(user)).toBe(false);
    }
  });
});
