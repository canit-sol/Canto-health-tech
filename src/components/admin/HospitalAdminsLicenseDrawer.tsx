import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  History,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Drawer } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton } from '../design-system';

export interface HospitalAdminsLicenseDrawerProps {
  isOpen: boolean;
  initialTab?: 'admins' | 'license' | 'audit' | 'email';
  hospital: { id: string; name: string; slug?: string } | null;
  authToken?: string;
  onClose: () => void;
}

interface AdminRow {
  id: string;
  name: string;
  email: string;
  phone?: string;
  is_active: boolean;
  has_password: boolean;
  invite_status: 'Pending' | 'Active' | 'Deactivated';
  last_login_at?: string | null;
}

interface LicenseSummary {
  has_license: boolean;
  plan_name: string;
  max_doctors: number | null;
  seats_used: number;
  seats_remaining: number | null;
  usage_pct: number;
  valid_from?: string | null;
  valid_until?: string | null;
  status: string;
  notes?: string;
}

interface AuditLogEntry {
  id: string;
  when: string;
  actor_id: string;
  actor_name: string;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: string;
  old_values?: string | null;
  new_values?: string | null;
}

export const HospitalAdminsLicenseDrawer: React.FC<HospitalAdminsLicenseDrawerProps> = ({
  isOpen,
  initialTab = 'admins',
  hospital,
  authToken,
  onClose,
}) => {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'admins' | 'license' | 'audit' | 'email'>(initialTab);
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [busyAdminId, setBusyAdminId] = useState<string | null>(null);

  const [license, setLicense] = useState<LicenseSummary | null>(null);
  const [loadingLicense, setLoadingLicense] = useState(false);
  const [planName, setPlanName] = useState('Standard');
  const [maxDoctors, setMaxDoctors] = useState('10');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [licStatus, setLicStatus] = useState<'active' | 'suspended' | 'expired'>('active');
  const [licNotes, setLicNotes] = useState('');
  const [savingLicense, setSavingLicense] = useState(false);

  const [testEmail, setTestEmail] = useState('');
  const [testTemplate, setTestTemplate] = useState('account_invite');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [emailLogs, setEmailLogs] = useState<Array<{
    id?: string;
    recipient?: string;
    template?: string;
    status?: string;
    error?: string | null;
    sent_at?: string;
  }>>([]);
  const [testEmailResult, setTestEmailResult] = useState<{
    success: boolean;
    email_log?: {
      id?: string;
      recipient?: string;
      template?: string;
      status?: string;
      error?: string | null;
      sent_at?: string;
    } | null;
  } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, hospital?.id]);

  const fetchAdmins = useCallback(async () => {
    if (!hospital?.id || !authToken) return;
    setLoadingAdmins(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/admins`),
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to load hospital admins.')).message);
      const data = await res.json();
      setAdmins(Array.isArray(data.admins) ? data.admins : []);
    } catch (err: any) {
      showToast({ type: 'error', title: 'Load Failed', message: err.message });
    } finally {
      setLoadingAdmins(false);
    }
  }, [hospital?.id, authToken, showToast]);

  const fetchLicense = useCallback(async () => {
    if (!hospital?.id || !authToken) return;
    setLoadingLicense(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/license`),
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to load license.')).message);
      const data: LicenseSummary = await res.json();
      setLicense(data);
      if (data.has_license) {
        setPlanName(data.plan_name || 'Standard');
        setMaxDoctors(String(data.max_doctors ?? 10));
        setValidFrom(data.valid_from || '');
        setValidUntil(data.valid_until || '');
        setLicStatus(
          data.status === 'suspended' || data.status === 'expired' ? data.status : 'active'
        );
        setLicNotes(data.notes || '');
      } else {
        setPlanName('Standard');
        setMaxDoctors('10');
        setValidFrom('');
        setValidUntil('');
        setLicStatus('active');
        setLicNotes('');
      }
    } catch (err: any) {
      showToast({ type: 'error', title: 'Load Failed', message: err.message });
    } finally {
      setLoadingLicense(false);
    }
  }, [hospital?.id, authToken, showToast]);

  const fetchAuditLogs = useCallback(async () => {
    if (!hospital?.id || !authToken) return;
    setLoadingAudit(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/audit-logs`),
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to load audit logs.')).message);
      const data = await res.json();
      setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err: any) {
      showToast({ type: 'error', title: 'Load Failed', message: err.message });
    } finally {
      setLoadingAudit(false);
    }
  }, [hospital?.id, authToken, showToast]);

  const fetchEmailLogs = useCallback(async () => {
    if (!hospital?.id || !authToken) return;
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/email-logs`),
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setEmailLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch {
      // Non-fatal
    }
  }, [hospital?.id, authToken]);

  useEffect(() => {
    if (isOpen && hospital?.id) {
      fetchAdmins();
      fetchLicense();
      fetchAuditLogs();
      fetchEmailLogs();
    }
  }, [isOpen, hospital?.id, fetchAdmins, fetchLicense, fetchAuditLogs, fetchEmailLogs]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hospital?.id || !authToken) return;
    setCreatingAdmin(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/admins`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            name: newName.trim(),
            email: newEmail.trim(),
            phone: newPhone.trim() || null,
          }),
        }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to create hospital admin.')).message);
      const data = await res.json().catch(() => ({}));
      if (data.email_status === 'failed') {
        showToast({
          type: 'error',
          title: 'Admin Created — Email Failed',
          message: data.email_error || 'Invite email delivery failed. Check SMTP configuration.',
        });
      } else {
        showToast({
          type: 'success',
          title: 'Admin Invited',
          message: `Invite email queued for ${newEmail.trim()} (expires in 48 hours).`,
        });
      }
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      fetchAdmins();
      fetchEmailLogs();
    } catch (err: any) {
      showToast({ type: 'error', title: 'Create Failed', message: err.message });
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleToggleAdminStatus = async (admin: AdminRow) => {
    if (!hospital?.id || !authToken) return;
    setBusyAdminId(admin.id);
    try {
      const res = await fetch(
        apiUrl(
          `/api/admin/hospitals/${encodeURIComponent(hospital.id)}/admins/${encodeURIComponent(admin.id)}/status`
        ),
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ is_active: !admin.is_active }),
        }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to update admin status.')).message);
      showToast({
        type: 'success',
        title: admin.is_active ? 'Admin Deactivated' : 'Admin Reactivated',
        message: `${admin.name} has been ${admin.is_active ? 'deactivated' : 'reactivated'}.`,
      });
      fetchAdmins();
    } catch (err: any) {
      showToast({ type: 'error', title: 'Update Failed', message: err.message });
    } finally {
      setBusyAdminId(null);
    }
  };

  const handleAdminAction = async (admin: AdminRow, action: 'resend-invite' | 'force-reset') => {
    if (!hospital?.id || !authToken) return;
    setBusyAdminId(admin.id);
    try {
      const res = await fetch(
        apiUrl(
          `/api/admin/hospitals/${encodeURIComponent(hospital.id)}/admins/${encodeURIComponent(admin.id)}/${action}`
        ),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Action failed.')).message);
      const data = await res.json().catch(() => ({}));
      if (data.email_status === 'failed') {
        showToast({
          type: 'error',
          title: 'Email Delivery Failed',
          message: data.email_error || `Failed to deliver email to ${admin.email}.`,
        });
      } else {
        showToast({
          type: 'success',
          title: action === 'resend-invite' ? 'Invite Resent' : 'Password Reset Sent',
          message: `Email dispatched to ${admin.email}.`,
        });
      }
      fetchAdmins();
      fetchEmailLogs();
    } catch (err: any) {
      showToast({ type: 'error', title: 'Action Failed', message: err.message });
    } finally {
      setBusyAdminId(null);
    }
  };

  const handleSaveLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hospital?.id || !authToken) return;
    setSavingLicense(true);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/license`),
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            plan_name: planName.trim() || 'Standard',
            max_doctors: Number(maxDoctors) || 0,
            valid_from: validFrom.trim() || null,
            valid_until: validUntil.trim() || null,
            status: licStatus,
            notes: licNotes.trim() || null,
          }),
        }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to save license.')).message);
      showToast({
        type: 'success',
        title: 'License Saved',
        message: `License updated for ${hospital.name}.`,
      });
      fetchLicense();
    } catch (err: any) {
      showToast({ type: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSavingLicense(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hospital?.id || !authToken || !testEmail.trim()) return;
    setSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/hospitals/${encodeURIComponent(hospital.id)}/test-email`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            to_email: testEmail.trim(),
            template: testTemplate,
          }),
        }
      );
      if (!res.ok) throw new Error((await extractApiError(res, 'Failed to send test email.')).message);
      const data = await res.json();
      setTestEmailResult(data);
      showToast({
        type: data.success ? 'success' : 'error',
        title: data.success ? 'Test Email Processed' : 'Test Email Failed',
        message: `Status: ${data.email_log?.status || (data.success ? 'sent' : 'failed')}`,
      });
    } catch (err: any) {
      showToast({ type: 'error', title: 'Test Email Failed', message: err.message });
    } finally {
      setSendingTestEmail(false);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={hospital ? `${hospital.name} — Access & Licensing` : 'Hospital Access & Licensing'}
      subtitle="Manage hospital administrators, invite links, and doctor seat licenses."
      size="lg"
    >
      <div className="space-y-5 text-sm font-sans">
        {/* Sub-tabs */}
        <div className="flex items-center gap-2 border-b border-ink-divider pb-3">
          <button
            type="button"
            onClick={() => setTab('admins')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              tab === 'admins'
                ? 'bg-accent text-white'
                : 'bg-canvas text-ink-body hover:text-ink border border-ink-border'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Admins ({admins.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('license')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              tab === 'license'
                ? 'bg-accent text-white'
                : 'bg-canvas text-ink-body hover:text-ink border border-ink-border'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Licenses</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              tab === 'audit'
                ? 'bg-accent text-white'
                : 'bg-canvas text-ink-body hover:text-ink border border-ink-border'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Audit Log</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('email')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
              tab === 'email'
                ? 'bg-accent text-white'
                : 'bg-canvas text-ink-body hover:text-ink border border-ink-border'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>Send Test Email</span>
          </button>
        </div>

        {tab === 'admins' && (
          <div className="space-y-6">
            {/* Add Hospital Admin Form */}
            <form
              onSubmit={handleCreateAdmin}
              className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <UserPlus className="w-4 h-4 text-accent" />
                <span>Add Hospital Admin</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="e.g. priya@hospital.in"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-ink mb-1">Phone (Optional)</label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                  className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                />
              </div>
              <div className="flex justify-end">
                <DSButton type="submit" variant="primary" size="md" isLoading={creatingAdmin}>
                  Send Admin Invite
                </DSButton>
              </div>
            </form>

            {/* Admins List */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-ink">
                Hospital Administrators ({admins.length})
              </h4>
              {loadingAdmins ? (
                <div className="p-6 text-center text-sm text-ink-muted flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Loading administrators...</span>
                </div>
              ) : admins.length === 0 ? (
                <div className="p-5 bg-canvas border border-ink-divider rounded-xl text-sm text-ink-muted">
                  No hospital administrators assigned yet. Use the form above to invite one.
                </div>
              ) : (
                admins.map((adm) => {
                  const statusStyle =
                    adm.invite_status === 'Active'
                      ? 'bg-status-successBg text-status-successInk border-status-successBorder'
                      : adm.invite_status === 'Pending'
                      ? 'bg-status-warningBg text-status-warningInk border-status-warningBorder'
                      : 'bg-status-dangerBg text-status-dangerInk border-status-dangerBorder';
                  const isBusy = busyAdminId === adm.id;
                  return (
                    <div
                      key={adm.id}
                      className="p-4 bg-white border border-ink-divider rounded-2xl space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-ink">{adm.name}</div>
                          <div className="text-sm text-ink-muted truncate">{adm.email}</div>
                          {adm.phone && <div className="text-sm text-ink-muted">{adm.phone}</div>}
                          <div className="text-sm text-ink-muted mt-1">
                            Last login:{' '}
                            {adm.last_login_at
                              ? new Date(adm.last_login_at).toLocaleString()
                              : 'Never'}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-sm font-semibold ${statusStyle}`}
                        >
                          {adm.invite_status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-ink-divider">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdminAction(adm, 'resend-invite')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Resend Invite</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdminAction(adm, 'force-reset')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Force Reset</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleAdminStatus(adm)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-border bg-white text-sm font-medium text-ink hover:bg-canvas disabled:opacity-50"
                        >
                          <span>{adm.is_active ? 'Deactivate' : 'Reactivate'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Super Admin SMTP / DNS Test Email Verification */}
            <form
              onSubmit={handleSendTestEmail}
              className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-3.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="w-4 h-4 text-accent" />
                <span>Send Test Email (SMTP &amp; DNS Check)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Recipient Email *</label>
                  <input
                    type="email"
                    required
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="verify@yourdomain.com"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Template</label>
                  <select
                    value={testTemplate}
                    onChange={(e) => setTestTemplate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  >
                    <option value="admin_account_created">admin_account_created</option>
                    <option value="account_invite">account_invite</option>
                    <option value="password_reset">password_reset</option>
                    <option value="license_updated">license_updated</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <DSButton type="submit" variant="secondary" size="md" isLoading={sendingTestEmail}>
                  Send test email
                </DSButton>
              </div>
              {testEmailResult && (
                <div
                  className={`p-3 rounded-xl border text-sm space-y-1 ${
                    testEmailResult.email_log?.status === 'failed'
                      ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                      : 'bg-white border-ink-divider text-ink'
                  }`}
                >
                  <div className="font-semibold">
                    email_log status: {testEmailResult.email_log?.status || (testEmailResult.success ? 'sent' : 'failed')}
                  </div>
                  {testEmailResult.email_log?.recipient && (
                    <div className="text-xs text-ink-muted">
                      To: {testEmailResult.email_log.recipient} · Template: {testEmailResult.email_log.template}
                    </div>
                  )}
                  {testEmailResult.email_log?.error && (
                    <div className="text-xs text-status-dangerInk break-all">
                      Error: {testEmailResult.email_log.error}
                    </div>
                  )}
                </div>
              )}
            </form>

            {emailLogs.length > 0 && (
              <div className="p-4 bg-white border border-ink-divider rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">
                    Recent Email Log ({emailLogs.length})
                  </span>
                  <button
                    type="button"
                    onClick={fetchEmailLogs}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {emailLogs.slice(0, 10).map((log, i) => (
                    <div
                      key={log.id || i}
                      className="p-2.5 rounded-xl bg-canvas border border-ink-divider text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink truncate">{log.recipient}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            log.status === 'sent'
                              ? 'bg-status-successBg text-status-successInk'
                              : log.status === 'failed'
                              ? 'bg-status-dangerBg text-status-dangerInk'
                              : 'bg-status-warningBg text-status-warningInk'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <div className="text-ink-muted">
                        {log.template} {log.sent_at ? `· ${new Date(log.sent_at).toLocaleString('en-IN')}` : ''}
                      </div>
                      {log.error && (
                        <div className="text-status-dangerInk break-all">
                          Error: {log.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'email' && (
          <div className="space-y-5">
            {/* Super Admin SMTP / DNS Test Email Verification */}
            <form
              onSubmit={handleSendTestEmail}
              className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-3.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="w-4 h-4 text-accent" />
                <span>Send Test Email (SMTP &amp; DNS Check)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Recipient Email *</label>
                  <input
                    type="email"
                    required
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="verify@yourdomain.com"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Template</label>
                  <select
                    value={testTemplate}
                    onChange={(e) => setTestTemplate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  >
                    <option value="account_invite">account_invite</option>
                    <option value="admin_account_created">admin_account_created</option>
                    <option value="password_reset">password_reset</option>
                    <option value="license_updated">license_updated</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <DSButton type="submit" variant="primary" size="md" isLoading={sendingTestEmail}>
                  Send test email
                </DSButton>
              </div>
              {testEmailResult && (
                <div
                  className={`p-3 rounded-xl border text-sm space-y-1 ${
                    testEmailResult.email_log?.status === 'failed'
                      ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                      : 'bg-white border-ink-divider text-ink'
                  }`}
                >
                  <div className="font-semibold">
                    email_log status: {testEmailResult.email_log?.status || (testEmailResult.success ? 'sent' : 'failed')}
                  </div>
                  {testEmailResult.email_log?.recipient && (
                    <div className="text-xs text-ink-muted">
                      To: {testEmailResult.email_log.recipient} · Template: {testEmailResult.email_log.template}
                    </div>
                  )}
                  {testEmailResult.email_log?.error && (
                    <div className="text-xs text-status-dangerInk break-all">
                      Error: {testEmailResult.email_log.error}
                    </div>
                  )}
                </div>
              )}
            </form>

            <div className="p-4 bg-white border border-ink-divider rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">
                  Email Delivery Log ({emailLogs.length})
                </span>
                <button
                  type="button"
                  onClick={fetchEmailLogs}
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>
              {emailLogs.length === 0 ? (
                <p className="text-xs text-ink-muted py-2">
                  No email deliveries logged for this hospital yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {emailLogs.slice(0, 20).map((log, i) => (
                    <div
                      key={log.id || i}
                      className="p-2.5 rounded-xl bg-canvas border border-ink-divider text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink truncate">{log.recipient}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            log.status === 'sent'
                              ? 'bg-status-successBg text-status-successInk'
                              : log.status === 'failed'
                              ? 'bg-status-dangerBg text-status-dangerInk'
                              : 'bg-status-warningBg text-status-warningInk'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <div className="text-ink-muted">
                        {log.template} {log.sent_at ? `· ${new Date(log.sent_at).toLocaleString('en-IN')}` : ''}
                      </div>
                      {log.error && (
                        <div className="text-status-dangerInk break-all">
                          Error: {log.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'license' && (
          <div className="space-y-5">
            {loadingLicense ? (
              <div className="p-6 text-center text-sm text-ink-muted flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Loading license details...</span>
              </div>
            ) : (
              <>
                {license && (
                  <div className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-2.5">
                    {!license.has_license ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-ink">No license configured</div>
                          <div className="text-sm text-ink-muted">
                            Doctor creation is currently unlimited ({license.seats_used} active). Save a license below to enforce seat limits.
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-ink-muted border border-ink-border text-sm font-semibold">
                          No license configured
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-ink">
                            Seat Usage: {license.seats_used} / {license.max_doctors ?? 'Unlimited'} doctors
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent-soft text-accent border border-accent-border text-sm font-semibold capitalize">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{license.status}</span>
                          </span>
                        </div>
                        {license.max_doctors != null && license.max_doctors > 0 && (
                          <div className="w-full h-2.5 rounded-full bg-white border border-ink-divider overflow-hidden">
                            <div
                              className="h-full bg-accent transition-all"
                              style={{
                                width: `${Math.min(100, Math.round((license.seats_used / license.max_doctors) * 100))}%`,
                              }}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                <form onSubmit={handleSaveLicense} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-ink mb-1.5">Plan Name *</label>
                      <input
                        type="text"
                        required
                        value={planName}
                        onChange={(e) => setPlanName(e.target.value)}
                        placeholder="e.g. Growth 25"
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-ink mb-1.5">Max Doctors (Seats) *</label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={maxDoctors}
                        onChange={(e) => setMaxDoctors(e.target.value)}
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-ink mb-1.5">Valid From</label>
                      <input
                        type="date"
                        value={validFrom}
                        onChange={(e) => setValidFrom(e.target.value)}
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-ink mb-1.5">Valid Until</label>
                      <input
                        type="date"
                        value={validUntil}
                        onChange={(e) => setValidUntil(e.target.value)}
                        className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">License Status</label>
                    <select
                      value={licStatus}
                      onChange={(e) => setLicStatus(e.target.value as any)}
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="expired">Expired</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-ink mb-1.5">Notes</label>
                    <textarea
                      rows={3}
                      value={licNotes}
                      onChange={(e) => setLicNotes(e.target.value)}
                      placeholder="Contract or billing notes..."
                      className="w-full px-3 py-2 bg-canvas border border-ink-border rounded-lg text-sm text-ink"
                    />
                  </div>

                  <div className="flex justify-end pt-2 border-t border-ink-divider">
                    <DSButton type="submit" variant="primary" size="md" isLoading={savingLicense}>
                      Save License
                    </DSButton>
                  </div>
                </form>
              </>
            )}
          </div>
        )}

        {tab === 'email' && (
          <div className="space-y-5">
            {/* Super Admin SMTP / DNS Test Email Verification */}
            <form
              onSubmit={handleSendTestEmail}
              className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-3.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="w-4 h-4 text-accent" />
                <span>Send Test Email (SMTP &amp; DNS Check)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Recipient Email *</label>
                  <input
                    type="email"
                    required
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="verify@yourdomain.com"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Template</label>
                  <select
                    value={testTemplate}
                    onChange={(e) => setTestTemplate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  >
                    <option value="account_invite">account_invite</option>
                    <option value="admin_account_created">admin_account_created</option>
                    <option value="password_reset">password_reset</option>
                    <option value="license_updated">license_updated</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <DSButton type="submit" variant="primary" size="md" isLoading={sendingTestEmail}>
                  Send test email
                </DSButton>
              </div>
              {testEmailResult && (
                <div
                  className={`p-3 rounded-xl border text-sm space-y-1 ${
                    testEmailResult.email_log?.status === 'failed'
                      ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                      : 'bg-white border-ink-divider text-ink'
                  }`}
                >
                  <div className="font-semibold">
                    email_log status: {testEmailResult.email_log?.status || (testEmailResult.success ? 'sent' : 'failed')}
                  </div>
                  {testEmailResult.email_log?.recipient && (
                    <div className="text-xs text-ink-muted">
                      To: {testEmailResult.email_log.recipient} · Template: {testEmailResult.email_log.template}
                    </div>
                  )}
                  {testEmailResult.email_log?.error && (
                    <div className="text-xs text-status-dangerInk break-all">
                      Error: {testEmailResult.email_log.error}
                    </div>
                  )}
                </div>
              )}
            </form>

            <div className="p-4 bg-white border border-ink-divider rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">
                  Email Delivery Log ({emailLogs.length})
                </span>
                <button
                  type="button"
                  onClick={fetchEmailLogs}
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>
              {emailLogs.length === 0 ? (
                <p className="text-xs text-ink-muted py-2">
                  No email deliveries logged for this hospital yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {emailLogs.slice(0, 20).map((log, i) => (
                    <div
                      key={log.id || i}
                      className="p-2.5 rounded-xl bg-canvas border border-ink-divider text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink truncate">{log.recipient}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            log.status === 'sent'
                              ? 'bg-status-successBg text-status-successInk'
                              : log.status === 'failed'
                              ? 'bg-status-dangerBg text-status-dangerInk'
                              : 'bg-status-warningBg text-status-warningInk'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <div className="text-ink-muted">
                        {log.template} {log.sent_at ? `· ${new Date(log.sent_at).toLocaleString('en-IN')}` : ''}
                      </div>
                      {log.error && (
                        <div className="text-status-dangerInk break-all">
                          Error: {log.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-ink">
                Account &amp; License Audit Log ({auditLogs.length})
              </p>
              <button
                type="button"
                onClick={fetchAuditLogs}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            {loadingAudit ? (
              <p className="text-sm text-ink-muted py-4">Loading audit log...</p>
            ) : auditLogs.length === 0 ? (
              <div className="p-5 bg-canvas border border-ink-divider rounded-xl text-sm text-ink-muted text-center">
                No account or license audit entries recorded yet for this hospital.
              </div>
            ) : (
              <div className="border border-ink-divider rounded-xl overflow-hidden bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-canvas border-b border-ink-divider text-ink-muted">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">When</th>
                        <th className="py-2.5 px-3 font-semibold">Who</th>
                        <th className="py-2.5 px-3 font-semibold">Action</th>
                        <th className="py-2.5 px-3 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-divider">
                      {auditLogs.map((entry) => (
                        <tr key={entry.id} className="align-top">
                          <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">
                            {entry.when ? new Date(entry.when).toLocaleString('en-IN') : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-ink">
                            <div className="font-medium">{entry.actor_name || 'System'}</div>
                            {entry.actor_email && (
                              <div className="text-xs text-ink-muted">{entry.actor_email}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-accent-soft text-accent text-xs font-semibold">
                              {entry.action}
                            </span>
                            <div className="text-xs text-ink-muted mt-0.5">{entry.entity_type}</div>
                          </td>
                          <td className="py-2.5 px-3 text-ink-body text-xs break-all max-w-[220px]">
                            {entry.new_values || entry.old_values || entry.entity_id}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'email' && (
          <div className="space-y-5">
            {/* Super Admin SMTP / DNS Test Email Verification */}
            <form
              onSubmit={handleSendTestEmail}
              className="p-4 bg-canvas border border-ink-divider rounded-2xl space-y-3.5"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="w-4 h-4 text-accent" />
                <span>Send Test Email (SMTP &amp; DNS Check)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Recipient Email *</label>
                  <input
                    type="email"
                    required
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="verify@yourdomain.com"
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-ink mb-1">Template</label>
                  <select
                    value={testTemplate}
                    onChange={(e) => setTestTemplate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-ink-border rounded-lg text-sm text-ink"
                  >
                    <option value="account_invite">account_invite</option>
                    <option value="admin_account_created">admin_account_created</option>
                    <option value="password_reset">password_reset</option>
                    <option value="license_updated">license_updated</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <DSButton type="submit" variant="primary" size="md" isLoading={sendingTestEmail}>
                  Send test email
                </DSButton>
              </div>
              {testEmailResult && (
                <div
                  className={`p-3 rounded-xl border text-sm space-y-1 ${
                    testEmailResult.email_log?.status === 'failed'
                      ? 'bg-status-dangerBg border-status-dangerBorder text-status-dangerInk'
                      : 'bg-white border-ink-divider text-ink'
                  }`}
                >
                  <div className="font-semibold">
                    email_log status: {testEmailResult.email_log?.status || (testEmailResult.success ? 'sent' : 'failed')}
                  </div>
                  {testEmailResult.email_log?.recipient && (
                    <div className="text-xs text-ink-muted">
                      To: {testEmailResult.email_log.recipient} · Template: {testEmailResult.email_log.template}
                    </div>
                  )}
                  {testEmailResult.email_log?.error && (
                    <div className="text-xs text-status-dangerInk break-all">
                      Error: {testEmailResult.email_log.error}
                    </div>
                  )}
                </div>
              )}
            </form>

            <div className="p-4 bg-white border border-ink-divider rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">
                  Email Delivery Log ({emailLogs.length})
                </span>
                <button
                  type="button"
                  onClick={fetchEmailLogs}
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>
              {emailLogs.length === 0 ? (
                <p className="text-xs text-ink-muted py-2">
                  No email deliveries logged for this hospital yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {emailLogs.slice(0, 20).map((log, i) => (
                    <div
                      key={log.id || i}
                      className="p-2.5 rounded-xl bg-canvas border border-ink-divider text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink truncate">{log.recipient}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            log.status === 'sent'
                              ? 'bg-status-successBg text-status-successInk'
                              : log.status === 'failed'
                              ? 'bg-status-dangerBg text-status-dangerInk'
                              : 'bg-status-warningBg text-status-warningInk'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <div className="text-ink-muted">
                        {log.template} {log.sent_at ? `· ${new Date(log.sent_at).toLocaleString('en-IN')}` : ''}
                      </div>
                      {log.error && (
                        <div className="text-status-dangerInk break-all">
                          Error: {log.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
};
