/**
 * Admin é quem tem `app_metadata.role = 'admin'` no Supabase Auth.
 * `app_metadata` só pode ser alterado com a service role, nunca pelo próprio usuário.
 *
 * @param {{ app_metadata?: { role?: unknown } | null } | null | undefined} user
 */
export function isAdmin(user) {
  return user?.app_metadata?.role === 'admin';
}

/**
 * @param {{ email?: string | null, app_metadata?: { role?: unknown } | null } | null | undefined} user
 * @returns {{ allowed: true } | { allowed: false, status: 401 | 403, error: string }}
 */
export function authorizeAdmin(user) {
  if (!user) {
    return { allowed: false, status: 401, error: 'É preciso entrar como administrador.' };
  }
  if (!isAdmin(user)) {
    return { allowed: false, status: 403, error: 'Esta conta não é de administrador.' };
  }
  return { allowed: true };
}
