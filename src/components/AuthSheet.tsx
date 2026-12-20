import React, { useState } from 'react';
import { Loader2, Mail, Lock, User as UserIcon, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  sendPasswordReset,
} from '../lib/firebase';

interface AuthSheetProps {
  open: boolean;
  onClose: () => void;
  onUseLocal: () => void;
  onAuthSuccess: () => void;
}

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('popup-closed-by-user')) return 'Cancelaste el inicio con Google.';
  if (raw.includes('invalid-credential') || raw.includes('wrong-password') || raw.includes('user-not-found')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (raw.includes('email-already-in-use')) {
    return 'Este correo ya está registrado. Inicia sesión en la pestaña "Entrar".';
  }
  if (raw.includes('weak-password')) {
    return 'La contraseña debe tener al menos 6 caracteres.';
  }
  if (raw.includes('invalid-email')) {
    return 'Introduce un correo electrónico válido.';
  }
  if (raw.includes('operation-not-allowed')) {
    return 'El acceso con correo debe activarse en Firebase Console (Authentication → Sign-in method → Correo/Contraseña). Mientras tanto puedes entrar con Google o continuar sin cuenta.';
  }
  if (raw.includes('too-many-requests')) {
    return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
  }
  return 'No se pudo completar la autenticación. Inténtalo de nuevo.';
}

export function AuthSheet({ open, onClose, onUseLocal, onAuthSuccess }: AuthSheetProps) {
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'google' | 'email' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    setBusy('google');
    setError(null);
    setInfo(null);
    try {
      await signInWithGoogle();
      onAuthSuccess();
      onClose();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) {
      setError('Introduce tu correo y contraseña.');
      return;
    }
    setBusy('email');
    try {
      if (tab === 'login') {
        await signInWithEmail(email.trim(), password);
        onAuthSuccess();
        onClose();
      } else {
        if (!name.trim()) {
          setError('Introduce tu nombre o apodo de spotter.');
          setBusy(null);
          return;
        }
        await signUpWithEmail(name.trim(), email.trim(), password);
        setInfo(
          'Cuenta creada. Revisa tu correo para confirmar tu dirección y guardar tu colección en la nube.'
        );
        onAuthSuccess();
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setError('Escribe tu correo arriba para enviarte el enlace de recuperación.');
      return;
    }
    setBusy('reset');
    setError(null);
    setInfo(null);
    try {
      await sendPasswordReset(email.trim());
      setInfo('Te enviamos un enlace para restablecer tu contraseña.');
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#0D0F14] border border-zinc-200 dark:border-zinc-800 shadow-2xl pb-safe"
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>

        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-zinc-100 dark:border-zinc-800/80">
          <div>
            <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-white">
              Entrar en Spotcarz
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Guarda tu garaje, añade amigos y sincroniza tus spots.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Google Sign-In */}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleGoogle()}
            className="w-full h-12 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-sm font-semibold text-zinc-900 dark:text-white flex items-center justify-center gap-2.5 transition-colors active:scale-[0.98]"
          >
            {busy === 'google' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
            )}
            Continuar con Google
          </button>

          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
            <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
            <span>o con tu correo</span>
            <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
          </div>

          {/* Login / Signup Segmented Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'login'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'signup'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {/* Manual Email/Password Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {tab === 'signup' && (
              <div className="relative">
                <UserIcon className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Tu nombre o apodo"
                  maxLength={60}
                  autoComplete="name"
                  className="w-full h-12 pl-10 pr-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
                />
              </div>
            )}

            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="correo@ejemplo.com"
                autoComplete="email"
                className="w-full h-12 pl-10 pr-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
              />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Contraseña (mín. 6 caracteres)"
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                className="w-full h-12 pl-10 pr-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
              />
            </div>

            {tab === 'login' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleReset()}
                  className="text-xs text-zinc-500 hover:text-[#DC2626] transition-colors"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={busy !== null}
              className="w-full h-12 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-60"
            >
              {busy === 'email' && <Loader2 className="w-4 h-4 animate-spin" />}
              {tab === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              onUseLocal();
              onClose();
            }}
            className="w-full h-11 rounded-xl text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
          >
            Continuar sin cuenta por ahora
          </button>
        </div>
      </div>
    </div>
  );
}
