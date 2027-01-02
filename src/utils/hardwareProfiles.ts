import { AudioBufferSize, WinAudioProfile, WinSoundcardMode } from '../types/mixer';

export type MixerOscProfileId = 'x32_m32' | 'xr12_mr12' | 'xr18_mr18';

export interface MixerOscProfile {
  id: MixerOscProfileId;
  shortLabel: string;
  label: string;
  udpPort: number;
  channelCount: number;
  defaultApIp: string;
  busCount: number;
  fxCount: number;
  desc: string;
}

export const MIXER_OSC_PROFILES: MixerOscProfile[] = [
  {
    id: 'x32_m32',
    shortLabel: 'X32 / M32',
    label: 'Behringer X32 / Midas M32 / M32R',
    udpPort: 10023,
    channelCount: 32,
    defaultApIp: '192.168.1.50',
    busCount: 16,
    fxCount: 8,
    desc: 'UDP 10023 · 32CH Input · 16 Bus · 6 Matrix · 8 FX',
  },
  {
    id: 'xr12_mr12',
    shortLabel: 'XR12 / MR12',
    label: 'Behringer X Air XR12 / Midas MR12',
    udpPort: 10024,
    channelCount: 12,
    defaultApIp: '192.168.1.1',
    busCount: 2,
    fxCount: 4,
    desc: 'UDP 10024 · 12CH Input · 2 Aux Bus · 4 FX · AP 192.168.1.1',
  },
  {
    id: 'xr18_mr18',
    shortLabel: 'XR18 / MR18',
    label: 'Behringer XR16/XR18 / Midas MR18',
    udpPort: 10024,
    channelCount: 18,
    defaultApIp: '192.168.1.1',
    busCount: 6,
    fxCount: 4,
    desc: 'UDP 10024 · 18CH Input · 6 Aux Bus · 4 FX · USB 18x18',
  },
];

export function getMixerOscProfile(profileId: MixerOscProfileId): MixerOscProfile {
  return MIXER_OSC_PROFILES.find((p) => p.id === profileId) || MIXER_OSC_PROFILES[0];
}

export function inferMixerProfileFromPort(port: number): MixerOscProfileId {
  if (port === 10024) return 'xr12_mr12';
  return 'x32_m32';
}

export function buildMixerOscAddress(
  profileId: MixerOscProfileId,
  chId: number,
  param: 'fader' | 'mute' | 'pan' | 'gain',
): string {
  const profile = getMixerOscProfile(profileId);
  const clampedCh = Math.max(1, Math.min(profile.channelCount, Math.round(chId)));
  const chStr = String(clampedCh).padStart(2, '0');
  if (param === 'fader') return `/ch/${chStr}/mix/fader`;
  if (param === 'mute') return `/ch/${chStr}/mix/on`;
  if (param === 'pan') return `/ch/${chStr}/mix/pan`;
  return `/headamp/${chStr}/gain`;
}

export interface DetectedSoundcardSpec {
  brand: string;
  tier: 'mixer_multi' | 'interface_multi' | 'interface_stereo' | 'broadcast_usb' | 'generic';
  recommendedProfile: WinAudioProfile;
  recommendedSplit: WinSoundcardMode;
  hint: string;
  isLegacyUsb?: boolean;
}

const SOUNDCARD_MATCH_RULES: {
  pattern: RegExp;
  brand: string;
  tier: DetectedSoundcardSpec['tier'];
  recommendedProfile: WinAudioProfile;
  recommendedSplit: WinSoundcardMode;
  hint: string;
  isLegacyUsb?: boolean;
}[] = [
  {
    pattern: /\b(ua-?25\s*ex|ua-?25|edirol|ua-?55|ua-?101|ua-?1ex|quad-?capture|duo-?capture|tri-?capture)\b/i,
    brand: 'EDIROL/UA',
    tier: 'interface_stereo',
    recommendedProfile: 'WASAPI_44K',
    recommendedSplit: 'STEREO_SPLIT',
    hint: 'USB 1.1 • Khóa chuẩn 44.1kHz / 256 smp (~5.8ms) • Chống rè nghẹt & không resample',
    isLegacyUsb: true,
  },
  {
    pattern: /\b(x-usb|x-live|x32|m32|m32r|m32c|dn32|x-uf|wing)\b/i,
    brand: 'X32/M32',
    tier: 'mixer_multi',
    recommendedProfile: 'LOW_LATENCY',
    recommendedSplit: 'MULTI_CH',
    hint: 'Card 32x32 • 48kHz Low-Latency Multi-CH',
  },
  {
    pattern: /\b(xr18|xr-18|mr18|mr-18|x18|x-air|xr16|xr-16)\b/i,
    brand: 'XR/MR18',
    tier: 'mixer_multi',
    recommendedProfile: 'LOW_LATENCY',
    recommendedSplit: 'MULTI_CH',
    hint: 'Mixer USB 18x18 • 48kHz Multi-CH',
  },
  {
    pattern: /\b(xr12|xr-12|mr12|mr-12)\b/i,
    brand: 'XR12/MR12',
    tier: 'mixer_multi',
    recommendedProfile: 'WASAPI_48K',
    recommendedSplit: 'STEREO_SPLIT',
    hint: 'Dùng OSC Port 10024 • Record/Play USB Stereo',
  },
  {
    pattern: /\b(18i20|18i8|8i6|clarett|saffire|ui24|sq-|qu-|dl32|dl16|dante|soundgrid|madiface|fireface|ufx|ucx|tf1|tf3|tf5|dm3)\b/i,
    brand: 'PRO MULTI',
    tier: 'interface_multi',
    recommendedProfile: 'LOW_LATENCY',
    recommendedSplit: 'MULTI_CH',
    hint: 'Đa kênh • Khuyên dùng Low-Latency Multi-CH',
  },
  {
    pattern: /\b(scarlett|focusrite|2i2|4i4|solo|umc|behringer|xenyx|flow\s*8|steinberg|ur22|ur44|ur242|audient|id4|id14|id24|id44|evo\s*(4|8|16)|motu|m2|m4|presonus|studio\s*\d+|audiobox|quantum|rubix|roland|tascam|m-audio|m-track|air\s*192|ssl|solid state|apollo|volt|arturia|minifuse|babyface|rme|apogee|antelope|mackie|yamaha|ag03|ag06|ag08|mg10|mg12|mg16|mg20)\b/i,
    brand: 'STUDIO USB',
    tier: 'interface_stereo',
    recommendedProfile: 'WASAPI_48K',
    recommendedSplit: 'STEREO_SPLIT',
    hint: 'Chuẩn 48kHz • Split L/R sang 2 kênh độc lập',
  },
  {
    pattern: /\b(icon|upod|u16k|alctron|maono|fifine|goxlr|wave\s*xlr|elgato|shure|rode|zoom|takstar|sound\s*blaster|creative|blue\s*yeti|k10|xox)\b/i,
    brand: 'LIVE USB',
    tier: 'broadcast_usb',
    recommendedProfile: 'WASAPI_44K',
    recommendedSplit: 'STEREO_SPLIT',
    hint: 'USB Livestream/Karaoke • 44.1/48kHz Stereo',
  },
];

export function detectSoundcardSpec(label: string): DetectedSoundcardSpec {
  const raw = (label || '').trim();
  for (const rule of SOUNDCARD_MATCH_RULES) {
    if (rule.pattern.test(raw)) {
      return {
        brand: rule.brand,
        tier: rule.tier,
        recommendedProfile: rule.recommendedProfile,
        recommendedSplit: rule.recommendedSplit,
        hint: rule.hint,
        isLegacyUsb: rule.isLegacyUsb,
      };
    }
  }
  return {
    brand: 'GENERIC',
    tier: 'generic',
    recommendedProfile: 'WASAPI_48K',
    recommendedSplit: 'STEREO_SPLIT',
    hint: 'Tương thích chuẩn USB Class-Compliant / WASAPI / CoreAudio',
  };
}

export interface AudioLatencyConfig {
  sampleRate: 44100 | 48000;
  latencyHint: AudioContextLatencyCategory | number;
  targetMs: number;
  idealInputLatencySec: number;
  effectiveBufferSamples: number;
  label: string;
}

export const AUDIO_BUFFER_OPTIONS: { value: AudioBufferSize; label: string; shortLabel: string }[] = [
  { value: 0, label: 'Auto (theo Profile)', shortLabel: 'Auto' },
  { value: 32, label: '32 smp (0.7ms · Siêu tốc)', shortLabel: '32 smp' },
  { value: 64, label: '64 smp (1.3ms)', shortLabel: '64 smp' },
  { value: 128, label: '128 smp (2.7ms)', shortLabel: '128 smp' },
  { value: 256, label: '256 smp (5.3ms)', shortLabel: '256 smp' },
  { value: 512, label: '512 smp (10.7ms)', shortLabel: '512 smp' },
  { value: 1024, label: '1024 smp (21.3ms)', shortLabel: '1024 smp' },
];

export function resolveAudioLatencyConfig(
  profile: WinAudioProfile,
  bufferSamples: AudioBufferSize = 0,
  customLatencyMs: number | null = null,
): AudioLatencyConfig {
  const sampleRate: 44100 | 48000 = profile === 'WASAPI_44K' ? 44100 : 48000;

  if (typeof customLatencyMs === 'number' && Number.isFinite(customLatencyMs) && customLatencyMs > 0) {
    const clampedMs = Number(Math.max(0.5, Math.min(40.0, customLatencyMs)).toFixed(1));
    const sec = clampedMs / 1000;
    const estFrames = Math.max(24, Math.round(sec * sampleRate));
    return {
      sampleRate,
      latencyHint: Number(sec.toFixed(5)),
      targetMs: clampedMs,
      idealInputLatencySec: Number(Math.max(0.0005, sec).toFixed(5)),
      effectiveBufferSamples: estFrames,
      label: `Tuỳ chỉnh ${sampleRate / 1000}kHz · ${clampedMs}ms (~${estFrames} smp)`,
    };
  }

  const clampedBuf: AudioBufferSize =
    bufferSamples === 32 ||
    bufferSamples === 64 ||
    bufferSamples === 128 ||
    bufferSamples === 256 ||
    bufferSamples === 512 ||
    bufferSamples === 1024
      ? bufferSamples
      : 0;

  if (clampedBuf > 0) {
    const sec = clampedBuf / sampleRate;
    const ms = Number((sec * 1000).toFixed(1));
    return {
      sampleRate,
      latencyHint: Number(sec.toFixed(5)),
      targetMs: ms,
      idealInputLatencySec: Number(Math.max(0.0005, sec).toFixed(5)),
      effectiveBufferSamples: clampedBuf,
      label: `${sampleRate / 1000}kHz · ${clampedBuf} smp (~${ms}ms)`,
    };
  }

  if (profile === 'ULTRA_LOW_LATENCY') {
    const sec = 128 / 48000;
    return {
      sampleRate: 48000,
      latencyHint: 'interactive',
      targetMs: Number((sec * 1000).toFixed(1)),
      idealInputLatencySec: 0,
      effectiveBufferSamples: 128,
      label: 'Ultra-Low 48kHz (~2.7ms)',
    };
  }
  if (profile === 'LOW_LATENCY') {
    return {
      sampleRate: 48000,
      latencyHint: 0.005,
      targetMs: 5.0,
      idealInputLatencySec: 0.005,
      effectiveBufferSamples: 256,
      label: 'Low-Latency 48kHz (5ms)',
    };
  }
  if (profile === 'WASAPI_44K') {
    // Balanced buffer prevents crackling/underruns on USB 1.1 cards (e.g. Edirol/Roland UA-25EX)
    return {
      sampleRate: 44100,
      latencyHint: 'balanced',
      targetMs: 11.6,
      idealInputLatencySec: 0.015,
      effectiveBufferSamples: 512,
      label: 'USB 1.1 · 44.1kHz (Ổn định)',
    };
  }
  return {
    sampleRate: 48000,
    latencyHint: 0.01,
    targetMs: 10.0,
    idealInputLatencySec: 0.01,
    effectiveBufferSamples: 480,
    label: 'WASAPI 48kHz (10ms)',
  };
}

export function getLatencyHealth(totalMs: number): {
  tier: 'ultra' | 'low' | 'mid' | 'high';
  label: string;
} {
  if (totalMs <= 6.5) return { tier: 'ultra', label: 'SIÊU THẤP' };
  if (totalMs <= 12.5) return { tier: 'low', label: 'THẤP' };
  if (totalMs <= 22) return { tier: 'mid', label: 'TRUNG BÌNH' };
  return { tier: 'high', label: 'TRỄ CAO' };
}

export function getRecommendedLowLatencyProfile(deviceLabel?: string): {
  profile: WinAudioProfile;
  bufferSamples: AudioBufferSize;
  reason: string;
  isLegacyUsb: boolean;
} {
  const spec = detectSoundcardSpec(deviceLabel || '');
  if (spec.isLegacyUsb) {
    return {
      profile: 'WASAPI_44K',
      bufferSamples: 256,
      reason: 'USB 1.1 (UA-25EX) • 44.1kHz / 256 smp giảm trễ an toàn không rè',
      isLegacyUsb: true,
    };
  }
  return {
    profile: 'ULTRA_LOW_LATENCY',
    bufferSamples: 128,
    reason: '48kHz Ultra-Low / 128 smp (~2.7ms buffer) tối ưu giám sát live',
    isLegacyUsb: false,
  };
}
