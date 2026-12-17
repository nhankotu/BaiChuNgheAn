import { useState } from 'react';
import { motion } from 'motion/react';
import {
  BookOpen,
  Bot,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { GameMode } from '../types/card';
import { AdminPanelModal } from './AdminPanelModal';
import { GameRulesModal, QUICK_MODE_TIPS } from './GameRulesModal';
import {
  DEFAULT_MATCH_SETTINGS,
  DEFAULT_TIME_SETTINGS,
  formatMatchTargetLabel,
  formatTimeSettingsLabel,
  TARGET_POINT_PRESETS,
  TIME_PRESET_CONFIGS,
  type RoomMatchSettings,
  type RoomSummary,
  type RoomTimeSettings,
  type UserProfile,
} from '../types/multiplayer';

interface LobbyScreenProps {
  user: UserProfile;
  rooms: RoomSummary[];
  connected: boolean;
  adminPendingCount?: number;
  adminRefreshTick?: number;
  onNotify?: (msg: string) => void;
  onCreateRoom: (payload: {
    name: string;
    mode: GameMode;
    password?: string;
    timeSettings?: RoomTimeSettings;
    matchSettings?: RoomMatchSettings;
  }) => void;
  onJoinRoom: (code: string, password?: string, spectate?: boolean) => void;
  onRefreshRooms: () => void;
  onLogout: () => void;
  onOpenSoloDemo: () => void;
}

const MODE_LABELS: Record<GameMode, string> = {
  tlmn: 'Tiến Lên MN',
  sam: 'Sâm Lốc',
  phom: 'Phỏm · Tá Lả',
  baichu: 'Bài Chủ 1v1/2v2',
};

export function LobbyScreen({
  user,
  rooms,
  connected,
  adminPendingCount = 0,
  adminRefreshTick = 0,
  onNotify,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
  onLogout,
  onOpenSoloDemo,
}: LobbyScreenProps) {
  const [selectedMode, setSelectedMode] = useState<GameMode>('tlmn');
  const [roomName, setRoomName] = useState(`Bàn của ${user.displayName}`);
  const [roomPassword, setRoomPassword] = useState('');
  const [timeSettings, setTimeSettings] = useState<RoomTimeSettings>(DEFAULT_TIME_SETTINGS);
  const [matchSettings, setMatchSettings] = useState<RoomMatchSettings>(DEFAULT_MATCH_SETTINGS);
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateRoom({
      name: roomName.trim() || `Bàn của ${user.displayName}`,
      mode: selectedMode,
      password: roomPassword.trim() || undefined,
      timeSettings,
      matchSettings,
    });
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    onJoinRoom(joinCode.trim().toUpperCase(), joinPassword.trim() || undefined);
  };

  return (
    <div className="app-shell theme-emerald felt-table relative flex flex-col overflow-y-auto">
      <div className="felt-weave pointer-events-none fixed inset-0" />

      {/* Top User Bar */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-3 py-3 sm:px-6 sm:py-4 mland:py-2">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-300/70 text-xs font-extrabold text-white shadow-lg"
            style={{ background: user.accent }}
          >
            {user.initials}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-white">{user.displayName}</p>
              {user.role === 'admin' && (
                <span className="rounded-full border border-amber-300/60 bg-amber-500/25 px-1.5 py-0 text-[9px] font-extrabold text-amber-200">
                  ADMIN
                </span>
              )}
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                }`}
                title={connected ? 'Đã kết nối Realtime' : 'Đang kết nối...'}
              />
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-amber-300">
              <span>{user.score.toLocaleString('vi-VN')} điểm</span>
              <span className="flex items-center gap-1 text-emerald-300">
                <Trophy className="h-3 w-3" /> {user.wins} thắng
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="interactive-btn relative flex min-h-[40px] items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-500/20 px-3 py-1.5 text-xs font-extrabold text-amber-100 shadow"
            >
              <ShieldCheck className="h-4 w-4 text-amber-300" />
              <span className="hidden sm:inline">Quản trị</span>
              {adminPendingCount > 0 && (
                <span className="flex h-4 min-w-[16px] animate-pulse items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white">
                  {adminPendingCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="interactive-btn flex min-h-[40px] items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200"
          >
            <BookOpen className="h-4 w-4 text-emerald-300" />
            <span className="hidden sm:inline">Luật chơi</span>
          </button>

          <button
            type="button"
            onClick={onOpenSoloDemo}
            className="interactive-btn flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1.5 text-xs font-semibold text-stone-200"
          >
            <Bot className="h-4 w-4 text-amber-300" />
            <span className="hidden sm:inline">Chơi với Máy</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="interactive-btn flex min-h-[40px] items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      {/* Main Lobby Grid */}
      <main className="relative z-10 mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-4 px-3 pb-6 sm:px-6 lg:grid-cols-12 mland:grid-cols-12 mland:gap-3 mland:pb-3">
        {/* Left: Create Room & Join by Code */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-4 lg:col-span-5 mland:col-span-5 mland:gap-2.5"
        >
          <form
            onSubmit={handleCreate}
            className="rounded-3xl border border-amber-300/30 bg-[#081310]/88 p-4 shadow-xl backdrop-blur-xl sm:p-5"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <h2 className="font-display text-lg font-bold text-amber-100">Tạo Phòng 4 Người</h2>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 mland:grid-cols-4">
              {(['tlmn', 'sam', 'phom', 'baichu'] as GameMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelectedMode(m)}
                  className={`interactive-btn min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                    selectedMode === m
                      ? 'border-amber-300 bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950 shadow'
                      : 'border-white/10 bg-white/5 text-stone-200'
                  }`}
                >
                  {MODE_LABELS[m].split(' · ')[0]}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Tên phòng (VD: Sới Cuối Tuần)"
                maxLength={32}
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
              />
              <div className="relative flex items-center">
                <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-stone-400" />
                <input
                  type="text"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  placeholder="Mật khẩu phòng (nếu có)"
                  className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 py-2 pl-10 pr-3.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
                />
              </div>

              {/* Time Limit Setup */}
              <div className="rounded-2xl border border-white/10 bg-black/30 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-amber-300" />
                    Thời gian suy nghĩ &amp; gửi bài
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-300">
                    {formatTimeSettingsLabel(timeSettings)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {TIME_PRESET_CONFIGS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setTimeSettings({ ...p.settings })}
                      className={`interactive-btn min-h-[34px] rounded-xl border px-1.5 py-1 text-[10px] font-bold ${
                        timeSettings.preset === p.id
                          ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-stone-300'
                      }`}
                    >
                      {p.shortLabel}
                    </button>
                  ))}
                </div>

                {timeSettings.preset === 'custom' && (
                  <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2 text-[10px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-stone-300">Mỗi lượt:</span>
                      <div className="flex gap-1">
                        {[null, 15, 30, 45, 60].map((sec) => (
                          <button
                            key={String(sec)}
                            type="button"
                            onClick={() =>
                              setTimeSettings((cur) => ({ ...cur, turnTimeLimitSec: sec }))
                            }
                            className={`rounded-lg border px-2 py-0.5 font-bold ${
                              timeSettings.turnTimeLimitSec === sec
                                ? 'border-amber-300 bg-amber-400/25 text-amber-200'
                                : 'border-white/10 bg-white/5 text-stone-300'
                            }`}
                          >
                            {sec === null ? '∞' : `${sec}s`}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-stone-300">Gửi ôm:</span>
                      <div className="flex gap-1">
                        {[null, 8, 12, 20, 30].map((sec) => (
                          <button
                            key={String(sec)}
                            type="button"
                            onClick={() =>
                              setTimeSettings((cur) => ({ ...cur, pileOnTimeLimitSec: sec }))
                            }
                            className={`rounded-lg border px-2 py-0.5 font-bold ${
                              timeSettings.pileOnTimeLimitSec === sec
                                ? 'border-amber-300 bg-amber-400/25 text-amber-200'
                                : 'border-white/10 bg-white/5 text-stone-300'
                            }`}
                          >
                            {sec === null ? '∞' : `${sec}s`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Match Target Points + Spectator Privacy */}
              <div className="rounded-2xl border border-white/10 bg-black/30 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <Target className="h-3.5 w-3.5 text-amber-300" />
                    Mốc điểm thắng trận
                  </span>
                  <span className="text-[10px] font-semibold text-amber-300">
                    {formatMatchTargetLabel(matchSettings)}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {TARGET_POINT_PRESETS.map((p) => (
                    <button
                      key={String(p.value)}
                      type="button"
                      onClick={() => setMatchSettings((cur) => ({ ...cur, targetPoints: p.value }))}
                      className={`interactive-btn min-h-[32px] rounded-xl border px-1 py-1 text-[10px] font-bold ${
                        matchSettings.targetPoints === p.value
                          ? 'border-amber-300/80 bg-amber-400/25 text-amber-200'
                          : 'border-white/10 bg-white/5 text-stone-300'
                      }`}
                    >
                      {p.label.replace(' điểm', 'đ')}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setMatchSettings((cur) => ({
                      ...cur,
                      allowSpectatorReveal: !cur.allowSpectatorReveal,
                    }))
                  }
                  className={`interactive-btn mt-2 flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-[10px] font-semibold ${
                    matchSettings.allowSpectatorReveal
                      ? 'border-sky-400/55 bg-sky-500/15 text-sky-200'
                      : 'border-white/10 bg-white/5 text-stone-300'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    {matchSettings.allowSpectatorReveal ? (
                      <Eye className="h-3.5 w-3.5 text-sky-300" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-stone-400" />
                    )}
                    <span>Chế độ Xem bàn:</span>
                  </span>
                  <span className="font-bold">
                    {matchSettings.allowSpectatorReveal ? 'Mở bài 4 nhà' : 'Úp bài kín (công bằng)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMatchSettings((cur) => ({
                      ...cur,
                      fastTempo: cur.fastTempo === false,
                    }))
                  }
                  className={`interactive-btn mt-1.5 flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-[10px] font-semibold ${
                    matchSettings.fastTempo !== false
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/10 bg-white/5 text-stone-300'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Nhịp đánh (Bài Chủ):</span>
                  </span>
                  <span className="font-bold">
                    {matchSettings.fastTempo !== false ? 'Nhịp nhanh (Tự bỏ qua khi trống)' : 'Kín bài (Luôn hỏi)'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={!connected}
              className="interactive-btn mt-3.5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-stone-950 shadow-lg disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              <span>Tạo Phòng Ngay</span>
            </button>
          </form>

          {/* Quick Rules Summary Card */}
          <div className="rounded-3xl border border-emerald-400/25 bg-[#081511]/85 p-4 shadow-xl backdrop-blur-xl sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-emerald-300" />
                <h2 className="text-xs font-extrabold uppercase tracking-wide text-emerald-200">
                  Luật nhanh · {MODE_LABELS[selectedMode]}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="interactive-btn flex items-center gap-0.5 rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-200"
              >
                <span>Xem chi tiết</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <ul className="mt-2 space-y-1 text-[11px] text-stone-300">
              {QUICK_MODE_TIPS[selectedMode].map((tip, idx) => (
                <li key={idx} className="leading-snug">
                  • {tip}
                </li>
              ))}
            </ul>
          </div>

          {/* Join by Code */}
          <form
            onSubmit={handleJoinByCode}
            className="rounded-3xl border border-white/15 bg-[#081310]/85 p-4 shadow-xl backdrop-blur-xl sm:p-5"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-300" />
              <h2 className="text-sm font-bold text-stone-100">Vào Nhanh Bằng Mã Phòng</h2>
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="VD: HG1234"
                autoCapitalize="characters"
                maxLength={8}
                className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 py-2 text-base font-bold uppercase tracking-wider text-amber-200 placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!connected || !joinCode.trim()}
                className="interactive-btn min-h-[44px] rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-4 text-xs font-extrabold text-emerald-200 disabled:opacity-40"
              >
                Vào Bàn
              </button>
              <button
                type="button"
                disabled={!connected || !joinCode.trim()}
                onClick={() =>
                  joinCode.trim() &&
                  onJoinRoom(joinCode.trim().toUpperCase(), joinPassword.trim() || undefined, true)
                }
                title="Vào xem bàn này"
                className="interactive-btn flex min-h-[44px] items-center gap-1 rounded-xl border border-sky-400/45 bg-sky-500/15 px-3 text-xs font-extrabold text-sky-200 disabled:opacity-40"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Xem</span>
              </button>
            </div>
            <input
              type="text"
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Mật khẩu phòng (nếu phòng có khóa)"
              className="mt-2 min-h-[42px] w-full rounded-xl border border-white/10 bg-black/35 px-3.5 py-2 text-base text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
            />
          </form>
        </motion.section>

        {/* Right: Active Rooms List */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="flex flex-col rounded-3xl border border-amber-300/25 bg-[#081310]/88 p-4 shadow-xl backdrop-blur-xl sm:p-5 lg:col-span-7 mland:col-span-7 mland:p-3.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-amber-300" />
              <h2 className="font-display text-lg font-bold text-amber-100">
                Danh Sách Phòng Online ({rooms.length})
              </h2>
            </div>

            <button
              type="button"
              onClick={onRefreshRooms}
              className="interactive-btn flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-stone-200"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-300" />
              <span>Làm mới</span>
            </button>
          </div>

          <div className="mt-3 flex flex-1 flex-col gap-2.5">
            {rooms.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/25 px-4 py-10 text-center">
                <Users className="h-8 w-8 text-amber-300/60" />
                <p className="mt-2 text-sm font-semibold text-stone-200">
                  Chưa có bàn nào đang mở
                </p>
                <p className="mt-1 max-w-xs text-xs text-stone-400">
                  Hãy bấm &ldquo;Tạo Phòng Ngay&rdquo; rồi gửi mã phòng hoặc link mời cho 3 người bạn cùng vào bàn!
                </p>
              </div>
            ) : (
              rooms.map((room) => {
                const isFull = room.playerCount >= room.maxPlayers;
                const isPlaying = room.phase === 'playing';
                return (
                  <div
                    key={room.code}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-amber-200">
                          {room.code}
                        </span>
                        <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                          {MODE_LABELS[room.mode]}
                        </span>
                        <span className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-stone-200">
                          <Clock className="h-2.5 w-2.5 text-amber-300" />
                          {formatTimeSettingsLabel(room.timeSettings)}
                        </span>
                        <span className="flex items-center gap-1 rounded-md border border-amber-400/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                          <Target className="h-2.5 w-2.5" />
                          {formatMatchTargetLabel(room.matchSettings)}
                        </span>
                        {room.spectatorCount > 0 && (
                          <span className="flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                            <Eye className="h-2.5 w-2.5" />
                            {room.spectatorCount}
                          </span>
                        )}
                        {room.hasPassword && <Lock className="h-3.5 w-3.5 text-amber-300" />}
                        {isPlaying && (
                          <span className="rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                            Đang đấu
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-sm font-bold text-white">{room.name}</p>
                      <p className="text-[11px] text-stone-400">Chủ bàn: {room.hostName}</p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="rounded-full border border-white/10 bg-black/45 px-2.5 py-1 text-xs font-bold text-amber-200">
                        {room.playerCount}/4
                      </div>
                      {!isFull && !isPlaying && (
                        <button
                          type="button"
                          onClick={() => {
                            if (room.hasPassword) {
                              const pw = window.prompt(`Nhập mật khẩu phòng ${room.code}:`);
                              if (pw !== null) onJoinRoom(room.code, pw, false);
                            } else {
                              onJoinRoom(room.code, undefined, false);
                            }
                          }}
                          className="interactive-btn min-h-[40px] rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-1.5 text-xs font-extrabold text-stone-950 shadow"
                        >
                          Vào bàn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (room.hasPassword) {
                            const pw = window.prompt(`Nhập mật khẩu xem phòng ${room.code}:`);
                            if (pw !== null) onJoinRoom(room.code, pw, true);
                          } else {
                            onJoinRoom(room.code, undefined, true);
                          }
                        }}
                        className={`interactive-btn flex min-h-[40px] items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-extrabold ${
                          isFull || isPlaying
                            ? 'border-sky-300/60 bg-gradient-to-r from-sky-500/85 to-cyan-500/85 text-stone-950 shadow'
                            : 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{isFull || isPlaying ? 'Vào xem' : 'Xem'}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </motion.section>
      </main>

      <GameRulesModal
        open={rulesOpen}
        initialMode={selectedMode}
        onClose={() => setRulesOpen(false)}
      />

      {user.role === 'admin' && (
        <AdminPanelModal
          open={adminOpen}
          token={user.token}
          currentUserId={user.id}
          refreshTick={adminRefreshTick}
          onClose={() => setAdminOpen(false)}
          onNotify={(msg) => onNotify?.(msg)}
        />
      )}
    </div>
  );
}
