import React, { useState } from 'react';
import { 
  Building2, Users, Calendar, Activity, ShieldCheck, 
  Plus, MessageSquare, CheckCircle2, Clock, AlertCircle, RefreshCw, Send
} from 'lucide-react';
import { Hospital, Branch, Doctor, Appointment, WhatsAppNotification } from '../../types/database';
import { cantoDB } from '../../lib/supabaseClient';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { useToast } from '../common/Toast';

interface AdminDashboardProps {
  hospital: Hospital;
  branches: Branch[];
  doctors: Doctor[];
  appointments: Appointment[];
  notifications: WhatsAppNotification[];
  activeSubTab?: 'overview' | 'doctors' | 'branches' | 'outbox' | 'master-log';
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  hospital,
  branches,
  doctors,
  appointments,
  notifications,
  activeSubTab = 'overview',
}) => {
  const { showToast } = useToast();
  const [currentTab, setCurrentTab] = useState<'overview' | 'doctors' | 'branches' | 'outbox' | 'master-log'>(activeSubTab);

  // Add Doctor Modal
  const [isAddDoctorOpen, setIsAddDoctorOpen] = useState(false);
  const [docFirstName, setDocFirstName] = useState('');
  const [docLastName, setDocLastName] = useState('');
  const [docEmail, setDocEmail] = useState('');
  const [docQualification, setDocQualification] = useState('');
  const [docFee, setDocFee] = useState('1000');
  const [docBio, setDocBio] = useState('');

  // Add Branch Modal
  const [isAddBranchOpen, setIsAddBranchOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');

  const confirmedAppointments = appointments.filter(a => a.status === 'confirmed').length;
  const completedAppointments = appointments.filter(a => a.status === 'completed').length;
  const cancelledAppointments = appointments.filter(a => a.status === 'cancelled').length;

  const handleCreateDoctor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFirstName || !docLastName || !docEmail) return;

    cantoDB.upsertDoctor({
      profile: {
        id: '',
        first_name: docFirstName.startsWith('Dr.') ? docFirstName : `Dr. ${docFirstName}`,
        last_name: docLastName,
        email: docEmail,
        phone: '+91 98450 99881',
        avatar_url: 'https://images.unsplash.com/photo-1594824813571-638f02638520?auto=format&fit=crop&q=80&w=260&h=260',
        created_at: new Date().toISOString()
      },
      qualification: docQualification || 'MBBS, MD',
      experience_years: 6,
      bio: docBio || 'Consultant clinician and healthcare specialist.',
      consultation_fee: parseFloat(docFee) || 900,
      is_verified: true,
      medical_license_number: `KMC-${Math.floor(10000 + Math.random() * 90000)}-2026`
    });

    showToast({
      type: 'success',
      title: 'Doctor Profile Created',
      message: `${docFirstName} ${docLastName} registered into hospital tenant roster.`
    });

    setIsAddDoctorOpen(false);
    setDocFirstName('');
    setDocLastName('');
    setDocEmail('');
    setDocBio('');
  };

  const handleCreateBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName) return;

    cantoDB.addBranch({
      name: branchName,
      code: branchCode || `CANTO-BLR-${Math.floor(10 + Math.random() * 90)}`,
      address_line1: branchAddress || '100 Feet Road, Outer Ring',
      city: 'Bengaluru',
      phone: branchPhone || '+91 80 4912 0500'
    });

    showToast({
      type: 'success',
      title: 'Branch Facility Commissioned',
      message: `${branchName} added to the CANTO network.`
    });

    setIsAddBranchOpen(false);
    setBranchName('');
    setBranchCode('');
    setBranchAddress('');
    setBranchPhone('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
      {/* Enterprise Title Bar */}
      <div className="bg-white p-6 rounded-lg border border-canto-border shadow-subtle mb-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-canto-primary">
              Hospital Command Center
            </h1>
            <Badge variant="teal">TENANT: {hospital.name}</Badge>
          </div>
          <p className="text-xs text-canto-secondary mt-1">
            Enterprise Registry: {hospital.license_number} &bull; Timezone: {hospital.timezone} &bull; PostgreSQL Multi-Tenant Schema
          </p>
        </div>

        {/* Sub-tab navigation */}
        <div className="flex flex-wrap items-center gap-1.5 bg-canto-surface p-1 rounded-md border border-canto-border">
          <button
            onClick={() => setCurrentTab('overview')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              currentTab === 'overview' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Metrics
          </button>
          <button
            onClick={() => setCurrentTab('doctors')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              currentTab === 'doctors' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Doctors ({doctors.length})
          </button>
          <button
            onClick={() => setCurrentTab('branches')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              currentTab === 'branches' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Facilities ({branches.length})
          </button>
          <button
            onClick={() => setCurrentTab('outbox')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              currentTab === 'outbox' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Zoho WhatsApp Outbox ({notifications.length})
          </button>
          <button
            onClick={() => setCurrentTab('master-log')}
            className={`px-3 py-1.5 rounded text-xs font-semibold transition-all ${
              currentTab === 'master-log' ? 'bg-white text-canto-teal shadow-sm border border-canto-border' : 'text-canto-secondary hover:text-canto-primary'
            }`}
          >
            Master Appointments ({appointments.length})
          </button>
        </div>
      </div>

      {/* SUBTAB 1: Overview & Metrics */}
      {currentTab === 'overview' && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-lg border border-canto-border">
              <span className="text-xs text-canto-secondary block">Total Appointments</span>
              <div className="text-3xl font-extrabold text-canto-primary mt-2">{appointments.length}</div>
              <span className="text-[11px] text-emerald-700 font-medium block mt-1">Live synchronized</span>
            </div>

            <div className="bg-white p-5 rounded-lg border border-canto-border">
              <span className="text-xs text-canto-secondary block">Active Confirmed</span>
              <div className="text-3xl font-extrabold text-emerald-700 mt-2">{confirmedAppointments}</div>
              <span className="text-[11px] text-canto-secondary block mt-1">Ready for consultation</span>
            </div>

            <div className="bg-white p-5 rounded-lg border border-canto-border">
              <span className="text-xs text-canto-secondary block">Completed Consultations</span>
              <div className="text-3xl font-extrabold text-canto-deep-teal mt-2">{completedAppointments}</div>
              <span className="text-[11px] text-canto-secondary block mt-1">SOAP notes recorded</span>
            </div>

            <div className="bg-white p-5 rounded-lg border border-canto-border">
              <span className="text-xs text-canto-secondary block">Cancelled & Released</span>
              <div className="text-3xl font-extrabold text-rose-600 mt-2">{cancelledAppointments}</div>
              <span className="text-[11px] text-canto-secondary block mt-1">Slots restored to pool</span>
            </div>
          </div>

          {/* Quick System Integrity Check */}
          <div className="bg-white p-6 rounded-lg border border-canto-border space-y-4">
            <h3 className="text-sm font-bold text-canto-primary">System Integrity & Multi-Tenant Audit</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3.5 bg-canto-surface rounded border border-canto-border/70">
                <span className="font-semibold text-canto-primary block">Database Row Level Security</span>
                <span className="text-emerald-700 font-medium block mt-1">FORCED on all 22 tables</span>
              </div>
              <div className="p-3.5 bg-canto-surface rounded border border-canto-border/70">
                <span className="font-semibold text-canto-primary block">Partial Unique Index</span>
                <span className="text-emerald-700 font-medium block mt-1">`idx_appointments_active_slot` Active</span>
              </div>
              <div className="p-3.5 bg-canto-surface rounded border border-canto-border/70">
                <span className="font-semibold text-canto-primary block">Messaging Gateway</span>
                <span className="text-canto-teal font-medium block mt-1">Zoho CPaaS Outbox Engine Ready</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: Doctor Management */}
      {currentTab === 'doctors' && (
        <div className="bg-white rounded-lg border border-canto-border overflow-hidden shadow-subtle">
          <div className="p-4 border-b border-canto-border flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-canto-primary">Practitioner Directory & Roster</h2>
              <p className="text-xs text-canto-secondary">Manage doctor credentials, fees, and assignments.</p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddDoctorOpen(true)}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Add Doctor
            </Button>
          </div>

          <div className="divide-y divide-canto-border/70">
            {doctors.map((d) => (
              <div key={d.id} className="p-4 flex items-center justify-between hover:bg-canto-surface/50 transition-colors">
                <div className="flex items-center gap-3.5">
                  <img
                    src={d.profile.avatar_url}
                    alt={d.profile.first_name}
                    className="w-10 h-10 rounded-full object-cover border border-canto-border"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-canto-primary">
                        {d.profile.first_name} {d.profile.last_name}
                      </span>
                      <ShieldCheck className="w-3.5 h-3.5 text-canto-teal" />
                      <span className="text-xs text-canto-secondary font-mono">({d.medical_license_number})</span>
                    </div>
                    <p className="text-xs text-canto-secondary">{d.qualification} &bull; {d.specialities[0]?.name}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <span className="font-bold text-canto-primary">₹{d.consultation_fee} OPD</span>
                  <Badge variant="confirmed">Active</Badge>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 3: Facilities Management */}
      {currentTab === 'branches' && (
        <div className="bg-white rounded-lg border border-canto-border overflow-hidden shadow-subtle">
          <div className="p-4 border-b border-canto-border flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-canto-primary">Facilities & Care Hubs</h2>
              <p className="text-xs text-canto-secondary">Physical branches scoped under this hospital tenant.</p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddBranchOpen(true)}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Add Care Hub
            </Button>
          </div>

          <div className="divide-y divide-canto-border/70">
            {branches.map((b) => (
              <div key={b.id} className="p-4 flex items-center justify-between hover:bg-canto-surface/50 transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-canto-primary">{b.name}</span>
                    <span className="text-xs font-mono font-medium text-canto-teal bg-canto-soft-teal px-1.5 py-0.5 rounded">{b.code}</span>
                  </div>
                  <p className="text-xs text-canto-secondary mt-0.5">{b.address_line1}, {b.city} &bull; Phone: {b.phone}</p>
                </div>

                <div className="text-right text-xs">
                  <Badge variant="confirmed">OPERATIONAL</Badge>
                  <p className="text-canto-secondary mt-1">{b.timezone}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 4: Zoho CPaaS WhatsApp Outbox Monitor */}
      {currentTab === 'outbox' && (
        <div className="bg-white rounded-lg border border-canto-border overflow-hidden shadow-subtle space-y-4">
          <div className="p-4 border-b border-canto-border flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-canto-primary">Zoho CPaaS WhatsApp Outbox Queue</h2>
                <Badge variant="teal">Asynchronous Dispatcher</Badge>
              </div>
              <p className="text-xs text-canto-secondary mt-0.5">
                Demonstrates the transactional outbox pattern. Notifications are committed with booking and delivered asynchronously.
              </p>
            </div>
          </div>

          <div className="divide-y divide-canto-border/70">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-canto-secondary">No notification records in outbox.</div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className="p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-canto-primary">{n.patient_phone}</span>
                      <span className="text-canto-secondary">({n.template_id})</span>
                      <Badge variant={n.status === 'delivered' ? 'confirmed' : n.status === 'submitted' ? 'pending' : 'neutral'}>
                        {n.status.toUpperCase()}
                      </Badge>
                    </div>

                    <p className="text-canto-secondary mt-1">
                      Recipient: <strong>{n.template_params.patient_name}</strong> &bull; Booking Ref: <strong className="font-mono text-canto-teal">{n.template_params.booking_reference}</strong>
                    </p>
                  </div>

                  <div className="text-left md:text-right font-mono text-[11px] text-canto-secondary">
                    <span>Zoho ID: {n.zoho_message_id || 'Generating...'}</span>
                    <span className="block text-canto-secondary/70">{new Date(n.created_at).toLocaleTimeString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: Master Appointments */}
      {currentTab === 'master-log' && (
        <div className="bg-white rounded-lg border border-canto-border overflow-hidden shadow-subtle">
          <div className="p-4 border-b border-canto-border flex items-center justify-between">
            <h2 className="text-base font-bold text-canto-primary">Central Master Appointments Audit Log</h2>
            <span className="text-xs text-canto-secondary">Total: {appointments.length} entries</span>
          </div>

          <div className="divide-y divide-canto-border/70">
            {appointments.map((a) => (
              <div key={a.id} className="p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-canto-primary">{a.patient?.profile.first_name} {a.patient?.profile.last_name}</span>
                    <span className="text-canto-secondary font-mono">[{a.booking_reference}]</span>
                    <Badge variant={a.status === 'confirmed' ? 'confirmed' : a.status === 'completed' ? 'completed' : 'cancelled'}>
                      {a.status.toUpperCase()}
                    </Badge>
                  </div>
                  <p className="text-canto-secondary mt-0.5">
                    Dr: {a.doctor?.profile.first_name} {a.doctor?.profile.last_name} &bull; {a.appointment_date} at {a.start_time}
                  </p>
                  <p className="text-canto-primary/80 mt-1">Reason: {a.chief_complaint}</p>
                </div>

                <div className="text-left md:text-right">
                  <span className="font-mono font-medium text-canto-secondary block">Slot: {a.slot_id}</span>
                  <span className="text-[11px] text-canto-secondary">Payment: {a.payment_status.toUpperCase()}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Doctor Modal */}
      <Modal
        isOpen={isAddDoctorOpen}
        onClose={() => setIsAddDoctorOpen(false)}
        title="Register New Clinician"
        subtitle="Add a licensed doctor to this hospital tenant roster."
        maxWidth="md"
      >
        <form onSubmit={handleCreateDoctor} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-semibold text-canto-primary block mb-1">First Name</label>
              <input
                type="text"
                value={docFirstName}
                onChange={(e) => setDocFirstName(e.target.value)}
                placeholder="Dr. Rajesh"
                className="w-full px-3 py-2 text-xs canto-input rounded"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-canto-primary block mb-1">Last Name</label>
              <input
                type="text"
                value={docLastName}
                onChange={(e) => setDocLastName(e.target.value)}
                placeholder="Verma"
                className="w-full px-3 py-2 text-xs canto-input rounded"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Official Email</label>
            <input
              type="email"
              value={docEmail}
              onChange={(e) => setDocEmail(e.target.value)}
              placeholder="dr.rajesh@cantohealth.io"
              className="w-full px-3 py-2 text-xs canto-input rounded"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Qualifications</label>
            <input
              type="text"
              value={docQualification}
              onChange={(e) => setDocQualification(e.target.value)}
              placeholder="MBBS, MD (Cardiology)"
              className="w-full px-3 py-2 text-xs canto-input rounded"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">OPD Consultation Fee (₹)</label>
            <input
              type="number"
              value={docFee}
              onChange={(e) => setDocFee(e.target.value)}
              className="w-full px-3 py-2 text-xs canto-input rounded"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Professional Bio</label>
            <textarea
              rows={2}
              value={docBio}
              onChange={(e) => setDocBio(e.target.value)}
              placeholder="Clinical experience and focus areas..."
              className="w-full px-3 py-2 text-xs canto-input rounded resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-canto-border">
            <Button variant="ghost" size="sm" type="button" onClick={() => setIsAddDoctorOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Register Clinician
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Branch Modal */}
      <Modal
        isOpen={isAddBranchOpen}
        onClose={() => setIsAddBranchOpen(false)}
        title="Commission New Care Hub"
        subtitle="Provision a physical clinic facility under this hospital entity."
        maxWidth="md"
      >
        <form onSubmit={handleCreateBranch} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Facility Name</label>
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="e.g. Whitefield Care Hub"
              className="w-full px-3 py-2 text-xs canto-input rounded"
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Branch Code</label>
            <input
              type="text"
              value={branchCode}
              onChange={(e) => setBranchCode(e.target.value)}
              placeholder="e.g. CANTO-BLR-04"
              className="w-full px-3 py-2 text-xs canto-input rounded"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Address</label>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="Main Road, Whitefield"
              className="w-full px-3 py-2 text-xs canto-input rounded"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-canto-primary block mb-1">Contact Phone</label>
            <input
              type="text"
              value={branchPhone}
              onChange={(e) => setBranchPhone(e.target.value)}
              placeholder="+91 80 4912 0400"
              className="w-full px-3 py-2 text-xs canto-input rounded"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-canto-border">
            <Button variant="ghost" size="sm" type="button" onClick={() => setIsAddBranchOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Commission Facility
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
