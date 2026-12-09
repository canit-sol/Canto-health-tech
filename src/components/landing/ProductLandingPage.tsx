import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import {
  fetchAllHospitals,
  fetchAllDirectoryDoctors,
  fetchSpecialitiesList,
} from '../../data/directoryService';
import type { DirectoryHospital, DirectoryDoctor } from '../../types/directory';
import { updatePageMeta } from '../../lib/seo';

interface ProductLandingPageProps {
  onEnterPortal?: (portal: 'patient' | 'doctor' | 'admin') => void;
  onSelectRealDoctorForBooking?: (doctorId: string) => void;
}

export const ProductLandingPage: React.FC<ProductLandingPageProps> = ({
  onSelectRealDoctorForBooking,
}) => {
  const { navigate } = useRouter();
  const [allHospitals, setAllHospitals] = useState<DirectoryHospital[]>([]);
  const [allDoctors, setAllDoctors] = useState<DirectoryDoctor[]>([]);
  const [specialities, setSpecialities] = useState<string[]>([]);

  // Dynamic Open Graph and SEO meta tags
  useEffect(() => {
    updatePageMeta({
      title: 'CANTO Health Tech — Healthcare, Connected Around You',
      description: 'A unified healthcare platform connecting patients, doctors, and hospitals through accredited discovery, real-time appointments, and connected clinical care.',
      path: '/',
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchAllHospitals(),
      fetchAllDirectoryDoctors(),
      fetchSpecialitiesList(),
    ])
      .then(([hospitalsList, doctorsList, specsList]) => {
        if (!cancelled) {
          setAllHospitals(hospitalsList);
          setAllDoctors(doctorsList);
          setSpecialities(specsList);
        }
      })
      .catch(() => {
        // Leave lists empty on backend unavailability; never populate mock data
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const counts = useMemo(
    () => ({
      hospitalsCount: allHospitals.length,
      clinicsCount: 0,
      doctorsCount: allDoctors.length,
    }),
    [allHospitals.length, allDoctors.length]
  );
  const hospitals = useMemo(() => allHospitals.slice(0, 3), [allHospitals]);

  const featuredDoctors = useMemo(() => allDoctors.slice(0, 4), [allDoctors]);

  return (
    <div className="min-h-screen bg-white font-sans text-ink selection:bg-accent-soft selection:text-accent">
      
      {/* =================================================================== */}
      {/* 2-COLUMN HERO SECTION                                              */}
      {/* =================================================================== */}
      <section className="bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 lg:py-20">
          <div className="flex flex-col lg:flex-row items-center gap-12 lg:gap-14">

            {/* Left Column (52% width on desktop) */}
            <div className="w-full lg:w-[52%]">
              <h1 className="font-bold tracking-tight text-4xl sm:text-5xl lg:text-[3.5rem] leading-[1.1] text-ink">
                Healthcare, connected
                <span className="block text-accent mt-1">around you.</span>
              </h1>

              <p className="text-lg text-ink-body leading-relaxed max-w-xl mt-6">
                A unified healthcare platform connecting patients, doctors, and hospitals through accredited discovery, seamless appointments, and connected care experiences.
              </p>

              {/* CTA Row */}
              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => navigate('/directory')}
                  className="inline-flex items-center justify-center px-6 py-3 rounded-lg text-[15px] font-medium text-white bg-accent hover:bg-accent-hover hover:-translate-y-0.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                >
                  Find care
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/directory?type=doctors')}
                  className="inline-flex items-center justify-center px-6 py-3 rounded-lg text-[15px] font-medium text-ink bg-white border border-ink-divider hover:border-accent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Explore doctors
                </button>
              </div>

              {/* Subtle Real-World Trust Line */}
              <div className="mt-8 pt-6 border-t border-ink-divider flex flex-wrap gap-x-6 gap-y-2.5 text-sm text-ink-muted">
                <span className="inline-flex items-center gap-2">
                  <svg className="w-4 h-4 text-accent shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M16.5 5.5L8.25 13.75L4 9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Accredited care centers</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <svg className="w-4 h-4 text-accent shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M16.5 5.5L8.25 13.75L4 9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Verified consultation fees</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <svg className="w-4 h-4 text-accent shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="M16.5 5.5L8.25 13.75L4 9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Instant WhatsApp confirmation</span>
                </span>
              </div>
            </div>

            {/* Right Column (48% width on desktop): Clean Unobstructed Real-World Photograph */}
            <div className="w-full lg:w-[48%]">
              <div className="aspect-[4/3] lg:aspect-[5/4] w-full rounded-2xl overflow-hidden shadow-sm border border-ink-divider bg-canvas">
                <img
                  src="https://images.unsplash.com/photo-1631217868264-e5b90bb7e133?auto=format&fit=crop&w=1200&q=80"
                  alt="Doctor consulting warmly with a patient in a bright modern clinic"
                  className="w-full h-full object-cover object-center"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (!target.dataset.retried) {
                      target.dataset.retried = '1';
                      target.src = 'https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&w=1200&q=80';
                    } else {
                      target.src = '/CANTO.png';
                    }
                  }}
                />
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3-COLUMN DISCOVERY SECTION (Soft Neutral Canvas Background)        */}
      {/* =================================================================== */}
      <section id="directory-cards" className="py-16 lg:py-20 border-t border-ink-divider bg-canvas">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

            {/* Card 1: Hospitals */}
            <article
              onClick={() => navigate('/directory?type=hospitals')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigate('/directory?type=hospitals');
              }}
              className="group bg-white rounded-2xl border border-ink-divider p-7 flex flex-col justify-between hover:border-accent hover:shadow-md transition-all duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <div>
                <span className="inline-block bg-accent-soft text-accent text-xs font-medium px-3 py-1 rounded-full">
                  {counts.hospitalsCount} verified hospitals
                </span>
                <h2 className="font-bold text-2xl text-ink mt-5 mb-3 tracking-tight">
                  Hospitals
                </h2>
                <p className="text-[15px] leading-relaxed text-ink-body">
                  Comprehensive multi-specialty tertiary centers equipped with modern surgical suites, stroke units, and 24×7 emergency response.
                </p>
              </div>
              <div className="mt-8 pt-4">
                <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-accent">
                  <span>Explore hospitals</span>
                  <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">→</span>
                </span>
              </div>
            </article>

            {/* Card 2: Clinics */}
            <article
              onClick={() => navigate('/directory?type=clinics')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigate('/directory?type=clinics');
              }}
              className="group bg-white rounded-2xl border border-ink-divider p-7 flex flex-col justify-between hover:border-accent hover:shadow-md transition-all duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <div>
                <span className="inline-block bg-accent-soft text-accent text-xs font-medium px-3 py-1 rounded-full">
                  {counts.clinicsCount} neighborhood clinics
                </span>
                <h2 className="font-bold text-2xl text-ink mt-5 mb-3 tracking-tight">
                  Clinics
                </h2>
                <p className="text-[15px] leading-relaxed text-ink-body">
                  Neighborhood ambulatory medical centers providing personalized family care, pediatric growth tracking, and rapid clinical diagnostics.
                </p>
              </div>
              <div className="mt-8 pt-4">
                <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-accent">
                  <span>Explore clinics</span>
                  <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">→</span>
                </span>
              </div>
            </article>

            {/* Card 3: Doctors */}
            <article
              onClick={() => navigate('/directory?type=doctors')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigate('/directory?type=doctors');
              }}
              className="group bg-white rounded-2xl border border-ink-divider p-7 flex flex-col justify-between hover:border-accent hover:shadow-md transition-all duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <div>
                <span className="inline-block bg-accent-soft text-accent text-xs font-medium px-3 py-1 rounded-full">
                  {counts.doctorsCount} certified clinicians
                </span>
                <h2 className="font-bold text-2xl text-ink mt-5 mb-3 tracking-tight">
                  Doctors
                </h2>
                <p className="text-[15px] leading-relaxed text-ink-body">
                  Board-certified specialists across 8 clinical domains, offering verified credentials, real consultation fees, and direct booking.
                </p>
              </div>
              <div className="mt-8 pt-4">
                <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-accent">
                  <span>Explore doctors</span>
                  <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">→</span>
                </span>
              </div>
            </article>

          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* SECTION: FEATURED HOSPITALS                                         */}
      {/* =================================================================== */}
      <section className="py-16 px-6 lg:px-8 border-t border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
            <div>
              <h2 className="font-bold text-2xl text-ink tracking-tight">
                Featured hospitals
              </h2>
              <p className="text-sm text-ink-body mt-1">
                Accredited multi-specialty hospitals and healthcare networks.
              </p>
            </div>
            <button
              onClick={() => navigate('/directory?type=hospitals')}
              className="text-sm font-medium text-accent hover:underline self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              View all hospitals ({counts.hospitalsCount}) →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {hospitals.map((hosp) => (
              <div
                key={hosp.id}
                onClick={() => navigate(`/hospitals/${hosp.slug}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') navigate(`/hospitals/${hosp.slug}`);
                }}
                className="bg-white border border-ink-divider hover:border-accent hover:shadow-md rounded-2xl p-6 transition-all duration-200 cursor-pointer flex flex-col justify-between group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <div>
                  <div className="rounded-xl overflow-hidden mb-5">
                    <InitialsTile name={hosp.name} aspect="video" size="md" subtitle={hosp.city} />
                  </div>

                  <h3 className="text-lg font-bold text-ink group-hover:text-accent-hover transition-colors duration-150">
                    {hosp.name}
                  </h3>
                  <p className="text-sm text-ink-body mt-1">
                    {hosp.city}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {hosp.branches.length} {hosp.branches.length === 1 ? 'branch' : 'branches'}, {hosp.doctors.length} doctors
                  </p>

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {Array.from(new Set(hosp.branches.flatMap((b) => b.specialities)))
                      .slice(0, 2)
                      .map((spec) => (
                        <span
                          key={spec}
                          className="px-2.5 py-0.5 bg-canvas border border-ink-divider text-ink text-xs font-normal rounded-md"
                        >
                          {spec}
                        </span>
                      ))}
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-ink-divider flex items-center justify-between text-sm font-medium text-accent">
                  <span>View hospital details</span>
                  <span className="transition-transform duration-150 group-hover:translate-x-1">→</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* SECTION: DOCTORS AVAILABLE TODAY                                    */}
      {/* =================================================================== */}
      <section className="py-16 px-6 lg:px-8 border-t border-ink-divider bg-canvas">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
            <div>
              <h2 className="font-bold text-2xl text-ink tracking-tight">
                Doctors available today
              </h2>
              <p className="text-sm text-ink-body mt-1">
                Verified medical practitioners open for consultations.
              </p>
            </div>
            <button
              onClick={() => navigate('/directory?type=doctors')}
              className="text-sm font-medium text-accent hover:underline self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Browse all doctors ({counts.doctorsCount}) →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {featuredDoctors.map((doc) => (
              <div
                key={doc.id}
                className="bg-white border border-ink-divider rounded-2xl p-6 flex flex-col justify-between hover:shadow-md transition-all duration-200"
              >
                <div>
                  <div className="w-16 h-16 rounded-xl overflow-hidden mb-4 bg-accent">
                    <InitialsTile name={doc.name} aspect="square" size="sm" />
                  </div>

                  <h3 className="text-base font-bold text-ink">
                    {doc.name}
                  </h3>
                  <p className="text-sm text-ink-body mt-0.5">
                    {doc.designation}
                  </p>

                  <div className="mt-2.5 flex flex-wrap gap-1.5 items-center">
                    <span className="px-2.5 py-0.5 bg-accent-soft text-accent text-xs font-medium rounded-full">
                      {doc.speciality}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {doc.experience} yrs exp
                    </span>
                  </div>

                  <div className="mt-4 pt-3 border-t border-ink-divider text-sm">
                    <p className="truncate font-normal text-ink">{doc.hospitalName}</p>
                    <p className="font-semibold text-ink mt-1">₹{doc.fee}</p>
                  </div>
                </div>

                <div className="mt-6 space-y-2">
                  {!doc.demo && doc.realDoctorId && onSelectRealDoctorForBooking ? (
                    <button
                      type="button"
                      onClick={() => onSelectRealDoctorForBooking(doc.realDoctorId!)}
                      className="w-full py-2.5 bg-accent text-white hover:bg-accent-hover rounded-lg text-sm font-medium transition-colors duration-150 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      Book appointment
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => navigate(`/doctors/${doc.slug}`)}
                    className="w-full py-2.5 rounded-lg text-sm font-medium border border-ink-divider text-accent hover:bg-accent-soft transition-colors duration-150 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    View profile
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* SECTION: BROWSE BY SPECIALITY                                       */}
      {/* =================================================================== */}
      <section className="py-16 px-6 lg:px-8 border-t border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="mb-8">
            <h2 className="font-bold text-2xl text-ink tracking-tight">
              Browse by speciality
            </h2>
            <p className="text-sm text-ink-body mt-1">
              Find specialized clinical departments and certified practitioners.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {specialities.map((spec) => (
              <button
                key={spec}
                type="button"
                onClick={() => navigate(`/directory?type=doctors&speciality=${encodeURIComponent(spec)}`)}
                className="p-5 border border-ink-divider hover:border-accent hover:bg-canvas rounded-2xl text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent group"
              >
                <div className="text-base font-semibold text-ink group-hover:text-accent-hover transition-colors duration-150">
                  {spec}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  View doctors →
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>



    </div>
  );
};
