import React from 'react';
import { MixerChannel, StripIconKey } from '../types/mixer';

export function resolveChannelIconKey(ch: Pick<MixerChannel, 'id' | 'kind' | 'icon'>): StripIconKey {
  if (ch.icon && ch.icon !== 'auto') return ch.icon;
  if (ch.kind === 'fx') return 'fx';
  if (ch.id === 1) return 'kick';
  if (ch.id === 2) return 'snare';
  if (ch.id >= 3 && ch.id <= 4) return 'drums';
  if (ch.id === 5) return 'bass';
  if (ch.id === 6) return 'guitar';
  if (ch.id === 7) return 'keys';
  if (ch.id >= 8 && ch.id <= 10) return 'mic';
  if (ch.id === 11 || ch.id === 12) return 'dj';
  if (ch.kind === 'aux' || ch.kind === 'master') return 'speaker';
  return 'auto';
}

export const StripIconSvg: React.FC<{ iconKey: StripIconKey; size?: number }> = ({
  iconKey,
  size = 11,
}) => {
  switch (iconKey) {
    case 'drums':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <circle cx="6" cy="7.2" r="3.2" />
          <path d="M2.2 3.2l2.2 1.8M9.8 3.2L7.6 5M2 5.2h1.6M8.4 5.2H10" />
        </svg>
      );
    case 'kick':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <circle cx="6" cy="6" r="4.2" />
          <circle cx="6" cy="6" r="1.4" fill="currentColor" />
          <path d="M3 10.2l1.2-1.2M9 10.2L7.8 9" />
        </svg>
      );
    case 'snare':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <ellipse cx="6" cy="4.2" rx="4.2" ry="1.6" />
          <path d="M1.8 4.2v3.4c0 .9 1.9 1.6 4.2 1.6s4.2-.7 4.2-1.6V4.2M3.5 5.6v3M8.5 5.6v3" />
        </svg>
      );
    case 'mic':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <rect x="4" y="1.5" width="4" height="5.5" rx="2" />
          <path d="M2.5 5.5a3.5 3.5 0 0 0 7 0M6 9v2M4 11h4" />
        </svg>
      );
    case 'guitar':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <path d="M8.8 1.5l1.7 1.7-4.4 4.4a2.3 2.3 0 1 1-2.1-2.1l4.8-4z" />
          <circle cx="4" cy="8" r="0.8" fill="currentColor" />
        </svg>
      );
    case 'bass':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <path d="M9.6 1.4l1 1-4.8 4.8a2.1 2.1 0 1 1-2.2-2.2L9.6 1.4z" />
          <path d="M2.5 9.5l1.8-1.8" />
        </svg>
      );
    case 'keys':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
          <rect x="1.2" y="2.5" width="9.6" height="7" rx="1" />
          <path d="M3.6 2.5v4.2M6 2.5v4.2M8.4 2.5v4.2M4.8 6.7v2.8M7.2 6.7v2.8" />
        </svg>
      );
    case 'brass':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <path d="M2 8.5h4.2l3.8 2V2.5L6.2 4.5H2z" />
          <path d="M4.2 3v1.5M5.6 3v1.5" />
        </svg>
      );
    case 'violin':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <path d="M8.5 1.5l2 2M7 4c1 1 .8 2.4 0 3.2s-1.2 1.2-.8 2.2c-.8 1-2.5 1-3.3 0s-.3-2 .5-2.8S6 5 7 4z" />
        </svg>
      );
    case 'dj':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <circle cx="6" cy="6" r="4.4" />
          <circle cx="6" cy="6" r="1.4" />
          <path d="M6 1.6v1.2" />
        </svg>
      );
    case 'speaker':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <rect x="2.5" y="1.4" width="7" height="9.2" rx="1" />
          <circle cx="6" cy="3.7" r="0.9" />
          <circle cx="6" cy="7.6" r="1.8" />
        </svg>
      );
    case 'fx':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <circle cx="6" cy="6" r="2" />
          <path d="M6 1v2M6 9v2M1 6h2M9 6h2M2.5 2.5l1.4 1.4M8.1 8.1l1.4 1.4M9.5 2.5L8.1 3.9M3.9 8.1L2.5 9.5" />
        </svg>
      );
    case 'grid':
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          <path d="M2 3h8M2 6h8M2 9h8" />
          <circle cx="4.5" cy="3" r="1" fill="currentColor" />
          <circle cx="8" cy="6" r="1" fill="currentColor" />
          <circle cx="5.5" cy="9" r="1" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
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
