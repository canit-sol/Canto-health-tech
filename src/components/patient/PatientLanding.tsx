import React, { useState } from 'react';
import { 
  Search, ArrowRight, ShieldCheck, Clock, MessageSquare, 
  Video, MapPin, Star, Calendar, Check, Stethoscope, 
  Sparkles, HeartPulse, Baby, Activity, Brain, Smile, Ear
} from 'lucide-react';
import { Doctor, Speciality, Branch } from '../../types/database';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';

interface PatientLandingProps {
  specialities: Speciality[];
  doctors: Doctor[];
  branches: Branch[];
  onSelectDoctor: (doctor: Doctor) => void;
  onExploreSpeciality: (slug: string) => void;
  onNavigateDoctors: () => void;
  onNavigateBranches: () => void;
}

export const PatientLanding: React.FC<PatientLandingProps> = ({
  specialities,
  doctors,
  branches,
  onSelectDoctor,
  onExploreSpeciality,
  onNavigateDoctors,
  onNavigateBranches,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');

  const filteredDoctors = doctors.filter((doc) => {
    const matchesSearch = 
      doc.profile.first_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.profile.last_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.specialities.some(s => s.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      doc.qualification.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSearch;
  });

  const getSpecialityIcon = (iconName: string) => {
    switch (iconName) {
      case 'HeartPulse': return <HeartPulse className="w-5 h-5" />;
      case 'Sparkles': return <Sparkles className="w-5 h-5" />;
      case 'Baby': return <Baby className="w-5 h-5" />;
      case 'Activity': return <Activity className="w-5 h-5" />;
      case 'Brain': return <Brain className="w-5 h-5" />;
      case 'Smile': return <Smile className="w-5 h-5" />;
      case 'Ear': return <Ear className="w-5 h-5" />;
      default: return <Stethoscope className="w-5 h-5" />;
    }
  };

  return (
    <div className="bg-canto-white min-h-screen">
      {/* Hero Section */}
      <section className="relative pt-12 pb-20 px-4 sm:px-8 border-b border-canto-border overflow-hidden">
        <div className="max-w-7xl mx-auto">
          {/* Top Label */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-canto-surface border border-canto-border text-xs font-medium text-canto-deep-teal mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-canto-teal"></span>
            Next-Gen Healthcare Technology Ecosystem
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left Headline */}
            <div className="lg:col-span-7">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-canto-primary tracking-tight leading-[1.12]">
                Healthcare designed for the rhythm of <span className="text-canto-teal">modern life.</span>
              </h1>
              
              <p className="mt-6 text-lg text-canto-secondary max-w-2xl font-normal leading-relaxed">
                CANTO Health Flow eliminates waiting rooms, chaotic scheduling, and fragmented records. 
                Connect with verified board-certified clinicians in minutes with verified slots, instant digital passes, and transparent care.
              </p>

              {/* Quick Search & Filter Box */}
              <div className="mt-8 p-3 rounded-lg bg-canto-surface border border-canto-border shadow-subtle max-w-2xl">
                <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-canto-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Doctor, medical specialty, or clinical symptom..."
                      className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-canto-border rounded-md text-canto-primary placeholder:text-canto-secondary/70 focus:outline-none focus:border-canto-teal"
                    />
                  </div>

                  <div className="w-full sm:w-48">
                    <select
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-white border border-canto-border rounded-md text-canto-primary focus:outline-none focus:border-canto-teal"
                    >
                      <option value="all">All Care Hubs</option>
                      {branches.map(b => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>

                  <Button 
                    variant="primary" 
                    size="md"
                    onClick={onNavigateDoctors}
                    icon={<ArrowRight className="w-4 h-4" />}
                    iconPosition="right"
                  >
                    Find Care
                  </Button>
                </div>
              </div>

              {/* Metrics Highlights */}
              <div className="mt-10 grid grid-cols-3 gap-6 pt-8 border-t border-canto-border/70 max-w-xl">
                <div>
                  <div className="text-2xl font-bold text-canto-primary tracking-tight">100%</div>
                  <div className="text-xs text-canto-secondary font-medium mt-0.5">Verified Medical Licensure</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-canto-primary tracking-tight">&lt; 8 min</div>
                  <div className="text-xs text-canto-secondary font-medium mt-0.5">Average In-Clinic Wait Time</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-canto-primary tracking-tight">4.9 / 5.0</div>
                  <div className="text-xs text-canto-secondary font-medium mt-0.5">Patient Satisfaction Index</div>
                </div>
              </div>
            </div>

            {/* Right Visual Card */}
            <div className="lg:col-span-5">
              <div className="rounded-xl border border-canto-border bg-white p-6 shadow-subtle relative">
                <div className="flex items-center justify-between pb-4 border-b border-canto-border/80">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-canto-soft-teal flex items-center justify-center text-canto-teal font-bold text-xs">
                      CF
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-canto-primary uppercase tracking-wider">Live OPD Coordination</h4>
                      <p className="text-[11px] text-canto-secondary">Bengaluru Care Hub Network</p>
                    </div>
                  </div>
                  <Badge variant="confirmed">Active Queue</Badge>
                </div>

                {/* Next Doctor on Call Preview */}
                <div className="mt-5 space-y-4">
                  {doctors.slice(0, 2).map((doc) => (
                    <div 
                      key={doc.id}
                      onClick={() => onSelectDoctor(doc)}
                      className="group flex items-center justify-between p-3.5 rounded-lg border border-canto-border hover:border-canto-teal hover:bg-canto-surface/50 transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <img 
                          src={doc.profile.avatar_url} 
                          alt={doc.profile.first_name} 
                          className="w-12 h-12 rounded-full object-cover border border-canto-border"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold text-canto-primary group-hover:text-canto-teal transition-colors">
                              {doc.profile.first_name} {doc.profile.last_name}
                            </h4>
                            <ShieldCheck className="w-3.5 h-3.5 text-canto-teal" />
                          </div>
                          <p className="text-xs text-canto-secondary mt-0.5">{doc.qualification}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[11px] font-medium text-canto-teal bg-canto-soft-teal px-1.5 py-0.5 rounded">
                              {doc.specialities[0]?.name}
                            </span>
                            <span className="text-[11px] text-canto-secondary">&bull; ₹{doc.consultation_fee}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-canto-teal group-hover:translate-x-0.5 transition-transform">
                          Book <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-5 pt-4 border-t border-canto-border/70 flex items-center justify-between text-xs text-canto-secondary">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-canto-teal" />
                    Real-time slot availability
                  </span>
                  <span className="font-medium text-canto-primary">12 slots remaining today</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Specialty Exploration Grid */}
      <section className="py-16 px-4 sm:px-8 border-b border-canto-border bg-canto-surface/40">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between mb-10">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-canto-teal mb-2">Comprehensive Clinical Specialties</p>
              <h2 className="text-2xl sm:text-3xl font-bold text-canto-primary tracking-tight">
                Specialized care, without the hospital complexity.
              </h2>
            </div>
            <button
              onClick={onNavigateDoctors}
              className="mt-4 sm:mt-0 text-sm font-semibold text-canto-teal hover:text-canto-deep-teal flex items-center gap-1.5 group"
            >
              Browse all specialists <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {specialities.map((spec) => (
              <div
                key={spec.id}
                onClick={() => onExploreSpeciality(spec.slug)}
                className="p-5 rounded-lg bg-white border border-canto-border hover:border-canto-teal hover:shadow-subtle transition-all cursor-pointer group"
              >
                <div className="w-10 h-10 rounded-md bg-canto-soft-teal text-canto-teal flex items-center justify-center mb-3.5 group-hover:scale-105 transition-transform">
                  {getSpecialityIcon(spec.icon_name)}
                </div>
                <h3 className="text-sm font-semibold text-canto-primary group-hover:text-canto-teal transition-colors">
                  {spec.name}
                </h3>
                <p className="text-xs text-canto-secondary mt-1 line-clamp-2 leading-relaxed">
                  {spec.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Value Pillars */}
      <section className="py-20 px-4 sm:px-8 border-b border-canto-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <h2 className="text-3xl font-bold text-canto-primary tracking-tight">
              Crafted around how healthcare should feel.
            </h2>
            <p className="mt-3 text-sm text-canto-secondary leading-relaxed">
              Every detail of CANTO is engineered to give you complete visibility, respectful appointment timing, and clinical excellence.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="p-6 rounded-lg border border-canto-border bg-white">
              <div className="w-10 h-10 rounded-md bg-canto-soft-teal text-canto-teal flex items-center justify-center mb-4">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-canto-primary">Zero-Waiting Digital Flow</h3>
              <p className="text-xs text-canto-secondary mt-2 leading-relaxed">
                No sitting in crowded OPD corridors. Receive your digital queue pass, track live doctor timings, and arrive right when your consultation begins.
              </p>
            </div>

            <div className="p-6 rounded-lg border border-canto-border bg-white">
              <div className="w-10 h-10 rounded-md bg-canto-soft-teal text-canto-teal flex items-center justify-center mb-4">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-canto-primary">100% Board-Certified Doctors</h3>
              <p className="text-xs text-canto-secondary mt-2 leading-relaxed">
                Consult with verified clinicians possessing specialized degrees and proven experience. No surrogate residents or unverified practitioner listings.
              </p>
            </div>

            <div className="p-6 rounded-lg border border-canto-border bg-white">
              <div className="w-10 h-10 rounded-md bg-canto-soft-teal text-canto-teal flex items-center justify-center mb-4">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-canto-primary">Instant WhatsApp Integration</h3>
              <p className="text-xs text-canto-secondary mt-2 leading-relaxed">
                Powered by Zoho CPaaS. Receive your official appointment pass, location directions, and reminder alerts straight to your phone with zero app downloads.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Doctors Directory */}
      <section className="py-16 px-4 sm:px-8 border-b border-canto-border bg-canto-surface/30">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-10">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-canto-teal mb-1">Board-Certified Clinicians</p>
              <h2 className="text-2xl font-bold text-canto-primary tracking-tight">Available for consultation today</h2>
            </div>
            <Button variant="secondary" size="sm" onClick={onNavigateDoctors}>
              View All Doctors
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredDoctors.slice(0, 4).map((doc) => (
              <div 
                key={doc.id}
                className="bg-white rounded-lg border border-canto-border p-5 flex flex-col justify-between hover:border-canto-teal transition-all group"
              >
                <div>
                  <div className="flex items-start gap-3.5 mb-3.5">
                    <img 
                      src={doc.profile.avatar_url} 
                      alt={doc.profile.first_name} 
                      className="w-14 h-14 rounded-full object-cover border border-canto-border"
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-bold text-canto-primary group-hover:text-canto-teal transition-colors">
                          {doc.profile.first_name} {doc.profile.last_name}
                        </h4>
                      </div>
                      <p className="text-xs text-canto-secondary mt-0.5">{doc.qualification}</p>
                      <span className="inline-block mt-1 text-[11px] font-medium text-canto-deep-teal bg-canto-soft-teal px-2 py-0.5 rounded">
                        {doc.specialities[0]?.name}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-canto-secondary line-clamp-3 leading-relaxed mb-4">
                    {doc.bio}
                  </p>
                </div>

                <div className="pt-3.5 border-t border-canto-border/70 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-canto-secondary block">Consultation Fee</span>
                    <span className="text-sm font-bold text-canto-primary">₹{doc.consultation_fee}</span>
                  </div>
                  <Button 
                    variant="primary" 
                    size="sm"
                    onClick={() => onSelectDoctor(doc)}
                  >
                    Book Slot
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Facilities & Care Hubs Preview */}
      <section className="py-16 px-4 sm:px-8 border-b border-canto-border">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-canto-teal mb-1">State-of-the-Art Facilities</p>
              <h2 className="text-2xl font-bold text-canto-primary tracking-tight">Our Care Hubs across Bengaluru</h2>
            </div>
            <Button variant="secondary" size="sm" onClick={onNavigateBranches}>
              Explore Facilities
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {branches.map((b) => (
              <div key={b.id} className="p-5 rounded-lg border border-canto-border bg-white hover:border-canto-teal transition-all">
                <div className="flex items-start justify-between">
                  <div className="w-8 h-8 rounded-md bg-canto-soft-teal text-canto-teal flex items-center justify-center">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <Badge variant="confirmed">Open Now</Badge>
                </div>
                <h3 className="text-base font-bold text-canto-primary mt-3">{b.name}</h3>
                <p className="text-xs text-canto-secondary mt-1">{b.address_line1}, {b.city}</p>
                <div className="mt-4 pt-3 border-t border-canto-border/70 flex items-center justify-between text-xs text-canto-secondary">
                  <span>Hotline: {b.phone}</span>
                  <span className="font-semibold text-canto-teal">Wait: ~6 mins</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
