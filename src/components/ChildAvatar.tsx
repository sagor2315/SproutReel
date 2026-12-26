import React from 'react';
import { AvatarId } from '../types';

export interface AvatarDefinition {
  id: AvatarId;
  label: string;
  premium: boolean;
  bgClass: string;
}

export const AVATAR_CATALOG: AvatarDefinition[] = [
  { id: 'fox', label: 'Fox', premium: false, bgClass: 'bg-orange-100' },
  { id: 'bear', label: 'Bear', premium: false, bgClass: 'bg-amber-100' },
  { id: 'bunny', label: 'Bunny', premium: false, bgClass: 'bg-sky-100' },
  { id: 'panda', label: 'Panda', premium: false, bgClass: 'bg-slate-100' },
  { id: 'dino', label: 'Dino', premium: true, bgClass: 'bg-emerald-100' },
  { id: 'owl', label: 'Owl', premium: true, bgClass: 'bg-indigo-100' },
  { id: 'whale', label: 'Whale', premium: true, bgClass: 'bg-cyan-100' },
  { id: 'astronaut', label: 'Astro', premium: true, bgClass: 'bg-yellow-100' },
];

interface ChildAvatarProps {
  avatarId: AvatarId;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-9 h-9',
  md: 'w-12 h-12',
  lg: 'w-16 h-16',
  xl: 'w-20 h-20',
};

export const ChildAvatar: React.FC<ChildAvatarProps> = ({
  avatarId,
  size = 'md',
  className = '',
}) => {
  const def = AVATAR_CATALOG.find((a) => a.id === avatarId) ?? AVATAR_CATALOG[0];

  return (
    <div
      className={`${SIZE_MAP[size]} ${def.bgClass} rounded-full flex items-center justify-center overflow-hidden shrink-0 border-2 border-white shadow-sm ${className}`}
      aria-label={`${def.label} avatar`}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full" fill="none">
        {avatarId === 'fox' && (
          <>
            <path d="M12 14L26 24L16 32L12 14Z" fill="#EA580C" />
            <path d="M52 14L38 24L48 32L52 14Z" fill="#EA580C" />
            <circle cx="32" cy="36" r="18" fill="#F97316" />
            <path d="M18 42C22 48 42 48 46 42C42 52 22 52 18 42Z" fill="#FFF7ED" />
            <circle cx="25" cy="34" r="2.8" fill="#1E293B" />
            <circle cx="39" cy="34" r="2.8" fill="#1E293B" />
            <circle cx="32" cy="41" r="3" fill="#1E293B" />
            <circle cx="21" cy="39" r="3" fill="#FDBA74" opacity="0.7" />
            <circle cx="43" cy="39" r="3" fill="#FDBA74" opacity="0.7" />
          </>
        )}
        {avatarId === 'bear' && (
          <>
            <circle cx="17" cy="20" r="8" fill="#92400E" />
            <circle cx="47" cy="20" r="8" fill="#92400E" />
            <circle cx="17" cy="20" r="4" fill="#FDE68A" />
            <circle cx="47" cy="20" r="4" fill="#FDE68A" />
            <circle cx="32" cy="36" r="18" fill="#B45309" />
            <ellipse cx="32" cy="41" rx="9" ry="7" fill="#FEF3C7" />
            <circle cx="25" cy="33" r="2.7" fill="#1E293B" />
            <circle cx="39" cy="33" r="2.7" fill="#1E293B" />
            <ellipse cx="32" cy="38.5" rx="3.4" ry="2.4" fill="#1E293B" />
          </>
        )}
        {avatarId === 'bunny' && (
          <>
            <ellipse cx="23" cy="18" rx="5.5" ry="13" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.5" />
            <ellipse cx="41" cy="18" rx="5.5" ry="13" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.5" />
            <ellipse cx="23" cy="18" rx="2.5" ry="8" fill="#FDA4AF" />
            <ellipse cx="41" cy="18" rx="2.5" ry="8" fill="#FDA4AF" />
            <circle cx="32" cy="39" r="17" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
            <circle cx="25" cy="37" r="2.6" fill="#1E293B" />
            <circle cx="39" cy="37" r="2.6" fill="#1E293B" />
            <circle cx="32" cy="42" r="2.4" fill="#FB7185" />
          </>
        )}
        {avatarId === 'panda' && (
          <>
            <circle cx="17" cy="20" r="7.5" fill="#1E293B" />
            <circle cx="47" cy="20" r="7.5" fill="#1E293B" />
            <circle cx="32" cy="36" r="18" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
            <ellipse cx="24" cy="35" rx="5" ry="6" transform="rotate(-15 24 35)" fill="#1E293B" />
            <ellipse cx="40" cy="35" rx="5" ry="6" transform="rotate(15 40 35)" fill="#1E293B" />
            <circle cx="24.5" cy="34" r="1.8" fill="#FFFFFF" />
            <circle cx="39.5" cy="34" r="1.8" fill="#FFFFFF" />
            <ellipse cx="32" cy="42" rx="3.2" ry="2.2" fill="#1E293B" />
          </>
        )}
        {avatarId === 'dino' && (
          <>
            <path d="M22 14L27 20H18L22 14Z" fill="#059669" />
            <path d="M32 11L37 19H27L32 11Z" fill="#059669" />
            <path d="M42 14L46 20H37L42 14Z" fill="#059669" />
            <circle cx="32" cy="37" r="18" fill="#10B981" />
            <ellipse cx="32" cy="44" rx="11" ry="6.5" fill="#A7F3D0" />
            <circle cx="24.5" cy="33" r="2.8" fill="#064E3B" />
            <circle cx="39.5" cy="33" r="2.8" fill="#064E3B" />
            <path d="M26 42Q32 47 38 42" stroke="#065F46" strokeWidth="2.5" strokeLinecap="round" />
          </>
        )}
        {avatarId === 'owl' && (
          <>
            <path d="M15 17L24 23L17 29L15 17Z" fill="#4338CA" />
            <path d="M49 17L40 23L47 29L49 17Z" fill="#4338CA" />
            <circle cx="32" cy="36" r="18" fill="#6366F1" />
            <circle cx="24" cy="34" r="7.5" fill="#EEF2FF" />
            <circle cx="40" cy="34" r="7.5" fill="#EEF2FF" />
            <circle cx="24" cy="34" r="3" fill="#1E1B4B" />
            <circle cx="40" cy="34" r="3" fill="#1E1B4B" />
            <path d="M29 40L35 40L32 45L29 40Z" fill="#F59E0B" />
          </>
        )}
        {avatarId === 'whale' && (
          <>
            <path d="M32 13V21" stroke="#0284C7" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M32 13C29 9 25 10 24 13" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M32 13C35 9 39 10 40 13" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
            <ellipse cx="32" cy="39" rx="20" ry="15" fill="#0284C7" />
            <path d="M16 44C24 49 40 49 48 44C45 51 19 51 16 44Z" fill="#E0F2FE" />
            <circle cx="23" cy="37" r="2.6" fill="#0F172A" />
            <circle cx="41" cy="37" r="2.6" fill="#0F172A" />
            <path d="M27 42Q32 45 37 42" stroke="#E0F2FE" strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}
        {avatarId === 'astronaut' && (
          <>
            <circle cx="32" cy="35" r="20" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="2" />
            <rect x="17" y="23" width="30" height="21" rx="10" fill="#1E3A8A" />
            <circle cx="26" cy="33" r="2.5" fill="#FDE047" />
            <circle cx="38" cy="33" r="2.5" fill="#FDE047" />
            <path d="M27 38Q32 42 37 38" stroke="#FDE047" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M22 27H28" stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
      </svg>
    </div>
  );
};
