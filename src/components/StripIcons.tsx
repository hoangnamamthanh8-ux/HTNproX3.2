import React from 'react';
import { MixerChannel, StripIconKey } from '../types/mixer';

export function resolveChannelIconKey(ch: Pick<MixerChannel, 'id' | 'kind' | 'icon'>): StripIconKey {
  if (ch.icon && ch.icon !== 'auto') return ch.icon;
  if (ch.kind === 'fx') return 'fx';
  if (ch.id === 1) return 'kick';
  if (ch.id === 2) return 'snare';
  if (ch.id >= 3 && ch.id <= 4) return 'tom';
  if (ch.id === 5) return 'bass';
  if (ch.id === 6) return 'eguitar';
  if (ch.id === 7) return 'keys';
  if (ch.id >= 8 && ch.id <= 10) return 'mic';
  if (ch.id === 11 || ch.id === 12) return 'dj';
  if (ch.kind === 'aux') return 'monitor';
  if (ch.kind === 'master') return 'full';
  if (ch.kind === 'mtx') return 'linearray';
  return 'auto';
}

export const StripIconSvg: React.FC<{ iconKey: StripIconKey; size?: number; color?: string }> = ({
  iconKey,
  size = 11,
  color,
}) => {
  const stroke = color || 'currentColor';
  const fillTint = color ? `${color}38` : 'currentColor';
  const fillOpacity = color ? 1 : 0.22;

  switch (iconKey) {
    case 'kick':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="24" cy="24" r="15" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="24" cy="24" r="9.5" />
          <circle cx="24" cy="24" r="3.8" fill={stroke} stroke="none" />
          <path d="M13 35 9 44M35 35l4 9M24 39v4" />
        </svg>
      );
    case 'snare':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 7l8 10M35 5l-7 12" />
          <circle cx="14" cy="7" r="2.4" fill={stroke} stroke="none" />
          <circle cx="35" cy="5" r="2.4" fill={stroke} stroke="none" />
          <rect x="10" y="20" width="28" height="11" rx="2.5" fill={fillTint} fillOpacity={fillOpacity} />
          <ellipse cx="24" cy="20" rx="14" ry="4.4" fill={fillTint} fillOpacity={0.55} />
          <path d="M15 24v4M24 25v4M33 24v4M14 35l-3 8M34 35l3 8" />
        </svg>
      );
    case 'hihat':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="24" cy="18" rx="15" ry="4" fill={fillTint} fillOpacity={fillOpacity} />
          <ellipse cx="24" cy="22" rx="15" ry="4" />
          <path d="M24 9v33M16 42l8-7 8 7" />
        </svg>
      );
    case 'tom':
    case 'drums':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="11" y="15" width="26" height="18" rx="4" fill={fillTint} fillOpacity={fillOpacity} />
          <ellipse cx="24" cy="15" rx="13" ry="4.2" fill={fillTint} fillOpacity={0.55} />
          <path d="M16 19v10M24 20v10M32 19v10M18 33l-4 9M30 33l4 9" />
        </svg>
      );
    case 'cymbal':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 19q18-9 36 0" fill={fillTint} fillOpacity={fillOpacity} />
          <ellipse cx="24" cy="19" rx="18" ry="4" />
          <circle cx="24" cy="15" r="2.6" fill={stroke} stroke="none" />
          <path d="M24 19v23M16 42h16" />
        </svg>
      );
    case 'bass':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M27 21 39 9" />
          <path d="M36 6l6 6-3 3-6-6z" fill={stroke} stroke="none" />
          <path d="M21 18c-5-2-11 2-12 8-1 7 4 13 11 13 6 0 11-5 10-11 0-4-4-8-9-10z" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="19" cy="30" r="3" fill={stroke} stroke="none" />
        </svg>
      );
    case 'eguitar':
    case 'guitar':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M26 22 40 8M35 7l6 6" />
          <path d="M18 17l4 4c4-1 8 2 9 6 1 6-3 12-9 13-6 1-12-4-13-10-1-5 3-10 9-13z" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="18" cy="30" r="3.2" fill={stroke} stroke="none" />
          <path d="M13 33l7 5" />
        </svg>
      );
    case 'aguitar':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M27 20 39 8M36 6l6 6" />
          <path d="M22 17c-4-1-8 2-8 6 0 2-3 4-5 7-2 5 2 11 8 11 7 0 12-5 11-11 0-3-2-5-2-7 0-4-1-5-4-6z" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="20" cy="27" r="3.4" />
        </svg>
      );
    case 'keys':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="13" width="36" height="22" rx="3" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M15 13v22M24 13v22M33 13v22" />
          <rect x="12" y="13" width="5.5" height="12" rx="1" fill={stroke} stroke="none" />
          <rect x="21.2" y="13" width="5.5" height="12" rx="1" fill={stroke} stroke="none" />
          <rect x="30.5" y="13" width="5.5" height="12" rx="1" fill={stroke} stroke="none" />
        </svg>
      );
    case 'synth':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="12" width="36" height="24" rx="3" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M11 20h10M11 27h26M11 32h26" />
          <circle cx="29" cy="19" r="2.2" fill={stroke} stroke="none" />
          <circle cx="35" cy="19" r="2.2" fill={stroke} stroke="none" />
          <path d="M12 20c3-5 6 5 9 0" />
        </svg>
      );
    case 'mic':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="16" y="7" width="16" height="22" rx="8" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M11 23a13 13 0 0 0 26 0M24 36v7M16 43h16" />
          <path d="M17 15h14M17 21h14" strokeWidth="1.8" />
        </svg>
      );
    case 'headmic':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 24a14 14 0 0 1 28 0" />
          <rect x="6" y="21" width="6" height="10" rx="2.5" fill={fillTint} fillOpacity={fillOpacity} />
          <rect x="36" y="21" width="6" height="10" rx="2.5" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M36 30c0 6-6 9-12 9" />
          <circle cx="22" cy="39" r="3" fill={stroke} stroke="none" />
        </svg>
      );
    case 'sax':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 9h7v21c0 6 8 7 11 1l2-5" />
          <ellipse cx="36" cy="24" rx="5.5" ry="3.5" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="23" cy="18" r="1.8" fill={stroke} stroke="none" />
          <circle cx="23" cy="24" r="1.8" fill={stroke} stroke="none" />
        </svg>
      );
    case 'trumpet':
    case 'brass':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 24h22l11-8v16l-11-8" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M15 17v7M20 17v7M25 17v7M10 20v8" />
        </svg>
      );
    case 'violin':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M29 19 41 7" />
          <path d="M24 18c-5 0-8 4-7 7-4 2-6 7-3 12 3 4 9 4 13 1 4-4 4-9 1-12 2-4 0-8-4-8z" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M10 40 38 12" strokeWidth="1.8" />
        </svg>
      );
    case 'tranh':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 31L36 12l6 8-30 19z" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M14 29l20-12M17 32l20-12M23 23v6M28 20v6" />
        </svg>
      );
    case 'dj':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="24" cy="24" r="16" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="24" cy="24" r="5" fill={stroke} stroke="none" />
          <path d="M24 13a11 11 0 0 1 11 11M24 35a11 11 0 0 1-11-11" />
        </svg>
      );
    case 'playback':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="7" y="9" width="34" height="30" rx="5" fill={fillTint} fillOpacity={fillOpacity} />
          <polygon points="20,17 33,24 20,31" fill={stroke} stroke="none" />
        </svg>
      );
    case 'full':
    case 'speaker':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="11" y="6" width="26" height="36" rx="4" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="24" cy="16" r="4.5" />
          <circle cx="24" cy="30" r="8" />
          <circle cx="24" cy="30" r="3" fill={stroke} stroke="none" />
        </svg>
      );
    case 'sub':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="7" y="9" width="34" height="30" rx="4" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="24" cy="24" r="10" />
          <circle cx="24" cy="24" r="4" fill={stroke} stroke="none" />
        </svg>
      );
    case 'monitor':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="8,36 16,13 40,22 40,36" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="23" cy="27" r="5" />
          <circle cx="33" cy="29" r="3" fill={stroke} stroke="none" />
        </svg>
      );
    case 'linearray':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="10" y="7" width="28" height="9" rx="2" fill={fillTint} fillOpacity={fillOpacity} />
          <rect x="11" y="19" width="26" height="9" rx="2" fill={fillTint} fillOpacity={fillOpacity} />
          <rect x="13" y="31" width="22" height="9" rx="2" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M18 11.5h12M19 23.5h10M20 35.5h8" />
        </svg>
      );
    case 'column':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="19" y="5" width="10" height="24" rx="2.5" fill={fillTint} fillOpacity={fillOpacity} />
          <rect x="12" y="31" width="24" height="12" rx="2.5" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="24" cy="11" r="1.6" fill={stroke} stroke="none" />
          <circle cx="24" cy="17" r="1.6" fill={stroke} stroke="none" />
          <circle cx="24" cy="23" r="1.6" fill={stroke} stroke="none" />
        </svg>
      );
    case 'iem':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="15" cy="22" r="6" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="33" cy="22" r="6" fill={fillTint} fillOpacity={fillOpacity} />
          <path d="M15 28v8c0 4 18 4 18 0v-8M24 39v5" />
        </svg>
      );
    case 'phones':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 26a14 14 0 0 1 28 0" />
          <rect x="7" y="24" width="8" height="14" rx="3" fill={fillTint} fillOpacity={fillOpacity} />
          <rect x="33" y="24" width="8" height="14" rx="3" fill={fillTint} fillOpacity={fillOpacity} />
        </svg>
      );
    case 'amp':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="6" y="13" width="36" height="22" rx="3" fill={fillTint} fillOpacity={fillOpacity} />
          <circle cx="16" cy="24" r="5" />
          <circle cx="32" cy="24" r="5" />
          <circle cx="16" cy="24" r="1.8" fill={stroke} stroke="none" />
          <circle cx="32" cy="24" r="1.8" fill={stroke} stroke="none" />
        </svg>
      );
    case 'fx':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke={stroke} strokeWidth="1.3" aria-hidden="true">
          <circle cx="6" cy="6" r="2" />
          <path d="M6 1v2M6 9v2M1 6h2M9 6h2M2.5 2.5l1.4 1.4M8.1 8.1l1.4 1.4M9.5 2.5L8.1 3.9M3.9 8.1L2.5 9.5" />
        </svg>
      );
    case 'grid':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke={stroke} strokeWidth="1.2" aria-hidden="true">
          <path d="M2 3h8M2 6h8M2 9h8" />
          <circle cx="4.5" cy="3" r="1" fill={stroke} />
          <circle cx="8" cy="6" r="1" fill={stroke} />
          <circle cx="5.5" cy="9" r="1" fill={stroke} />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill={stroke} aria-hidden="true">
          <rect x="1.5" y="1.5" width="2.4" height="2.4" rx="0.4" />
          <rect x="4.8" y="1.5" width="2.4" height="2.4" rx="0.4" />
          <rect x="8.1" y="1.5" width="2.4" height="2.4" rx="0.4" />
          <rect x="1.5" y="4.8" width="2.4" height="2.4" rx="0.4" />
          <rect x="4.8" y="4.8" width="2.4" height="2.4" rx="0.4" />
          <rect x="8.1" y="4.8" width="2.4" height="2.4" rx="0.4" />
          <rect x="1.5" y="8.1" width="2.4" height="2.4" rx="0.4" />
          <rect x="4.8" y="8.1" width="2.4" height="2.4" rx="0.4" />
          <rect x="8.1" y="8.1" width="2.4" height="2.4" rx="0.4" />
        </svg>
      );
  }
};
