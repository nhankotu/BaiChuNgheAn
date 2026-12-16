import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, Smartphone } from 'lucide-react';
import { requestLandscapeFullscreen, useViewportMode } from '../utils/orientation';

interface MobileLandscapeGuardProps {
  dismissed: boolean;
  onDismiss: () => void;
}

export function MobileLandscapeGuard({ dismissed, onDismiss }: MobileLandscapeGuardProps) {
  const { isPortraitPhone } = useViewportMode();
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visible = isPortraitPhone && !dismissed;

  const handleRotateFullscreen = async () => {
    setBusy(true);
    const res = await requestLandscapeFullscreen();
    setBusy(false);
    if (!res.locked && res.message) {
      setHint(res.message);
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04110d]/92 p-5 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.94, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="w-full max-w-sm rounded-3xl border border-amber-300/40 bg-[#081713]/95 p-6 text-center shadow-2xl"
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/45 bg-amber-500/15 text-amber-200">
              <motion.div
                animate={{ rotate: [0, 90, 90, 0] }}
                transition={{ duration: 2.6, repeat: Infinity, repeatDelay: 0.8 }}
              >
                <Smartphone className="h-8 w-8" />
              </motion.div>
            </div>

            <h2 className="font-display mt-4 text-xl font-bold text-amber-100">
              Xoay ngang điện thoại để chơi bài
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-300">
              Bàn 4 người và 13 lá xòe quạt rộng rãi, dễ bấm, không bị vướng ngón tay khi chơi ở màn hình ngang.
            </p>

            {hint && (
              <p className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-100">
                {hint}
              </p>
            )}

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRotateFullscreen()}
                className="interactive-btn flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide text-stone-950 shadow-lg"
              >
                <Maximize2 className="h-4 w-4" />
                <span>{busy ? 'Đang chuyển...' : 'Xoay Ngang Toàn Màn Hình'}</span>
              </button>

              <button
                type="button"
                onClick={onDismiss}
                className="interactive-btn min-h-[40px] w-full rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-stone-300"
              >
                Tạm chơi màn hình dọc
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
