import React from 'react';
import { History } from 'lucide-react';
import type { StatusEvent } from '../../types/domain';
import { StatusBadge } from './Badge';

interface StatusTimelineProps {
  events: StatusEvent[];
  currentStatus: string;
}

// Immutable lifecycle audit trail (NFR-2.3): who changed the status, when, and from what
export const StatusTimeline: React.FC<StatusTimelineProps> = ({ events, currentStatus }) => {
  // Records older than the audit log may have reached their status without a logged change
  const incomplete = events.length > 0 && events[events.length - 1].toStatus !== currentStatus;
  return (
  <div className="glass-panel" style={{ padding: '1.5rem' }}>
    <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <History size={18} color="#38bdf8" /> Status History
    </h2>
    {events.length === 0 ? (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>No status changes recorded.</div>
    ) : (
      <ol className="status-timeline">
        {[...events].reverse().map((event, i) => (
          <li key={`${event.changedAt}-${i}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {event.fromStatus ? (
                <>
                  <StatusBadge status={event.fromStatus} />
                  <span style={{ color: 'var(--text-dim)' }}>→</span>
                </>
              ) : (
                <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Created as</span>
              )}
              <StatusBadge status={event.toStatus} />
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
              {event.changedAt ? (
                <>
                  {new Date(event.changedAt).toLocaleString()} · {event.changedByName}
                </>
              ) : (
                <span title="Reconstructed for a record older than the history log">time and actor not recorded (before history tracking)</span>
              )}
            </div>
          </li>
        ))}
      </ol>
    )}
    {incomplete && (
      <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '1rem' }}>
        Earlier status changes (to {currentStatus}) happened before history was recorded.
      </div>
    )}
  </div>
  );
};
