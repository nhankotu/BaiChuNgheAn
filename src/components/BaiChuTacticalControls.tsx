import { Clock, EyeOff, Lightbulb, Minimize2, Timer, Users } from 'lucide-react';
import type { BaiChuAutoFinishState } from '../hooks/useBaiChuAutoFinish';

const STORAGE_KEY = 'baichu_auto_finish_empty';
const HINTS_STORAGE_KEY = 'baichu_show_card_hints';
const MINIMAL_HUD_STORAGE_KEY = 'baichu_minimal_hud';

function readBoolPref(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === '1';
  } catch {
    return fallback;
  }
}

function writeBoolPref(key: string, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function readBaiChuAutoFinishPref(): boolean {
  return readBoolPref(STORAGE_KEY, true);
}

export function writeBaiChuAutoFinishPref(enabled: boolean): void {
  writeBoolPref(STORAGE_KEY, enabled);
}

export function readBaiChuShowHintsPref(): boolean {
  return readBoolPref(HINTS_STORAGE_KEY, true);
}

export function writeBaiChuShowHintsPref(enabled: boolean): void {
  writeBoolPref(HINTS_STORAGE_KEY, enabled);
}

export function readBaiChuMinimalHudPref(): boolean {
  return readBoolPref(MINIMAL_HUD_STORAGE_KEY, false);
}

export function writeBaiChuMinimalHudPref(enabled: boolean): void {
  writeBoolPref(MINIMAL_HUD_STORAGE_KEY, enabled);
}

interface BaiChuTacticalDockProps {
  showCoAttack: boolean;
  coAttackEnabled: boolean;
  onToggleCoAttack: () => void;
  autoFinishEnabled: boolean;
  onToggleAutoFinish: () => void;
  showHints: boolean;
  onToggleShowHints: () => void;
  minimalHud: boolean;
  onToggleMinimalHud: () => void;
}

export function BaiChuTacticalDock({
  showCoAttack,
  coAttackEnabled,
  onToggleCoAttack,
  autoFinishEnabled,
  onToggleAutoFinish,
  showHints,
  onToggleShowHints,
  minimalHud,
  onToggleMinimalHud,
}: BaiChuTacticalDockProps) {
  return (
    <div className="absolute left-2.5 top-2.5 z-20 flex flex-wrap items-center gap-1 sm:left-3 mland:left-2.5 mland:top-10 mland:gap-1">
      {showCoAttack && (
        <button
          type="button"
          aria-pressed={coAttackEnabled}
          aria-label="Cùng tấn"
          onClick={onToggleCoAttack}
          title={
            coAttackEnabled
              ? 'Cùng tấn đang BẬT: 2 đồng đội tự do ném bồi song song (server khóa đủ số lá đối thủ). Bấm để chuyển sang Theo thứ tự (ẩn với đối thủ).'
              : 'Cùng tấn đang TẮT: Tấn theo thứ tự từng người (không giẫm bài nhau, ẩn với đối thủ). Bấm để bật Cùng tấn.'
          }
          className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-1.5 mland:py-0.5 mland:text-[9px] ${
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
          {!minimalHud && <span>Cùng tấn</span>}
        </button>
      )}

      <button
        type="button"
        aria-pressed={autoFinishEnabled}
        aria-label="Tự xong"
        onClick={onToggleAutoFinish}
        title={
          autoFinishEnabled
            ? 'Tự xong / Tự ôm đang BẬT: Tự xong khi hết lá trùng cấp và tự ôm khi không thể đỡ hết (sau 5–10s ngẫu nhiên, có nút Giữ bài để lừa đối thủ).'
            : 'Tự xong / Tự ôm đang TẮT: Giữ toàn quyền bấm tay để lừa/đánh tâm lý đối thủ.'
        }
        className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-1.5 mland:py-0.5 mland:text-[9px] ${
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
        {!minimalHud && <span>Tự xong</span>}
      </button>

      <button
        type="button"
        data-testid="toggle-card-hints"
        aria-pressed={showHints}
        aria-label="Gợi ý lá"
        onClick={onToggleShowHints}
        title={
          showHints
            ? 'Gợi ý lá đang BẬT: Tự nhô nhẹ các lá đánh/đỡ được. Bấm để tắt nếu không muốn rối tay.'
            : 'Gợi ý lá đang TẮT: Bài giữ phẳng hoàn toàn. Bấm để bật lại.'
        }
        className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-1.5 mland:py-0.5 mland:text-[9px] ${
          showHints
            ? 'border-sky-400/55 bg-sky-950/80 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
            : 'border-white/15 bg-black/55 text-stone-300'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            showHints ? 'bg-sky-400' : 'bg-stone-500'
          }`}
        />
        <Lightbulb className={`h-3 w-3 shrink-0 ${showHints ? 'text-sky-300' : 'text-stone-400'}`} />
        {!minimalHud && <span>Gợi ý lá</span>}
      </button>

      <button
        type="button"
        data-testid="toggle-minimal-hud"
        aria-pressed={minimalHud}
        aria-label={minimalHud ? 'Hiện chữ' : 'Chỉ icon'}
        onClick={onToggleMinimalHud}
        title={
          minimalHud
            ? 'Chế độ Chỉ icon đang BẬT: Ẩn bớt chữ mô tả, giữ ký hiệu & mũi tên gọn gàng. Bấm để hiện đầy đủ chữ.'
            : 'Chế độ Chỉ icon đang TẮT: Bấm để ẩn bớt chữ rườm rà khi đã quen luật.'
        }
        className={`interactive-btn flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold backdrop-blur-md transition sm:text-[11px] mland:px-1.5 mland:py-0.5 mland:text-[9px] ${
          minimalHud
            ? 'border-violet-400/60 bg-violet-950/85 text-violet-100 shadow-[0_0_12px_rgba(167,139,250,0.25)]'
            : 'border-white/15 bg-black/55 text-stone-300'
        }`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            minimalHud ? 'bg-violet-300' : 'bg-stone-500'
          }`}
        />
        <Minimize2 className={`h-3 w-3 shrink-0 ${minimalHud ? 'text-violet-300' : 'text-stone-400'}`} />
        {!minimalHud && <span>Chỉ icon</span>}
      </button>
    </div>
  );
}

interface BaiChuAutoFinishBannerProps {
  autoFinish: BaiChuAutoFinishState;
  kind?: 'done' | 'take';
  minimalHud?: boolean;
}

export function BaiChuAutoFinishBanner({
  autoFinish,
  kind = 'done',
  minimalHud = false,
}: BaiChuAutoFinishBannerProps) {
  if (!autoFinish.active && !autoFinish.held) return null;

  const isTake = kind === 'take';

  return (
    <div
      className={`mb-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold shadow-lg backdrop-blur-md sm:text-xs short:mb-0.5 short:py-0 short:text-[10px] mland:mb-0.5 mland:px-2 mland:py-0 mland:text-[10px] ${
        isTake
          ? 'border-rose-400/65 bg-rose-950/90 text-rose-100'
          : 'border-amber-300/55 bg-[#0b1324]/90 text-amber-100'
      }`}
    >
      {autoFinish.active ? (
        <>
          <Clock className={`h-3 w-3 shrink-0 animate-pulse ${isTake ? 'text-rose-300' : 'text-amber-300'}`} />
          <span className="whitespace-nowrap">
            {isTake
              ? minimalHud
                ? `Ôm ${autoFinish.secondsLeft}s`
                : `Tự ôm ${autoFinish.secondsLeft}s`
              : minimalHud
                ? `Xong ${autoFinish.secondsLeft}s`
                : `Tự xong ${autoFinish.secondsLeft}s`}
          </span>
          <button
            type="button"
            onClick={autoFinish.finishNow}
            className={`interactive-btn rounded-full px-2 py-0.5 text-[10px] font-extrabold text-stone-950 mland:text-[9px] ${
              isTake ? 'bg-rose-400' : 'bg-emerald-400'
            }`}
          >
            {isTake ? 'Ôm ngay' : 'Ngay'}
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
          <span className="whitespace-nowrap text-sky-200">
            {minimalHud ? 'Giữ bài' : isTake ? 'Đang giữ lượt (Bluff)' : 'Đang giữ bài (Bluff)'}
          </span>
          <button
            type="button"
            onClick={autoFinish.finishNow}
            className={`interactive-btn rounded-full px-2 py-0.5 text-[10px] font-extrabold text-stone-950 mland:text-[9px] ${
              isTake ? 'bg-rose-400' : 'bg-emerald-400'
            }`}
          >
            {isTake ? 'Ôm ngay' : 'Xong ngay'}
          </button>
        </>
      )}
    </div>
  );
}
