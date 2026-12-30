import { MatrixMr32State, MixerChannel } from '../types/mixer';

/**
 * Builds the exact stereo-linked partner mirror patch for a channel update.
 * Keeps DSP, dynamics, sends, preamp, phase, group/DCA routing, and recall-safe
 * synchronized like a professional digital console while mirroring Pan symmetrically.
 */
export function buildStereoLinkMirrorPatch(patch: Partial<MixerChannel>): Partial<MixerChannel> {
  const mirror: Partial<MixerChannel> = {};

  if (patch.fader !== undefined) mirror.fader = patch.fader;
  if (patch.mute !== undefined) mirror.mute = patch.mute;
  if (patch.solo !== undefined) mirror.solo = patch.solo;
  if (patch.gain !== undefined) mirror.gain = patch.gain;
  if (patch.phantom48v !== undefined) mirror.phantom48v = patch.phantom48v;
  if (patch.phase !== undefined) mirror.phase = patch.phase;
  if (patch.preampPad20 !== undefined) mirror.preampPad20 = patch.preampPad20;
  if (patch.preampModel !== undefined) mirror.preampModel = patch.preampModel;
  if (patch.preampDrive !== undefined) mirror.preampDrive = patch.preampDrive;
  if (patch.pan !== undefined) mirror.pan = -patch.pan;

  if (patch.eqOn !== undefined) mirror.eqOn = patch.eqOn;
  if (patch.eqModel !== undefined) mirror.eqModel = patch.eqModel;
  if (patch.eqBands !== undefined) {
    mirror.eqBands = {
      low: { ...patch.eqBands.low },
      lomid: { ...patch.eqBands.lomid },
      himid: { ...patch.eqBands.himid },
      high: { ...patch.eqBands.high },
    };
  }
  if (patch.eq15Gains !== undefined) mirror.eq15Gains = [...patch.eq15Gains];
  if (patch.hpfOn !== undefined) mirror.hpfOn = patch.hpfOn;
  if (patch.hpfFreq !== undefined) mirror.hpfFreq = patch.hpfFreq;
  if (patch.lpfOn !== undefined) mirror.lpfOn = patch.lpfOn;
  if (patch.lpfFreq !== undefined) mirror.lpfFreq = patch.lpfFreq;
  if (patch.xtecInsert !== undefined) mirror.xtecInsert = patch.xtecInsert;

  if (patch.gateOn !== undefined) mirror.gateOn = patch.gateOn;
  if (patch.gateThr !== undefined) mirror.gateThr = patch.gateThr;
  if (patch.compOn !== undefined) mirror.compOn = patch.compOn;
  if (patch.compThr !== undefined) mirror.compThr = patch.compThr;

  if (patch.dynEqOn !== undefined) mirror.dynEqOn = patch.dynEqOn;
  if (patch.dynEqFreq !== undefined) mirror.dynEqFreq = patch.dynEqFreq;
  if (patch.dynEqQ !== undefined) mirror.dynEqQ = patch.dynEqQ;
  if (patch.dynEqThreshDb !== undefined) mirror.dynEqThreshDb = patch.dynEqThreshDb;
  if (patch.dynEqMaxCutDb !== undefined) mirror.dynEqMaxCutDb = patch.dynEqMaxCutDb;

  if (patch.deEsserOn !== undefined) mirror.deEsserOn = patch.deEsserOn;
  if (patch.deEsserFreq !== undefined) mirror.deEsserFreq = patch.deEsserFreq;
  if (patch.deEsserThreshDb !== undefined) mirror.deEsserThreshDb = patch.deEsserThreshDb;
  if (patch.deEsserMaxCutDb !== undefined) mirror.deEsserMaxCutDb = patch.deEsserMaxCutDb;

  if (patch.fbeActive !== undefined) mirror.fbeActive = patch.fbeActive;
  if (patch.vocalAssistActive !== undefined) mirror.vocalAssistActive = patch.vocalAssistActive;

  if (patch.sends !== undefined) mirror.sends = [...patch.sends];
  if (patch.fxSend !== undefined) mirror.fxSend = patch.fxSend;

  if (patch.grpIdx !== undefined) mirror.grpIdx = patch.grpIdx;
  if (patch.dcaIdx !== undefined) mirror.dcaIdx = patch.dcaIdx;
  if (patch.recallSafe !== undefined) mirror.recallSafe = patch.recallSafe;

  if (patch.heater !== undefined) {
    mirror.heater = {
      ...patch.heater,
      stages: { ...patch.heater.stages },
    };
  }

  return mirror;
}

export interface ChannelSignalLinkSummary {
  inputLabel: string;
  inputLive: boolean;
  eqActive: boolean;
  eqLabel: string;
  dynActive: boolean;
  dynLabel: string;
  fbeNotchCount: number;
  fbeActive: boolean;
  gateCompActive: boolean;
  gateCompLabel: string;
  fxSendCount: number;
  busLabel: string;
  busMuted: boolean;
  mtxActiveCount: number;
  mtxRoutedCount: number;
}

export function buildChannelSignalSummary(
  ch: MixerChannel,
  channels: MixerChannel[],
  opts: {
    matrixMr32?: MatrixMr32State;
    inputRouteLabel?: string | null;
    autoFbeActive?: boolean;
    roomEqActive?: boolean;
    geqActive?: boolean;
  },
): ChannelSignalLinkSummary {
  const isMaster = Boolean(ch.isMaster);
  const inputLabel = isMaster
    ? 'MAIN L/R'
    : opts.inputRouteLabel
      ? opts.inputRouteLabel
      : ch.inputSource || 'LOCAL';
  const inputLive = isMaster || Boolean(opts.inputRouteLabel) || ch.inputSource !== 'OFF';

  const eqActive = isMaster ? Boolean(opts.roomEqActive || opts.geqActive || ch.eqOn) : Boolean(ch.eqOn);
  const eqLabel = isMaster
    ? opts.roomEqActive && opts.geqActive
      ? 'PRO-Q+GEQ'
      : opts.roomEqActive
        ? 'PRO-Q ON'
        : opts.geqActive
          ? 'GEQ 31'
          : 'EQ'
    : ch.eqOn
      ? ch.hpfOn
        ? `EQ ${Math.round(ch.hpfFreq)}`
        : 'EQ ON'
      : 'EQ BYP';

  const dynActive = Boolean(ch.dynEqOn || ch.deEsserOn);
  const dynLabel =
    ch.dynEqOn && ch.deEsserOn
      ? 'DYN+DS'
      : ch.dynEqOn
        ? 'DYN EQ'
        : ch.deEsserOn
          ? 'DE-ESS'
          : 'DYN';

  const fbeNotchCount = Array.isArray(ch.fbeNotches)
    ? ch.fbeNotches.filter((n) => n.active).length
    : 0;
  const fbeActive = Boolean(ch.fbeActive || opts.autoFbeActive || fbeNotchCount > 0);

  const gateCompActive = Boolean(ch.gateOn || ch.compOn);
  const gateCompLabel =
    ch.gateOn && ch.compOn
      ? 'G+C'
      : ch.gateOn
        ? 'GATE'
        : ch.compOn
          ? 'COMP'
          : 'G/C';

  let fxSendCount = 0;
  if (ch.kind === 'input') {
    for (let i = 0; i < 4; i++) {
      const pct = Array.isArray(ch.sends) && ch.sends.length > i ? ch.sends[i] : i === 0 ? ch.fxSend : 0;
      if (pct > 1) fxSendCount++;
    }
  }

  const grpCh =
    ch.kind === 'input' && ch.grpIdx >= 0 && ch.grpIdx <= 7
      ? channels.find((c) => c.id === 37 + ch.grpIdx)
      : undefined;
  const dcaCh =
    ch.kind === 'input' && ch.dcaIdx >= 0 && ch.dcaIdx <= 7
      ? channels.find((c) => c.id === 51 + ch.dcaIdx)
      : undefined;

  const busParts: string[] = [];
  if (grpCh) busParts.push(`G${ch.grpIdx + 1}`);
  if (dcaCh) busParts.push(`D${ch.dcaIdx + 1}`);
  const busLabel = busParts.length > 0 ? busParts.join('·') : 'MAIN';
  const busMuted = Boolean(grpCh?.mute || dcaCh?.mute);

  let mtxActiveCount = 0;
  let mtxRoutedCount = 0;
  if (opts.matrixMr32) {
    const buses = Object.values(opts.matrixMr32.buses);
    mtxActiveCount = buses.filter((b) => !b.mute).length;
    const srcKey = isMaster
      ? 'MAIN_LR'
      : ch.kind === 'input'
        ? `CH${String(ch.id).padStart(2, '0')}`
        : ch.kind === 'fx'
          ? `FX${ch.id - 32}`
          : ch.kind === 'grp'
            ? `BUS${ch.id - 36}`
            : ch.id >= 45 && ch.id <= 50
              ? `AUX${ch.id - 44}`
              : '';
    if (srcKey) {
      mtxRoutedCount = buses.filter((b) => !b.mute && Boolean(b.crosspoints?.[srcKey]?.on)).length;
    } else if (isMaster) {
      mtxRoutedCount = mtxActiveCount;
    }
  }

  return {
    inputLabel,
    inputLive,
    eqActive,
    eqLabel,
    dynActive,
    dynLabel,
    fbeNotchCount,
    fbeActive,
    gateCompActive,
    gateCompLabel,
    fxSendCount,
    busLabel,
    busMuted,
    mtxActiveCount,
    mtxRoutedCount,
  };
}
