import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Baby,
  Bone,
  Brain,
  Building2,
  CalendarCheck,
  ChevronDown,
  Clock,
  ExternalLink,
  Globe,
  GraduationCap,
  Heart,
  HelpCircle,
  Mail,
  MapPin,
  Menu,
  Phone,
  Search,
  ShieldCheck,
  Smile,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';
import { DSButton } from '../design-system';
import { Drawer } from '../common/Drawer';
import { DoctorSocialLinks } from '../common/DoctorSocialLinks';

export interface HospitalLandingBranch {
  id: string;
  name: string;
  slug?: string;
  address_line1?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  phone?: string | null;
  email?: string | null;
  image_url?: string | null;
  map_url?: string | null;
  operating_hours?: string | null;
  emergency_phone?: string | null;
  description?: string | null;
  doctor_count?: number | null;
  speciality_count?: number | null;
  specialities?: Array<{ id: string; name: string; slug?: string }>;
}

export interface HospitalLandingHighlight {
  icon: string;
  title: string;
}

export interface HospitalLandingSpeciality {
  id: string;
  name: string;
  slug?: string;
  description?: string | null;
  doctor_count?: number | null;
}

export interface HospitalLandingDoctor {
  id: string;
  name: string;
  slug: string;
  avatar_url?: string | null;
  speciality_name?: string | null;
  speciality_slug?: string | null;
  experience_years?: number | null;
  qualification?: string | null;
  branch_names?: string[] | null;
  branch_slugs?: string[] | null;
  linkedin_url?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  x_url?: string | null;
  youtube_url?: string | null;
  website_url?: string | null;
  social_links?: Record<string, string> | null;
}

export interface HospitalLandingCounts {
  active_doctors_count: number;
  specialities_count: number;
  branches_count: number;
}

export interface HospitalLandingData {
  id: string;
  name: string;
  slug: string;
  logo_url?: string | null;
  quote?: string | null;
  subtitle?: string | null;
  tagline?: string | null;
  description?: string | null;
  about?: string | null;
  hero_image_url?: string | null;
  highlights?: HospitalLandingHighlight[] | null;
  focus_text?: string | null;
  focus_image_url?: string | null;
  hero_layout?: 'image_right' | 'image_left' | string | null;
  landing_template?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
  social_links?: Record<string, string> | null;
  city?: string | null;
  state?: string | null;
  accreditations?: string[] | null;
}

const isSafeRenderImageUrl = (url: string) =>
  url.startsWith('https://') || url.startsWith('/api/catalyst/public/flow/media/');

const SOCIAL_LABELS: Array<{ key: string; label: string }> = [
  { key: 'website', label: 'Website' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'youtube', label: 'YouTube' },
];

const SPECIALITY_CARD_TINTS = [
  'bg-pastel-rose',
  'bg-pastel-sky',
  'bg-pastel-violet',
  'bg-pastel-sand',
  'bg-pastel-sage',
  'bg-pastel-indigo',
];

function getSpecialityIcon(name: string): React.FC<{ className?: string }> {
  const n = name.toLowerCase();
  if (n.includes('cardio') || n.includes('heart')) return Heart;
  if (n.includes('neuro') || n.includes('brain') || n.includes('psych')) return Brain;
  if (n.includes('ortho') || n.includes('bone') || n.includes('joint')) return Bone;
  if (n.includes('pedi') || n.includes('child') || n.includes('neonat')) return Baby;
  if (n.includes('dent') || n.includes('smile')) return Smile;
  if (n.includes('gastro') || n.includes('general') || n.includes('internal')) return Activity;
  return Stethoscope;
}

function getHighlightIcon(iconKey: string): React.FC<{ className?: string }> {
  const k = (iconKey || '').toLowerCase();
  if (k.includes('heart')) return Heart;
  if (k.includes('shield')) return ShieldCheck;
  if (k.includes('building')) return Building2;
  if (k.includes('clock')) return Clock;
  if (k.includes('award')) return Award;
  if (k.includes('user')) return Users;
  if (k.includes('sparkle')) return Sparkles;
  return Stethoscope;
}

export function formatDeduplicatedAddress(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of parts) {
    const val = (raw || '').trim();
    if (!val) continue;
    const segments = val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const seg of segments) {
      const key = seg.toLowerCase();
      if (seen.has(key)) continue;
      const existing = out.join(', ').toLowerCase();
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (existing && new RegExp(`(^|[,\\s])${escaped}($|[,\\s])`, 'i').test(existing)) {
        seen.add(key);
        continue;
      }
      seen.add(key);
      out.push(seg);
    }
  }
  return out.join(', ');
}

interface HospitalLandingTemplateProps {
  hospital: HospitalLandingData;
  branches: HospitalLandingBranch[];
  specialities?: HospitalLandingSpeciality[];
  doctors?: HospitalLandingDoctor[];
  counts?: HospitalLandingCounts;
  onBookAppointment: () => void;
  onBookBranch?: (branchSlug: string) => void;
  onBookSpeciality?: (specialitySlugOrId: string, branchSlug?: string) => void;
  onViewDoctor?: (doctorSlug: string) => void;
  onBookDoctor?: (doctorSlug: string, branchSlug?: string, specialitySlug?: string) => void;
  onNavigatePrivacy?: () => void;
  previewMode?: boolean;
  previewViewport?: 'desktop' | 'mobile';
}

const CONTAINER = 'max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8';
const SECTION_PAD = 'py-8 md:py-10';
const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical focus-visible:ring-offset-2';

export const HospitalLandingTemplate: React.FC<HospitalLandingTemplateProps> = ({
  hospital,
  branches,
  specialities = [],
  doctors = [],
  counts,
  onBookAppointment,
  onBookBranch,
  onBookSpeciality,
  onViewDoctor,
  onBookDoctor,
  onNavigatePrivacy,
  previewMode = false,
  previewViewport = 'desktop',
}) => {
  const isForcedMobile = previewMode && previewViewport === 'mobile';
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [focusImgFailed, setFocusImgFailed] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Search Modal / Drawer
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Branch Details & Terms Drawers
  const [viewingBranch, setViewingBranch] = useState<HospitalLandingBranch | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);

  // Appointment Finder state (cascading Branch -> Speciality -> Doctor)
  const [finderBranchSlug, setFinderBranchSlug] = useState('');
  const [finderSpecSlug, setFinderSpecSlug] = useState('');
  const [finderDoctorSlug, setFinderDoctorSlug] = useState('');
  const [finderBranchSpecs, setFinderBranchSpecs] = useState<HospitalLandingSpeciality[] | null>(null);
  const [finderBranchDocs, setFinderBranchDocs] = useState<HospitalLandingDoctor[] | null>(null);
  const [loadingFinderSpecs, setLoadingFinderSpecs] = useState(false);
  const [loadingFinderDocs, setLoadingFinderDocs] = useState(false);
  const [finderNotice, setFinderNotice] = useState('');

  // Doctors Section filters
  const [docFilterSpec, setDocFilterSpec] = useState('all');
  const [docFilterBranch, setDocFilterBranch] = useState('all');

  useEffect(() => setHeroImgFailed(false), [hospital.hero_image_url]);
  useEffect(() => setFocusImgFailed(false), [hospital.focus_image_url]);

  useEffect(() => {
    if (previewMode || typeof window === 'undefined') return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [previewMode]);

  // Fetch branch specialities when Appointment Finder branch changes
  useEffect(() => {
    if (previewMode || !finderBranchSlug || !hospital.slug) {
      setFinderBranchSpecs(null);
      setFinderBranchDocs(null);
      return;
    }
    let cancelled = false;
    setLoadingFinderSpecs(true);
    setFinderNotice('');
    fetch(
      apiUrl(
        `/api/catalyst/public/flow/${encodeURIComponent(hospital.slug)}/branches/${encodeURIComponent(finderBranchSlug)}/specialities`
      )
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.specialities) ? data.specialities : [];
        setFinderBranchSpecs(list);
      })
      .catch(() => {
        if (!cancelled) setFinderBranchSpecs(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingFinderSpecs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [finderBranchSlug, hospital.slug, previewMode]);

  // Fetch doctors for selected branch + speciality in Appointment Finder
  useEffect(() => {
    if (previewMode || !finderBranchSlug || !finderSpecSlug || !hospital.slug) {
      setFinderBranchDocs(null);
      return;
    }
    let cancelled = false;
    setLoadingFinderDocs(true);
    setFinderNotice('');
    fetch(
      apiUrl(
        `/api/catalyst/public/flow/${encodeURIComponent(hospital.slug)}/branches/${encodeURIComponent(finderBranchSlug)}/specialities/${encodeURIComponent(finderSpecSlug)}/doctors`
      )
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const raw = Array.isArray(data?.doctors) ? data.doctors : [];
        const mapped: HospitalLandingDoctor[] = raw.map((d: any) => ({
          id: String(d.id || ''),
          name: d.name || 'Doctor',
          slug: d.doctor_slug || d.slug || String(d.id || ''),
          avatar_url: d.avatar_url || null,
          speciality_name: d.speciality_name || null,
          experience_years: d.experience_years ?? null,
          qualification: d.qualification || null,
        }));
        setFinderBranchDocs(mapped);
      })
      .catch(() => {
        if (!cancelled) setFinderBranchDocs(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingFinderDocs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [finderBranchSlug, finderSpecSlug, hospital.slug, previewMode]);

  const quoteText = (hospital.quote || '').trim();
  const subtitleRaw = (hospital.subtitle || hospital.tagline || '').trim();
  const subtitleText =
    subtitleRaw && subtitleRaw.toLowerCase() !== (hospital.name || '').trim().toLowerCase()
      ? subtitleRaw
      : '';
  const aboutText = (hospital.about || hospital.description || '').trim();
  const focusText = (hospital.focus_text || '').trim();

  const rawHeroUrl = (hospital.hero_image_url || hospital.focus_image_url || '').trim();
  const rawLogoUrl = (hospital.logo_url || '').trim();
  const rawFocusImgUrl = (hospital.focus_image_url || '').trim();

  const hasHeroImage = Boolean(rawHeroUrl && isSafeRenderImageUrl(rawHeroUrl) && !heroImgFailed);
  const hasLogoImage = Boolean(rawLogoUrl && isSafeRenderImageUrl(rawLogoUrl));
  const hasFocusImage = Boolean(rawFocusImgUrl && isSafeRenderImageUrl(rawFocusImgUrl) && !focusImgFailed);

  const heroDescriptionText = useMemo(() => {
    if (subtitleText) return subtitleText;
    if (!aboutText) return '';
    const firstSentence = aboutText.split(/(?<=[.!?])\s+/)[0] || aboutText;
    return firstSentence.length > 155 ? `${firstSentence.slice(0, 152).trim()}...` : firstSentence;
  }, [aboutText, subtitleText]);

  const branchStates = Array.from(
    new Set(branches.map((b) => (b.state || '').trim()).filter(Boolean))
  );
  const locationPillText =
    branchStates.length > 0
      ? branchStates.join(', ')
      : formatDeduplicatedAddress([hospital.city, hospital.state]);

  const headlineText = quoteText || hospital.name || 'Healthcare';
  const headlineWords = headlineText.split(/\s+/).filter(Boolean);
  const lastWord = headlineWords.length > 1 ? headlineWords[headlineWords.length - 1] : '';
  const leadingWords =
    headlineWords.length > 1 ? headlineWords.slice(0, -1).join(' ') : headlineText;

  const docCount = counts?.active_doctors_count ?? doctors.length;
  const specCount = counts?.specialities_count ?? specialities.length;
  const branchCount = counts?.branches_count ?? branches.length;
  const statCards = [
    { label: docCount === 1 ? 'Active Doctor' : 'Active Doctors', value: docCount, icon: Users },
    { label: specCount === 1 ? 'Speciality' : 'Specialities', value: specCount, icon: Stethoscope },
    { label: branchCount === 1 ? 'Branch' : 'Branches', value: branchCount, icon: Building2 },
  ].filter((s) => s.value > 0);

  const adminHighlights = Array.isArray(hospital.highlights)
    ? hospital.highlights.filter((h) => h && (h.title || '').trim()).slice(0, 4)
    : [];

  const accreditations = Array.isArray(hospital.accreditations)
    ? hospital.accreditations.map((a) => String(a).trim()).filter(Boolean)
    : [];

  // Up to 3 real trust indicators for the hero left column
  const heroTrustIndicators: Array<{ label: string; icon: React.FC<{ className?: string }> }> = [];
  if (docCount > 0) {
    heroTrustIndicators.push({
      label: `${docCount} ${docCount === 1 ? 'Verified Specialist' : 'Verified Specialists'}`,
      icon: ShieldCheck,
    });
  }
  if (specCount > 0) {
    heroTrustIndicators.push({
      label: `${specCount} ${specCount === 1 ? 'Clinical Speciality' : 'Clinical Specialities'}`,
      icon: Stethoscope,
    });
  }
  if (branchCount > 0) {
    heroTrustIndicators.push({
      label: `${branchCount} ${branchCount === 1 ? 'Care Branch' : 'Care Branches'}`,
      icon: Building2,
    });
  }

  const primaryHours = branches.map((b) => (b.operating_hours || '').trim()).find(Boolean) || '';
  const primaryEmergency = branches.map((b) => (b.emergency_phone || '').trim()).find(Boolean) || '';

  const hasAboutSection = Boolean(aboutText || focusText || hasFocusImage || adminHighlights.length > 0 || accreditations.length > 0);
  const showKnowMore = aboutText.length > 260;

  const activeSocialLinks = SOCIAL_LABELS.map((item) => ({
    ...item,
    url: (hospital.social_links?.[item.key] || '').trim(),
  })).filter((item) => item.url.startsWith('https://'));

  // Appointment Finder options
  const finderSpecialityOptions = finderBranchSlug && finderBranchSpecs !== null ? finderBranchSpecs : specialities;
  const finderDoctorOptions = useMemo(() => {
    if (finderBranchSlug && finderSpecSlug && finderBranchDocs !== null) {
      return finderBranchDocs;
    }
    return doctors.filter((d) => {
      if (finderBranchSlug && d.branch_slugs && d.branch_slugs.length > 0) {
        if (!d.branch_slugs.includes(finderBranchSlug)) return false;
      }
      if (finderSpecSlug) {
        const matchedSpec = specialities.find(
          (s) => (s.slug || s.id) === finderSpecSlug || s.name.toLowerCase() === finderSpecSlug.toLowerCase()
        );
        const docSpecSlug = (d.speciality_slug || '').toLowerCase();
        const docSpecName = (d.speciality_name || '').toLowerCase();
        const targetSlug = finderSpecSlug.toLowerCase();
        const targetName = (matchedSpec?.name || '').toLowerCase();
        if (docSpecSlug !== targetSlug && docSpecName !== targetName) return false;
      }
      return true;
    });
  }, [doctors, finderBranchDocs, finderBranchSlug, finderSpecSlug, specialities]);

  const handleFinderBranchChange = (nextBranchSlug: string) => {
    setFinderBranchSlug(nextBranchSlug);
    setFinderSpecSlug('');
    setFinderDoctorSlug('');
    setFinderNotice('');
  };

  const handleFinderSpecChange = (nextSpecSlug: string) => {
    setFinderSpecSlug(nextSpecSlug);
    setFinderDoctorSlug('');
    setFinderNotice('');
  };

  const handleFindSlotsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFinderNotice('');
    if (finderDoctorSlug) {
      if (onBookDoctor) {
        onBookDoctor(finderDoctorSlug, finderBranchSlug || undefined, finderSpecSlug || undefined);
      } else {
        onBookAppointment();
      }
      return;
    }
    if (finderBranchSlug && finderSpecSlug) {
      if (onBookSpeciality) {
        onBookSpeciality(finderSpecSlug, finderBranchSlug);
      } else {
        onBookAppointment();
      }
      return;
    }
    if (finderBranchSlug) {
      if (onBookBranch) {
        onBookBranch(finderBranchSlug);
      } else {
        onBookAppointment();
      }
      return;
    }
    if (finderSpecSlug) {
      if (onBookSpeciality) {
        onBookSpeciality(finderSpecSlug);
      } else {
        onBookAppointment();
      }
      return;
    }
    if (branches.length > 0 && !finderBranchSlug) {
      setFinderNotice('Select a branch, speciality, or doctor—or proceed directly to booking.');
    }
    onBookAppointment();
  };

  // Doctors Section filtered list
  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      if (docFilterSpec !== 'all') {
        const sMatch =
          (doc.speciality_slug || '').toLowerCase() === docFilterSpec.toLowerCase() ||
          (doc.speciality_name || '').toLowerCase() === docFilterSpec.toLowerCase();
        if (!sMatch) return false;
      }
      if (docFilterBranch !== 'all') {
        const bMatch =
          (doc.branch_slugs || []).some((bs) => bs.toLowerCase() === docFilterBranch.toLowerCase()) ||
          (doc.branch_names || []).some((bn) => bn.toLowerCase() === docFilterBranch.toLowerCase());
        if (!bMatch) return false;
      }
      return true;
    });
  }, [docFilterBranch, docFilterSpec, doctors]);

  // Search results across doctors, specialities, branches
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        doctors: doctors.slice(0, 4),
        specialities: specialities.slice(0, 4),
        branches: branches.slice(0, 4),
      };
    }
    return {
      doctors: doctors.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.speciality_name || '').toLowerCase().includes(q) ||
          (d.qualification || '').toLowerCase().includes(q)
      ),
      specialities: specialities.filter((s) => s.name.toLowerCase().includes(q)),
      branches: branches.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          (b.city || '').toLowerCase().includes(q) ||
          (b.state || '').toLowerCase().includes(q) ||
          (b.address_line1 || '').toLowerCase().includes(q)
      ),
    };
  }, [branches, doctors, searchQuery, specialities]);

  // Data-driven Patient Information & Visiting Guide
  const patientGuideItems: Array<{ q: string; a: string }> = [];
  if (branches.length > 0) {
    const branchSummary = branches
      .map((b) => {
        const addr = formatDeduplicatedAddress([b.address_line1, b.city, b.state]);
        return addr ? `${b.name} (${addr})` : b.name;
      })
      .join(' · ');
    patientGuideItems.push({
      q: branches.length === 1 ? 'Where is the hospital located?' : 'Which branches can I visit?',
      a: `${hospital.name} serves patients at: ${branchSummary}.`,
    });
  }
  if (specialities.length > 0) {
    patientGuideItems.push({
      q: 'How do I book an appointment online?',
      a: `Use the Appointment Finder above or click "Book Appointment" to select your branch, speciality (${specialities
        .slice(0, 4)
        .map((s) => s.name)
        .join(', ')}${specialities.length > 4 ? ', and more' : ''}), doctor, and available time slot.`,
    });
  }
  if (primaryHours || primaryEmergency) {
    const parts: string[] = [];
    if (primaryHours) parts.push(`Operating hours: ${primaryHours}.`);
    if (primaryEmergency) parts.push(`Emergency helpline: ${primaryEmergency}.`);
    patientGuideItems.push({
      q: 'What are the visiting hours and emergency contact details?',
      a: parts.join(' '),
    });
  }
  if ((hospital.contact_phone || '').trim() || (hospital.contact_email || '').trim()) {
    const contactParts: string[] = [];
    if ((hospital.contact_phone || '').trim()) contactParts.push(`Phone: ${hospital.contact_phone}`);
    if ((hospital.contact_email || '').trim()) contactParts.push(`Email: ${hospital.contact_email}`);
    patientGuideItems.push({
      q: `How can I reach ${hospital.name} directly?`,
      a: contactParts.join(' · '),
    });
  }

  const hasFooterData = Boolean(
    (hospital.contact_phone || '').trim() ||
      (hospital.contact_email || '').trim() ||
      branches.length > 0 ||
      specialities.length > 0 ||
      activeSocialLinks.length > 0
  );

  const navLinks = [
    ...(hasAboutSection ? [{ id: 'about-section', label: 'About' }] : []),
    ...(specialities.length > 0 ? [{ id: 'specialities-section', label: 'Specialities' }] : []),
    ...(doctors.length > 0 ? [{ id: 'doctors-section', label: 'Doctors' }] : []),
    ...(branches.length > 0 ? [{ id: 'branches-section', label: 'Branches' }] : []),
    ...(patientGuideItems.length > 0 ? [{ id: 'patient-info-section', label: 'Patient Info' }] : []),
    ...(hasFooterData ? [{ id: 'contact-section', label: 'Contact' }] : []),
  ];

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      className={`min-h-screen bg-white text-editorial-ink font-sans flex flex-col ${
        previewMode ? 'pb-0' : 'pb-20 md:pb-0'
      }`}
    >
      {/* 1. Navigation Bar */}
      <header
        className={`${
          previewMode ? 'relative' : 'sticky top-0'
        } z-30 bg-white/95 backdrop-blur-md border-b border-ink-divider transition-shadow ${
          scrolled ? 'shadow-card' : ''
        }`}
      >
        <div className={`${CONTAINER} h-16 md:h-20 flex items-center justify-between gap-4`}>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className={`flex items-center gap-3 min-w-0 text-left rounded-lg ${FOCUS_RING}`}
          >
            {hasLogoImage ? (
              <img
                src={rawLogoUrl}
                alt={hospital.name}
                width={150}
                height={42}
                className="h-9 md:h-10 w-auto max-w-[160px] object-contain shrink-0"
              />
            ) : (
              <>
                <div
                  className="w-9 h-9 rounded-lg bg-editorial-navy text-white flex items-center justify-center font-semibold text-sm shrink-0"
                  aria-hidden="true"
                >
                  {(hospital.name || 'H').trim().slice(0, 2).toUpperCase()}
                </div>
                <span className="font-semibold text-base sm:text-lg text-editorial-ink truncate max-w-[160px] sm:max-w-[220px]">
                  {hospital.name}
                </span>
              </>
            )}
          </button>

          {navLinks.length > 0 && !isForcedMobile && (
            <nav className="hidden lg:flex items-center gap-6" aria-label="Hospital sections">
              {navLinks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`text-sm font-medium text-ink-body hover:text-clinical transition-colors rounded-md px-1 py-1 whitespace-nowrap ${FOCUS_RING}`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            {!previewMode && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search doctors, specialities, and branches"
                className={`w-10 h-10 rounded-full bg-canvas border border-ink-divider hover:border-clinical text-editorial-ink hover:text-clinical flex items-center justify-center transition-colors ${FOCUS_RING}`}
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onBookAppointment}
              className={`${
                isForcedMobile ? 'hidden' : 'hidden sm:inline-flex'
              } items-center gap-2 px-5 py-2.5 rounded-full bg-editorial-navy hover:bg-editorial-navyMid active:scale-[0.99] text-white text-sm font-semibold transition-all shadow-card whitespace-nowrap ${FOCUS_RING}`}
            >
              <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Book Appointment</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className={`${
                isForcedMobile ? 'inline-flex' : 'lg:hidden'
              } p-2.5 rounded-xl border border-ink-border text-editorial-ink hover:bg-canvas transition-colors ${FOCUS_RING}`}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && navLinks.length > 0 && (
          <div className="lg:hidden bg-white border-t border-ink-divider px-4 py-4 space-y-1">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className={`block w-full text-left px-4 py-3 rounded-xl text-base font-medium text-ink-body hover:bg-canvas hover:text-clinical transition-colors ${FOCUS_RING}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* 2. Hero Section + Overlapping Appointment Finder */}
      <section className="relative bg-canvas overflow-hidden">
        {/* Desktop Full-Bleed Right Photographic Composition (~58% width, 480-520px height) */}
        <div className="relative lg:min-h-[500px] lg:max-h-[520px] flex items-center">
          {/* Right-side dominant hospital photograph on desktop */}
          {!isForcedMobile && (
            <div className="hidden lg:block absolute inset-y-0 right-0 w-[58%] overflow-hidden">
              {hasHeroImage ? (
                <>
                  <img
                    src={rawHeroUrl}
                    alt={`${hospital.name} exterior`}
                    width={960}
                    height={520}
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover object-center block"
                  />
                  {/* Smooth left-edge gradient blend into canvas */}
                  <div
                    className="absolute inset-y-0 left-0 w-44 bg-gradient-to-r from-canvas via-canvas/75 to-transparent pointer-events-none"
                    aria-hidden="true"
                  />
                  {/* Subtle curved architectural arc */}
                  <svg
                    viewBox="0 0 120 520"
                    preserveAspectRatio="none"
                    className="absolute inset-y-0 left-12 h-full w-24 pointer-events-none text-white/40"
                    aria-hidden="true"
                  >
                    <path
                      d="M 110 0 Q 10 260 40 520"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  </svg>
                </>
              ) : (
                <div className="w-full h-full bg-surface-subtle border-l border-ink-divider flex flex-col items-center justify-center p-10 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-white border border-ink-divider flex items-center justify-center text-clinical shadow-subtle mb-3">
                    <Building2 className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-editorial-ink">
                    Hospital photograph not uploaded
                  </p>
                  <p className="text-xs text-editorial-muted mt-1 max-w-xs">
                    Upload a hero banner in Hospital Profile to feature your campus here.
                  </p>
                </div>
              )}

              {/* Floating Location Card over Hero Image */}
              {branches.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewingBranch(branches[0])}
                  className={`absolute z-20 bottom-16 right-8 min-w-[260px] max-w-[320px] bg-white/95 backdrop-blur-md hover:bg-white border border-ink-divider rounded-xl px-4 py-3 shadow-elevated flex items-center justify-between gap-4 text-left transition-all ${FOCUS_RING}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-clinical-soft text-clinical flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-editorial-ink truncate">
                        {locationPillText || branches[0].name}
                      </p>
                      <p className="text-xs text-editorial-muted truncate">
                        {branches[0].name}
                      </p>
                    </div>
                  </div>
                  <span className="w-8 h-8 rounded-full border border-ink-divider bg-canvas flex items-center justify-center shrink-0 text-editorial-navy">
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Hero Foreground Container (Left ~42-45% on desktop, stacked on mobile) */}
          <div className={`${CONTAINER} relative z-10 w-full py-8 lg:py-12 lg:pb-16`}>
            <div className={`${isForcedMobile ? '' : 'lg:w-[44%]'} space-y-4`}>
              <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.12em] text-editorial-muted">
                <span>
                  {hospital.name}
                  {locationPillText ? ` · ${locationPillText}` : ''}
                </span>
                <span className="h-px w-8 bg-ink-border" aria-hidden="true" />
              </div>

              <h1 className="font-semibold text-[32px] leading-[1.12] sm:text-[40px] lg:text-[44px] lg:leading-[1.08] tracking-[-0.025em] text-editorial-ink break-words">
                {leadingWords}{' '}
                {lastWord && <span className="text-clinical">{lastWord}</span>}
              </h1>

              {heroDescriptionText && (
                <p className="text-sm sm:text-base leading-[1.6] text-editorial-muted max-w-lg">
                  {heroDescriptionText}
                </p>
              )}

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onBookAppointment}
                  className={`group inline-flex items-center gap-2 px-6 py-3 rounded-full bg-editorial-navy hover:bg-editorial-navyMid active:scale-[0.99] text-white text-sm sm:text-base font-semibold transition-all shadow-card whitespace-nowrap ${FOCUS_RING}`}
                >
                  <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Book Appointment</span>
                  <ArrowRight
                    className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transform-none"
                    aria-hidden="true"
                  />
                </button>

                {doctors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => scrollToSection('doctors-section')}
                    className={`inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white border border-ink-border hover:border-clinical hover:text-clinical active:scale-[0.99] text-editorial-ink text-sm sm:text-base font-semibold transition-all shadow-subtle whitespace-nowrap ${FOCUS_RING}`}
                  >
                    <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Explore Doctors</span>
                  </button>
                )}
              </div>

              {/* 3 Compact Trust / Value Indicators (strictly from real hospital counts) */}
              {heroTrustIndicators.length > 0 && (
                <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs sm:text-sm text-ink-body">
                  {heroTrustIndicators.map((ind) => {
                    const IconComp = ind.icon;
                    return (
                      <div key={ind.label} className="inline-flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-white border border-ink-divider flex items-center justify-center text-clinical shadow-subtle shrink-0">
                          <IconComp className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <span className="font-medium text-editorial-ink">{ind.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Mobile / Forced-Mobile Hospital Photograph & Location Card */}
            <div className={`${isForcedMobile ? 'mt-6' : 'lg:hidden mt-6'}`}>
              <div className="relative rounded-2xl overflow-hidden shadow-card border border-ink-divider bg-surface-subtle">
                {hasHeroImage ? (
                  <img
                    src={rawHeroUrl}
                    alt={`${hospital.name} exterior`}
                    width={720}
                    height={380}
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-56 sm:h-72 object-cover block"
                  />
                ) : (
                  <div className="h-52 flex flex-col items-center justify-center p-6 text-center">
                    <Building2 className="w-8 h-8 text-clinical mb-2" aria-hidden="true" />
                    <p className="text-sm font-semibold text-editorial-ink">
                      Hospital photograph not uploaded
                    </p>
                  </div>
                )}
                {branches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setViewingBranch(branches[0])}
                    className={`w-full bg-white border-t border-ink-divider px-4 py-3 flex items-center justify-between gap-3 text-left ${FOCUS_RING}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-clinical-soft text-clinical flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-editorial-ink truncate">
                          {locationPillText || branches[0].name}
                        </p>
                        <p className="text-xs text-editorial-muted truncate">
                          {branches[0].name}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-editorial-navy shrink-0" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Horizontal Appointment Finder Bar */}
      <div className={`${CONTAINER} mt-4 lg:-mt-9 relative z-20 w-full`}>
        <form
          onSubmit={handleFindSlotsSubmit}
          className="bg-white rounded-2xl shadow-elevated border border-ink-divider px-5 py-4 sm:px-6 sm:py-5"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center">
            <div className="lg:col-span-3 px-1">
              <h2 className="text-base font-semibold text-editorial-ink">Book an Appointment</h2>
              <p className="text-xs text-editorial-muted mt-0.5">
                Find the right doctor and time for you
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* 1. Select Branch */}
              <div className="relative">
                <label htmlFor="finder-branch" className="sr-only">
                  Select Branch
                </label>
                <Building2
                  className="w-4 h-4 text-editorial-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  id="finder-branch"
                  value={finderBranchSlug}
                  onChange={(e) => handleFinderBranchChange(e.target.value)}
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-canvas border border-ink-border text-sm font-medium text-editorial-ink truncate cursor-pointer ${FOCUS_RING}`}
                >
                  <option value="">
                    {branches.length === 0 ? 'No branches available' : 'Select Branch'}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.slug || b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Select Speciality */}
              <div className="relative">
                <label htmlFor="finder-speciality" className="sr-only">
                  Select Speciality
                </label>
                <Stethoscope
                  className="w-4 h-4 text-editorial-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  id="finder-speciality"
                  value={finderSpecSlug}
                  disabled={loadingFinderSpecs}
                  onChange={(e) => handleFinderSpecChange(e.target.value)}
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-canvas border border-ink-border text-sm font-medium text-editorial-ink truncate cursor-pointer disabled:opacity-60 ${FOCUS_RING}`}
                >
                  <option value="">
                    {loadingFinderSpecs
                      ? 'Loading...'
                      : finderSpecialityOptions.length === 0
                      ? 'No specialities'
                      : 'Select Speciality'}
                  </option>
                  {finderSpecialityOptions.map((sp) => (
                    <option key={sp.id} value={sp.slug || sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Select Doctor */}
              <div className="relative">
                <label htmlFor="finder-doctor" className="sr-only">
                  Select Doctor
                </label>
                <Users
                  className="w-4 h-4 text-editorial-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  id="finder-doctor"
                  value={finderDoctorSlug}
                  disabled={loadingFinderDocs}
                  onChange={(e) => {
                    setFinderDoctorSlug(e.target.value);
                    setFinderNotice('');
                  }}
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-canvas border border-ink-border text-sm font-medium text-editorial-ink truncate cursor-pointer disabled:opacity-60 ${FOCUS_RING}`}
                >
                  <option value="">
                    {loadingFinderDocs
                      ? 'Loading...'
                      : finderDoctorOptions.length === 0
                      ? 'No doctors match'
                      : 'Select Doctor'}
                  </option>
                  {finderDoctorOptions.map((d) => (
                    <option key={d.id} value={d.slug}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="lg:col-span-2">
              <button
                type="submit"
                className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-editorial-navy hover:bg-editorial-navyMid active:scale-[0.99] text-white text-sm font-semibold transition-all shadow-card whitespace-nowrap ${FOCUS_RING}`}
              >
                <span>Find Slots</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
          {finderNotice && (
            <p className="text-xs text-editorial-muted mt-2.5 px-1">{finderNotice}</p>
          )}
        </form>
      </div>

      {/* Main Content Sections */}
      <main className="flex-1">
        {/* 4. Specialities Section */}
        {specialities.length > 0 && (
          <section id="specialities-section" className={`bg-white ${SECTION_PAD}`}>
            <div className={CONTAINER}>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
                <div>
                  <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-editorial-muted">
                    <span>Our Specialities</span>
                    <span className="h-px w-6 bg-ink-border" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold text-editorial-ink mt-1.5">
                    Comprehensive Care Across Specialities
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onBookAppointment}
                  className={`inline-flex items-center gap-1.5 text-sm font-semibold text-clinical hover:underline self-start sm:self-auto whitespace-nowrap ${FOCUS_RING}`}
                >
                  <span>View All Specialities</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div
                className={`grid ${
                  isForcedMobile
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
                } gap-3`}
              >
                {specialities.map((sp, idx) => {
                  const IconComp = getSpecialityIcon(sp.name);
                  const tintClass = SPECIALITY_CARD_TINTS[idx % SPECIALITY_CARD_TINTS.length];
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        onBookSpeciality ? onBookSpeciality(sp.slug || sp.id) : onBookAppointment()
                      }
                      className={`group ${tintClass} border border-ink-divider/80 hover:border-clinical/40 rounded-xl p-3.5 hover:-translate-y-0.5 active:scale-[0.99] transition-all motion-reduce:transform-none flex flex-col items-center justify-center text-center gap-2.5 min-h-[104px] ${FOCUS_RING}`}
                    >
                      <div className="w-9 h-9 rounded-lg bg-white text-editorial-navy border border-ink-divider/60 flex items-center justify-center group-hover:bg-editorial-navy group-hover:text-white transition-colors">
                        <IconComp className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <h3 className="font-semibold text-sm text-editorial-ink leading-snug break-words">
                        {sp.name}
                      </h3>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 5. Doctors Section */}
        {doctors.length > 0 && (
          <section id="doctors-section" className={`bg-canvas ${SECTION_PAD} border-t border-ink-divider`}>
            <div className={CONTAINER}>
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-5">
                <div>
                  <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-editorial-muted">
                    <span>Medical Team</span>
                    <span className="h-px w-6 bg-ink-border" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold text-editorial-ink mt-1.5">
                    Meet Our Doctors
                  </h2>
                </div>

                {/* Real Speciality & Branch Filters */}
                {(specialities.length > 1 || branches.length > 1) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {specialities.length > 1 && (
                      <select
                        aria-label="Filter doctors by speciality"
                        value={docFilterSpec}
                        onChange={(e) => setDocFilterSpec(e.target.value)}
                        className={`px-3 py-1.5 rounded-lg bg-white border border-ink-border text-xs sm:text-sm font-medium text-editorial-ink ${FOCUS_RING}`}
                      >
                        <option value="all">All Specialities</option>
                        {specialities.map((sp) => (
                          <option key={sp.id} value={sp.slug || sp.name}>
                            {sp.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {branches.length > 1 && (
                      <select
                        aria-label="Filter doctors by branch"
                        value={docFilterBranch}
                        onChange={(e) => setDocFilterBranch(e.target.value)}
                        className={`px-3 py-1.5 rounded-lg bg-white border border-ink-border text-xs sm:text-sm font-medium text-editorial-ink ${FOCUS_RING}`}
                      >
                        <option value="all">All Branches</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.slug || b.name}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {filteredDoctors.length === 0 ? (
                <div className="bg-white rounded-xl border border-ink-divider p-6 text-center space-y-2.5">
                  <p className="text-sm font-semibold text-editorial-ink">
                    No doctors match the selected filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDocFilterSpec('all');
                      setDocFilterBranch('all');
                    }}
                    className={`px-4 py-1.5 rounded-lg bg-editorial-navy text-white text-xs font-semibold ${FOCUS_RING}`}
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div
                  className={
                    isForcedMobile
                      ? 'flex flex-col gap-3.5'
                      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                  }
                >
                  {filteredDoctors.map((doc) => {
                    const initials = doc.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase();
                    const branchLabel = (doc.branch_names || []).filter(Boolean).join(', ');
                    return (
                      <div
                        key={doc.id}
                        className="bg-white border border-ink-divider rounded-xl p-4 shadow-subtle hover:shadow-card hover:border-clinical/40 transition-all flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start gap-3.5">
                            {doc.avatar_url && isSafeRenderImageUrl(doc.avatar_url) ? (
                              <img
                                src={doc.avatar_url}
                                alt={doc.name}
                                width={64}
                                height={64}
                                loading="lazy"
                                className="w-16 h-16 rounded-xl object-cover border border-ink-divider shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded-xl bg-clinical-soft text-clinical font-semibold text-lg flex items-center justify-center shrink-0">
                                {initials || 'DR'}
                              </div>
                            )}
                            <div className="min-w-0">
                              <h3 className="font-semibold text-base leading-snug text-editorial-ink break-words">
                                {doc.name}
                              </h3>
                              {doc.speciality_name && (
                                <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-clinical-soft text-xs font-semibold text-clinical">
                                  {doc.speciality_name}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1 text-xs text-editorial-muted">
                            {((doc.qualification || '').trim() || doc.experience_years != null) && (
                              <p className="flex items-center gap-1.5 text-ink-body">
                                <GraduationCap className="w-3.5 h-3.5 text-clinical shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {[
                                    (doc.qualification || '').trim(),
                                    doc.experience_years != null ? `${doc.experience_years}+ yrs exp` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </p>
                            )}
                            {branchLabel && (
                              <p className="flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-ink-icon shrink-0" aria-hidden="true" />
                                <span className="truncate">{branchLabel}</span>
                              </p>
                            )}
                          </div>

                          <DoctorSocialLinks doctor={doc} />
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-ink-divider">
                          <button
                            type="button"
                            onClick={() =>
                              onViewDoctor
                                ? onViewDoctor(doc.slug)
                                : onBookDoctor
                                ? onBookDoctor(doc.slug)
                                : onBookAppointment()
                            }
                            className={`py-2 px-3 rounded-lg bg-white border border-ink-border hover:border-clinical text-editorial-ink hover:text-clinical text-xs font-semibold transition-colors ${FOCUS_RING}`}
                          >
                            View Profile
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onBookDoctor ? onBookDoctor(doc.slug) : onBookAppointment()
                            }
                            className={`py-2 px-3 rounded-lg bg-editorial-navy hover:bg-editorial-navyMid active:scale-[0.99] text-white text-xs font-semibold transition-colors ${FOCUS_RING}`}
                          >
                            Book Appointment
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 6. Branches Section */}
        {branches.length > 0 && (
          <section id="branches-section" className={`bg-white ${SECTION_PAD} border-t border-ink-divider`}>
            <div className={CONTAINER}>
              <div className="mb-5">
                <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-editorial-muted">
                  <span>Locations</span>
                  <span className="h-px w-6 bg-ink-border" aria-hidden="true" />
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold text-editorial-ink mt-1.5">
                  Our Branches
                </h2>
              </div>

              <div
                className={`grid ${
                  isForcedMobile
                    ? 'grid-cols-1'
                    : branches.length === 1
                    ? 'grid-cols-1 max-w-xl'
                    : branches.length === 2
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
                } gap-4`}
              >
                {branches.map((b) => {
                  const addr = formatDeduplicatedAddress([b.address_line1, b.city, b.state]);
                  const mapHref = (b.map_url || '').trim();
                  const branchSpecs = Array.isArray(b.specialities) ? b.specialities : [];
                  return (
                    <div
                      key={b.id}
                      className="bg-canvas border border-ink-divider rounded-xl p-4 shadow-subtle flex flex-col justify-between gap-3.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-base text-editorial-ink">{b.name}</h3>
                          {(b.emergency_phone || '').trim() && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-status-dangerBg border border-status-dangerBorder text-status-dangerInk text-xs font-semibold shrink-0">
                              Emergency
                            </span>
                          )}
                        </div>
                        {addr && (
                          <p className="text-xs sm:text-sm text-ink-body flex items-start gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-clinical shrink-0 mt-0.5" aria-hidden="true" />
                            <span>{addr}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-editorial-muted">
                          {b.phone && (
                            <span className="inline-flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5 text-clinical shrink-0" aria-hidden="true" />
                              <span>{b.phone}</span>
                            </span>
                          )}
                          {(b.operating_hours || '').trim() && (
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-clinical shrink-0" aria-hidden="true" />
                              <span>{b.operating_hours}</span>
                            </span>
                          )}
                        </div>
                        {branchSpecs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {branchSpecs.slice(0, 3).map((sp) => (
                              <span
                                key={sp.id}
                                className="px-2 py-0.5 rounded-md bg-white border border-ink-divider text-xs font-medium text-editorial-ink"
                              >
                                {sp.name}
                              </span>
                            ))}
                            {branchSpecs.length > 3 && (
                              <span className="px-1.5 py-0.5 text-xs text-editorial-muted">
                                +{branchSpecs.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-ink-divider">
                        <button
                          type="button"
                          onClick={() => setViewingBranch(b)}
                          className={`px-3.5 py-1.5 rounded-lg bg-white border border-ink-border hover:border-clinical text-editorial-ink hover:text-clinical text-xs font-semibold transition-colors ${FOCUS_RING}`}
                        >
                          View Branch
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onBookBranch && b.slug ? onBookBranch(b.slug) : onBookAppointment()
                          }
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-editorial-navy hover:bg-editorial-navyMid text-white text-xs font-semibold transition-colors ${FOCUS_RING}`}
                        >
                          <span>Book Appointment</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {mapHref.startsWith('https://') && (
                          <a
                            href={mapHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 text-xs font-semibold text-clinical hover:underline ml-auto ${FOCUS_RING}`}
                          >
                            <span>Directions</span>
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 7. About & Clinical Highlights (Navy Band) */}
        {hasAboutSection && (
          <section id="about-section" className={`bg-editorial-navy text-white ${SECTION_PAD}`}>
            <div className={`${CONTAINER} space-y-5`}>
              <div>
                <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-clinical-border">
                  <span>About Us</span>
                  <span className="h-px w-6 bg-white/30" aria-hidden="true" />
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold text-white mt-1.5 break-words">
                  About {hospital.name}
                </h2>
              </div>

              {(aboutText || focusText || hasFocusImage) && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  {aboutText && (
                    <div
                      className={`${
                        focusText || hasFocusImage ? 'lg:col-span-7' : 'lg:col-span-12'
                      } bg-white/10 rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4`}
                    >
                      <p
                        className={`text-sm sm:text-base leading-[1.65] text-white/95 whitespace-pre-line ${
                          !aboutExpanded && showKnowMore ? 'line-clamp-4' : ''
                        }`}
                      >
                        {aboutText}
                      </p>
                      {showKnowMore && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setAboutExpanded((p) => !p)}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-editorial-navy hover:bg-clinical-soft text-xs font-semibold transition-all ${FOCUS_RING}`}
                          >
                            <span>{aboutExpanded ? 'Show Less' : 'Know More'}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {(focusText || hasFocusImage) && (
                    <div
                      className={`${
                        aboutText ? 'lg:col-span-5' : 'lg:col-span-12'
                      } bg-white text-editorial-ink rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-subtle`}
                    >
                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-2 text-clinical text-xs font-semibold uppercase tracking-wider">
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Our Focus</span>
                        </div>
                        {focusText && (
                          <p className="text-sm text-ink-body leading-relaxed whitespace-pre-line">
                            {focusText}
                          </p>
                        )}
                      </div>
                      {hasFocusImage && (
                        <img
                          src={rawFocusImgUrl}
                          alt={`${hospital.name} clinical focus`}
                          width={480}
                          height={180}
                          loading="lazy"
                          onError={() => setFocusImgFailed(true)}
                          className="w-full h-36 object-cover rounded-lg"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {adminHighlights.length > 0 && (
                <div
                  className={`grid grid-cols-1 ${
                    isForcedMobile ? '' : 'sm:grid-cols-2 lg:grid-cols-4'
                  } gap-4`}
                >
                  {adminHighlights.map((hl, idx) => {
                    const HlIcon = getHighlightIcon(hl.icon);
                    return (
                      <div
                        key={`${hl.title}-${idx}`}
                        className="bg-white/10 rounded-xl p-5 flex items-start gap-3.5"
                      >
                        <div className="w-10 h-10 rounded-lg bg-white/15 text-white flex items-center justify-center shrink-0">
                          <HlIcon className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <p className="text-sm sm:text-base font-medium text-white leading-snug pt-1">
                          {hl.title}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {accreditations.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {accreditations.map((acc) => (
                    <span
                      key={acc}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 text-white text-xs font-semibold"
                    >
                      <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{acc}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 8. Patient Information & FAQs */}
        {patientGuideItems.length > 0 && (
          <section id="patient-info-section" className={`bg-canvas ${SECTION_PAD}`}>
            <div className={CONTAINER}>
              <div className="mb-5">
                <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-editorial-muted">
                  <span>Patient Guide</span>
                  <span className="h-px w-6 bg-ink-border" aria-hidden="true" />
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold text-editorial-ink mt-1.5">
                  Patient Information &amp; FAQs
                </h2>
              </div>

              <div className="max-w-4xl bg-white border border-ink-divider rounded-xl divide-y divide-ink-divider overflow-hidden">
                {patientGuideItems.map((item, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className={`w-full text-left px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-canvas/60 transition-colors ${FOCUS_RING}`}
                      >
                        <span className="flex items-center gap-2.5 text-sm sm:text-base font-medium text-editorial-ink">
                          <HelpCircle className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                          <span>{item.q}</span>
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-editorial-muted shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                      <div
                        className={`grid transition-all duration-200 ${
                          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <div className="px-4 sm:px-5 pb-3.5 pl-11 sm:pl-12 text-xs sm:text-sm text-ink-body leading-relaxed">
                            {item.a}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* 9. Compact 3-Column Footer */}
      {hasFooterData && (
        <footer id="contact-section" className="bg-editorial-navy text-white py-7 md:py-8">
          <div className={CONTAINER}>
            <div
              className={`grid grid-cols-1 ${
                isForcedMobile ? '' : 'md:grid-cols-12'
              } gap-6 pb-5 border-b border-white/15`}
            >
              {/* Col 1: Logo & Contact */}
              <div className={`${isForcedMobile ? '' : 'md:col-span-4'} space-y-2.5`}>
                {hasLogoImage ? (
                  <div className="bg-white rounded-lg px-2.5 py-1.5 inline-flex items-center">
                    <img
                      src={rawLogoUrl}
                      alt={hospital.name}
                      width={120}
                      height={30}
                      loading="lazy"
                      className="h-7 w-auto max-w-[140px] object-contain"
                    />
                  </div>
                ) : (
                  <h3 className="font-semibold text-base text-white break-words">
                    {hospital.name}
                  </h3>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-white/85 pt-0.5">
                  {hospital.contact_phone && (
                    <a
                      href={`tel:${hospital.contact_phone}`}
                      className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{hospital.contact_phone}</span>
                    </a>
                  )}
                  {hospital.contact_email && (
                    <a
                      href={`mailto:${hospital.contact_email}`}
                      className="inline-flex items-center gap-1.5 hover:text-white transition-colors break-all"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{hospital.contact_email}</span>
                    </a>
                  )}
                </div>

                {activeSocialLinks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {activeSocialLinks.map((item) => (
                      <a
                        key={item.key}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-xs text-white transition-colors"
                      >
                        <Globe className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* Col 2: Quick Links */}
              <div className={`${isForcedMobile ? '' : 'md:col-span-3'} space-y-2`}>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-clinical-border">
                  Quick Links
                </h4>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-white/85">
                  {navLinks.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => scrollToSection(item.id)}
                        className="hover:text-white transition-colors text-left"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={onBookAppointment}
                      className="hover:text-white transition-colors text-left font-medium"
                    >
                      Book Now
                    </button>
                  </li>
                </ul>
              </div>

              {/* Col 3: Specialities & Branches */}
              <div className={`${isForcedMobile ? '' : 'md:col-span-5'} grid grid-cols-1 sm:grid-cols-2 gap-4`}>
                {specialities.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-clinical-border">
                        Specialities
                      </h4>
                      {specialities.length > 3 && (
                        <button
                          type="button"
                          onClick={() => scrollToSection('specialities-section')}
                          className="text-xs text-clinical-border hover:text-white"
                        >
                          View All
                        </button>
                      )}
                    </div>
                    <ul className="space-y-1 text-xs text-white/85">
                      {specialities.slice(0, 3).map((sp) => (
                        <li key={sp.id}>
                          <button
                            type="button"
                            onClick={() =>
                              onBookSpeciality
                                ? onBookSpeciality(sp.slug || sp.id)
                                : onBookAppointment()
                            }
                            className="hover:text-white transition-colors text-left truncate max-w-full"
                          >
                            {sp.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {branches.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-clinical-border">
                        Branches
                      </h4>
                      {branches.length > 2 && (
                        <button
                          type="button"
                          onClick={() => scrollToSection('branches-section')}
                          className="text-xs text-clinical-border hover:text-white"
                        >
                          View All
                        </button>
                      )}
                    </div>
                    <ul className="space-y-1.5 text-xs text-white/85">
                      {branches.slice(0, 2).map((b) => {
                        const loc = formatDeduplicatedAddress([b.city, b.state]);
                        return (
                          <li key={b.id} className="truncate">
                            <button
                              type="button"
                              onClick={() => setViewingBranch(b)}
                              className="hover:text-white transition-colors text-left font-medium"
                            >
                              {b.name}
                            </button>
                            {loc && <span className="text-white/65"> · {loc}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-white/75">
              <span>© {new Date().getFullYear()} {hospital.name}</span>
              <div className="flex items-center gap-4">
                <a
                  href="/privacy"
                  onClick={(e) => {
                    if (onNavigatePrivacy) {
                      e.preventDefault();
                      onNavigatePrivacy();
                    }
                  }}
                  className="hover:text-white transition-colors"
                >
                  Privacy Policy
                </a>
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="hover:text-white transition-colors"
                >
                  Terms &amp; Conditions
                </button>
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Mobile Sticky Book Appointment Bar */}
      {!previewMode && (
        <div className="fixed bottom-0 left-0 right-0 z-30 md:hidden bg-white/95 backdrop-blur-md border-t border-ink-divider px-4 py-3">
          <DSButton
            variant="primary"
            size="md"
            fullWidth
            onClick={onBookAppointment}
            icon={<CalendarCheck className="w-4 h-4" aria-hidden="true" />}
          >
            Book Appointment
          </DSButton>
        </div>
      )}

      {/* Search Drawer */}
      <Drawer
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        title={`Search ${hospital.name}`}
        subtitle="Find doctors, clinical specialities, or hospital branches."
        size="md"
      >
        <div className="space-y-5 text-sm">
          <div className="relative">
            <Search
              className="w-4 h-4 text-editorial-muted absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search doctor name, speciality, or branch..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-canvas border border-ink-border text-sm text-editorial-ink"
            />
          </div>

          {searchResults.doctors.length === 0 &&
          searchResults.specialities.length === 0 &&
          searchResults.branches.length === 0 ? (
            <p className="text-sm text-editorial-muted py-6 text-center">
              No matching doctors, specialities, or branches found.
            </p>
          ) : (
            <div className="space-y-5">
              {searchResults.doctors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-editorial-muted">
                    Doctors ({searchResults.doctors.length})
                  </p>
                  {searchResults.doctors.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        if (onBookDoctor) onBookDoctor(d.slug);
                        else onBookAppointment();
                      }}
                      className="w-full text-left p-3 rounded-xl bg-canvas hover:bg-clinical-soft/60 border border-ink-divider flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-editorial-ink truncate">{d.name}</div>
                        <div className="text-xs text-editorial-muted truncate">
                          {[d.speciality_name, d.qualification].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              {searchResults.specialities.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-editorial-muted">
                    Specialities ({searchResults.specialities.length})
                  </p>
                  {searchResults.specialities.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        if (onBookSpeciality) onBookSpeciality(s.slug || s.id);
                        else onBookAppointment();
                      }}
                      className="w-full text-left p-3 rounded-xl bg-canvas hover:bg-clinical-soft/60 border border-ink-divider flex items-center justify-between gap-3 transition-colors"
                    >
                      <span className="font-semibold text-editorial-ink">{s.name}</span>
                      <ArrowRight className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              {searchResults.branches.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-editorial-muted">
                    Branches ({searchResults.branches.length})
                  </p>
                  {searchResults.branches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setViewingBranch(b);
                      }}
                      className="w-full text-left p-3 rounded-xl bg-canvas hover:bg-clinical-soft/60 border border-ink-divider flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-editorial-ink truncate">{b.name}</div>
                        <div className="text-xs text-editorial-muted truncate">
                          {formatDeduplicatedAddress([b.address_line1, b.city, b.state])}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Drawer>

      {/* Branch Details Drawer */}
      <Drawer
        isOpen={Boolean(viewingBranch)}
        onClose={() => setViewingBranch(null)}
        title={viewingBranch?.name || 'Branch Details'}
        subtitle={hospital.name}
        size="md"
      >
        {viewingBranch && (
          <div className="space-y-5 text-sm">
            {viewingBranch.image_url && isSafeRenderImageUrl(viewingBranch.image_url) && (
              <img
                src={viewingBranch.image_url}
                alt={viewingBranch.name}
                className="w-full h-48 object-cover rounded-xl"
              />
            )}
            <div className="space-y-3 bg-canvas border border-ink-divider rounded-xl p-4">
              {formatDeduplicatedAddress([
                viewingBranch.address_line1,
                viewingBranch.city,
                viewingBranch.state,
                viewingBranch.postal_code,
              ]) && (
                <p className="flex items-start gap-2.5 text-ink-body">
                  <MapPin className="w-4 h-4 text-clinical shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {formatDeduplicatedAddress([
                      viewingBranch.address_line1,
                      viewingBranch.city,
                      viewingBranch.state,
                      viewingBranch.postal_code,
                    ])}
                  </span>
                </p>
              )}
              {viewingBranch.operating_hours && (
                <p className="flex items-center gap-2.5 text-ink-body">
                  <Clock className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                  <span>{viewingBranch.operating_hours}</span>
                </p>
              )}
              {viewingBranch.phone && (
                <p className="flex items-center gap-2.5 text-ink-body">
                  <Phone className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                  <span>{viewingBranch.phone}</span>
                </p>
              )}
              {viewingBranch.email && (
                <p className="flex items-center gap-2.5 text-ink-body">
                  <Mail className="w-4 h-4 text-clinical shrink-0" aria-hidden="true" />
                  <span>{viewingBranch.email}</span>
                </p>
              )}
              {viewingBranch.emergency_phone && (
                <p className="flex items-center gap-2.5 font-semibold text-status-dangerInk">
                  <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Emergency: {viewingBranch.emergency_phone}</span>
                </p>
              )}
            </div>

            {viewingBranch.specialities && viewingBranch.specialities.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-editorial-muted">
                  Available Specialities
                </p>
                <div className="flex flex-wrap gap-2">
                  {viewingBranch.specialities.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        const bSlug = viewingBranch.slug || viewingBranch.id;
                        setViewingBranch(null);
                        if (onBookSpeciality) onBookSpeciality(sp.slug || sp.id, bSlug);
                        else onBookAppointment();
                      }}
                      className="px-3 py-1.5 rounded-full bg-clinical-soft text-clinical hover:bg-clinical hover:text-white text-xs font-semibold transition-colors"
                    >
                      {sp.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const bSlug = viewingBranch.slug || viewingBranch.id;
                  setViewingBranch(null);
                  if (onBookBranch) onBookBranch(bSlug);
                  else onBookAppointment();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-editorial-navy hover:bg-editorial-navyMid text-white text-sm font-semibold transition-colors"
              >
                <span>Book at This Branch</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              {viewingBranch.map_url && viewingBranch.map_url.startsWith('https://') && (
                <a
                  href={viewingBranch.map_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white border border-ink-border hover:border-clinical text-clinical text-sm font-semibold"
                >
                  <span>Get Directions</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Terms & Conditions Drawer */}
      <Drawer
        isOpen={termsOpen}
        onClose={() => setTermsOpen(false)}
        title="Terms & Conditions"
        subtitle={hospital.name}
        size="md"
      >
        <div className="space-y-4 text-sm text-ink-body leading-relaxed">
          <p>
            Online appointment requests submitted through {hospital.name} are scheduled in real time
            according to clinician availability at your selected branch.
          </p>
          <p>
            Please arrive at the selected branch prior to your scheduled consultation slot with any
            relevant medical records. For medical emergencies, please contact the branch emergency
            helpline or visit the nearest emergency department directly.
          </p>
        </div>
      </Drawer>
    </div>
  );
};
