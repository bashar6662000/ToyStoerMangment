import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, LogIn, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { GENERATED_ASSETS } from '../lib/formatters';
import { PWAInstallButton } from './PWAControls';

export function LoginView() {
  const {
    adminUsername,
    needsAdminSetup,
    authNeedsConsoleSetup,
    login,
    setupAdmin,
    recoverWithGoogle,
    authError,
    clearAuthError,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const authConsoleUrl = 'https://console.firebase.google.com/project/named-ticket-lxq1s/authentication/providers';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recovering, setRecovering] = useState(false);

  const displayedError = localError || authError;

  const handleSubmitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    if (!username.trim() || !password) {
      setLocalError('يرجى إدخال اسم المستخدم وكلمة المرور.');
      return;
    }
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();
    if (password.length < 6) {
      setLocalError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setSubmitting(true);
    try {
      await setupAdmin(password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverWithGoogle = async () => {
    setLocalError(null);
    clearAuthError();
    setRecovering(true);
    try {
      await recoverWithGoogle();
    } finally {
      setRecovering(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-8 bg-[#F6F8FA] dark:bg-[#0B1120]">
      {/* Centered Auth card */}
      <div className="w-full max-w-lg rounded-2xl flex flex-col justify-between p-6 sm:p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={GENERATED_ASSETS.logoMark}
              alt="Candy Zone"
              referrerPolicy="no-referrer"
              className="h-12 w-auto max-w-[160px] object-contain"
            />
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="تبديل المظهر"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="my-auto py-10 max-w-md w-full mx-auto">
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            {needsAdminSetup
              ? 'إعداد المدير الأساسي لأول مرة'
              : 'نظام إدارة محل الألعاب والشراكة المالية'}
          </p>
          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
            {needsAdminSetup
              ? `تفعيل حساب المدير (${adminUsername})`
              : 'تسجيل الدخول إلى النظام'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {needsAdminSetup
              ? 'قم بتعيين كلمة المرور الخاصة بحساب المدير الأساسي للبدء. من خلال هذا الحساب يمكنك إضافة وإدارة جميع الحسابات الأخرى.'
              : 'أدخل اسم المستخدم وكلمة المرور للوصول إلى نقطة البيع، المخزون، توزيع الأرباح، والتقارير.'}
          </p>

          {needsAdminSetup ? (
            <form onSubmit={(e) => void handleSubmitSetup(e)} className="mt-7 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  اسم مستخدم المدير الأساسي
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={adminUsername}
                    readOnly
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 ps-10 pe-3 py-2.5 text-sm font-mono text-slate-700 dark:text-slate-200 cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-password"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  كلمة المرور الجديدة (6 أحرف على الأقل)
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="setup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="أدخل كلمة مرور قوية"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-10 pe-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute end-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-confirm"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  تأكيد كلمة المرور
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="أعد إدخال كلمة المرور"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-10 pe-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                تفعيل حساب المدير والدخول
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSubmitLogin(e)} className="mt-7 space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  اسم المستخدم
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="أدخل اسم المستخدم"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-10 pe-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  كلمة المرور
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="أدخل كلمة المرور"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-10 pe-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute end-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || recovering}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                دخول
              </button>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={recovering || submitting}
                  onClick={() => void handleRecoverWithGoogle()}
                  className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {recovering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />}
                  حذفت حساب المدير؟ استعادة عبر Google (المالك)
                </button>
              </div>
            </form>
          )}

          {displayedError && (
            <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
              <p>{displayedError}</p>
              {authNeedsConsoleSetup && (
                <a
                  href={authConsoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block underline font-semibold text-red-800 dark:text-red-200"
                >
                  فتح إعدادات تسجيل الدخول في Firebase Console
                </a>
              )}
            </div>
          )}

          <div className="mt-5">
            <PWAInstallButton />
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-500">
          إضافة الحسابات الجديدة وتعديل الصلاحيات متاحة من صفحة الإعدادات عبر حساب المدير فقط.
        </p>
      </div>
    </div>
  );
}
