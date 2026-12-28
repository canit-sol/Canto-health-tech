import React, { useState } from 'react';
import { Search, Filter, ShieldCheck, MapPin, Calendar, Star, Clock } from 'lucide-react';
import { Doctor, Speciality, Branch } from '../../types/database';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { apiUrl } from '../../lib/apiConfig';

interface DoctorDiscoveryProps {
  doctors: Doctor[];
  specialities: Speciality[];
  branches: Branch[];
  onSelectDoctor: (doctor: Doctor) => void;
  initialSpecialitySlug?: string;
}

export const DoctorDiscovery: React.FC<DoctorDiscoveryProps> = ({
  doctors,
  specialities,
  branches,
  onSelectDoctor,
  initialSpecialitySlug,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpeciality, setSelectedSpeciality] = useState<string>(initialSpecialitySlug || 'all');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [selectedMode, setSelectedMode] = useState<string>('all');

  const filteredDoctors = doctors.filter((doc) => {
    const matchesSearch =
      doc.profile.first_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.profile.last_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.qualification.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.bio?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesSpeciality =
      selectedSpeciality === 'all' ||
      doc.specialities.some((s) => s.slug === selectedSpeciality);

    return matchesSearch && matchesSpeciality;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-ink tracking-tight">Find & Book Clinicians</h1>
        <p className="text-sm text-ink-muted mt-1">
          Browse verified healthcare professionals across our network with live OPD availability.
        </p>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-lg border border-ink-divider shadow-subtle mb-8 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6 relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by doctor name, qualification, or treatment..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 rounded-md"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 rounded-md"
            >
              <option value="all">All Care Hubs</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              value={selectedMode}
              onChange={(e) => setSelectedMode(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-ink-border rounded-xl text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 rounded-md"
            >
              <option value="all">All Consultation Modes</option>
              <option value="in_person">In-Person Clinic Visit</option>
            </select>
          </div>
        </div>

        {/* Speciality Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-2 border-t border-ink-divider">
          <button
            onClick={() => setSelectedSpeciality('all')}
            className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              selectedSpeciality === 'all'
                ? 'bg-accent text-white'
                : 'bg-canvas text-ink-muted hover:text-ink border border-ink-divider'
            }`}
          >
            All Specialties
          </button>
          {specialities.map((spec) => (
            <button
              key={spec.id}
              onClick={() => setSelectedSpeciality(spec.slug)}
              className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                selectedSpeciality === spec.slug
                  ? 'bg-accent text-white'
                  : 'bg-canvas text-ink-muted hover:text-ink border border-ink-divider'
              }`}
            >
              {spec.name}
            </button>
          ))}
        </div>
      </div>

      {/* Doctors Grid */}
      <div className="space-y-4">
        {filteredDoctors.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-lg border border-ink-divider">
            <p className="text-sm font-semibold text-ink">No practitioners found</p>
            <p className="text-xs text-ink-muted mt-1">Try broadening your search or choosing a different specialty.</p>
          </div>
        ) : (
          filteredDoctors.map((doc) => (
            <div
              key={doc.id}
              className="bg-white p-5 rounded-lg border border-ink-divider hover:border-accent shadow-subtle transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
            >
              <div className="flex items-start gap-4 flex-1">
                <img
                  src={apiUrl(doc.profile.avatar_url || '')}
                  alt={doc.profile.first_name}
                  className="w-16 h-16 rounded-full object-cover border border-ink-divider shrink-0"
                />

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-ink">
                      {doc.profile.first_name} {doc.profile.last_name}
                    </h3>
                    <ShieldCheck className="w-4 h-4 text-accent" />
                    <span className="text-xs text-ink-muted">({doc.experience_years} yrs exp)</span>
                  </div>

                  <p className="text-xs font-medium text-ink-muted">{doc.qualification}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {doc.specialities.map((s) => (
                      <span key={s.id} className="text-xs font-medium text-accent bg-accent-soft px-2 py-0.5 rounded">
                        {s.name}
                      </span>
                    ))}
                    <span className="text-xs text-ink-muted flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-accent" /> Indiranagar Care Hub
                    </span>
                  </div>

                  <p className="text-xs text-ink-muted line-clamp-2 pt-1 max-w-2xl leading-relaxed">
                    {doc.bio}
                  </p>
                </div>
              </div>

              {/* Action Column */}
              <div className="w-full md:w-auto flex md:flex-col items-center md:items-end justify-between md:justify-center border-t md:border-t-0 pt-4 md:pt-0 border-ink-divider shrink-0 gap-3">
                <div className="text-left md:text-right">
                  <span className="text-[11px] text-ink-muted block">Consultation Fee</span>
                  <span className="text-base font-bold text-ink">₹{doc.consultation_fee}</span>
                </div>

                <Button
                  variant="primary"
                  size="md"
                  onClick={() => onSelectDoctor(doc)}
                  className="w-full md:w-auto"
                >
                  Book Appointment
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
