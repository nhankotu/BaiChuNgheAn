import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserProfile } from '../src/types/multiplayer';

interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  initials: string;
  accent: string;
  passwordHash: string;
  score: number;
  wins: number;
  createdAt: number;
}

const DATA_FILE = path.resolve(process.cwd(), 'server', 'data', 'users.json');

const AVATAR_ACCENTS = [
  'linear-gradient(135deg, #d97706, #92400e)',
  'linear-gradient(135deg, #0ea5e9, #0369a1)',
  'linear-gradient(135deg, #8b5cf6, #5b21b6)',
  'linear-gradient(135deg, #ec4899, #9d174d)',
  'linear-gradient(135deg, #10b981, #047857)',
  'linear-gradient(135deg, #f43f5e, #9f1239)',
];

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'NV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hash] = storedHash.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (candidate.length !== target.length) return false;
  return crypto.timingSafeEqual(candidate, target);
}

class AuthStore {
  private users = new Map<string, StoredUser>();
  private byId = new Map<string, StoredUser>();
  private tokens = new Map<string, string>(); // token -> userId

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const list = JSON.parse(raw) as StoredUser[];
      if (!Array.isArray(list)) return;
      for (const u of list) {
        this.users.set(u.username.toLowerCase(), u);
        this.byId.set(u.id, u);
      }
    } catch (err) {
      console.error('[authStore] Failed to load users.json:', err);
    }
  }

  private saveToDisk() {
    try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      const list = Array.from(this.byId.values());
      fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (err) {
      console.error('[authStore] Failed to save users.json:', err);
    }
  }

  private toPublicProfile(user: StoredUser, token: string): UserProfile {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      initials: user.initials,
      accent: user.accent,
      score: user.score,
      wins: user.wins,
      token,
    };
  }

  public loginOrRegister(input: {
    username: string;
    password: string;
    displayName?: string;
    accent?: string;
  }): { ok: true; user: UserProfile } | { ok: false; status: number; error: string } {
    const cleanUsername = (input.username || '').trim();
    const password = input.password ?? '';

    if (cleanUsername.length < 2 || cleanUsername.length > 24) {
      return { ok: false, status: 400, error: 'Tên đăng nhập phải từ 2 đến 24 ký tự.' };
    }
    if (!/^[a-zA-Z0-9_.\-\u00C0-\u1EF9 ]+$/.test(cleanUsername)) {
      return { ok: false, status: 400, error: 'Tên đăng nhập chỉ chứa chữ, số, dấu cách hoặc _ . -' };
    }
    if (password.length < 3) {
      return { ok: false, status: 400, error: 'Mật khẩu tối thiểu 3 ký tự.' };
    }

    const key = cleanUsername.toLowerCase();
    let user = this.users.get(key);

    if (user) {
      if (!verifyPassword(password, user.passwordHash)) {
        return { ok: false, status: 401, error: 'Sai mật khẩu cho tài khoản này.' };
      }
      if (input.displayName && input.displayName.trim().length >= 2) {
        user.displayName = input.displayName.trim().slice(0, 24);
        user.initials = computeInitials(user.displayName);
      }
      if (input.accent) {
        user.accent = input.accent;
      }
      this.saveToDisk();
    } else {
      const displayName = (input.displayName || cleanUsername).trim().slice(0, 24);
      user = {
        id: 'u_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
        username: cleanUsername,
        displayName,
        initials: computeInitials(displayName),
        accent: input.accent || AVATAR_ACCENTS[Math.floor(Math.random() * AVATAR_ACCENTS.length)],
        passwordHash: hashPassword(password),
        score: 100000,
        wins: 0,
        createdAt: Date.now(),
      };
      this.users.set(key, user);
      this.byId.set(user.id, user);
      this.saveToDisk();
    }

    const token = crypto.randomBytes(24).toString('hex');
    this.tokens.set(token, user.id);
    return { ok: true, user: this.toPublicProfile(user, token) };
  }

  public loginGuest(displayNameInput?: string, accent?: string): UserProfile {
    const suffix = crypto.randomInt(100, 999);
    const displayName = (displayNameInput?.trim() || `Khách ${suffix}`).slice(0, 24);
    const username = `guest_${crypto.randomBytes(3).toString('hex')}`;
    const user: StoredUser = {
      id: 'g_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      username,
      displayName,
      initials: computeInitials(displayName),
      accent: accent || AVATAR_ACCENTS[Math.floor(Math.random() * AVATAR_ACCENTS.length)],
      passwordHash: hashPassword(crypto.randomBytes(8).toString('hex')),
      score: 100000,
      wins: 0,
      createdAt: Date.now(),
    };
    this.users.set(username, user);
    this.byId.set(user.id, user);
    // Keep guest accounts in memory (don't bloat users.json with transient guests)
    const token = crypto.randomBytes(24).toString('hex');
    this.tokens.set(token, user.id);
    return this.toPublicProfile(user, token);
  }

  public verifyToken(token: string): UserProfile | null {
    if (!token) return null;
    const userId = this.tokens.get(token);
    if (!userId) return null;
    const user = this.byId.get(userId);
    if (!user) return null;
    return this.toPublicProfile(user, token);
  }

  public getUserById(userId: string): StoredUser | null {
    return this.byId.get(userId) ?? null;
  }

  public updateUserScore(userId: string, delta: number, won: boolean): number {
    const user = this.byId.get(userId);
    if (!user) return 0;
    user.score = Math.max(0, user.score + delta);
    if (won) user.wins += 1;
    if (!user.id.startsWith('g_')) {
      this.saveToDisk();
    }
    return user.score;
  }
}

export const authStore = new AuthStore();
