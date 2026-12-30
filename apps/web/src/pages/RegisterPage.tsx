import { zodResolver } from '@hookform/resolvers/zod';
import { CURRENCY_CONFIG, RegisterSchema, type RegisterInput } from '@finmanager/shared';
import { motion } from 'framer-motion';
import { Lock, Mail, User, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useAuth } from '../contexts/useAuth';
import { ApiError } from '../lib/apiClient';

export function RegisterPage() {
  const { user, register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(RegisterSchema),
    defaultValues: {
      email: '',
      password: '',
      name: '',
      defaultCurrency: 'INR' as const,
    },
  });

  if (user) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (data: RegisterInput) => {
    setServerError(null);
    try {
      await registerAccount(data);
      toast.success('Account created');
      navigate('/', { replace: true });
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Unable to register. Please try again.';
      setServerError(msg);
    }
  };

  return (
    <div className="fm-page-gutter relative flex min-h-dvh flex-col justify-center bg-canvas py-[calc(3rem+env(safe-area-inset-top,0px))] text-foreground">
      <div className="fixed right-[calc(1rem+env(safe-area-inset-right,0px))] top-[calc(1rem+env(safe-area-inset-top,0px))] z-20">
        <ThemeToggle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
        className="fm-card relative z-10 mx-auto w-full max-w-md p-6 sm:p-7"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white dark:bg-indigo-500">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Create your account</h1>
            <p className="text-xs text-muted">Start tracking your money offline-first</p>
          </div>
        </div>

        <div className="mt-6">
          <GoogleSignInButton label="Sign up with Google" />
        </div>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-subtle" />
          <span className="text-xs text-muted">or with email</span>
          <div className="h-px flex-1 bg-subtle" />
        </div>

        {serverError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="register-name" className="block text-xs font-medium text-muted">
              Name
            </label>
            <div className="relative mt-1.5">
              <User
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="register-name"
                type="text"
                autoComplete="name"
                {...register('name')}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-subtle bg-surface/60 py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
            {errors.name && <p className="mt-1 text-xs text-rose-400">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="register-email" className="block text-xs font-medium text-muted">
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="register-email"
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-subtle bg-surface/60 py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
            {errors.email && (
              <p className="mt-1 text-xs text-rose-400">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="register-password" className="block text-xs font-medium text-muted">
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="register-password"
                type="password"
                autoComplete="new-password"
                {...register('password')}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-subtle bg-surface/60 py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-rose-400">{errors.password.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="register-currency" className="block text-xs font-medium text-muted">
              Default Currency
            </label>
            <select
              id="register-currency"
              {...register('defaultCurrency')}
              className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2.5 text-sm text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
            >
              {Object.values(CURRENCY_CONFIG).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2.5 text-sm font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            {isSubmitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-indigo-400 hover:underline">
            Sign in
          </Link>
        </p>
      </motion.div>
    </div>
  );
}
