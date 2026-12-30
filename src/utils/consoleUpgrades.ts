import { EqBandKey, EqBandParam, MidiBinding, MixerChannel } from '../types/mixer';

export interface ChannelEqDynSnapshot {
  eqOn: boolean;
  hpfOn: boolean;
  hpfFreq: number;
  lpfOn: boolean;
  lpfFreq: number;
  gateOn: boolean;
  gateThr: number;
  compOn: boolean;
  compThr: number;
  eqBands: Record<EqBandKey, EqBandParam>;
  eq15Gains: number[];
}

export interface ChannelAbSlotState {
  active: 'A' | 'B';
  A: ChannelEqDynSnapshot;
  B: ChannelEqDynSnapshot;
}

export type MidiPresetId = 'xtouch_compact' | 'nanokontrol2' | 'launchpad_mute';

export interface MidiPresetMeta {
  id: MidiPresetId;
  label: string;
  shortLabel: string;
  desc: string;
}

export const MIDI_CONTROLLER_PRESETS: MidiPresetMeta[] = [
  {
    id: 'xtouch_compact',
    label: 'Behringer X-Touch Compact',
    shortLabel: 'X-Touch',
    desc: 'CH1–CH8 Fader (CC1–8), Mute (CC16–23), Pan (CC32–39), Master (CC9)',
  },
  {
    id: 'nanokontrol2',
    label: 'Korg nanoKONTROL2',
    shortLabel: 'nanoK2',
    desc: 'CH1–CH8 Fader (CC0–7), Pan (CC16–23), Mute (CC48–55)',
  },
  {
    id: 'launchpad_mute',
    label: 'Novation Launchpad Mute Bank',
    shortLabel: 'Launchpad',
    desc: 'CH1–CH16 Mute Toggle (CC104–119)',
  },
];

export function extractChannelEqDynSnapshot(ch: MixerChannel): ChannelEqDynSnapshot {
  return {
    eqOn: Boolean(ch.eqOn),
    hpfOn: Boolean(ch.hpfOn),
    hpfFreq: ch.hpfFreq,
    lpfOn: Boolean(ch.lpfOn),
    lpfFreq: ch.lpfFreq,
    gateOn: Boolean(ch.gateOn),
    gateThr: ch.gateThr,
    compOn: Boolean(ch.compOn),
    compThr: ch.compThr,
    eqBands: {
      low: { ...ch.eqBands.low },
      lomid: { ...ch.eqBands.lomid },
      himid: { ...ch.eqBands.himid },
      high: { ...ch.eqBands.high },
    },
    eq15Gains: Array.isArray(ch.eq15Gains) ? [...ch.eq15Gains] : new Array(15).fill(0),
  };
}

export function cloneEqDynSnapshot(snap: ChannelEqDynSnapshot): ChannelEqDynSnapshot {
  return {
    ...snap,
    eqBands: {
      low: { ...snap.eqBands.low },
      lomid: { ...snap.eqBands.lomid },
      himid: { ...snap.eqBands.himid },
      high: { ...snap.eqBands.high },
    },
    eq15Gains: [...snap.eq15Gains],
  };
}

export function createChannelAbState(ch: MixerChannel): ChannelAbSlotState {
  const base = extractChannelEqDynSnapshot(ch);
  return {
    active: 'A',
    A: cloneEqDynSnapshot(base),
    B: cloneEqDynSnapshot(base),
  };
}

export function applyAbSnapshotPatch(snap: ChannelEqDynSnapshot): Partial<MixerChannel> {
  return {
    eqOn: snap.eqOn,
    hpfOn: snap.hpfOn,
    hpfFreq: snap.hpfFreq,
    lpfOn: snap.lpfOn,
    lpfFreq: snap.lpfFreq,
    gateOn: snap.gateOn,
    gateThr: snap.gateThr,
    compOn: snap.compOn,
    compThr: snap.compThr,
    eqBands: {
      low: { ...snap.eqBands.low },
      lomid: { ...snap.eqBands.lomid },
      himid: { ...snap.eqBands.himid },
      high: { ...snap.eqBands.high },
    },
    eq15Gains: [...snap.eq15Gains],
  };
}

/**
 * Saves live channel state into current A/B slot, flips to the other slot,
 * and returns the updated A/B state plus the channel patch to apply.
 */
export function swapChannelAbSlot(
  currentState: ChannelAbSlotState | undefined,
  liveChannel: MixerChannel,
): { nextState: ChannelAbSlotState; targetSlot: 'A' | 'B'; patch: Partial<MixerChannel> } {
  const base = currentState ?? createChannelAbState(liveChannel);
  const currentSnap = extractChannelEqDynSnapshot(liveChannel);
  const targetSlot: 'A' | 'B' = base.active === 'A' ? 'B' : 'A';
  const nextState: ChannelAbSlotState = {
    active: targetSlot,
    A: base.active === 'A' ? currentSnap : cloneEqDynSnapshot(base.A),
    B: base.active === 'B' ? currentSnap : cloneEqDynSnapshot(base.B),
  };
  return {
    nextState,
    targetSlot,
    patch: applyAbSnapshotPatch(nextState[targetSlot]),
  };
}

/**
 * Copies the live channel EQ/Dyn state into the inactive A/B slot so the user
 * can tweak from a matched baseline and compare subtle differences.
 */
export function copyActiveAbSlotToInactive(
  currentState: ChannelAbSlotState | undefined,
  liveChannel: MixerChannel,
): { nextState: ChannelAbSlotState; copiedTo: 'A' | 'B' } {
  const base = currentState ?? createChannelAbState(liveChannel);
  const currentSnap = extractChannelEqDynSnapshot(liveChannel);
  const copiedTo: 'A' | 'B' = base.active === 'A' ? 'B' : 'A';
  return {
    nextState: {
      active: base.active,
      A: cloneEqDynSnapshot(currentSnap),
      B: cloneEqDynSnapshot(currentSnap),
    },
    copiedTo,
  };
}

export function buildMidiPresetBindings(presetId: MidiPresetId): MidiBinding[] {
  const bindings: MidiBinding[] = [];
  if (presetId === 'xtouch_compact') {
    for (let i = 0; i < 8; i++) {
      const chId = i + 1;
      bindings.push({ cc: 1 + i, midiChannel: 1, chId, target: 'fader' });
      bindings.push({ cc: 16 + i, midiChannel: 1, chId, target: 'mute' });
      bindings.push({ cc: 32 + i, midiChannel: 1, chId, target: 'pan' });
    }
    bindings.push({ cc: 9, midiChannel: 1, chId: 49, target: 'fader' }); // Master
    return bindings;
  }
  if (presetId === 'nanokontrol2') {
    for (let i = 0; i < 8; i++) {
      const chId = i + 1;
      bindings.push({ cc: i, midiChannel: 1, chId, target: 'fader' });
      bindings.push({ cc: 16 + i, midiChannel: 1, chId, target: 'pan' });
      bindings.push({ cc: 48 + i, midiChannel: 1, chId, target: 'mute' });
    }
    return bindings;
  }
  // Novation Launchpad mute bank (CH1..CH16)
  for (let i = 0; i < 16; i++) {
    bindings.push({ cc: 104 + i, midiChannel: 1, chId: i + 1, target: 'mute' });
  }
  return bindings;
}

export function isSidechainTriggerChannel(
  ch: MixerChannel,
  sidechainKeyChId: number | null | undefined,
  isMusicTarget: boolean,
): boolean {
  if (ch.kind !== 'input' || ch.mute) return false;
  if (typeof sidechainKeyChId === 'number' && sidechainKeyChId >= 1 && sidechainKeyChId <= 32) {
    return ch.id === sidechainKeyChId;
  }
  if (isMusicTarget) return false;
  return ch.id <= 10 || ch.id === 13 || ch.inputSource === 'MIC' || /VOX|MIC|MC|LEAD|BGV/i.test(ch.name);
}

export function computeDuckTargetLinear(
  duckingActive: boolean,
  duckDepthDb: number,
  minDb = 0,
  maxDb = 24,
): number {
  if (!duckingActive) return 1.0;
  const clamped = Math.max(minDb, Math.min(maxDb, Number.isFinite(duckDepthDb) ? duckDepthDb : 10));
  return Math.pow(10, -clamped / 20);
}

export function clampFineFaderStep(currentPct: number, delta: number, fineMode: boolean): number {
  const step = fineMode ? delta * 0.2 : delta;
  return Math.max(0, Math.min(100, Math.round((currentPct + step) * 10) / 10));
}

export function validateShowFilePayload(raw: unknown): {
  ok: boolean;
  channelCount: number;
  version: string;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, channelCount: 0, version: '', error: 'File show không hợp lệ (không phải JSON object)' };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.channels) || obj.channels.length === 0) {
    return { ok: false, channelCount: 0, version: '', error: 'Thiếu danh sách kênh channels trong file show' };
  }
  const version = typeof obj.version === 'string' ? obj.version : '1.0';
  return { ok: true, channelCount: obj.channels.length, version };
}

export function isEqPopoutQuery(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('view') === 'eq';
  } catch {
    return false;
  }
}
