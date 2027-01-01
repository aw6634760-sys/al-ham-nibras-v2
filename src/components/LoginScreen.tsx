import React, {useState} from 'react';
import {Eye, EyeOff, Lock, Mail, ShieldCheck, School, AlertCircle, Loader2} from 'lucide-react';
import {BrandLogo} from '@/src/components/BrandLogo';
import {authenticateAdmin, authenticateTeacher, authenticateWithGoogle} from '@/src/lib/storage';
import type {SessionInfo} from '@/src/types/app';
import {PWAInstallButton} from '@/src/components/PWAInstallButton';
import {LoginBannerAd} from '@/src/components/LoginBannerAd';

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

interface LoginScreenProps {
  onLoginSuccess: (session: SessionInfo) => void;
  bannerMessage?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({onLoginSuccess, bannerMessage}) => {
  const [mode, setMode] = useState<'teacher' | 'admin'>('teacher');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const session = await authenticateWithGoogle();
      onLoginSuccess(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session =
        mode === 'admin'
          ? await authenticateAdmin(email, password)
          : await authenticateTeacher(email, password);
      onLoginSuccess(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col">
      {/* Static 300x250 Banner Ad (very top of LoginScreen only) */}
      <div className="w-full px-4 pt-3 pb-2 flex justify-center bg-white">
        <LoginBannerAd
          id="login-banner-ad-top"
          adKey="bde6eb1a62c57c4b1a6527b86936607a"
          width={300}
          height={250}
        />
      </div>

      {/* Subtle top credit bar */}
      <div className="w-full border-b border-emerald-100 bg-white py-1.5 px-4 text-center">
        <span className="text-[11px] font-medium tracking-wide text-emerald-800/85">
          Published by Hammad Saleem
        </span>
      </div>

      {/* Main centered dual-login layout */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md">
          {/* Brand identity header */}
          <div className="flex flex-col items-center text-center mb-6">
            <div className="mb-3 rounded-2xl border border-emerald-100 bg-white p-3 shadow-sm">
              <BrandLogo size={54} />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Al-Ham Nibras</h1>
            <p className="mt-1 text-sm text-slate-500">
              Fast paper scanning, automatic student grouping &amp; offline results
            </p>
            <div className="mt-3">
              <PWAInstallButton />
            </div>
          </div>

          {bannerMessage && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{bannerMessage}</span>
            </div>
          )}

          {/* Dual login tabs card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 mb-5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'teacher'}
                onClick={() => {
                  setMode('teacher');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 px-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[42px] ${
                  mode === 'teacher'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <School className="h-4 w-4 shrink-0" />
                <span>School / Teacher</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'admin'}
                onClick={() => {
                  setMode('admin');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 px-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[42px] ${
                  mode === 'admin'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Super Admin</span>
              </button>
            </div>

            <div className="mb-4">
              <h2 className="text-base font-bold text-slate-900">
                {mode === 'teacher' ? 'School / Teacher Sign In' : 'Super Admin Sign In'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {mode === 'teacher'
                  ? 'Access your isolated question papers, scanner, and saved student results.'
                  : 'Manage school & teacher accounts, expiry dates, and checked paper totals.'}
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {mode === 'teacher' ? 'Email or Username' : 'Admin Email'}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="text"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={mode === 'teacher' ? 'teacher@school.edu' : 'Enter admin email'}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 cursor-pointer min-h-[46px]"
              >
                {loading
                  ? 'Signing in...'
                  : mode === 'teacher'
                  ? 'Sign In as School / Teacher'
                  : 'Sign In as Super Admin'}
              </button>
            </form>

            {/* Instant Google Sign-In — ONLY on School / Teacher tab */}
            {mode === 'teacher' && (
              <>
                <div className="mt-4">
                  <div className="relative flex items-center py-2">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="mx-3 shrink text-[11px] font-medium text-slate-400 uppercase tracking-wide">
                      or
                    </span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>
                  <button
                    type="button"
                    disabled={googleLoading || loading}
                    onClick={() => void handleGoogleSignIn()}
                    className="mt-2 w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white py-2.5 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer min-h-[46px]"
                  >
                    {googleLoading ? <Loader2 className="h-4 w-4 animate-spin text-emerald-600" /> : <GoogleMark />}
                    <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
                  </button>
                </div>

                <p className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
                  Sign in instantly with Google — no approval required. Every account gets 100% isolated private data.
                </p>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Static 320x50 Banner Ad (bottom of LoginScreen only) */}
      <footer className="w-full px-4 pb-5 pt-2 flex justify-center">
        <LoginBannerAd
          id="login-banner-ad-bottom"
          adKey="357cb0e7bfd065d7b7ee9178cac6a25e"
          width={320}
          height={50}
        />
      </footer>
    </div>
  );
};
