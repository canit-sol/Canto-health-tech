import React, { useState, useEffect } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { HospitalAdminSession, HospitalInviteDetails } from '../../types/database';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSInput, DSCard } from '../design-system';

export const HospitalAdminSetupPassword: React.FC = () => {
  const { navigate, queryParams } = useRouter();
  const { showToast } = useToast();

  const token = queryParams.get('token') || '';

  const [isLoadingInvite, setIsLoadingInvite] = useState(true);
  const [inviteDetails, setInviteDetails] = useState<HospitalInviteDetails | null>(null);
  const [tokenError, setTokenError] = useState('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Validate invitation token on mount
  useEffect(() => {
    if (!token) {
      setTokenError('Missing invitation token in activation link.');
      setIsLoadingInvite(false);
      return;
    }

    const verifyToken = async () => {
      try {
        const res = await fetch(apiUrl(`/api/catalyst/hospital-admin/invite/${encodeURIComponent(token)}`));
        if (!res.ok) {
          throw await extractApiError(res, 'Invitation token is invalid, expired, or already used.');
        }
        const data = await res.json();

        setInviteDetails(data);
      } catch (err: any) {
        setTokenError(err.message || 'Unable to verify invitation token.');
      } finally {
        setIsLoadingInvite(false);
      }
    };

    verifyToken();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }

    const adminEmail = (inviteDetails?.admin_email || '').trim().toLowerCase();
    if (adminEmail && password.trim().toLowerCase() === adminEmail) {
      setFormError('Password cannot be the same as your email address.');
      return;
    }

    if (password !== confirmPassword) {
      setFormError('Passwords do not match. Please verify your password confirmation.');
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await fetch(apiUrl('/api/catalyst/hospital-admin/activate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          token: token,
          password: password,
        }),
      });

      if (!res.ok) {
        throw await extractApiError(res, 'Account activation failed.');
      }

      const data = await res.json();

      const sessionData: HospitalAdminSession = {
        token: data.token,
        user: data.user,
        hospital: data.hospital,
        role: data.role || 'primary_admin',
        permissions: ['all'],
      };

      sessionStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));
      localStorage.setItem('canto_hospital_admin_session', JSON.stringify(sessionData));

      showToast({
        type: 'success',
        title: 'Account Activated',
        message: `Welcome, ${data.user.name}. Your hospital administrator account is now active.`,
      });

      navigate(data.hospital?.slug ? `/admin/hospital/${encodeURIComponent(data.hospital.slug)}` : '/admin');
    } catch (err: any) {
      setFormError(err.message || 'Activation failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingInvite) {
    return (
      <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
        <div className="w-full max-w-[420px]">
          <DSCard surface="white" padding="none" className="p-6 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-ink-divider border-t-accent rounded-full animate-spin mx-auto" />
            <h1 className="text-ds-h3 text-ink">Verifying setup link</h1>
            <p className="text-sm text-ink-muted">Checking invitation token...</p>
          </DSCard>
        </div>
      </main>
    );
  }

  if (tokenError) {
    return (
      <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
        <div className="w-full max-w-[420px]">
          <DSCard surface="white" padding="none" className="p-5 sm:p-7 space-y-4">
            <div>
              <img
                src="/CANTO.png"
                alt="CANTO Health Tech"
                className="h-7 w-auto object-contain mb-3"
              />
              <h1 className="text-ds-h2 text-ink leading-tight">
                Invalid or expired link
              </h1>
              <p className="text-sm text-status-dangerInk mt-1 leading-relaxed">
                {tokenError}
              </p>
            </div>

            <DSButton
              type="button"
              variant="primary"
              size="md"
              fullWidth
              icon={<ArrowRight className="w-4 h-4" />}
              iconPosition="right"
              onClick={() => navigate('/login')}
            >
              Go to Sign in
            </DSButton>
          </DSCard>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
      <div className="w-full max-w-[420px]">
        <DSCard surface="white" padding="none" className="p-5 sm:p-7">
          <div className="mb-4">
            <img
              src="/CANTO.png"
              alt="CANTO Health Tech"
              className="h-7 w-auto object-contain mb-3"
            />
            <h1 className="text-ds-h2 text-ink leading-tight">
              Set password
            </h1>
            <p className="text-sm text-ink-body mt-1">
              Create your administrator password for{' '}
              <strong className="font-semibold text-ink">{inviteDetails?.hospital_name}</strong>.
            </p>
          </div>

          <div className="mb-4 px-3.5 py-2.5 bg-accent-soft border border-accent-border rounded-xl text-sm text-accent space-y-0.5">
            <div className="flex justify-between items-center gap-3">
              <span className="text-accent shrink-0">Admin</span>
              <span className="font-semibold truncate">{inviteDetails?.admin_name}</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-accent shrink-0">Email</span>
              <span className="tabular-nums text-xs truncate">{inviteDetails?.admin_email}</span>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              aria-live="polite"
              className="mb-4 px-3.5 py-2.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-start gap-2.5 text-sm text-status-dangerInk font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-snug">{formError}</span>
            </div>
          )}

          <form className="space-y-3.5" onSubmit={handleSubmit}>
            <DSInput
              id="setup-new-password"
              name="new-password"
              label="New Password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              helperText="Must be at least 8 characters, not common, and not your email."
              leftIcon={<Lock className="w-5 h-5" />}
              rightAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-ink-muted hover:text-ink rounded-lg transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              }
            />

            <DSInput
              id="setup-confirm-password"
              name="confirm-password"
              label="Confirm Password"
              type={showConfirmPassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              leftIcon={<Lock className="w-5 h-5" />}
              rightAdornment={
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  aria-pressed={showConfirmPassword}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-ink-muted hover:text-ink rounded-lg transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              }
            />

            <div className="pt-1">
              <DSButton
                type="submit"
                variant="primary"
                size="md"
                fullWidth
                isLoading={isSubmitting}
                icon={<CheckCircle2 className="w-5 h-5" />}
              >
                {isSubmitting ? 'Activating Account...' : 'Activate & Sign In'}
              </DSButton>
            </div>
          </form>

          <p className="mt-4 pt-3.5 border-t border-ink-divider text-sm text-ink-body text-center leading-snug">
            Single-use setup link. Your password is encrypted upon activation.
          </p>
        </DSCard>
      </div>
    </main>
  );
};
