import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { DSButton, DSCard } from '../design-system';
import { useRouter } from '../../lib/router';

export const PrivacyPolicyPage: React.FC = () => {
  const { navigate } = useRouter();

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans py-8 px-4 sm:px-6">
      <div className="max-w-[880px] mx-auto space-y-5">
        <div>
          <DSButton
            variant="ghost"
            size="sm"
            icon={<ArrowLeft className="w-4 h-4" />}
            onClick={handleBack}
            className="-ml-3"
          >
            Back
          </DSButton>
        </div>

        <DSCard surface="white" padding="lg" className="space-y-4">
          <h1 className="font-semibold text-ds-h1 text-ink">
            Privacy Policy
          </h1>
          <p className="text-sm text-ink-body leading-relaxed">
            This page is a placeholder for the CANTO privacy policy. Full policy details will be published here.
          </p>
        </DSCard>
      </div>
    </div>
  );
};
