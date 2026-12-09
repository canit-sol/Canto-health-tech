import React from 'react';
import {
  Globe,
  Briefcase,
  Camera,
  PlayCircle,
  Share2,
  ExternalLink,
} from 'lucide-react';

export interface DoctorSocialLinks {
  website?: string;
  linkedin?: string;
  instagram?: string;
  youtube?: string;
  x?: string;
  twitter?: string;
  facebook?: string;
  [key: string]: string | undefined;
}

interface SocialLinkPillsProps {
  links?: DoctorSocialLinks | null;
  showIfHidden?: boolean;
  compact?: boolean;
  className?: string;
}

function normalizeSafeUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

const PLATFORMS: Array<{
  key: keyof DoctorSocialLinks;
  fallbackKey?: keyof DoctorSocialLinks;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'linkedin', label: 'LinkedIn', Icon: Briefcase },
  { key: 'instagram', label: 'Instagram', Icon: Camera },
  { key: 'youtube', label: 'YouTube', Icon: PlayCircle },
  { key: 'x', fallbackKey: 'twitter', label: 'X', Icon: Share2 },
  { key: 'facebook', label: 'Facebook', Icon: Share2 },
  { key: 'website', label: 'Website', Icon: Globe },
];

export const SocialLinkPills: React.FC<SocialLinkPillsProps> = ({
  links,
  showIfHidden = true,
  compact = false,
  className = '',
}) => {
  if (!links || !showIfHidden) return null;

  const items = PLATFORMS.map((p) => {
    const raw = links[p.key] || (p.fallbackKey ? links[p.fallbackKey] : undefined);
    const href = normalizeSafeUrl(raw);
    return href ? { ...p, href } : null;
  }).filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (items.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {items.map(({ key, label, href, Icon }) => (
        <a
          key={String(key)}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft text-accent font-medium transition-colors hover:bg-accent hover:text-white focus:outline-none focus:ring-2 focus:ring-accent/30 ${
            compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-[13px]'
          }`}
        >
          <Icon className={compact ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'} aria-hidden="true" />
          <span>{label}</span>
          <ExternalLink className="w-3 h-3 opacity-70 shrink-0" aria-hidden="true" />
        </a>
      ))}
    </div>
  );
};
