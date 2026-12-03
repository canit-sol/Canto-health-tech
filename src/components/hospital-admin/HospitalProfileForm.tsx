import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Save,
} from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';
import { useToast } from '../common/Toast';
import { DSButton, DSCard, DSInput, DSSkeletonCard, DSTextarea } from '../design-system';

interface ChecklistItem {
  key: string;
  label: string;
  met: boolean;
}

interface HospitalProfileFormProps {
  hospitalId: string | number;
  token: string;
  onProfileSaved?: (updatedHospital: any) => void;
}

/**
 * Plain form (no live preview) for Hospital Admins to manage landing-page fields,
 * view the 3-item publish readiness checklist, and toggle publish state.
 */
export const HospitalProfileForm: React.FC<HospitalProfileFormProps> = ({
  hospitalId,
  token,
  onProfileSaved,
}) => {
  const { showToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [hospitalName, setHospitalName] = useState('');
  const [hospitalSlug, setHospitalSlug] = useState('');
  const [quote, setQuote] = useState('');
  const [about, setAbout] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [heroLayout, setHeroLayout] = useState<'image_right' | 'image_left'>('image_right');
  const [landingTemplate, setLandingTemplate] = useState('default');
  const [isPublished, setIsPublished] = useState(false);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);

  const isCatalystNumeric = /^\d+$/.test(String(hospitalId));
  const profileEndpoint = isCatalystNumeric
    ? `/api/catalyst/hospital-admin/hospitals/${hospitalId}/profile`
    : `/api/hospitals/${encodeURIComponent(String(hospitalId))}/profile`;

  const loadProfile = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(apiUrl(profileEndpoint), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to load hospital profile.');
      }
      const data = await res.json();
      const h = data.hospital || {};
      setHospitalName(h.name || '');
      setHospitalSlug(h.slug || '');
      setQuote(h.quote || '');
      setAbout(h.about || '');
      setHeroImageUrl(h.hero_image_url || '');
      setHeroLayout(h.hero_layout === 'image_left' ? 'image_left' : 'image_right');
      setLandingTemplate(h.landing_template || 'default');
      setIsPublished(Boolean(h.is_published));
      setChecklistItems(data.publish_checklist?.items || []);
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedHero = heroImageUrl.trim();
    if (trimmedHero && !trimmedHero.toLowerCase().startsWith('https://')) {
      setErrorMsg('Hero image URL must start with https:// (or leave blank for a typographic hero).');
      return;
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
          about,
          hero_image_url: trimmedHero,
          hero_layout: heroLayout,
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
      setQuote(h.quote || '');
      setAbout(h.about || '');
      setHeroImageUrl(h.hero_image_url || '');
      setHeroLayout(h.hero_layout === 'image_left' ? 'image_left' : 'image_right');
      setIsPublished(Boolean(h.is_published));
      setChecklistItems(data.publish_checklist?.items || []);

      if (onProfileSaved && h) {
        onProfileSaved(h);
      }

      showToast({
        type: 'success',
        title: 'Hospital Profile Saved',
        message: h.is_published
          ? 'Your hospital landing page is live.'
          : 'Profile saved. Page currently shows Coming Soon until published.',
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save hospital profile.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <DSSkeletonCard lines={4} />
        <DSSkeletonCard lines={3} />
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink">Hospital Profile &amp; Landing Page</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Customize what patients see at /{hospitalSlug || 'your-hospital'} before booking.
          </p>
        </div>

        {hospitalSlug && (
          <div className="flex items-center gap-2 shrink-0">
            <DSButton
              variant="secondary"
              size="sm"
              icon={<Copy className="w-3.5 h-3.5" />}
              onClick={() => {
                const url = `${window.location.origin}/${hospitalSlug}`;
                navigator.clipboard.writeText(url);
                showToast({ type: 'success', title: 'Link Copied', message: url });
              }}
            >
              Copy URL
            </DSButton>
            <a
              href={`/${hospitalSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-ink-divider bg-white hover:bg-cream-50 text-xs font-semibold text-ink transition-colors"
            >
              <span>Open Public Page</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Slug Read-only notice */}
      <DSCard surface="white" padding="md" className="rounded-[20px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-xs font-medium text-ink-muted block">Public Landing Slug (Read-Only)</span>
            <span className="font-mono text-sm font-semibold text-ink">
              /{hospitalSlug}
            </span>
          </div>
          <span className="text-xs text-ink-muted">
            Only Platform Super Admin can change a hospital slug.
          </span>
        </div>
      </DSCard>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-status-dangerBg border border-[#FECACA] text-sm text-status-dangerInk flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        {/* Landing Copy & Hero Fields */}
        <DSCard surface="white" padding="md" className="rounded-[20px] space-y-4">
          <div className="space-y-1.5">
            <DSTextarea
              id="hospital-profile-quote"
              label="Hero Quote / Tagline *"
              value={quote}
              onChange={(e) => setQuote(e.target.value)}
              rows={2}
              placeholder="Compassionate cardiac and multispeciality care built around your recovery."
            />
            <p className="text-xs text-ink-muted">
              Displayed in the hero card as plain text (HTML is stripped on save).
            </p>
          </div>

          <div className="space-y-1.5">
            <DSTextarea
              id="hospital-profile-about"
              label="About the Hospital"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              rows={4}
              placeholder="Share your clinical focus, specialist teams, or what patients can expect at your campus."
            />
            <p className="text-xs text-ink-muted">
              Optional. If left blank, the About section and About button are hidden on the landing page.
            </p>
          </div>

          <div className="space-y-1.5">
            <DSInput
              id="hospital-profile-hero-image"
              label="Hero Image URL (HTTPS)"
              type="url"
              value={heroImageUrl}
              onChange={(e) => setHeroImageUrl(e.target.value)}
              placeholder="https://example.com/hospital-building.jpg"
              leftIcon={<ImageIcon className="w-4 h-4" />}
            />
            <p className="text-xs text-ink-muted">
              Leave blank for a clean typographic hero. File upload via Stratus comes in Milestone 6.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1.5">
                Hero Layout
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['image_right', 'image_left'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setHeroLayout(opt)}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                      heroLayout === opt
                        ? 'bg-accent text-white border-accent'
                        : 'bg-white text-ink-body border-ink-divider hover:border-ink-muted'
                    }`}
                  >
                    {opt === 'image_right' ? 'Image Right' : 'Image Left'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-ink mb-1.5">
                Landing Template
              </label>
              <div className="px-3 py-2 rounded-xl border border-ink-divider bg-cream-50 text-xs font-medium text-ink-muted">
                {landingTemplate || 'default'} (standard template)
              </div>
            </div>
          </div>
        </DSCard>

        {/* Publishing Checklist & Status */}
        <DSCard surface="white" padding="md" className="rounded-[20px] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Globe className="w-4 h-4 text-ink-muted" />
                <span>Public Visibility</span>
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Unpublished hospitals show a Coming Soon page on all public links.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isPublished}
                disabled={!isPublished && !canPublishNow}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="w-4 h-4 rounded border-ink-divider text-accent focus:ring-accent disabled:opacity-50"
              />
              <span className="text-xs font-semibold text-ink">
                {isPublished ? 'Published (Live)' : 'Coming Soon'}
              </span>
            </label>
          </div>

          {/* 3-Item Readiness Checklist */}
          <div className="p-3.5 rounded-xl bg-cream-50 border border-ink-divider space-y-2">
            <p className="text-xs font-semibold text-ink">
              Publish Readiness Checklist
            </p>
            <ul className="space-y-1.5">
              {effectiveChecklist.map((item) => (
                <li key={item.key} className="flex items-center gap-2 text-xs">
                  {item.met ? (
                    <CheckCircle2 className="w-4 h-4 text-status-successInk shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-status-warningInk shrink-0" />
                  )}
                  <span className={item.met ? 'text-ink' : 'text-status-warningInk font-medium'}>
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

          <div className="flex justify-end">
            <DSButton
              type="submit"
              variant="primary"
              size="md"
              disabled={isSaving}
              icon={<Save className="w-4 h-4" />}
            >
              {isSaving ? 'Saving...' : 'Save Hospital Profile'}
            </DSButton>
          </div>
        </DSCard>
      </form>
    </div>
  );
};
