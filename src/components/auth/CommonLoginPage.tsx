import React, { useState, useEffect } from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  KeyRound,
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSInput, DSCard } from '../design-system';

interface CommonLoginPageProps {
  initialForgotView?: boolean;
}

export const CommonLoginPage: React.FC<CommonLoginPageProps> = ({
  initialForgotView = false,
}) => {
  const { navigate } = useRouter();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isForgotView, setIsForgotView] = useState(initialForgotView);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [forgotMessage, setForgotMessage] = useState('');
  const [forgotResetUrl, setForgotResetUrl] = useState('');

  useEffect(() => {
    setIsForgotView(initialForgotView);
  }, [initialForgotView]);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setForgotMessage('');
    setForgotResetUrl('');

    const target = forgotIdentifier.trim();
    if (!target) {
      setErrorMessage('Please enter your registered email address or username.');
      return;
    }

    setIsSendingReset(true);
    try {
      const res = await fetch(apiUrl('/api/auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: target }),
      });
      if (!res.ok) {
        throw await extractApiError(res, 'Unable to process password reset request.');
      }
      const data = await res.json().catch(() => ({}));
      setForgotMessage(
        data.message ||
          'If an account exists with this email or username, a password reset link has been generated.'
      );
      if (data.reset_url) {
        setForgotResetUrl(data.reset_url);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to process password reset request.');
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleUnifiedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsLoading(true);

    try {
      // Single unified authentication endpoint returning user profile and roles (rate-limited once per attempt)
      const authResponse = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });

      if (!authResponse.ok) {
        throw await extractApiError(authResponse, 'Invalid email or password.');
      }

      const authData = await authResponse.json().catch(() => ({}));

      if (!authData.success || !authData.user) {
        throw new Error(authData.detail || 'Invalid email or password.');
      }

      const roles: string[] = (authData.user.roles || []).map((r: any) => r.role_id);
      const token = authData.token;
      const fullName =
        `${authData.user.first_name || ''} ${authData.user.last_name || ''}`.trim() ||
        authData.user.email ||
        'Staff User';
      const normalizedUser = {
        ...authData.user,
        name: authData.user.name || fullName,
      };

      // Clear any previous role sessions in this browser before storing the newly authenticated role
      for (const k of ['canto_developer_session', 'canto_hospital_admin_session', 'canto_doctor_session', 'canto_patient_session']) {
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
      }

      if (roles.includes('super_admin')) {
        sessionStorage.setItem(
          'canto_developer_session',
          JSON.stringify({
            token,
            user: normalizedUser,
            role: 'super_admin',
            loginTime: new Date().toISOString(),
          })
        );
        showToast({
          type: 'success',
          title: 'Platform Command Access',
          message: `Welcome, ${normalizedUser.name}. Opening Command Center...`,
        });
        navigate('/admin');
        return;
      }

      if (roles.includes('hospital_admin')) {
        const firstHospRole = (authData.user.roles || []).find((r: any) => r.role_id === 'hospital_admin');
        const hospSlug = firstHospRole?.hospital_slug || authData.hospital?.slug || '';
        const sessionData = {
          token,
          user: {
            id: authData.user.id,
            name: fullName,
            email: authData.user.email,
          },
          hospital: {
            id: firstHospRole?.hospital_id || '',
            slug: hospSlug || undefined,
            name: 'Hospital Administration',
          },
          role: 'hospital_admin',
          permissions: [],
        };
        sessionStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
        localStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
        showToast({
          type: 'success',
          title: 'Hospital Admin Verified',
          message: `Welcome, ${fullName}. Opening hospital workspace...`,
        });
        navigate(hospSlug ? `/admin/hospital/${encodeURIComponent(hospSlug)}` : '/admin');
        return;
      }

      if (roles.includes('doctor')) {
        sessionStorage.setItem(
          'canto_doctor_session',
          JSON.stringify({
            token,
            user: normalizedUser,
          })
        );
        showToast({
          type: 'success',
          title: 'Clinician Verified',
          message: `Welcome, Dr. ${fullName}. Opening clinical consultation workspace...`,
        });
        navigate('/admin');
        return;
      }

      navigate('/');
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to sign in. Please verify your email and password.');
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
                  Sign in
                </h1>
                <p className="text-sm text-ink-body mt-1">
                  Enter your staff or clinician credentials to continue.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-start gap-2.5 text-sm text-status-dangerInk font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-snug">{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleUnifiedSubmit} className="space-y-3.5">
                <DSInput
                  id="login-email"
                  name="username"
                  label="Email or Username"
                  type="text"
                  required
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="name@hospital.org or username"
                  leftIcon={<Mail className="w-5 h-5" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="login-password"
                      className="text-base font-semibold text-ink leading-snug"
                    >
                      Password
                      <span className="text-accent ml-1 font-bold" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage('');
                        setForgotMessage('');
                        setForgotResetUrl('');
                        setForgotIdentifier(email);
                        setIsForgotView(true);
                      }}
                      className="text-sm font-semibold text-accent hover:text-accent-hover hover:underline min-h-[36px] px-1 -my-1 inline-flex items-center"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <DSInput
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    enterKeyHint="done"
                    placeholder="Enter your password"
                    leftIcon={<Lock className="w-5 h-5" />}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
                </div>

                <div className="pt-1">
                  <DSButton
                    type="submit"
                    variant="primary"
                    size="md"
                    fullWidth
                    isLoading={isLoading}
                    icon={<LogIn className="w-5 h-5" />}
                  >
                    {isLoading ? 'Signing in...' : 'Sign In'}
                  </DSButton>
                </div>
              </form>

              <p className="mt-4 pt-3.5 border-t border-ink-divider text-sm text-ink-body text-center leading-snug">
                New staff? Use the 24-hour setup link from your administrator.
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
                  Enter your registered email address or username to generate a 24-hour password reset link.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-start gap-2.5 text-sm text-status-dangerInk font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-snug">{errorMessage}</span>
                </div>
              )}

              {forgotMessage ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-status-successBg border border-status-successBorder text-sm text-status-successInk flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-status-successInk shrink-0 mt-0.5" />
                    <span>{forgotMessage}</span>
                  </div>

                  {forgotResetUrl && (
                    <div className="p-3 rounded-xl bg-white border border-ink-divider space-y-2.5">
                      <p className="text-xs font-semibold text-ink">Password Reset Link (valid 24 hours):</p>
                      <div className="flex items-center gap-2">
                        <DSButton
                          type="button"
                          variant="primary"
                          size="sm"
                          fullWidth
                          icon={<KeyRound className="w-4 h-4" />}
                          onClick={() => navigate(forgotResetUrl)}
                        >
                          Reset Password Now
                        </DSButton>
                        <button
                          type="button"
                          onClick={() => {
                            const full = `${window.location.origin}${forgotResetUrl}`;
                            navigator.clipboard.writeText(full);
                            showToast({ type: 'success', title: 'Copied', message: full });
                          }}
                          className="px-3 py-2 rounded-xl border border-ink-divider bg-white hover:bg-canvas text-xs font-semibold text-ink inline-flex items-center gap-1 shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                  <DSInput
                    id="forgot-email"
                    label="Email or Username"
                    type="text"
                    required
                    placeholder="name@hospital.org or username"
                    leftIcon={<Mail className="w-5 h-5" />}
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                  />
                  <DSButton
                    type="submit"
                    variant="primary"
                    size="md"
                    fullWidth
                    isLoading={isSendingReset}
                    icon={<KeyRound className="w-4 h-4" />}
                  >
                    {isSendingReset ? 'Generating link...' : 'Send Reset Link'}
                  </DSButton>
                </form>
              )}

              <DSButton
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                icon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => {
                  setErrorMessage('');
                  setIsForgotView(false);
                }}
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
