import React, { useEffect, useState } from 'react';
import { apiUrl } from '../../lib/apiConfig';
import { useRouter } from '../../lib/router';
import { DSSkeletonCard } from '../design-system';
import { PatientNotFound404 } from './PatientNotFound404';
import { HospitalComingSoon } from './HospitalComingSoon';
import {
  HospitalLandingTemplate,
  HospitalLandingBranch,
  HospitalLandingData,
} from './HospitalLandingTemplate';

interface HospitalPublicLandingProps {
  hospitalSlug: string;
}

/**
 * Public /<hospital-slug> landing page route controller.
 * Handles canonical slug redirects, Coming Soon state when unpublished, 404,
 * and rendering the data-driven HospitalLandingTemplate.
 */
export const HospitalPublicLanding: React.FC<HospitalPublicLandingProps> = ({ hospitalSlug }) => {
  const { navigate } = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'coming_soon' | '404'>('loading');
  const [hospital, setHospital] = useState<HospitalLandingData | null>(null);
  const [branches, setBranches] = useState<HospitalLandingBranch[]>([]);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    fetch(apiUrl(`/api/catalyst/public/flow/${encodeURIComponent(hospitalSlug)}`))
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setStatus('404');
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
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('404');
      });

    return () => {
      cancelled = true;
    };
  }, [hospitalSlug, navigate]);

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
      onBookAppointment={() => navigate(`/${hospital.slug}/book`)}
    />
  );
};
