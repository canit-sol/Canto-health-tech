import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useRouter, Link } from '../../lib/router';
import { InitialsTile } from '../common/InitialsTile';
import { getDoctorBySlug } from '../../data/directoryService';
import { cantoDB } from '../../lib/supabaseClient';
import { Doctor, DoctorSocialLinks } from '../../types/database';
import { updatePageMeta } from '../../lib/seo';
import { 
  ArrowLeft, ExternalLink, X, Minus, AlertCircle, CheckCircle2 
} from 'lucide-react';

interface DoctorProfilePageProps {
  slug: string;
  onBookRealDoctor?: (doctor: Doctor) => void;
}

interface PreviewTileItem {
  id: string;
  platform: 'instagram' | 'youtube' | 'linkedin' | 'facebook';
  platformTitle: string;
  contentType: 'Post' | 'Video' | 'Page';
  url: string;
  embedUrl: string;
  embedWidth: number;
  embedHeight: number;
}

interface PlainLinkItem {
  id: string;
  platform: 'website' | 'instagram' | 'linkedin' | 'x' | 'youtube';
  label: string;
  url: string;
}

interface SocialDataResult {
  previewTiles: PreviewTileItem[];
  plainLinks: PlainLinkItem[];
}

const DAY_SPECS = [
  { dayIndex: 1, short: 'Mon', full: 'Monday' },
  { dayIndex: 2, short: 'Tue', full: 'Tuesday' },
  { dayIndex: 3, short: 'Wed', full: 'Wednesday' },
  { dayIndex: 4, short: 'Thu', full: 'Thursday' },
  { dayIndex: 5, short: 'Fri', full: 'Friday' },
  { dayIndex: 6, short: 'Sat', full: 'Saturday' },
  { dayIndex: 0, short: 'Sun', full: 'Sunday' },
];

const DEFAULT_SCHEDULE = [
  { day: 'Mon', morning: '9:00 AM to 1:00 PM', evening: '4:00 PM to 7:30 PM' },
  { day: 'Tue', morning: '9:00 AM to 1:00 PM' },
  { day: 'Wed', morning: '9:00 AM to 1:00 PM', evening: '4:00 PM to 7:30 PM' },
  { day: 'Thu', morning: '9:00 AM to 1:00 PM' },
  { day: 'Fri', morning: '9:00 AM to 1:00 PM', evening: '4:00 PM to 7:30 PM' },
  { day: 'Sat', morning: '10:00 AM to 1:00 PM' },
  { day: 'Sun', isOff: true },
];

function getKolkataDayOfWeek(): number {
  try {
    const kolkataDateStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
    return new Date(kolkataDateStr).getDay();
  } catch {
    return new Date().getDay();
  }
}

function extractSocialData(links?: DoctorSocialLinks, showPublic?: boolean): SocialDataResult {
  if (!showPublic || !links) return { previewTiles: [], plainLinks: [] };
  const previewTiles: PreviewTileItem[] = [];
  const plainLinks: PlainLinkItem[] = [];

  const cleanHttpsUrl = (raw: string | undefined): { trimmed: string; parsed: URL } | null => {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('https://')) return null;
    try {
      const parsed = new URL(trimmed);
      return { trimmed, parsed };
    } catch {
      return null;
    }
  };

  // 1. Featured Instagram Post or Reel
  if (links.instagram_post) {
    const res = cleanHttpsUrl(links.instagram_post);
    if (res && res.parsed.hostname.toLowerCase().includes('instagram.com')) {
      const match = res.trimmed.match(/instagram\.com\/(?:p|reel|tv)\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) {
        const code = match[1];
        const isReel = res.trimmed.includes('/reel/');
        const embedUrl = isReel
          ? `https://www.instagram.com/reel/${code}/embed`
          : `https://www.instagram.com/p/${code}/embed`;
        previewTiles.push({
          id: 'instagram-post',
          platform: 'instagram',
          platformTitle: 'Instagram',
          contentType: 'Post',
          url: res.trimmed,
          embedUrl,
          embedWidth: 340,
          embedHeight: 460,
        });
      }
    }
  }

  // 2. Featured YouTube Video
  if (links.youtube_video) {
    const res = cleanHttpsUrl(links.youtube_video);
    if (res) {
      const host = res.parsed.hostname.toLowerCase();
      if (host.includes('youtube.com') || host.includes('youtu.be')) {
        const match = res.trimmed.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (match && match[1]) {
          const videoId = match[1];
          previewTiles.push({
            id: 'youtube-video',
            platform: 'youtube',
            platformTitle: 'YouTube',
            contentType: 'Video',
            url: res.trimmed,
            embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0`,
            embedWidth: 360,
            embedHeight: 203,
          });
        }
      }
    }
  }

  // 3. Featured LinkedIn Post
  if (links.linkedin_embed) {
    let rawEmbed = links.linkedin_embed.trim();
    if (rawEmbed.toLowerCase().includes('<iframe')) {
      const match = rawEmbed.match(/src=["'](https:\/\/www\.linkedin\.com\/embed\/feed\/update\/[^"']+)["']/i);
      if (match && match[1]) {
        rawEmbed = match[1];
      }
    }
    if (rawEmbed.startsWith('https://www.linkedin.com/embed/feed/update/')) {
      previewTiles.push({
        id: 'linkedin-embed',
        platform: 'linkedin',
        platformTitle: 'LinkedIn',
        contentType: 'Post',
        url: rawEmbed,
        embedUrl: rawEmbed,
        embedWidth: 340,
        embedHeight: 440,
      });
    }
  }

  // 4. Facebook Page
  if (links.facebook) {
    const res = cleanHttpsUrl(links.facebook);
    if (res && res.parsed.hostname.toLowerCase().includes('facebook.com')) {
      const encodedHref = encodeURIComponent(res.trimmed);
      const embedUrl = `https://www.facebook.com/plugins/page.php?href=${encodedHref}&tabs=timeline&width=340&height=400&small_header=true&adapt_container_width=true&hide_cover=false&show_facepile=false`;
      previewTiles.push({
        id: 'facebook-page',
        platform: 'facebook',
        platformTitle: 'Facebook',
        contentType: 'Page',
        url: res.trimmed,
        embedUrl,
        embedWidth: 340,
        embedHeight: 400,
      });
    }
  }

  // Links that have no preview: show as ONE plain text line under the preview tiles
  if (links.website) {
    const res = cleanHttpsUrl(links.website);
    if (res) {
      plainLinks.push({
        id: 'website',
        platform: 'website',
        label: 'Website',
        url: res.trimmed,
      });
    }
  }

  if (links.instagram) {
    const res = cleanHttpsUrl(links.instagram);
    if (res && res.parsed.hostname.toLowerCase().includes('instagram.com')) {
      plainLinks.push({
        id: 'instagram-profile',
        platform: 'instagram',
        label: 'Instagram',
        url: res.trimmed,
      });
    }
  }

  if (links.linkedin) {
    const res = cleanHttpsUrl(links.linkedin);
    if (res && res.parsed.hostname.toLowerCase().includes('linkedin.com')) {
      plainLinks.push({
        id: 'linkedin-profile',
        platform: 'linkedin',
        label: 'LinkedIn',
        url: res.trimmed,
      });
    }
  }

  if (links.x) {
    const res = cleanHttpsUrl(links.x);
    if (res && (res.parsed.hostname.toLowerCase().includes('x.com') || res.parsed.hostname.toLowerCase().includes('twitter.com'))) {
      plainLinks.push({
        id: 'x-profile',
        platform: 'x',
        label: 'X',
        url: res.trimmed,
      });
    }
  }

  if (links.youtube) {
    const res = cleanHttpsUrl(links.youtube);
    if (res && (res.parsed.hostname.toLowerCase().includes('youtube.com') || res.parsed.hostname.toLowerCase().includes('youtu.be'))) {
      plainLinks.push({
        id: 'youtube-channel',
        platform: 'youtube',
        label: 'YouTube',
        url: res.trimmed,
      });
    }
  }

  return { previewTiles, plainLinks };
}

type TabType = 'about' | 'qualifications' | 'availability' | 'social-media';

export const DoctorProfilePage: React.FC<DoctorProfilePageProps> = ({ slug }) => {
  const { navigate } = useRouter();
  const doctor = useMemo(() => getDoctorBySlug(slug), [slug]);
  const [imgFailed, setImgFailed] = useState(false);
  const [isBioExpanded, setIsBioExpanded] = useState(false);

  // Social data
  const { previewTiles, plainLinks } = useMemo(() => {
    if (!doctor) return { previewTiles: [], plainLinks: [] };
    return extractSocialData(doctor.social_links, doctor.show_social_public);
  }, [doctor]);

  const hasSocialContent = previewTiles.length > 0 || plainLinks.length > 0;

  // Tabs sync with URL hash (#about, #qualifications, #availability, #social-media)
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '') as TabType;
      if (['about', 'qualifications', 'availability'].includes(hash)) return hash;
      if (hash === 'social-media' && hasSocialContent) return hash;
    }
    return 'about';
  });

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '') as TabType;
      if (['about', 'qualifications', 'availability'].includes(hash)) {
        setActiveTab(hash);
      } else if (hash === 'social-media' && hasSocialContent) {
        setActiveTab('social-media');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [hasSocialContent]);

  const handleSelectTab = (tab: TabType) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${tab}`);
    }
  };

  // Resolve Doctor Branches and Dynamic Selected Branch
  const allBranches = useMemo(() => cantoDB.getBranches(), []);
  const doctorBranches = useMemo(() => {
    if (!doctor || !doctor.branchNames || doctor.branchNames.length === 0) {
      const def = allBranches[0];
      return [{ id: def?.id || 'branch-1', name: def?.name || 'Main Branch', fee: doctor?.fee || 900 }];
    }
    return doctor.branchNames.map((bName) => {
      const found = allBranches.find((b) => b.name.toLowerCase() === bName.toLowerCase());
      return {
        id: found ? found.id : bName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: bName,
        fee: doctor.branchFees?.[bName] ?? doctor.fee,
      };
    });
  }, [doctor, allBranches]);

  const [selectedBranch, setSelectedBranch] = useState(doctorBranches[0]);

  // Sync selected branch if doctor changes
  useEffect(() => {
    setSelectedBranch(doctorBranches[0]);
  }, [doctorBranches]);

  const currentFee = selectedBranch?.fee ?? doctor?.fee ?? 900;

  // Picture-in-Picture floating preview window state
  const [activePipTile, setActivePipTile] = useState<PreviewTileItem | null>(null);
  const [pipLoaded, setPipLoaded] = useState(false);
  const [pipTimedOut, setPipTimedOut] = useState(false);
  const [isPipMinimized, setIsPipMinimized] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const triggerBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lastTriggerId = useRef<string | null>(null);

  // 8-second timeout for active PiP preview
  useEffect(() => {
    if (!activePipTile) {
      setPipLoaded(false);
      setPipTimedOut(false);
      return;
    }
    setPipLoaded(false);
    setPipTimedOut(false);
    const timer = setTimeout(() => {
      setPipTimedOut(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [activePipTile]);

  // Focus Close button on open
  useEffect(() => {
    if (activePipTile && !isPipMinimized) {
      const timer = setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [activePipTile, isPipMinimized]);

  // Close on Escape key
  useEffect(() => {
    if (!activePipTile) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClosePip();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePipTile]);

  const handleOpenPip = (tile: PreviewTileItem) => {
    lastTriggerId.current = tile.id;
    setIsPipMinimized(false);
    setActivePipTile(tile);
  };

  const handleClosePip = () => {
    const triggerId = lastTriggerId.current;
    setActivePipTile(null);
    setPipLoaded(false);
    setPipTimedOut(false);
    setIsPipMinimized(false);
    if (triggerId && triggerBtnRefs.current[triggerId]) {
      triggerBtnRefs.current[triggerId]?.focus();
    }
  };

  // Clean formatted name
  const formattedDoctorName = useMemo(() => {
    if (!doctor) return '';
    return doctor.name.startsWith('Dr.') ? doctor.name : `Dr. ${doctor.name}`;
  }, [doctor]);

  // Update dynamic SEO, Open Graph tags, and page title
  useEffect(() => {
    if (doctor) {
      updatePageMeta({
        title: `${formattedDoctorName} | CANTO Health Tech`,
        description: doctor.bio
          ? doctor.bio.slice(0, 160)
          : `Consult with ${formattedDoctorName}, ${doctor.speciality} practicing at ${doctor.hospitalName}.`,
        path: `/doctors/${doctor.slug}`,
      });
    } else {
      updatePageMeta({
        title: 'Doctor not found | CANTO Health Tech',
        description: 'The requested doctor profile could not be found.',
      });
    }
  }, [doctor, formattedDoctorName]);

  // Schema.org Physician structured data
  const schemaStructuredData = useMemo(() => {
    if (!doctor) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'Physician',
      name: formattedDoctorName,
      medicalSpecialty: doctor.speciality,
      hospitalAffiliation: {
        '@type': 'Hospital',
        name: doctor.hospitalName,
      },
    };
  }, [doctor, formattedDoctorName]);

  useEffect(() => {
    if (!schemaStructuredData) return;
    const scriptId = 'physician-schema-jsonld';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(schemaStructuredData);

    return () => {
      const el = document.getElementById(scriptId);
      if (el) el.remove();
    };
  }, [schemaStructuredData]);

  // Today's day of week in Asia/Kolkata
  const kolkataTodayIndex = useMemo(() => getKolkataDayOfWeek(), []);

  if (!doctor) {
    return (
      <div className="min-h-screen bg-white">
        <div className="max-w-2xl mx-auto px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-[#193638]">Doctor not found</h1>
          <p className="text-sm text-[#667A7B] mt-2">
            The profile you are looking for does not exist or has been relocated.
          </p>
          <Link
            to="/directory?type=doctors"
            className="mt-6 inline-block px-5 py-2.5 bg-[#0D817C] text-white rounded-xl text-sm font-medium hover:bg-[#0b6e6a]"
          >
            Back to directory
          </Link>
        </div>
      </div>
    );
  }

  // Resolve schedule blocks
  const scheduleBlocks: { branchName: string; schedule: { day: string; morning?: string; evening?: string; isOff?: boolean }[] }[] = [];
  if (doctor.weekly_schedule_override && Object.keys(doctor.weekly_schedule_override).length > 0) {
    Object.entries(doctor.weekly_schedule_override).forEach(([branchName, sched]) => {
      scheduleBlocks.push({ branchName, schedule: sched });
    });
  } else {
    scheduleBlocks.push({
      branchName: doctor.branchNames?.[0] || doctor.hospitalName,
      schedule: DEFAULT_SCHEDULE,
    });
  }

  // Check if bio is long enough to warrant a collapse toggle
  const isBioLong = Boolean(doctor.bio && (doctor.bio.length > 280 || doctor.bio.includes('\n\n')));

  const bookingHref = `/book/date?doctor=${doctor.realDoctorId || doctor.id}&branch=${selectedBranch.id}`;

  return (
    <div className="min-h-screen bg-white pb-28 lg:pb-8">
      {/* =================================================================== */}
      {/* MAIN CONTAINER: max-width 1040px, centered                          */}
      {/* =================================================================== */}
      <div className="max-w-[1040px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        
        {/* ================================================================= */}
        {/* MOBILE VIEW (< 1024px): Single Column                             */}
        {/* ================================================================= */}
        <div className="lg:hidden mb-6">
          {/* Top small Back link */}
          <div className="mb-4">
            <Link
              to="/directory?type=doctors"
              onClick={(e) => {
                if (window.history.length > 1) {
                  e.preventDefault();
                  window.history.back();
                }
              }}
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#193638] hover:text-[#0D817C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D817C] rounded"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Link>
          </div>

          {/* Photo 120x120 on left + Name & 2 lines beside it */}
          <div className="flex items-start gap-4">
            <div className="w-[120px] h-[120px] rounded-[16px] overflow-hidden flex-shrink-0 bg-[#E6F4F1] border border-[#CCDCDA]">
              {doctor.avatar_url && !imgFailed ? (
                <img
                  src={doctor.avatar_url}
                  alt={formattedDoctorName}
                  className="w-full h-full object-cover"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <InitialsTile name={formattedDoctorName} size="md" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-[22px] sm:text-[24px] font-bold text-[#193638] leading-tight tracking-tight">
                {formattedDoctorName}
              </h1>
              {/* ONE muted 16px line */}
              <p className="text-[14px] sm:text-[15px] text-[#667A7B] font-normal leading-normal mt-1">
                {doctor.designation || 'Consultant'}, {doctor.speciality}, {doctor.experience} years of experience
              </p>
              {/* ONE muted 15px line */}
              <p className="text-[14px] text-[#667A7B] font-normal leading-normal mt-1">
                <Link
                  to={`/hospitals/${doctor.hospitalSlug}`}
                  className="text-[#193638] hover:underline font-medium"
                >
                  {doctor.hospitalName}, {selectedBranch.name}
                </Link>
                {' '}• Languages: {doctor.languages.join(', ')}
              </p>
            </div>
          </div>

          {/* Branch selector if > 1 branch */}
          {doctorBranches.length > 1 && (
            <div className="mt-4">
              <select
                aria-label="Select clinical branch"
                value={selectedBranch.id}
                onChange={(e) => {
                  const b = doctorBranches.find((x) => x.id === e.target.value);
                  if (b) setSelectedBranch(b);
                }}
                className="w-full h-[44px] px-3 rounded-xl border border-[#CCDCDA] bg-white text-[15px] font-medium text-[#193638] focus:outline-none focus:ring-2 focus:ring-[#0D817C]"
              >
                {doctorBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* DESKTOP VIEW (>= 1024px): Two Columns (240px Left / 1fr Right)    */}
        {/* ================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-10 items-start">
          
          {/* =============================================================== */}
          {/* LEFT COLUMN (240px wide on desktop): Photo, Branch, Button, Fee */}
          {/* =============================================================== */}
          <div className="hidden lg:flex flex-col w-[240px]">
            {/* Photo 240x240, 16px radius, initials fallback */}
            <div className="w-[240px] h-[240px] rounded-[16px] overflow-hidden bg-[#E6F4F1] border border-[#CCDCDA] flex-shrink-0 shadow-subtle">
              {doctor.avatar_url && !imgFailed ? (
                <img
                  src={doctor.avatar_url}
                  alt={formattedDoctorName}
                  className="w-full h-full object-cover"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <InitialsTile name={formattedDoctorName} size="lg" aspect="square" className="w-full h-full" />
              )}
            </div>

            {/* Branch selector: compact 44px dropdown, 15px text, ONLY if doctor practices at >1 branch */}
            {doctorBranches.length > 1 && (
              <div className="mt-3">
                <select
                  aria-label="Select practice branch"
                  value={selectedBranch.id}
                  onChange={(e) => {
                    const b = doctorBranches.find((x) => x.id === e.target.value);
                    if (b) setSelectedBranch(b);
                  }}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#CCDCDA] bg-white text-[15px] font-medium text-[#193638] focus:outline-none focus:ring-2 focus:ring-[#0D817C] cursor-pointer"
                >
                  {doctorBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Book appointment button: 48px, full width, navy #193638, Link component */}
            <div className="mt-3">
              {doctor.demo ? (
                <button
                  type="button"
                  disabled
                  className="w-full h-[48px] rounded-xl bg-[#193638]/50 text-white text-[15px] font-semibold cursor-not-allowed flex items-center justify-center"
                >
                  Booking opens soon
                </button>
              ) : (
                <Link
                  to={bookingHref}
                  className="w-full h-[48px] rounded-xl bg-[#193638] text-white text-[15px] font-semibold flex items-center justify-center hover:bg-[#122829] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D817C] shadow-subtle"
                >
                  Book appointment
                </Link>
              )}
            </div>

            {/* Fee line directly below button: "₹[fee] per consultation" */}
            <div className="text-center text-[15px] font-medium text-[#667A7B] mt-2">
              ₹{currentFee} per consultation
            </div>
          </div>

          {/* =============================================================== */}
          {/* RIGHT COLUMN: Back link, Name, Line 1, Line 2, Tabs, Content   */}
          {/* Clean plain text on white, no cards, no borders around column   */}
          {/* =============================================================== */}
          <div className="flex-1 min-w-0">
            {/* Top small "Back" link (14px, navy, arrow ← Back) replacing breadcrumb on desktop */}
            <div className="hidden lg:block mb-2">
              <Link
                to="/directory?type=doctors"
                onClick={(e) => {
                  if (window.history.length > 1) {
                    e.preventDefault();
                    window.history.back();
                  }
                }}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#193638] hover:text-[#0D817C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D817C] rounded"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </Link>
            </div>

            {/* Doctor Name (32px bold on desktop) */}
            <h1 className="hidden lg:block text-[32px] font-bold text-[#193638] leading-tight tracking-tight mt-1 mb-1">
              {formattedDoctorName}
            </h1>

            {/* ONE muted 16px line: [Designation], [Speciality], [Experience] years of experience */}
            <div className="hidden lg:block text-[16px] text-[#667A7B] font-normal leading-normal">
              {doctor.designation || 'Consultant'}, {doctor.speciality}, {doctor.experience} years of experience
            </div>

            {/* ONE muted 15px line: [Hospital name], [branch] link • Languages: [languages] */}
            <div className="hidden lg:block text-[15px] text-[#667A7B] font-normal leading-normal mt-1 mb-6">
              <Link
                to={`/hospitals/${doctor.hospitalSlug}`}
                className="text-[#193638] hover:underline font-medium"
              >
                {doctor.hospitalName}, {selectedBranch.name}
              </Link>
              {' '}• Languages: {doctor.languages.join(', ')}
            </div>

            {/* 4 UNDERLINE TABS (15px, active = navy text with 2px navy underline) */}
            <div className="border-b border-[#E2E8F0]">
              <div className="flex gap-6 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => handleSelectTab('about')}
                  className={`text-[15px] pb-2.5 transition-colors border-b-2 whitespace-nowrap focus:outline-none ${
                    activeTab === 'about'
                      ? 'text-[#193638] border-[#193638] font-semibold'
                      : 'text-[#667A7B] hover:text-[#193638] border-transparent font-medium'
                  }`}
                >
                  About
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTab('qualifications')}
                  className={`text-[15px] pb-2.5 transition-colors border-b-2 whitespace-nowrap focus:outline-none ${
                    activeTab === 'qualifications'
                      ? 'text-[#193638] border-[#193638] font-semibold'
                      : 'text-[#667A7B] hover:text-[#193638] border-transparent font-medium'
                  }`}
                >
                  Qualifications
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTab('availability')}
                  className={`text-[15px] pb-2.5 transition-colors border-b-2 whitespace-nowrap focus:outline-none ${
                    activeTab === 'availability'
                      ? 'text-[#193638] border-[#193638] font-semibold'
                      : 'text-[#667A7B] hover:text-[#193638] border-transparent font-medium'
                  }`}
                >
                  Availability
                </button>

                {hasSocialContent && doctor.show_social_public && (
                  <button
                    type="button"
                    onClick={() => handleSelectTab('social-media')}
                    className={`text-[15px] pb-2.5 transition-colors border-b-2 whitespace-nowrap focus:outline-none ${
                      activeTab === 'social-media'
                        ? 'text-[#193638] border-[#193638] font-semibold'
                        : 'text-[#667A7B] hover:text-[#193638] border-transparent font-medium'
                    }`}
                  >
                    Social media
                  </button>
                )}
              </div>
            </div>

            {/* ============================================================= */}
            {/* TAB CONTENT AREA (fixed min-height 240px)                     */}
            {/* ============================================================= */}
            <div className="min-h-[240px] pt-5">
              
              {/* TAB 1: ABOUT */}
              {activeTab === 'about' && (
                <div className="text-[15px] text-[#334155] leading-relaxed">
                  <div className={!isBioExpanded ? 'line-clamp-5' : ''}>
                    {doctor.bio ? (
                      doctor.bio.split('\n\n').map((paragraph, idx) => (
                        <p key={idx} className={idx > 0 ? 'mt-3' : ''}>
                          {paragraph}
                        </p>
                      ))
                    ) : (
                      <p>
                        {formattedDoctorName} is a dedicated healthcare specialist in {doctor.speciality} at {doctor.hospitalName}.
                      </p>
                    )}
                  </div>
                  {isBioLong && (
                    <button
                      type="button"
                      onClick={() => setIsBioExpanded(!isBioExpanded)}
                      className="text-[14px] font-semibold text-[#0D817C] hover:underline mt-2 inline-block focus:outline-none"
                    >
                      {isBioExpanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </div>
              )}

              {/* TAB 2: QUALIFICATIONS */}
              {activeTab === 'qualifications' && (
                <div className="text-[15px] text-[#334155] space-y-3">
                  {/* One line per degree: degree, institution, year */}
                  {doctor.qualifications_detail && doctor.qualifications_detail.length > 0 ? (
                    <div className="space-y-1.5">
                      {doctor.qualifications_detail.map((item, idx) => (
                        <div key={idx}>
                          {item.degree}, {item.institution}, {item.year}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div>{doctor.qualification}</div>
                  )}

                  {/* Registration line */}
                  <div className="pt-1">
                    {doctor.registration_number ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>
                          Medical council: {doctor.registration_council}. No. {doctor.registration_number}. Since {doctor.registration_year}.
                        </span>
                        {doctor.registration_verified && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E6F4F1] text-[#0D817C] text-[13px] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Registration verified
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[14px] text-[#667A7B]">
                        Registration details not provided
                      </div>
                    )}
                  </div>

                  {/* Awards as one comma-separated line */}
                  {doctor.awards && doctor.awards.length > 0 && (
                    <div className="pt-1">
                      <span className="font-medium text-[#193638]">Awards: </span>
                      {doctor.awards.join(', ')}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: AVAILABILITY */}
              {activeTab === 'availability' && (
                <div>
                  {/* On leave banner if present */}
                  {doctor.time_off_until && (
                    <div className="p-3 mb-4 rounded-xl bg-[#FEF3C7] border border-[#FDE68A] text-[14px] text-[#92400E] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" />
                      <span>
                        On leave until {doctor.time_off_until}. Consultations resume following this date.
                      </span>
                    </div>
                  )}

                  {/* Per-branch schedules with compact 7 rows of 28px (h-7) */}
                  <div className="space-y-5">
                    {scheduleBlocks.map((block, bIdx) => (
                      <div key={block.branchName || bIdx}>
                        {scheduleBlocks.length > 1 && (
                          <h4 className="text-[15px] font-semibold text-[#193638] mb-2">
                            {block.branchName}
                          </h4>
                        )}
                        <div className="space-y-0.5">
                          {block.schedule.map((row, idx) => {
                            const isToday = DAY_SPECS[idx]?.dayIndex === kolkataTodayIndex;
                            return (
                              <div
                                key={row.day}
                                className={`h-7 flex items-center px-2 text-[14px] rounded transition-colors ${
                                  isToday
                                    ? 'font-bold text-[#193638] bg-[#F1F5F9]'
                                    : 'text-[#334155]'
                                }`}
                              >
                                <span className="w-14 sm:w-16 flex-shrink-0">
                                  {DAY_SPECS[idx]?.short || row.day}
                                </span>
                                {row.isOff ? (
                                  <span className="text-[#94A3B8]">Off</span>
                                ) : (
                                  <div className="flex gap-4 sm:gap-6 flex-1">
                                    <span className="w-36 sm:w-44 truncate">
                                      {row.morning || '—'}
                                    </span>
                                    <span className="w-36 sm:w-44 truncate">
                                      {row.evening || '—'}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 14px Footnote */}
                  <p className="text-[14px] text-[#667A7B] mt-4">
                    Regular consultations follow the schedule above. Emergency walk-ins subject to clinical triage priority.
                  </p>
                </div>
              )}

              {/* TAB 4: SOCIAL MEDIA */}
              {activeTab === 'social-media' && hasSocialContent && (
                <div className="space-y-4">
                  {/* Small uniform preview tiles: 200px wide, 112px high */}
                  {previewTiles.length > 0 && (
                    <div className="flex flex-wrap gap-3">
                      {previewTiles.map((tile) => (
                        <div
                          key={tile.id}
                          className="w-[200px] h-[112px] bg-white border border-[#E2E8F0] rounded-[12px] p-4 flex flex-col justify-between shadow-subtle hover:border-[#CCDCDA] transition-colors"
                        >
                          <div>
                            <div className="text-[15px] font-semibold text-[#193638] leading-tight">
                              {tile.platformTitle}
                            </div>
                            <div className="text-[14px] text-[#667A7B] mt-0.5">
                              {tile.contentType}
                            </div>
                          </div>
                          <div>
                            <button
                              ref={(el) => {
                                triggerBtnRefs.current[tile.id] = el;
                              }}
                              type="button"
                              onClick={() => handleOpenPip(tile)}
                              className="text-[14px] font-semibold text-[#193638] hover:text-[#0D817C] focus:outline-none focus:ring-1 focus:ring-[#0D817C] rounded"
                            >
                              Show preview
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Plain text line: Also on ... */}
                  {plainLinks.length > 0 && (
                    <div className="text-[14px] text-[#193638] pt-1">
                      <span className="text-[#667A7B]">Also on </span>
                      {plainLinks.map((link, idx) => (
                        <React.Fragment key={link.id}>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#193638] hover:underline font-medium"
                          >
                            {link.label}
                          </a>
                          {idx < plainLinks.length - 1 && <span>, </span>}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {/* 13px shared note */}
                  <div className="text-[13px] text-[#667A7B] pt-2">
                    Shared by {formattedDoctorName} on their public profile
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* MOBILE FIXED BOTTOM BOOKING BAR (< 1024px)                          */}
      {/* =================================================================== */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E2E8F0] p-4 shadow-elevated">
        <div className="text-[14px] font-medium text-[#667A7B] text-center mb-1.5">
          ₹{currentFee} per consultation
        </div>
        {doctor.demo ? (
          <button
            type="button"
            disabled
            className="w-full h-[48px] rounded-xl bg-[#193638]/50 text-white text-[15px] font-semibold cursor-not-allowed flex items-center justify-center"
          >
            Booking opens soon
          </button>
        ) : (
          <Link
            to={bookingHref}
            className="w-full h-[48px] rounded-xl bg-[#193638] text-white text-[15px] font-semibold flex items-center justify-center hover:bg-[#122829] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D817C] shadow-subtle"
          >
            Book appointment
          </Link>
        )}
      </div>

      {/* =================================================================== */}
      {/* FLOATING PICTURE-IN-PICTURE PREVIEW WINDOW                         */}
      {/* =================================================================== */}
      {activePipTile && (
        <aside
          role="region"
          aria-label={`${activePipTile.platformTitle} preview`}
          className={`fixed z-50 transition-all duration-200 ease-out ${
            isPipMinimized
              ? 'bottom-20 right-4 lg:bottom-6 lg:right-6 w-72 bg-white rounded-xl shadow-elevated border border-[#CCDCDA] p-3 flex items-center justify-between'
              : 'bottom-20 right-4 lg:bottom-6 lg:right-6 w-[calc(100vw-32px)] sm:w-auto max-w-[400px] bg-white rounded-2xl shadow-elevated border border-[#CCDCDA] overflow-hidden flex flex-col'
          }`}
        >
          {isPipMinimized ? (
            <>
              <div className="flex items-center gap-2 truncate">
                <span className="text-sm font-semibold text-[#193638] truncate">
                  {activePipTile.platformTitle} {activePipTile.contentType}
                </span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPipMinimized(false)}
                  className="px-2 py-1 text-xs font-semibold text-[#0D817C] hover:bg-[#E6F4F1] rounded"
                >
                  Expand
                </button>
                <button
                  type="button"
                  onClick={handleClosePip}
                  aria-label="Close preview"
                  className="p-1 text-[#667A7B] hover:text-[#193638] rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Header */}
              <div className="px-4 py-2.5 bg-[#F8FAFA] border-b border-[#E2E8F0] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#193638] uppercase tracking-wider">
                  {activePipTile.platformTitle} {activePipTile.contentType}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsPipMinimized(true)}
                    aria-label="Minimize preview"
                    className="p-1 text-[#667A7B] hover:text-[#193638] rounded hover:bg-[#E2E8F0] transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={handleClosePip}
                    aria-label="Close preview"
                    className="p-1 text-[#667A7B] hover:text-[#193638] rounded hover:bg-[#E2E8F0] transition-colors focus:ring-2 focus:ring-[#0D817C]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Embed / Media Body */}
              <div
                className="relative bg-white flex items-center justify-center overflow-hidden"
                style={{
                  width: '100%',
                  minWidth: Math.min(activePipTile.embedWidth, 360),
                  height: activePipTile.embedHeight,
                }}
              >
                {!pipLoaded && !pipTimedOut && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#F8FAFA] text-xs text-[#667A7B]">
                    Loading preview...
                  </div>
                )}

                {pipTimedOut && !pipLoaded ? (
                  <div className="p-4 text-center">
                    <p className="text-xs text-[#667A7B] mb-2">
                      Preview could not be embedded directly.
                    </p>
                    <a
                      href={activePipTile.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D817C] hover:underline"
                    >
                      Open on {activePipTile.platformTitle}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ) : (
                  <iframe
                    src={activePipTile.embedUrl}
                    title={`${activePipTile.platformTitle} preview content`}
                    className="w-full h-full border-0"
                    onLoad={() => setPipLoaded(true)}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-2 bg-[#F8FAFA] border-t border-[#E2E8F0] flex items-center justify-between text-xs">
                <span className="text-[#667A7B]">External preview</span>
                <a
                  href={activePipTile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0D817C] hover:underline"
                >
                  Open on {activePipTile.platformTitle}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </>
          )}
        </aside>
      )}
    </div>
  );
};
