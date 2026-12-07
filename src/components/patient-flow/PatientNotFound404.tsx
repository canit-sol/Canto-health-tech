import React from 'react';
import { ArrowLeft, Building2 } from 'lucide-react';
import { DSCard, DSBadge, DSButton } from '../design-system';

interface PatientNotFound404Props {
  title?: string;
  message?: string;
  searchedSlug?: string;
  missingPath?: string;
}

/** Clean 404 screen with zero directory or cross-hospital links. */
export const PatientNotFound404: React.FC<PatientNotFound404Props> = ({
  title = 'Page Not Found',
  message = 'Please check the link you were given, or contact the hospital.',
  searchedSlug,
  missingPath,
}) => {
  const displayPath = missingPath || (searchedSlug ? `/${searchedSlug}` : undefined);

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center px-4 py-12 font-sans text-ink">
      <main className="max-w-[480px] w-full">
        <DSCard surface="white" padding="lg" className="text-center">
          <div
            className="w-12 h-12 bg-cream-50 border border-ink-divider rounded-xl flex items-center justify-center mx-auto mb-4 text-ink-muted"
            aria-hidden="true"
          >
            <Building2 className="w-5 h-5" />
          </div>

          <div className="mb-3">
            <DSBadge variant="neutral" size="sm">404 Not Found</DSBadge>
          </div>

          <h1 className="font-display font-semibold text-ds-h1 text-ink tracking-[-0.02em] mb-2 break-words">
            {title}
          </h1>

          <p className="text-sm text-ink-muted leading-relaxed mb-5 break-words">
            {message}
          </p>

          {displayPath && (
            <div className="bg-cream-50 border border-ink-divider rounded-xl px-3.5 py-2 text-xs text-ink-muted font-mono mb-5 break-all">
              {displayPath}
            </div>
          )}

          <DSButton
            variant="secondary"
            size="md"
            fullWidth
            icon={<ArrowLeft className="w-4 h-4" />}
            onClick={() => window.history.back()}
          >
            Go Back
          </DSButton>
        </DSCard>
      </main>
    </div>
  );
};
