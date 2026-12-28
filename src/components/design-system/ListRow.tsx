import React from 'react';
import { apiUrl } from '../../lib/apiConfig';

export interface DSListRowProps {
  leading?: React.ReactNode;
  initials?: string;
  imageUrl?: string | null;
  imageAlt?: string;
  avatarShape?: 'circle' | 'rounded';
  title: string;
  badge?: React.ReactNode;
  meta?: Array<string | React.ReactNode>;
  action?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

/**
 * Standardized directory list row from Platform Command Overview:
 * initials circle / logo tile, 14px semi-bold name, inline status pill,
 * bullet-separated metadata, and right-aligned action slot.
 */
export const DSListRow: React.FC<DSListRowProps> = ({
  leading,
  initials,
  imageUrl,
  imageAlt,
  avatarShape = 'circle',
  title,
  badge,
  meta = [],
  action,
  onClick,
  className = '',
}) => {
  const cleanMeta = meta.filter((item) => item !== null && item !== undefined && item !== '');
  const shapeClass = avatarShape === 'circle' ? 'rounded-full' : 'rounded-xl';

  return (
    <div
      onClick={onClick}
      className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white transition-colors ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {leading ? (
          leading
        ) : (
          <div
            className={`w-10 h-10 ${shapeClass} bg-accent-soft border border-accent-border/35 flex items-center justify-center shrink-0 text-accent font-semibold text-xs overflow-hidden`}
          >
            {imageUrl ? (
              <img
                src={apiUrl(imageUrl)}
                alt={imageAlt || title}
                className="w-full h-full object-cover"
              />
            ) : (
              <span>{(initials || title.slice(0, 2)).toUpperCase()}</span>
            )}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sm text-ink truncate">{title}</span>
            {badge}
          </div>

          {cleanMeta.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-ink-muted mt-0.5">
              {cleanMeta.map((item, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span aria-hidden="true">&bull;</span>}
                  <span>{item}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>

      {action && (
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {action}
        </div>
      )}
    </div>
  );
};
