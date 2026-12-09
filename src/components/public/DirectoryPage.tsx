import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import {
  fetchAllHospitals,
  fetchAllDirectoryDoctors,
  fetchSpecialitiesList,
} from '../../data/directoryService';
import { DirectoryHospital, DirectoryDoctor } from '../../types/directory';
import { updatePageMeta } from '../../lib/seo';

export const DirectoryPage: React.FC = () => {
  const { queryParams, navigate } = useRouter();

  // Active tab from URL query param: ?type=hospitals | clinics | doctors
  const rawType = queryParams.get('type') || 'hospitals';
  const activeTab: 'hospitals' | 'clinics' | 'doctors' =
    rawType === 'clinics' ? 'clinics' : rawType === 'doctors' ? 'doctors' : 'hospitals';

  // Filters state (synced with URL where helpful)
  const [searchQuery, setSearchQuery] = useState(queryParams.get('q') || '');
  const [selectedCity, setSelectedCity] = useState(queryParams.get('city') || '');
  const [selectedSpeciality, setSelectedSpeciality] = useState(queryParams.get('speciality') || '');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  const [allHospitals, setAllHospitals] = useState<DirectoryHospital[]>([]);
  const [allDoctors, setAllDoctors] = useState<DirectoryDoctor[]>([]);
  const [specialities, setSpecialities] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoadError('');
    Promise.all([
      fetchAllHospitals(),
      fetchAllDirectoryDoctors(),
      fetchSpecialitiesList(),
    ])
      .then(([hospitals, doctors, specs]) => {
        if (!cancelled) {
          setAllHospitals(hospitals);
          setAllDoctors(doctors);
          setSpecialities(specs);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load directory data.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync title and Open Graph tags
  useEffect(() => {
    const titles = {
      hospitals: 'Hospitals Directory | CANTO Health Flow',
      clinics: 'Clinics Directory | CANTO Health Flow',
      doctors: 'Doctors Directory | CANTO Health Flow',
    };
    updatePageMeta({
      title: titles[activeTab],
      description: 'Explore accredited hospitals, neighborhood clinics, and certified medical specialists.',
      path: `/directory?type=${activeTab}`,
    });
  }, [activeTab]);

  // Sync filter changes from URL if back/forward button is clicked
  useEffect(() => {
    setSearchQuery(queryParams.get('q') || '');
    setSelectedCity(queryParams.get('city') || '');
    setSelectedSpeciality(queryParams.get('speciality') || '');
  }, [queryParams]);

  const counts = useMemo(
    () => ({
      hospitalsCount: allHospitals.length,
      clinicsCount: 0,
      doctorsCount: allDoctors.length,
    }),
    [allHospitals.length, allDoctors.length]
  );
  const cities = useMemo(
    () => Array.from(new Set(allHospitals.map((h) => h.city).filter(Boolean))).sort(),
    [allHospitals]
  );

  const handleTabChange = (newTab: 'hospitals' | 'clinics' | 'doctors') => {
    setPage(1);
    const params = new URLSearchParams();
    params.set('type', newTab);
    if (searchQuery) params.set('q', searchQuery);
    if (selectedCity) params.set('city', selectedCity);
    if (selectedSpeciality) params.set('speciality', selectedSpeciality);
    navigate(`/directory?${params.toString()}`);
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    setPage(1);
  };

  const handleCityChange = (val: string) => {
    setSelectedCity(val);
    setPage(1);
  };

  const handleSpecialityChange = (val: string) => {
    setSelectedSpeciality(val);
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCity('');
    setSelectedSpeciality('');
    setPage(1);
    navigate(`/directory?type=${activeTab}`);
  };

  // -------------------------------------------------------------------------
  // Filtering logic
  // -------------------------------------------------------------------------
  const filteredHospitals = useMemo(() => {
    const list = activeTab === 'clinics' ? [] : allHospitals;
    return list.filter((item) => {
      // City filter
      if (selectedCity && item.city !== selectedCity) return false;

      // Speciality filter
      if (selectedSpeciality) {
        const hasSpec = item.branches.some((b) =>
          b.specialities.includes(selectedSpeciality)
        );
        if (!hasSpec) return false;
      }

      // Search query (names, specialities, cities)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qNorm = q.replace(/[\s\-_]+/g, '');
        const norm = (str: string) => str.toLowerCase().replace(/[\s\-_]+/g, '');

        const matchesName = item.name.toLowerCase().includes(q) || norm(item.name).includes(qNorm);
        const matchesCity = item.city.toLowerCase().includes(q) || norm(item.city).includes(qNorm);
        const matchesBranch = item.branches.some(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            norm(b.name).includes(qNorm) ||
            b.specialities.some((s) => s.toLowerCase().includes(q) || norm(s).includes(qNorm))
        );
        const matchesDoc = item.doctors.some(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            norm(d.name).includes(qNorm) ||
            d.speciality.toLowerCase().includes(q) ||
            norm(d.speciality).includes(qNorm)
        );
        if (!matchesName && !matchesCity && !matchesBranch && !matchesDoc) {
          return false;
        }
      }

      return true;
    });
  }, [activeTab, allHospitals, selectedCity, selectedSpeciality, searchQuery]);

  const filteredDoctors = useMemo(() => {
    if (activeTab !== 'doctors') return [];
    return allDoctors.filter((doc) => {
      if (selectedSpeciality && doc.speciality !== selectedSpeciality) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qNorm = q.replace(/[\s\-_]+/g, '');
        const norm = (str: string) => str.toLowerCase().replace(/[\s\-_]+/g, '');

        const matchesName = doc.name.toLowerCase().includes(q) || norm(doc.name).includes(qNorm);
        const matchesSpec = doc.speciality.toLowerCase().includes(q) || norm(doc.speciality).includes(qNorm);
        const matchesHosp = doc.hospitalName.toLowerCase().includes(q) || norm(doc.hospitalName).includes(qNorm);
        const matchesBranch = doc.branchNames?.some((b) => b.toLowerCase().includes(q) || norm(b).includes(qNorm)) || false;
        if (!matchesName && !matchesSpec && !matchesHosp && !matchesBranch) {
          return false;
        }
      }

      return true;
    });
  }, [activeTab, allDoctors, selectedSpeciality, searchQuery]);

  const totalResultsCount =
    activeTab === 'doctors' ? filteredDoctors.length : filteredHospitals.length;

  // Pagination slice
  const paginatedHospitals = useMemo(
    () => filteredHospitals.slice(0, page * pageSize),
    [filteredHospitals, page]
  );
  const paginatedDoctors = useMemo(
    () => filteredDoctors.slice(0, page * pageSize),
    [filteredDoctors, page]
  );

  const hasMore =
    activeTab === 'doctors'
      ? paginatedDoctors.length < filteredDoctors.length
      : paginatedHospitals.length < filteredHospitals.length;

  return (
    <div className="min-h-screen bg-white">
      {/* Top Header */}
      <div className="border-b border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-6">
          <h1 className="text-[28px] font-semibold text-ink leading-tight">
            Find care
          </h1>
          <p className="text-sm text-ink-muted mt-2">
            Explore accredited hospitals, neighborhood clinics, and certified specialists.
          </p>
          {loadError && (
            <div role="alert" className="mt-4 p-3 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk">
              {loadError}
            </div>
          )}

          {/* Underline Tabs */}
          <div className="flex items-center gap-8 mt-8 border-b border-ink-divider">
            <button
              onClick={() => handleTabChange('hospitals')}
              className={`pb-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                activeTab === 'hospitals'
                  ? 'border-b-2 border-accent text-ink font-semibold'
                  : 'text-ink-muted hover:text-ink border-b-2 border-transparent'
              }`}
            >
              Hospitals ({counts.hospitalsCount})
            </button>
            <button
              onClick={() => handleTabChange('clinics')}
              className={`pb-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                activeTab === 'clinics'
                  ? 'border-b-2 border-accent text-ink font-semibold'
                  : 'text-ink-muted hover:text-ink border-b-2 border-transparent'
              }`}
            >
              Clinics ({counts.clinicsCount})
            </button>
            <button
              onClick={() => handleTabChange('doctors')}
              className={`pb-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                activeTab === 'doctors'
                  ? 'border-b-2 border-accent text-ink font-semibold'
                  : 'text-ink-muted hover:text-ink border-b-2 border-transparent'
              }`}
            >
              Doctors ({counts.doctorsCount})
            </button>
          </div>
        </div>
      </div>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Controls Row */}
        <div className="flex flex-col md:flex-row md:items-center gap-4 mb-6">
          {/* Search Input */}
          <div className="flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by name, speciality, or city"
              className="w-full h-11 px-4 text-sm text-ink bg-white border border-ink-divider rounded-xl placeholder:text-ink-muted transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:border-transparent"
            />
          </div>

          {/* City Dropdown (for hospitals/clinics) */}
          {activeTab !== 'doctors' && (
            <div className="w-full md:w-48">
              <select
                value={selectedCity}
                onChange={(e) => handleCityChange(e.target.value)}
                className="w-full h-11 px-3 text-sm text-ink bg-white border border-ink-divider rounded-xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:border-transparent cursor-pointer"
              >
                <option value="">All cities</option>
                {cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Speciality Dropdown */}
          <div className="w-full md:w-60">
            <select
              value={selectedSpeciality}
              onChange={(e) => handleSpecialityChange(e.target.value)}
              className="w-full h-11 px-3 text-sm text-ink bg-white border border-ink-divider rounded-xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:border-transparent cursor-pointer"
            >
              <option value="">All specialities</option>
              {specialities.map((spec) => (
                <option key={spec} value={spec}>
                  {spec}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Results Counter / Filter status */}
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-ink">
            {totalResultsCount} {totalResultsCount === 1 ? 'result' : 'results'}
          </p>

          {(searchQuery || selectedCity || selectedSpeciality) && (
            <button
              onClick={handleClearFilters}
              className="text-sm font-medium text-accent hover:text-accent-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Empty State */}
        {totalResultsCount === 0 && (
          <div className="border border-ink-divider rounded-2xl p-12 text-center bg-white my-6">
            <p className="text-base font-semibold text-ink">
              No {activeTab} match your criteria
            </p>
            <p className="text-sm text-ink-muted mt-2 max-w-md mx-auto">
              Try adjusting your search terms, changing the city, or clearing the speciality filter.
            </p>
            <button
              onClick={handleClearFilters}
              className="mt-6 px-5 py-2.5 bg-accent text-white hover:bg-accent-hover rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              Clear filters
            </button>
          </div>
        )}

        {/* Grid for Hospitals and Clinics */}
        {(activeTab === 'hospitals' || activeTab === 'clinics') && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedHospitals.map((hospital) => (
              <HospitalCard key={hospital.id} hospital={hospital} />
            ))}
          </div>
        )}

        {/* Grid for Doctors */}
        {activeTab === 'doctors' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedDoctors.map((doctor) => (
              <DoctorDirectoryCard key={doctor.id} doctor={doctor} />
            ))}
          </div>
        )}

        {/* Show More Pagination Button */}
        {hasMore && (
          <div className="mt-10 text-center">
            <button
              onClick={() => setPage((p) => p + 1)}
              className="px-6 py-3 bg-white border border-ink-divider text-ink hover:border-ink-border rounded-xl text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              Show more
            </button>
          </div>
        )}
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Hospital / Clinic Card Component
// ---------------------------------------------------------------------------
interface HospitalCardProps {
  hospital: DirectoryHospital;
}

const HospitalCard: React.FC<HospitalCardProps> = ({ hospital }) => {
  const { navigate } = useRouter();

  // Aggregate unique specialities across branches
  const uniqueSpecialities = useMemo(() => {
    const set = new Set<string>();
    hospital.branches.forEach((b) => b.specialities.forEach((s) => set.add(s)));
    return Array.from(set);
  }, [hospital.branches]);

  const visibleSpecs = uniqueSpecialities.slice(0, 3);
  const remainingCount = uniqueSpecialities.length - 3;

  const branchCount = hospital.branches.length;
  const doctorCount = hospital.doctors.length;
  const branchLabel = `${branchCount} ${branchCount === 1 ? 'branch' : 'branches'}`;
  const doctorLabel = `${doctorCount} ${doctorCount === 1 ? 'doctor' : 'doctors'}`;

  const viewLabel = hospital.type === 'clinic' ? 'View clinic' : 'View hospital';

  const handleClick = () => {
    navigate(`/hospitals/${hospital.slug}`);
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
        {/* 16:9 Reserved Space Initials Photo Container */}
        <div className="rounded-xl overflow-hidden mb-5">
          <InitialsTile
            name={hospital.name}
            aspect="video"
            size="md"
            subtitle={hospital.city}
          />
        </div>

        {/* Title and City */}
        <h2 className="text-lg font-semibold text-ink leading-snug">
          {hospital.name}
        </h2>
        <p className="text-sm text-ink-muted mt-1">
          {hospital.city}
        </p>

        {/* Muted Computed Counts line */}
        <p className="text-sm text-ink-muted mt-3">
          {branchLabel}, {doctorLabel}
        </p>

        {/* Speciality Chips */}
        <div className="flex flex-wrap gap-2 mt-4">
          {visibleSpecs.map((spec) => (
            <span
              key={spec}
              className="px-3 py-1 bg-canvas border border-ink-divider rounded-full text-sm text-ink"
            >
              {spec}
            </span>
          ))}
          {remainingCount > 0 && (
            <span className="px-3 py-1 bg-canvas border border-ink-divider rounded-full text-sm text-ink-muted">
              +{remainingCount}
            </span>
          )}
        </div>
      </div>

      {/* Action Button */}
      <div className="mt-6 pt-4 border-t border-ink-divider">
        <button
          type="button"
          tabIndex={-1}
          className="w-full py-2.5 px-4 bg-white border border-accent text-accent group-hover:bg-accent-hover group-hover:text-white rounded-xl text-sm font-medium transition-colors duration-150 text-center"
        >
          {viewLabel}
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Doctor Card Component (Directory View)
// ---------------------------------------------------------------------------
interface DoctorDirectoryCardProps {
  doctor: DirectoryDoctor;
}

const DoctorDirectoryCard: React.FC<DoctorDirectoryCardProps> = ({ doctor }) => {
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
        <div className="w-24 h-24 rounded-xl overflow-hidden mb-5">
          <InitialsTile
            name={doctor.name}
            aspect="square"
            size="md"
          />
        </div>

        {/* Name and Designation */}
        <h2 className="text-lg font-semibold text-ink leading-snug">
          {doctor.name}
        </h2>
        <p className="text-sm text-ink-muted mt-0.5">
          {doctor.designation}
        </p>

        {/* Speciality and Experience */}
        <p className="text-sm font-medium text-accent mt-2">
          {doctor.speciality}
        </p>
        <p className="text-sm text-ink-muted mt-1">
          {doctor.experience} years experience
        </p>

        {/* Hospital Affiliation & Fee */}
        <p className="text-sm text-ink mt-3 font-medium">
          {doctor.hospitalName}
        </p>
        <p className="text-sm text-ink mt-1 font-semibold">
          ₹{doctor.fee} consultation fee
        </p>
      </div>

      {/* Action Button */}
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
