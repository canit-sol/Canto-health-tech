import React from 'react';
import { MapPin, Phone, Mail, Clock, CheckCircle2, Navigation } from 'lucide-react';
import { Branch } from '../../types/database';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';

interface BranchDiscoveryProps {
  branches: Branch[];
  onBookAtBranch?: (branch: Branch) => void;
}

export const BranchDiscovery: React.FC<BranchDiscoveryProps> = ({ branches }) => {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-ink tracking-tight">Care Hubs & Facility Network</h1>
        <p className="text-sm text-ink-muted mt-1">
          Modern clinic environments designed for comfort, rapid diagnostics, and zero-friction healthcare.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {branches.map((b) => (
          <div key={b.id} className="bg-white rounded-lg border border-ink-divider p-6 flex flex-col justify-between shadow-subtle hover:border-accent transition-all">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-ink-divider">
                <span className="text-xs tabular-nums font-semibold text-accent">{b.code}</span>
                <Badge variant="booked">OPERATIONAL</Badge>
              </div>

              <h3 className="text-lg font-bold text-ink mt-3">{b.name}</h3>
              <p className="text-xs text-ink-muted mt-1 flex items-start gap-1.5 leading-relaxed">
                <MapPin className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                {b.address_line1}, {b.city}, {b.state} - {b.postal_code}
              </p>

              <div className="mt-4 space-y-2 text-xs text-ink-muted bg-canvas p-3 rounded border border-ink-divider">
                <div className="flex items-center justify-between">
                  <span>Operating Timezone:</span>
                  <strong className="text-ink">{b.timezone}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>Average Wait Time:</span>
                  <strong className="text-status-successInk">6 Minutes</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>In-House Pharmacy:</span>
                  <strong className="text-ink">Available</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>Direct Hotline:</span>
                  <strong className="text-ink">{b.phone}</strong>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-ink-divider flex items-center justify-between">
              <span className="text-xs text-ink-muted">{b.email}</span>
              <a
                href={`https://maps.google.com/?q=${encodeURIComponent(b.name + ' ' + b.city)}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
              >
                <Navigation className="w-3.5 h-3.5" /> Directions
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
