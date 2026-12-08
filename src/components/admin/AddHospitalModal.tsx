import React, { useState } from 'react';
import { Hospital } from '../../types/database';
import { cantoDB, generateHospitalSlug, generateDoctorSlug } from '../../lib/supabaseClient';
import { apiUrl } from '../../lib/apiConfig';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { useToast } from '../common/Toast';
import { useRouter } from '../../lib/router';
import { 
  Building2, Globe, MapPin, Phone, Mail, UserCheck, 
  CheckCircle2, Copy, ExternalLink, ArrowRight, Sparkles 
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

  // Form states
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  
  // Initial Branch details
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchPhone, setBranchPhone] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Result state
  const [createdHospital, setCreatedHospital] = useState<Hospital | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);

  // Auto-generate slug when name changes
  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug || slug === generateHospitalSlug(name)) {
      setSlug(generateHospitalSlug(val));
    }
    if (!branchName || branchName === `${name} Main Branch`) {
      setBranchName(`${val} Main Branch`);
    }
  };

  const handleCopy = (url: string) => {
    const fullUrl = `${window.location.origin}${url}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(url);
    showToast({
      type: 'success',
      title: 'Booking URL Copied',
      message: `${fullUrl} copied to clipboard.`
    });
    setTimeout(() => setCopiedUrl(null), 2500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      showToast({
        type: 'error',
        title: 'Validation Error',
        message: 'Please fill in Hospital Name, Contact Email and Contact Phone.'
      });
      return;
    }

    let token = '';
    try {
      const raw = sessionStorage.getItem('canto_developer_session');
      if (raw) {
        token = JSON.parse(raw).token || '';
      }
    } catch {
      token = '';
    }

    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Your super admin session is missing. Please sign in again.'
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await fetch(apiUrl('/api/hospitals'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || undefined,
          description: description.trim() || undefined,
          logo_url: logoUrl.trim() || undefined,
          city: city.trim() || 'Bengaluru',
          contact_email: contactEmail.trim(),
          contact_phone: contactPhone.trim(),
          initial_branch_name: branchName.trim() || undefined,
        }),
      });

      const backendData = await resp.json().catch(() => ({}));
      if (!resp.ok || !backendData.hospital?.id) {
        throw new Error(backendData.detail || 'Unable to create hospital.');
      }

      const createdHospId = backendData.hospital.id;
      const createdSlug = backendData.hospital.slug;
      let generatedInviteUrl = '';

      // Optionally provision primary hospital administrator if an admin email was specified
      const targetAdminEmail = adminEmail.trim();
      if (targetAdminEmail) {
        try {
          const fullAdminName = (adminName.trim() || `${name.trim()} Admin`).trim();
          const nameParts = fullAdminName.split(/\s+/);
          const firstName = nameParts[0] || 'Hospital';
          const lastName = nameParts.slice(1).join(' ') || 'Admin';

          const adminResp = await fetch(apiUrl(`/api/hospitals/${createdHospId}/admins`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({
              first_name: firstName,
              last_name: lastName,
              email: targetAdminEmail,
              phone: contactPhone.trim(),
            }),
          });
          const adminData = await adminResp.json().catch(() => ({}));
          if (adminResp.ok && adminData.set_password_link) {
            generatedInviteUrl = adminData.set_password_link;
          }
        } catch {
          // Hospital creation already succeeded; admin provisioning is optional
        }
      }

      const newHosp: Hospital = {
        id: createdHospId,
        name: backendData.hospital.name || name.trim(),
        legal_name: `${name.trim()} Healthcare Private Limited`,
        license_number: 'PENDING',
        slug: createdSlug,
        description: description.trim() || 'Premier tertiary healthcare facility.',
        logo_url: logoUrl.trim() || '/CANTO.png',
        address: address.trim() || `Main Medical Campus, ${city.trim() || 'Bengaluru'}`,
        contact_email: contactEmail.trim(),
        contact_phone: contactPhone.trim(),
        city: city.trim() || 'Bengaluru',
        timezone: 'Asia/Kolkata',
        is_active: true,
        is_demo: false,
        status: 'active',
        admin_name: adminName.trim() || undefined,
        admin_email: targetAdminEmail || contactEmail.trim(),
        created_at: new Date().toISOString(),
      };

      setCreatedHospital(newHosp);
      setInviteUrl(generatedInviteUrl || null);
      if (onHospitalAdded) {
        onHospitalAdded(newHosp);
      }

      showToast({
        type: 'success',
        title: 'Hospital Onboarded',
        message: `${newHosp.name} created and saved with URL /${newHosp.slug}`
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Failed to Add Hospital',
        message: err?.message || 'Unable to save hospital to the database.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetAndClose = () => {
    setName('');
    setSlug('');
    setDescription('');
    setLogoUrl('');
    setAddress('');
    setCity('Bengaluru');
    setContactEmail('');
    setContactPhone('');
    setAdminName('');
    setAdminEmail('');
    setBranchName('');
    setBranchCode('');
    setBranchPhone('');
    setCreatedHospital(null);
    setInviteUrl(null);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleResetAndClose}
      title={createdHospital ? 'Hospital Successfully Onboarded!' : '+ Onboard New Hospital Tenant'}
      maxWidth="xl"
    >
      {createdHospital ? (
        <div className="space-y-6 py-2">
          <div className="p-5 bg-status-successBg border border-status-successBorder rounded-xl flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-status-successInk shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-status-successInk">
                {createdHospital.name} is now live on CANTO
              </h4>
              <p className="text-xs text-status-successInk mt-1 leading-relaxed">
                Dedicated multi-tenant workspace initialized. Public landing page route, initial branch, and doctor roster links have been provisioned.
              </p>
            </div>
          </div>

          {/* Generated URLs Section */}
          <div className="space-y-4">
            <h5 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              Generated Public Booking &amp; Landing URLs
            </h5>

            {/* Hospital Main Landing URL */}
            <div className="p-4 bg-canvas border border-ink-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-accent uppercase tracking-wide block">
                  Hospital Landing Page
                </span>
                <span className="text-sm font-semibold text-ink tabular-nums truncate block mt-0.5">
                  /{createdHospital.slug}
                </span>
                <span className="text-xs text-ink-muted block mt-0.5">
                  Dynamic public booking portal for all departments &amp; branches
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(`/${createdHospital.slug}`)}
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

            {/* Primary Hospital Administrator Activation Link */}
            {inviteUrl && (
              <div className="p-4 bg-accent-soft border border-ink-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span className="text-[11px] font-bold text-accent uppercase tracking-wide">
                      Primary Administrator Activation Link
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-ink tabular-nums truncate block mt-0.5">
                    {inviteUrl}
                  </span>
                  <span className="text-[11px] text-ink-muted block mt-0.5">
                    Single-use invite for <strong className="text-ink">{adminEmail || contactEmail}</strong> to set their secure password.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopy(inviteUrl)}
                    className="px-3 py-1.5 bg-white border border-ink-border hover:border-accent text-xs font-semibold text-ink rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>{copiedUrl === inviteUrl ? 'Copied!' : 'Copy Invite Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleResetAndClose();
                      navigate(inviteUrl);
                    }}
                    className="px-3 py-1.5 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors shadow-sm whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Open Setup</span>
                  </button>
                </div>
              </div>
            )}

            {/* Doctor Specific Nested URLs */}
            <div className="p-4 bg-white border border-ink-divider rounded-xl space-y-3">
              <span className="text-xs font-bold text-ink block">
                Doctor-Specific Public Booking URLs:
              </span>
              <div className="space-y-2">
                {cantoDB.getHospitalDoctors(createdHospital.id).map(({ doctor, booking_url, fee }) => (
                  <div 
                    key={doctor.id}
                    className="p-3 bg-canvas border border-ink-divider rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-ink">
                        {doctor.profile.first_name} {doctor.profile.last_name}
                      </span>
                      <span className="text-ink-muted ml-2">({doctor.specialities[0]?.name} &bull; ₹{fee})</span>
                      <span className="block tabular-nums text-[11px] text-accent mt-0.5 truncate">
                        {booking_url}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(booking_url)}
                        className="px-2.5 py-1 bg-white border border-gray-300 hover:border-accent text-[11px] font-medium text-ink rounded inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Copy className="w-3 h-3 text-accent shrink-0" />
                        <span>{copiedUrl === booking_url ? 'Copied' : 'Copy Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleResetAndClose();
                          navigate(booking_url);
                        }}
                        className="px-2.5 py-1 bg-accent hover:bg-black text-white text-[11px] font-medium rounded inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <ArrowRight className="w-3 h-3 shrink-0" />
                        <span>Book</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-ink-divider flex justify-end gap-3">
            <Button
              variant="primary"
              onClick={handleResetAndClose}
            >
              Done &amp; Return to Dashboard
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <p className="text-xs text-ink-muted">
            Onboard a healthcare network, hospital, or polyclinic onto CANTO. Dedicated landing routes and direct doctor booking URLs are generated automatically.
          </p>

          {/* Section 1: Hospital Profile */}
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <Building2 className="w-4 h-4" />
              1. Hospital Details
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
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
                <label className="block text-xs font-semibold text-ink mb-1">
                  URL Slug (Public Route) *
                </label>
                <div className="flex items-center">
                  <span className="px-2.5 py-2 bg-gray-100 border border-r-0 border-ink-border rounded-l-lg text-xs text-ink-muted tabular-nums">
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
              <label className="block text-xs font-semibold text-ink mb-1">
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
                helperText="PNG or JPG file up to 2 MB (defaults to hospital badge if skipped)."
              />

              <div>
                <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                  City &amp; State *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bengaluru, Karnataka"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-divider rounded-xl focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Contact Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="+91 80 4912 0000"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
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

          {/* Section 2: Primary Administrator */}
          <div className="pt-4 border-t border-ink-divider space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <UserCheck className="w-4 h-4" />
              2. Primary Hospital Administrator
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Admin Full Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dr. Rajesh Sharma"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Admin Login Email
                </label>
                <input
                  type="email"
                  placeholder="admin@hospital.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Initial Branch / Facility */}
          <div className="pt-4 border-t border-ink-divider space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
              <MapPin className="w-4 h-4" />
              3. Initial Branch Facility
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-ink mb-1">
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
                <label className="block text-xs font-semibold text-ink mb-1">
                  Branch Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. APOL-01"
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Branch Address Line
              </label>
              <input
                type="text"
                placeholder="e.g. Plot 14, Bannerghatta Main Road"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-ink-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-6 border-t border-ink-divider flex justify-end gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={handleResetAndClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isSubmitting}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? 'Saving Hospital...' : 'Onboard Hospital & Generate URLs'}</span>
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};
