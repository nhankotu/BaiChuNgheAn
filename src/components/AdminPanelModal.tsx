import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Clock,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminOverviewResponse,
  AdminUserRecord,
  UserAccountStatus,
} from '../types/multiplayer';
import {
  adminDeleteUserApi,
  adminResetPasswordApi,
  adminSetRoleApi,
  adminUserActionApi,
  fetchAdminOverviewApi,
  updateAdminSettingsApi,
} from '../network/socketClient';

interface AdminPanelModalProps {
  open: boolean;
  token: string;
  currentUserId: string;
  refreshTick?: number;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type StatusFilter = 'all' | UserAccountStatus;

const STATUS_BADGE: Record<UserAccountStatus, { label: string; cls: string }> = {
  pending: {
    label: 'Chờ duyệt',
    cls: 'border-amber-400/50 bg-amber-500/20 text-amber-200',
  },
  active: {
    label: 'Hoạt động',
    cls: 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200',
  },
  locked: {
    label: 'Đã khóa',
    cls: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
  },
  rejected: {
    label: 'Từ chối',
    cls: 'border-stone-400/40 bg-stone-600/25 text-stone-300',
  },
};

const TTL_OPTIONS = [6, 12, 24, 72, 168];

export function AdminPanelModal({
  open,
  token,
  currentUserId,
  refreshTick = 0,
  onClose,
  onNotify,
}: AdminPanelModalProps) {
  const [tab, setTab] = useState<'users' | 'settings'>('users');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [filterInitialized, setFilterInitialized] = useState(false);
  const [search, setSearch] = useState('');

  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const res = await fetchAdminOverviewApi(token);
    setLoading(false);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    setOverview(res.data);
    if (!filterInitialized) {
      setFilter(res.data.stats.pending > 0 ? 'pending' : 'all');
      setFilterInitialized(true);
    }
  }, [token, onNotify, filterInitialized]);

  useEffect(() => {
    if (!open) {
      setFilterInitialized(false);
      setResetTargetId(null);
      setResetPassValue('');
      setConfirmDeleteId(null);
      return;
    }
    void loadOverview();
  }, [open, refreshTick, loadOverview]);

  const filteredUsers = useMemo(() => {
    const list = overview?.users ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((u) => {
      if (filter !== 'all' && u.status !== filter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
      );
    });
  }, [overview, filter, search]);

  const handleUserAction = async (
    u: AdminUserRecord,
    action: 'approve' | 'reject' | 'lock' | 'unlock' | 'kick'
  ) => {
    setBusyId(u.id);
    const res = await adminUserActionApi(token, u.id, action);
    setBusyId(null);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    const labels: Record<typeof action, string> = {
      approve: `Đã duyệt tài khoản @${u.username}.`,
      reject: `Đã từ chối tài khoản @${u.username}.`,
      lock: `Đã khóa tài khoản @${u.username} và đá phiên online.`,
      unlock: `Đã mở khóa tài khoản @${u.username}.`,
      kick: `Đã đăng xuất toàn bộ phiên của @${u.username}.`,
    };
    onNotify(labels[action]);
    void loadOverview();
  };

  const handleResetPasswordSubmit = async (u: AdminUserRecord) => {
    setBusyId(u.id);
    const res = await adminResetPasswordApi(token, u.id, resetPassValue);
    setBusyId(null);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    setResetTargetId(null);
    setResetPassValue('');
    onNotify(`Đã đặt lại mật khẩu cho @${u.username}.`);
    void loadOverview();
  };

  const handleToggleRole = async (u: AdminUserRecord) => {
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    setBusyId(u.id);
    const res = await adminSetRoleApi(token, u.id, nextRole);
    setBusyId(null);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    onNotify(
      nextRole === 'admin'
        ? `Đã cấp quyền Admin cho @${u.username}.`
        : `Đã hạ quyền Admin của @${u.username}.`
    );
    void loadOverview();
  };

  const handleDeleteUser = async (u: AdminUserRecord) => {
    setBusyId(u.id);
    const res = await adminDeleteUserApi(token, u.id);
    setBusyId(null);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    setConfirmDeleteId(null);
    onNotify(`Đã xóa tài khoản @${u.username}.`);
    void loadOverview();
  };

  const handleSettingChange = async (
    patch: Partial<AdminOverviewResponse['settings']>,
    message: string
  ) => {
    const res = await updateAdminSettingsApi(token, patch);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }
    setOverview((cur) => (cur ? { ...cur, settings: res.data.settings } : cur));
    onNotify(message);
  };

  const stats = overview?.stats;
  const settings = overview?.settings;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-amber-300/40 bg-[#071410]/96 shadow-[0_24px_80px_rgba(0,0,0,0.82)]"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3 sm:px-6 mland:py-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-300/50 bg-amber-500/20 text-amber-200">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-amber-100 sm:text-lg">
                    Quản Trị Thành Viên &amp; Đăng Nhập
                  </h2>
                  <p className="text-[11px] text-stone-400">
                    {stats
                      ? `${stats.total} tài khoản · ${stats.onlineCount} đang online · ${stats.guestOnlineCount} khách`
                      : 'Đang tải dữ liệu...'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  disabled={loading}
                  aria-label="Tải lại danh sách"
                  className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-stone-200 hover:bg-white/10"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-amber-300' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Đóng quản trị"
                  className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-stone-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Stats + Tab Bar */}
            <div className="shrink-0 space-y-2.5 border-b border-white/10 bg-black/25 px-4 py-3 sm:px-6 mland:py-2">
              {stats && (
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-2 py-1.5">
                    <p className="text-[10px] font-semibold text-amber-200/80">Chờ duyệt</p>
                    <p className="text-sm font-extrabold text-amber-200">{stats.pending}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2 py-1.5">
                    <p className="text-[10px] font-semibold text-emerald-200/80">Hoạt động</p>
                    <p className="text-sm font-extrabold text-emerald-200">{stats.active}</p>
                  </div>
                  <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-2 py-1.5">
                    <p className="text-[10px] font-semibold text-sky-200/80">Đang Online</p>
                    <p className="text-sm font-extrabold text-sky-200">{stats.onlineCount}</p>
                  </div>
                  <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-2 py-1.5">
                    <p className="text-[10px] font-semibold text-rose-200/80">Đã khóa</p>
                    <p className="text-sm font-extrabold text-rose-200">{stats.locked}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className={`interactive-btn flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border text-xs font-extrabold ${
                    tab === 'users'
                      ? 'border-amber-300 bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950'
                      : 'border-white/10 bg-white/5 text-stone-300'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Tài khoản &amp; Duyệt ({stats?.total ?? 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className={`interactive-btn flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border text-xs font-extrabold ${
                    tab === 'settings'
                      ? 'border-amber-300 bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950'
                      : 'border-white/10 bg-white/5 text-stone-300'
                  }`}
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Cài đặt duyệt &amp; Phiên</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-6">
              {tab === 'users' ? (
                <div className="space-y-3">
                  {/* Filters & Search */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'pending', label: `Chờ duyệt (${stats?.pending ?? 0})` },
                          { id: 'all', label: 'Tất cả' },
                          { id: 'active', label: 'Hoạt động' },
                          { id: 'locked', label: 'Đã khóa' },
                          { id: 'rejected', label: 'Từ chối' },
                        ] as { id: StatusFilter; label: string }[]
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFilter(f.id)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                            filter === f.id
                              ? 'border-amber-300 bg-amber-400/25 text-amber-100'
                              : 'border-white/10 bg-white/5 text-stone-300 hover:bg-white/10'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative flex items-center sm:w-56">
                      <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-stone-400" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Tìm theo tên..."
                        className="min-h-[34px] w-full rounded-full border border-white/15 bg-black/45 pl-8 pr-3 text-xs text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* User list */}
                  {filteredUsers.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/15 bg-black/25 p-8 text-center text-xs text-stone-400">
                      Không có tài khoản nào trong mục này.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredUsers.map((u) => {
                        const isSelf = u.id === currentUserId;
                        const isBusy = busyId === u.id;
                        const badge = STATUS_BADGE[u.status];
                        return (
                          <div
                            key={u.id}
                            className="rounded-2xl border border-white/10 bg-black/40 p-3 transition hover:border-amber-300/30"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                <div
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-300/60 text-xs font-extrabold text-white"
                                  style={{ background: u.accent }}
                                >
                                  {u.initials}
                                </div>
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-bold text-white">
                                      {u.displayName}
                                    </span>
                                    <span className="text-[11px] text-stone-400">@{u.username}</span>
                                    {u.role === 'admin' && (
                                      <span className="rounded-full border border-amber-300/60 bg-amber-500/20 px-1.5 py-0 text-[9px] font-extrabold text-amber-200">
                                        {u.isSeedAdmin ? 'ADMIN GỐC' : 'ADMIN'}
                                      </span>
                                    )}
                                    <span
                                      className={`rounded-full border px-2 py-0 text-[9px] font-bold ${badge.cls}`}
                                    >
                                      {badge.label}
                                    </span>
                                    {u.isOnline && (
                                      <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0 text-[9px] font-bold text-emerald-300">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                        Online
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[10px] text-stone-400">
                                    {u.score.toLocaleString('vi-VN')} điểm · {u.wins} thắng ·{' '}
                                    {u.activeSessionCount} phiên đang mở
                                  </p>
                                </div>
                              </div>

                              {/* Action Buttons */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {u.status === 'pending' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleUserAction(u, 'approve')}
                                      className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-500/25 px-2.5 py-1 text-[11px] font-bold text-emerald-100"
                                    >
                                      <UserCheck className="h-3.5 w-3.5" />
                                      <span>Duyệt</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleUserAction(u, 'reject')}
                                      className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-200"
                                    >
                                      <UserX className="h-3.5 w-3.5" />
                                      <span>Từ chối</span>
                                    </button>
                                  </>
                                )}

                                {(u.status === 'locked' || u.status === 'rejected') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleUserAction(
                                        u,
                                        u.status === 'locked' ? 'unlock' : 'approve'
                                      )
                                    }
                                    className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-emerald-400/55 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200"
                                  >
                                    <Unlock className="h-3.5 w-3.5" />
                                    <span>{u.status === 'locked' ? 'Mở khóa' : 'Duyệt lại'}</span>
                                  </button>
                                )}

                                {u.status === 'active' && !isSelf && u.activeSessionCount > 0 && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleUserAction(u, 'kick')}
                                    className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200"
                                  >
                                    <LogOut className="h-3 w-3" />
                                    <span>Đá phiên</span>
                                  </button>
                                )}

                                {u.status === 'active' && !isSelf && !u.isSeedAdmin && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleUserAction(u, 'lock')}
                                    className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-rose-400/45 bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-200"
                                  >
                                    <Lock className="h-3 w-3" />
                                    <span>Khóa</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    setResetTargetId(resetTargetId === u.id ? null : u.id);
                                    setResetPassValue('');
                                  }}
                                  className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200"
                                >
                                  <KeyRound className="h-3 w-3" />
                                  <span>Đổi MK</span>
                                </button>

                                {!isSelf && !u.isSeedAdmin && u.status === 'active' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleRole(u)}
                                    className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-stone-200"
                                  >
                                    <Shield className="h-3 w-3 text-amber-300" />
                                    <span>{u.role === 'admin' ? 'Hạ User' : 'Cấp Admin'}</span>
                                  </button>
                                )}

                                {!isSelf && !u.isSeedAdmin && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setResetTargetId(null);
                                      setConfirmDeleteId(confirmDeleteId === u.id ? null : u.id);
                                    }}
                                    aria-label={`Xóa ${u.username}`}
                                    className="interactive-btn flex h-[30px] w-[30px] items-center justify-center rounded-full border border-rose-400/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/25"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Inline Password Reset */}
                            {resetTargetId === u.id && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-950/35 p-2">
                                <input
                                  type="text"
                                  value={resetPassValue}
                                  onChange={(e) => setResetPassValue(e.target.value)}
                                  placeholder="Nhập mật khẩu mới (>= 4 ký tự)"
                                  className="min-h-[34px] flex-1 rounded-lg border border-white/15 bg-black/50 px-3 text-xs text-white placeholder:text-stone-400 focus:border-sky-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleResetPasswordSubmit(u)}
                                  className="interactive-btn flex min-h-[34px] items-center gap-1 rounded-lg bg-sky-400 px-3 text-xs font-extrabold text-stone-950"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Lưu MK</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setResetTargetId(null)}
                                  className="min-h-[34px] rounded-lg border border-white/15 px-2.5 text-xs text-stone-300"
                                >
                                  Hủy
                                </button>
                              </div>
                            )}

                            {/* Inline Delete Confirmation */}
                            {confirmDeleteId === u.id && (
                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/40 bg-rose-950/45 p-2 text-xs text-rose-100">
                                <span>
                                  Xác nhận xóa vĩnh viễn tài khoản <strong>@{u.username}</strong>?
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteUser(u)}
                                    className="interactive-btn rounded-lg bg-rose-500 px-3 py-1 font-extrabold text-white"
                                  >
                                    Xóa ngay
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg border border-white/15 px-2.5 py-1 text-stone-300"
                                  >
                                    Hủy
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Setting 1: Auto Approve */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 p-3.5">
                    <div>
                      <p className="text-xs font-extrabold text-amber-100 sm:text-sm">
                        Chế độ duyệt đăng ký tài khoản mới
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-400">
                        {settings?.autoApproveRegistration
                          ? 'Đang bật Tự động duyệt: người chơi đăng ký xong vào sảnh chơi ngay.'
                          : 'Đang bật Admin duyệt tay: tài khoản mới phải chờ Admin bấm Duyệt mới đăng nhập được.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleSettingChange(
                          { autoApproveRegistration: !settings?.autoApproveRegistration },
                          !settings?.autoApproveRegistration
                            ? 'Đã chuyển sang chế độ Tự động duyệt đăng ký.'
                            : 'Đã bật chế độ Admin duyệt tay tài khoản mới.'
                        )
                      }
                      className={`interactive-btn shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-extrabold ${
                        settings?.autoApproveRegistration
                          ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200'
                          : 'border-amber-400/70 bg-amber-500/25 text-amber-200'
                      }`}
                    >
                      {settings?.autoApproveRegistration ? 'Tự động duyệt' : 'Admin duyệt tay'}
                    </button>
                  </div>

                  {/* Setting 2: Allow Guest Login */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 p-3.5">
                    <div>
                      <p className="text-xs font-extrabold text-amber-100 sm:text-sm">
                        Cho phép vào nhanh (Khách không cần tài khoản)
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-400">
                        Tắt chế độ này nếu chỉ muốn thành viên có tài khoản được duyệt mới vào bàn chơi.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleSettingChange(
                          { allowGuestLogin: !settings?.allowGuestLogin },
                          !settings?.allowGuestLogin
                            ? 'Đã bật cho phép vào nhanh (Khách).'
                            : 'Đã tắt chế độ chơi Khách.'
                        )
                      }
                      className={`interactive-btn shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-extrabold ${
                        settings?.allowGuestLogin
                          ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200'
                          : 'border-rose-400/70 bg-rose-500/25 text-rose-200'
                      }`}
                    >
                      {settings?.allowGuestLogin ? 'Đang bật' : 'Đang tắt'}
                    </button>
                  </div>

                  {/* Setting 3: Single Session Enforcement */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 p-3.5">
                    <div>
                      <p className="text-xs font-extrabold text-amber-100 sm:text-sm">
                        Siết 1 thiết bị / 1 tài khoản (Single Session)
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone-400">
                        Khi bật, đăng nhập ở thiết bị mới sẽ tự động đăng xuất thiết bị cũ ngay lập tức.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleSettingChange(
                          { enforceSingleSession: !settings?.enforceSingleSession },
                          !settings?.enforceSingleSession
                            ? 'Đã bật siết 1 thiết bị / 1 tài khoản.'
                            : 'Đã cho phép đăng nhập song song nhiều thiết bị.'
                        )
                      }
                      className={`interactive-btn shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-extrabold ${
                        settings?.enforceSingleSession
                          ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200'
                          : 'border-white/20 bg-white/10 text-stone-300'
                      }`}
                    >
                      {settings?.enforceSingleSession ? 'Siết 1 phiên' : 'Nhiều thiết bị'}
                    </button>
                  </div>

                  {/* Setting 4: Session TTL */}
                  <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-300" />
                      <p className="text-xs font-extrabold text-amber-100 sm:text-sm">
                        Thời hạn phiên đăng nhập (TTL)
                      </p>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {TTL_OPTIONS.map((hrs) => (
                        <button
                          key={hrs}
                          type="button"
                          onClick={() =>
                            void handleSettingChange(
                              { sessionTtlHours: hrs },
                              `Đã đặt hạn dùng phiên đăng nhập: ${hrs === 168 ? '7 ngày' : `${hrs} giờ`}.`
                            )
                          }
                          className={`interactive-btn rounded-xl border px-3 py-1.5 text-xs font-bold ${
                            settings?.sessionTtlHours === hrs
                              ? 'border-amber-300 bg-amber-400/25 text-amber-100'
                              : 'border-white/10 bg-white/5 text-stone-300'
                          }`}
                        >
                          {hrs === 168 ? '7 ngày' : `${hrs} giờ`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Storage & Render Env Note */}
                  <div className="rounded-2xl border border-amber-300/25 bg-amber-500/10 p-3.5 text-[11px] leading-relaxed text-amber-100/90">
                    <p className="font-bold text-amber-200">Lưu ý triển khai Server / Render Free:</p>
                    <p className="mt-1 text-stone-300">
                      Hiện danh sách tài khoản và cấu hình lưu tại{' '}
                      <code className="rounded bg-black/45 px-1 py-0.5 text-amber-200">
                        server/data/
                      </code>
                      . Khi đưa lên Render, hãy cài biến môi trường{' '}
                      <code className="rounded bg-black/45 px-1 py-0.5 text-amber-200">
                        ADMIN_USERNAME
                      </code>{' '}
                      và{' '}
                      <code className="rounded bg-black/45 px-1 py-0.5 text-amber-200">
                        ADMIN_PASSWORD
                      </code>{' '}
                      (hiện tại Admin gốc: <strong>@{overview?.adminUsername || 'admin'}</strong>).
                    </p>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
