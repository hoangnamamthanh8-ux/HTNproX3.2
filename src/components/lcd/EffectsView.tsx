import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AUTO_FX_9_MODES } from '../../data/consolePresets';
import {
  AutoFxModePreset,
  EchoBpmDivision,
  EchoParams,
  FxActiveSlot,
  FxRackState,
  FxSlotId,
  FxSlotState,
  MixerChannel,
} from '../../types/mixer';
import {
  FxSlotClipboard,
  clampEchoParams,
  computeDelayMsFromBpm,
  extractFxSlotClipboard,
  parseAutoFxEchoParams,
} from '../../utils/dspMath';
import { RotaryKnob } from '../Knob';
import { MeterTickPayload } from './MetersHomeView';

export type CoreFxSlotId = 1 | 2 | 3 | 4;
type CoreFxFamily = 'REVERB' | 'DELAY' | 'CHORUS';
type ReverbFlavor = 'VINTAGE' | 'HALL' | 'PLATE';

interface EffectsViewProps {
  channels: MixerChannel[];
  selectedChId: number;
  bpm: number;
  fxRack: FxRackState;
  onSelectSlot: (slot: FxActiveSlot) => void;
  onToggleSlotPower: (slot: FxSlotId) => void;
  onUpdateSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  sendsOnFaderIdx?: number | null;
  onToggleSof?: (idx: number) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onToggleFxReturnMute?: (fxChId: number) => void;
  onChangeFxReturnFader?: (fxChId: number, pct: number) => void;
  onTestFxPing?: (slotId: CoreFxSlotId) => void;
  onApplyKaraokeVangPreset?: () => void;
  onApplyBoleroPreset?: () => void;
  onApplyLivePreset?: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const CORE_SLOTS: CoreFxSlotId[] = [1, 2, 3, 4];

const REVERB_FLAVOR_ENGINE: Record<ReverbFlavor, string> = {
  VINTAGE: 'X32 Vintage Reverb',
  HALL: 'X32 Hall Reverb',
  PLATE: 'X32 Plate Reverb',
};

const FAMILY_META: Record<
  CoreFxFamily,
  {
    label: string;
    short: string;
    badge: string;
    shell: string;
    accent: string;
    stroke: string;
    fill: string;
  }
> = {
  REVERB: {
    label: 'VANG (REVERB)',
    short: 'VANG',
    badge: 'REV',
    shell: 'bg-gradient-to-b from-[#0b1f1c] via-[#071514] to-[#050c0c] border-emerald-500/45',
    accent: 'text-emerald-300',
    stroke: '#34d399',
    fill: 'rgba(52, 211, 153, 0.22)',
  },
  DELAY: {
    label: 'ECHO (DELAY)',
    short: 'ECHO',
    badge: 'ECHO',
    shell: 'bg-gradient-to-b from-[#1e1508] via-[#130e06] to-[#090704] border-amber-500/45',
    accent: 'text-amber-300',
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.22)',
  },
  CHORUS: {
    label: 'CHORUS (BÈ ĐÔI)',
    short: 'CHORUS',
    badge: 'CHR',
    shell: 'bg-gradient-to-b from-[#121629] via-[#0c0f1d] to-[#06080f] border-sky-500/45',
    accent: 'text-sky-300',
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.22)',
  },
};

function getSlotFamily(engine: string): CoreFxFamily {
  const low = (engine || '').toLowerCase();
  if (low.includes('delay') || low.includes('echo')) return 'DELAY';
  if (low.includes('chorus') || low.includes('flanger') || low.includes('phaser') || low.includes('pitch')) {
    return 'CHORUS';
  }
  return 'REVERB';
}

function getReverbFlavor(engine: string): ReverbFlavor {
  const low = (engine || '').toLowerCase();
  if (low.includes('plate')) return 'PLATE';
  if (low.includes('hall')) return 'HALL';
  return 'VINTAGE';
}

function getSlotShortTitle(slot: FxSlotState): string {
  const fam = getSlotFamily(slot.engine);
  if (fam === 'DELAY') return 'Echo Stereo';
  if (fam === 'CHORUS') return 'Chorus Đôi';
  const flv = getReverbFlavor(slot.engine);
  return flv === 'HALL' ? 'Vang Hall' : flv === 'PLATE' ? 'Vang Plate' : 'Vang Vintage';
}

function parseHpfLpfString(raw: string): { hpf: number; lpf: number } {
  const hpfMatch = /([\d.]+)\s*Hz/i.exec(raw || '');
  const lpfMatch = /([\d.]+)\s*kHz/i.exec(raw || '');
  const hpf = hpfMatch ? Math.max(20, Math.min(500, Math.round(Number(hpfMatch[1])))) : 95;
  const lpf = lpfMatch ? Math.max(1500, Math.min(18000, Math.round(Number(lpfMatch[1]) * 1000))) : 14000;
  return { hpf, lpf };
}

function parseReverbWetFromMode(mode: AutoFxModePreset): number {
  const match = /(\d+)\s*%/.exec(mode.reverbLevelDirect || '');
  const parsed = match ? Number(match[1]) : mode.p2;
  return Math.max(25, Math.min(95, Math.round(parsed * 1.15)));
}

/** Maps all 9 basic modes onto guaranteed-live FX1-FX4 DSP engines (no silent dynamics bypass). */
function resolveModeEngine(mode: AutoFxModePreset): string {
  if (mode.id === 9) return 'X32 Stereo Chorus';
  if (mode.id === 1 || mode.id === 2 || mode.id === 3 || mode.id === 7) return 'X32 Stereo Delay';
  if (mode.id === 6) return 'X32 Plate Reverb';
  return 'X32 Hall Reverb';
}

function getReverbState(slot: FxSlotState) {
  const p = slot.pluginParams || {};
  return {
    decay: Math.max(0.4, Math.min(7.5, typeof p.decay === 'number' ? p.decay : 0.8 + (slot.p1 / 100) * 3.8)),
    preDelay: Math.max(0, Math.min(150, typeof p.preDelay === 'number' ? p.preDelay : 24)),
    wet: Math.max(0, Math.min(100, Math.round(slot.p2 ?? 74))),
    size: Math.max(0, Math.min(100, Math.round(typeof p.earlyLate === 'number' ? p.earlyLate : typeof p.size === 'number' ? p.size : 62))),
    diffusion: Math.max(20, Math.min(100, Math.round(typeof p.diffusion === 'number' ? p.diffusion : 84))),
    loCut: Math.max(20, Math.min(500, Math.round(typeof p.loCut === 'number' ? p.loCut : 95))),
    hiCut: Math.max(1500, Math.min(18000, Math.round(typeof p.hiCut === 'number' ? p.hiCut : 12000))),
    modDepth: Math.max(0, Math.min(100, Math.round(typeof p.modDepth === 'number' ? p.modDepth : typeof p.spin === 'number' ? p.spin : 38))),
  };
}

function getChorusState(slot: FxSlotState) {
  const p = slot.pluginParams || {};
  return {
    speed: Math.max(0.05, Math.min(5.5, typeof p.speed === 'number' ? p.speed : 0.85)),
    depth: Math.max(0, Math.min(100, Math.round(typeof p.depth === 'number' ? p.depth : 58))),
    preDelay: Math.max(2, Math.min(40, Math.round(typeof p.preDelay === 'number' ? p.preDelay : 14))),
    phase: Math.max(0, Math.min(180, Math.round(typeof p.phase === 'number' ? p.phase : 120))),
    loCut: Math.max(20, Math.min(600, Math.round(typeof p.loCut === 'number' ? p.loCut : 100))),
    mix: Math.max(0, Math.min(100, Math.round(typeof p.mix === 'number' ? p.mix : slot.p2 ?? 62))),
  };
}

export const EffectsView: React.FC<EffectsViewProps> = ({
  channels,
  selectedChId,
  bpm,
  fxRack,
  onSelectSlot,
  onToggleSlotPower,
  onUpdateSlot,
  sendsOnFaderIdx = null,
  onToggleSof,
  onUpdateChannelSend,
  onToggleFxReturnMute,
  onChangeFxReturnFader,
  onTestFxPing,
  onApplyKaraokeVangPreset,
  onApplyBoleroPreset,
  onApplyLivePreset,
  registerTick,
}) => {
  const [sendListMode, setSendListMode] = useState<'QUICK' | 'CH16' | 'ACTIVE'>('QUICK');
  const [copiedFxSlot, setCopiedFxSlot] = useState<FxSlotClipboard | null>(null);

  const meterRefs = useRef<
    Record<number, { inEl: HTMLDivElement | null; outEl: HTMLDivElement | null }>
  >({});
  const panelMeterRefs = useRef<{
    inEl: HTMLDivElement | null;
    outEl: HTMLDivElement | null;
    inPctEl: HTMLSpanElement | null;
    outPctEl: HTMLSpanElement | null;
  }>({ inEl: null, outEl: null, inPctEl: null, outPctEl: null });

  const activeSlot: CoreFxSlotId =
    typeof fxRack.activeSlot === 'number' && fxRack.activeSlot >= 1 && fxRack.activeSlot <= 4
      ? (fxRack.activeSlot as CoreFxSlotId)
      : 1;

  const activeSlotRef = useRef<CoreFxSlotId>(activeSlot);
  activeSlotRef.current = activeSlot;
  const fxRackRef = useRef(fxRack);
  fxRackRef.current = fxRack;

  // Ensure legacy activeSlot values (XTEC / FX5-FX8) normalize to FX1
  useEffect(() => {
    if (fxRack.activeSlot !== activeSlot) {
      onSelectSlot(activeSlot);
    }
  }, [fxRack.activeSlot, activeSlot, onSelectSlot]);

  useEffect(() => {
    const lastIn = [0, 0, 0, 0];
    const lastOut = [0, 0, 0, 0];
    let lastPanelIn = -1;
    let lastPanelOut = -1;
    registerTick((info) => {
      const rack = fxRackRef.current;
      const curSlot = activeSlotRef.current;
      for (let i = 0; i < 4; i++) {
        const slotIdx = (i + 1) as CoreFxSlotId;
        const slotObj = rack.slots[slotIdx];
        const sendIn = info.fxInLevels?.[slotIdx] ?? 6;
        const retOut = info.chLevels.get(32 + slotIdx) ?? 6;
        const inPct = Math.max(6, Math.round(sendIn));
        const outPct = slotObj?.power ? Math.max(6, Math.round(retOut)) : 6;

        const m = meterRefs.current[slotIdx];
        if (m?.inEl && lastIn[i] !== inPct) {
          lastIn[i] = inPct;
          m.inEl.style.height = `${inPct}%`;
        }
        if (m?.outEl && lastOut[i] !== outPct) {
          lastOut[i] = outPct;
          m.outEl.style.height = `${outPct}%`;
        }

        if (curSlot === slotIdx) {
          const pm = panelMeterRefs.current;
          if (lastPanelIn !== inPct) {
            lastPanelIn = inPct;
            if (pm.inEl) pm.inEl.style.width = `${inPct}%`;
            if (pm.inPctEl) pm.inPctEl.textContent = `${inPct}%`;
          }
          if (lastPanelOut !== outPct) {
            lastPanelOut = outPct;
            if (pm.outEl) pm.outEl.style.width = `${outPct}%`;
            if (pm.outPctEl) pm.outPctEl.textContent = `${outPct}%`;
          }
        }
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  // Compute exact live Web Audio engine ownership across FX1-FX4 (mirrors audioEngine.syncDynamicFxRouting)
  const busAssignments = useMemo(() => {
    const out: Record<CoreFxSlotId, 'REV-A' | 'REV-B' | 'ECHO' | 'CHORUS' | 'TRÙNG'> = {
      1: 'TRÙNG',
      2: 'TRÙNG',
      3: 'TRÙNG',
      4: 'TRÙNG',
    };
    const used = new Set<string>();
    for (const sid of CORE_SLOTS) {
      const fam = getSlotFamily(fxRack.slots[sid]?.engine || '');
      if (fam === 'REVERB') {
        if (!used.has('REV-A')) {
          out[sid] = 'REV-A';
          used.add('REV-A');
        } else if (!used.has('REV-B')) {
          out[sid] = 'REV-B';
          used.add('REV-B');
        }
      } else if (fam === 'DELAY' && !used.has('ECHO')) {
        out[sid] = 'ECHO';
        used.add('ECHO');
      } else if (fam === 'CHORUS' && !used.has('CHORUS')) {
        out[sid] = 'CHORUS';
        used.add('CHORUS');
      }
    }
    return out;
  }, [fxRack.slots]);

  const slotObj = fxRack.slots[activeSlot];
  const activeFamily = getSlotFamily(slotObj.engine);
  const famMeta = FAMILY_META[activeFamily];
  const activeModeId = slotObj.presetModeId ?? 1;
  const activeMode = AUTO_FX_9_MODES.find((m) => m.id === activeModeId) || AUTO_FX_9_MODES[0];

  const revState = getReverbState(slotObj);
  const chrState = getChorusState(slotObj);
  const echoState = useMemo(() => {
    const def = parseAutoFxEchoParams(activeMode);
    return clampEchoParams(slotObj.echo || def, def);
  }, [slotObj.echo, activeMode]);

  const curvePts = useMemo(() => {
    const count = 36;
    const pts: number[] = [];
    if (activeFamily === 'DELAY') {
      const fb = Math.max(0.1, Math.min(0.92, echoState.repeatPct / 100));
      const stride = Math.max(2, Math.round(3 + (echoState.delayMs / 500) * 5));
      for (let i = 0; i < count; i++) {
        if (i === 0) pts.push(0.95);
        else if (i % stride === 0) {
          const tapIdx = i / stride;
          pts.push(Math.max(0.03, Math.pow(fb, tapIdx) * (echoState.levelPct / 100)));
        } else {
          pts.push(0.03);
        }
      }
      return pts;
    }
    if (activeFamily === 'CHORUS') {
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const carrier = Math.sin(t * Math.PI * (2 + chrState.speed * 1.4));
        const mod = 0.5 + 0.42 * carrier * (0.35 + (chrState.depth / 100) * 0.65);
        pts.push(Math.max(0.06, Math.min(0.96, mod * (0.3 + (chrState.mix / 100) * 0.7))));
      }
      return pts;
    }
    // REVERB decay envelope with soft pre-delay build-up
    const preFrac = Math.min(0.28, revState.preDelay / 220);
    const decayNorm = Math.max(0.18, Math.min(1, revState.decay / 6.0));
    const dampExp = 1.4 + (1 - revState.hiCut / 18000) * 2.2;
    const wetScale = 0.2 + (revState.wet / 100) * 0.8;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      if (t < preFrac) {
        pts.push(0.06);
      } else {
        const rel = (t - preFrac) / Math.max(0.01, 1 - preFrac);
        const attack = rel < 0.08 ? Math.sin((rel / 0.08) * (Math.PI / 2)) : 1;
        const env = Math.pow(Math.max(0, 1 - rel * (1.25 - decayNorm * 0.65)), dampExp);
        pts.push(Math.max(0.04, Math.min(0.96, env * attack * wetScale)));
      }
    }
    return pts;
  }, [activeFamily, echoState, chrState, revState]);

  const applyModeToSlot = (slotId: CoreFxSlotId, mode: AutoFxModePreset) => {
    const engine = resolveModeEngine(mode);
    const fam = getSlotFamily(engine);
    const { hpf, lpf } = parseHpfLpfString(mode.reverbHpfLpf);
    const parsedEcho = parseAutoFxEchoParams(mode);
    const revWet = parseReverbWetFromMode(mode);

    const nextParams: Record<string, number> =
      fam === 'DELAY'
        ? {
            timeL: parsedEcho.delayMs || 230,
            feedback: parsedEcho.repeatPct || 58,
            crossFb: mode.id === 1 || mode.id === 2 ? 32 : mode.id === 3 ? 40 : 28,
            preDelay: parsedEcho.preDelayMs || 12,
            loCut: parsedEcho.hpfHz || 90,
            hiCut: parsedEcho.lpfHz || 11500,
            mix: Math.max(60, parsedEcho.levelPct || 86),
          }
        : fam === 'CHORUS'
          ? {
              speed: 0.72,
              depth: 64,
              preDelay: 16,
              phase: 125,
              loCut: 95,
              mix: 72,
            }
          : {
              decay: Math.max(0.6, Math.min(7.5, mode.reverbTimeSec || 2.4)),
              preDelay: Math.max(0, Math.min(150, mode.reverbPreDelayMs || 18)),
              earlyLate: mode.id === 8 ? 78 : mode.id === 5 ? 66 : 58,
              size: mode.id === 8 ? 85 : mode.id === 5 ? 74 : 62,
              diffusion: mode.id === 4 || mode.id === 5 ? 90 : 80,
              loCut: hpf,
              hiCut: lpf,
              modDepth: mode.id === 5 ? 48 : mode.id === 8 ? 42 : 32,
            };

    onUpdateSlot(slotId, {
      power: true,
      presetModeId: mode.id,
      engine,
      p1: mode.p1,
      p2: fam === 'DELAY' ? Math.max(55, parsedEcho.repeatPct || mode.p2) : fam === 'CHORUS' ? 72 : revWet,
      p3: mode.p3,
      pluginParams: nextParams,
      echo: {
        ...parsedEcho,
        delayMs: parsedEcho.delayMs > 0 ? parsedEcho.delayMs : 230,
        repeatPct: parsedEcho.repeatPct > 0 ? parsedEcho.repeatPct : 56,
        levelPct: Math.max(50, parsedEcho.levelPct || 86),
        directPct: 35,
        mode: mode.id === 3 || mode.id === 7 ? 'PING_PONG' : mode.id === 5 ? 'MOD_TAPE' : 'STEREO',
      },
      title: `M${mode.id}: ${mode.name.toUpperCase()} • FX${slotId}`,
      sub: mode.desc,
    });
  };

  const switchSlotFamily = (slotId: CoreFxSlotId, nextFam: CoreFxFamily, flavor: ReverbFlavor = 'VINTAGE') => {
    const cur = fxRack.slots[slotId];
    if (nextFam === 'REVERB') {
      const nextEngine = REVERB_FLAVOR_ENGINE[flavor];
      onUpdateSlot(slotId, {
        power: true,
        engine: nextEngine,
        p2: Math.max(60, cur.p2 || 76),
        pluginParams: {
          ...(cur.pluginParams || {}),
          decay: typeof cur.pluginParams?.decay === 'number' ? cur.pluginParams.decay : flavor === 'HALL' ? 3.2 : flavor === 'PLATE' ? 2.1 : 2.6,
          preDelay: typeof cur.pluginParams?.preDelay === 'number' ? cur.pluginParams.preDelay : flavor === 'HALL' ? 32 : 22,
          earlyLate: typeof cur.pluginParams?.earlyLate === 'number' ? cur.pluginParams.earlyLate : 62,
          diffusion: typeof cur.pluginParams?.diffusion === 'number' ? cur.pluginParams.diffusion : 84,
          loCut: typeof cur.pluginParams?.loCut === 'number' ? cur.pluginParams.loCut : 100,
          hiCut: typeof cur.pluginParams?.hiCut === 'number' ? cur.pluginParams.hiCut : 11500,
          modDepth: typeof cur.pluginParams?.modDepth === 'number' ? cur.pluginParams.modDepth : 38,
        },
        title: `${nextEngine.toUpperCase()} • FX${slotId}`,
      });
    } else if (nextFam === 'DELAY') {
      const defEcho = clampEchoParams(cur.echo || parseAutoFxEchoParams(activeMode));
      onUpdateSlot(slotId, {
        power: true,
        engine: 'X32 Stereo Delay',
        pluginParams: {
          ...(cur.pluginParams || {}),
          timeL: defEcho.delayMs || 235,
          feedback: defEcho.repeatPct || 58,
          crossFb: defEcho.mode === 'PING_PONG' ? 42 : 26,
          preDelay: defEcho.preDelayMs || 14,
          loCut: defEcho.hpfHz || 95,
          hiCut: defEcho.lpfHz || 10500,
          mix: Math.max(65, defEcho.levelPct || 86),
        },
        echo: {
          ...defEcho,
          delayMs: defEcho.delayMs || 235,
          repeatPct: defEcho.repeatPct || 58,
          levelPct: Math.max(65, defEcho.levelPct || 86),
          directPct: 35,
        },
        title: `ECHO STEREO • FX${slotId}`,
      });
    } else {
      onUpdateSlot(slotId, {
        power: true,
        engine: 'X32 Stereo Chorus',
        p2: Math.max(55, cur.p2 || 68),
        pluginParams: {
          ...(cur.pluginParams || {}),
          speed: typeof cur.pluginParams?.speed === 'number' ? cur.pluginParams.speed : 0.78,
          depth: typeof cur.pluginParams?.depth === 'number' ? cur.pluginParams.depth : 62,
          preDelay: typeof cur.pluginParams?.preDelay === 'number' ? cur.pluginParams.preDelay : 15,
          phase: typeof cur.pluginParams?.phase === 'number' ? cur.pluginParams.phase : 120,
          loCut: typeof cur.pluginParams?.loCut === 'number' ? cur.pluginParams.loCut : 95,
          mix: typeof cur.pluginParams?.mix === 'number' ? cur.pluginParams.mix : 70,
        },
        title: `CHORUS BÈ ĐÔI • FX${slotId}`,
      });
    }
  };

  const updateReverbParam = (slotId: CoreFxSlotId, key: string, val: number) => {
    onUpdateSlot(slotId, (cur) => {
      if (key === 'wet') {
        return { p2: Math.max(0, Math.min(100, Math.round(val))) };
      }
      const nextParams = { ...(cur.pluginParams || {}), [key]: val };
      const patch: Partial<FxSlotState> = { pluginParams: nextParams };
      if (key === 'decay') patch.p1 = Math.round(Math.min(100, (val / 6.0) * 100));
      if (key === 'hiCut') patch.p3 = Math.round(Math.max(0, Math.min(100, ((val - 1500) / 16500) * 100)));
      return patch;
    });
  };

  const updateChorusParam = (slotId: CoreFxSlotId, key: string, val: number) => {
    onUpdateSlot(slotId, (cur) => {
      const nextParams = { ...(cur.pluginParams || {}), [key]: val };
      const patch: Partial<FxSlotState> = { pluginParams: nextParams };
      if (key === 'mix') patch.p2 = Math.max(0, Math.min(100, Math.round(val)));
      if (key === 'speed') patch.p1 = Math.max(0, Math.min(100, Math.round((val / 5.5) * 100)));
      return patch;
    });
  };

  const updateSlotEcho = (slotId: CoreFxSlotId, patch: Partial<EchoParams>) => {
    onUpdateSlot(slotId, (curSlot) => {
      const modeDefault = parseAutoFxEchoParams(
        AUTO_FX_9_MODES.find((m) => m.id === curSlot.presetModeId) || AUTO_FX_9_MODES[0],
      );
      const manualDelayOverride = 'delayMs' in patch && !('bpmSync' in patch);
      const mergedPatch: Partial<EchoParams> = manualDelayOverride
        ? { ...patch, bpmSync: false }
        : patch;
      const nextEcho = clampEchoParams(
        { ...(curSlot.echo || modeDefault), ...mergedPatch },
        modeDefault,
      );
      const nextPluginParams = { ...(curSlot.pluginParams || {}) };
      if ('delayMs' in patch || 'bpmSync' in patch || 'bpmDivision' in patch) {
        nextPluginParams.timeL = nextEcho.delayMs;
      }
      if ('repeatPct' in patch) nextPluginParams.feedback = nextEcho.repeatPct;
      if ('preDelayMs' in patch) nextPluginParams.preDelay = nextEcho.preDelayMs;
      if ('hpfHz' in patch) nextPluginParams.loCut = nextEcho.hpfHz;
      if ('lpfHz' in patch) nextPluginParams.hiCut = nextEcho.lpfHz;
      if ('levelPct' in patch) nextPluginParams.mix = nextEcho.levelPct;
      return {
        echo: nextEcho,
        pluginParams: nextPluginParams,
        p1: Math.round(Math.min(100, (nextEcho.delayMs / 500) * 100)),
        p2: nextEcho.levelPct,
        p3: Math.round(Math.max(0, Math.min(100, ((nextEcho.lpfHz - 1500) / 18500) * 100))),
      };
    });
  };

  const sendBusIdx = activeSlot - 1;
  const fxRetCh = channels.find((c) => c.id === 32 + activeSlot);
  const selInputCh =
    channels.find((c) => c.id === selectedChId && c.kind === 'input') ||
    channels.find((c) => c.id === 8) ||
    channels[0];
  const selSendPct = selInputCh?.sends?.[sendBusIdx] ?? (sendBusIdx === 0 ? selInputCh?.fxSend ?? 0 : 0);
  const isSofActive = sendsOnFaderIdx === sendBusIdx;
  const sendTap = slotObj.sendTap === 'PRE' ? 'PRE' : 'POST';
  const inputChannels = channels.filter((c) => c.kind === 'input' && c.id <= 32);
  const activeSendingChs = inputChannels.filter(
    (c) => (c.sends?.[sendBusIdx] ?? (sendBusIdx === 0 ? c.fxSend : 0)) > 0,
  );
  const visibleSendChs =
    sendListMode === 'CH16'
      ? inputChannels.filter((c) => c.id <= 16)
      : sendListMode === 'ACTIVE'
        ? activeSendingChs.slice(0, 16)
        : Array.from(new Set([selInputCh?.id ?? 8, 8, 9, 10, 13, 2].filter((id) => id >= 1 && id <= 32)))
            .slice(0, 6)
            .map((id) => channels.find((x) => x.id === id))
            .filter((x): x is MixerChannel => Boolean(x));

  const warnings: { msg: string; actionLabel?: string; onAction?: () => void }[] = [];
  if (!slotObj.power) {
    warnings.push({
      msg: `FX${activeSlot} đang OFF`,
      actionLabel: `Bật FX${activeSlot}`,
      onAction: () => onToggleSlotPower(activeSlot),
    });
  }
  if (busAssignments[activeSlot] === 'TRÙNG') {
    const suggestedFam: CoreFxFamily = activeFamily === 'REVERB' ? 'DELAY' : 'REVERB';
    warnings.push({
      msg: `FX${activeSlot} trùng loại ${famMeta.short} với khe khác nên tạm không có bus riêng`,
      actionLabel: `Đổi sang ${FAMILY_META[suggestedFam].short}`,
      onAction: () => switchSlotFamily(activeSlot, suggestedFam, 'HALL'),
    });
  }
  if (fxRetCh?.mute && onToggleFxReturnMute) {
    warnings.push({
      msg: `Return FX${activeSlot} đang MUTE`,
      actionLabel: 'Bỏ Mute Return',
      onAction: () => onToggleFxReturnMute(fxRetCh.id),
    });
  } else if (fxRetCh && fxRetCh.fader < 5 && onChangeFxReturnFader) {
    warnings.push({
      msg: `Return FX${activeSlot} fader 0%`,
      actionLabel: 'Đặt 82%',
      onAction: () => onChangeFxReturnFader(fxRetCh.id, 82),
    });
  }
  if (selInputCh?.mute) {
    warnings.push({
      msg: `${selInputCh.code} đang MUTE nên chưa gửi tiếng sang FX`,
    });
  }
  if (selInputCh && selInputCh.fader < 2 && sendTap === 'POST') {
    warnings.push({
      msg: `${selInputCh.code} fader 0% (POST không gửi sang FX)`,
      actionLabel: 'Chuyển PRE',
      onAction: () => onUpdateSlot(activeSlot, { sendTap: 'PRE' }),
    });
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
      {/* 1. FX1–FX4 Send/Return Rack ONLY */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0">
        {CORE_SLOTS.map((slotId) => {
          const s = fxRack.slots[slotId];
          const fam = getSlotFamily(s.engine);
          const meta = FAMILY_META[fam];
          const isSel = activeSlot === slotId;
          const busLabel = busAssignments[slotId];
          const metricStr =
            fam === 'REVERB'
              ? `${getReverbState(s).decay.toFixed(1)}s · ${getReverbState(s).wet}%`
              : fam === 'DELAY'
                ? `${Math.round(s.echo?.delayMs ?? s.pluginParams?.timeL ?? 235)}ms · ${Math.round(s.echo?.repeatPct ?? s.pluginParams?.feedback ?? 58)}%`
                : `${getChorusState(s).speed.toFixed(1)}Hz · ${getChorusState(s).mix}%`;

          return (
            <div
              key={slotId}
              className={`rounded-md border p-1.5 flex flex-col justify-between gap-1 transition ${
                isSel
                  ? 'bg-slate-800/95 border-amber-400 ring-1 ring-amber-400/50'
                  : 'bg-[#080c14] border-slate-700/90 hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => onSelectSlot(slotId)}
                  aria-pressed={isSel}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="flex items-center gap-1">
                    <span className="text-[8.5px] font-extrabold text-white">FX{slotId}</span>
                    <span className={`text-[7.5px] font-extrabold truncate ${meta.accent}`}>
                      {getSlotShortTitle(s)}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSlotPower(slotId)}
                  aria-pressed={s.power}
                  className={`px-1.5 py-0.5 rounded text-[6.5px] font-extrabold cursor-pointer shrink-0 ${
                    s.power ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {s.power ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-end justify-between gap-1.5 h-6">
                <div className="flex gap-0.5 h-full items-end shrink-0">
                  <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800">
                    <div
                      ref={(el) => {
                        meterRefs.current[slotId] = {
                          inEl: el,
                          outEl: meterRefs.current[slotId]?.outEl || null,
                        };
                      }}
                      className="w-full bg-emerald-400"
                      style={{ height: '12%' }}
                    />
                  </div>
                  <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end border border-slate-800">
                    <div
                      ref={(el) => {
                        meterRefs.current[slotId] = {
                          inEl: meterRefs.current[slotId]?.inEl || null,
                          outEl: el,
                        };
                      }}
                      className="w-full bg-sky-400"
                      style={{ height: '14%' }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSlot(slotId)}
                  className="text-right min-w-0 flex-1 flex flex-col items-end leading-tight cursor-pointer"
                >
                  <span className="text-[7px] font-mono-tech font-extrabold text-amber-300 truncate">
                    M{s.presetModeId ?? 1} · {metricStr}
                  </span>
                  <span className={`text-[6.5px] font-mono-tech truncate ${busLabel === 'TRÙNG' ? 'text-rose-300 font-bold' : 'text-slate-400'}`}>
                    {s.sendTap === 'PRE' ? 'PRE' : 'POST'} · {busLabel}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* 2. Quick Preset & Copy/Test Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#080c14] border border-slate-800 rounded px-2 py-1 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[7px] font-extrabold text-slate-400 uppercase mr-0.5">
            Preset nhanh:
          </span>
          {onApplyKaraokeVangPreset && (
            <button
              type="button"
              onClick={onApplyKaraokeVangPreset}
              title="Bật sẵn combo Vang Vintage + Hall + Ping-Pong Delay + Chorus cho hát karaoke"
              className="hw-btn active-green px-2 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap"
            >
              ✨ Vang Karaoke
            </button>
          )}
          {onApplyBoleroPreset && (
            <button
              type="button"
              onClick={onApplyBoleroPreset}
              title="Bật preset Bolero sâu mượt với đuôi vang dài ấm áp"
              className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-pink-300 whitespace-nowrap"
            >
              🌹 Bolero Sâu
            </button>
          )}
          {onApplyLivePreset && (
            <button
              type="button"
              onClick={onApplyLivePreset}
              title="Bật preset Live sạch gọn, rõ lời, ít ù nền"
              className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-sky-300 whitespace-nowrap"
            >
              🎤 Live Sạch
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCopiedFxSlot(extractFxSlotClipboard(slotObj))}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-cyan-300"
          >
            Copy FX{activeSlot}
          </button>
          <button
            type="button"
            disabled={!copiedFxSlot}
            onClick={() => {
              if (!copiedFxSlot) return;
              onUpdateSlot(activeSlot, {
                engine: copiedFxSlot.engine,
                p1: copiedFxSlot.p1,
                p2: copiedFxSlot.p2,
                p3: copiedFxSlot.p3,
                pluginParams: copiedFxSlot.pluginParams ? { ...copiedFxSlot.pluginParams } : undefined,
                echo: copiedFxSlot.echo ? { ...copiedFxSlot.echo } : undefined,
                presetModeId: copiedFxSlot.presetModeId,
                title: `${copiedFxSlot.engine.toUpperCase()} • FX${activeSlot}`,
                sub: copiedFxSlot.sub,
              });
            }}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-sky-300 ${
              !copiedFxSlot ? 'opacity-40 cursor-not-allowed' : ''
            }`}
          >
            Paste
          </button>
          {onTestFxPing && (
            <button
              type="button"
              onClick={() => onTestFxPing(activeSlot)}
              title={`Phát tiếng mẫu ngắn vào FX${activeSlot} để nghe thử độ vang`}
              className="hw-btn active-orange px-2 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap"
            >
              🔊 Thử Vang FX{activeSlot}
            </button>
          )}
        </div>
      </div>

      {/* 3. Live Send → FX → Return Panel */}
      <div className="bg-[#060b14] border border-sky-500/35 rounded-md p-1.5 flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[7.5px] font-extrabold text-sky-300 uppercase">
              Send → FX{activeSlot} → Return
            </span>
            <div className="flex items-center gap-1.5 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
              <div className="flex items-center gap-1">
                <span className="text-[6.5px] font-bold text-emerald-300">IN</span>
                <div className="w-12 h-2 bg-slate-950 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    ref={(el) => {
                      panelMeterRefs.current.inEl = el;
                    }}
                    className="h-full bg-gradient-to-r from-emerald-500 via-yellow-400 to-rose-500"
                    style={{ width: '6%' }}
                  />
                </div>
                <span
                  ref={(el) => {
                    panelMeterRefs.current.inPctEl = el;
                  }}
                  className="text-[6.5px] font-mono-tech text-emerald-200 w-6 text-right"
                >
                  6%
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[6.5px] font-bold text-sky-300">OUT</span>
                <div className="w-12 h-2 bg-slate-950 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    ref={(el) => {
                      panelMeterRefs.current.outEl = el;
                    }}
                    className="h-full bg-gradient-to-r from-sky-500 via-cyan-300 to-amber-300"
                    style={{ width: '6%' }}
                  />
                </div>
                <span
                  ref={(el) => {
                    panelMeterRefs.current.outPctEl = el;
                  }}
                  className="text-[6.5px] font-mono-tech text-sky-200 w-6 text-right"
                >
                  6%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-0.5 bg-black/50 border border-slate-800 rounded p-0.5">
              {(['POST', 'PRE'] as const).map((tap) => (
                <button
                  key={tap}
                  type="button"
                  onClick={() => onUpdateSlot(activeSlot, { sendTap: tap })}
                  aria-pressed={sendTap === tap}
                  className={`px-1.5 py-0.5 rounded text-[6.5px] font-extrabold cursor-pointer ${
                    sendTap === tap
                      ? tap === 'PRE'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tap}
                </button>
              ))}
            </div>

            {selInputCh && onUpdateChannelSend && (
              <div className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
                <span className="text-[7px] font-bold text-amber-300">
                  {selInputCh.code} ({selInputCh.name}):
                </span>
                <input
                  type="range"
                  aria-label={`Send ${selInputCh.code} sang FX${activeSlot}`}
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(selSendPct)}
                  onChange={(e) => onUpdateChannelSend(selInputCh.id, sendBusIdx, Number(e.target.value))}
                  className="w-20 h-1.5 accent-purple-400 cursor-pointer"
                />
                <span className="text-[7px] font-mono-tech font-bold text-purple-300 w-7 text-right">
                  {Math.round(selSendPct)}%
                </span>
                {[0, 50, 75].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => onUpdateChannelSend(selInputCh.id, sendBusIdx, pct)}
                    className="hw-btn px-1 py-0.2 rounded text-[6.5px] font-bold text-slate-300"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {fxRetCh && onChangeFxReturnFader && (
              <div className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
                <span className="text-[7px] font-bold text-emerald-300">RET FX{activeSlot}:</span>
                <input
                  type="range"
                  aria-label={`Return Fader FX${activeSlot}`}
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(fxRetCh.fader)}
                  onChange={(e) => onChangeFxReturnFader(fxRetCh.id, Number(e.target.value))}
                  className="w-20 h-1.5 accent-emerald-400 cursor-pointer"
                />
                <span className="text-[7px] font-mono-tech font-bold text-emerald-300 w-7 text-right">
                  {Math.round(fxRetCh.fader)}%
                </span>
                {onToggleFxReturnMute && (
                  <button
                    type="button"
                    onClick={() => onToggleFxReturnMute(fxRetCh.id)}
                    aria-pressed={fxRetCh.mute}
                    className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                      fxRetCh.mute ? 'active-red' : 'text-slate-300'
                    }`}
                  >
                    {fxRetCh.mute ? 'MUTED' : 'ON'}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
              <span className="text-[7px] font-bold text-cyan-300 whitespace-nowrap">Độ vang:</span>
              <input
                type="range"
                aria-label={`Độ vang Wet FX${activeSlot}`}
                min={0}
                max={100}
                step={1}
                value={Math.round(activeFamily === 'DELAY' ? echoState.levelPct : activeFamily === 'CHORUS' ? chrState.mix : revState.wet)}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (activeFamily === 'DELAY') updateSlotEcho(activeSlot, { levelPct: v });
                  else if (activeFamily === 'CHORUS') updateChorusParam(activeSlot, 'mix', v);
                  else updateReverbParam(activeSlot, 'wet', v);
                }}
                className="w-20 h-1.5 accent-cyan-400 cursor-pointer"
              />
              <span className="text-[7px] font-mono-tech font-bold text-cyan-200 w-7 text-right">
                {Math.round(activeFamily === 'DELAY' ? echoState.levelPct : activeFamily === 'CHORUS' ? chrState.mix : revState.wet)}%
              </span>
            </div>

            {onToggleSof && (
              <button
                type="button"
                onClick={() => onToggleSof(sendBusIdx)}
                aria-pressed={isSofActive}
                className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${
                  isSofActive ? 'active-orange' : 'text-sky-300'
                }`}
              >
                {isSofActive ? `SOF FX${activeSlot} ON` : `SOF FX${activeSlot}`}
              </button>
            )}
          </div>
        </div>

        {warnings.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {warnings.map((w) => (
              <div
                key={w.msg}
                className="flex items-center gap-1.5 bg-amber-950/50 border border-amber-500/50 rounded px-1.5 py-0.5 text-[6.5px] text-amber-200"
              >
                <span>⚠ {w.msg}</span>
                {w.actionLabel && w.onAction && (
                  <button
                    type="button"
                    onClick={w.onAction}
                    className="px-1.5 py-0.2 rounded bg-amber-500 text-slate-950 font-extrabold cursor-pointer hover:bg-amber-400"
                  >
                    {w.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {onUpdateChannelSend && (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[6.5px]">
              <div className="flex items-center gap-1">
                {(
                  [
                    ['QUICK', 'CH nhanh'],
                    ['CH16', 'CH 1–16'],
                    ['ACTIVE', `Đang gửi (${activeSendingChs.length})`],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSendListMode(id)}
                    aria-pressed={sendListMode === id}
                    className={`px-1.5 py-0.5 rounded font-bold cursor-pointer transition ${
                      sendListMode === id ? 'bg-purple-500/80 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    [8, 9, 10, 13].forEach((cid) => onUpdateChannelSend(cid, sendBusIdx, 50));
                  }}
                  className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-bold text-emerald-300"
                >
                  Gửi Vocal 50%
                </button>
                <button
                  type="button"
                  onClick={() => {
                    activeSendingChs.forEach((c) => onUpdateChannelSend(c.id, sendBusIdx, 0));
                  }}
                  className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-bold text-slate-300"
                >
                  Tắt hết Send
                </button>
              </div>
            </div>
            {visibleSendChs.length === 0 ? (
              <div className="text-[7px] text-slate-400 italic py-0.5 px-1">
                Chưa có kênh nào gửi sang FX{activeSlot}. Bấm “CH 1–16” hoặc “Gửi Vocal 50%”.
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-8 gap-1">
                {visibleSendChs.map((ch) => {
                  const val = Math.round(ch.sends?.[sendBusIdx] ?? (sendBusIdx === 0 ? ch.fxSend : 0));
                  const isZeroPost = sendTap === 'POST' && ch.fader < 2;
                  return (
                    <label
                      key={ch.id}
                      className={`rounded border px-1.5 py-0.5 flex flex-col gap-0.5 ${
                        ch.id === selectedChId
                          ? 'bg-purple-950/35 border-purple-400/60'
                          : ch.mute || isZeroPost
                            ? 'bg-rose-950/20 border-rose-500/35'
                            : 'bg-[#04070d] border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[6.5px]">
                        <span className="font-bold text-slate-200 truncate">
                          {ch.code} {ch.name}
                        </span>
                        <span
                          className={`font-mono-tech font-bold ml-1 ${
                            ch.mute ? 'text-rose-300' : val > 0 ? 'text-purple-300' : 'text-slate-500'
                          }`}
                        >
                          {ch.mute ? 'MUTE' : `${val}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={`Gửi ${ch.code} sang FX${activeSlot}`}
                        min={0}
                        max={100}
                        step={1}
                        value={val}
                        onChange={(e) => onUpdateChannelSend(ch.id, sendBusIdx, Number(e.target.value))}
                        className="w-full h-1 accent-purple-400 cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Bộ 9 Effect Cơ Bản (always visible for quick 1-click loading into FX1-FX4) */}
      <div className="bg-[#090d16] border border-slate-700/80 rounded-md p-1.5 flex flex-col gap-1 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[8px] font-extrabold text-amber-300 uppercase whitespace-nowrap">
              Bộ 9 Effect Cơ Bản → FX{activeSlot}
            </span>
            <span className="text-[7px] text-slate-300 truncate">
              Đang dùng: <strong className="text-white">M{activeMode.id} {activeMode.name}</strong> — {activeMode.desc}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 lg:grid-cols-9 gap-1">
          {AUTO_FX_9_MODES.map((m) => {
            const isSel = activeModeId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => applyModeToSlot(activeSlot, m)}
                aria-pressed={isSel}
                title={`${m.name} — ${m.desc}`}
                className={`rounded border text-left p-1 flex flex-col gap-0.5 transition cursor-pointer ${
                  isSel
                    ? 'bg-[#1f2736] ring-1 ring-amber-400 border-amber-400'
                    : 'bg-[#111621] border-slate-800 hover:border-slate-500'
                }`}
                style={{ borderTopWidth: '2.5px', borderTopColor: m.accentColor }}
              >
                <div className="flex items-center gap-1">
                  <span
                    className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[7px] font-extrabold text-white shrink-0"
                    style={{ backgroundColor: m.accentColor }}
                  >
                    {m.id}
                  </span>
                  <span className="text-[7px] font-extrabold text-white truncate leading-tight">
                    {m.name}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[6px]">
                  <span className="text-orange-300 font-mono-tech w-5">E{m.echoPct}</span>
                  <div className="flex-1 h-1 bg-[#090c11] rounded-full overflow-hidden">
                    <div className="h-full bg-orange-500" style={{ width: `${m.echoPct}%` }} />
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[6px]">
                  <span className="text-purple-300 font-mono-tech w-5">V{m.reverbPct}</span>
                  <div className="flex-1 h-1 bg-[#090c11] rounded-full overflow-hidden">
                    <div className="h-full bg-purple-500" style={{ width: `${m.reverbPct}%` }} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. Upgraded Editable Vang / Echo / Chorus Editor for Active Slot */}
      <div className={`rounded-md border p-2 flex flex-col gap-1.5 flex-1 min-h-0 ${famMeta.shell}`}>
        {/* Editor Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`text-[9px] font-extrabold uppercase tracking-wide ${famMeta.accent}`}>
              FX{activeSlot} · {getSlotShortTitle(slotObj)} · M{activeMode.id}
            </span>
            <span className="text-[7px] font-mono-tech text-slate-300 hidden sm:inline">
              Bus: {busAssignments[activeSlot]}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(['REVERB', 'DELAY', 'CHORUS'] as CoreFxFamily[]).map((fam) => (
              <button
                key={fam}
                type="button"
                onClick={() => switchSlotFamily(activeSlot, fam, getReverbFlavor(slotObj.engine))}
                aria-pressed={activeFamily === fam}
                className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${
                  activeFamily === fam ? 'active-blue' : 'text-slate-300'
                }`}
              >
                {FAMILY_META[fam].short}
              </button>
            ))}

            {activeFamily === 'REVERB' && (
              <div className="flex items-center gap-0.5 bg-black/45 border border-white/10 rounded p-0.5 ml-1">
                {(['VINTAGE', 'HALL', 'PLATE'] as ReverbFlavor[]).map((flv) => {
                  const isFlv = getReverbFlavor(slotObj.engine) === flv;
                  return (
                    <button
                      key={flv}
                      type="button"
                      onClick={() => switchSlotFamily(activeSlot, 'REVERB', flv)}
                      aria-pressed={isFlv}
                      className={`px-1.5 py-0.5 rounded text-[6.5px] font-extrabold cursor-pointer ${
                        isFlv ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {flv}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => applyModeToSlot(activeSlot, activeMode)}
              className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300"
            >
              Reset M{activeMode.id}
            </button>
            <button
              type="button"
              onClick={() => onToggleSlotPower(activeSlot)}
              aria-pressed={slotObj.power}
              className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${
                slotObj.power ? 'active-green' : 'text-slate-400'
              }`}
            >
              {slotObj.power ? 'ACTIVE' : 'BYPASS'}
            </button>
          </div>
        </div>

        {/* Visualizer + 6 Primary Knobs */}
        <div className="grid grid-cols-1 md:grid-cols-[190px_1fr] gap-2 items-center">
          <div className="bg-[#05080f] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[6.5px] font-mono-tech text-slate-400">
              <span>{famMeta.badge} ĐÁP TUYẾN VANG</span>
              <span className={famMeta.accent}>
                {activeFamily === 'REVERB'
                  ? `${revState.decay.toFixed(1)}s`
                  : activeFamily === 'DELAY'
                    ? `${echoState.delayMs}ms`
                    : `${chrState.speed.toFixed(1)}Hz`}
              </span>
            </div>
            <svg viewBox="0 0 180 56" className="w-full h-[54px] bg-[#04060b] rounded border border-slate-900" aria-hidden="true">
              <line x1="0" y1="28" x2="180" y2="28" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
              <line x1="60" y1="0" x2="60" y2="56" stroke="rgba(148,163,184,0.1)" strokeWidth="1" />
              <line x1="120" y1="0" x2="120" y2="56" stroke="rgba(148,163,184,0.1)" strokeWidth="1" />
              {activeFamily === 'DELAY' ? (
                curvePts.map((v, idx) => {
                  const x = 4 + (idx / curvePts.length) * 172;
                  const h = Math.max(2, v * 46);
                  return (
                    <rect
                      key={idx}
                      x={x}
                      y={52 - h}
                      width="3"
                      height={h}
                      rx="1"
                      fill={famMeta.stroke}
                      opacity={v > 0.08 ? 0.92 : 0.22}
                    />
                  );
                })
              ) : (
                <>
                  <polygon
                    points={`0,54 ${curvePts
                      .map((v, i) => `${(i / (curvePts.length - 1)) * 180},${52 - v * 46}`)
                      .join(' ')} 180,54`}
                    fill={famMeta.fill}
                  />
                  <polyline
                    fill="none"
                    stroke={famMeta.stroke}
                    strokeWidth="1.8"
                    points={curvePts
                      .map((v, i) => `${(i / (curvePts.length - 1)) * 180},${52 - v * 46}`)
                      .join(' ')}
                  />
                </>
              )}
            </svg>
          </div>

          {activeFamily === 'REVERB' ? (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 items-center">
              {[
                { key: 'decay', label: 'Đuôi vang', val: revState.decay, min: 0.4, max: 7.5, step: 0.1, def: 2.6, fmt: `${revState.decay.toFixed(1)}s`, color: 'green' as const },
                { key: 'preDelay', label: 'Pre-Delay', val: revState.preDelay, min: 0, max: 150, step: 1, def: 24, fmt: `${Math.round(revState.preDelay)}ms`, color: 'cyan' as const },
                { key: 'wet', label: 'Độ vang', val: revState.wet, min: 0, max: 100, step: 1, def: 76, fmt: `${revState.wet}%`, color: 'amber' as const },
                { key: 'size', label: 'Độ mở', val: revState.size, min: 0, max: 100, step: 1, def: 62, fmt: `${revState.size}%`, color: 'cyan' as const },
                { key: 'diffusion', label: 'Độ mịn', val: revState.diffusion, min: 20, max: 100, step: 1, def: 84, fmt: `${revState.diffusion}%`, color: 'green' as const },
                { key: 'modDepth', label: 'Shimmer', val: revState.modDepth, min: 0, max: 100, step: 1, def: 38, fmt: `${revState.modDepth}%`, color: 'amber' as const },
              ].map((k) => (
                <div key={k.key} className="flex flex-col items-center">
                  <RotaryKnob
                    label={k.label}
                    value={k.val}
                    min={k.min}
                    max={k.max}
                    step={k.step}
                    defVal={k.def}
                    size="md"
                    ringColor={k.color}
                    onChange={(v) => {
                      if (k.key === 'size') {
                        onUpdateSlot(activeSlot, (cur) => ({
                          pluginParams: { ...(cur.pluginParams || {}), earlyLate: v, size: v },
                        }));
                      } else {
                        updateReverbParam(activeSlot, k.key, v);
                      }
                    }}
                  />
                  <span className="text-[6.5px] font-extrabold text-slate-200 mt-0.5 whitespace-nowrap">
                    {k.label}
                  </span>
                  <span className="text-[7px] font-mono-tech font-bold text-emerald-300">
                    {k.fmt}
                  </span>
                </div>
              ))}
            </div>
          ) : activeFamily === 'DELAY' ? (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 items-center">
              {[
                { key: 'delayMs' as const, label: 'Thời gian', val: echoState.delayMs, min: 40, max: 1000, step: 5, def: 235, fmt: `${echoState.delayMs}ms`, color: 'cyan' as const },
                { key: 'repeatPct' as const, label: 'Độ lặp', val: echoState.repeatPct, min: 0, max: 90, step: 1, def: 58, fmt: `${echoState.repeatPct}%`, color: 'amber' as const },
                { key: 'levelPct' as const, label: 'Mức Echo', val: echoState.levelPct, min: 0, max: 100, step: 1, def: 86, fmt: `${echoState.levelPct}%`, color: 'amber' as const },
                { key: 'preDelayMs' as const, label: 'Pre-Delay', val: echoState.preDelayMs, min: 0, max: 120, step: 1, def: 14, fmt: `${echoState.preDelayMs}ms`, color: 'cyan' as const },
                { key: 'lpfHz' as const, label: 'Độ ấm LPF', val: echoState.lpfHz, min: 1500, max: 18000, step: 100, def: 10500, fmt: `${(echoState.lpfHz / 1000).toFixed(1)}kHz`, color: 'green' as const },
                { key: 'modDepthPct' as const, label: 'Tape Mod', val: echoState.modDepthPct, min: 0, max: 100, step: 1, def: 22, fmt: `${echoState.modDepthPct}%`, color: 'cyan' as const },
              ].map((k) => (
                <div key={k.key} className="flex flex-col items-center">
                  <RotaryKnob
                    label={k.label}
                    value={k.val}
                    min={k.min}
                    max={k.max}
                    step={k.step}
                    defVal={k.def}
                    size="md"
                    ringColor={k.color}
                    onChange={(v) => updateSlotEcho(activeSlot, { [k.key]: v })}
                  />
                  <span className="text-[6.5px] font-extrabold text-slate-200 mt-0.5 whitespace-nowrap">
                    {k.label}
                  </span>
                  <span className="text-[7px] font-mono-tech font-bold text-amber-300">
                    {k.fmt}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 items-center">
              {[
                { key: 'speed', label: 'Tốc độ', val: chrState.speed, min: 0.05, max: 5.5, step: 0.05, def: 0.8, fmt: `${chrState.speed.toFixed(2)}Hz`, color: 'cyan' as const },
                { key: 'depth', label: 'Độ sâu', val: chrState.depth, min: 0, max: 100, step: 1, def: 62, fmt: `${chrState.depth}%`, color: 'amber' as const },
                { key: 'preDelay', label: 'Độ rộng', val: chrState.preDelay, min: 2, max: 40, step: 1, def: 15, fmt: `${chrState.preDelay}ms`, color: 'cyan' as const },
                { key: 'phase', label: 'Stereo', val: chrState.phase, min: 0, max: 180, step: 5, def: 120, fmt: `${chrState.phase}°`, color: 'green' as const },
                { key: 'loCut', label: 'Chống ù', val: chrState.loCut, min: 20, max: 600, step: 5, def: 95, fmt: `${chrState.loCut}Hz`, color: 'green' as const },
                { key: 'mix', label: 'Độ trộn', val: chrState.mix, min: 0, max: 100, step: 1, def: 70, fmt: `${chrState.mix}%`, color: 'amber' as const },
              ].map((k) => (
                <div key={k.key} className="flex flex-col items-center">
                  <RotaryKnob
                    label={k.label}
                    value={k.val}
                    min={k.min}
                    max={k.max}
                    step={k.step}
                    defVal={k.def}
                    size="md"
                    ringColor={k.color}
                    onChange={(v) => updateChorusParam(activeSlot, k.key, v)}
                  />
                  <span className="text-[6.5px] font-extrabold text-slate-200 mt-0.5 whitespace-nowrap">
                    {k.label}
                  </span>
                  <span className="text-[7px] font-mono-tech font-bold text-sky-300">
                    {k.fmt}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Fine-Tune Slider Deck */}
        {activeFamily === 'REVERB' && (
          <div className="bg-black/35 border border-emerald-500/25 rounded p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {[
              { key: 'decay', label: 'Thời gian vang (Decay)', min: 0.4, max: 7.5, step: 0.1, val: revState.decay, fmt: `${revState.decay.toFixed(1)}s`, accent: 'accent-emerald-400 text-emerald-300' },
              { key: 'preDelay', label: 'Pre-Delay (Tách lời)', min: 0, max: 150, step: 1, val: revState.preDelay, fmt: `${Math.round(revState.preDelay)}ms`, accent: 'accent-cyan-400 text-cyan-300' },
              { key: 'wet', label: 'Độ vang (Wet Mix)', min: 0, max: 100, step: 1, val: revState.wet, fmt: `${revState.wet}%`, accent: 'accent-amber-400 text-amber-300' },
              { key: 'size', label: 'Độ mở không gian (Size)', min: 0, max: 100, step: 1, val: revState.size, fmt: `${revState.size}%`, accent: 'accent-sky-400 text-sky-300' },
              { key: 'diffusion', label: 'Độ mịn đuôi (Diffusion)', min: 20, max: 100, step: 1, val: revState.diffusion, fmt: `${revState.diffusion}%`, accent: 'accent-teal-400 text-teal-300' },
              { key: 'loCut', label: 'Chống ù (Lo-Cut HPF)', min: 20, max: 500, step: 5, val: revState.loCut, fmt: `${revState.loCut}Hz`, accent: 'accent-lime-400 text-lime-300' },
              { key: 'hiCut', label: 'Sáng / Ấm (Hi-Cut LPF)', min: 1500, max: 18000, step: 100, val: revState.hiCut, fmt: `${(revState.hiCut / 1000).toFixed(1)}kHz`, accent: 'accent-purple-400 text-purple-300' },
              { key: 'modDepth', label: 'Độ bay (Shimmer Mod)', min: 0, max: 100, step: 1, val: revState.modDepth, fmt: `${revState.modDepth}%`, accent: 'accent-indigo-400 text-indigo-300' },
            ].map((s) => (
              <label key={s.key} className="bg-[#060a10] border border-slate-800 rounded px-1.5 py-1 flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[6.5px]">
                  <span className="font-bold text-slate-300 truncate">{s.label}</span>
                  <span className={`font-mono-tech font-extrabold ml-1 ${s.accent.split(' ')[1]}`}>{s.fmt}</span>
                </div>
                <input
                  type="range"
                  aria-label={`${s.label} FX${activeSlot}`}
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.val}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (s.key === 'size') {
                      onUpdateSlot(activeSlot, (cur) => ({
                        pluginParams: { ...(cur.pluginParams || {}), earlyLate: v, size: v },
                      }));
                    } else {
                      updateReverbParam(activeSlot, s.key, v);
                    }
                  }}
                  className={`w-full h-1.5 cursor-pointer ${s.accent.split(' ')[0]}`}
                />
              </label>
            ))}
          </div>
        )}

        {activeFamily === 'DELAY' && (
          <div className="bg-black/35 border border-amber-500/30 rounded p-1.5 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex flex-wrap items-center gap-1">
                {(['STEREO', 'PING_PONG', 'MOD_TAPE'] as const).map((md) => (
                  <button
                    key={md}
                    type="button"
                    onClick={() => updateSlotEcho(activeSlot, { mode: md })}
                    aria-pressed={echoState.mode === md}
                    className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                      echoState.mode === md ? 'active-orange' : ''
                    }`}
                  >
                    {md === 'PING_PONG' ? 'PING-PONG' : md === 'MOD_TAPE' ? 'MOD TAPE' : 'STEREO'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const nextSync = !echoState.bpmSync;
                    const div = echoState.bpmDivision ?? '1/8d';
                    updateSlotEcho(
                      activeSlot,
                      nextSync
                        ? { bpmSync: true, bpmDivision: div, delayMs: computeDelayMsFromBpm(bpm, div) }
                        : { bpmSync: false },
                    );
                  }}
                  aria-pressed={echoState.bpmSync}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                    echoState.bpmSync ? 'active-blue' : ''
                  }`}
                >
                  BPM SYNC ({Math.round(bpm)})
                </button>
                {(
                  [
                    ['1/4', '1/4'],
                    ['1/8d', '1/8D'],
                    ['1/8', '1/8'],
                    ['1/16', '1/16'],
                  ] as [EchoBpmDivision, string][]
                ).map(([div, lbl]) => {
                  const isActiveDiv = echoState.bpmSync && (echoState.bpmDivision ?? '1/8d') === div;
                  return (
                    <button
                      key={div}
                      type="button"
                      onClick={() =>
                        updateSlotEcho(activeSlot, {
                          bpmSync: true,
                          bpmDivision: div,
                          delayMs: computeDelayMsFromBpm(bpm, div),
                        })
                      }
                      aria-pressed={isActiveDiv}
                      className={`hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold ${
                        isActiveDiv ? 'active-blue' : 'text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(
                [
                  { key: 'levelPct', label: 'Echo Level', min: 0, max: 100, step: 1, val: echoState.levelPct, fmt: `${echoState.levelPct}%`, cls: 'text-orange-300' },
                  { key: 'directPct', label: 'Direct Level', min: 0, max: 100, step: 1, val: echoState.directPct, fmt: `${echoState.directPct}%`, cls: 'text-emerald-300' },
                  { key: 'delayMs', label: 'Echo Delay', min: 40, max: 1000, step: 5, val: echoState.delayMs, fmt: `${echoState.delayMs}ms`, cls: 'text-sky-300' },
                  { key: 'repeatPct', label: 'Repeat (FB)', min: 0, max: 90, step: 1, val: echoState.repeatPct, fmt: `${echoState.repeatPct}%`, cls: 'text-amber-300' },
                  { key: 'preDelayMs', label: 'Pre-Delay', min: 0, max: 120, step: 1, val: echoState.preDelayMs, fmt: `${echoState.preDelayMs}ms`, cls: 'text-cyan-300' },
                  { key: 'rChDelayOffsetPct', label: 'R CH Delay', min: -30, max: 50, step: 1, val: echoState.rChDelayOffsetPct, fmt: `${echoState.rChDelayOffsetPct > 0 ? '+' : ''}${echoState.rChDelayOffsetPct}%`, cls: 'text-purple-300' },
                  { key: 'rChPreDelayPct', label: 'R CH Pre-Dly', min: 0, max: 50, step: 1, val: echoState.rChPreDelayPct, fmt: `${echoState.rChPreDelayPct}%`, cls: 'text-pink-300' },
                  { key: 'hpfHz', label: 'Echo HPF', min: 20, max: 800, step: 5, val: echoState.hpfHz, fmt: `${echoState.hpfHz}Hz`, cls: 'text-lime-300' },
                  { key: 'lpfHz', label: 'Echo LPF', min: 1500, max: 18000, step: 100, val: echoState.lpfHz, fmt: `${(echoState.lpfHz / 1000).toFixed(1)}kHz`, cls: 'text-teal-300' },
                  { key: 'modDepthPct', label: 'Tape Mod', min: 0, max: 100, step: 1, val: echoState.modDepthPct, fmt: `${echoState.modDepthPct}%`, cls: 'text-indigo-300' },
                ] as { key: keyof EchoParams; label: string; min: number; max: number; step: number; val: number; fmt: string; cls: string }[]
              ).map((f) => (
                <label key={f.key} className="bg-[#060910] border border-slate-800 rounded px-1.5 py-1 flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[6.5px]">
                    <span className="font-bold text-slate-300">{f.label}</span>
                    <span className={`font-mono-tech font-extrabold ${f.cls}`}>{f.fmt}</span>
                  </div>
                  <input
                    type="range"
                    aria-label={`${f.label} FX${activeSlot}`}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    value={f.val}
                    onChange={(e) => updateSlotEcho(activeSlot, { [f.key]: Number(e.target.value) })}
                    className="w-full h-1.5 accent-orange-400 cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {activeFamily === 'CHORUS' && (
          <div className="bg-black/35 border border-sky-500/25 rounded p-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {[
              { key: 'speed', label: 'Tốc độ dao động (Rate)', min: 0.05, max: 5.5, step: 0.05, val: chrState.speed, fmt: `${chrState.speed.toFixed(2)}Hz` },
              { key: 'depth', label: 'Độ sâu bè đôi (Depth)', min: 0, max: 100, step: 1, val: chrState.depth, fmt: `${chrState.depth}%` },
              { key: 'preDelay', label: 'Độ tách Stereo (Delay)', min: 2, max: 40, step: 1, val: chrState.preDelay, fmt: `${chrState.preDelay}ms` },
              { key: 'phase', label: 'Pha Stereo L/R', min: 0, max: 180, step: 5, val: chrState.phase, fmt: `${chrState.phase}°` },
              { key: 'loCut', label: 'Chống ù (Lo-Cut HPF)', min: 20, max: 600, step: 5, val: chrState.loCut, fmt: `${chrState.loCut}Hz` },
              { key: 'mix', label: 'Mức trộn (Wet Mix)', min: 0, max: 100, step: 1, val: chrState.mix, fmt: `${chrState.mix}%` },
            ].map((s) => (
              <label key={s.key} className="bg-[#060a10] border border-slate-800 rounded px-1.5 py-1 flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[6.5px]">
                  <span className="font-bold text-slate-300 truncate">{s.label}</span>
                  <span className="font-mono-tech font-extrabold text-sky-300">{s.fmt}</span>
                </div>
                <input
                  type="range"
                  aria-label={`${s.label} FX${activeSlot}`}
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.val}
                  onChange={(e) => updateChorusParam(activeSlot, s.key, Number(e.target.value))}
                  className="w-full h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
