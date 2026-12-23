import React, { useState } from 'react';
import { Hospital } from '../../types/database';
import { generateHospitalSlug } from '../../lib/supabaseClient';
import { apiUrl } from '../../lib/apiConfig';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { useToast } from '../common/Toast';
import { useRouter } from '../../lib/router';
import {
  Building2,
  MapPin,
  UserCheck,
  CheckCircle2,
  Copy,
  ExternalLink,
  ArrowRight,
  Sparkles,
  AlertCircle,
  LayoutDashboard,
} from 'lucide-react';

interface AddHospitalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onHospitalAdded?: (newHospital: Hospital) => void;
}

export const AddHospitalModal: React.FC<AddHospitalModalProps> = ({
  isOpen,
  onClose,
  onHospitalAdded,
}) => {
  const { showToast } = useToast();
  const { navigate } = useRouter();

  // Form states (Step 1: Hospital + Initial Branch)
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 2: Add Hospital Admin prompt (can skip or submit)
  const [step, setStep] = useState<'hospital' | 'admin' | 'done'>('hospital');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminError, setAdminError] = useState('');
  const [isSubmittingAdmin, setIsSubmittingAdmin] = useState(false);

  // Result state
  const [createdHospital, setCreatedHospital] = useState<Hospital | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [adminInviteOutcome, setAdminInviteOutcome] = useState<{
    email: string;
    name: string;
    status?: string;
    error?: string | null;
  } | null>(null);

  const getSuperAdminToken = (): string => {
    try {
      const raw = sessionStorage.getItem('canto_developer_session');
      if (raw) return JSON.parse(raw).token || '';
    } catch {
      return '';
    }
    return '';
  };

  // Auto-generate slug & default main branch name
  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug || slug === generateHospitalSlug(name)) {
      setSlug(generateHospitalSlug(val));
    }
    if (!branchName || branchName === `${name} Main Branch`) {
      setBranchName(val ? `${val} Main Branch` : '');
    }
  };

  const handleCopy = (path: string, label = 'URL') => {
    const fullUrl = `${window.location.origin}${path}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(path);
    showToast({
      type: 'success',
      title: `${label} Copied`,
      message: `${fullUrl} copied to clipboard.`,
    });
    setTimeout(() => setCopiedUrl(null), 2500);
  };

  const handleCreateHospitalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      showToast({
        type: 'error',
        title: 'Validation Error',
        message: 'Please fill in Hospital Name, Official Email, and Contact Phone.',
      });
      return;
    }

    const token = getSuperAdminToken();
    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Your super admin session is missing. Please sign in again.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await fetch(apiUrl('/api/hospitals'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || undefined,
          description: description.trim() || undefined,
          logo_url: logoUrl.trim() || undefined,
          city: city.trim() || undefined,
          contact_email: contactEmail.trim(),
          contact_phone: contactPhone.trim(),
          initial_branch_name: branchName.trim() || undefined,
        }),
      });

      const backendData = await resp.json().catch(() => ({}));
      if (!resp.ok || !backendData.hospital?.id) {
        throw new Error(backendData.detail || 'Unable to create hospital.');
      }

      const newHosp: Hospital = {
        id: backendData.hospital.id,
        name: backendData.hospital.name || name.trim(),
        legal_name: `${name.trim()} Healthcare Private Limited`,
        license_number: 'PENDING',
        slug: backendData.hospital.slug,
        description: description.trim() || 'Premier healthcare facility.',
        logo_url: logoUrl.trim() || '',
        address: address.trim() || (city.trim() ? city.trim() : ''),
        contact_email: contactEmail.trim(),
        contact_phone: contactPhone.trim(),
        city: city.trim(),
        timezone: 'Asia/Kolkata',
        is_active: true,
        is_demo: false,
        status: 'active',
        admin_email: contactEmail.trim(),
        created_at: new Date().toISOString(),
      };

      setCreatedHospital(newHosp);
      if (onHospitalAdded) {
        onHospitalAdded(newHosp);
      }

      showToast({
        type: 'success',
        title: 'Hospital Created',
        message: `${newHosp.name} created (/${newHosp.slug}). Now invite a Hospital Admin or skip.`,
      });
      setStep('admin');
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Failed to Add Hospital',
        message: err?.message || 'Unable to save hospital to the database.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    if (!createdHospital?.id) return;
    if (!adminName.trim() || !adminEmail.trim()) {
      setAdminError('Please enter both Full Name and Email Address, or click Skip.');
      return;
    }

    const token = getSuperAdminToken();
    if (!token) {
      setAdminError('Super admin session expired. Please sign in again.');
      return;
    }

    setIsSubmittingAdmin(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(createdHospital.id)}/admins`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: adminName.trim(),
            email: adminEmail.trim(),
            phone: adminPhone.trim() || contactPhone.trim() || null,
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to create hospital administrator.');
      }

      setAdminInviteOutcome({
        name: data.admin?.name || adminName.trim(),
        email: data.admin?.email || adminEmail.trim(),
        status: data.email_status,
        error: data.email_error,
      });

      if (data.email_status === 'failed') {
        showToast({
          type: 'error',
          title: 'Admin Created — Email Failed',
          message: data.email_error || 'Could not deliver the invite email. Check SMTP settings.',
        });
      } else {
        showToast({
          type: 'success',
          title: 'Admin Invite Sent',
          message: `Setup email queued for ${data.admin?.email || adminEmail.trim()} (48h link).`,
        });
      }
      setStep('done');
    } catch (err: any) {
      setAdminError(err?.message || 'Unable to create hospital administrator.');
    } finally {
      setIsSubmittingAdmin(false);
    }
  };

  const handleResetAndClose = () => {
    setName('');
    setSlug('');
    setDescription('');
    setLogoUrl('');
    setAddress('');
    setCity('');
    setContactEmail('');
    setContactPhone('');
    setAdminName('');
    setAdminEmail('');
    setAdminPhone('');
    setAdminError('');
    setBranchName('');
    setBranchCode('');
    setCreatedHospital(null);
    setAdminInviteOutcome(null);
    setStep('hospital');
    onClose();
  };

  const drawerTitle =
    step === 'hospital'
      ? '+ Onboard New Hospital Tenant'
      : step === 'admin'
      ? 'Add Hospital Admin'
      : 'Hospital Onboarded!';

  return (
    <Drawer isOpen={isOpen} onClose={handleResetAndClose} title={drawerTitle} size="xl">
      {step === 'admin' && createdHospital ? (
        <div className="space-y-5 py-2 text-sm">
          <div className="p-4 bg-status-successBg border border-status-successBorder rounded-xl flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-status-successInk shrink-0 mt-0.5" />
            <div>
              <h4 className="font-semibold text-status-successInk">
                {createdHospital.name} created at /{createdHospital.slug}
              </h4>
              <p className="text-xs text-status-successInk mt-1">
                Invite a Hospital Admin now so they receive their portal link and 48-hour password setup email, or skip and invite them later from Admins.
              </p>
            </div>
          </div>

          {adminError && (
            <div
              role="alert"
              className="p-3.5 bg-status-dangerBg border border-status-dangerBorder rounded-xl flex items-start gap-2.5 text-sm text-status-dangerInk font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{adminError}</span>
            </div>
          )}

          <form onSubmit={handleAddAdminSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Admin Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Priya Nair"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Admin Email (Login Username) *
                </label>
                <input
                  type="email"
                  required
                  placeholder="admin@hospital.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">
                Phone Number (Optional)
              </label>
              <input
                type="tel"
                placeholder="+91 98765 43210"
                value={adminPhone}
                onChange={(e) => setAdminPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="pt-4 border-t border-ink-divider flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep('done')}
              >
                Skip for now
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={isSubmittingAdmin}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>{isSubmittingAdmin ? 'Sending Invite...' : 'Add Admin & Send Invite'}</span>
              </Button>
            </div>
          </form>
        </div>
      ) : step === 'done' && createdHospital ? (
        <div className="space-y-6 py-2">
          <div className="p-5 bg-status-successBg border border-status-successBorder rounded-xl flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-status-successInk shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-status-successInk">
                {createdHospital.name} is ready on CANTO
              </h4>
              <p className="text-xs text-status-successInk mt-1 leading-relaxed">
                Public booking portal and Hospital Admin workspace URLs have been created.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <h5 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              Generated Hospital &amp; Dashboard Links
            </h5>

            {/* Hospital Public URL */}
            <div className="p-4 bg-canvas border border-ink-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-accent uppercase tracking-wide block">
                  Hospital Public Link
                </span>
                <span className="text-sm font-semibold text-ink tabular-nums truncate block mt-0.5">
                  /{createdHospital.slug}
                </span>
                <span className="text-xs text-ink-muted block mt-0.5">
                  Public hospital landing page &amp; patient appointment booking
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(`/${createdHospital.slug}`, 'Public URL')}
                  className="px-3 py-1.5 bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{copiedUrl === `/${createdHospital.slug}` ? 'Copied!' : 'Copy URL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleResetAndClose();
                    navigate(`/${createdHospital.slug}`);
                  }}
                  className="px-3 py-1.5 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Visit Page</span>
                </button>
              </div>
            </div>

            {/* Hospital Dashboard URL */}
            <div className="p-4 bg-canvas border border-ink-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-accent uppercase tracking-wide block">
                  Hospital Admin Dashboard Link
                </span>
                <span className="text-sm font-semibold text-ink tabular-nums truncate block mt-0.5">
                  /admin/hospital/{createdHospital.slug}
                </span>
                <span className="text-xs text-ink-muted block mt-0.5">
                  Manage hospital profile, branches, specialities, and doctors
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(`/admin/hospital/${createdHospital.slug}`, 'Dashboard URL')}
                  className="px-3 py-1.5 bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{copiedUrl === `/admin/hospital/${createdHospital.slug}` ? 'Copied!' : 'Copy URL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = `/admin/hospital/${createdHospital.slug}`;
                    handleResetAndClose();
                    navigate(target);
                  }}
                  className="px-3 py-1.5 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap"
                >
                  <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                  <span>Open Dashboard</span>
                </button>
              </div>
            </div>

            {/* Invite outcome */}
            {adminInviteOutcome && (
              <div
                className={`p-4 border rounded-xl ${
                  adminInviteOutcome.status === 'failed'
                    ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                    : 'bg-accent-soft border-ink-border text-ink'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wide">
                    {adminInviteOutcome.status === 'failed'
                      ? 'Hospital Admin Email Delivery Failed'
                      : 'Hospital Admin Invite Dispatched'}
                  </span>
                </div>
                <p className="text-xs mt-1">
                  {adminInviteOutcome.status === 'failed'
                    ? `${adminInviteOutcome.name} (${adminInviteOutcome.email}) was created, but sending the email failed: ${adminInviteOutcome.error || 'SMTP error'}. Open Admins to resend.`
                    : `Welcome email with login username (${adminInviteOutcome.email}) and a 48-hour single-use "Set your password" button has been sent (${adminInviteOutcome.status || 'sent'}).`}
                </p>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-ink-divider flex justify-end gap-3">
            <Button variant="primary" onClick={handleResetAndClose}>
              Done &amp; Return to Command Center
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreateHospitalSubmit} className="space-y-6 text-sm">
          <p className="text-[13px] text-ink-muted">
            Step 1 of 2: Create the hospital workspace and public link. Next, you can invite the Hospital Administrator or skip.
          </p>

          {/* Section 1: Hospital Profile */}
          <div className="space-y-4">
            <h4 className="text-[13px] font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <Building2 className="w-4 h-4" />
              1. Hospital Details
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Hospital Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apollo Speciality Hospital"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  URL Slug (Public Route) *
                </label>
                <div className="flex items-center">
                  <span className="px-2.5 py-2 bg-gray-100 border border-r-0 border-ink-border rounded-l-lg text-sm text-ink-muted tabular-nums">
                    /
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="apollo-speciality"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    className="w-full px-3 py-2 text-sm border border-ink-border rounded-r-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">
                Short Description / Specialty Focus
              </label>
              <textarea
                rows={2}
                placeholder="Brief clinical overview, accreditations, or patient care philosophy..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <ImageFileUpload
                label="Hospital Logo (optional)"
                value={logoUrl}
                onChange={setLogoUrl}
                placeholderTitle="Upload hospital logo"
                helperText="PNG or JPG file up to 2 MB (optional)."
              />

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  City / Location
                </label>
                <input
                  type="text"
                  placeholder="e.g. Chennai, Tamil Nadu"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-divider rounded-xl focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Contact Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="+91 44 4912 0000"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Official Email Address *
                </label>
                <input
                  type="email"
                  required
                  placeholder="contact@hospital.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Initial Branch / Facility */}
          <div className="pt-4 border-t border-ink-divider space-y-4">
            <h4 className="text-[13px] font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <MapPin className="w-4 h-4" />
              2. Initial Branch Facility
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Branch Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Main Hospital Hub"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Branch Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. MAIN-01"
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">
                Branch Address Line
              </label>
              <input
                type="text"
                placeholder="e.g. 14 Greams Road"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          {/* Sticky Action Buttons */}
          <div className="sticky bottom-0 bg-white pt-4 pb-1 border-t border-ink-divider flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={handleResetAndClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isSubmitting}>
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? 'Creating Hospital...' : 'Create Hospital & Continue'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
};
