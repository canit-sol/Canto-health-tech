import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Phone,
  Shield,
  User,
} from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';
import { useRouter } from '../../lib/router';
import { useToast } from '../common/Toast';
import { DSButton, DSFormGrid, DSInput, DSSkeletonCard, DSTextarea } from '../design-system';
import {
  FormCard,
  PageHeader,
  PreviewCard,
  StickySaveBar,
  UploadDropzone,
} from './ui';
import { HospitalFaqsManager } from './HospitalFaqsManager';

interface ChecklistItem {
  key: string;
  label: string;
  met: boolean;
}

interface SocialLinksState {
  [key: string]: string;
  website: string;
  instagram: string;
  facebook: string;
  linkedin: string;
  youtube: string;
}

interface HighlightItem {
  icon: string;
  title: string;
}

interface ProfileFormSnapshot {
  quote: string;
  subtitle: string;
  about: string;
  heroImageUrl: string;
  logoUrl: string;
  highlights: HighlightItem[];
  focusText: string;
  focusImageUrl: string;
  contactEmail: string;
  contactPhone: string;
  socialLinks: SocialLinksState;
  isPublished: boolean;
}

interface HospitalProfileFormProps {
  hospitalId: string | number;
  token: string;
  onProfileSaved?: (updatedHospital: any) => void;
  onDirtyChange?: (isDirty: boolean) => void;
}

const MAX_QUOTE_LENGTH = 150;
const MAX_SUBTITLE_LENGTH = 200;
const MAX_FOCUS_TEXT_LENGTH = 500;
const HIGHLIGHT_ICON_OPTIONS = [
  { value: 'stethoscope', label: 'Stethoscope' },
  { value: 'heart', label: 'Heart' },
  { value: 'shield', label: 'Shield' },
  { value: 'building', label: 'Building' },
  { value: 'clock', label: 'Clock' },
  { value: 'award', label: 'Award' },
  { value: 'users', label: 'Doctors / Team' },
  { value: 'sparkles', label: 'Sparkles' },
];

const EMPTY_SOCIAL_LINKS: SocialLinksState = {
  website: '',
  instagram: '',
  facebook: '',
  linkedin: '',
  youtube: '',
};

const EMPTY_SNAPSHOT: ProfileFormSnapshot = {
  quote: '',
  subtitle: '',
  about: '',
  heroImageUrl: '',
  logoUrl: '',
  highlights: [],
  focusText: '',
  focusImageUrl: '',
  contactEmail: '',
  contactPhone: '',
  socialLinks: EMPTY_SOCIAL_LINKS,
  isPublished: false,
};

const isValidImageUrlOrPath = (val: string) =>
  !val ||
  val.toLowerCase().startsWith('https://') ||
  val.startsWith('/api/catalyst/public/flow/media/');

/**
 * Hospital Profile & Settings workspace:
 * - PageHeader with Open Public Page (outlined) & Copy URL (filled navy)
 * - 62% / 38% desktop split (single column on mobile):
 *   Left: Read-only slug + Branding & Landing Content (side-by-side UploadDropzones + 150-char Hero Quote),
 *         About & Contact / 5 Social Links, Publishing checklist & toggle, Login & Security card.
 *   Right: Sticky live Landing Page Preview rendering the real HospitalLandingTemplate hero.
 * - Sticky bottom save bar with dirty tracking, Reset, Save Changes, and unsaved-changes leave guard.
 */
export const HospitalProfileForm: React.FC<HospitalProfileFormProps> = ({
  hospitalId,
  token,
  onProfileSaved,
  onDirtyChange,
}) => {
  const { showToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [hospitalName, setHospitalName] = useState('');
  const [hospitalSlug, setHospitalSlug] = useState('');
  const [hospitalCity, setHospitalCity] = useState('');
  const [hospitalState, setHospitalState] = useState('');
  const [branches, setBranches] = useState<any[]>([]);
  const [landingTemplate, setLandingTemplate] = useState('default');
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);

  // Editable Hospital Profile fields + saved snapshot for Reset & dirty state
  const [quote, setQuote] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [about, setAbout] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [focusText, setFocusText] = useState('');
  const [focusImageUrl, setFocusImageUrl] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [socialLinks, setSocialLinks] = useState<SocialLinksState>(EMPTY_SOCIAL_LINKS);
  const [isPublished, setIsPublished] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<ProfileFormSnapshot>(EMPTY_SNAPSHOT);

  // Separate Login & Security card state
  const [secUsername, setSecUsername] = useState('');
  const [secEmail, setSecEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSavingSecurity, setIsSavingSecurity] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [securitySuccess, setSecuritySuccess] = useState('');
  const [isGeneratingReset, setIsGeneratingReset] = useState(false);
  const [generatedResetUrl, setGeneratedResetUrl] = useState('');

  const isCatalystNumeric = /^\d+$/.test(String(hospitalId));
  const profileEndpoint = isCatalystNumeric
    ? `/api/catalyst/hospital-admin/hospitals/${hospitalId}/profile`
    : `/api/hospitals/${encodeURIComponent(String(hospitalId))}/profile`;

  const applySnapshot = (snap: ProfileFormSnapshot) => {
    setQuote(snap.quote);
    setSubtitle(snap.subtitle);
    setAbout(snap.about);
    setHeroImageUrl(snap.heroImageUrl);
    setLogoUrl(snap.logoUrl);
    setHighlights(snap.highlights.map((item) => ({ ...item })));
    setFocusText(snap.focusText);
    setFocusImageUrl(snap.focusImageUrl);
    setContactEmail(snap.contactEmail);
    setContactPhone(snap.contactPhone);
    setSocialLinks({ ...snap.socialLinks });
    setIsPublished(snap.isPublished);
  };

  const loadProfile = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [res, accountRes] = await Promise.all([
        fetch(apiUrl(profileEndpoint), { headers }),
        fetch(apiUrl('/api/auth/account'), { headers }).catch(() => null),
      ]);

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to load hospital profile.');
      }
      const data = await res.json();
      const h = data.hospital || {};
      setHospitalName(h.name || '');
      setHospitalSlug(h.slug || '');
      setHospitalCity(h.city || '');
      setHospitalState(h.state || '');
      setBranches(Array.isArray(data.branches) ? data.branches : []);
      setLandingTemplate(h.landing_template || 'default');
      setChecklistItems(data.publish_checklist?.items || []);

      const nextSnap: ProfileFormSnapshot = {
        quote: (h.quote || '').slice(0, MAX_QUOTE_LENGTH),
        subtitle: (h.subtitle || '').slice(0, MAX_SUBTITLE_LENGTH),
        about: h.about || '',
        heroImageUrl: h.hero_image_url || '',
        logoUrl: h.logo_url || '',
        highlights: Array.isArray(h.highlights) ? h.highlights.slice(0, 4) : [],
        focusText: (h.focus_text || '').slice(0, MAX_FOCUS_TEXT_LENGTH),
        focusImageUrl: h.focus_image_url || '',
        contactEmail: h.contact_email || '',
        contactPhone: h.contact_phone || '',
        socialLinks: {
          website: h.social_links?.website || '',
          instagram: h.social_links?.instagram || '',
          facebook: h.social_links?.facebook || '',
          linkedin: h.social_links?.linkedin || '',
          youtube: h.social_links?.youtube || '',
        },
        isPublished: Boolean(h.is_published),
      };
      setSavedSnapshot(nextSnap);
      applySnapshot(nextSnap);

      if (accountRes && accountRes.ok) {
        const accData = await accountRes.json().catch(() => ({}));
        if (accData.account) {
          setSecUsername(accData.account.username || '');
          setSecEmail(accData.account.email || '');
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to load hospital profile.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (hospitalId && token) {
      loadProfile();
    }
  }, [hospitalId, token]);

  const isDirty = useMemo(() => {
    return (
      quote !== savedSnapshot.quote ||
      subtitle !== savedSnapshot.subtitle ||
      about !== savedSnapshot.about ||
      heroImageUrl !== savedSnapshot.heroImageUrl ||
      logoUrl !== savedSnapshot.logoUrl ||
      JSON.stringify(highlights) !== JSON.stringify(savedSnapshot.highlights) ||
      focusText !== savedSnapshot.focusText ||
      focusImageUrl !== savedSnapshot.focusImageUrl ||
      contactEmail !== savedSnapshot.contactEmail ||
      contactPhone !== savedSnapshot.contactPhone ||
      isPublished !== savedSnapshot.isPublished ||
      socialLinks.website !== savedSnapshot.socialLinks.website ||
      socialLinks.instagram !== savedSnapshot.socialLinks.instagram ||
      socialLinks.facebook !== savedSnapshot.socialLinks.facebook ||
      socialLinks.linkedin !== savedSnapshot.socialLinks.linkedin ||
      socialLinks.youtube !== savedSnapshot.socialLinks.youtube
    );
  }, [
    quote,
    subtitle,
    about,
    heroImageUrl,
    logoUrl,
    highlights,
    focusText,
    focusImageUrl,
    contactEmail,
    contactPhone,
    socialLinks,
    isPublished,
    savedSnapshot,
  ]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  const effectiveChecklist = useMemo(() => {
    return checklistItems.map((item) =>
      item.key === 'quote'
        ? { ...item, met: quote.trim().length > 0 }
        : item
    );
  }, [checklistItems, quote]);

  const missingItems = useMemo(
    () => effectiveChecklist.filter((i) => !i.met).map((i) => i.label),
    [effectiveChecklist]
  );

  const canPublishNow = effectiveChecklist.length > 0 && missingItems.length === 0;

  const previewHospital = useMemo(
    () => ({
      id: String(hospitalId),
      name: hospitalName || 'Hospital Name',
      slug: hospitalSlug || 'hospital',
      logo_url: logoUrl || null,
      quote: quote || null,
      subtitle: subtitle || null,
      about: about || null,
      hero_image_url: heroImageUrl || null,
      highlights: highlights.filter((h) => h.title.trim()),
      focus_text: focusText || null,
      focus_image_url: focusImageUrl || null,
      contact_email: contactEmail || null,
      contact_phone: contactPhone || null,
      social_links: socialLinks,
      city: hospitalCity || null,
      state: hospitalState || null,
      landing_template: landingTemplate,
    }),
    [
      hospitalId,
      hospitalName,
      hospitalSlug,
      logoUrl,
      quote,
      subtitle,
      about,
      heroImageUrl,
      highlights,
      focusText,
      focusImageUrl,
      contactEmail,
      contactPhone,
      socialLinks,
      hospitalCity,
      hospitalState,
      landingTemplate,
    ]
  );

  const handleReset = () => {
    setErrorMsg('');
    applySnapshot(savedSnapshot);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (quote.trim().length > MAX_QUOTE_LENGTH) {
      setErrorMsg(`Hero Quote must be ${MAX_QUOTE_LENGTH} characters or fewer.`);
      return;
    }

    const trimmedHero = heroImageUrl.trim();
    const trimmedLogo = logoUrl.trim();
    if (!isValidImageUrlOrPath(trimmedHero)) {
      setErrorMsg('Hero banner image must be an uploaded file or start with https://.');
      return;
    }
    if (!isValidImageUrlOrPath(trimmedLogo)) {
      setErrorMsg('Hospital logo must be an uploaded file or start with https://.');
      return;
    }

    for (const [key, val] of Object.entries(socialLinks)) {
      const cleaned = val.trim();
      if (cleaned && !cleaned.toLowerCase().startsWith('https://')) {
        setErrorMsg(`Social media link (${key}) must start with https://.`);
        return;
      }
    }

    if (isPublished && !canPublishNow) {
      setErrorMsg(`Complete all requirements before publishing: ${missingItems.join(', ')}.`);
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch(apiUrl(profileEndpoint), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          quote,
          subtitle: subtitle.trim(),
          about,
          hero_image_url: trimmedHero,
          logo_url: trimmedLogo,
          highlights: highlights
            .filter((item) => item.title.trim())
            .slice(0, 4)
            .map((item) => ({ icon: item.icon || 'sparkles', title: item.title.trim().slice(0, 60) })),
          focus_text: focusText.trim(),
          focus_image_url: focusImageUrl.trim() || null,
          contact_email: contactEmail.trim(),
          contact_phone: contactPhone.trim(),
          social_links: {
            website: socialLinks.website.trim(),
            instagram: socialLinks.instagram.trim(),
            facebook: socialLinks.facebook.trim(),
            linkedin: socialLinks.linkedin.trim(),
            youtube: socialLinks.youtube.trim(),
          },
          landing_template: landingTemplate,
          is_published: isPublished,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail =
          typeof data.detail === 'string'
            ? data.detail
            : data.detail?.message || 'Unable to save hospital profile.';
        throw new Error(detail);
      }

      const h = data.hospital || {};
      const nextSnap: ProfileFormSnapshot = {
        quote: h.quote || '',
        subtitle: h.subtitle || '',
        about: h.about || '',
        heroImageUrl: h.hero_image_url || '',
        logoUrl: h.logo_url || '',
        highlights: Array.isArray(h.highlights) ? h.highlights.slice(0, 4) : [],
        focusText: h.focus_text || '',
        focusImageUrl: h.focus_image_url || '',
        contactEmail: h.contact_email || '',
        contactPhone: h.contact_phone || '',
        socialLinks: {
          website: h.social_links?.website || '',
          instagram: h.social_links?.instagram || '',
          facebook: h.social_links?.facebook || '',
          linkedin: h.social_links?.linkedin || '',
          youtube: h.social_links?.youtube || '',
        },
        isPublished: Boolean(h.is_published),
      };
      setSavedSnapshot(nextSnap);
      applySnapshot(nextSnap);
      setChecklistItems(data.publish_checklist?.items || []);

      if (onProfileSaved && h) {
        onProfileSaved(h);
      }

      showToast({
        type: 'success',
        title: 'Changes Saved',
        message: h.is_published
          ? 'Your hospital profile and landing page are live.'
          : 'Profile saved. Page currently shows Coming Soon until published.',
      });
    } catch (err: any) {
      const msg = err.message || 'Failed to save hospital profile.';
      setErrorMsg(msg);
      showToast({
        type: 'error',
        title: 'Save Failed',
        message: msg,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError('');
    setSecuritySuccess('');

    if (!secEmail.trim() || !secEmail.includes('@')) {
      setSecurityError('Please enter a valid login email address.');
      return;
    }
    if (newPassword) {
      if (!currentPassword) {
        setSecurityError('Enter your current password to change your password.');
        return;
      }
      if (newPassword.length < 8) {
        setSecurityError('New password must be at least 8 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setSecurityError('New password and confirmation do not match.');
        return;
      }
    }

    setIsSavingSecurity(true);
    try {
      const res = await fetch(apiUrl('/api/auth/account'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          username: secUsername.trim(),
          email: secEmail.trim(),
          ...(newPassword
            ? {
                current_password: currentPassword,
                new_password: newPassword,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to update security settings.');
      }

      if (data.account) {
        setSecUsername(data.account.username || '');
        setSecEmail(data.account.email || '');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSecuritySuccess(
        data.password_changed
          ? 'Login username, email, and password updated successfully.'
          : 'Login username and email updated successfully.'
      );
      showToast({
        type: 'success',
        title: 'Security Settings Saved',
        message: data.password_changed
          ? 'Your login credentials and password have been updated.'
          : 'Your login username and email have been updated.',
      });
    } catch (err: any) {
      setSecurityError(err.message || 'Failed to update security settings.');
    } finally {
      setIsSavingSecurity(false);
    }
  };

  const { navigate } = useRouter();
  const [isSigningOutAll, setIsSigningOutAll] = useState(false);

  const handleSignOutEverywhere = async () => {
    setIsSigningOutAll(true);
    setSecurityError('');
    try {
      await fetch(apiUrl('/api/auth/logout-all'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('canto_hospital_admin_session');
        sessionStorage.removeItem('canto_super_admin_session');
        sessionStorage.removeItem('canto_doctor_session');
        localStorage.removeItem('canto_session');
      }
      showToast({
        type: 'success',
        title: 'Signed Out Everywhere',
        message: 'All active sessions have been revoked.',
      });
      navigate('/login');
    } catch (err: any) {
      setSecurityError(err.message || 'Failed to sign out from all sessions.');
    } finally {
      setIsSigningOutAll(false);
    }
  };

  const handleGenerateResetLink = async () => {
    if (!secEmail.trim()) return;
    setIsGeneratingReset(true);
    setSecurityError('');
    setGeneratedResetUrl('');
    try {
      const res = await fetch(apiUrl('/api/auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: secEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to generate password reset link.');
      }
      if (data.reset_url) {
        setGeneratedResetUrl(`${window.location.origin}${data.reset_url}`);
      }
      showToast({
        type: 'success',
        title: 'Password Reset Link Ready',
        message: 'A 24-hour password reset link has been generated for your account.',
      });
    } catch (err: any) {
      setSecurityError(err.message || 'Could not generate reset link.');
    } finally {
      setIsGeneratingReset(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-5 pb-20">
        <DSSkeletonCard lines={2} />
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,62%)_minmax(0,38%)] gap-6">
          <div className="space-y-5">
            <DSSkeletonCard lines={5} />
            <DSSkeletonCard lines={4} />
          </div>
          <DSSkeletonCard lines={4} />
        </div>
      </div>
    );
  }

  return (
    <div className="pb-24">
      <PageHeader
        title="Hospital Profile & Settings"
        subtitle="Manage your hospital's branding, contact info, public visibility and login security."
        actions={
          hospitalSlug ? (
            <>
              <a
                href={`/${hospitalSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border border-ink-border bg-white hover:bg-canvas text-sm font-semibold text-ink inline-flex items-center gap-2 transition-colors shadow-subtle focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>Open Public Page</span>
                <ExternalLink className="w-4 h-4 text-ink-muted" aria-hidden="true" />
              </a>
              <DSButton
                type="button"
                variant="primary"
                size="md"
                icon={<Copy className="w-4 h-4" />}
                onClick={() => {
                  const url = `${window.location.origin}/${hospitalSlug}`;
                  navigator.clipboard.writeText(url);
                  showToast({ type: 'success', title: 'Link Copied', message: url });
                }}
              >
                Copy URL
              </DSButton>
            </>
          ) : undefined
        }
      />

      {errorMsg && (
        <div
          role="alert"
          className="mb-5 px-4 py-3 rounded-2xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2-column desktop split (62% / 38%), stacked single column on mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,62%)_minmax(0,38%)] gap-6 items-start">
        {/* LEFT COLUMN: Stacked Form Cards */}
        <div className="space-y-6 min-w-0">
          <form id="hospital-profile-form" onSubmit={handleSave} className="space-y-6">
            {/* Card 1: Public Landing Slug + Branding & Landing Content */}
            <FormCard noPadding>
              {/* Top Section: Read-only Public Landing Slug */}
              <div className="p-5 sm:p-6 border-b border-ink-divider">
                <label className="block text-sm font-semibold text-ink mb-2.5">
                  Public Landing Slug (Read-Only)
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-5">
                  <div className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-canvas-subtle border border-ink-divider/70 tabular-nums text-sm font-semibold text-ink truncate">
                    /{hospitalSlug}
                  </div>
                  <span
                    className="hidden sm:block w-px h-9 bg-ink-divider shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-sm text-ink-muted leading-snug sm:max-w-[230px]">
                    Only Platform Super Admin can change a hospital slug.
                  </p>
                </div>
              </div>

              {/* Lower Section: Branding & Landing Content */}
              <div className="p-5 sm:p-6 space-y-5">
                <div>
                  <h2 className="font-semibold text-[18px] sm:text-[20px] leading-snug tracking-[-0.01em] text-ink">
                    Branding &amp; Landing Content
                  </h2>
                  <p className="text-sm text-ink-muted mt-1 leading-relaxed">
                    Upload your hospital logo and hero banner, and customize the headline and overview.
                  </p>
                </div>

                {/* Two side-by-side UploadDropzone tiles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <UploadDropzone
                    label="Hospital Logo"
                    title="Upload Logo"
                    value={logoUrl}
                    onChange={setLogoUrl}
                    authToken={token}
                    aspect="logo"
                  />

                  <UploadDropzone
                    label="Hero Banner Image"
                    title="Upload Banner"
                    value={heroImageUrl}
                    onChange={setHeroImageUrl}
                    authToken={token}
                    aspect="banner"
                  />
                </div>

                {/* Hero Quote / Tagline with visible 150-char counter */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="hospital-profile-quote"
                    className="block text-sm font-semibold text-ink leading-snug"
                  >
                    Hero Quote / Tagline{' '}
                    <span className="text-status-dangerSolid font-bold" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <div className="relative">
                    <textarea
                      id="hospital-profile-quote"
                      rows={3}
                      maxLength={MAX_QUOTE_LENGTH}
                      value={quote}
                      onChange={(e) => setQuote(e.target.value.slice(0, MAX_QUOTE_LENGTH))}
                      placeholder="Compassionate cardiac and multispeciality care built around your recovery."
                      className="w-full bg-white text-ink text-base sm:text-sm font-sans placeholder:text-ink-muted/80 border border-ink-border rounded-xl px-3.5 pt-2.5 pb-7 resize-y min-h-[96px] transition-colors focus:outline-none focus:border-accent focus:ring-[3px] focus:ring-accent-vivid/35"
                    />
                    <span
                      aria-live="polite"
                      className={`absolute bottom-2.5 right-3.5 text-xs font-medium tabular-nums pointer-events-none ${
                        quote.length >= MAX_QUOTE_LENGTH
                          ? 'text-status-dangerInk font-semibold'
                          : 'text-ink-muted'
                      }`}
                    >
                      {quote.length} / {MAX_QUOTE_LENGTH}
                    </span>
                  </div>
                </div>

                {/* Optional Subtitle */}
                <DSInput
                  id="hospital-profile-subtitle"
                  label="Hero Subtitle (Optional)"
                  value={subtitle}
                  maxLength={MAX_SUBTITLE_LENGTH}
                  onChange={(e) => setSubtitle(e.target.value.slice(0, MAX_SUBTITLE_LENGTH))}
                  placeholder="24/7 multispeciality care across Chennai and Bengaluru."
                  helperText={`${subtitle.length} / ${MAX_SUBTITLE_LENGTH} characters. Plain text only; never repeats the hospital name.`}
                />

                {/* Optional Highlights (max 4) */}
                <div className="space-y-2.5 pt-2 border-t border-ink-divider">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-sm font-medium text-ink">
                      Hero Highlights (Optional, max 4)
                    </label>
                    {highlights.length < 4 && (
                      <button
                        type="button"
                        onClick={() =>
                          setHighlights((prev) => [...prev, { icon: 'sparkles', title: '' }])
                        }
                        className="px-3 py-1.5 rounded-lg border border-ink-border bg-white text-xs font-semibold text-accent hover:bg-accent-soft transition-colors"
                      >
                        + Add Highlight
                      </button>
                    )}
                  </div>
                  {highlights.length > 0 && (
                    <div className="space-y-2">
                      {highlights.map((hl, idx) => (
                        <div key={idx} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                          <select
                            aria-label={`Highlight ${idx + 1} icon`}
                            value={hl.icon}
                            onChange={(e) =>
                              setHighlights((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, icon: e.target.value } : item))
                              )
                            }
                            className="px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                          >
                            {HIGHLIGHT_ICON_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            maxLength={60}
                            value={hl.title}
                            onChange={(e) =>
                              setHighlights((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, title: e.target.value.slice(0, 60) } : item
                                )
                              )
                            }
                            placeholder="e.g. NABH Accredited Care"
                            className="flex-1 px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setHighlights((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="px-3 py-2 rounded-lg border border-ink-border text-xs font-semibold text-status-dangerInk hover:bg-status-dangerBg"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Our Focus Text & Optional Image */}
                <div className="space-y-4 pt-2 border-t border-ink-divider">
                  <DSTextarea
                    id="hospital-focus-text"
                    label="Our Focus Summary (Optional)"
                    value={focusText}
                    maxLength={MAX_FOCUS_TEXT_LENGTH}
                    onChange={(e) => setFocusText(e.target.value.slice(0, MAX_FOCUS_TEXT_LENGTH))}
                    rows={3}
                    placeholder="Advanced medical care, experienced specialists, and a commitment to your overall well-being."
                    helperText={`${focusText.length} / ${MAX_FOCUS_TEXT_LENGTH} characters. Shown inside the dark navy Our Focus card.`}
                  />

                  <UploadDropzone
                    label="Our Focus Image (Optional)"
                    title="Upload Focus Image"
                    value={focusImageUrl}
                    onChange={setFocusImageUrl}
                    authToken={token}
                  />
                </div>
              </div>
            </FormCard>

            {/* Card 2: About, Contact Info & Social Links */}
            <FormCard
              title="About, Contact & Social Links"
              subtitle="Displayed on your public hospital landing page and footer."
            >
              <div className="space-y-5">
                <DSTextarea
                  id="hospital-profile-about"
                  label="About the Hospital"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  rows={4}
                  placeholder="Share your clinical focus, specialist teams, or what patients can expect at your branches."
                  helperText="Optional. If left blank, the About section is hidden on the public page."
                />

                <DSFormGrid>
                  <DSInput
                    id="hospital-contact-email"
                    label="Contact Email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="care@hospital.in"
                    leftIcon={<Mail className="w-4 h-4" />}
                  />
                  <DSInput
                    id="hospital-contact-phone"
                    label="Contact Phone"
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 80 4000 1000"
                    leftIcon={<Phone className="w-4 h-4" />}
                  />
                </DSFormGrid>

                <div className="pt-4 border-t border-ink-divider space-y-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Social Media Links (Up to 5)
                  </p>
                  <DSFormGrid>
                    <DSInput
                      id="hospital-social-website"
                      label="Website URL"
                      type="url"
                      value={socialLinks.website}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, website: e.target.value }))
                      }
                      placeholder="https://www.yourhospital.in"
                      leftIcon={<Globe className="w-4 h-4" />}
                    />
                    <DSInput
                      id="hospital-social-instagram"
                      label="Instagram URL"
                      type="url"
                      value={socialLinks.instagram}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, instagram: e.target.value }))
                      }
                      placeholder="https://instagram.com/yourhospital"
                      leftIcon={<Globe className="w-4 h-4" />}
                    />
                    <DSInput
                      id="hospital-social-facebook"
                      label="Facebook URL"
                      type="url"
                      value={socialLinks.facebook}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, facebook: e.target.value }))
                      }
                      placeholder="https://facebook.com/yourhospital"
                      leftIcon={<Globe className="w-4 h-4" />}
                    />
                    <DSInput
                      id="hospital-social-linkedin"
                      label="LinkedIn URL"
                      type="url"
                      value={socialLinks.linkedin}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, linkedin: e.target.value }))
                      }
                      placeholder="https://linkedin.com/company/hospital"
                      leftIcon={<Globe className="w-4 h-4" />}
                    />
                    <DSInput
                      id="hospital-social-youtube"
                      label="YouTube URL"
                      type="url"
                      value={socialLinks.youtube}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, youtube: e.target.value }))
                      }
                      placeholder="https://youtube.com/@yourhospital"
                      leftIcon={<Globe className="w-4 h-4" />}
                    />
                  </DSFormGrid>
                </div>
              </div>
            </FormCard>

            {/* Card 3: Publishing */}
            <FormCard
              title="Publishing"
              subtitle="Unpublished hospitals show a Coming Soon page on all public links."
              headerRight={
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[40px] px-3 rounded-xl border border-ink-divider bg-white">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    disabled={!isPublished && !canPublishNow}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="w-4 h-4 rounded border-ink-border text-accent focus:ring-accent disabled:opacity-50"
                  />
                  <span className="text-sm font-semibold text-ink whitespace-nowrap">
                    {isPublished ? 'Published (Live)' : 'Coming Soon'}
                  </span>
                </label>
              }
            >
              <div className="p-4 rounded-xl bg-white border border-ink-divider space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  Publish Readiness Checklist
                </p>
                <ul className="space-y-2">
                  {effectiveChecklist.map((item) => (
                    <li key={item.key} className="flex items-center gap-2.5 text-sm">
                      {item.met ? (
                        <CheckCircle2
                          className="w-4 h-4 text-status-successInk shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="w-4 h-4 text-status-warningInk shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={
                          item.met ? 'text-ink' : 'text-status-warningInk font-medium'
                        }
                      >
                        {item.label}
                      </span>
                    </li>
                  ))}
                </ul>
                {!canPublishNow && (
                  <p className="text-xs text-status-warningInk pt-1">
                    Missing before publishing: {missingItems.join(', ')}.
                  </p>
                )}
              </div>
            </FormCard>
          </form>

          {/* Card 4: Separate Login & Security Card */}
          <form onSubmit={handleSaveSecurity}>
            <FormCard
              id="security-management-card"
              title="Login & Security"
              subtitle="Update your admin login username, email address, and account password."
              headerRight={
                <button
                  type="button"
                  disabled={isGeneratingReset || !secEmail}
                  onClick={handleGenerateResetLink}
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1.5 min-h-[36px]"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isGeneratingReset ? 'Generating...' : 'Forgot password? Generate reset link'}
                  </span>
                </button>
              }
            >
              <div className="space-y-5">
                {securityError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{securityError}</span>
                  </div>
                )}

                {securitySuccess && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-status-successBg border border-status-successBorder text-sm text-status-successInk flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{securitySuccess}</span>
                  </div>
                )}

                {generatedResetUrl && (
                  <div className="p-3.5 rounded-xl bg-white border border-ink-divider space-y-2 text-xs">
                    <p className="font-semibold text-ink">
                      24-Hour Password Reset Link Generated:
                    </p>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <code className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-ink-divider rounded-lg text-xs tabular-nums text-ink truncate">
                        {generatedResetUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(generatedResetUrl);
                          showToast({
                            type: 'success',
                            title: 'Reset Link Copied',
                            message: generatedResetUrl,
                          });
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border border-ink-divider hover:bg-canvas font-semibold text-ink inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                      <a
                        href={generatedResetUrl}
                        className="px-3 py-1.5 rounded-xl bg-accent text-white font-semibold hover:bg-accent-hover shrink-0"
                      >
                        Open
                      </a>
                    </div>
                  </div>
                )}

                <DSFormGrid>
                  <DSInput
                    id="security-username"
                    label="Login Username"
                    type="text"
                    value={secUsername}
                    onChange={(e) => setSecUsername(e.target.value)}
                    placeholder="e.g. apollo.admin"
                    leftIcon={<User className="w-4 h-4" />}
                  />
                  <DSInput
                    id="security-email"
                    label="Login Email"
                    type="email"
                    required
                    value={secEmail}
                    onChange={(e) => setSecEmail(e.target.value)}
                    placeholder="admin@hospital.in"
                    leftIcon={<Mail className="w-4 h-4" />}
                  />
                </DSFormGrid>

                <div className="pt-4 border-t border-ink-divider space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      Change Password (Optional)
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPasswords((v) => !v)}
                      className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1.5"
                    >
                      {showPasswords ? (
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{showPasswords ? 'Hide passwords' : 'Show passwords'}</span>
                    </button>
                  </div>

                  <DSFormGrid columns={3}>
                    <DSInput
                      id="security-current-password"
                      label="Current Password"
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Current password"
                      leftIcon={<Lock className="w-4 h-4" />}
                    />
                    <DSInput
                      id="security-new-password"
                      label="New Password"
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 characters"
                      leftIcon={<Lock className="w-4 h-4" />}
                    />
                    <DSInput
                      id="security-confirm-password"
                      label="Confirm Password"
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm password"
                      leftIcon={<Lock className="w-4 h-4" />}
                    />
                  </DSFormGrid>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <DSButton
                    type="button"
                    variant="secondary"
                    size="md"
                    isLoading={isSigningOutAll}
                    onClick={handleSignOutEverywhere}
                    icon={<LogOut className="w-4 h-4" />}
                  >
                    {isSigningOutAll ? 'Signing out...' : 'Sign out everywhere'}
                  </DSButton>
                  <DSButton
                    type="submit"
                    variant="secondary"
                    size="md"
                    isLoading={isSavingSecurity}
                    icon={<Shield className="w-4 h-4" />}
                  >
                    {isSavingSecurity ? 'Updating...' : 'Save Security Settings'}
                  </DSButton>
                </div>
              </div>
            </FormCard>
          </form>

          {/* Hospital-specific Editable FAQs */}
          <HospitalFaqsManager hospitalId={hospitalId} token={token} />
        </div>

        {/* RIGHT COLUMN: Sticky Live Landing Page Preview (moves below on mobile) */}
        <PreviewCard hospital={previewHospital} branches={branches} />
      </div>

      {/* Sticky Bottom Save Bar */}
      <StickySaveBar
        isDirty={isDirty}
        isSaving={isSaving}
        onReset={handleReset}
        formId="hospital-profile-form"
      />
    </div>
  );
};
