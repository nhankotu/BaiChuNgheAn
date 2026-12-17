import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { FxBurst, GameMode, TableTheme } from '../types/card';
import { toggleFullscreenLandscape } from '../utils/orientation';

export interface OnlineBarConfig {
  roomCode: string;
  unreadChat: number;
  voiceJoined: boolean;
  micMuted: boolean;
  isSpectator?: boolean;
  spectatorCount?: number;
  matchTargetLabel?: string;
  onLeaveRoom: () => void;
  onToggleChat: () => void;
  onCopyCode: () => void;
}

interface TopBarProps {
  mode: GameMode;
  theme: TableTheme;
  fourColor: boolean;
  sfxMuted: boolean;
  micEnabled: boolean;
  online?: OnlineBarConfig;
  onSelectMode?: (mode: GameMode) => void;
  onRedeal?: () => void;
  onToggleMic: () => void;
  onToggleSfx: () => void;
  onChangeTheme: (theme: TableTheme) => void;
  onToggleFourColor: () => void;
  onNotify?: (msg: string) => void;
  onTriggerFxPreview?: (type: FxBurst['type'], title: string, subtitle: string) => void;
}

const MODES: { id: GameMode; label: string; shortLabel: string }[] = [
  { id: 'tlmn', label: 'Tiến Lên MN', shortLabel: 'Tiến Lên' },
  { id: 'sam', label: 'Sâm Lốc', shortLabel: 'Sâm' },
  { id: 'phom', label: 'Phỏm', shortLabel: 'Phỏm' },
  { id: 'baichu', label: 'Bài Chủ 2v2', shortLabel: 'Bài Chủ' },
];

const MODE_BADGE: Record<GameMode, string> = {
  tlmn: 'Tiến Lên MN',
  sam: 'Sâm Lốc',
  phom: 'Phỏm',
  baichu: 'Bài Chủ 2v2',
};

const THEMES: { id: TableTheme; label: string; swatch: string }[] = [
  { id: 'emerald', label: 'Ngọc Lục Bảo', swatch: '#135943' },
  { id: 'crimson', label: 'Nhung Đỏ Đô', swatch: '#631823' },
  { id: 'sapphire', label: 'Đêm Sapphire', swatch: '#143662' },
];

export function TopBar({
  mode,
  theme,
  fourColor,
  sfxMuted,
  micEnabled,
  online,
  onSelectMode,
  onRedeal,
  onToggleMic,
  onToggleSfx,
  onChangeTheme,
  onToggleFourColor,
  onNotify,
  onTriggerFxPreview,
}: TopBarProps) {
  const [openMenu, setOpenMenu] = useState(false);
  const [isFs, setIsFs] = useState(false);

  useEffect(() => {
    const onFsChange = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFs = async () => {
    const res = await toggleFullscreenLandscape();
    setIsFs(Boolean(document.fullscreenElement));
    if (!res.active && res.message && onNotify) {
      onNotify(res.message);
    }
  };

  const micActive = online ? online.voiceJoined && !online.micMuted : micEnabled;

  return (
    <header className="relative z-30 flex w-full items-center justify-between gap-2 px-2.5 pt-2 sm:px-5 sm:pt-3 short:pt-1 mland:pointer-events-none mland:absolute mland:left-0 mland:top-1.5 mland:px-2.5 mland:pt-0">
      {/* Left: Online Leave + Room Code OR Solo Brand */}
      {online ? (
        <div className="flex shrink-0 items-center gap-1.5 mland:pointer-events-auto">
          <button
            type="button"
            onClick={online.onLeaveRoom}
            title="Rời phòng về sảnh"
            aria-label="Rời phòng"
            className="interactive-btn flex h-9 items-center gap-1 rounded-full border border-white/15 bg-black/45 px-2.5 text-xs font-bold text-stone-200 backdrop-blur-md sm:h-10 sm:px-3 mland:h-8 mland:px-2"
          >
            <ArrowLeft className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" />
            <span className="hidden sm:inline mland:hidden">Sảnh</span>
          </button>

          <button
            type="button"
            onClick={online.onCopyCode}
            className="interactive-btn flex h-9 items-center gap-1.5 rounded-full border border-amber-300/35 bg-black/50 px-2.5 text-xs font-extrabold tracking-wider text-amber-200 backdrop-blur-md sm:h-10 sm:px-3 mland:h-8 mland:px-2 mland:text-[11px]"
          >
            <span className="font-mono">{online.roomCode}</span>
            <span className="hidden text-[10px] font-semibold text-emerald-300 sm:inline mland:hidden">
              · {MODE_BADGE[mode]}
            </span>
          </button>
        </div>
      ) : (
        <div className="hidden items-center gap-2 lg:flex mland:hidden">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/45 bg-gradient-to-br from-amber-400/25 to-amber-700/20 text-amber-200 shadow">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="font-display text-sm font-bold leading-tight text-amber-100">
              Hoàng Gia 52
            </p>
            <p className="text-[10px] font-medium text-stone-300/75">Chế độ Luyện Tập (Offline)</p>
          </div>
        </div>
      )}

      {/* Center: Mode Switcher (Solo) or Mode Pill (Online mobile) */}
      {!online && onSelectMode ? (
        <nav
          aria-label="Chọn trò chơi"
          className="flex shrink-0 items-center rounded-full border border-amber-300/25 bg-black/50 p-0.5 shadow-lg backdrop-blur-md sm:p-1 mland:pointer-events-auto"
        >
          {MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMode(m.id)}
                className={`interactive-btn min-h-[34px] whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-bold transition-colors sm:min-h-[36px] sm:px-3.5 sm:text-xs mland:min-h-[28px] mland:px-2 mland:py-0.5 mland:text-[10px] ${
                  active
                    ? 'bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950 shadow'
                    : 'text-stone-200/80 hover:text-white'
                }`}
              >
                <span className="sm:hidden mland:inline">{m.shortLabel}</span>
                <span className="hidden sm:inline mland:hidden">{m.label}</span>
              </button>
            );
          })}
        </nav>
      ) : (
        <div className="hidden items-center gap-1.5 rounded-full border border-amber-300/20 bg-black/45 px-3 py-1 text-xs font-bold text-amber-100 backdrop-blur-md md:flex mland:hidden">
          {online?.isSpectator ? (
            <Eye className="h-3.5 w-3.5 text-sky-300" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          )}
          <span>
            {MODE_BADGE[mode]}
            {online?.matchTargetLabel ? ` · ${online.matchTargetLabel}` : ''}
            {online?.isSpectator ? ' · Đang xem' : ''}
          </span>
          {(online?.spectatorCount ?? 0) > 0 && (
            <span className="ml-1 flex items-center gap-0.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200">
              <Eye className="h-2.5 w-2.5" />
              {online?.spectatorCount}
            </span>
          )}
        </div>
      )}

      {/* Right Controls */}
      <div className="relative flex shrink-0 items-center gap-1 sm:gap-1.5 mland:pointer-events-auto">
        {!online && onRedeal && (
          <button
            type="button"
            onClick={onRedeal}
            title="Chia lại bài"
            aria-label="Chia lại bài"
            className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-stone-100 shadow backdrop-blur-md sm:h-10 sm:w-auto sm:gap-1.5 sm:px-3 mland:h-8 mland:w-8 mland:px-0"
          >
            <RotateCcw className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" />
            <span className="hidden text-xs font-semibold sm:inline mland:hidden">Chia lại</span>
          </button>
        )}

        {online && (
          <button
            type="button"
            onClick={online.onToggleChat}
            title="Chat trong phòng"
            aria-label="Mở chat phòng"
            className="interactive-btn relative flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-stone-100 shadow backdrop-blur-md sm:h-10 sm:w-10 mland:h-8 mland:w-8"
          >
            <MessageSquare className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" />
            {online.unreadChat > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                {online.unreadChat}
              </span>
            )}
          </button>
        )}

        {!(online?.isSpectator) && (
          <button
            type="button"
            onClick={onToggleMic}
            title={
              online
                ? online.voiceJoined
                  ? online.micMuted
                    ? 'Bật lại Mic'
                    : 'Tắt tiếng Mic'
                  : 'Tham gia Mic thoại'
                : micEnabled
                  ? 'Tắt Mic minh họa'
                  : 'Bật Mic minh họa'
            }
            aria-label="Mic thoại"
            className={`interactive-btn flex h-9 items-center justify-center gap-1 rounded-full border px-2.5 shadow backdrop-blur-md sm:h-10 sm:px-3 mland:h-8 mland:w-8 mland:px-0 ${
              micActive
                ? 'border-emerald-400/65 bg-emerald-500/20 text-emerald-200'
                : online?.voiceJoined && online.micMuted
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-white/15 bg-black/45 text-stone-300'
            }`}
          >
            {micActive ? <Mic className="h-4 w-4 mland:h-3.5 mland:w-3.5" /> : <MicOff className="h-4 w-4 mland:h-3.5 mland:w-3.5" />}
            {online && (
              <span className="hidden text-[11px] font-bold sm:inline mland:hidden">
                {online.voiceJoined ? (online.micMuted ? 'Đang tắt' : 'Đang bật') : 'Mic'}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSfx}
          title={sfxMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          aria-label={sfxMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-stone-200 shadow backdrop-blur-md sm:h-10 sm:w-10 mland:h-8 mland:w-8"
        >
          {sfxMuted ? <VolumeX className="h-4 w-4 text-stone-400 mland:h-3.5 mland:w-3.5" /> : <Volume2 className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => void handleToggleFs()}
          title={isFs ? 'Thoát toàn màn hình' : 'Toàn màn hình ngang'}
          aria-label="Toàn màn hình"
          className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-stone-200 shadow backdrop-blur-md sm:h-10 sm:w-10 mland:h-8 mland:w-8"
        >
          {isFs ? <Minimize2 className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" /> : <Maximize2 className="h-4 w-4 text-amber-300 mland:h-3.5 mland:w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => setOpenMenu((v) => !v)}
          title="Tùy chỉnh bàn bài"
          aria-label="Tùy chỉnh bàn bài"
          className={`interactive-btn flex h-9 w-9 items-center justify-center rounded-full border shadow backdrop-blur-md sm:h-10 sm:w-10 mland:h-8 mland:w-8 ${
            openMenu
              ? 'border-amber-400/70 bg-amber-500/25 text-amber-200'
              : 'border-white/15 bg-black/45 text-stone-200'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
        </button>

        {openMenu && (
          <>
            <div
              onClick={() => setOpenMenu(false)}
              aria-hidden="true"
              className="fixed inset-0 z-40"
            />
            <div className="absolute right-0 top-12 z-50 max-h-[calc(100dvh-56px)] w-64 overflow-y-auto overscroll-contain rounded-2xl border border-amber-300/30 bg-[#0b1322]/95 p-3.5 text-left shadow-2xl backdrop-blur-xl mland:top-9 mland:p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Mặt bàn nỉ hoàng gia
                </p>
                <button
                  type="button"
                  onClick={() => setOpenMenu(false)}
                  aria-label="Đóng tùy chỉnh"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-stone-300 hover:bg-white/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTheme(t.id)}
                  className={`interactive-btn flex flex-col items-center gap-1 rounded-xl border p-2 text-[10px] font-semibold ${
                    theme === t.id
                      ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                      : 'border-white/10 bg-white/5 text-stone-300'
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-white/30"
                    style={{ backgroundColor: t.swatch }}
                  />
                  <span className="truncate">{t.label.split(' ')[0]}</span>
                </button>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
              <div>
                <p className="text-xs font-semibold text-stone-100">Bộ bài 4 màu</p>
                <p className="text-[10px] text-stone-400">Phân biệt chất nhanh trên phone</p>
              </div>
              <button
                type="button"
                onClick={onToggleFourColor}
                className={`interactive-btn h-6 w-11 rounded-full p-0.5 transition-colors ${
                  fourColor ? 'bg-emerald-500' : 'bg-stone-700'
                }`}
                aria-pressed={fourColor}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    fourColor ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {onTriggerFxPreview && (
              <div className="mt-3 border-t border-white/10 pt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Xem thử hiệu ứng (FX)
                </p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerFxPreview('slam', 'CHẶT HEO!', 'Tứ Quý · Sóng xung kích');
                      setOpenMenu(false);
                    }}
                    className="interactive-btn rounded-lg border border-amber-400/35 bg-amber-500/15 px-1.5 py-1.5 text-[10px] font-bold text-amber-200"
                  >
                    Chặt Heo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerFxPreview('sam', 'BÁO SÂM!', 'Xin làng đánh trước');
                      setOpenMenu(false);
                    }}
                    className="interactive-btn rounded-lg border border-rose-400/35 bg-rose-500/15 px-1.5 py-1.5 text-[10px] font-bold text-rose-200"
                  >
                    Báo Sâm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerFxPreview('win', 'Ù PHỎM!', 'Chúc mừng thắng lớn');
                      setOpenMenu(false);
                    }}
                    className="interactive-btn rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-1.5 py-1.5 text-[10px] font-bold text-emerald-200"
                  >
                    Ù Phỏm
                  </button>
                </div>
              </div>
            )}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
