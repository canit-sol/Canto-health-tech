import React, { useState } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  KeyRound,
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { apiUrl } from '../../lib/apiConfig';
import { DSButton, DSCard, DSInput } from '../design-system';

export const ResetPasswordPage: React.FC = () => {
  const { queryParams, navigate } = useRouter();
  const { showToast } = useToast();

  const initialToken = queryParams.get('token') || '';
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isDone, setIsDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!token.trim()) {
      setErrorMessage('A valid password reset token is required.');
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
      const res = await fetch(apiUrl('/api/auth/reset-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token.trim(),
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to reset password. The link may be expired or already used.');
      }

      setIsDone(true);
      showToast({
        type: 'success',
        title: 'Password Updated',
        message: 'Your password has been reset. You can now sign in with your new password.',
      });
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to reset password.');
    } finally {
      setIsSubmitting(false);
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
              {isDone ? 'Password updated' : 'Set a new password'}
            </h1>
            <p className="text-sm text-ink-body mt-1">
              {isDone
                ? 'Your account password has been updated securely.'
                : 'Choose a strong password with at least 8 characters.'}
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-start gap-2.5 text-sm text-status-dangerInk font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {isDone ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-status-successBg border border-status-successBorder text-sm text-status-successInk flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-status-successInk shrink-0 mt-0.5" />
                <span>You can now sign in with your updated password.</span>
              </div>
              <DSButton
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={() => navigate('/login')}
              >
                Continue to Sign in
              </DSButton>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!initialToken && (
                <DSInput
                  id="reset-token"
                  label="Reset Token"
                  type="text"
                  required
                  placeholder="Paste your password reset token"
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
                  {isSubmitting ? 'Updating password...' : 'Update Password'}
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
