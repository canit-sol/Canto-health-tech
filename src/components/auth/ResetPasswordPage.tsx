import React, { useEffect, useState } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  KeyRound,
  Send,
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSCard, DSInput } from '../design-system';

export const ResetPasswordPage: React.FC = () => {
  const { queryParams, navigate } = useRouter();
  const { showToast } = useToast();

  const initialToken = queryParams.get('token') || '';
  const [token, setToken] = useState(initialToken);
  const [hasInitialToken] = useState(() => Boolean(initialToken));

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('token=')) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [canRequestNewLink, setCanRequestNewLink] = useState(false);
  const [requestEmail, setRequestEmail] = useState('');
  const [requestSending, setRequestSending] = useState(false);
  const [requestDoneMsg, setRequestDoneMsg] = useState('');
  const [isDone, setIsDone] = useState(false);
  const [targetRedirect, setTargetRedirect] = useState('/login');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setCanRequestNewLink(false);

    if (!token.trim()) {
      setErrorMessage('A valid password setup token is required.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/auth/set-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token.trim(),
          new_password: newPassword,
        }),
      });
      if (!res.ok) {
        throw await extractApiError(
          res,
          'Unable to set password. The link may be expired or already used.'
        );
      }

      const data = await res.json().catch(() => ({}));
      const redirectTo = data.redirect_path || '/login';
      setTargetRedirect(redirectTo);

      // Persist authenticated session matching CommonLoginPage storage keys
      if (data.token && data.user && typeof window !== 'undefined') {
        const roles: string[] = (data.user.roles || []).map((r: any) => r.role_id);
        const fullName =
          `${data.user.first_name || ''} ${data.user.last_name || ''}`.trim() ||
          data.user.name ||
          data.user.email ||
          'Staff User';

        if (data.first_login_welcome) {
          sessionStorage.setItem('canto_first_login_welcome', '1');
        }

        if (roles.includes('super_admin')) {
          sessionStorage.setItem(
            'canto_developer_session',
            JSON.stringify({
              token: data.token,
              user: { ...data.user, name: fullName },
              role: 'super_admin',
              loginTime: new Date().toISOString(),
            })
          );
        } else if (roles.includes('hospital_admin')) {
          const haRole = (data.user.roles || []).find((r: any) => r.role_id === 'hospital_admin');
          const sessionData = {
            token: data.token,
            user: {
              id: data.user.id,
              name: fullName,
              email: data.user.email,
            },
            hospital: {
              id: haRole?.hospital_id || data.hospital?.id || '',
              slug: haRole?.hospital_slug || data.hospital?.slug || undefined,
              name: data.hospital?.name || 'Hospital Administration',
            },
            role: 'hospital_admin',
            permissions: [],
          };
          sessionStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
          localStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
        } else if (roles.includes('doctor')) {
          sessionStorage.setItem(
            'canto_doctor_session',
            JSON.stringify({
              token: data.token,
              user: { ...data.user, name: fullName },
            })
          );
        }
      }

      setIsDone(true);
      showToast({
        type: 'success',
        title: 'Password Configured',
        message: data.token
          ? 'Your password is set. Opening your workspace...'
          : 'Your password has been updated. You can now sign in.',
      });

      if (data.token && redirectTo && redirectTo !== '/login') {
        setTimeout(() => {
          navigate(redirectTo);
        }, 350);
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to set password.';
      setErrorMessage(msg);
      if (/expired|already been used|invalid/i.test(msg)) {
        setCanRequestNewLink(true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestNewLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestEmail.trim()) return;
    setRequestSending(true);
    setRequestDoneMsg('');
    try {
      const res = await fetch(apiUrl('/api/auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: requestEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      setRequestDoneMsg(
        data.message || 'If an account exists with this email, a fresh link has been sent.'
      );
    } catch (err: any) {
      setRequestDoneMsg(err?.message || 'Unable to request a new link right now.');
    } finally {
      setRequestSending(false);
    }
  };

  return (
    <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
      <div className="w-full max-w-[430px]">
        <DSCard surface="white" padding="none" className="p-5 sm:p-7">
          <div className="mb-5">
            <img
              src="/CANTO.png"
              alt="CANTO Health Tech"
              className="h-7 w-auto object-contain mb-3"
            />
            <h1 className="text-ds-h2 text-ink leading-tight">
              {isDone ? 'Password configured' : 'Set your password'}
            </h1>
            <p className="text-sm text-ink-body mt-1">
              {isDone
                ? 'Your account password has been saved securely.'
                : 'Choose a strong password with at least 8 characters.'}
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl space-y-2 text-sm text-status-dangerInk font-medium"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
              {canRequestNewLink && (
                <form onSubmit={handleRequestNewLink} className="pt-2 border-t border-status-dangerBorder/60 space-y-2">
                  <p className="text-xs font-semibold text-ink">
                    Request a new link:
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      required
                      value={requestEmail}
                      onChange={(e) => setRequestEmail(e.target.value)}
                      placeholder="Enter your account email"
                      className="flex-1 min-w-0 px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink font-normal"
                    />
                    <DSButton
                      type="submit"
                      variant="primary"
                      size="sm"
                      isLoading={requestSending}
                      icon={<Send className="w-3.5 h-3.5" />}
                    >
                      Send
                    </DSButton>
                  </div>
                  {requestDoneMsg && (
                    <p className="text-xs text-ink-body font-normal">{requestDoneMsg}</p>
                  )}
                </form>
              )}
            </div>
          )}

          {isDone ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-status-successBg border border-status-successBorder text-sm text-status-successInk flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-status-successInk shrink-0 mt-0.5" />
                <span>Redirecting to your workspace...</span>
              </div>
              <DSButton
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={() => navigate(targetRedirect)}
              >
                Open Dashboard
              </DSButton>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!hasInitialToken && (
                <DSInput
                  id="reset-token"
                  label="Setup / Reset Token"
                  type="text"
                  required
                  placeholder="Paste your setup or reset token"
                  leftIcon={<KeyRound className="w-4 h-4" />}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              )}

              <DSInput
                id="reset-new-password"
                label="New Password *"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="At least 8 characters"
                leftIcon={<Lock className="w-4 h-4" />}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-ink-muted hover:text-ink rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />

              <DSInput
                id="reset-confirm-password"
                label="Confirm New Password *"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                leftIcon={<Lock className="w-4 h-4" />}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />

              <div className="pt-1 space-y-2.5">
                <DSButton
                  type="submit"
                  variant="primary"
                  size="md"
                  fullWidth
                  isLoading={isSubmitting}
                >
                  {isSubmitting ? 'Saving Password...' : 'Set Password & Continue'}
                </DSButton>

                <DSButton
                  type="button"
                  variant="secondary"
                  size="md"
                  fullWidth
                  icon={<ArrowLeft className="w-4 h-4" />}
                  onClick={() => navigate('/login')}
                >
                  Back to Sign in
                </DSButton>
              </div>
            </form>
          )}
        </DSCard>
      </div>
    </main>
  );
};
