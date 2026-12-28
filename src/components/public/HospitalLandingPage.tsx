import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from '../../lib/router';
import { updatePageMeta } from '../../lib/seo';
import { useToast } from '../common/Toast';
import { 
  Building2, MapPin, Phone, Mail, Clock, 
  Copy, ExternalLink, Calendar, ArrowRight, Stethoscope, ChevronRight,
  Filter, Heart, AlertCircle
} from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { Hospital, Branch, Doctor } from '../../types/database';

interface HospitalLandingPageProps {
  slug: string;
}

export const HospitalLandingPage: React.FC<HospitalLandingPageProps> = ({ slug }) => {
  const { navigate } = useRouter();
  const { showToast } = useToast();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [hospital, setHospital] = useState<Hospital | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [doctorsList, setDoctorsList] = useState<
    { doctor: Doctor; fee: number; booking_url: string; branchNames: string[] }[]
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [catalystSpecialities, setCatalystSpecialities] = useState<any[]>([]);
  const [selectedSpecialitySlug, setSelectedSpecialitySlug] = useState<string>('all');

  useEffect(() => {
    if (!slug) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setLoadError('');

    Promise.all([
      fetch(apiUrl(`/api/hospitals/${encodeURIComponent(slug)}`)),
      fetch(apiUrl(`/api/catalyst/public/hospitals/${encodeURIComponent(slug)}/specialities`)).catch(() => null),
    ])
      .then(async ([hospRes, specRes]) => {
        if (cancelled) return;
        if (hospRes.status === 404) {
          setHospital(null);
          setBranches([]);
          setDoctorsList([]);
          setIsLoading(false);
          return;
        }
        if (!hospRes.ok) {
          throw await extractApiError(hospRes, 'Unable to load hospital details.');
        }
        const data = await hospRes.json();
        const hospObj = data.hospital || data;
        const brList: Branch[] = Array.isArray(data.branches) ? data.branches : [];
        const rawDocs: any[] = Array.isArray(data.doctors) ? data.doctors : [];
        const mappedDocs = rawDocs.map((d: any) => ({
          doctor: d as Doctor,
          fee: Number(d.consultation_fee || 0),
          booking_url: `/${hospObj.slug}/${d.doctor_slug || d.slug || d.id}`,
          branchNames: Array.isArray(d.assignments)
            ? d.assignments.map((a: any) => a.branch_name).filter(Boolean)
            : brList.map((b) => b.name),
        }));
        setHospital(hospObj);
        setBranches(brList);
        setDoctorsList(mappedDocs);

        if (specRes && specRes.ok) {
          const specData = await specRes.json().catch(() => null);
          if (specData && specData.success && Array.isArray(specData.specialities)) {
            setCatalystSpecialities(specData.specialities);
          }
        }
        setIsLoading(false);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load hospital details.');
          setHospital(null);
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Filter doctors based on selected speciality
  const filteredDoctorsList = useMemo(() => {
    if (selectedSpecialitySlug === 'all') return doctorsList;
    const matchedSpec = catalystSpecialities.find((s) => s.slug === selectedSpecialitySlug || s.name.toLowerCase() === selectedSpecialitySlug.toLowerCase());
    if (!matchedSpec) {
      return doctorsList.filter(({ doctor }) => 
        (doctor.specialities || []).some((s: any) => s.name?.toLowerCase().includes(selectedSpecialitySlug.toLowerCase()))
      );
    }
    const eligibleDocNames = new Set((matchedSpec.doctors || []).map((d: any) => d.name.toLowerCase()));
    const eligibleDocRowids = new Set((matchedSpec.doctors || []).map((d: any) => d.ROWID || d.id));

    return doctorsList.filter(({ doctor }) => {
      const docAny = doctor as any;
      const docFullName = `${doctor.profile?.first_name || ''} ${doctor.profile?.last_name || ''}`.trim().toLowerCase();
      const docName = (docAny.name || '').toLowerCase();
      const docRowid = docAny.ROWID || doctor.id;

      if (eligibleDocRowids.has(docRowid)) return true;
      if (docFullName && eligibleDocNames.has(docFullName)) return true;
      if (docName && eligibleDocNames.has(docName)) return true;
      return (doctor.specialities || []).some((s: any) => s.name?.toLowerCase() === matchedSpec.name.toLowerCase());
    });
  }, [doctorsList, selectedSpecialitySlug, catalystSpecialities]);

  useEffect(() => {
    if (hospital) {
      updatePageMeta({
        title: `${hospital.name} — Online Consultations & In-Person Appointments | CANTO`,
        description: hospital.description || `Book doctor appointments, view clinical departments, and access healthcare at ${hospital.name}.`,
        path: `/hospital/${hospital.slug}`,
      });
    }
  }, [hospital]);

  const handleCopyHospitalUrl = () => {
    if (!hospital) return;
    const fullUrl = `${window.location.origin}/${hospital.slug}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(true);
    showToast({
      type: 'success',
      title: 'Booking Link Copied',
      message: `${fullUrl} copied to clipboard.`
    });
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleCopyDoctorUrl = (bookingUrl: string) => {
    const fullUrl = `${window.location.origin}${bookingUrl}`;
    navigator.clipboard.writeText(fullUrl);
    showToast({
      type: 'success',
      title: 'Doctor Link Copied',
      message: `${fullUrl} copied to clipboard.`
    });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center py-20 px-4 text-sm text-ink-muted">
        Loading hospital details...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-status-dangerInk mx-auto" />
          <h1 className="text-2xl font-bold text-ink">Unable to Load Hospital</h1>
          <p className="text-sm text-status-dangerInk">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!hospital) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <Building2 className="w-12 h-12 text-ink-muted mx-auto" />
          <h1 className="text-2xl font-bold text-ink">Hospital Not Found</h1>
          <p className="text-sm text-ink-muted">
            The healthcare facility <code className="tabular-nums text-accent">/hospital/{slug}</code> is not registered on CANTO.
          </p>
          <Button variant="primary" onClick={() => navigate('/directory?type=hospitals')}>
            Browse Hospital Directory
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas font-sans">
      {/* 1. Breadcrumbs Header */}
      <div className="border-b border-ink-divider bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between text-xs text-ink-muted">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/directory?type=hospitals')}
              className="hover:text-ink transition-colors"
            >
              Hospitals Directory
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
            <span className="font-semibold text-ink truncate">{hospital.name}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline tabular-nums text-[11px] text-accent bg-accent-soft px-2 py-0.5 rounded border border-ink-border">
              /hospital/{hospital.slug}
            </span>
            <button
              type="button"
              onClick={handleCopyHospitalUrl}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-soft rounded transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedUrl ? 'Copied Link!' : 'Share Page'}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Hospital Hero Banner */}
      <section className="bg-white border-b border-ink-divider py-10 sm:py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5">
              {/* Logo / Badge */}
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-accent-soft border border-ink-border flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                {hospital.logo_url && hospital.logo_url !== '/CANTO.png' ? (
                  <img src={apiUrl(hospital.logo_url)} alt={hospital.name} className="w-full h-full object-cover" />
                ) : (
                  <Building2 className="w-10 h-10 text-accent" />
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
                    {hospital.name}
                  </h1>
                  <Badge variant="teal">VERIFIED FACILITY</Badge>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-status-successBg text-status-successInk">
                    Direct Booking Active
                  </span>
                </div>

                <p className="text-sm text-ink-muted mt-2 max-w-2xl leading-relaxed">
                  {hospital.description || 'Dedicated multi-specialty clinical healthcare hub providing comprehensive diagnostics, out-patient consultations, and continuous patient care.'}
                </p>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-xs text-ink-muted">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-accent" />
                    {hospital.city || 'Bengaluru'}, Karnataka
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-accent" />
                    <a href={`tel:${hospital.contact_phone}`} className="hover:text-accent-hover font-semibold">
                      {hospital.contact_phone}
                    </a>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-accent" />
                    <a href={`mailto:${hospital.contact_email}`} className="hover:text-accent-hover">
                      {hospital.contact_email}
                    </a>
                  </span>
                </div>
              </div>
            </div>

            {/* CTA action card */}
            <div className="shrink-0 w-full md:w-auto flex flex-col sm:flex-row md:flex-col gap-2.5">
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  const el = document.getElementById('doctors-section');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full justify-center bg-accent hover:bg-accent-hover shadow-md"
              >
                <Calendar className="w-4 h-4 mr-2" />
                Book Appointment
              </Button>

              <button
                type="button"
                onClick={handleCopyHospitalUrl}
                className="w-full px-4 py-2.5 bg-canvas border border-ink-border hover:border-accent rounded-xl text-xs font-semibold text-ink flex items-center justify-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-accent" />
                {copiedUrl ? 'Copied Public URL!' : 'Copy Public Booking URL'}
              </button>
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-8 pt-8 border-t border-ink-divider">
            <div className="p-4 bg-canvas rounded-xl border border-ink-divider">
              <span className="text-xs text-ink-muted block">Available Branches</span>
              <span className="text-2xl font-bold text-ink mt-1 block">{branches.length}</span>
              <span className="text-[11px] text-accent font-medium mt-0.5 block">Branch Locations</span>
            </div>

            <div className="p-4 bg-canvas rounded-xl border border-ink-divider">
              <span className="text-xs text-ink-muted block">Specialist Doctors</span>
              <span className="text-2xl font-bold text-ink mt-1 block">{doctorsList.length}</span>
              <span className="text-[11px] text-accent font-medium mt-0.5 block">Board Certified</span>
            </div>

            <div className="p-4 bg-canvas rounded-xl border border-ink-divider">
              <span className="text-xs text-ink-muted block">Consultation Types</span>
              <span className="text-lg font-bold text-ink mt-1 block">In-Person &amp; Video</span>
              <span className="text-[11px] text-accent font-medium mt-0.5 block">Integrated Slots</span>
            </div>

            <div className="p-4 bg-canvas rounded-xl border border-ink-divider">
              <span className="text-xs text-ink-muted block">Instant Confirmation</span>
              <span className="text-lg font-bold text-status-successInk mt-1 block">WhatsApp Token</span>
              <span className="text-[11px] text-status-successInk font-medium mt-0.5 block">Zero Waiting Queue</span>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Main Content: Branches & Doctors */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12">
        {/* Section 1: Facilities & Branches */}
        <section>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-ink flex items-center gap-2">
                <MapPin className="w-5 h-5 text-accent" />
                Hospital Branches &amp; Medical Centers ({branches.length})
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Walk in or pre-book slots at any of the official hospital facilities below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {branches.map((b) => (
              <div 
                key={b.id} 
                className="bg-white border border-ink-divider hover:border-ink-border rounded-2xl p-5 shadow-sm flex flex-col justify-between transition-all"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-ink">{b.name}</h3>
                    <span className="text-[11px] tabular-nums font-semibold bg-gray-100 text-gray-700 px-2 py-0.5 rounded">
                      {b.code}
                    </span>
                  </div>

                  <p className="text-xs text-ink-muted mt-2">
                    {b.address_line1}, {b.city}, {b.state || 'Karnataka'} {b.postal_code || '560001'}
                  </p>

                  <div className="mt-4 pt-3 border-t border-ink-divider text-xs text-ink-muted space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-accent" />
                      <span>{b.phone}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-accent" />
                      <span>Mon - Sat: 9:00 AM - 7:00 PM</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-ink-divider flex items-center justify-between">
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(`${hospital.name} ${b.name} ${b.address_line1}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
                  >
                    Google Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const el = document.getElementById('doctors-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="text-xs"
                  >
                    View Doctors
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Doctors Roster with Specialities Filter */}
        <section id="doctors-section">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-xl font-bold text-ink flex items-center gap-2">
                <Stethoscope className="w-5 h-5 text-accent" />
                Specialist Doctors at {hospital.name} ({filteredDoctorsList.length})
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Select a clinical specialty or browse certified practitioners with hospital-specific schedules and fees.
              </p>
            </div>
          </div>

          {/* Clinical Specialties Filter Chips (Only active specialities with eligible doctor assignments appear) */}
          {catalystSpecialities.length > 0 && (
            <div className="mb-6 p-4 bg-white border border-ink-divider rounded-2xl shadow-xs">
              <div className="flex items-center gap-2 text-xs font-bold text-ink mb-3">
                <Filter className="w-3.5 h-3.5 text-accent" />
                <span>Filter by Clinical Specialty</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSpecialitySlug('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    selectedSpecialitySlug === 'all'
                      ? 'bg-accent text-white shadow-2xs'
                      : 'bg-canvas hover:bg-accent-soft text-ink-muted border border-ink-border'
                  }`}
                >
                  All Specialties ({doctorsList.length})
                </button>
                {catalystSpecialities.map((spec) => {
                  const isSelected = selectedSpecialitySlug === spec.slug || selectedSpecialitySlug.toLowerCase() === spec.name.toLowerCase();
                  return (
                    <button
                      key={spec.id || spec.slug}
                      type="button"
                      onClick={() => setSelectedSpecialitySlug(isSelected ? 'all' : spec.slug)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                        isSelected
                          ? 'bg-accent text-white shadow-2xs'
                          : 'bg-canvas hover:bg-accent-soft text-ink border border-ink-border'
                      }`}
                    >
                      <Heart className="w-3 h-3 text-accent shrink-0" />
                      <span>{spec.name}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-accent-soft text-accent'
                      }`}>
                        {spec.doctor_count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredDoctorsList.length === 0 ? (
            <div className="bg-white border border-ink-divider rounded-2xl p-10 text-center space-y-3 shadow-xs">
              <Stethoscope className="w-8 h-8 text-ink-icon mx-auto" />
              <h3 className="text-sm font-bold text-ink">No Doctors in this Specialty</h3>
              <p className="text-xs text-ink-muted max-w-sm mx-auto">
                No active specialist doctors are currently listed for the selected department.
              </p>
              <Button variant="secondary" size="sm" onClick={() => setSelectedSpecialitySlug('all')}>
                View All Doctors
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredDoctorsList.map(({ doctor, fee, booking_url, branchNames }) => {
                const docFullName = `${doctor.profile.first_name} ${doctor.profile.last_name}`;
                const docSpecialty = doctor.specialities?.[0]?.name || 'Specialist Care';

              return (
                <div
                  key={doctor.id}
                  className="bg-white border border-ink-divider hover:border-ink-border rounded-2xl p-6 shadow-sm flex flex-col justify-between transition-all group"
                >
                  <div>
                    {/* Doctor Top: Avatar & Names */}
                    <div className="flex items-start gap-4">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-gray-100 border border-ink-divider shrink-0">
                        {doctor.profile.avatar_url ? (
                          <img
                            src={apiUrl(doctor.profile.avatar_url)}
                            alt={docFullName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-bold text-lg text-accent bg-accent-soft">
                            {doctor.profile.first_name[0]}{doctor.profile.last_name[0]}
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-ink truncate group-hover:text-accent-hover transition-colors">
                          {docFullName}
                        </h3>
                        <p className="text-xs font-semibold text-accent mt-0.5">
                          {docSpecialty}
                        </p>
                        <p className="text-xs text-ink-muted mt-0.5 truncate">
                          {doctor.qualification}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {doctor.experience_years} years experience
                        </p>
                      </div>
                    </div>

                    {/* Bio */}
                    <p className="text-xs text-ink-muted mt-4 line-clamp-2 leading-relaxed">
                      {doctor.bio || 'Experienced practitioner offering compassionate diagnosis and tailored healthcare solutions.'}
                    </p>

                    {/* Branches & Hospital Fee */}
                    <div className="mt-4 pt-3 border-t border-ink-divider space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-ink-muted">Hospital Consultation Fee:</span>
                        <span className="text-sm font-bold text-ink">₹{fee}</span>
                      </div>

                      {branchNames && branchNames.length > 0 && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-ink-muted">Available At:</span>
                          <span className="text-ink font-medium truncate max-w-[170px] text-right">
                            {branchNames.join(', ')}
                          </span>
                        </div>
                      )}

                      {/* Doctor Direct Booking URL display */}
                      <div className="pt-2">
                        <span className="text-[10px] uppercase font-bold text-ink-muted block mb-1">
                          Direct Booking URL:
                        </span>
                        <div className="flex items-center justify-between gap-1 bg-canvas border border-ink-divider rounded-lg px-2.5 py-1.5 tabular-nums text-[11px] text-accent">
                          <span className="truncate">{booking_url}</span>
                          <button
                            type="button"
                            title="Copy Doctor URL"
                            onClick={() => handleCopyDoctorUrl(booking_url)}
                            className="p-1 hover:bg-accent-soft rounded text-accent shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-6 pt-4 border-t border-ink-divider flex gap-2">
                    <Button
                      variant="primary"
                      className="w-full justify-center text-xs font-semibold bg-accent hover:bg-accent-hover"
                      onClick={() => navigate(booking_url)}
                    >
                      Book Consultation
                      <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
