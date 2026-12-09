import React, { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff, AlertCircle, ArrowLeft, Mail, Lock } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { HospitalAdminSession } from '../../types/database';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSInput, DSCard } from '../design-system';

export const HospitalAdminLogin: React.FC = () => {
  const { navigate, search } = useRouter();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isForgotView, setIsForgotView] = useState(false);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Sign in | CANTO Hospital Admin';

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
      const response = await fetch(apiUrl('/api/catalyst/hospital-admin/login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: cleanEmail,
          password: password,
        }),
      });

      if (!response.ok) {
        const apiErr = await extractApiError(response, 'Invalid email or password.');
        setPassword('');
        passwordInputRef.current?.focus();
        setErrorMessage(apiErr.message);
        return;
      }

      const data = await response.json().catch(() => ({}));

      const sessionData: HospitalAdminSession = {
        token: data.token,
        user: data.user,
        hospital: data.hospital,
        role: data.role,
        branch_id: data.branch_id,
        permissions: data.permissions || [],
      };

      sessionStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
      localStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));

      showToast({
        type: 'success',
        title: 'Authentication Successful',
        message: `Welcome, ${data.user.name}. Opening ${data.hospital.name} administration workspace.`,
      });

      navigate('/hospital-admin/dashboard');
    } catch (err: any) {
      setPassword('');
      passwordInputRef.current?.focus();
      setErrorMessage(err.message || 'Unable to connect to authentication server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
      <div className="w-full max-w-[420px]">
        <DSCard surface="white" padding="none" className="p-5 sm:p-7">
          {!isForgotView ? (
            <>
              <div className="mb-5">
                <img
                  src="/CANTO.png"
                  alt="CANTO Health Tech"
                  className="h-7 w-auto object-contain mb-3"
                />
                <h1 className="text-ds-h2 text-ink leading-tight">
                  Hospital Admin Sign in
                </h1>
                <p className="text-sm text-ink-body mt-1">
                  Sign in with your hospital administrator account.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl text-status-dangerInk text-sm flex items-start gap-2.5 font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-snug">{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <DSInput
                  id="hosp-email"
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
                  placeholder="name@hospital.org"
                  leftIcon={<Mail className="w-5 h-5" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="hosp-password" className="text-base font-semibold text-ink leading-snug">
                      Password
                      <span className="text-accent ml-1 font-bold" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage('');
                        setIsForgotView(true);
                      }}
                      className="text-sm font-semibold text-accent hover:text-accent-hover hover:underline min-h-[36px] px-1 -my-1 inline-flex items-center"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <DSInput
                    id="hosp-password"
                    ref={passwordInputRef}
                    name="password"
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

              <p className="mt-4 pt-3.5 border-t border-ink-divider text-sm text-ink-body text-center leading-snug">
                New hospital admin? Use the 24-hour setup link from your administrator.
              </p>
            </>
          ) : (
            <div className="space-y-4">
              <div>
                <img
                  src="/CANTO.png"
                  alt="CANTO Health Tech"
                  className="h-7 w-auto object-contain mb-3"
                />
                <h1 className="text-ds-h2 text-ink leading-tight">
                  Reset password
                </h1>
                <p className="text-sm text-ink-body mt-1 leading-relaxed">
                  Hospital administrator passwords can be reset by your organization&apos;s primary administrator or platform support.
                </p>
              </div>

              <DSButton
                type="button"
                variant="primary"
                size="md"
                fullWidth
                icon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => setIsForgotView(false)}
              >
                Back to Sign in
              </DSButton>
            </div>
          )}
        </DSCard>
      </div>
    </main>
  );
};
