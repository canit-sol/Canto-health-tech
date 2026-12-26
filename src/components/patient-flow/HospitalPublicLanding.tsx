import React, { useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { useRouter } from '../../lib/router';
import { DSBadge, DSButton, DSCard, DSSkeletonCard } from '../design-system';
import { PatientNotFound404 } from './PatientNotFound404';
import { HospitalComingSoon } from './HospitalComingSoon';
import {
  HospitalLandingTemplate,
  HospitalLandingBranch,
  HospitalLandingCounts,
  HospitalLandingData,
  HospitalLandingDoctor,
  HospitalLandingFaq,
  HospitalLandingSpeciality,
} from './HospitalLandingTemplate';

interface HospitalPublicLandingProps {
  hospitalSlug: string;
}

/**
 * Public /<hospital-slug> landing page route controller.
 * Handles canonical slug redirects, Coming Soon state when unpublished, 404,
 * backend error states (including HTTP 503 CATALYST_UNAVAILABLE),
 * and rendering the data-driven HospitalLandingTemplate.
 */
export const HospitalPublicLanding: React.FC<HospitalPublicLandingProps> = ({ hospitalSlug }) => {
  const { navigate } = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'coming_soon' | '404' | 'error'>('loading');
  const [errorDetail, setErrorDetail] = useState<string>('');
  const [retryCount, setRetryCount] = useState<number>(0);
  const [hospital, setHospital] = useState<HospitalLandingData | null>(null);
  const [branches, setBranches] = useState<HospitalLandingBranch[]>([]);
  const [specialities, setSpecialities] = useState<HospitalLandingSpeciality[]>([]);
  const [doctors, setDoctors] = useState<HospitalLandingDoctor[]>([]);
  const [faqs, setFaqs] = useState<HospitalLandingFaq[]>([]);
  const [counts, setCounts] = useState<HospitalLandingCounts | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorDetail('');

    fetch(apiUrl(`/api/catalyst/public/flow/${encodeURIComponent(hospitalSlug)}/landing`))
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setStatus('404');
          return;
        }
        if (!res.ok) {
          const apiErr = await extractApiError(
            res,
            'Unable to load hospital details right now. Please try again.'
          );
          setErrorDetail(apiErr.message);
          setStatus('error');
          return;
        }
        const data = await res.json();
        if (data.redirect && data.redirect_to) {
          navigate(data.redirect_to, { replace: true });
          return;
        }
        if (data.coming_soon || data.is_published === false) {
          setHospital(data.hospital || null);
          setBranches([]);
          setStatus('coming_soon');
          return;
        }
        if (!data.hospital) {
          setStatus('404');
          return;
        }
        setHospital(data.hospital);
        setBranches(Array.isArray(data.branches) ? data.branches : []);
        setSpecialities(Array.isArray(data.specialities) ? data.specialities : []);
        setDoctors(Array.isArray(data.doctors) ? data.doctors : []);
        setFaqs(Array.isArray(data.faqs) ? data.faqs : []);
        setCounts(data.counts);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) {
          setErrorDetail('Unable to connect to the hospital service. Please check your connection and try again.');
          setStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hospitalSlug, navigate, retryCount]);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-canvas py-6 sm:py-8">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 space-y-5">
          <DSSkeletonCard lines={2} />
          <DSSkeletonCard lines={4} />
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-12 font-sans text-ink">
        <main className="max-w-[480px] w-full">
          <DSCard surface="white" padding="lg" className="text-center">
            <div
              className="w-12 h-12 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-center justify-center mx-auto mb-4 text-status-dangerInk"
              aria-hidden="true"
            >
              <AlertCircle className="w-5 h-5" />
            </div>

            <div className="mb-3">
              <DSBadge variant="danger" size="sm">Service Unavailable</DSBadge>
            </div>

            <h1 className="font-semibold text-ds-h1 text-ink tracking-[-0.02em] mb-2 break-words">
              Unable to Load Hospital Page
            </h1>

            <p className="text-sm text-ink-muted leading-relaxed mb-5 break-words">
              {errorDetail || 'The hospital service is temporarily unavailable. Please try again.'}
            </p>

            <DSButton
              variant="primary"
              size="md"
              fullWidth
              icon={<RefreshCw className="w-4 h-4" />}
              onClick={() => setRetryCount((c) => c + 1)}
            >
              Try Again
            </DSButton>
          </DSCard>
        </main>
      </div>
    );
  }

  if (status === '404') {
    return <PatientNotFound404 missingPath={`/${hospitalSlug}`} />;
  }

  if (status === 'coming_soon') {
    return (
      <HospitalComingSoon
        hospitalName={hospital?.name}
        logoUrl={hospital?.logo_url}
        city={hospital?.city}
        contactPhone={hospital?.contact_phone}
        contactEmail={hospital?.contact_email}
      />
    );
  }

  if (!hospital) {
    return <PatientNotFound404 missingPath={`/${hospitalSlug}`} />;
  }

  return (
    <HospitalLandingTemplate
      hospital={hospital}
      branches={branches}
      specialities={specialities}
      doctors={doctors}
      faqs={faqs}
      counts={counts}
      onBookAppointment={() => navigate(`/${hospital.slug}/book`)}
      onBookBranch={(branchSlug) =>
        navigate(`/${hospital.slug}/book?branch=${encodeURIComponent(branchSlug)}`)
      }
      onBookSpeciality={(specSlug, branchSlug) => {
        const qs = new URLSearchParams();
        if (branchSlug) qs.set('branch', branchSlug);
        qs.set('speciality', specSlug);
        navigate(`/${hospital.slug}/book?${qs.toString()}`);
      }}
      onViewDoctor={(docSlug) => navigate(`/${hospital.slug}/${docSlug}`)}
      onBookDoctor={(docSlug, branchSlug, specSlug) => {
        const qs = new URLSearchParams();
        if (branchSlug) qs.set('branch', branchSlug);
        if (specSlug) qs.set('speciality', specSlug);
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        navigate(`/${hospital.slug}/${docSlug}/book${suffix}`);
      }}
      onNavigatePrivacy={() => navigate('/privacy')}
    />
  );
};
