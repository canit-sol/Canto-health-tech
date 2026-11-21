import React from 'react';

interface InitialsTileProps {
  name: string;
  aspect?: 'video' | 'square' | 'circle';
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
}

export const InitialsTile: React.FC<InitialsTileProps> = ({
  name,
  aspect = 'video',
  className = '',
  size = 'md',
  subtitle,
}) => {
  // Extract clean 2-letter uppercase initials or acronyms
  const cleanName = name.replace(/^Dr\.\s+/i, '').trim();
  const parts = cleanName.split(/\s+/).filter(Boolean);
  
  let initials = '';
  if (parts.length > 0 && /^[A-Z]{2,4}$/.test(parts[0])) {
    // Acronyms like RPS, CLF, VS
    initials = parts[0];
  } else if (parts.length >= 2) {
    // Two or more words (e.g. "Doc 1" -> "D1", "Central Health" -> "CH")
    initials = `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  } else {
    initials = (parts[0]?.substring(0, 2) || 'CH').toUpperCase();
  }

  const aspectClass = aspect === 'video'
    ? 'aspect-video w-full'
    : aspect === 'circle'
    ? 'aspect-square rounded-full'
    : 'aspect-square w-full';

  const fontSizes = {
    sm: 'text-base font-semibold',
    md: 'text-xl font-bold',
    lg: 'text-3xl font-bold',
  };

  return (
    <div
      role="img"
      aria-label={name}
      className={`bg-[#193638] text-white flex flex-col items-center justify-center select-none overflow-hidden ${aspectClass} ${className}`}
    >
      <span className={`tracking-normal font-sans text-white/95 ${fontSizes[size]}`}>
        {initials}
      </span>
      {subtitle && aspect === 'video' && (
        <span className="text-sm text-white/70 mt-1 font-normal font-sans">
          {subtitle}
        </span>
      )}
    </div>
  );
};
