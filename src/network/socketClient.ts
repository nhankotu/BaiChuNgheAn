import { io, type Socket } from 'socket.io-client';
import type {
  AdminOverviewResponse,
  AuthSystemSettings,
  PublicAuthConfig,
  UserProfile,
  UserRole,
} from '../types/multiplayer';

const SESSION_KEY = 'hoanggia52_session_v1';

export function loadSession(): UserProfile | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export function saveSession(user: UserProfile) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export async function getAuthConfigApi(): Promise<PublicAuthConfig> {
  try {
    const res = await fetch('/api/auth/config');
    if (!res.ok) return { autoApproveRegistration: false, allowGuestLogin: true };
    const data = (await res.json()) as Partial<PublicAuthConfig>;
    return {
      autoApproveRegistration: Boolean(data.autoApproveRegistration),
      allowGuestLogin: data.allowGuestLogin !== false,
    };
  } catch {
    return { autoApproveRegistration: false, allowGuestLogin: true };
  }
}

export async function loginApi(payload: {
  username?: string;
  password?: string;
  displayName?: string;
  accent?: string;
  guest?: boolean;
}): Promise<{ ok: true; user: UserProfile } | { ok: false; error: string; code?: string }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { user?: UserProfile; error?: string; code?: string };
    if (!res.ok || !data.user) {
      return { ok: false, error: data.error || 'Đăng nhập thất bại.', code: data.code };
    }
    saveSession(data.user);
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Không kết nối được tới máy chủ game.' };
  }
}

export async function registerApi(payload: {
  username: string;
  password: string;
  displayName?: string;
  accent?: string;
}): Promise<
  | { ok: true; status: 'active'; user: UserProfile }
  | { ok: true; status: 'pending'; message: string }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      status?: 'active' | 'pending';
      user?: UserProfile;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Đăng ký thất bại.' };
    }
    if (data.status === 'active' && data.user) {
      saveSession(data.user);
      return { ok: true, status: 'active', user: data.user };
    }
    return {
      ok: true,
      status: 'pending',
      message:
        data.message || 'Đăng ký thành công! Vui lòng chờ Quản trị viên duyệt tài khoản.',
    };
  } catch {
    return { ok: false, error: 'Không kết nối được tới máy chủ game.' };
  }
}

export async function logoutApi(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Best-effort server revocation
  }
}

export async function verifyTokenApi(token: string): Promise<UserProfile | null> {
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: UserProfile };
    if (data.user) {
      saveSession(data.user);
      return data.user;
    }
    return null;
  } catch {
    return null;
  }
}

async function adminFetch<T>(
  token: string,
  url: string,
  init: RequestInit = {}
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
    const data = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Thao tác quản trị thất bại.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Không kết nối được tới máy chủ.' };
  }
}

export function fetchAdminOverviewApi(token: string) {
  return adminFetch<AdminOverviewResponse>(token, '/api/admin/overview');
}

export function updateAdminSettingsApi(token: string, patch: Partial<AuthSystemSettings>) {
  return adminFetch<{ settings: AuthSystemSettings }>(token, '/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function adminUserActionApi(
  token: string,
  userId: string,
  action: 'approve' | 'reject' | 'lock' | 'unlock' | 'kick'
) {
  return adminFetch<{ ok: boolean }>(token, `/api/admin/users/${encodeURIComponent(userId)}/${action}`, {
    method: 'POST',
  });
}

export function adminResetPasswordApi(token: string, userId: string, newPassword: string) {
  return adminFetch<{ ok: boolean }>(
    token,
    `/api/admin/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }
  );
}

export function adminSetRoleApi(token: string, userId: string, role: UserRole) {
  return adminFetch<{ ok: boolean }>(token, `/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
}

export function adminDeleteUserApi(token: string, userId: string) {
  return adminFetch<{ ok: boolean }>(token, `/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function createSocket(token: string): Socket {
  return io({
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 800,
  });
}
