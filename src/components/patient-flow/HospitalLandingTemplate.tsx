import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Baby,
  Bone,
  Brain,
  Building2,
  CalendarCheck,
  Clock,
  ExternalLink,
  Globe,
  Heart,
  Mail,
  MapPin,
  Menu,
  Phone,
  ShieldCheck,
  Smile,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { DSButton } from '../design-system';

export interface HospitalLandingBranch {
  id: string;
  name: string;
  address_line1?: string | null;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  image_url?: string | null;
  map_url?: string | null;
}

export interface HospitalLandingHighlight {
  icon: string;
  title: string;
}

export interface HospitalLandingSpeciality {
  id: string;
  name: string;
  slug?: string;
}

export interface HospitalLandingDoctor {
  id: string;
  name: string;
  slug: string;
  avatar_url?: string | null;
  speciality_name?: string | null;
  experience_years?: number | null;
  qualification?: string | null;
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

export function formatDeduplicatedAddress(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of parts) {
    const val = (raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out.join(', ');
}

const CountUpNumber: React.FC<{ target: number }> = ({ target }) => {
  const [val, setVal] = useState(0);
  const ref = useRef<HTMLSpanElement | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (target <= 0) {
      setVal(0);
      return;
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setVal(target);
      return;
    }

    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVal(target);
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !started.current) {
          started.current = true;
          const duration = 650;
          const start = performance.now();
          const tick = (now: number) => {
            const p = Math.min(1, (now - start) / duration);
            setVal(Math.max(1, Math.round(p * target)));
            if (p < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [target]);

  return <span ref={ref}>{val}</span>;
};

interface HospitalLandingTemplateProps {
  hospital: HospitalLandingData;
  branches: HospitalLandingBranch[];
  specialities?: HospitalLandingSpeciality[];
  doctors?: HospitalLandingDoctor[];
  counts?: HospitalLandingCounts;
  onBookAppointment: () => void;
  onBookSpeciality?: (specialitySlugOrId: string) => void;
  onBookDoctor?: (doctorSlug: string) => void;
  previewMode?: boolean;
}

const CONTAINER = 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8';

export const HospitalLandingTemplate: React.FC<HospitalLandingTemplateProps> = ({
  hospital,
  branches,
  specialities = [],
  doctors = [],
  counts,
  onBookAppointment,
  onBookSpeciality,
  onBookDoctor,
  previewMode = false,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [focusImgFailed, setFocusImgFailed] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => setHeroImgFailed(false), [hospital.hero_image_url]);
  useEffect(() => setFocusImgFailed(false), [hospital.focus_image_url]);

  useEffect(() => {
    if (previewMode || typeof window === 'undefined') return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [previewMode]);

  const quoteText = (hospital.quote || '').trim();
  const subtitleRaw = (hospital.subtitle || '').trim();
  const subtitleText =
    subtitleRaw && subtitleRaw.toLowerCase() !== (hospital.name || '').trim().toLowerCase()
      ? subtitleRaw
      : '';
  const aboutText = (hospital.about || '').trim();
  const focusText = (hospital.focus_text || '').trim();

  const rawHeroUrl = (hospital.hero_image_url || '').trim();
  const rawLogoUrl = (hospital.logo_url || '').trim();
  const rawFocusImgUrl = (hospital.focus_image_url || '').trim();

  const hasHeroImage = Boolean(rawHeroUrl && isSafeRenderImageUrl(rawHeroUrl) && !heroImgFailed);
  const hasLogoImage = Boolean(rawLogoUrl && isSafeRenderImageUrl(rawLogoUrl));
  const hasFocusImage = Boolean(rawFocusImgUrl && isSafeRenderImageUrl(rawFocusImgUrl) && !focusImgFailed);

  const branchStates = Array.from(
    new Set(branches.map((b) => (b.state || '').trim()).filter(Boolean))
  );
  const locationPillText =
    branchStates.length > 0
      ? branchStates.join(', ')
      : formatDeduplicatedAddress([hospital.city, hospital.state]);

  // Split headline so the last word has a friendly navy squiggle underline
  const headlineText = quoteText || hospital.name || 'Healthcare';
  const headlineWords = headlineText.split(/\s+/).filter(Boolean);
  const lastWord = headlineWords.length > 1 ? headlineWords[headlineWords.length - 1] : '';
  const leadingWords =
    headlineWords.length > 1 ? headlineWords.slice(0, -1).join(' ') : headlineText;

  const docCount = counts?.active_doctors_count ?? doctors.length;
  const specCount = counts?.specialities_count ?? specialities.length;
  const branchCount = counts?.branches_count ?? branches.length;
  const statCards = [
    { label: 'Active Doctors', value: docCount, icon: Users },
    { label: 'Specialities', value: specCount, icon: Stethoscope },
    { label: 'Branches', value: branchCount, icon: Building2 },
  ].filter((s) => s.value > 0);

  const hasAboutSection = Boolean(aboutText || focusText || hasFocusImage);
  const showKnowMore = aboutText.length > 260;

  const activeSocialLinks = SOCIAL_LABELS.map((item) => ({
    ...item,
    url: (hospital.social_links?.[item.key] || '').trim(),
  })).filter((item) => item.url.startsWith('https://'));

  const hasFooterData = Boolean(
    (hospital.contact_phone || '').trim() ||
      (hospital.contact_email || '').trim() ||
      branches.length > 0 ||
      activeSocialLinks.length > 0
  );

  const navLinks = [
    ...(hasAboutSection ? [{ id: 'about-section', label: 'About' }] : []),
    ...(specialities.length > 0 ? [{ id: 'specialities-section', label: 'Specialities' }] : []),
    ...(doctors.length > 0 ? [{ id: 'doctors-section', label: 'Doctors' }] : []),
    ...(branches.length > 0 ? [{ id: 'branches-section', label: 'Branches' }] : []),
    ...(hasFooterData ? [{ id: 'contact-section', label: 'Contact' }] : []),
  ];

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (previewMode) {
    return (
      <div className="bg-canvas text-ink font-sans rounded-2xl border border-ink-divider overflow-hidden">
        <div className="bg-white border-b border-ink-divider px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {hasLogoImage ? (
              <img
                src={rawLogoUrl}
                alt={`${hospital.name} logo`}
                width={96}
                height={24}
                className="h-6 w-auto max-w-[96px] object-contain shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-md bg-accent text-white flex items-center justify-center font-semibold text-xs shrink-0">
                {(hospital.name || 'H').trim().slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="font-semibold text-xs text-ink truncate">
              {hospital.name || 'Hospital Name'}
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-accent text-white text-[10px] font-semibold shrink-0">
            Book Appointment
          </span>
        </div>

        <div className="p-4 grid grid-cols-12 gap-3 items-center bg-canvas">
          <div className="col-span-7 space-y-2">
            {locationPillText && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-semibold">
                <MapPin className="w-2.5 h-2.5" aria-hidden="true" />
                <span>{locationPillText}</span>
              </span>
            )}
            <h3 className="font-semibold text-sm leading-snug text-ink">
              {leadingWords} {lastWord && <span className="text-accent underline decoration-accent-border">{lastWord}</span>}
            </h3>
            {subtitleText && (
              <p className="text-xs text-ink-muted line-clamp-2">{subtitleText}</p>
            )}
          </div>
          <div className="col-span-5">
            {hasHeroImage ? (
              <img
                src={rawHeroUrl}
                alt={hospital.name}
                width={260}
                height={160}
                onError={() => setHeroImgFailed(true)}
                className="w-full h-24 object-cover rounded-2xl shadow-subtle"
              />
            ) : (
              <div className="w-full h-24 rounded-2xl bg-accent flex items-center justify-center p-3">
                {hasLogoImage ? (
                  <img src={rawLogoUrl} alt={hospital.name} className="max-h-12 w-auto object-contain" />
                ) : (
                  <Stethoscope className="w-8 h-8 text-white/80" aria-hidden="true" />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans flex flex-col pb-20 md:pb-0">
      {/* Sticky White Header */}
      <header
        className={`sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-ink-divider transition-shadow ${
          scrolled ? 'shadow-card' : ''
        }`}
      >
        <div className={`${CONTAINER} h-16 flex items-center justify-between gap-4`}>
          <div className="flex items-center gap-3 min-w-0">
            {hasLogoImage ? (
              <img
                src={rawLogoUrl}
                alt={`${hospital.name} logo`}
                width={160}
                height={40}
                className="h-10 w-auto max-w-[160px] object-contain shrink-0"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl bg-accent text-white flex items-center justify-center font-semibold text-sm shrink-0"
                aria-hidden="true"
              >
                {(hospital.name || 'H').trim().slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="font-semibold text-base sm:text-lg text-ink truncate">
              {hospital.name}
            </span>
          </div>

          {/* Desktop Center Nav */}
          {navLinks.length > 0 && (
            <nav className="hidden md:flex items-center gap-6" aria-label="Hospital sections">
              {navLinks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className="text-sm font-medium text-ink-body hover:text-accent transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBookAppointment}
              className="hidden sm:inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors shadow-xs"
            >
              <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Book Appointment</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-xl border border-ink-border text-ink hover:bg-canvas"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Hamburger Menu */}
        {mobileMenuOpen && navLinks.length > 0 && (
          <div className="md:hidden bg-white border-t border-ink-divider px-4 py-3 space-y-1">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="block w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium text-ink-body hover:bg-canvas hover:text-accent"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative bg-canvas overflow-hidden pt-10 pb-20 sm:pt-14 sm:pb-24">
        {/* Soft Decorative Blobs */}
        <div
          className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-accent/5 blur-2xl pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute top-10 right-0 w-96 h-96 rounded-full bg-accent-soft blur-3xl opacity-80 pointer-events-none"
          aria-hidden="true"
        />

        <div className={`${CONTAINER} relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center`}>
          {/* Left Column */}
          <div className="lg:col-span-6 space-y-5">
            {locationPillText && (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-ink-divider shadow-xs text-xs font-semibold text-accent uppercase tracking-wider">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{locationPillText}</span>
              </div>
            )}

            <h1 className="font-semibold text-3xl sm:text-4xl lg:text-[46px] leading-[1.14] text-ink">
              {leadingWords}{' '}
              {lastWord && (
                <span className="relative inline-block text-accent">
                  <span>{lastWord}</span>
                  <svg
                    viewBox="0 0 120 12"
                    fill="none"
                    className="absolute -bottom-1.5 left-0 w-full h-3 text-accent/40"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 8C28 2 52 11 78 5C96 1 110 7 118 4"
                      stroke="currentColor"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              )}
            </h1>

            {subtitleText && (
              <p className="text-sm sm:text-base text-ink-body leading-relaxed max-w-xl">
                {subtitleText}
              </p>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onBookAppointment}
                className="group inline-flex items-center gap-2.5 px-6 py-3.5 rounded-full bg-accent hover:bg-accent-hover text-white text-sm sm:text-base font-semibold transition-all shadow-card"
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
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-white border border-ink-border hover:border-accent text-ink hover:text-accent text-sm sm:text-base font-semibold transition-colors"
                >
                  <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Meet our doctors</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Blob/Arch Hero Image + Floating Cards */}
          <div className="lg:col-span-6 relative flex justify-center">
            <div className="relative w-full max-w-md">
              {hasHeroImage ? (
                <div className="rounded-[32px] rounded-tr-[96px] overflow-hidden shadow-elevated border-4 border-white bg-white">
                  <img
                    src={rawHeroUrl}
                    alt={hospital.name}
                    width={640}
                    height={480}
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-72 sm:h-80 object-cover block"
                  />
                </div>
              ) : (
                <div className="rounded-[32px] rounded-tr-[96px] bg-accent text-white h-72 sm:h-80 flex flex-col items-center justify-center p-8 shadow-elevated border-4 border-white">
                  {hasLogoImage ? (
                    <img
                      src={rawLogoUrl}
                      alt={hospital.name}
                      width={200}
                      height={80}
                      className="max-h-24 w-auto object-contain bg-white/95 p-3 rounded-2xl"
                    />
                  ) : (
                    <Stethoscope className="w-16 h-16 text-white/80" aria-hidden="true" />
                  )}
                  <span className="mt-4 text-sm font-medium text-white/85">
                    {hospital.name}
                  </span>
                </div>
              )}

              {/* Floating Trust Pills */}
              <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white border border-ink-divider shadow-card text-xs font-semibold text-ink absolute -bottom-4 -left-4 motion-safe:animate-pulse">
                <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span>No signup needed</span>
              </div>
              <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white border border-ink-divider shadow-card text-xs font-semibold text-ink absolute -top-3 -right-3">
                <Clock className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span>Pay at the hospital</span>
              </div>
            </div>
          </div>
        </div>

        {/* Wavy SVG Divider */}
        <svg
          viewBox="0 0 1440 56"
          fill="none"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 w-full h-10 sm:h-14 text-white"
          aria-hidden="true"
        >
          <path
            d="M0 24C240 56 480 0 720 24C960 48 1200 8 1440 28V56H0V24Z"
            fill="currentColor"
          />
        </svg>
      </section>

      {/* Stats Row overlapping hero bottom edge */}
      {statCards.length > 0 && (
        <section className="bg-white pb-8">
          <div className={`${CONTAINER} -mt-8 relative z-20`}>
            <div className={`grid grid-cols-1 sm:grid-cols-${statCards.length} gap-4`}>
              {statCards.map((stat) => {
                const IconComp = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="bg-white border border-ink-divider rounded-2xl p-5 shadow-card flex items-center gap-4 hover:-translate-y-0.5 transition-transform motion-reduce:transform-none"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                      <IconComp className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-2xl font-bold text-ink tabular-nums">
                        <CountUpNumber target={stat.value} />
                      </div>
                      <div className="text-sm font-medium text-ink-muted">{stat.label}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Main Content Sections */}
      <main className="flex-1 bg-white">
        {/* 1. About Section */}
        {hasAboutSection && (
          <section id="about-section" className="py-12 sm:py-16 border-b border-ink-divider">
            <div className={CONTAINER}>
              <div className="mb-8">
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                  About Us
                </span>
                <h2 className="text-2xl sm:text-3xl font-semibold text-ink mt-1">
                  About {hospital.name}
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {aboutText && (
                  <div
                    className={`${
                      focusText || hasFocusImage ? 'lg:col-span-7' : 'lg:col-span-12'
                    } bg-canvas border border-ink-divider rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-4`}
                  >
                    <p
                      className={`text-sm sm:text-base text-ink-body leading-relaxed whitespace-pre-line ${
                        !aboutExpanded && showKnowMore ? 'line-clamp-5' : ''
                      }`}
                    >
                      {aboutText}
                    </p>
                    {showKnowMore && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setAboutExpanded((p) => !p)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-ink-border text-sm font-semibold text-ink hover:border-accent hover:text-accent transition-colors"
                        >
                          <span>{aboutExpanded ? 'Show Less' : 'Know More'}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(focusText || hasFocusImage) && (
                  <div
                    className={`${
                      aboutText ? 'lg:col-span-5' : 'lg:col-span-12'
                    } bg-accent text-white rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-5 shadow-card`}
                  >
                    <div className="space-y-3">
                      <div className="inline-flex items-center gap-2 text-accent-soft text-sm font-semibold">
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>Our Focus</span>
                      </div>
                      {focusText && (
                        <p className="text-sm sm:text-base text-white/90 leading-relaxed whitespace-pre-line">
                          {focusText}
                        </p>
                      )}
                    </div>
                    {hasFocusImage ? (
                      <img
                        src={rawFocusImgUrl}
                        alt={`${hospital.name} clinical focus`}
                        width={400}
                        height={220}
                        loading="lazy"
                        onError={() => setFocusImgFailed(true)}
                        className="w-full h-44 object-cover rounded-2xl"
                      />
                    ) : hasLogoImage ? (
                      <div className="bg-white/95 rounded-2xl p-4 w-fit">
                        <img
                          src={rawLogoUrl}
                          alt={hospital.name}
                          width={140}
                          height={40}
                          loading="lazy"
                          className="h-9 w-auto object-contain"
                        />
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 2. Specialities Section */}
        {specialities.length > 0 && (
          <section id="specialities-section" className="py-12 sm:py-16 bg-canvas border-b border-ink-divider">
            <div className={CONTAINER}>
              <div className="mb-8">
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Clinical Care
                </span>
                <h2 className="text-2xl sm:text-3xl font-semibold text-ink mt-1">
                  Specialities
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {specialities.map((sp, idx) => {
                  const IconComp = getSpecialityIcon(sp.name);
                  const tiltClass = idx % 2 === 0 ? 'sm:rotate-1' : 'sm:-rotate-1';
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        onBookSpeciality
                          ? onBookSpeciality(sp.slug || sp.id)
                          : onBookAppointment()
                      }
                      className={`group text-left bg-white border border-ink-divider rounded-2xl p-5 shadow-subtle hover:shadow-card hover:-translate-y-1 hover:rotate-0 ${tiltClass} transition-all motion-reduce:transform-none flex items-center justify-between gap-4`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0 group-hover:bg-accent group-hover:text-white transition-colors">
                          <IconComp className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="font-semibold text-base text-ink truncate">
                          {sp.name}
                        </span>
                      </div>
                      <ArrowRight
                        className="w-4 h-4 text-ink-muted group-hover:text-accent group-hover:translate-x-1 transition-all shrink-0 motion-reduce:transform-none"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 3. Doctors Section */}
        {doctors.length > 0 && (
          <section id="doctors-section" className="py-12 sm:py-16 bg-white border-b border-ink-divider">
            <div className={CONTAINER}>
              <div className="mb-8">
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Medical Team
                </span>
                <h2 className="text-2xl sm:text-3xl font-semibold text-ink mt-1">
                  Meet Our Doctors
                </h2>
              </div>

              <div className="flex overflow-x-auto snap-x snap-mandatory gap-4 pb-2 md:grid md:grid-cols-2 lg:grid-cols-3 md:overflow-visible">
                {doctors.map((doc) => {
                  const initials = doc.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0])
                    .join('')
                    .toUpperCase();
                  return (
                    <div
                      key={doc.id}
                      className="min-w-[270px] snap-start bg-canvas border border-ink-divider rounded-3xl p-5 flex flex-col justify-between gap-4 hover:-translate-y-1 transition-transform motion-reduce:transform-none"
                    >
                      <div className="flex items-center gap-3.5">
                        {doc.avatar_url && isSafeRenderImageUrl(doc.avatar_url) ? (
                          <img
                            src={doc.avatar_url}
                            alt={doc.name}
                            width={56}
                            height={56}
                            loading="lazy"
                            className="w-14 h-14 rounded-full object-cover border-2 border-white shadow-xs shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-full bg-accent-soft text-accent font-semibold text-base flex items-center justify-center shrink-0">
                            {initials || 'DR'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="font-semibold text-base text-ink truncate">{doc.name}</h3>
                          {doc.speciality_name && (
                            <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-white border border-ink-divider text-xs font-medium text-accent">
                              {doc.speciality_name}
                            </span>
                          )}
                          {doc.experience_years != null && (
                            <p className="text-sm text-ink-muted mt-1">
                              {doc.experience_years}+ yrs experience
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onBookDoctor ? onBookDoctor(doc.slug) : onBookAppointment()
                        }
                        className="w-full py-2.5 px-4 rounded-full border border-accent text-accent hover:bg-accent hover:text-white text-sm font-semibold transition-colors"
                      >
                        Book
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 4. Branches Section */}
        {branches.length > 0 && (
          <section id="branches-section" className="py-12 sm:py-16 bg-canvas">
            <div className={CONTAINER}>
              <div className="mb-8">
                <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Locations
                </span>
                <h2 className="text-2xl sm:text-3xl font-semibold text-ink mt-1">
                  Our Branches
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {branches.map((b) => {
                  const addr = formatDeduplicatedAddress([b.address_line1, b.city, b.state]);
                  const mapHref = (b.map_url || '').trim();
                  return (
                    <div
                      key={b.id}
                      className="bg-white border border-ink-divider rounded-2xl p-6 shadow-subtle flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <h3 className="font-semibold text-lg text-ink">{b.name}</h3>
                        {addr && (
                          <p className="text-sm text-ink-body flex items-start gap-2">
                            <MapPin className="w-4 h-4 text-ink-icon shrink-0 mt-0.5" aria-hidden="true" />
                            <span>{addr}</span>
                          </p>
                        )}
                        {b.phone && (
                          <p className="text-sm text-ink-body flex items-center gap-2">
                            <Phone className="w-4 h-4 text-ink-icon shrink-0" aria-hidden="true" />
                            <span>{b.phone}</span>
                          </p>
                        )}
                      </div>

                      {mapHref.startsWith('https://') && (
                        <a
                          href={mapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline w-fit"
                        >
                          <span>Get directions</span>
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Navy Footer */}
      {hasFooterData && (
        <footer id="contact-section" className="bg-accent text-white py-10 mt-auto">
          <div className={`${CONTAINER} flex flex-col md:flex-row md:items-center justify-between gap-6 text-sm`}>
            <div className="space-y-2">
              <div className="font-semibold text-base text-white">{hospital.name}</div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-white/85">
                {hospital.contact_phone && (
                  <a href={`tel:${hospital.contact_phone}`} className="inline-flex items-center gap-2 hover:text-white">
                    <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{hospital.contact_phone}</span>
                  </a>
                )}
                {hospital.contact_email && (
                  <a href={`mailto:${hospital.contact_email}`} className="inline-flex items-center gap-2 hover:text-white">
                    <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{hospital.contact_email}</span>
                  </a>
                )}
              </div>
              {branches.length > 0 && (
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-white/80">
                  {branches.map((b) => {
                    const addr = formatDeduplicatedAddress([b.address_line1, b.city, b.state]);
                    if (!addr) return null;
                    return (
                      <span key={b.id}>
                        <strong className="text-white">{b.name}:</strong> {addr}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {activeSocialLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {activeSocialLinks.map((item) => (
                  <a
                    key={item.key}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-sm font-medium text-white transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </footer>
      )}

      {/* Mobile Sticky Book Appointment Bar */}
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
    </div>
  );
};
