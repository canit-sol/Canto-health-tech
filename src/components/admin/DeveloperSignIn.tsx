import React, { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff, AlertCircle, Mail, Lock } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSInput, DSCard } from '../design-system';

interface DeveloperSignInProps {
  targetDestination?: string;
  initialError?: string;
  onSuccess?: (token: string, user: any) => void;
}

/**
 * Unlisted Platform Super Admin Sign-In (/developer/login)
 * Intentionally unlinked from /login; includes noindex, nofollow.
 */
export const DeveloperSignIn: React.FC<DeveloperSignInProps> = ({
  targetDestination,
  initialError,
  onSuccess,
}) => {
  const { navigate, search } = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(initialError || '');

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Sign in | CANTO Platform Admin';

    let metaRobots = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    let createdMeta = false;
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.name = 'robots';
      metaRobots.content = 'noindex, nofollow';
      document.head.appendChild(metaRobots);
      createdMeta = true;
    } else {
      metaRobots.content = 'noindex, nofollow';
    }

    const params = new URLSearchParams(search);
    if (params.get('expired') === 'true') {
      setErrorMessage('Your session expired. Please sign in again.');
    }

    emailInputRef.current?.focus();

    return () => {
      document.title = prevTitle;
      if (createdMeta && metaRobots?.parentNode) {
        metaRobots.parentNode.removeChild(metaRobots);
      }
    };
  }, [search]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const caps = e.getModifierState && e.getModifierState('CapsLock');
    setIsCapsLockOn(Boolean(caps));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      if (!cleanEmail) {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail.toLowerCase(),
          password: password,
        }),
      });

      if (!response.ok) {
        const apiErr = await extractApiError(response, 'Incorrect credentials. Please try again.');
        setPassword('');
        passwordInputRef.current?.focus();
        setErrorMessage(apiErr.message);
        return;
      }

      const data = await response.json().catch(() => ({}));

      if (!data.success || !data.user) {
        setPassword('');
        passwordInputRef.current?.focus();
        setErrorMessage(data.detail || 'Incorrect credentials. Please try again.');
        return;
      }

      const roles: string[] = (data.user.roles || []).map((r: any) => r.role_id);
      if (!roles.includes('super_admin')) {
        setPassword('');
        passwordInputRef.current?.focus();
        setErrorMessage('Access denied: Developer platform administrator privileges required.');
        return;
      }

      const fullName =
        `${data.user.first_name || ''} ${data.user.last_name || ''}`.trim() ||
        data.user.email ||
        'Super Admin';
      const normalizedUser = {
        ...data.user,
        name: data.user.name || fullName,
      };

      const sessionObj = {
        token: data.token,
        user: normalizedUser,
        role: 'super_admin',
        loginTime: new Date().toISOString(),
      };
      sessionStorage.setItem('canto_developer_session', JSON.stringify(sessionObj));

      if (onSuccess) {
        onSuccess(data.token, normalizedUser);
      } else {
        const destination =
          targetDestination || sessionStorage.getItem('canto_developer_target') || '/developer/admin';
        sessionStorage.removeItem('canto_developer_target');
        navigate(destination);
      }
    } catch {
      setPassword('');
      passwordInputRef.current?.focus();
      setErrorMessage('Unable to connect to authentication server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
      <div className="w-full max-w-[420px]">
        <DSCard surface="white" padding="none" className="p-5 sm:p-7">
          <div className="mb-5">
            <img
              src="/CANTO.png"
              alt="CANTO Health Tech"
              className="h-7 w-auto object-contain mb-3"
            />
            <h1 className="text-ds-h2 text-ink leading-tight">
              Platform Admin Sign in
            </h1>
            <p className="text-sm text-ink-body mt-1">
              Authorized platform administrators only.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              aria-live="polite"
              className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl text-status-dangerInk text-sm flex flex-col gap-1.5 font-medium"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
              {errorMessage.includes('Developer platform administrator privileges required') && (
                <button
                  type="button"
                  onClick={() => navigate('/hospital-admin/login')}
                  className="text-left font-semibold text-accent underline"
                >
                  Go to Hospital Admin Login &rarr;
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <DSInput
              id="dev-email"
              ref={emailInputRef}
              name="username"
              label="Email"
              type="email"
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              required
              placeholder="name@domain.com"
              leftIcon={<Mail className="w-5 h-5" />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
              <DSInput
                id="dev-password"
                ref={passwordInputRef}
                name="password"
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                placeholder="Enter your password"
                leftIcon={<Lock className="w-5 h-5" />}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleKeyDown}
                onKeyUp={handleKeyDown}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-ink-muted hover:text-ink rounded-lg transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>
                }
              />

              {isCapsLockOn && (
                <p className="text-sm text-status-warningInk mt-0.5 flex items-center gap-1.5 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Caps Lock is on</span>
                </p>
              )}
            </div>

            <div className="pt-1">
              <DSButton
                type="submit"
                variant="primary"
                size="md"
                fullWidth
                isLoading={isLoading}
              >
                {isLoading ? 'Signing in...' : 'Sign In'}
              </DSButton>
            </div>
          </form>
        </DSCard>
      </div>
    </main>
  );
};
