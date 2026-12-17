import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminUserRecord,
  AuthSystemSettings,
  PublicAuthConfig,
  UserAccountStatus,
  UserProfile,
  UserRole,
} from '../src/types/multiplayer';

export interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  initials: string;
  accent: string;
  passwordHash: string;
  role: UserRole;
  status: UserAccountStatus;
  score: number;
  wins: number;
  createdAt: number;
  approvedAt: number | null;
  approvedBy: string | null;
  lastLoginAt: number | null;
  isSeedAdmin?: boolean;
}

interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
}

const AVATAR_ACCENTS = [
  'linear-gradient(135deg, #d97706, #92400e)',
  'linear-gradient(135deg, #0ea5e9, #0369a1)',
  'linear-gradient(135deg, #8b5cf6, #5b21b6)',
  'linear-gradient(135deg, #ec4899, #9d174d)',
  'linear-gradient(135deg, #10b981, #047857)',
  'linear-gradient(135deg, #f43f5e, #9f1239)',
];

const LOGIN_WINDOW_MS = 5 * 60_000;
const MAX_LOGIN_FAILURES = 10;

export const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
export const HAS_CUSTOM_ADMIN_PASSWORD = Boolean(process.env.ADMIN_PASSWORD?.trim());
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_DISPLAY_NAME =
  (process.env.ADMIN_DISPLAY_NAME || 'Quản Trị Viên').trim() || 'Quản Trị Viên';

function defaultSettings(): AuthSystemSettings {
  return {
    autoApproveRegistration: process.env.AUTH_AUTO_APPROVE === 'true',
    allowGuestLogin: process.env.AUTH_ALLOW_GUEST !== 'false',
    enforceSingleSession: process.env.AUTH_SINGLE_SESSION !== 'false',
    sessionTtlHours: 24,
  };
}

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

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export class AuthStore {
  private readonly usersFile: string;
  private readonly settingsFile: string;
  private users = new Map<string, StoredUser>();
  private byId = new Map<string, StoredUser>();
  private sessions = new Map<string, SessionRecord>();
  private failedAttempts = new Map<string, { count: number; resetAt: number }>();
  private settings: AuthSystemSettings = defaultSettings();

  constructor(customDataDir?: string) {
    const dataDir =
      customDataDir ||
      process.env.AUTH_DATA_DIR ||
      path.resolve(process.cwd(), 'server', 'data');
    this.usersFile = path.join(dataDir, 'users.json');
    this.settingsFile = path.join(dataDir, 'auth-settings.json');

    this.loadSettingsFromDisk();
    this.loadFromDisk();
    this.ensureSeedAdmin();

    const cleanupTimer = setInterval(() => this.purgeExpiredSessions(), 10 * 60_000);
    cleanupTimer.unref();
  }

  private loadSettingsFromDisk() {
    try {
      if (!fs.existsSync(this.settingsFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')) as Partial<AuthSystemSettings>;
      const base = defaultSettings();
      const ttl =
        typeof raw.sessionTtlHours === 'number' && Number.isFinite(raw.sessionTtlHours)
          ? Math.max(1, Math.min(168, Math.round(raw.sessionTtlHours)))
          : base.sessionTtlHours;
      this.settings = {
        autoApproveRegistration:
          typeof raw.autoApproveRegistration === 'boolean'
            ? raw.autoApproveRegistration
            : base.autoApproveRegistration,
        allowGuestLogin:
          typeof raw.allowGuestLogin === 'boolean' ? raw.allowGuestLogin : base.allowGuestLogin,
        enforceSingleSession:
          typeof raw.enforceSingleSession === 'boolean'
            ? raw.enforceSingleSession
            : base.enforceSingleSession,
        sessionTtlHours: ttl,
      };
    } catch (err) {
      console.error('[authStore] Failed to load auth-settings.json:', err);
    }
  }

  private saveSettingsToDisk() {
    try {
      writeJsonAtomic(this.settingsFile, this.settings);
    } catch (err) {
      console.error('[authStore] Failed to save auth-settings.json:', err);
    }
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(this.usersFile)) return;
      const raw = fs.readFileSync(this.usersFile, 'utf8');
      const list = JSON.parse(raw) as Partial<StoredUser>[];
      if (!Array.isArray(list)) return;
      let migrated = false;
      for (const item of list) {
        if (!item.id || !item.username || !item.passwordHash) continue;
        if (item.id.startsWith('g_')) continue;
        const role: UserRole = item.role === 'admin' ? 'admin' : 'user';
        const status: UserAccountStatus =
          item.status === 'pending' ||
          item.status === 'active' ||
          item.status === 'rejected' ||
          item.status === 'locked'
            ? item.status
            : 'active';
        if (item.role !== role || item.status !== status) migrated = true;
        const user: StoredUser = {
          id: item.id,
          username: item.username,
          displayName: item.displayName || item.username,
          initials: item.initials || computeInitials(item.displayName || item.username),
          accent: item.accent || AVATAR_ACCENTS[0],
          passwordHash: item.passwordHash,
          role,
          status,
          score: typeof item.score === 'number' ? item.score : 0,
          wins: typeof item.wins === 'number' ? item.wins : 0,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          approvedAt:
            typeof item.approvedAt === 'number'
              ? item.approvedAt
              : status === 'active'
                ? item.createdAt || Date.now()
                : null,
          approvedBy: item.approvedBy ?? (status === 'active' ? 'legacy' : null),
          lastLoginAt: typeof item.lastLoginAt === 'number' ? item.lastLoginAt : null,
          isSeedAdmin: Boolean(item.isSeedAdmin),
        };
        this.users.set(user.username.toLowerCase(), user);
        this.byId.set(user.id, user);
      }
      if (migrated) this.saveToDisk();
    } catch (err) {
      console.error('[authStore] Failed to load users.json:', err);
    }
  }

  private saveToDisk() {
    try {
      const list = Array.from(this.byId.values()).filter((u) => !u.id.startsWith('g_'));
      writeJsonAtomic(this.usersFile, list);
    } catch (err) {
      console.error('[authStore] Failed to save users.json:', err);
    }
  }

  private ensureSeedAdmin() {
    const key = ADMIN_USERNAME.toLowerCase();
    const now = Date.now();
    let admin = this.users.get(key);
    let dirty = false;

    if (!admin) {
      admin = {
        id: 'u_admin_' + crypto.randomUUID().replace(/-/g, '').slice(0, 8),
        username: ADMIN_USERNAME,
        displayName: ADMIN_DISPLAY_NAME,
        initials: computeInitials(ADMIN_DISPLAY_NAME),
        accent: AVATAR_ACCENTS[0],
        passwordHash: hashPassword(ADMIN_PASSWORD),
        role: 'admin',
        status: 'active',
        score: 0,
        wins: 0,
        createdAt: now,
        approvedAt: now,
        approvedBy: 'system',
        lastLoginAt: null,
        isSeedAdmin: true,
      };
      this.users.set(key, admin);
      this.byId.set(admin.id, admin);
      dirty = true;
    } else {
      if (admin.role !== 'admin' || admin.status !== 'active' || !admin.isSeedAdmin) {
        admin.role = 'admin';
        admin.status = 'active';
        admin.isSeedAdmin = true;
        admin.approvedAt = admin.approvedAt ?? now;
        admin.approvedBy = admin.approvedBy ?? 'system';
        dirty = true;
      }
      if (HAS_CUSTOM_ADMIN_PASSWORD && !verifyPassword(ADMIN_PASSWORD, admin.passwordHash)) {
        admin.passwordHash = hashPassword(ADMIN_PASSWORD);
        dirty = true;
      }
    }

    if (dirty) this.saveToDisk();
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
      role: user.role,
      status: user.status,
      isGuest: user.id.startsWith('g_'),
    };
  }

  private purgeExpiredSessions() {
    const now = Date.now();
    const expiredUserIds = new Set<string>();
    for (const [tok, sess] of this.sessions.entries()) {
      if (now >= sess.expiresAt) {
        this.sessions.delete(tok);
        expiredUserIds.add(sess.userId);
      }
    }
    for (const uid of expiredUserIds) {
      if (!uid.startsWith('g_')) continue;
      const stillHasSession = Array.from(this.sessions.values()).some((s) => s.userId === uid);
      if (!stillHasSession) {
        const guest = this.byId.get(uid);
        if (guest) {
          this.users.delete(guest.username.toLowerCase());
          this.byId.delete(uid);
        }
      }
    }
    for (const [k, attempt] of this.failedAttempts.entries()) {
      if (now >= attempt.resetAt) this.failedAttempts.delete(k);
    }
  }

  private createSession(userId: string): { token: string; revokedTokens: string[] } {
    const now = Date.now();
    const isGuest = userId.startsWith('g_');
    const revokedTokens: string[] = [];

    if (this.settings.enforceSingleSession && !isGuest) {
      for (const [tok, sess] of this.sessions.entries()) {
        if (sess.userId === userId) {
          this.sessions.delete(tok);
          revokedTokens.push(tok);
        }
      }
    }

    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, {
      token,
      userId,
      createdAt: now,
      expiresAt: now + this.settings.sessionTtlHours * 3600_000,
      lastSeenAt: now,
    });

    return { token, revokedTokens };
  }

  public getPublicConfig(): PublicAuthConfig {
    return {
      autoApproveRegistration: this.settings.autoApproveRegistration,
      allowGuestLogin: this.settings.allowGuestLogin,
    };
  }

  public getSettings(): AuthSystemSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<AuthSystemSettings>): AuthSystemSettings {
    const next: AuthSystemSettings = {
      autoApproveRegistration:
        typeof patch.autoApproveRegistration === 'boolean'
          ? patch.autoApproveRegistration
          : this.settings.autoApproveRegistration,
      allowGuestLogin:
        typeof patch.allowGuestLogin === 'boolean'
          ? patch.allowGuestLogin
          : this.settings.allowGuestLogin,
      enforceSingleSession:
        typeof patch.enforceSingleSession === 'boolean'
          ? patch.enforceSingleSession
          : this.settings.enforceSingleSession,
      sessionTtlHours:
        typeof patch.sessionTtlHours === 'number' && Number.isFinite(patch.sessionTtlHours)
          ? Math.max(1, Math.min(168, Math.round(patch.sessionTtlHours)))
          : this.settings.sessionTtlHours,
    };
    this.settings = next;
    this.saveSettingsToDisk();
    return this.getSettings();
  }

  public login(input: {
    username?: string;
    password?: string;
    clientKey?: string;
  }):
    | { ok: true; user: UserProfile; revokedTokens: string[] }
    | { ok: false; status: number; error: string; code?: string } {
    const cleanUsername = (input.username || '').trim();
    const password = input.password ?? '';
    const key = cleanUsername.toLowerCase();
    const attemptKey = `${input.clientKey || 'local'}|${key}`;
    const now = Date.now();

    const attempt = this.failedAttempts.get(attemptKey);
    if (attempt && now < attempt.resetAt && attempt.count >= MAX_LOGIN_FAILURES) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: 'Bạn nhập sai quá nhiều lần. Vui lòng thử lại sau vài phút.',
      };
    }

    if (!cleanUsername || !password) {
      return { ok: false, status: 400, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' };
    }

    const user = this.users.get(key);
    const recordFailure = () => {
      const cur = this.failedAttempts.get(attemptKey);
      if (!cur || now >= cur.resetAt) {
        this.failedAttempts.set(attemptKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      } else {
        cur.count += 1;
      }
    };

    if (!user || user.id.startsWith('g_') || !verifyPassword(password, user.passwordHash)) {
      recordFailure();
      return { ok: false, status: 401, error: 'Sai tên đăng nhập hoặc mật khẩu.' };
    }

    this.failedAttempts.delete(attemptKey);

    if (user.status === 'pending') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_PENDING',
        error: 'Tài khoản của bạn đang chờ Quản trị viên duyệt.',
      };
    }
    if (user.status === 'rejected') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_REJECTED',
        error: 'Yêu cầu đăng ký tài khoản này đã bị Quản trị viên từ chối.',
      };
    }
    if (user.status === 'locked') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_LOCKED',
        error: 'Tài khoản này đã bị Quản trị viên tạm khóa.',
      };
    }

    user.lastLoginAt = now;
    this.saveToDisk();
    const { token, revokedTokens } = this.createSession(user.id);
    return { ok: true, user: this.toPublicProfile(user, token), revokedTokens };
  }

  public register(input: {
    username?: string;
    password?: string;
    displayName?: string;
    accent?: string;
  }):
    | { ok: true; status: 'active'; user: UserProfile }
    | { ok: true; status: 'pending'; message: string }
    | { ok: false; status: number; error: string } {
    const cleanUsername = (input.username || '').trim();
    const password = input.password ?? '';

    if (cleanUsername.length < 3 || cleanUsername.length > 24) {
      return { ok: false, status: 400, error: 'Tên đăng nhập phải từ 3 đến 24 ký tự.' };
    }
    if (!/^[a-zA-Z0-9_.\-]+$/.test(cleanUsername)) {
      return {
        ok: false,
        status: 400,
        error: 'Tên đăng nhập viết liền không dấu, chỉ gồm chữ, số hoặc _ . -',
      };
    }
    if (password.length < 4 || password.length > 64) {
      return { ok: false, status: 400, error: 'Mật khẩu phải từ 4 đến 64 ký tự.' };
    }

    const key = cleanUsername.toLowerCase();
    if (this.users.has(key)) {
      return { ok: false, status: 409, error: 'Tên đăng nhập này đã có người sử dụng.' };
    }

    const rawDisplay = (input.displayName || cleanUsername).trim();
    if (rawDisplay.length < 2 || rawDisplay.length > 24) {
      return { ok: false, status: 400, error: 'Tên hiển thị phải từ 2 đến 24 ký tự.' };
    }

    const now = Date.now();
    const autoApprove = this.settings.autoApproveRegistration;
    const status: UserAccountStatus = autoApprove ? 'active' : 'pending';
    const user: StoredUser = {
      id: 'u_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      username: cleanUsername,
      displayName: rawDisplay,
      initials: computeInitials(rawDisplay),
      accent: input.accent || AVATAR_ACCENTS[Math.floor(Math.random() * AVATAR_ACCENTS.length)],
      passwordHash: hashPassword(password),
      role: 'user',
      status,
      score: 0,
      wins: 0,
      createdAt: now,
      approvedAt: autoApprove ? now : null,
      approvedBy: autoApprove ? 'auto' : null,
      lastLoginAt: autoApprove ? now : null,
    };

    this.users.set(key, user);
    this.byId.set(user.id, user);
    this.saveToDisk();

    if (!autoApprove) {
      return {
        ok: true,
        status: 'pending',
        message: 'Đăng ký thành công! Vui lòng chờ Quản trị viên duyệt tài khoản.',
      };
    }

    const { token } = this.createSession(user.id);
    return {
      ok: true,
      status: 'active',
      user: this.toPublicProfile(user, token),
    };
  }

  public loginGuest(
    displayNameInput?: string,
    accent?: string
  ): { ok: true; user: UserProfile } | { ok: false; status: number; error: string } {
    if (!this.settings.allowGuestLogin) {
      return {
        ok: false,
        status: 403,
        error: 'Quản trị viên đã tắt chế độ chơi Khách. Vui lòng đăng nhập tài khoản.',
      };
    }

    const suffix = crypto.randomInt(100, 999);
    const displayName = (displayNameInput?.trim() || `Khách ${suffix}`).slice(0, 24);
    const username = `guest_${crypto.randomBytes(3).toString('hex')}`;
    const now = Date.now();
    const user: StoredUser = {
      id: 'g_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      username,
      displayName,
      initials: computeInitials(displayName),
      accent: accent || AVATAR_ACCENTS[Math.floor(Math.random() * AVATAR_ACCENTS.length)],
      passwordHash: 'guest:nologin',
      role: 'user',
      status: 'active',
      score: 0,
      wins: 0,
      createdAt: now,
      approvedAt: now,
      approvedBy: 'guest',
      lastLoginAt: now,
    };
    this.users.set(username, user);
    this.byId.set(user.id, user);
    const { token } = this.createSession(user.id);
    return { ok: true, user: this.toPublicProfile(user, token) };
  }

  public verifyToken(token: string): UserProfile | null {
    if (!token) return null;
    const sess = this.sessions.get(token);
    if (!sess) return null;
    const now = Date.now();
    if (now >= sess.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    const user = this.byId.get(sess.userId);
    if (!user || user.status !== 'active') {
      this.sessions.delete(token);
      return null;
    }
    sess.lastSeenAt = now;
    return this.toPublicProfile(user, token);
  }

  public logoutToken(token: string): { ok: true; userId: string | null } {
    if (!token) return { ok: true, userId: null };
    const sess = this.sessions.get(token);
    if (!sess) return { ok: true, userId: null };
    this.sessions.delete(token);
    if (sess.userId.startsWith('g_')) {
      const stillHas = Array.from(this.sessions.values()).some((s) => s.userId === sess.userId);
      if (!stillHas) {
        const guest = this.byId.get(sess.userId);
        if (guest) {
          this.users.delete(guest.username.toLowerCase());
          this.byId.delete(sess.userId);
        }
      }
    }
    return { ok: true, userId: sess.userId };
  }

  public revokeUserSessions(userId: string): string[] {
    const revoked: string[] = [];
    for (const [tok, sess] of this.sessions.entries()) {
      if (sess.userId === userId) {
        this.sessions.delete(tok);
        revoked.push(tok);
      }
    }
    return revoked;
  }

  public hasActiveSession(userId: string): boolean {
    const now = Date.now();
    for (const [tok, sess] of this.sessions.entries()) {
      if (now >= sess.expiresAt) {
        this.sessions.delete(tok);
        continue;
      }
      if (sess.userId === userId) return true;
    }
    return false;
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

  public getPendingCount(): number {
    let count = 0;
    for (const u of this.byId.values()) {
      if (!u.id.startsWith('g_') && u.status === 'pending') count++;
    }
    return count;
  }

  public listUsersForAdmin(onlineUserIds: Set<string>): AdminUserRecord[] {
    const now = Date.now();
    const sessionCounts = new Map<string, number>();
    for (const [tok, sess] of this.sessions.entries()) {
      if (now >= sess.expiresAt) {
        this.sessions.delete(tok);
        continue;
      }
      sessionCounts.set(sess.userId, (sessionCounts.get(sess.userId) ?? 0) + 1);
    }

    const records: AdminUserRecord[] = [];
    for (const u of this.byId.values()) {
      if (u.id.startsWith('g_')) continue;
      records.push({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        initials: u.initials,
        accent: u.accent,
        role: u.role,
        status: u.status,
        score: u.score,
        wins: u.wins,
        createdAt: u.createdAt,
        approvedAt: u.approvedAt,
        approvedBy: u.approvedBy,
        lastLoginAt: u.lastLoginAt,
        activeSessionCount: sessionCounts.get(u.id) ?? 0,
        isOnline: onlineUserIds.has(u.id),
        isSeedAdmin: Boolean(u.isSeedAdmin),
      });
    }

    const statusPriority: Record<UserAccountStatus, number> = {
      pending: 0,
      active: 1,
      locked: 2,
      rejected: 3,
    };
    records.sort((a, b) => {
      const sp = statusPriority[a.status] - statusPriority[b.status];
      if (sp !== 0) return sp;
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
    return records;
  }

  private getMutableRealUser(
    targetUserId: string
  ): { ok: true; user: StoredUser } | { ok: false; status: number; error: string } {
    const user = this.byId.get(targetUserId);
    if (!user || user.id.startsWith('g_')) {
      return { ok: false, status: 404, error: 'Không tìm thấy tài khoản này.' };
    }
    return { ok: true, user };
  }

  public approveUser(
    targetUserId: string,
    adminUsername: string
  ): { ok: true } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    found.user.status = 'active';
    found.user.approvedAt = Date.now();
    found.user.approvedBy = adminUsername;
    this.saveToDisk();
    return { ok: true };
  }

  public rejectUser(
    targetUserId: string,
    adminUsername: string
  ): { ok: true; revokedTokens: string[] } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (found.user.isSeedAdmin) {
      return { ok: false, status: 400, error: 'Không thể từ chối Admin gốc hệ thống.' };
    }
    found.user.status = 'rejected';
    found.user.approvedBy = adminUsername;
    this.saveToDisk();
    return { ok: true, revokedTokens: this.revokeUserSessions(targetUserId) };
  }

  public lockUser(
    targetUserId: string,
    actorUserId: string
  ): { ok: true; revokedTokens: string[] } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (found.user.id === actorUserId) {
      return { ok: false, status: 400, error: 'Bạn không thể tự khóa chính mình.' };
    }
    if (found.user.isSeedAdmin) {
      return { ok: false, status: 400, error: 'Không thể khóa tài khoản Admin gốc hệ thống.' };
    }
    found.user.status = 'locked';
    this.saveToDisk();
    return { ok: true, revokedTokens: this.revokeUserSessions(targetUserId) };
  }

  public unlockUser(
    targetUserId: string
  ): { ok: true } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    found.user.status = 'active';
    found.user.approvedAt = found.user.approvedAt ?? Date.now();
    this.saveToDisk();
    return { ok: true };
  }

  public kickUser(
    targetUserId: string,
    actorUserId: string
  ): { ok: true; revokedTokens: string[] } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (found.user.id === actorUserId) {
      return { ok: false, status: 400, error: 'Không thể tự đá phiên của chính bạn tại đây.' };
    }
    return { ok: true, revokedTokens: this.revokeUserSessions(targetUserId) };
  }

  public resetUserPassword(
    targetUserId: string,
    newPassword: string
  ): { ok: true; revokedTokens: string[] } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (!newPassword || newPassword.length < 4 || newPassword.length > 64) {
      return { ok: false, status: 400, error: 'Mật khẩu mới phải từ 4 đến 64 ký tự.' };
    }
    found.user.passwordHash = hashPassword(newPassword);
    this.saveToDisk();
    return { ok: true, revokedTokens: this.revokeUserSessions(targetUserId) };
  }

  public setUserRole(
    targetUserId: string,
    role: UserRole,
    actorUserId: string
  ): { ok: true } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (found.user.id === actorUserId) {
      return { ok: false, status: 400, error: 'Không thể tự thay đổi quyền của chính mình.' };
    }
    if (found.user.isSeedAdmin && role !== 'admin') {
      return { ok: false, status: 400, error: 'Không thể hạ quyền tài khoản Admin gốc.' };
    }
    found.user.role = role;
    this.saveToDisk();
    return { ok: true };
  }

  public deleteUser(
    targetUserId: string,
    actorUserId: string
  ): { ok: true; revokedTokens: string[] } | { ok: false; status: number; error: string } {
    const found = this.getMutableRealUser(targetUserId);
    if (!found.ok) return found;
    if (found.user.id === actorUserId) {
      return { ok: false, status: 400, error: 'Không thể tự xóa tài khoản của chính mình.' };
    }
    if (found.user.isSeedAdmin) {
      return { ok: false, status: 400, error: 'Không thể xóa tài khoản Admin gốc hệ thống.' };
    }
    const revokedTokens = this.revokeUserSessions(targetUserId);
    this.users.delete(found.user.username.toLowerCase());
    this.byId.delete(targetUserId);
    this.saveToDisk();
    return { ok: true, revokedTokens };
  }
}

export const authStore = new AuthStore();
