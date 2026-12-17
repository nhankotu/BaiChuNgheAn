import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Crown,
  Layers,
  Shield,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { GameMode } from '../types/card';

interface GameRulesModalProps {
  open: boolean;
  initialMode: GameMode;
  onClose: () => void;
}

const MODE_TABS: { id: GameMode; label: string; tag: string }[] = [
  { id: 'baichu', label: 'Bài Chủ', tag: '2v2 & 1v1' },
  { id: 'tlmn', label: 'Tiến Lên MN', tag: '4 người' },
  { id: 'sam', label: 'Sâm Lốc', tag: '4 người' },
  { id: 'phom', label: 'Phỏm · Tá Lả', tag: '4 người' },
];

export const QUICK_MODE_TIPS: Record<GameMode, string[]> = {
  baichu: [
    'Mỗi người 8 lá · Lá Chủ xoay ngang dưới Nọc quyết định chất mạnh nhất.',
    'Đội công bật «Cùng tấn» để ném bồi song song, hoặc tắt để đánh theo thứ tự.',
    'Bật «Tự xong» (5–10s ngẫu nhiên, chỉ mình thấy) để rảnh tay mà không lộ bài.',
  ],
  tlmn: [
    'Chia 13 lá, 3♠ đi đầu ván đầu · Thứ tự 3 < 4 < … < K < A < 2.',
    'Đánh Rác, Đôi, Sám, Sảnh (không tính chất 2 cuối) hoặc Tứ quý / Đôi thông.',
    'Tứ quý chặt 1 Heo hoặc Đôi Heo; 3–4 đôi thông chặt theo quy tắc miền Nam.',
  ],
  sam: [
    'Chia 10 lá, không tính chất — chỉ so hạng bài (tới 10 lá nhanh, kịch tính).',
    'Đầu ván được Xin Sâm đi trước; báo 1 lá khi trên tay còn đúng 1 quân.',
    'Không được để quân 2 (Heo) đánh cuối cùng kẻo bị thối 2.',
  ],
  phom: [
    'Ăn bài cửa trên hoặc Bốc Nọc rồi đánh 1 lá rác mỗi lượt để ghép Phỏm (Sám / Sảnh đồng chất).',
    'Khi đủ bộ Phỏm hợp lệ, bấm «Hạ Phỏm» để giảm điểm rác.',
    'Ù (0 lá rác) thắng ngay, hoặc so tổng điểm rác thấp nhất khi hết Nọc.',
  ],
};

export function GameRulesModal({ open, initialMode, onClose }: GameRulesModalProps) {
  const [tab, setTab] = useState<GameMode>(initialMode);

  useEffect(() => {
    if (open) setTab(initialMode);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[calc(100dvh-24px)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-amber-300/45 bg-gradient-to-b from-[#0f221b] to-[#07110d] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-300/40 bg-amber-400/15 text-amber-300">
                  <BookOpen className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-amber-100 sm:text-lg">
                    Luật Chơi Hoàng Gia 52
                  </h2>
                  <p className="text-[11px] text-stone-400">
                    Hướng dẫn nhanh 4 chế độ · Mẹo chiến thuật thực chiến
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng hướng dẫn luật chơi"
                className="interactive-btn flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-stone-200 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mode Tabs */}
            <div className="grid grid-cols-2 gap-1.5 border-b border-white/10 bg-black/25 px-4 py-2.5 sm:grid-cols-4 sm:px-6">
              {MODE_TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`interactive-btn flex flex-col items-center rounded-xl border px-2 py-1.5 text-center transition ${
                      active
                        ? 'border-amber-300 bg-amber-400/20 text-amber-100 shadow'
                        : 'border-white/10 bg-white/5 text-stone-300 hover:bg-white/10'
                    }`}
                  >
                    <span className="text-xs font-extrabold">{t.label}</span>
                    <span className="text-[10px] text-stone-400">{t.tag}</span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-xs text-stone-200 sm:p-6">
              {tab === 'baichu' && (
                <>
                  <div className="rounded-2xl border border-amber-300/30 bg-amber-500/10 p-3.5">
                    <div className="flex items-center gap-2 font-extrabold text-amber-200">
                      <Crown className="h-4 w-4 shrink-0 text-amber-300" />
                      <span>Tổng quan &amp; Chia bài (2v2 chéo cánh hoặc 1v1)</span>
                    </div>
                    <ul className="mt-2 space-y-1.5 text-stone-200">
                      <li>• Bộ bài 52 lá: chia mỗi người <strong>8 lá</strong>. 4 người ngồi vuông chia 2 đội chéo cánh (<strong>A–D</strong> vs <strong>B–C</strong>); bàn 2 người đánh 1v1 (Nọc còn 36 lá).</li>
                      <li>• Ván đầu: có 10s xem bài rồi bốc thăm lá từ Nọc xem ai lớn nhất đi đầu, sau đó lật <strong>Lá Chủ</strong> đặt xoay ngang dưới Nọc. Từ ván sau, người về nhất được quyền đi đầu (hoặc nhường cho đồng đội).</li>
                      <li>• Thứ tự cấp tăng dần: <strong>2 &lt; 3 &lt; … &lt; 10 &lt; J &lt; Q &lt; K &lt; Át</strong>. Mọi lá thuộc <strong>Chất Chủ</strong> đều chặt được lá thường bất kỳ!</li>
                    </ul>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
                      <div className="flex items-center gap-2 font-extrabold text-amber-200">
                        <Swords className="h-4 w-4 text-amber-300" />
                        <span>Tấn công &amp; Đỡ nhiều lá</span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-stone-300">
                        <li>• Mở đợt: đánh 1 hoặc nhiều lá cùng cấp (đôi, ba…) không vượt quá số lá trên tay người đỡ.</li>
                        <li>• Đỡ: chọn lá trên bàn rồi chọn lá cùng chất cao hơn (hoặc lá Chủ bất kỳ) để ghép cặp theo màu, hoặc bấm <strong>Ôm bài</strong>.</li>
                        <li>• Khi đã có bài trên bàn, phe công được đánh bồi mọi lá <strong>cùng cấp</strong> đang xuất hiện trên bàn.</li>
                      </ul>
                    </div>

                    <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-3.5">
                      <div className="flex items-center gap-2 font-extrabold text-emerald-200">
                        <Users className="h-4 w-4 text-emerald-300" />
                        <span>Nút «Cùng tấn» &amp; «Tự xong 5–10s»</span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-stone-200">
                        <li>• <strong>Cùng tấn (Bật):</strong> cả 2 đồng đội ném bồi đồng thời kể cả lúc đối thủ chưa đỡ xong (tự khóa đúng số lá đối thủ còn). Tắt đi để đánh <strong>Theo thứ tự</strong> — trạng thái nút được ẩn với đối thủ!</li>
                        <li>• <strong>Tự xong (Bật):</strong> khi hết lá trùng cấp, máy tự xong sau <strong>5–10s ngẫu nhiên</strong> (chỉ bạn thấy đồng hồ, có nút <em>Ngay</em> &amp; <em>Giữ bài</em> để bluff tâm lý).</li>
                      </ul>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-cyan-400/25 bg-cyan-500/10 p-3.5">
                      <div className="flex items-center gap-2 font-extrabold text-cyan-200">
                        <Zap className="h-4 w-4 text-cyan-300" />
                        <span>Xả bài đồng đội &amp; Ôm bài</span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-stone-200">
                        <li>• Đỡ xong toàn bộ đợt mà đối thủ thôi tấn: đồng đội của người đỡ có thể hỏi <strong>«Hỏi tấn đồng đội»</strong> (cùng cấp trên bàn). Nếu đồng ý, đánh xả để mở lại lượt đối thủ!</li>
                        <li>• Khi bị <strong>Ôm bài</strong>, các nhà còn bài được gửi thêm lá cùng cấp trên bàn. Kết thúc mỗi đợt, cả bàn bốc Nọc bù đủ <strong>8 lá theo đúng vòng đánh</strong> bắt đầu từ người tấn (bỏ qua người ôm) — tới lượt ai bốc đủ số lá thiếu rồi mới đến người kế tiếp.</li>
                      </ul>
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
                      <div className="flex items-center gap-2 font-extrabold text-amber-200">
                        <Trophy className="h-4 w-4 text-amber-300" />
                        <span>Vòng 3 người &amp; Tính điểm</span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-stone-300">
                        <li>• Khi Nọc hết và 1 người hết bài (về nhất), đồng đội chọn đánh tiếp hay đầu hàng. Còn 3 người sẽ <strong>tấn 1v1 xoay vòng</strong> (A → B → C → A), không chia đội hội đồng.</li>
                        <li>• Đội có người về Nhất và đồng đội không về cuối: <strong>+1 điểm</strong> (Nhất + Nhì: <strong>+2 điểm</strong>); về cuối: <strong>Hòa</strong>. Đạt mốc điểm bàn chọn → <strong>Vô Địch!</strong></li>
                      </ul>
                    </div>
                  </div>
                </>
              )}

              {tab === 'tlmn' && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-amber-300/30 bg-amber-500/10 p-3.5">
                    <div className="flex items-center gap-2 font-extrabold text-amber-200">
                      <Layers className="h-4 w-4 text-amber-300" />
                      <span>Tiến Lên Miền Nam (13 lá)</span>
                    </div>
                    <ul className="mt-2 space-y-1.5 text-stone-200">
                      <li>• Xếp hạng cấp tăng dần: <strong>3 &lt; 4 &lt; 5 &lt; … &lt; Q &lt; K &lt; A &lt; 2</strong>. Chất tăng dần: <strong>♠ Bích &lt; ♣ Chuồn &lt; ♦ Rô &lt; ♥ Cơ</strong>.</li>
                      <li>• Hợp lệ: <strong>Lá lẻ</strong>, <strong>Đôi</strong>, <strong>Sám cô</strong>, <strong>Sảnh</strong> (từ 3 lá liên tiếp trở lên, không chứa quân 2), <strong>Tứ quý</strong>, <strong>3–4 Đôi thông</strong>.</li>
                      <li>• Hàng chặt: <strong>3 Đôi thông</strong> chặt 1 Heo hoặc 3 Đôi thông nhỏ hơn; <strong>Tứ quý</strong> chặt 1 Heo, Đôi Heo hoặc 3 Đôi thông; <strong>4 Đôi thông</strong> chặt tất cả hàng nhỏ hơn.</li>
                      <li>• Người về hết bài đầu tiên thắng ván và được quyền đi đầu ván sau.</li>
                    </ul>
                  </div>
                </div>
              )}

              {tab === 'sam' && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3.5">
                    <div className="flex items-center gap-2 font-extrabold text-rose-200">
                      <Sparkles className="h-4 w-4 text-rose-300" />
                      <span>Sâm Lốc (10 lá · Không tính chất)</span>
                    </div>
                    <ul className="mt-2 space-y-1.5 text-stone-200">
                      <li>• Mỗi người <strong>10 lá</strong>. Sâm Lốc chỉ so <strong>giá trị hạng</strong> (không phân biệt chất ♠♣♦♥), ngoại trừ phải lớn hơn hẳn bộ trên bàn.</li>
                      <li>• Đầu ván có lựa chọn <strong>Báo Sâm</strong> giành quyền đánh trước (thắng liên tục về hết bài).</li>
                      <li>• Khi chỉ còn 1 lá trên tay sẽ tự động <strong>Báo 1 lá</strong> để cả bàn chặn.</li>
                      <li>• Luật đặc biệt: <strong>không để quân 2 làm lá cuối</strong> (tránh thối 2).</li>
                    </ul>
                  </div>
                </div>
              )}

              {tab === 'phom' && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-3.5">
                    <div className="flex items-center gap-2 font-extrabold text-emerald-200">
                      <Shield className="h-4 w-4 text-emerald-300" />
                      <span>Phỏm · Tá Lả (9–10 lá)</span>
                    </div>
                    <ul className="mt-2 space-y-1.5 text-stone-200">
                      <li>• Người đi đầu có <strong>10 lá</strong> và đánh ra 1 lá rác trước; các nhà sau lần lượt chọn <strong>Ăn bài cửa trên</strong> (nếu ghép được Phỏm) hoặc <strong>Bốc Nọc</strong>, rồi đánh 1 lá rác.</li>
                      <li>• <strong>Phỏm:</strong> 3–4 lá cùng hạng (Sám/Tứ) hoặc 3+ lá liên tiếp cùng chất (Sảnh).</li>
                      <li>• Bấm <strong>Hạ Phỏm</strong> để hạ các bộ đã ghép; nếu hết sạch bài trên tay → <strong>Ù!</strong></li>
                      <li>• Khi hết bài Nọc, tính tổng điểm các lá rác còn lại (A=1, 2–10=giá trị, J=11, Q=12, K=13) — ai thấp điểm nhất giành chiến thắng.</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-white/10 bg-black/30 px-4 py-2.5 text-[11px] text-stone-400 sm:px-6">
              <span className="flex items-center gap-1.5">
                <Timer className="h-3.5 w-3.5 text-amber-300" />
                <span>Mẹo: Chạm đúp lá bài sáng để đánh nhanh · Nhấn Gợi ý khi cần</span>
              </span>
              <button
                type="button"
                onClick={onClose}
                className="interactive-btn rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-4 py-1.5 text-xs font-extrabold text-stone-950 shadow"
              >
                Đã hiểu
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
