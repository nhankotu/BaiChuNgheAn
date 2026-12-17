import { Clock, EyeOff, Timer, Users } from 'lucide-react';
import type { BaiChuAutoFinishState } from '../hooks/useBaiChuAutoFinish';

const STORAGE_KEY = 'baichu_auto_finish_empty';

export function readBaiChuAutoFinishPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function writeBaiChuAutoFinishPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

interface BaiChuTacticalDockProps {
  showCoAttack: boolean;
  coAttackEnabled: boolean;
  onToggleCoAttack: () => void;
  autoFinishEnabled: boolean;
  onToggleAutoFinish: () => void;
}

export function BaiChuTacticalDock({
  showCoAttack,
  coAttackEnabled,
  onToggleCoAttack,
  autoFinishEnabled,
  onToggleAutoFinish,
}: BaiChuTacticalDockProps) {
  return (
    <div className="absolute left-2.5 top-2.5 z-20 flex items-center gap-1.5 sm:left-3 mland:left-2.5 mland:top-10 mland:gap-1">
      {showCoAttack && (
        <button
          type="button"
          aria-pressed={coAttackEnabled}
          onClick={onToggleCoAttack}
          title={
            coAttackEnabled
              ? 'Cùng tấn đang BẬT: 2 đồng đội tự do ném bồi song song (server khóa đủ số lá đối thủ). Bấm để chuyển sang Theo thứ tự (ẩn với đối thủ).'
              : 'Cùng tấn đang TẮT: Tấn theo thứ tự từng người (không giẫm bài nhau, ẩn với đối thủ). Bấm để bật Cùng tấn.'
          }
          className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-2 mland:py-0.5 mland:text-[9px] ${
            coAttackEnabled
              ? 'border-emerald-400/55 bg-emerald-950/80 text-emerald-100 shadow-[0_0_12px_rgba(16,185,129,0.22)]'
              : 'border-white/15 bg-black/55 text-stone-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              coAttackEnabled ? 'bg-emerald-400' : 'bg-stone-500'
            }`}
          />
          <Users className="h-3 w-3 shrink-0" />
          <span>Cùng tấn</span>
        </button>
      )}

      <button
        type="button"
        aria-pressed={autoFinishEnabled}
        onClick={onToggleAutoFinish}
        title={
          autoFinishEnabled
            ? 'Tự xong đang BẬT: Khi không có lá trùng cấp, máy tự xong sau 5–10s ngẫu nhiên (chỉ bạn thấy đồng hồ, tránh lộ bài). Bấm để tắt và tự bấm tay.'
            : 'Tự xong đang TẮT: Giữ toàn quyền bấm tay để lừa/đánh tâm lý đối thủ. Bấm để bật lại tự xong 5–10s.'
        }
        className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-2 mland:py-0.5 mland:text-[9px] ${
          autoFinishEnabled
            ? 'border-amber-300/55 bg-amber-950/75 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.2)]'
            : 'border-white/15 bg-black/55 text-stone-300'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            autoFinishEnabled ? 'bg-amber-300' : 'bg-stone-500'
          }`}
        />
        {autoFinishEnabled ? (
          <Timer className="h-3 w-3 shrink-0 text-amber-300" />
        ) : (
          <EyeOff className="h-3 w-3 shrink-0 text-stone-400" />
        )}
        <span>Tự xong</span>
      </button>
    </div>
  );
}

interface BaiChuAutoFinishBannerProps {
  autoFinish: BaiChuAutoFinishState;
}

export function BaiChuAutoFinishBanner({ autoFinish }: BaiChuAutoFinishBannerProps) {
  if (!autoFinish.active && !autoFinish.held) return null;

  return (
    <div className="mb-1.5 flex items-center gap-1.5 rounded-full border border-amber-300/55 bg-[#0b1324]/90 px-2.5 py-0.5 text-[10px] font-bold text-amber-100 shadow-lg backdrop-blur-md sm:text-xs short:mb-0.5 short:py-0 short:text-[10px] mland:mb-0.5 mland:px-2 mland:py-0 mland:text-[10px]">
      {autoFinish.active ? (
        <>
          <Clock className="h-3 w-3 shrink-0 animate-pulse text-amber-300" />
          <span className="whitespace-nowrap">Tự xong {autoFinish.secondsLeft}s</span>
          <button
            type="button"
            onClick={autoFinish.finishNow}
            className="interactive-btn rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-extrabold text-stone-950 mland:text-[9px]"
          >
            Ngay
          </button>
          <button
            type="button"
            onClick={autoFinish.holdBluff}
            className="interactive-btn rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-stone-200 mland:text-[9px]"
          >
            Giữ bài
          </button>
        </>
      ) : (
        <>
          <EyeOff className="h-3 w-3 shrink-0 text-sky-300" />
          <span className="whitespace-nowrap text-sky-200">Đang giữ bài (Bluff)</span>
          <button
            type="button"
            onClick={autoFinish.finishNow}
            className="interactive-btn rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-extrabold text-stone-950 mland:text-[9px]"
          >
            Xong ngay
          </button>
        </>
      )}
    </div>
  );
}
