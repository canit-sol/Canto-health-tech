import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import { fetchHospitalBySlug } from '../../data/directoryService';
import { DirectoryDoctor, DirectoryHospital } from '../../types/directory';
import { updatePageMeta } from '../../lib/seo';

interface HospitalDoctorsPageProps {
  slug: string;
  onSelectRealDoctorForBooking?: (realDoctorId: string) => void;
}

export const HospitalDoctorsPage: React.FC<HospitalDoctorsPageProps> = ({
  slug,
  onSelectRealDoctorForBooking,
}) => {
  const { queryParams, navigate } = useRouter();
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

  // Read filter query params from URL
  const selectedBranchSlug = queryParams.get('branch') || '';
  const selectedSpeciality = queryParams.get('speciality') || '';
  const initialQ = queryParams.get('q') || '';

  const [searchQuery, setSearchQuery] = useState(initialQ);

  // Sync title and Open Graph tags
  useEffect(() => {
    if (hospital) {
      updatePageMeta({
        title: `Doctors at ${hospital.name} | CANTO Health Flow`,
        description: `Browse certified doctors and medical specialists practicing at ${hospital.name}.`,
        path: `/hospitals/${hospital.slug}/doctors`,
      });
    }
  }, [hospital]);

  // Sync searchQuery when URL query param changes
  useEffect(() => {
    setSearchQuery(queryParams.get('q') || '');
  }, [queryParams]);

  // Aggregate all unique specialities for this hospital
  const allSpecialities = useMemo(() => {
    const set = new Set<string>();
    (hospital?.doctors || []).forEach((d) => {
      if (d.speciality) set.add(d.speciality);
    });
    return Array.from(set).sort();
  }, [hospital?.doctors]);

  // Filter doctors
  const filteredDoctors = useMemo(() => {
    return (hospital?.doctors || []).filter((doc) => {
      if (selectedBranchSlug) {
        const matchesBranch = doc.branchSlugs?.includes(selectedBranchSlug);
        if (!matchesBranch) return false;
      }
      if (selectedSpeciality) {
        if (doc.speciality !== selectedSpeciality) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qNorm = q.replace(/[\s\-_]+/g, '');
        const norm = (str: string) => str.toLowerCase().replace(/[\s\-_]+/g, '');

        const matchesName = doc.name.toLowerCase().includes(q) || norm(doc.name).includes(qNorm);
        const matchesSpec = doc.speciality.toLowerCase().includes(q) || norm(doc.speciality).includes(qNorm);
        if (!matchesName && !matchesSpec) return false;
      }
      return true;
    });
  }, [hospital?.doctors, selectedBranchSlug, selectedSpeciality, searchQuery]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center py-16 px-4 text-sm text-ink-muted">
        Loading doctors...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-3">
          <h1 className="text-2xl font-bold text-ink">Unable to load doctors</h1>
          <p className="text-sm text-status-dangerInk">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!hospital) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
          <h1 className="text-2xl font-bold text-ink">Hospital not found</h1>
          <button
            onClick={() => navigate('/login')}
            className="mt-4 px-5 py-2.5 bg-accent text-white rounded-xl text-sm font-medium hover:bg-accent-hover transition-colors duration-150"
          >
            Back to Sign In
          </button>
        </div>
      </div>
    );
  }

  // Helper to update filters in URL
  const updateFilters = (newBranch: string, newSpeciality: string, newQ: string) => {
    const params = new URLSearchParams();
    if (newBranch) params.set('branch', newBranch);
    if (newSpeciality) params.set('speciality', newSpeciality);
    if (newQ.trim()) params.set('q', newQ.trim());

    const qs = params.toString();
    navigate(`/hospitals/${hospital.slug}/doctors${qs ? `?${qs}` : ''}`);
  };

  const handleBranchClick = (branchSlug: string) => {
    const nextBranch = selectedBranchSlug === branchSlug ? '' : branchSlug;
    updateFilters(nextBranch, selectedSpeciality, searchQuery);
  };

  const handleSpecialityClick = (specName: string) => {
    const nextSpec = selectedSpeciality === specName ? '' : specName;
    updateFilters(selectedBranchSlug, nextSpec, searchQuery);
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    updateFilters(selectedBranchSlug, selectedSpeciality, val);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    navigate(`/hospitals/${hospital.slug}/doctors`);
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Breadcrumb Row */}
      <div className="border-b border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
            <button
              onClick={() => navigate('/directory?type=' + (hospital.type === 'clinic' ? 'clinics' : 'hospitals'))}
              className="hover:text-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Directory
            </button>
            <span className="mx-2">/</span>
            <button
              onClick={() => navigate(`/hospitals/${hospital.slug}`)}
              className="hover:text-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              {hospital.name}
            </button>
            <span className="mx-2">/</span>
            <span className="text-ink font-medium">Doctors</span>
          </nav>
        </div>
      </div>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Title */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-ink leading-tight">
            Doctors at {hospital.name}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Browse clinicians practicing at {hospital.name} across its facilities.
          </p>
        </div>

        {/* Filters Box */}
        <div className="bg-white border border-ink-divider rounded-2xl p-6 mb-8">
          {/* Search Input */}
          <div className="mb-6">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search doctors by name or speciality"
              className="w-full h-11 px-4 text-sm text-ink bg-white border border-ink-divider rounded-xl placeholder:text-ink-muted transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          {/* Branch Chips Filter (wrapping, no scroll bar) */}
          {hospital.branches.length > 1 && (
            <div className="mb-6">
              <p className="text-sm font-medium text-ink mb-2.5">Filter by branch:</p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleBranchClick('')}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    selectedBranchSlug === ''
                      ? 'bg-accent text-white'
                      : 'bg-canvas text-ink border border-ink-divider hover:border-ink-border'
                  }`}
                >
                  All branches ({hospital.branches.length})
                </button>
                {hospital.branches.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => handleBranchClick(b.slug)}
                    className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      selectedBranchSlug === b.slug
                        ? 'bg-accent text-white'
                        : 'bg-canvas text-ink border border-ink-divider hover:border-ink-border'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Speciality Chips Filter (wrapping, no scroll bar) */}
          <div>
            <p className="text-sm font-medium text-ink mb-2.5">Filter by speciality:</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => handleSpecialityClick('')}
                className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selectedSpeciality === ''
                    ? 'bg-accent text-white'
                    : 'bg-canvas text-ink border border-ink-divider hover:border-ink-border'
                }`}
              >
                All specialities ({allSpecialities.length})
              </button>
              {allSpecialities.map((spec) => (
                <button
                  key={spec}
                  onClick={() => handleSpecialityClick(spec)}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    selectedSpeciality === spec
                      ? 'bg-accent text-white'
                      : 'bg-canvas text-ink border border-ink-divider hover:border-ink-border'
                  }`}
                >
                  {spec}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Counter & Clear Action */}
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-ink">
            {filteredDoctors.length} {filteredDoctors.length === 1 ? 'doctor' : 'doctors'} found
          </p>

          {(selectedBranchSlug || selectedSpeciality || searchQuery) && (
            <button
              onClick={handleClearFilters}
              className="text-sm font-medium text-accent hover:text-accent-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Empty State */}
        {filteredDoctors.length === 0 && (
          <div className="border border-ink-divider rounded-2xl p-12 text-center bg-white my-6">
            <p className="text-base font-semibold text-ink">
              No doctors found matching your criteria
            </p>
            <p className="text-sm text-ink-muted mt-2 max-w-md mx-auto">
              Try selecting a different branch, clearing the speciality filter, or searching with another name.
            </p>
            <button
              onClick={handleClearFilters}
              className="mt-6 px-5 py-2.5 bg-accent text-white hover:bg-accent-hover rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Clear filters
            </button>
          </div>
        )}

        {/* Doctor Grid (3 columns desktop, 2 tablet, 1 phone, 24px gap) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDoctors.map((doc) => (
            <DoctorCardItem
              key={doc.id}
              doctor={doc}
              onSelectBooking={onSelectRealDoctorForBooking}
            />
          ))}
        </div>
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Doctor Card Item
// ---------------------------------------------------------------------------
interface DoctorCardItemProps {
  doctor: DirectoryDoctor;
  onSelectBooking?: (realDoctorId: string) => void;
}

const DoctorCardItem: React.FC<DoctorCardItemProps> = ({ doctor }) => {
  const { navigate } = useRouter();

  const handleClick = () => {
    navigate(`/doctors/${doctor.slug}`);
  };

  return (
    <div
      onClick={handleClick}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleClick();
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

        {doctor.branchNames && doctor.branchNames.length > 0 && (
          <p className="text-sm text-ink-muted mt-2">
            Branches: {doctor.branchNames.join(', ')}
          </p>
        )}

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
