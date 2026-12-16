import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Bot, Lock, Sparkles, User, Users } from 'lucide-react';
import type { UserProfile } from '../types/multiplayer';
import { loginApi } from '../network/socketClient';

interface AuthScreenProps {
  invitedRoomCode: string | null;
  onAuthenticated: (user: UserProfile) => void;
  onEnterSoloDemo: () => void;
}

const AVATAR_CHOICES = [
  'linear-gradient(135deg, #d97706, #92400e)',
  'linear-gradient(135deg, #0ea5e9, #0369a1)',
  'linear-gradient(135deg, #8b5cf6, #5b21b6)',
  'linear-gradient(135deg, #ec4899, #9d174d)',
  'linear-gradient(135deg, #10b981, #047857)',
  'linear-gradient(135deg, #f43f5e, #9f1239)',
];

export function AuthScreen({
  invitedRoomCode,
  onAuthenticated,
  onEnterSoloDemo,
}: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [accent, setAccent] = useState(AVATAR_CHOICES[0]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await loginApi({ username, password, displayName, accent });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onAuthenticated(res.user);
  };

  const handleQuickGuest = async () => {
    setError(null);
    setLoading(true);
    const res = await loginApi({
      guest: true,
      displayName: displayName.trim() || undefined,
      accent,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onAuthenticated(res.user);
  };

  return (
    <div className="app-shell theme-emerald felt-table relative flex flex-col items-center justify-center overflow-y-auto px-4 py-6 mland:justify-start mland:py-2.5">
      <div className="felt-weave pointer-events-none fixed inset-0" />
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(229,190,103,0.14),transparent_60%)]" />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
        className="relative z-10 w-full max-w-md rounded-3xl border border-amber-300/35 bg-[#091512]/90 p-5 shadow-[0_24px_70px_rgba(0,0,0,0.72)] backdrop-blur-xl sm:p-7 mland:max-w-2xl mland:rounded-2xl mland:p-4"
      >
        <div className="flex flex-col items-center text-center mland:flex-row mland:justify-between mland:text-left">
          <div className="flex flex-col items-center mland:flex-row mland:gap-2.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/50 bg-gradient-to-br from-amber-400/25 to-amber-700/20 text-amber-200 shadow-lg mland:h-9 mland:w-9 mland:rounded-xl">
              <Sparkles className="h-6 w-6 mland:h-4 mland:w-4" />
            </div>
            <div>
              <h1 className="font-display mt-3 text-2xl font-bold tracking-wide text-amber-100 sm:text-3xl mland:mt-0 mland:text-xl">
                Hoàng Gia 52
              </h1>
              <p className="mt-1 text-xs font-medium text-stone-300/85 mland:mt-0 mland:text-[11px]">
                Phòng bài 4 người online · Tiến Lên · Sâm Lốc · Phỏm
              </p>
            </div>
          </div>

          {invitedRoomCode && (
            <div className="mt-3 flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-200 mland:mt-0">
              <Users className="h-3.5 w-3.5" />
              <span>Bạn được mời vào phòng {invitedRoomCode}</span>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5 mland:mt-3 mland:grid mland:grid-cols-2 mland:gap-2.5 mland:space-y-0">
          <div>
            <label htmlFor="auth-user" className="mb-1 block text-xs font-semibold text-stone-300">
              Tên đăng nhập (tự tạo tài khoản nếu chưa có)
            </label>
            <div className="relative flex items-center">
              <User className="pointer-events-none absolute left-3.5 h-4 w-4 text-amber-300/75" />
              <input
                id="auth-user"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="VD: hungtn"
                autoCapitalize="none"
                autoCorrect="off"
                required
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 py-2.5 pl-10 pr-3.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-pass" className="mb-1 block text-xs font-semibold text-stone-300">
              Mật khẩu
            </label>
            <div className="relative flex items-center">
              <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-amber-300/75" />
              <input
                id="auth-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 3 ký tự"
                required
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 py-2.5 pl-10 pr-3.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-display" className="mb-1 block text-xs font-semibold text-stone-300">
              Tên hiển thị trên bàn (tuỳ chọn)
            </label>
            <input
              id="auth-display"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Để trống sẽ dùng tên đăng nhập"
              className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
            />
          </div>

          {/* Avatar color selector */}
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs font-semibold text-stone-300">Màu thẻ Avatar</span>
            <div className="flex items-center gap-2">
              {AVATAR_CHOICES.map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setAccent(bg)}
                  aria-label="Chọn màu avatar"
                  className={`interactive-btn h-6 w-6 rounded-full border-2 ${
                    accent === bg ? 'scale-110 border-amber-300 shadow' : 'border-white/20 opacity-75'
                  }`}
                  style={{ background: bg }}
                />
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-400/45 bg-rose-950/75 px-3 py-2 text-xs font-semibold text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="interactive-btn flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#f4d47c] via-[#e5be67] to-[#c48f29] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide text-stone-950 shadow-[0_8px_24px_rgba(229,190,103,0.35)] disabled:opacity-50 mland:col-span-2 mland:min-h-[40px]"
          >
            <span>{loading ? 'Đang kết nối...' : 'Đăng Nhập & Vào Sảnh'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-4 mland:mt-2.5 mland:flex-row mland:pt-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleQuickGuest}
            className="interactive-btn flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200"
          >
            <Users className="h-4 w-4" />
            <span>Vào nhanh (Khách không cần mật khẩu)</span>
          </button>

          <button
            type="button"
            onClick={onEnterSoloDemo}
            className="interactive-btn flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-stone-300"
          >
            <Bot className="h-3.5 w-3.5 text-amber-300" />
            <span>Chơi thử 1 mình với Máy (Offline)</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
