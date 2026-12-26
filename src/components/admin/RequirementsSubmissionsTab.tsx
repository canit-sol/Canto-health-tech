import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { Drawer } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { DSButton, DSEmptyState, DSSkeletonTable } from '../design-system';

export interface RequirementSubmission {
  id: string;
  hospital_id?: string | null;
  hospital_slug?: string | null;
  hospital_name: string;
  contact_person: string;
  designation: string;
  official_email: string;
  contact_number: string;
  city: string;
  state: string;
  branch_count: string;
  specialities: string[];
  doctor_count: string;
  doctors_across_branches: boolean;
  current_management: string[];
  wants_online_booking: boolean;
  wants_reschedule_cancel: boolean;
  reminder_channels: string[];
  doctors_manage_schedules: boolean;
  wants_doctor_profiles: boolean;
  doctors_access_appointments: boolean;
  uses_his: boolean;
  wants_his_integration: string;
  specific_requirements: string;
  additional_notes: string;
  status: 'new' | 'reviewed' | 'onboarding';
  created_at: string;
  updated_at: string;
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  new: {
    label: 'New',
    className: 'bg-clinical-soft text-clinical border-clinical/30',
  },
  reviewed: {
    label: 'Reviewed',
    className: 'bg-canvas text-ink-body border-ink-divider',
  },
  onboarding: {
    label: 'Onboarding',
    className: 'bg-status-successBg text-status-successInk border-status-successBorder',
  },
};

function getDeveloperToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = sessionStorage.getItem('canto_developer_session');
    if (raw) return String(JSON.parse(raw)?.token || '');
  } catch {
    return '';
  }
  return '';
}

function formatLabel(val: string): string {
  return val
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export const RequirementsSubmissionsTab: React.FC = () => {
  const { showToast } = useToast();
  const [items, setItems] = useState<RequirementSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'reviewed' | 'onboarding'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<RequirementSubmission | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/requirements` : '/requirements';

  const loadSubmissions = useCallback(async () => {
    const token = getDeveloperToken();
    if (!token) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      const url = `/api/requirements${qs.toString() ? `?${qs.toString()}` : ''}`;
      const res = await fetch(apiUrl(url), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to load questionnaire submissions.');
        setErrorMsg(err.message);
        return;
      }
      const data = await res.json();
      setItems(Array.isArray(data.submissions) ? data.submissions : []);
    } catch {
      setErrorMsg('Unable to load submissions. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadSubmissions();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadSubmissions]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      showToast({ type: 'success', title: 'Shareable questionnaire link copied' });
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast({ type: 'error', title: 'Could not copy link' });
    }
  };

  const handleExportCsv = async () => {
    const token = getDeveloperToken();
    if (!token) return;
    setIsExporting(true);
    try {
      const res = await fetch(apiUrl('/api/requirements/export.csv'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to export CSV.');
        showToast({ type: 'error', title: err.message });
        return;
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = 'canto-hospital-requirements.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
    } catch {
      showToast({ type: 'error', title: 'Failed to export CSV.' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleStatusChange = async (
    item: RequirementSubmission,
    nextStatus: 'new' | 'reviewed' | 'onboarding'
  ) => {
    const token = getDeveloperToken();
    if (!token) return;
    setIsUpdatingStatus(true);
    try {
      const res = await fetch(apiUrl(`/api/requirements/${encodeURIComponent(item.id)}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to update status.');
        showToast({ type: 'error', title: err.message });
        return;
      }
      const data = await res.json();
      const updated = data.submission as RequirementSubmission;
      setItems((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
      setSelected(updated);
      showToast({ type: 'success', title: `Status updated to ${formatLabel(nextStatus)}` });
    } catch {
      showToast({ type: 'error', title: 'Failed to update status.' });
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl text-ink tracking-tight">Requirements Questionnaire</h1>
          <p className="text-sm text-ink-muted mt-1">
            Review pre-onboarding responses from hospitals. Share <span className="font-medium text-ink">/requirements</span> with admins before setup.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <DSButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleCopyShareLink}
            icon={copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          >
            {copiedLink ? 'Copied' : 'Copy Link'}
          </DSButton>
          <a
            href="/requirements"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-ink-divider bg-white text-xs sm:text-sm font-medium text-ink hover:bg-canvas"
          >
            <ExternalLink className="w-4 h-4" />
            Open Form
          </a>
          <DSButton
            type="button"
            variant="primary"
            size="sm"
            isLoading={isExporting}
            onClick={handleExportCsv}
            icon={<Download className="w-4 h-4" />}
          >
            Export CSV
          </DSButton>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'new', 'reviewed', 'onboarding'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                statusFilter === st
                  ? 'bg-accent text-white border-accent'
                  : 'bg-white text-ink-body border-ink-divider hover:bg-canvas'
              }`}
            >
              {st === 'all' ? 'All' : formatLabel(st)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search hospital, contact, city..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-ink-divider bg-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-clinical/30"
            />
          </div>
          <button
            type="button"
            onClick={loadSubmissions}
            title="Refresh"
            aria-label="Refresh submissions"
            className="p-2 rounded-xl border border-ink-divider bg-white text-ink-muted hover:text-ink hover:bg-canvas"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-ink-divider rounded-[16px] shadow-card overflow-hidden">
        {isLoading ? (
          <div className="p-5">
            <DSSkeletonTable rows={4} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-8">
            <DSEmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title="No questionnaire responses yet"
              description="Share the /requirements link with prospective hospitals to start collecting their onboarding requirements."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-canvas border-b border-ink-divider text-xs uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="py-3 px-4 font-semibold">Hospital</th>
                  <th className="py-3 px-4 font-semibold">Contact</th>
                  <th className="py-3 px-4 font-semibold">Location</th>
                  <th className="py-3 px-4 font-semibold">Scale</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-divider/70">
                {items.map((item) => {
                  const badge = STATUS_BADGE[item.status] || STATUS_BADGE.new;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelected(item)}
                      className="hover:bg-canvas/70 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-ink">{item.hospital_name}</p>
                        <p className="text-xs text-ink-muted">{item.id}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-ink font-medium">{item.contact_person}</p>
                        <p className="text-xs text-ink-muted">{item.official_email}</p>
                      </td>
                      <td className="py-3.5 px-4 text-ink-body">
                        {[item.city, item.state].filter(Boolean).join(', ')}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-ink-muted">
                        <div>{item.branch_count ? `${item.branch_count} branch(es)` : '—'}</div>
                        <div>{item.doctor_count ? `${item.doctor_count} doctor(s)` : ''}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-ink-muted whitespace-nowrap">
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail Drawer */}
      <Drawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.hospital_name || 'Submission Details'}
        subtitle={selected ? `Reference ${selected.id}` : undefined}
      >
        {selected && (
          <div className="space-y-6 text-sm">
            {/* Status */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Review Status
              </p>
              <div className="flex flex-wrap gap-2">
                {(['new', 'reviewed', 'onboarding'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={isUpdatingStatus}
                    onClick={() => handleStatusChange(selected, st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      selected.status === st
                        ? 'bg-accent text-white border-accent'
                        : 'bg-white text-ink-body border-ink-divider hover:bg-canvas'
                    }`}
                  >
                    {formatLabel(st)}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-4 border-t border-ink-divider">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                1. Hospital Details
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-ink-muted">Primary Contact</dt>
                  <dd className="font-medium text-ink">{selected.contact_person}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Designation</dt>
                  <dd className="text-ink">{selected.designation || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Official Email</dt>
                  <dd className="text-ink">{selected.official_email}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Contact Number</dt>
                  <dd className="text-ink">{selected.contact_number}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Location</dt>
                  <dd className="text-ink">{[selected.city, selected.state].filter(Boolean).join(', ')}</dd>
                </div>
                {selected.hospital_slug && (
                  <div>
                    <dt className="text-xs text-ink-muted">Linked Hospital Slug</dt>
                    <dd className="text-ink font-medium">{selected.hospital_slug}</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="space-y-2 pt-4 border-t border-ink-divider">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                2. Hospital Setup
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-ink-muted">Branches</dt>
                  <dd className="text-ink">{selected.branch_count || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Doctors</dt>
                  <dd className="text-ink">{selected.doctor_count || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Doctors Across Branches</dt>
                  <dd className="text-ink">{selected.doctors_across_branches ? 'Yes' : 'No'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-ink-muted">Specialities</dt>
                  <dd className="text-ink mt-1 flex flex-wrap gap-1.5">
                    {selected.specialities.length > 0
                      ? selected.specialities.map((s) => (
                          <span
                            key={s}
                            className="px-2.5 py-0.5 rounded-full bg-canvas border border-ink-divider text-xs font-medium"
                          >
                            {s}
                          </span>
                        ))
                      : '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-2 pt-4 border-t border-ink-divider">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                3. Appointment Management
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <dt className="text-xs text-ink-muted">Currently Managed Via</dt>
                  <dd className="text-ink">
                    {selected.current_management.length > 0
                      ? selected.current_management.map(formatLabel).join(', ')
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Online Booking</dt>
                  <dd className="text-ink">{selected.wants_online_booking ? 'Yes' : 'No'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Cancel / Reschedule</dt>
                  <dd className="text-ink">{selected.wants_reschedule_cancel ? 'Yes' : 'No'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-ink-muted">Reminders</dt>
                  <dd className="text-ink">
                    {selected.reminder_channels.length > 0
                      ? selected.reminder_channels.map(formatLabel).join(', ')
                      : 'None'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-2 pt-4 border-t border-ink-divider">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                4. Doctor Management
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-ink-muted">Doctors Manage Schedules</dt>
                  <dd className="text-ink">{selected.doctors_manage_schedules ? 'Yes' : 'No'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Individual Doctor Profiles</dt>
                  <dd className="text-ink">{selected.wants_doctor_profiles ? 'Yes' : 'No'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Access Patient Appointments</dt>
                  <dd className="text-ink">{selected.doctors_access_appointments ? 'Yes' : 'No'}</dd>
                </div>
              </dl>
            </div>

            <div className="space-y-2 pt-4 border-t border-ink-divider">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                5. Additional Requirements & Notes
              </p>
              <dl className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs text-ink-muted">Uses HIS</dt>
                    <dd className="text-ink">{selected.uses_his ? 'Yes' : 'No'}</dd>
                  </div>
                  {selected.uses_his && (
                    <div>
                      <dt className="text-xs text-ink-muted">Wants Integration</dt>
                      <dd className="text-ink">
                        {selected.wants_his_integration
                          ? formatLabel(selected.wants_his_integration)
                          : '—'}
                      </dd>
                    </div>
                  )}
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Specific Requirements</dt>
                  <dd className="text-ink whitespace-pre-line mt-0.5">
                    {selected.specific_requirements || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Additional Notes</dt>
                  <dd className="text-ink whitespace-pre-line mt-0.5">
                    {selected.additional_notes || '—'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
