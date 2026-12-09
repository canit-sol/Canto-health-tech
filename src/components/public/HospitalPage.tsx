import React, { useEffect, useState } from 'react';
import { useRouter } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import { fetchHospitalBySlug } from '../../data/directoryService';
import { DirectoryDoctor, DirectoryHospital } from '../../types/directory';
import { updatePageMeta } from '../../lib/seo';

interface HospitalPageProps {
  slug: string;
  onSelectRealDoctorForBooking?: (realDoctorId: string) => void;
}

export const HospitalPage: React.FC<HospitalPageProps> = ({
  slug,
  onSelectRealDoctorForBooking,
}) => {
  const { navigate } = useRouter();
  const [hospital, setHospital] = useState<DirectoryHospital | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError('');
    fetchHospitalBySlug(slug)
      .then((data) => {
        if (!cancelled) {
          setHospital(data);
          setIsLoading(false);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setHospital(null);
          setLoadError(err?.message || 'Unable to load hospital details.');
          setIsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (hospital) {
      updatePageMeta({
        title: `${hospital.name} — Branches & Clinical Care | CANTO Health Flow`,
        description: hospital.shortAbout || `Explore medical facilities, branches, and doctors at ${hospital.name}.`,
        path: `/hospitals/${hospital.slug}`,
      });
    } else if (!isLoading && !loadError) {
      updatePageMeta({
        title: 'Hospital not found | CANTO Health Flow',
        description: 'The requested healthcare facility could not be found.',
      });
    }
  }, [hospital, isLoading, loadError]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center py-16 px-4 text-sm text-ink-muted">
        Loading hospital details...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-3">
          <h1 className="text-2xl font-bold text-ink">Unable to load hospital</h1>
          <p className="text-sm text-status-dangerInk">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!hospital) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
          <p className="text-sm text-ink-muted mb-2">
            <button
              onClick={() => navigate('/directory?type=hospitals')}
              className="hover:text-ink underline transition-colors duration-150"
            >
              Directory
            </button>{' '}
            / Not found
          </p>
          <h1 className="text-2xl font-bold text-ink mt-4">Care provider not found</h1>
          <p className="text-sm text-ink-muted mt-2">
            The requested hospital or clinic could not be located in the directory.
          </p>
          <button
            onClick={() => navigate('/directory?type=hospitals')}
            className="mt-6 px-5 py-2.5 bg-accent text-white rounded-xl text-sm font-medium hover:bg-accent-hover transition-colors duration-150"
          >
            Back to directory
          </button>
        </div>
      </div>
    );
  }

  const isClinic = hospital.type === 'clinic';
  const isSingleBranch = hospital.branches.length === 1;
  const singleBranch = isSingleBranch ? hospital.branches[0] : null;

  // First 6 doctors for preview
  const previewDoctors = hospital.doctors.slice(0, 6);
  const totalDoctorCount = hospital.doctors.length;

  const handleBookHeader = () => {
    if (hospital.demo) return; // Disabled for demo
    // If real hospital, navigate to doctors or trigger booking
    navigate(`/hospitals/${hospital.slug}/doctors`);
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Breadcrumb Row */}
      <div className="border-b border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
            <button
              onClick={() => navigate('/directory?type=' + (isClinic ? 'clinics' : 'hospitals'))}
              className="hover:text-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Directory
            </button>
            <span className="mx-2">/</span>
            <span className="text-ink font-medium">{hospital.name}</span>
          </nav>
        </div>
      </div>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header Section */}
        <section className="bg-white border border-ink-divider rounded-2xl p-6 mb-8">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-start gap-5">
              {/* Logo / Initials Tile */}
              <div className="w-20 h-20 rounded-2xl overflow-hidden flex-shrink-0">
                <InitialsTile name={hospital.name} aspect="square" size="lg" />
              </div>

              <div>
                <h1 className="text-2xl font-bold text-ink leading-tight">
                  {hospital.name}
                </h1>
                <p className="text-sm text-ink-muted mt-1">
                  {hospital.city} &bull; {isClinic ? 'Clinic' : 'Hospital'}
                </p>
                <p className="text-sm text-ink mt-3 max-w-2xl leading-relaxed line-clamp-3">
                  {hospital.shortAbout}
                </p>

                {/* Contact Row */}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-4 text-sm text-ink-muted">
                  <span>Phone: {hospital.contact.phone}</span>
                  <span>Email: {hospital.contact.email}</span>
                  <a
                    href={hospital.contact.website}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent hover:underline"
                  >
                    Website
                  </a>
                </div>
              </div>
            </div>

            {/* Book Appointment Button */}
            <div className="flex-shrink-0">
              {hospital.demo ? (
                <button
                  disabled
                  className="w-full sm:w-auto px-6 py-3 bg-ink-divider text-ink-muted cursor-not-allowed rounded-xl text-sm font-medium"
                >
                  Booking opens soon
                </button>
              ) : (
                <button
                  onClick={handleBookHeader}
                  className="w-full sm:w-auto px-6 py-3 bg-accent text-white hover:bg-accent-hover rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                >
                  Book appointment
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Section: Branches */}
        {/* If clinic with single branch: skip branch cards, show address and specialities directly */}
        {isClinic && isSingleBranch && singleBranch ? (
          <section className="bg-white border border-ink-divider rounded-2xl p-6 mb-8">
            <h2 className="text-lg font-semibold text-ink mb-4">
              Location and specialities
            </h2>
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div>
                <p className="text-sm text-ink font-medium">
                  {singleBranch.address}, {singleBranch.city}
                </p>
                <p className="text-sm text-ink-muted mt-1">
                  Phone: {singleBranch.phone}
                </p>
                <div className="mt-4">
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(
                      `${hospital.name} ${singleBranch.address} ${singleBranch.city}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                  >
                    Open in Maps &rarr;
                  </a>
                </div>
              </div>

              <div className="md:max-w-md">
                <p className="text-sm font-medium text-ink mb-2">Specialities offered:</p>
                <div className="flex flex-wrap gap-2">
                  {singleBranch.specialities.map((spec) => (
                    <button
                      key={spec}
                      onClick={() =>
                        navigate(
                          `/hospitals/${hospital.slug}/doctors?branch=${singleBranch.slug}&speciality=${encodeURIComponent(
                            spec
                          )}`
                        )
                      }
                      className="px-3 py-1 bg-canvas border border-ink-divider hover:border-ink-border rounded-full text-sm text-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {spec}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="mb-10">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-ink">
                Branches ({hospital.branches.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {hospital.branches.map((branch) => (
                <div
                  key={branch.id}
                  className="bg-white border border-ink-divider rounded-2xl p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-ink">
                        {branch.name}
                      </h3>
                      {branch.emergency24x7 && (
                        <span className="px-2.5 py-0.5 bg-canvas border border-ink-divider text-sm font-medium text-accent rounded-full flex-shrink-0">
                          Emergency 24x7
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-ink mt-2">
                      {branch.address}
                    </p>
                    <p className="text-sm text-ink-muted mt-1">
                      {branch.phone}
                    </p>

                    <div className="mt-3">
                      <a
                        href={`https://maps.google.com/?q=${encodeURIComponent(
                          `${hospital.name} ${branch.name} ${branch.address}`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                      >
                        Open in Maps
                      </a>
                    </div>

                    {/* Speciality Chips */}
                    <div className="mt-4 pt-3 border-t border-ink-divider">
                      <p className="text-sm font-medium text-ink-muted mb-2">Specialities:</p>
                      <div className="flex flex-wrap gap-2">
                        {branch.specialities.map((spec) => (
                          <button
                            key={spec}
                            onClick={() =>
                              navigate(
                                `/hospitals/${hospital.slug}/doctors?branch=${branch.slug}&speciality=${encodeURIComponent(
                                  spec
                                )}`
                              )
                            }
                            className="px-3 py-1 bg-canvas border border-ink-divider hover:border-ink-border rounded-full text-sm text-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          >
                            {spec}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-ink-divider">
                    <button
                      onClick={() =>
                        navigate(`/hospitals/${hospital.slug}/doctors?branch=${branch.slug}`)
                      }
                      className="w-full py-2.5 px-4 bg-white border border-accent text-accent hover:bg-accent-hover hover:text-white rounded-xl text-sm font-medium transition-colors duration-150 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      View doctors
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Section: Doctors */}
        <section className="mb-10">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">
                Doctors ({totalDoctorCount})
              </h2>
              <p className="text-sm text-ink-muted mt-1">
                Showing {previewDoctors.length} of {totalDoctorCount} practitioners.
              </p>
            </div>

            {totalDoctorCount > 6 && (
              <button
                onClick={() => navigate(`/hospitals/${hospital.slug}/doctors`)}
                className="text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
              >
                View all doctors &rarr;
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {previewDoctors.map((doc) => (
              <HospitalDoctorCard
                key={doc.id}
                doctor={doc}
                onSelectBooking={onSelectRealDoctorForBooking}
              />
            ))}
          </div>

          {totalDoctorCount > 6 && (
            <div className="mt-8 text-center">
              <button
                onClick={() => navigate(`/hospitals/${hospital.slug}/doctors`)}
                className="px-6 py-3 bg-white border border-accent text-accent hover:bg-accent-hover hover:text-white rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                View all doctors
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Doctor Card (Hospital Profile Section)
// ---------------------------------------------------------------------------
interface HospitalDoctorCardProps {
  doctor: DirectoryDoctor;
  onSelectBooking?: (realDoctorId: string) => void;
}

const HospitalDoctorCard: React.FC<HospitalDoctorCardProps> = ({
  doctor,
  onSelectBooking,
}) => {
  const { navigate } = useRouter();

  const handleCardClick = () => {
    if (doctor.hospitalSlug) {
      navigate(`/hospital/${doctor.hospitalSlug}/${doctor.slug}`);
    } else {
      navigate(`/doctors/${doctor.slug}`);
    }
  };

  return (
    <div
      onClick={handleCardClick}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
      className="group bg-white border border-ink-divider hover:border-ink-border rounded-2xl p-6 transition-colors duration-150 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
    >
      <div>
        {/* 1:1 Reserved Space Photo Container */}
        <div className="w-20 h-20 rounded-xl overflow-hidden mb-4">
          <InitialsTile name={doctor.name} aspect="square" size="md" />
        </div>

        <h3 className="text-base font-semibold text-ink leading-snug">
          {doctor.name}
        </h3>
        <p className="text-sm text-ink-muted mt-0.5">
          {doctor.designation}
        </p>

        <p className="text-sm font-medium text-accent mt-2">
          {doctor.speciality}
        </p>
        <p className="text-sm text-ink-muted mt-1">
          {doctor.experience} years experience
        </p>

        <p className="text-sm font-semibold text-ink mt-3">
          ₹{doctor.fee} consultation fee
        </p>
      </div>

      <div className="mt-6 pt-4 border-t border-ink-divider">
        <button
          type="button"
          tabIndex={-1}
          className="w-full py-2.5 px-4 bg-white border border-accent text-accent group-hover:bg-accent-hover group-hover:text-white rounded-xl text-sm font-medium transition-colors duration-150 text-center"
        >
          View profile
        </button>
      </div>
    </div>
  );
};
