'use client';

import { useState } from 'react';
import NewsletterCheckbox from '@/components/newsletter/NewsletterCheckbox';
import CodeSignIn from './CodeSignIn';
import Honeypot from '@/components/bot-protection/Honeypot';
import { TURNSTILE_WAIT_MESSAGE, useTurnstile } from '@/components/bot-protection/useTurnstile';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { User, Mail, Lock, Eye, EyeOff, Loader2, Check, X } from 'lucide-react';

interface PasswordRequirement {
  label: string;
  test: (password: string) => boolean;
}

const passwordRequirements: PasswordRequirement[] = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'One uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'One lowercase letter', test: (p) => /[a-z]/.test(p) },
  { label: 'One number', test: (p) => /[0-9]/.test(p) },
];

export default function RegisterForm() {

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Unticked: creating an account is not a reason to be emailed (PECR consent).
  const [newsletter, setNewsletter] = useState(false);
  // Set once the account exists: the form becomes the emailed-code step.
  const [registered, setRegistered] = useState<{ email: string; password: string } | null>(null);
  const [companyWebsite, setCompanyWebsite] = useState('');
  const turnstile = useTurnstile('register');
  // The newsletter box sends a confirmation email: say so once the account exists.
  const [newsletterRequested, setNewsletterRequested] = useState(false);

  const allRequirementsMet = passwordRequirements.every((req) =>
    req.test(password)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setFormError(null);

    if (!allRequirementsMet) {
      setFormError('Please meet all password requirements');
      setIsLoading(false);
      return;
    }

    const turnstileToken = await turnstile.getToken();
    if (turnstile.enabled && !turnstileToken) {
      setFormError(TURNSTILE_WAIT_MESSAGE);
      setIsLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, newsletter, companyWebsite, turnstileToken }),
      });
      turnstile.reset();

      const data = await response.json();

      if (!response.ok) {
        setFormError(data.error || 'Registration failed');
        setIsLoading(false);
        return;
      }

      // The password can't sign in until the address is proved: ask for the emailed code.
      setNewsletterRequested(newsletter);
      setRegistered({ email, password });
    } catch {
      turnstile.reset();
      setFormError('Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = () => {
    signIn('google', { callbackUrl: '/' });
  };

  if (registered) {
    return (
      <div className="w-full max-w-md mx-auto">
        <div className="bg-surface rounded-2xl shadow-xl border border-border p-8">
          <h1 className="text-2xl font-display font-bold text-foreground text-center mb-6">Confirm your email</h1>
          {newsletterRequested && (
            <p className="text-sm text-secondary mb-4">
              Newsletter: check your inbox to confirm your subscription. We&apos;ve sent a separate email with a link to click.
            </p>
          )}
          <CodeSignIn callbackUrl="/" registered={registered} />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="bg-surface rounded-2xl shadow-xl border border-border p-8">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-display font-bold text-foreground">
            Create an account
          </h1>
          <p className="text-secondary mt-2">
            Join Film My Run to access all features
          </p>
        </div>

        {formError && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-600 dark:text-red-400 text-sm">
            {formError}
          </div>
        )}

        {/* Google Sign Up */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isLoading}
          className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-surface border border-border rounded-lg text-secondary font-medium hover:bg-surface-secondary transition-colors disabled:opacity-50"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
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
          Continue with Google
        </button>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="px-4 bg-surface text-muted">
              or sign up with email
            </span>
          </div>
        </div>

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="space-y-4 relative">
          <Honeypot value={companyWebsite} onChange={setCompanyWebsite} />
          <div>
            <label
              htmlFor="name"
              className="block text-sm font-medium text-secondary mb-1.5"
            >
              Name
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                required
                minLength={2}
                className="input w-full pl-10 py-3"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-secondary mb-1.5"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                required
                className="input w-full pl-10 py-3"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-secondary mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                required
                className="input w-full pl-10 pr-12 py-3"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="w-5 h-5" />
                ) : (
                  <Eye className="w-5 h-5" />
                )}
              </button>
            </div>

            {/* Password Requirements */}
            {password && (
              <div className="mt-3 space-y-1.5">
                {passwordRequirements.map((req) => {
                  const met = req.test(password);
                  return (
                    <div
                      key={req.label}
                      className={`flex items-center gap-2 text-xs ${
                        met
                          ? 'text-green-600 dark:text-green-400'
                          : 'text-muted'
                      }`}
                    >
                      {met ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                      {req.label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <NewsletterCheckbox className="mt-5" checked={newsletter} onChange={setNewsletter} label="Send me the Film My Run newsletter" />

          {turnstile.widget}

          <button
            type="submit"
            disabled={isLoading || !allRequirementsMet}
            className="btn-primary w-full py-3 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-6"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Creating account...
              </>
            ) : (
              'Create account'
            )}
          </button>
        </form>

        <p className="text-sm text-muted mt-4 text-center">Or skip the password: <Link href="/login" className="text-brand hover:underline">sign in with an emailed code</Link>.</p>

        <p className="mt-6 text-center text-sm text-secondary">
          Already have an account?{' '}
          <Link
            href="/login"
            className="text-brand hover:text-brand-hover font-medium"
          >
            Sign in
          </Link>
        </p>

        <p className="mt-4 text-center text-xs text-muted">
          By creating an account, you agree to our{' '}
          <Link href="/terms" className="underline hover:text-brand">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="underline hover:text-brand">
            Privacy Policy
          </Link>
        </p>
      </div>
    </div>
  );
}
