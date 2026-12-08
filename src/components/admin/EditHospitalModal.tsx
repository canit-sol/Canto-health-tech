import React, { useState, useEffect } from 'react';
import { Hospital } from '../../types/database';
import { cantoDB } from '../../lib/supabaseClient';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { ImageFileUpload } from '../common/ImageFileUpload';
import { useToast } from '../common/Toast';
import { apiUrl } from '../../lib/apiConfig';
import { validateHospitalSlug } from '../../lib/slugUtils';
import { 
  Building2, MapPin, Phone, Mail, UserCheck, 
  Save, AlertCircle, ShieldCheck, Link2
} from 'lucide-react';

interface EditHospitalModalProps {
  isOpen: boolean;
  onClose: () => void;
  hospital: Hospital | null;
  onHospitalUpdated?: (updated: Hospital) => void;
}

export const EditHospitalModal: React.FC<EditHospitalModalProps> = ({
  isOpen,
  onClose,
  hospital,
  onHospitalUpdated,
}) => {
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<'active' | 'onboarding' | 'archived'>('active');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');

  useEffect(() => {
    if (hospital) {
      setName(hospital.name || '');
      setSlug(hospital.slug || '');
      setSlugError(null);
      setIsSaving(false);
      setStatus(hospital.status || (hospital.is_active ? 'active' : 'archived'));
      setDescription(hospital.description || '');
      setLogoUrl(hospital.logo_url && hospital.logo_url !== '/CANTO.png' ? hospital.logo_url : '');
      setAddress(hospital.address || '');
      setCity(hospital.city || 'Bengaluru');
      setContactEmail(hospital.contact_email || '');
      setContactPhone(hospital.contact_phone || '');
      setAdminName(hospital.admin_name || '');
      setAdminEmail(hospital.admin_email || hospital.contact_email || '');
      setLicenseNumber(hospital.license_number || '');
    }
  }, [hospital, isOpen]);

  if (!hospital) return null;

  const trimmedSlug = slug.trim();
  const isSlugChanged = Boolean(hospital.slug && trimmedSlug && trimmedSlug !== hospital.slug);

  const handleSlugChange = (val: string) => {
    setSlug(val);
    setSlugError(validateHospitalSlug(val));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      showToast({
        type: 'error',
        title: 'Validation Error',
        message: 'Hospital name, contact email, and contact phone are required.'
      });
      return;
    }

    const validationErr = validateHospitalSlug(trimmedSlug);
    if (validationErr) {
      setSlugError(validationErr);
      showToast({
        type: 'error',
        title: 'Invalid Public URL Slug',
        message: validationErr
      });
      return;
    }

    const rawSession = sessionStorage.getItem('canto_developer_session');
    let token = '';
    if (rawSession) {
      try {
        token = JSON.parse(rawSession).token || '';
      } catch {
        token = '';
      }
    }
    if (!token) {
      showToast({
        type: 'error',
        title: 'Authentication Required',
        message: 'Please sign in as Super Admin to save hospital changes.'
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch(apiUrl(`/api/hospitals/${hospital.id}`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          slug: trimmedSlug,
          description: description.trim(),
          city: city.trim(),
          license_number: licenseNumber.trim() || undefined,
          logo_url: logoUrl.trim() || '/CANTO.png',
          contact_email: contactEmail.trim(),
          contact_phone: contactPhone.trim(),
          is_active: status !== 'archived',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.detail || 'Unable to update hospital.';
        if (res.status === 400 || res.status === 409) {
          setSlugError(msg);
        }
        throw new Error(msg);
      }

      const savedHospital: Hospital = {
        ...hospital,
        ...(data.hospital || {}),
        status,
        is_active: status !== 'archived',
        address: address.trim(),
        admin_name: adminName.trim(),
        admin_email: adminEmail.trim(),
      };

      // Sync local mock cache if this ID exists there
      try {
        if (cantoDB.getHospitals().some((h) => h.id === hospital.id)) {
          cantoDB.updateHospital(hospital.id, savedHospital);
        }
      } catch {
        // ignore if SQLite-only hospital
      }

      showToast({
        type: 'success',
        title: data.redirect_created ? 'Hospital & Public URL Updated' : 'Hospital Details Updated',
        message: data.redirect_created
          ? `Slug updated to /${savedHospital.slug}. Printed links for /${data.old_slug} will redirect automatically.`
          : `Changes saved for ${savedHospital.name}.`
      });

      if (onHospitalUpdated) {
        onHospitalUpdated(savedHospital);
      }
      onClose();
    } catch (err: any) {
      showToast({
        type: 'error',
        title: 'Update Failed',
        message: err.message || 'Unable to update hospital.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const isDefaultTenant = hospital.id === 'hosp-1';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Edit Hospital: ${hospital.name}`}
      subtitle="Update facility credentials, public booking URL slug, operational status, and administrator details."
      maxWidth="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5 text-ink">
        {/* Basic Information */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Hospital Name *
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-accent absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="e.g. Manipal Care Center"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Operational Status *
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                disabled={isDefaultTenant}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="active">Active (Online & Bookable)</option>
                <option value="onboarding">Onboarding (Setup in Progress)</option>
                <option value="archived" disabled={isDefaultTenant}>
                  {isDefaultTenant ? 'Archived (Default Tenant Cannot Archive)' : 'Archived (Soft Suspended)'}
                </option>
              </select>
              {isDefaultTenant && (
                <p className="text-[11px] text-slate-500 mt-1">Default platform tenant cannot be archived.</p>
              )}
            </div>
          </div>

          {/* Public Booking URL Slug (Super Admin Only) */}
          <div className="p-3.5 bg-canvas border border-slate-200 rounded-xl space-y-2">
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider">
              Public Booking URL Slug *
            </label>
            <div className="flex items-center">
              <span className="inline-flex items-center px-3 py-2 text-xs tabular-nums bg-slate-100 text-slate-500 border border-r-0 border-slate-300 rounded-l-lg">
                {typeof window !== 'undefined' ? window.location.origin : ''}/
              </span>
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-accent absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => handleSlugChange(e.target.value)}
                  className={`w-full pl-8 pr-3 py-2 text-sm tabular-nums border rounded-r-lg focus:outline-none focus:ring-2 ${
                    slugError
                      ? 'border-red-400 focus:ring-red-200 focus:border-red-500 bg-red-50/30'
                      : 'border-slate-300 focus:ring-accent focus:border-accent bg-white'
                  }`}
                  placeholder="apollo-bangalore"
                />
              </div>
            </div>
            {slugError ? (
              <p className="text-[11px] font-medium text-red-600 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{slugError}</span>
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Lowercase letters, numbers, and hyphens only (no reserved words).
              </p>
            )}

            {isSlugChanged && !slugError && (
              <div className="p-2.5 bg-status-warningBg border border-amber-200 rounded-lg text-[11px] text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">URL redirect notice:</span>{' '}
                  Previously printed QR codes and shared links pointing to{' '}
                  <code className="tabular-nums bg-status-warningBg px-1 rounded">/{hospital.slug}</code>{' '}
                  will keep working through an automatic redirect to{' '}
                  <code className="tabular-nums bg-status-warningBg px-1 rounded">/{trimmedSlug}</code>.
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
              Short Description / Clinical Summary
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
              placeholder="Clinical scope, outpatient specialties, and patient services..."
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                City / Region
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="e.g. Bengaluru"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                License / Registration Number
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="e.g. REG-KA-2026-9812"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
              Branch Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
              placeholder="Full physical road address..."
            />
          </div>

          <ImageFileUpload
            label="Hospital Logo (PNG or JPG)"
            value={logoUrl}
            onChange={setLogoUrl}
            placeholderTitle="Upload hospital logo"
            helperText="PNG or JPG file up to 2 MB. Leave empty to use the default hospital badge."
          />
        </div>

        {/* Contact & Admin Section */}
        <div className="pt-3 border-t border-slate-200 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Contact Phone *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="+91 80 4912 0000"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Contact Email *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="care@hospital.in"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Primary Administrator Name
              </label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="Dr. Admin Name"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider mb-1.5">
                Administrator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  placeholder="admin@hospital.in"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Modal Actions */}
        <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
          <div className="text-xs text-slate-500">
            Route: <code className="bg-slate-100 px-1.5 py-0.5 rounded text-accent tabular-nums">/{trimmedSlug || hospital.slug}</code>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isSaving || Boolean(slugError)}
              className="bg-accent hover:bg-accent-hover text-white disabled:opacity-60"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
