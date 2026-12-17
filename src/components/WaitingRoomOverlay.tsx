import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bot,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { GameMode } from '../types/card';
import {
  formatMatchTargetLabel,
  formatTimeSettingsLabel,
  TARGET_POINT_PRESETS,
  TIME_PRESET_CONFIGS,
  type ClientRoomState,
  type RoomMatchSettings,
  type RoomTimeSettings,
} from '../types/multiplayer';

interface WaitingRoomOverlayProps {
  room: ClientRoomState;
  isHost: boolean;
  myReady: boolean;
  onSetMode: (mode: GameMode) => void;
  onSetTimeSettings: (settings: RoomTimeSettings) => void;
  onSetMatchSettings: (settings: Partial<RoomMatchSettings>) => void;
  onResetMatch: () => void;
  onSitDown: () => void;
  onStepDownToSpectator: () => void;
  onToggleReady: () => void;
  onAddBot: () => void;
  onStartGame: () => void;
  onMoveSeat: (targetSeatIndex: number) => void;
  onSwapSeat: (fromSeatIndex: number | undefined, toSeatIndex: number) => void;
  onRespondSwap: (accept: boolean) => void;
  onShuffleTeams: () => void;
}

const MODE_OPTIONS: { id: GameMode; label: string }[] = [
  { id: 'tlmn', label: 'Tiến Lên' },
  { id: 'sam', label: 'Sâm Lốc' },
  { id: 'phom', label: 'Phỏm' },
  { id: 'baichu', label: 'Bài Chủ' },
];

export function WaitingRoomOverlay({
  room,
  isHost,
  myReady,
  onSetMode,
  onSetTimeSettings,
  onSetMatchSettings,
  onResetMatch,
  onSitDown,
  onStepDownToSpectator,
  onToggleReady,
  onAddBot,
  onStartGame,
  onMoveSeat,
  onSwapSeat,
  onRespondSwap,
  onShuffleTeams,
}: WaitingRoomOverlayProps) {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [selectedSwapSeat, setSelectedSwapSeat] = useState<number | null>(null);

  const occupiedSeats = room.seats.filter((s) => s !== null);
  const occupiedCount = occupiedSeats.length;
  const humanSeatedCount = occupiedSeats.filter((s) => s && !s.isBot).length;
  const hasMatchPoints =
    room.matchTeamPoints[0] > 0 ||
    room.matchTeamPoints[1] > 0 ||
    occupiedSeats.some((s) => (s?.matchPoints ?? 0) > 0);
  const unreadyHumans = occupiedSeats.filter(
    (s) => s && !s.isBot && s.playerId !== room.hostId && !s.isReady
  );
  const validSeatCount =
    room.mode === 'baichu'
      ? occupiedCount === 2 || occupiedCount === 4
      : occupiedCount >= 2;
  const canStart = isHost && validSeatCount && unreadyHumans.length === 0;

  const copyText = async (type: 'code' | 'link') => {
    const url = `${window.location.origin}/?room=${room.code}`;
    const value = type === 'code' ? room.code : url;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      className="relative z-20 mx-auto max-h-[calc(100dvh-84px)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-amber-300/40 bg-[#08120f]/90 p-4 text-center shadow-[0_20px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl sm:p-5 mland:max-h-[calc(100dvh-54px)] mland:max-w-[480px] mland:rounded-2xl mland:p-2"
    >
      <div className="flex items-center justify-center gap-2 text-xs font-semibold text-amber-200/90 mland:text-[11px]">
        <Users className="h-3.5 w-3.5" />
        <span>Phòng chờ · {occupiedCount}/4 người chơi</span>
        {room.spectators.length > 0 && (
          <span className="flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
            <Eye className="h-3 w-3" /> {room.spectators.length} xem
          </span>
        )}
      </div>

      {/* Big Room Code + Share Buttons */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2 mland:mt-1.5 mland:gap-1.5">
        <span className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-1 font-mono text-lg font-extrabold tracking-widest text-amber-200 mland:px-2.5 mland:py-0.5 mland:text-sm">
          {room.code}
        </span>

        <button
          type="button"
          onClick={() => void copyText('code')}
          className="interactive-btn flex min-h-[36px] items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold text-stone-100 mland:min-h-[28px] mland:px-2.5 mland:text-[10px]"
        >
          {copiedType === 'code' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-amber-300" />}
          <span>{copiedType === 'code' ? 'Đã chép mã' : 'Chép mã'}</span>
        </button>

        <button
          type="button"
          onClick={() => void copyText('link')}
          className="interactive-btn flex min-h-[36px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-200 mland:min-h-[28px] mland:px-2.5 mland:text-[10px]"
        >
          {copiedType === 'link' ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
          <span>{copiedType === 'link' ? 'Đã chép link!' : 'Link mời'}</span>
        </button>
      </div>

      {/* Mode Selector (Host chooses; Guests view) */}
      <div className="mt-3.5 mland:mt-2">
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-400 mland:hidden">
          {isHost ? 'Chọn trò chơi' : 'Trò chơi hiện tại'}
        </p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 mland:grid-cols-4">
          {MODE_OPTIONS.map((m) => {
            const active = room.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={!isHost}
                onClick={() => onSetMode(m.id)}
                className={`interactive-btn min-h-[38px] rounded-xl border px-2 py-1 text-xs font-bold mland:min-h-[30px] mland:text-[11px] ${
                  active
                    ? 'border-amber-300 bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950 shadow'
                    : 'border-white/10 bg-white/5 text-stone-300 disabled:opacity-60'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Time Rules (Host toggles; Guests see live rule) */}
      <div className="mt-2.5 rounded-2xl border border-white/10 bg-black/30 px-2.5 py-2 mland:mt-1.5 mland:py-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <span className="flex items-center gap-1 font-bold text-amber-200">
            <Clock className="h-3 w-3 text-amber-300" />
            Thời gian:
          </span>
          <span className="font-semibold text-emerald-300">
            {formatTimeSettingsLabel(room.timeSettings)}
          </span>
        </div>
        {isHost && (
          <div className="mt-1.5 grid grid-cols-4 gap-1">
            {TIME_PRESET_CONFIGS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSetTimeSettings({ ...p.settings })}
                className={`interactive-btn min-h-[28px] rounded-lg border px-1 text-[9px] font-bold mland:min-h-[24px] ${
                  room.timeSettings?.preset === p.id
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-stone-300'
                }`}
              >
                {p.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Match Target Points & Spectator Visibility */}
      <div className="mt-2 rounded-2xl border border-white/10 bg-black/30 px-2.5 py-2 mland:mt-1 mland:py-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <span className="flex items-center gap-1 font-bold text-amber-200">
            <Target className="h-3 w-3 text-amber-300" />
            Mốc thắng:
          </span>
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-amber-300">
              {formatMatchTargetLabel(room.matchSettings)}
            </span>
            <span className="text-stone-500">·</span>
            <span className="flex items-center gap-1 font-semibold text-sky-200">
              {room.matchSettings?.allowSpectatorReveal ? (
                <Eye className="h-3 w-3" />
              ) : (
                <EyeOff className="h-3 w-3 text-stone-400" />
              )}
              {room.matchSettings?.allowSpectatorReveal ? 'Xem mở bài' : 'Xem úp bài'}
            </span>
            {isHost && hasMatchPoints && (
              <button
                type="button"
                onClick={onResetMatch}
                className="ml-1 flex items-center gap-0.5 rounded-md border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-200"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset điểm
              </button>
            )}
          </div>
        </div>
        {isHost && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {TARGET_POINT_PRESETS.map((p) => (
              <button
                key={String(p.value)}
                type="button"
                onClick={() => onSetMatchSettings({ targetPoints: p.value })}
                className={`interactive-btn flex-1 min-h-[26px] rounded-lg border px-1 text-[9px] font-bold mland:min-h-[22px] ${
                  room.matchSettings?.targetPoints === p.value
                    ? 'border-amber-300/80 bg-amber-400/25 text-amber-200'
                    : 'border-white/10 bg-white/5 text-stone-300'
                }`}
              >
                {p.label.replace(' điểm', 'đ')}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                onSetMatchSettings({
                  allowSpectatorReveal: !room.matchSettings?.allowSpectatorReveal,
                })
              }
              title="Bật/tắt quyền cho người xem nhìn bài 4 nhà"
              className={`interactive-btn min-h-[26px] rounded-lg border px-2 text-[9px] font-bold mland:min-h-[22px] ${
                room.matchSettings?.allowSpectatorReveal
                  ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                  : 'border-white/10 bg-white/5 text-stone-300'
              }`}
            >
              {room.matchSettings?.allowSpectatorReveal ? 'Mở bài xem' : 'Úp bài xem'}
            </button>
            <button
              type="button"
              onClick={() =>
                onSetMatchSettings({
                  fastTempo: room.matchSettings?.fastTempo === false,
                })
              }
              title="Nhịp nhanh: tự bỏ qua hỏi xả bài nếu không có lá trùng cấp"
              className={`interactive-btn flex min-h-[26px] items-center gap-0.5 rounded-lg border px-2 text-[9px] font-bold mland:min-h-[22px] ${
                room.matchSettings?.fastTempo !== false
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-stone-300'
              }`}
            >
              <Zap className="h-2.5 w-2.5" />
              <span>{room.matchSettings?.fastTempo !== false ? 'Nhịp nhanh' : 'Kín bài'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Seat Swapping & Team Selection */}
      <div className="mt-2 rounded-2xl border border-white/10 bg-black/30 px-2.5 py-2 mland:mt-1 mland:py-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <span className="flex items-center gap-1 font-bold text-amber-200">
            <ArrowLeftRight className="h-3 w-3 text-amber-300" />
            <span>
              {room.mode === 'baichu' ? 'Chọn đội & Đổi ghế (1–3 vs 2–4)' : 'Vị trí ghế trên bàn'}
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            {selectedSwapSeat !== null && (
              <button
                type="button"
                onClick={() => setSelectedSwapSeat(null)}
                className="flex items-center gap-0.5 rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-stone-200"
              >
                <X className="h-2.5 w-2.5" />
                <span>Hủy chọn</span>
              </button>
            )}
            {isHost && occupiedCount >= 2 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSwapSeat(null);
                  onShuffleTeams();
                }}
                className="interactive-btn flex items-center gap-1 rounded-md border border-amber-300/45 bg-amber-400/20 px-2 py-0.5 text-[9px] font-extrabold text-amber-200"
              >
                <Shuffle className="h-2.5 w-2.5" />
                <span>Xáo đội</span>
              </button>
            )}
          </div>
        </div>

        {room.mode === 'baichu' ? (
          <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-left">
            {[
              { title: 'Đội Vàng (Chéo)', indices: [0, 2], tone: 'amber' as const },
              { title: 'Đội Lam (Chéo)', indices: [1, 3], tone: 'sky' as const },
            ].map((team) => (
              <div
                key={team.title}
                className={`rounded-xl border p-1.5 ${
                  team.tone === 'amber'
                    ? 'border-amber-400/30 bg-amber-500/8'
                    : 'border-sky-400/30 bg-sky-500/8'
                }`}
              >
                <p
                  className={`mb-1 text-[9px] font-extrabold uppercase tracking-wide ${
                    team.tone === 'amber' ? 'text-amber-300' : 'text-sky-300'
                  }`}
                >
                  {team.title}
                </p>
                <div className="space-y-1">
                  {team.indices.map((seatIdx) => {
                    const seat = room.seats[seatIdx];
                    const isMine = !room.isSpectator && room.mySeatIndex === seatIdx;
                    const isPicked = selectedSwapSeat === seatIdx;
                    return (
                      <button
                        key={seatIdx}
                        type="button"
                        onClick={() => {
                          if (selectedSwapSeat !== null) {
                            if (selectedSwapSeat === seatIdx) {
                              setSelectedSwapSeat(null);
                            } else {
                              onSwapSeat(selectedSwapSeat, seatIdx);
                              setSelectedSwapSeat(null);
                            }
                            return;
                          }
                          if (!seat) {
                            onMoveSeat(seatIdx);
                            return;
                          }
                          if (isHost) {
                            setSelectedSwapSeat(seatIdx);
                            return;
                          }
                          if (!isMine && !room.isSpectator) {
                            onSwapSeat(undefined, seatIdx);
                          }
                        }}
                        disabled={!isHost && isMine}
                        className={`interactive-btn flex w-full items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                          isPicked
                            ? 'border-amber-300 bg-amber-400/25 text-white ring-1 ring-amber-300'
                            : isMine
                              ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-100'
                              : seat
                                ? 'border-white/15 bg-black/45 text-stone-100 hover:border-amber-300/50'
                                : 'border-dashed border-white/20 bg-black/25 text-stone-400 hover:border-amber-300/60 hover:text-amber-100'
                        }`}
                      >
                        <span className="truncate">
                          G{seatIdx + 1}: {seat ? seat.name : 'Trống'}
                        </span>
                        <span className="shrink-0 text-[9px] font-bold text-amber-300/85">
                          {isPicked
                            ? 'Đang chọn'
                            : !seat
                              ? room.isSpectator
                                ? 'Ngồi'
                                : 'Qua đây'
                              : isMine
                                ? 'Bạn'
                                : isHost
                                  ? 'Đổi'
                                  : seat.isBot
                                    ? 'Đổi Bot'
                                    : 'Xin đổi'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-1.5 grid grid-cols-2 gap-1 text-left sm:grid-cols-4">
            {[0, 1, 2, 3].map((seatIdx) => {
              const seat = room.seats[seatIdx];
              const isMine = !room.isSpectator && room.mySeatIndex === seatIdx;
              const isPicked = selectedSwapSeat === seatIdx;
              return (
                <button
                  key={seatIdx}
                  type="button"
                  onClick={() => {
                    if (selectedSwapSeat !== null) {
                      if (selectedSwapSeat === seatIdx) {
                        setSelectedSwapSeat(null);
                      } else {
                        onSwapSeat(selectedSwapSeat, seatIdx);
                        setSelectedSwapSeat(null);
                      }
                      return;
                    }
                    if (!seat) {
                      onMoveSeat(seatIdx);
                      return;
                    }
                    if (isHost) {
                      setSelectedSwapSeat(seatIdx);
                      return;
                    }
                    if (!isMine && !room.isSpectator) {
                      onSwapSeat(undefined, seatIdx);
                    }
                  }}
                  disabled={!isHost && isMine}
                  className={`interactive-btn flex items-center justify-between gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                    isPicked
                      ? 'border-amber-300 bg-amber-400/25 text-white ring-1 ring-amber-300'
                      : isMine
                        ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-100'
                        : seat
                          ? 'border-white/15 bg-black/45 text-stone-100 hover:border-amber-300/50'
                          : 'border-dashed border-white/20 bg-black/25 text-stone-400 hover:border-amber-300/60 hover:text-amber-100'
                  }`}
                >
                  <span className="truncate">
                    G{seatIdx + 1}: {seat ? seat.name : 'Trống'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {selectedSwapSeat !== null && (
          <p className="mt-1 text-[9px] font-semibold text-amber-200/90">
            Đã chọn Ghế {selectedSwapSeat + 1} — hãy bấm vào ghế thứ 2 để đổi vị trí.
          </p>
        )}

        {room.pendingSeatSwap && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-950/60 px-2.5 py-1.5 text-[10px] text-cyan-100">
            {!room.isSpectator && room.mySeatIndex === room.pendingSeatSwap.toSeatIndex ? (
              <>
                <span className="font-bold">
                  🔄 {room.pendingSeatSwap.fromName} muốn đổi ghế với bạn
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onRespondSwap(true)}
                    className="interactive-btn rounded-full bg-emerald-400 px-2.5 py-0.5 text-[10px] font-extrabold text-stone-950"
                  >
                    Đồng ý
                  </button>
                  <button
                    type="button"
                    onClick={() => onRespondSwap(false)}
                    className="interactive-btn rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-stone-200"
                  >
                    Từ chối
                  </button>
                </div>
              </>
            ) : !room.isSpectator && room.mySeatIndex === room.pendingSeatSwap.fromSeatIndex ? (
              <>
                <span>
                  Đang chờ <strong>{room.pendingSeatSwap.toName}</strong> đồng ý đổi ghế...
                </span>
                <button
                  type="button"
                  onClick={() => onRespondSwap(false)}
                  className="interactive-btn rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-stone-200"
                >
                  Hủy
                </button>
              </>
            ) : (
              <span>
                🔄 {room.pendingSeatSwap.fromName} xin đổi ghế với {room.pendingSeatSwap.toName}...
              </span>
            )}
          </div>
        )}
      </div>

      {/* Host / Guest / Spectator Action Row */}
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 mland:mt-2">
        {room.isSpectator ? (
          <div className="flex w-full flex-col items-center gap-1.5">
            <div className="flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1 text-[11px] font-bold text-sky-200">
              <Eye className="h-3.5 w-3.5" />
              <span>Bạn đang ở chế độ Xem bàn</span>
            </div>
            {occupiedCount < 4 ? (
              <button
                type="button"
                onClick={onSitDown}
                className="interactive-btn flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-stone-950 shadow-lg mland:min-h-[34px] mland:py-1"
              >
                <UserCheck className="h-4 w-4" />
                <span>Ngồi vào bàn chơi ({4 - occupiedCount} ghế trống)</span>
              </button>
            ) : (
              <p className="text-[11px] text-stone-300">Bàn đang đủ 4/4 ghế — bạn có thể xem &amp; chat tự do.</p>
            )}
          </div>
        ) : isHost ? (
          <>
            {occupiedCount < 4 && (
              <button
                type="button"
                onClick={onAddBot}
                className="interactive-btn flex min-h-[42px] items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200 mland:min-h-[34px] mland:py-1 mland:text-[11px]"
              >
                <Bot className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                <span>+ Thêm Bot</span>
              </button>
            )}

            <button
              type="button"
              disabled={!canStart}
              onClick={onStartGame}
              className="interactive-btn flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] via-[#e5be67] to-[#c48f29] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-stone-950 shadow-lg disabled:opacity-40 mland:min-h-[34px] mland:py-1 mland:text-[11px]"
            >
              <Play className="h-4 w-4 fill-current mland:h-3.5 mland:w-3.5" />
              <span>Chia Bài Bắt Đầu</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggleReady}
            className={`interactive-btn flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider shadow-lg mland:min-h-[34px] mland:py-1 mland:text-[11px] ${
              myReady
                ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'bg-gradient-to-r from-[#f4d47c] to-[#c48f29] text-stone-950'
            }`}
          >
            <Sparkles className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
            <span>{myReady ? 'Đã Sẵn Sàng (Bấm để hủy)' : 'Bấm Sẵn Sàng'}</span>
          </button>
        )}
      </div>

      {!room.isSpectator && humanSeatedCount >= 2 && (
        <button
          type="button"
          onClick={onStepDownToSpectator}
          className="mt-2 inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-semibold text-stone-300 hover:bg-white/10"
        >
          <Eye className="h-3 w-3 text-sky-300" />
          <span>Nhường ghế · Chuyển sang Xem</span>
        </button>
      )}

      {isHost && !validSeatCount && (
        <p className="mt-2.5 text-[11px] text-amber-200/80 mland:mt-1 mland:text-[10px]">
          {room.mode === 'baichu' ? (
            occupiedCount === 3 ? (
              <>Bài Chủ chỉ chơi <strong>1vs1 (2 người)</strong> hoặc <strong>2vs2 (4 người)</strong> — không hỗ trợ bàn 3 người!</>
            ) : (
              <>Bài Chủ hỗ trợ <strong>1vs1 (2 người)</strong> hoặc <strong>2vs2 (4 người)</strong> — mời bạn hoặc bấm &ldquo;+ Thêm Bot&rdquo;.</>
            )
          ) : (
            <>
              Gửi mã <strong className="text-amber-100">{room.code}</strong> cho bạn bè vào bàn, hoặc bấm &ldquo;+ Thêm Bot&rdquo; để chơi ngay.
            </>
          )}
        </p>
      )}
      {isHost && validSeatCount && unreadyHumans.length > 0 && (
        <p className="mt-2.5 text-[11px] text-amber-200/85 mland:mt-1 mland:text-[10px]">
          Đang đợi {unreadyHumans.map((u) => u?.name).join(', ')} bấm Sẵn Sàng...
        </p>
      )}
    </motion.div>
  );
}
