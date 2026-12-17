import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import type { PublicAuthConfig, UserProfile } from '../types/multiplayer';
import { getAuthConfigApi, loginApi, registerApi } from '../network/socketClient';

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
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authConfig, setAuthConfig] = useState<PublicAuthConfig>({
    autoApproveRegistration: false,
    allowGuestLogin: true,
  });

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [accent, setAccent] = useState(AVATAR_CHOICES[0]);
  const [showPass, setShowPass] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [pendingSuccessMsg, setPendingSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void getAuthConfigApi().then(setAuthConfig);
  }, []);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setErrorCode(undefined);
    setPendingSuccessMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(undefined);
    setPendingSuccessMsg(null);

    if (mode === 'login') {
      setLoading(true);
      const res = await loginApi({ username: username.trim(), password });
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        setErrorCode(res.code);
        return;
      }
      onAuthenticated(res.user);
      return;
    }

    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại chưa khớp.');
      return;
    }

    setLoading(true);
    const res = await registerApi({
      username: username.trim(),
      password,
      displayName: displayName.trim() || undefined,
      accent,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.status === 'active') {
      onAuthenticated(res.user);
      return;
    }
    setPendingSuccessMsg(res.message);
    setPassword('');
    setConfirmPassword('');
  };

  const handleQuickGuest = async () => {
    if (!authConfig.allowGuestLogin) return;
    setError(null);
    setErrorCode(undefined);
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
        className="relative z-10 w-full max-w-md rounded-3xl border border-amber-300/35 bg-[#091512]/92 p-5 shadow-[0_24px_70px_rgba(0,0,0,0.72)] backdrop-blur-xl sm:p-6 mland:max-w-2xl mland:rounded-2xl mland:p-3.5"
      >
        <div className="flex flex-col items-center text-center mland:flex-row mland:justify-between mland:text-left">
          <div className="flex flex-col items-center mland:flex-row mland:gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-400/50 bg-gradient-to-br from-amber-400/25 to-amber-700/20 text-amber-200 shadow-lg mland:h-9 mland:w-9 mland:rounded-xl">
              <Sparkles className="h-5 w-5 mland:h-4 mland:w-4" />
            </div>
            <div>
              <h1 className="font-display mt-2 text-2xl font-bold tracking-wide text-amber-100 sm:text-3xl mland:mt-0 mland:text-lg">
                Hoàng Gia 52
              </h1>
              <p className="mt-0.5 text-xs font-medium text-stone-300/85 mland:mt-0 mland:text-[11px]">
                Phòng bài 4 người online · Tiến Lên · Sâm Lốc · Phỏm · Bài Chủ
              </p>
            </div>
          </div>

          {invitedRoomCode && (
            <div className="mt-2.5 flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-200 mland:mt-0">
              <Users className="h-3.5 w-3.5" />
              <span>Mời vào phòng {invitedRoomCode}</span>
            </div>
          )}
        </div>

        {/* Mode Switcher Tabs: Login / Register */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-black/45 p-1 mland:mt-2.5">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`interactive-btn flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition mland:min-h-[32px] ${
              mode === 'login'
                ? 'bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950 shadow'
                : 'text-stone-300 hover:text-white'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Đăng nhập</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`interactive-btn flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition mland:min-h-[32px] ${
              mode === 'register'
                ? 'bg-gradient-to-r from-[#f4d47c] to-[#cfa03d] text-stone-950 shadow'
                : 'text-stone-300 hover:text-white'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Đăng ký tài khoản</span>
          </button>
        </div>

        {mode === 'register' && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold mland:mt-2 mland:py-1.5 ${
              authConfig.autoApproveRegistration
                ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200'
                : 'border-amber-400/40 bg-amber-500/12 text-amber-200'
            }`}
          >
            {authConfig.autoApproveRegistration ? (
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
            ) : (
              <Clock className="h-4 w-4 shrink-0 text-amber-300" />
            )}
            <span>
              {authConfig.autoApproveRegistration
                ? 'Hệ thống đang bật Tự động duyệt — đăng ký xong vào sảnh ngay.'
                : 'Tài khoản mới sẽ ở trạng thái chờ Quản trị viên duyệt trước khi vào sảnh.'}
            </span>
          </div>
        )}

        {pendingSuccessMsg ? (
          <div className="mt-4 rounded-2xl border border-emerald-400/45 bg-emerald-950/60 p-4 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-300" />
            <p className="mt-2 text-sm font-bold text-emerald-100">{pendingSuccessMsg}</p>
            <p className="mt-1 text-xs text-stone-300">
              Khi Quản trị viên bấm Duyệt cho tài khoản{' '}
              <strong className="text-amber-200">@{username.trim()}</strong>, bạn có thể đăng nhập ngay.
            </p>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="interactive-btn mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f4d47c] to-[#c48f29] px-5 py-2 text-xs font-extrabold uppercase text-stone-950 shadow"
            >
              <span>Quay lại Đăng nhập</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="mt-4 space-y-3 mland:mt-2.5 mland:grid mland:grid-cols-2 mland:gap-2.5 mland:space-y-0"
          >
            <div>
              <label htmlFor="auth-user" className="mb-1 block text-xs font-semibold text-stone-300">
                Tên đăng nhập
              </label>
              <div className="relative flex items-center">
                <User className="pointer-events-none absolute left-3.5 h-4 w-4 text-amber-300/75" />
                <input
                  id="auth-user"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={mode === 'register' ? '3-24 ký tự (a-z, 0-9, _)' : 'Nhập tên đăng nhập'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/45 py-2 pl-10 pr-3.5 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none mland:min-h-[38px]"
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
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Tối thiểu 4 ký tự' : 'Nhập mật khẩu'}
                  required
                  className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/45 py-2 pl-10 pr-10 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none mland:min-h-[38px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 hover:text-amber-200"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label
                    htmlFor="auth-confirm-pass"
                    className="mb-1 block text-xs font-semibold text-stone-300"
                  >
                    Nhập lại mật khẩu
                  </label>
                  <div className="relative flex items-center">
                    <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-amber-300/75" />
                    <input
                      id="auth-confirm-pass"
                      type={showPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu"
                      required
                      className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/45 py-2 pl-10 pr-3.5 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none mland:min-h-[38px]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-display"
                    className="mb-1 block text-xs font-semibold text-stone-300"
                  >
                    Tên hiển thị trên bàn (tuỳ chọn)
                  </label>
                  <input
                    id="auth-display"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Để trống sẽ dùng tên đăng nhập"
                    className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none mland:min-h-[38px]"
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5 mland:col-span-2">
                  <span className="text-xs font-semibold text-stone-300">Màu thẻ Avatar</span>
                  <div className="flex items-center gap-2">
                    {AVATAR_CHOICES.map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setAccent(bg)}
                        aria-label="Chọn màu avatar"
                        className={`interactive-btn h-6 w-6 rounded-full border-2 ${
                          accent === bg
                            ? 'scale-110 border-amber-300 shadow'
                            : 'border-white/20 opacity-75'
                        }`}
                        style={{ background: bg }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold mland:col-span-2 ${
                  errorCode === 'ACCOUNT_PENDING'
                    ? 'border-amber-400/55 bg-amber-950/75 text-amber-200'
                    : 'border-rose-400/45 bg-rose-950/75 text-rose-200'
                }`}
              >
                {errorCode === 'ACCOUNT_PENDING' ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                )}
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="interactive-btn flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#f4d47c] via-[#e5be67] to-[#c48f29] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide text-stone-950 shadow-[0_8px_24px_rgba(229,190,103,0.35)] disabled:opacity-50 mland:col-span-2 mland:min-h-[38px]"
            >
              <span>
                {loading
                  ? 'Đang xử lý...'
                  : mode === 'login'
                    ? 'Đăng Nhập & Vào Sảnh'
                    : 'Gửi Đăng Ký'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-3.5 mland:mt-2.5 mland:flex-row mland:pt-2.5">
          {authConfig.allowGuestLogin ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleQuickGuest}
              className="interactive-btn flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 mland:min-h-[34px]"
            >
              <Users className="h-4 w-4" />
              <span>Vào nhanh (Khách)</span>
            </button>
          ) : (
            <div className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full border border-white/10 bg-black/35 px-3 py-1.5 text-[11px] font-semibold text-stone-400 mland:min-h-[34px]">
              <Lock className="h-3.5 w-3.5 text-amber-300/70" />
              <span>Chế độ Khách đang được Admin tắt</span>
            </div>
          )}

          <button
            type="button"
            onClick={onEnterSoloDemo}
            className="interactive-btn flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-stone-300 mland:min-h-[34px]"
          >
            <Bot className="h-3.5 w-3.5 text-amber-300" />
            <span>Chơi thử Offline (Bot)</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
