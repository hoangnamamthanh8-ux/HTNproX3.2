import { GEQ_31_FREQS, HI_FREQS, LO_FREQS, MASTER_CH_ID, X32_PLUGIN_CATALOG } from '../data/consolePresets';
import {
  AiConsoleAction,
  AiConsoleSnapshot,
  AiNetworkPermissions,
  AiNetworkTelemetry,
  ChannelStripPresetId,
  EqBandKey,
  FxRackState,
  FxRouteMode,
  FxSlotId,
  GeqState,
  LcdPageId,
  MixerChannel,
  XtecState,
} from '../types/mixer';
import { computeSubAlignCorrelation, resolveX32PluginDef, mergePluginParams, parseAutoFxEchoParams } from './dspMath';
import { AUTO_FX_9_MODES } from '../data/consolePresets';

export interface BuildSnapshotInput {
  channels: MixerChannel[];
  selectedChId: number;
  activeLcdPage: LcdPageId;
  bpm: number;
  autoFbeActive: boolean;
  autoDucking: boolean;
  usbAudioActive: boolean;
  fxRackState: FxRackState;
  geqState: GeqState;
  xtecState: XtecState;
  muteGroups: boolean[];
  liveRtaSpectrum?: number[];
  mainPeakLDb?: number;
  mainPeakRDb?: number;
  phaseCorrelation?: number;
  networkStatus?: AiNetworkTelemetry;
  permissions?: AiNetworkPermissions;
}

export function buildConsoleSnapshot(input: BuildSnapshotInput): AiConsoleSnapshot {
  const {
    channels,
    selectedChId,
    activeLcdPage,
    bpm,
    autoFbeActive,
    autoDucking,
    usbAudioActive,
    fxRackState,
    geqState,
    xtecState,
    muteGroups,
    liveRtaSpectrum,
    mainPeakLDb = -18,
    mainPeakRDb = -18,
    phaseCorrelation = 0.96,
    networkStatus,
    permissions,
  } = input;

  const master = channels.find((c) => c.id === MASTER_CH_ID || c.isMaster) || channels[channels.length - 1];

  // Prioritize active/selected/first 16 channels + FX returns + Buses for compact prompt token efficiency
  const summarizedChannels = channels
    .filter(
      (c) =>
        c.id <= 16 ||
        c.id === selectedChId ||
        c.meter > 6 ||
        c.solo ||
        c.fxSend > 0 ||
        c.fbeNotches.some((n) => n.active) ||
        (c.id >= 33 && c.id <= 40),
    )
    .slice(0, 28)
    .map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      kind: c.kind,
      fader: Math.round(c.fader),
      gain: Number(c.gain.toFixed(1)),
      mute: c.mute,
      solo: c.solo,
      pan: Math.round(c.pan),
      fxSend: Math.round(c.fxSend),
      hpfOn: c.hpfOn,
      hpfFreq: Math.round(c.hpfFreq),
      eqOn: c.eqOn,
      eqModel: c.eqModel,
      eqBands: c.eqBands,
      gateOn: c.gateOn,
      gateThr: Math.round(c.gateThr),
      compOn: c.compOn,
      compThr: Math.round(c.compThr),
      compRatio: c.heater?.compModel || 'VCA Punch',
      xtecInsert: c.xtecInsert,
      fbeNotchesCount: c.fbeNotches.filter((n) => n.active).length,
      inputSource: c.inputSource,
      meterPct: Math.round(c.meter),
    }));

  // Extract top 6 RTA energy peaks from 31-band or 64-band normalized spectrum
  const topRtaPeaks: { freqHz: number; db: number }[] = [];
  if (liveRtaSpectrum && liveRtaSpectrum.length > 0) {
    const minHz = 20;
    const maxHz = 20000;
    const n = liveRtaSpectrum.length;
    const indexed = liveRtaSpectrum.map((val, idx) => {
      const freqHz =
        n === GEQ_31_FREQS.length
          ? GEQ_31_FREQS[idx]
          : Math.round(minHz * Math.pow(maxHz / minHz, (idx + 0.5) / n));
      const db = Number((-88 + Math.max(0, Math.min(1, val)) * 82).toFixed(1));
      return { freqHz, db, val };
    });
    indexed.sort((a, b) => b.val - a.val);
    for (let i = 0; i < Math.min(6, indexed.length); i++) {
      if (indexed[i].val > 0.12) {
        topRtaPeaks.push({ freqHz: indexed[i].freqHz, db: indexed[i].db });
      }
    }
  }

  const fxSlots = ([1, 2, 3, 4, 5, 6, 7, 8] as FxSlotId[]).map((slotId) => {
    const s = fxRackState.slots[slotId];
    return {
      slotId,
      engine: s.engine,
      power: s.power,
      routeMode: s.routeMode,
      insertTargetChId: s.insertTargetChId,
      mix: Math.round(s.echo?.levelPct ?? s.p2),
      decay: Math.round(s.p1),
      preDelay: Math.round(s.p2),
      pluginParams: s.pluginParams,
    };
  });

  return {
    selectedChId,
    activeLcdPage,
    bpm,
    autoFbeActive,
    autoDucking,
    usbAudioActive,
    mainPeakLDb: Number(mainPeakLDb.toFixed(1)),
    mainPeakRDb: Number(mainPeakRDb.toFixed(1)),
    phaseCorrelation: Number(phaseCorrelation.toFixed(2)),
    topRtaPeaks,
    channels: summarizedChannels,
    master: {
      fader: Math.round(master?.fader ?? 82),
      mute: Boolean(master?.mute),
      geqActive: geqState.active,
      geqAbSlot: geqState.abSlot,
      subDelayMs: geqState.subAlign.delayMs,
      subCorrPct: geqState.subAlign.corrPct,
      xtecBypass: !xtecState.active,
      xtecLoFreq: LO_FREQS[xtecState.A.loFreqIdx] ?? 60,
      xtecLoBoost: xtecState.A.loBoost,
      xtecHiFreq: HI_FREQS[xtecState.A.hiFreqIdx] ?? 12000,
      xtecHiBoost: xtecState.A.hiBoost,
    },
    fxSlots,
    muteGroups,
    ...(networkStatus ? { networkStatus } : {}),
    ...(permissions ? { permissions } : {}),
  };
}

export function buildOscSyncPacketsForChannels(
  channels: MixerChannel[],
  targetIds?: number[],
): { address: string; value: number }[] {
  const packets: { address: string; value: number }[] = [];
  const filterSet = targetIds && targetIds.length > 0 ? new Set(targetIds) : null;
  for (const ch of channels) {
    if (filterSet && !filterSet.has(ch.id)) continue;
    if (ch.isMaster || ch.id === MASTER_CH_ID) {
      packets.push({ address: '/main/st/mix/fader', value: Math.max(0, Math.min(1, ch.fader / 100)) });
      packets.push({ address: '/main/st/mix/on', value: ch.mute ? 0 : 1 });
    } else if (ch.id >= 1 && ch.id <= 32) {
      const prefix = `/ch/${String(ch.id).padStart(2, '0')}`;
      packets.push({ address: `${prefix}/mix/fader`, value: Math.max(0, Math.min(1, ch.fader / 100)) });
      packets.push({ address: `${prefix}/mix/on`, value: ch.mute ? 0 : 1 });
      packets.push({
        address: `${prefix}/mix/pan`,
        value: Math.max(0, Math.min(1, ch.pan / 200 + 0.5)),
      });
    }
  }
  return packets;
}

export function findNearestGeqBandIndex(freqHz: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  const targetLog = Math.log10(Math.max(20, Math.min(20000, freqHz)));
  for (let i = 0; i < GEQ_31_FREQS.length; i++) {
    const d = Math.abs(Math.log10(GEQ_31_FREQS[i]) - targetLog);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function applyFxSlotPatchFromAgent(
  prevRack: FxRackState,
  payload: Record<string, unknown>,
): FxRackState {
  const slotId = Math.max(1, Math.min(8, Math.round(clampNum(payload.slotId, 1, 8, 1)))) as FxSlotId;
  const cur = prevRack.slots[slotId];
  const engineName = typeof payload.pluginName === 'string' && payload.pluginName.trim()
    ? resolveX32PluginDef(X32_PLUGIN_CATALOG, payload.pluginName).name
    : cur.engine;
  const pluginDef = resolveX32PluginDef(X32_PLUGIN_CATALOG, engineName);
  const incomingParams =
    payload.params && typeof payload.params === 'object'
      ? (payload.params as Record<string, number>)
      : {};
  const nextParams = mergePluginParams(pluginDef, {
    ...(engineName === cur.engine ? cur.pluginParams || {} : {}),
    ...incomingParams,
  });

  if (typeof payload.decaySec === 'number' && 'decay' in nextParams) {
    nextParams.decay = clampNum(payload.decaySec, 0.2, 8, nextParams.decay);
  }
  if (typeof payload.preDelayMs === 'number' && 'preDelay' in nextParams) {
    nextParams.preDelay = clampNum(payload.preDelayMs, 0, 150, nextParams.preDelay);
  }

  const routeRaw = typeof payload.routeMode === 'string' ? payload.routeMode : cur.routeMode;
  const routeMode: FxRouteMode =
    routeRaw === 'SEND_RETURN' || routeRaw === 'INSERT_CH' || routeRaw === 'BUS_GROUP' || routeRaw === 'PARALLEL'
      ? routeRaw
      : cur.routeMode;

  const insertTargetChId =
    typeof payload.insertTargetChId === 'number'
      ? Math.round(clampNum(payload.insertTargetChId, 1, 63, cur.insertTargetChId ?? 63))
      : cur.insertTargetChId;

  const curEcho = cur.echo || parseAutoFxEchoParams(AUTO_FX_9_MODES[0]);
  const mixVal =
    typeof payload.mixPct === 'number'
      ? clampNum(payload.mixPct, 0, 100, curEcho.levelPct)
      : curEcho.levelPct;
  const p1Val =
    typeof payload.decaySec === 'number'
      ? Math.round(clampNum(((payload.decaySec - 0.3) / 5.7) * 100, 10, 100, cur.p1))
      : cur.p1;
  const p2Val =
    typeof payload.preDelayMs === 'number'
      ? Math.round(clampNum((payload.preDelayMs / 150) * 100, 0, 100, cur.p2))
      : typeof payload.mixPct === 'number'
        ? Math.round(mixVal)
        : cur.p2;

  return {
    ...prevRack,
    slots: {
      ...prevRack.slots,
      [slotId]: {
        ...cur,
        engine: pluginDef.name,
        power: typeof payload.powerOn === 'boolean' ? payload.powerOn : cur.power,
        routeMode,
        insertTargetChId,
        p1: p1Val,
        p2: p2Val,
        pluginParams: nextParams,
        echo: { ...curEcho, levelPct: Math.round(mixVal) },
      },
    },
  };
}

export function buildChannelMixPatchFromAgent(
  ch: MixerChannel,
  payload: Record<string, unknown>,
): Partial<MixerChannel> {
  const patch: Partial<MixerChannel> = {};
  if (typeof payload.faderPct === 'number') patch.fader = clampNum(payload.faderPct, 0, 100, ch.fader);
  if (typeof payload.mute === 'boolean') patch.mute = payload.mute;
  if (typeof payload.solo === 'boolean') patch.solo = payload.solo;
  if (typeof payload.pan === 'number') patch.pan = clampNum(payload.pan, -100, 100, ch.pan);
  if (typeof payload.fxSend === 'number') {
    const val = clampNum(payload.fxSend, 0, 100, ch.fxSend);
    patch.fxSend = val;
    const nextSends = Array.isArray(ch.sends) && ch.sends.length >= 8 ? [...ch.sends] : [val, 0, 15, 10, 45, 45, 50, 50];
    nextSends[0] = val;
    patch.sends = nextSends;
  }
  if (typeof payload.phaseInvert === 'boolean') patch.phase = payload.phaseInvert;
  if (typeof payload.name === 'string' && payload.name.trim()) {
    patch.name = payload.name.trim().slice(0, 10).toUpperCase();
  }
  return patch;
}

export function buildChannelDynamicsPatchFromAgent(
  ch: MixerChannel,
  payload: Record<string, unknown>,
): Partial<MixerChannel> {
  const patch: Partial<MixerChannel> = {};
  if (typeof payload.gainDb === 'number') patch.gain = clampNum(payload.gainDb, -12, 60, ch.gain);
  if (typeof payload.hpfOn === 'boolean') patch.hpfOn = payload.hpfOn;
  if (typeof payload.hpfFreq === 'number') patch.hpfFreq = clampNum(payload.hpfFreq, 20, 400, ch.hpfFreq);
  if (typeof payload.lpfOn === 'boolean') patch.lpfOn = payload.lpfOn;
  if (typeof payload.lpfFreq === 'number') patch.lpfFreq = clampNum(payload.lpfFreq, 2500, 20000, ch.lpfFreq);
  if (typeof payload.gateOn === 'boolean') patch.gateOn = payload.gateOn;
  if (typeof payload.gateThrDb === 'number') patch.gateThr = clampNum(payload.gateThrDb, -80, 0, ch.gateThr);
  if (typeof payload.compOn === 'boolean') patch.compOn = payload.compOn;
  if (typeof payload.compThrDb === 'number') patch.compThr = clampNum(payload.compThrDb, -50, 0, ch.compThr);
  if (typeof payload.compRatio === 'string' && payload.compRatio.trim()) {
    const ratioNum = Number.parseFloat(payload.compRatio);
    if (Number.isFinite(ratioNum)) {
      patch.heater = {
        ...ch.heater,
        compPct: Math.round(clampNum(ratioNum * 10, 15, 95, ch.heater.compPct)),
      };
    }
  }
  return patch;
}

export function buildChannelPeqPatchFromAgent(
  ch: MixerChannel,
  payload: Record<string, unknown>,
): Partial<MixerChannel> {
  const patch: Partial<MixerChannel> = {};
  if (typeof payload.eqOn === 'boolean') patch.eqOn = payload.eqOn;
  if (payload.eqModel === 'WING' || payload.eqModel === 'VINTAGE') patch.eqModel = payload.eqModel;
  const band = payload.band as EqBandKey | undefined;
  if (band && band in ch.eqBands) {
    const curBand = ch.eqBands[band];
    patch.eqBands = {
      ...ch.eqBands,
      [band]: {
        freq: typeof payload.freqHz === 'number' ? clampNum(payload.freqHz, 20, 20000, curBand.freq) : curBand.freq,
        gain: typeof payload.gainDb === 'number' ? clampNum(payload.gainDb, -15, 15, curBand.gain) : curBand.gain,
      },
    };
  }
  return patch;
}

export function buildMasterGeqPatchFromAgent(
  prev: GeqState,
  payload: Record<string, unknown>,
): GeqState {
  const next: GeqState = { ...prev, bandsA: [...prev.bandsA], bandsB: [...prev.bandsB], subAlign: { ...prev.subAlign } };
  if (typeof payload.active === 'boolean') next.active = payload.active;

  const targetBands = next.abSlot === 'B' ? next.bandsB : next.bandsA;
  const preset = payload.preset as string | undefined;
  if (preset) {
    targetBands.fill(0);
    if (preset === 'vocal') {
      targetBands[5] = -3; targetBands[9] = -2.5; targetBands[14] = -1.5; targetBands[21] = 2.5; targetBands[26] = 3.5; targetBands[28] = 3.0;
    } else if (preset === 'bolero') {
      targetBands[3] = 2.0; targetBands[6] = 1.5; targetBands[13] = -1.5; targetBands[22] = 2.0; targetBands[27] = 3.5;
    } else if (preset === 'edm') {
      targetBands[2] = 3.5; targetBands[4] = 3.0; targetBands[12] = -2.0; targetBands[25] = 2.5; targetBands[28] = 3.5;
    } else if (preset === 'antifb') {
      targetBands[16] = -4.5; targetBands[20] = -5.0; targetBands[23] = -4.0; targetBands[26] = -3.5;
    }
  }

  if (Array.isArray(payload.bandAdjustments)) {
    for (const adj of payload.bandAdjustments) {
      if (adj && typeof adj === 'object' && 'freqHz' in adj && 'gainDb' in adj) {
        const idx = findNearestGeqBandIndex(Number((adj as { freqHz: number }).freqHz));
        targetBands[idx] = clampNum((adj as { gainDb: number }).gainDb, -15, 15, targetBands[idx]);
      }
    }
  }

  if (payload.subAlignAuto === true) {
    next.subAlign.delayMs = 2.8;
    next.subAlign.polInvert = false;
    next.subAlign.corrPct = computeSubAlignCorrelation(2.8, false);
  } else if (typeof payload.subDelayMs === 'number') {
    const d = clampNum(payload.subDelayMs, 0, 20, next.subAlign.delayMs);
    next.subAlign.delayMs = d;
    next.subAlign.corrPct = computeSubAlignCorrelation(d, next.subAlign.polInvert);
  }

  return next;
}

function nearestIdx(arr: number[], target: number, fallbackIdx: number): number {
  let best = fallbackIdx;
  let dist = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const d = Math.abs(arr[i] - target);
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  return best;
}

export function buildXtecPatchFromAgent(prev: XtecState, payload: Record<string, unknown>): XtecState {
  const nextSide = { ...prev.A };
  if (typeof payload.loFreq === 'number') {
    nextSide.loFreqIdx = nearestIdx(LO_FREQS, payload.loFreq, nextSide.loFreqIdx);
  }
  if (typeof payload.loBoost === 'number') nextSide.loBoost = clampNum(payload.loBoost, 0, 10, nextSide.loBoost);
  if (typeof payload.loAtten === 'number') nextSide.loAtt = clampNum(payload.loAtten, 0, 10, nextSide.loAtt);
  if (typeof payload.hiFreq === 'number') {
    nextSide.hiFreqIdx = nearestIdx(HI_FREQS, payload.hiFreq, nextSide.hiFreqIdx);
  }
  if (typeof payload.hiBoost === 'number') nextSide.hiBoost = clampNum(payload.hiBoost, 0, 10, nextSide.hiBoost);
  if (typeof payload.hiAtten === 'number') nextSide.hiAtt = clampNum(payload.hiAtten, 0, 10, nextSide.hiAtt);
  return {
    ...prev,
    active: typeof payload.bypass === 'boolean' ? !payload.bypass : prev.active,
    A: nextSide,
    B: { ...nextSide },
  };
}

export const SHOW_MACRO_PRESETS: Record<
  string,
  { title: string; stripPresetCh1?: ChannelStripPresetId; vocalStyle?: 'pop' | 'bolero' | 'live' }
> = {
  karaoke_bolero: { title: 'Karaoke Bolero Mượt Ấm', stripPresetCh1: 'vocal_male', vocalStyle: 'bolero' },
  karaoke_remix: { title: 'Karaoke Remix / Sân khấu sôi động', stripPresetCh1: 'vocal_female', vocalStyle: 'pop' },
  live_band: { title: 'Live Band Sân khấu lớn', stripPresetCh1: 'vocal_male', vocalStyle: 'live' },
  mc_conference: { title: 'MC Hội nghị / Phát biểu rõ nét', stripPresetCh1: 'mc_speech', vocalStyle: 'live' },
  acoustic_lounge: { title: 'Acoustic Phòng trà Mộc ấm', stripPresetCh1: 'acoustic', vocalStyle: 'bolero' },
  safe_anti_howling: { title: 'Chống hú rít khẩn cấp (Safe Mode)' },
  master_warm_wide: { title: 'Master Stereo Ấm Dày & Rộng' },
};

export function createMacroActionList(profile: string): AiConsoleAction[] {
  const mk = (type: AiConsoleAction['type'], label: string, target: string, payload: Record<string, unknown>, i: number): AiConsoleAction => ({
    id: `macro-${profile}-${i}`,
    type,
    label,
    target,
    payload,
  });

  switch (profile) {
    case 'karaoke_bolero':
      return [
        mk('APPLY_CHANNEL_PRESET', 'CH08 LEAD Vocal Bolero (11 Stage + HPF 90Hz)', 'CH08', { chId: 8, stripPreset: 'vocal_male', vocalStyle: 'bolero' }, 1),
        mk('CONFIGURE_FX_SLOT', 'FX1 · X32 Vintage Reverb (2.8s Lush Vocal)', 'FX1', { slotId: 1, pluginName: 'X32 Vintage Reverb', powerOn: true, mixPct: 72, decaySec: 2.8, preDelayMs: 28 }, 2),
        mk('CONFIGURE_FX_SLOT', 'FX3 · X32 Rhythm Delay (260ms Swing Bolero)', 'FX3', { slotId: 3, pluginName: 'X32 Rhythm Delay', powerOn: true, mixPct: 58, params: { delayMs: 260, swing: 58, feedback: 60 } }, 3),
        mk('CONFIGURE_MASTER_GEQ', 'GEQ · Bolero Warmth + Sub Phase Align', 'MAIN', { active: true, preset: 'bolero', subAlignAuto: true }, 4),
        mk('CONFIGURE_XTEC', 'Xtec EQ1 · Warm Low 60Hz + Silk 12kHz', 'MASTER', { bypass: false, loFreq: 60, loBoost: 3.5, hiFreq: 12000, hiBoost: 4.0 }, 5),
      ];
    case 'karaoke_remix':
      return [
        mk('APPLY_CHANNEL_PRESET', 'CH08 LEAD Vocal Pop Sáng nổi khối', 'CH08', { chId: 8, stripPreset: 'vocal_female', vocalStyle: 'pop' }, 1),
        mk('CONFIGURE_FX_SLOT', 'FX2 · X32 Plate Reverb (1.7s Bright Pop)', 'FX2', { slotId: 2, pluginName: 'X32 Plate Reverb', powerOn: true, mixPct: 68, decaySec: 1.7, preDelayMs: 18 }, 2),
        mk('CONFIGURE_FX_SLOT', 'FX3 · X32 3-Tap Delay (235ms Stereo)', 'FX3', { slotId: 3, pluginName: 'X32 3-Tap Delay', powerOn: true, mixPct: 60, params: { baseMs: 235, feedback: 56 } }, 3),
        mk('CONFIGURE_FX_SLOT', 'FX7 · X32 Stereo Exciter & Big Bottom Punch', 'FX7', { slotId: 7, pluginName: 'X32 Stereo Exciter', powerOn: true, routeMode: 'INSERT_CH', insertTargetChId: 63, params: { hiTune: 5500, harmonics: 64, zeroFill: 58, bigBottom: 56 } }, 4),
        mk('CONFIGURE_MASTER_GEQ', 'GEQ · EDM / Remix Sub Punch', 'MAIN', { active: true, preset: 'edm', subAlignAuto: true }, 5),
      ];
    case 'mc_conference':
      return [
        mk('APPLY_CHANNEL_PRESET', 'CH13 MC Talk (HPF 110Hz + Clear 2.6kHz)', 'CH13', { chId: 13, stripPreset: 'mc_speech', vocalStyle: 'live' }, 1),
        mk('SET_CHANNEL_MIX', 'Giảm FX Send về 6% cho MC nói rõ nét', 'CH13', { chId: 13, fxSend: 6 }, 2),
        mk('CONFIGURE_FBE_DUCK', 'Bật Auto FBE + MC Auto Ducking giảm nhạc nền', 'SYSTEM', { autoFbeOn: true, autoDuckingOn: true, scanVocalFbe: true }, 3),
        mk('CONFIGURE_MASTER_GEQ', 'GEQ · Anti-Feedback Room Control', 'MAIN', { active: true, preset: 'antifb' }, 4),
      ];
    case 'safe_anti_howling':
      return [
        mk('SET_CHANNEL_DYNAMICS', 'CH08 LEAD · HPF 115Hz + Gate -48dB', 'CH08', { chId: 8, hpfOn: true, hpfFreq: 115, gateOn: true, gateThrDb: -48, compOn: true, compThrDb: -16 }, 1),
        mk('SET_CHANNEL_DYNAMICS', 'CH13 MC · HPF 120Hz + Gate -46dB', 'CH13', { chId: 13, hpfOn: true, hpfFreq: 120, gateOn: true, gateThrDb: -46, compOn: true, compThrDb: -16 }, 2),
        mk('CONFIGURE_FBE_DUCK', 'Bật Auto FBE & Quét điểm hú Vocal/MC', 'SYSTEM', { autoFbeOn: true, scanVocalFbe: true }, 3),
        mk('CONFIGURE_MASTER_GEQ', 'GEQ · Cắt phòng chống hú 800Hz/2kHz/4kHz', 'MAIN', { active: true, preset: 'antifb' }, 4),
      ];
    case 'master_warm_wide':
      return [
        mk('CONFIGURE_FX_SLOT', 'FX5 · Fair Comp Bus Glue on MAIN L/R', 'FX5', { slotId: 5, pluginName: 'X32 Fair Comp', powerOn: true, routeMode: 'INSERT_CH', insertTargetChId: 63, params: { threshold: -12, bias: 58, outGain: 1.5 } }, 1),
        mk('CONFIGURE_FX_SLOT', 'FX7 · Stereo Exciter Harmonic Air', 'FX7', { slotId: 7, pluginName: 'X32 Stereo Exciter', powerOn: true, routeMode: 'INSERT_CH', insertTargetChId: 63, params: { harmonics: 56, zeroFill: 52, bigBottom: 50 } }, 2),
        mk('CONFIGURE_FX_SLOT', 'FX8 · Edison EX1 Stereo Field (135%)', 'FX8', { slotId: 8, pluginName: 'X32 Edison EX1', powerOn: true, routeMode: 'INSERT_CH', insertTargetChId: 63, params: { spread: 135, lmfSpread: 65 } }, 3),
        mk('CONFIGURE_XTEC', 'Dual Xtec EQ1 · Mastering Pultec Curve', 'MASTER', { bypass: false, loFreq: 60, loBoost: 4.0, loAtten: 1.5, hiFreq: 12000, hiBoost: 4.5 }, 4),
      ];
    default:
      return [
        mk('APPLY_CHANNEL_PRESET', 'CH08 LEAD Live Stage Vocal Balanced', 'CH08', { chId: 8, stripPreset: 'vocal_male', vocalStyle: 'live' }, 1),
        mk('CONFIGURE_FX_SLOT', 'FX1 · X32 Hall Reverb (2.2s Concert)', 'FX1', { slotId: 1, pluginName: 'X32 Hall Reverb', powerOn: true, mixPct: 62, decaySec: 2.2 }, 2),
        mk('CONFIGURE_MASTER_GEQ', 'GEQ · Vocal Clarity + Sub Align', 'MAIN', { active: true, preset: 'vocal', subAlignAuto: true }, 3),
      ];
  }
}
