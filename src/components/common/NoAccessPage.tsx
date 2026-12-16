import React from 'react';
import { ShieldAlert, ArrowLeft, LogIn } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { DSButton, DSCard } from '../design-system';

interface NoAccessPageProps {
  onSignOut?: () => void;
}

export const NoAccessPage: React.FC<NoAccessPageProps> = ({ onSignOut }) => {
  const { navigate } = useRouter();

  const handleSignIn = () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('canto_developer_session');
      sessionStorage.removeItem('canto_hospital_admin_session');
      sessionStorage.removeItem('canto_doctor_session');
      localStorage.removeItem('canto_hospital_admin_session');
    }
    navigate('/login', { replace: true });
  };

  return (
    <main className="min-h-[100dvh] w-full bg-canvas flex items-center justify-center p-4 sm:p-6 font-sans text-ink">
      <div className="w-full max-w-md">
        <DSCard surface="white" padding="lg" className="text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-status-dangerBg text-status-dangerInk flex items-center justify-center mx-auto border border-status-dangerBorder">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-ds-h2 text-ink">Access Denied</h1>
            <p className="text-sm text-ink-body leading-relaxed">
              You do not have permissions to access this page
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <DSButton
              variant="secondary"
              fullWidth
              onClick={() => navigate('/admin')}
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>My Workspace</span>
            </DSButton>
            <DSButton
              variant="primary"
              fullWidth
              onClick={handleSignIn}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>Sign In</span>
            </DSButton>
          </div>
        </DSCard>
      </div>
    </main>
  );
};
