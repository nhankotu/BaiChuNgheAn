import { io, type Socket } from 'socket.io-client';
import type { UserProfile } from '../types/multiplayer';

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

export async function loginApi(payload: {
  username?: string;
  password?: string;
  displayName?: string;
  accent?: string;
  guest?: boolean;
}): Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { user?: UserProfile; error?: string };
    if (!res.ok || !data.user) {
      return { ok: false, error: data.error || 'Đăng nhập thất bại.' };
    }
    saveSession(data.user);
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Không kết nối được tới máy chủ game.' };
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

export function createSocket(token: string): Socket {
  return io({
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 800,
  });
}
