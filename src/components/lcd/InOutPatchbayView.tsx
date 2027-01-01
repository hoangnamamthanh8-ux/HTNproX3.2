import React, { useEffect, useRef, useState } from 'react';
import {
  CHANNEL_INPUT_SOURCES,
  INOUT_EDGES,
  INOUT_NODES,
  MASTER_CH_ID,
} from '../../data/consolePresets';
import {
  InOutNodeDef,
  MatrixBusId,
  MatrixMr32State,
  MatrixOutputBus,
  MixerChannel,
  MultiOutputRoute,
  ScannedOutputDevice,
} from '../../types/mixer';
import { audioEngine } from '../../audio/audioEngine';
import {
  computeStereoPeakRmsAndCorrelation,
  computeWaveformPeakRms,
  faderToDbLabel,
  INOUT_PATCH_EVENT,
  INOUT_PATCH_STORAGE_KEY,
  parseInOutPatchState,
  serializeInOutPatchState,
} from '../../utils/dspMath';
import { MeterTickPayload } from './MetersHomeView';
import { SignalFlowLinkDiagram } from './SignalFlowLinkDiagram';

interface InOutPatchbayViewProps {
  channels?: MixerChannel[];
  selectedChId?: number;
  usbAudioActive?: boolean;
  muteGroups: boolean[];
  matrixMr32?: MatrixMr32State;
  outputDevices?: ScannedOutputDevice[];
  multiOutputRoutes?: MultiOutputRoute[];
  onToggleMuteGroup: (idx: number) => void;
  onAllMuteToggle: () => void;
  onClearSolo: () => void;
  onSelectChannel?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onUpdateMatrixBus?: (
    busId: MatrixBusId,
    updater: (bus: MatrixOutputBus) => Partial<MatrixOutputBus>,
  ) => void;
  onOpenEffectsSlot?: (slotId: 1 | 2 | 3 | 4) => void;
  onOpenConnect?: () => void;
  onNavigatePage?: (page: 'HOME' | 'AUTOFBE' | 'EFFECTS' | 'MATRIX' | 'CONNECT' | 'SETUP') => void;
  registerTick?: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

type WaveKind =
  | 'ch_pre'
  | 'ch_post'
  | 'mon1'
  | 'mon2'
  | 'iem1'
  | 'master_l'
  | 'master_r'
  | 'master'
  | 'matrix';

interface WaveRef {
  kind: WaveKind;
  id: number;
}

interface WirePath {
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dx: number;
  d: string;
  label?: string;
  lx: number;
  ly: number;
  isSc: boolean;
  isHl: boolean;
  waveRef: WaveRef;
  baseColor: string;
  isMuted: boolean;
}

interface OutputPortMeta {
  portId: string;
  num: number;
  label: string;
  kind: 'master_l' | 'master_r' | 'ch' | 'matrix' | 'spare';
  chId?: number;
  matrixId?: MatrixBusId;
  waveRef: WaveRef;
}

const DEFAULT_INPUTS = () =>
  new Set([...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r']);
const DEFAULT_OUTPUTS = () =>
  new Set(['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16']);

const INPUT_TO_CH_ID: Record<string, number> = {
  'in-1': 2,
  'in-2': 3,
  'in-3': 4,
  'in-4': 5,
  'in-5': 6,
  'in-6': 7,
  'in-7': 8,
  'in-8': 9,
  'in-9': 1,
  'in-10': 11,
  'in-11': 12,
  'in-12': 10,
  'in-13': 13,
  'in-14': 14,
  'in-15': 15,
  'in-16': 16,
  'in-17': 17,
  'in-18': 18,
  'pb-l': 11,
  'pb-r': 12,
};

const OUTPUT_PORT_METAS: OutputPortMeta[] = [
  { portId: 'out-1', num: 1, label: 'MAIN L', kind: 'master_l', chId: MASTER_CH_ID, waveRef: { kind: 'master_l', id: MASTER_CH_ID } },
  { portId: 'out-2', num: 2, label: 'MAIN R', kind: 'master_r', chId: MASTER_CH_ID, waveRef: { kind: 'master_r', id: MASTER_CH_ID } },
  { portId: 'out-3', num: 3, label: 'MON 1', kind: 'ch', chId: 45, waveRef: { kind: 'mon1', id: 45 } },
  { portId: 'out-4', num: 4, label: 'MON 2', kind: 'ch', chId: 46, waveRef: { kind: 'mon2', id: 46 } },
  { portId: 'out-5', num: 5, label: 'IEM 1', kind: 'ch', chId: 47, waveRef: { kind: 'iem1', id: 47 } },
  { portId: 'out-6', num: 6, label: 'MTX 1', kind: 'matrix', matrixId: 1, waveRef: { kind: 'matrix', id: 1 } },
  { portId: 'out-7', num: 7, label: 'MTX 2', kind: 'matrix', matrixId: 2, waveRef: { kind: 'matrix', id: 2 } },
  { portId: 'out-8', num: 8, label: 'MTX 3', kind: 'matrix', matrixId: 3, waveRef: { kind: 'matrix', id: 3 } },
  { portId: 'out-9', num: 9, label: 'MTX 4', kind: 'matrix', matrixId: 4, waveRef: { kind: 'matrix', id: 4 } },
  { portId: 'out-10', num: 10, label: 'MTX 5', kind: 'matrix', matrixId: 5, waveRef: { kind: 'matrix', id: 5 } },
  { portId: 'out-11', num: 11, label: 'MTX 6', kind: 'matrix', matrixId: 6, waveRef: { kind: 'matrix', id: 6 } },
  { portId: 'out-12', num: 12, label: 'AUX 4', kind: 'ch', chId: 48, waveRef: { kind: 'ch_post', id: 48 } },
  { portId: 'out-13', num: 13, label: 'AUX 5', kind: 'ch', chId: 49, waveRef: { kind: 'ch_post', id: 49 } },
  { portId: 'out-14', num: 14, label: 'AUX 6', kind: 'ch', chId: 50, waveRef: { kind: 'ch_post', id: 50 } },
  { portId: 'out-15', num: 15, label: 'IEM L', kind: 'ch', chId: 47, waveRef: { kind: 'iem1', id: 47 } },
  { portId: 'out-16', num: 16, label: 'IEM R', kind: 'ch', chId: 48, waveRef: { kind: 'iem1', id: 48 } },
  { portId: 'out-17', num: 17, label: 'BUS 1', kind: 'ch', chId: 37, waveRef: { kind: 'ch_post', id: 37 } },
  { portId: 'out-18', num: 18, label: 'BUS 2', kind: 'ch', chId: 38, waveRef: { kind: 'ch_post', id: 38 } },
];

const OUTPUT_META_BY_ID = new Map(OUTPUT_PORT_METAS.map((m) => [m.portId, m]));

function resolveNodeWaveSource(nodeId: string, toId?: string): WaveRef {
  if (nodeId in INPUT_TO_CH_ID) {
    return { kind: 'ch_pre', id: INPUT_TO_CH_ID[nodeId] };
  }
  if (nodeId === 'r20') {
    if (toId === 'out-2') return { kind: 'master_r', id: MASTER_CH_ID };
    return { kind: 'master_l', id: MASTER_CH_ID };
  }
  if (nodeId === 'r22') return { kind: 'mon1', id: 45 };
  if (nodeId === 'r23') return { kind: 'mon2', id: 46 };
  if (nodeId === 'r24') return { kind: 'iem1', id: 47 };
  if (nodeId === 'r26') return { kind: 'iem1', id: 47 };
  if (nodeId === 'r16') return { kind: 'ch_post', id: 37 };
  if (nodeId === 'r17') return { kind: 'ch_post', id: 39 };
  if (nodeId === 'r18') return { kind: 'ch_post', id: 41 };
  if (nodeId === 'r19') return { kind: 'ch_post', id: 37 };
  if (nodeId === 'r21') return { kind: 'ch_post', id: 11 };
  if (nodeId === 'r25') return { kind: 'ch_post', id: 13 };
  const m = /^r(\d+)$/.exec(nodeId);
  if (m) {
    const chId = Number(m[1]);
    if (chId >= 1 && chId <= 15) return { kind: 'ch_post', id: chId };
  }
  return { kind: 'master', id: MASTER_CH_ID };
}

function cubicPoint(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  t: number,
) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const x = mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x;
  const y = mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y;
  const tx = 3 * mt2 * (p1x - p0x) + 6 * mt * t * (p2x - p1x) + 3 * t2 * (p3x - p2x);
  const ty = 3 * mt2 * (p1y - p0y) + 6 * mt * t * (p2y - p1y) + 3 * t2 * (p3y - p2y);
  const len = Math.hypot(tx, ty) || 1;
  return { x, y, nx: -ty / len, ny: tx / len };
}

export const InOutPatchbayView: React.FC<InOutPatchbayViewProps> = ({
  channels = [],
  selectedChId = 1,
  usbAudioActive = false,
  muteGroups,
  matrixMr32,
  outputDevices,
  multiOutputRoutes,
  onToggleMuteGroup,
  onAllMuteToggle,
  onClearSolo,
  onSelectChannel,
  onUpdateChannel,
  onUpdateMatrixBus,
  onOpenEffectsSlot,
  onOpenConnect,
  onNavigatePage,
  registerTick,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const wireWaveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const stageMeterRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const portMeterRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const portWaveCanvasRefs = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const scopeInCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeOutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inPeakRef = useRef<HTMLSpanElement | null>(null);
  const inRmsRef = useRef<HTMLSpanElement | null>(null);
  const outPeakRef = useRef<HTMLSpanElement | null>(null);
  const outCorrRef = useRef<HTMLSpanElement | null>(null);
  const inPostTimeBufRef = useRef<Float32Array<ArrayBuffer>>(
    new Float32Array(new ArrayBuffer(1024 * 4)),
  );
  const linkBufPoolRef = useRef<Map<string, Float32Array<ArrayBuffer>>>(new Map());
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);
  const wiresRef = useRef<WirePath[]>([]);

  const initialPatch = useRef(
    (() => {
      const defaults = {
        activeInputs: Array.from(DEFAULT_INPUTS()),
        activeOutputs: Array.from(DEFAULT_OUTPUTS()),
        viewMode: 'patchbay' as const,
      };
      try {
        return parseInOutPatchState(localStorage.getItem(INOUT_PATCH_STORAGE_KEY), defaults);
      } catch {
        return defaults;
      }
    })(),
  ).current;

  const [viewMode, setViewMode] = useState<'patchbay' | 'ports'>(initialPatch.viewMode);
  const [showLinkFlow, setShowLinkFlow] = useState<boolean>(true);
  const signalFlowTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const [activeInputs, setActiveInputs] = useState<Set<string>>(() => new Set(initialPatch.activeInputs));
  const [activeOutputs, setActiveOutputs] = useState<Set<string>>(() => new Set(initialPatch.activeOutputs));
  const [selectedNodeId, setSelectedNodeId] = useState<string>('r13');
  const [wires, setWires] = useState<WirePath[]>([]);
  const [scopeTap, setScopeTap] = useState<'post' | 'pre'>('post');
  const [waveScale, setWaveScale] = useState<1 | 2 | 4>(2);
  const [portFilter, setPortFilter] = useState<'all' | 'on' | 'muted'>('all');
  const [portQuery, setPortQuery] = useState<string>('');

  useEffect(() => {
    try {
      localStorage.setItem(
        INOUT_PATCH_STORAGE_KEY,
        serializeInOutPatchState({
          activeInputs: Array.from(activeInputs),
          activeOutputs: Array.from(activeOutputs),
          viewMode,
        }),
      );
    } catch {
      // ignore
    }
  }, [activeInputs, activeOutputs, viewMode]);

  useEffect(() => {
    const handleImport = () => {
      const defaults = {
        activeInputs: Array.from(DEFAULT_INPUTS()),
        activeOutputs: Array.from(DEFAULT_OUTPUTS()),
        viewMode: 'patchbay' as const,
      };
      try {
        const next = parseInOutPatchState(localStorage.getItem(INOUT_PATCH_STORAGE_KEY), defaults);
        setActiveInputs(new Set(next.activeInputs));
        setActiveOutputs(new Set(next.activeOutputs));
        setViewMode(next.viewMode);
      } catch {
        // ignore
      }
    };
    window.addEventListener(INOUT_PATCH_EVENT, handleImport);
    return () => window.removeEventListener(INOUT_PATCH_EVENT, handleImport);
  }, []);

  const activeChannel =
    channels.find((c) => c.id === selectedChId) ||
    channels[0] ||
    null;

  const selectedOutputMeta = OUTPUT_META_BY_ID.get(selectedNodeId) || null;
  const selectedMatrixBus =
    selectedOutputMeta?.kind === 'matrix' && selectedOutputMeta.matrixId
      ? matrixMr32?.buses[selectedOutputMeta.matrixId] || null
      : null;

  const resolveStageChannel = (nodeId: string): MixerChannel | undefined => {
    if (nodeId in INPUT_TO_CH_ID) {
      return channels.find((c) => c.id === INPUT_TO_CH_ID[nodeId]);
    }
    const outMeta = OUTPUT_META_BY_ID.get(nodeId);
    if (outMeta?.chId) return channels.find((c) => c.id === outMeta.chId);
    if (nodeId === 'r21') return channels.find((c) => c.id === 11);
    if (nodeId === 'r25') return channels.find((c) => c.id === 13);
    const m = /^r(\d+)$/.exec(nodeId);
    if (!m) return undefined;
    const num = Number(m[1]);
    if (num >= 1 && num <= 15) return channels.find((c) => c.id === num);
    return undefined;
  };

  const stateRef = useRef({
    selectedChId,
    scopeTap,
    waveScale,
    viewMode,
    activeChannelCode: activeChannel?.code || 'CH01',
    activeChannelMuted: Boolean(activeChannel?.mute),
  });
  stateRef.current = {
    selectedChId,
    scopeTap,
    waveScale,
    viewMode,
    activeChannelCode: activeChannel?.code || 'CH01',
    activeChannelMuted: Boolean(activeChannel?.mute),
  };

  const getCachedBuf = (key: string): Float32Array<ArrayBuffer> => {
    let buf = linkBufPoolRef.current.get(key);
    if (!buf) {
      buf = new Float32Array(new ArrayBuffer(1024 * 4));
      linkBufPoolRef.current.set(key, buf);
    }
    return buf;
  };

  const getCvsDims = (cvs: HTMLCanvasElement) => {
    const cached = cvsSizeMapRef.current.get(cvs);
    if (cached && cached.w >= 10 && cached.h >= 10) return cached;
    const rect = cvs.getBoundingClientRect();
    const dims = { w: rect.width, h: rect.height };
    if (dims.w >= 10 && dims.h >= 10) cvsSizeMapRef.current.set(cvs, dims);
    return dims;
  };

  const findTriggerOffset = (buf: Float32Array, len: number): number => {
    const limit = Math.min(len >> 1, 320);
    for (let i = 1; i < limit; i++) {
      if (buf[i - 1] < 0 && buf[i] >= 0) return i;
    }
    return 0;
  };

  const drawScopeCanvas = (
    cvs: HTMLCanvasElement | null,
    primary: Float32Array | null,
    secondary: Float32Array | null,
    primaryCol: string,
    secondaryCol: string,
    scale: number,
    isRunning: boolean,
    standbyText: string,
  ) => {
    if (!cvs) return;
    const { w: cw, h: ch } = getCvsDims(cvs);
    if (cw < 10 || ch < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(ch * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#04070c';
    ctx.fillRect(0, 0, cw, ch);

    const midY = ch / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cw, midY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    [ch * 0.25, ch * 0.75].forEach((gy) => {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(cw, gy);
      ctx.stroke();
    });

    for (let gx = 1; gx < 8; gx++) {
      const x = (gx / 8) * cw;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch);
      ctx.stroke();
    }

    if (!isRunning || !primary || primary.length < 16) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(cw, midY);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      ctx.font = '700 7px monospace';
      ctx.fillText(standbyText, 6, ch - 5);
      return;
    }

    const drawTrace = (buf: Float32Array, col: string, fillAlpha: number) => {
      const trig = findTriggerOffset(buf, buf.length);
      const span = Math.min(512, buf.length - trig);
      if (span < 16) return;
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= cw; px += 1.5) {
        const idx = trig + Math.min(span - 1, Math.floor((px / cw) * span));
        const s = Math.max(-1, Math.min(1, buf[idx] * scale));
        const y = midY - s * (ch * 0.44);
        if (px === 0) ctx.moveTo(px, y);
        else ctx.lineTo(px, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.45;
      ctx.stroke();

      if (fillAlpha > 0) {
        ctx.lineTo(cw, midY);
        ctx.lineTo(0, midY);
        ctx.closePath();
        ctx.globalAlpha = fillAlpha;
        ctx.fillStyle = col;
        ctx.fill();
      }
      ctx.restore();
    };

    if (secondary && secondary.length >= 16) {
      drawTrace(secondary, secondaryCol, 0.08);
    }
    drawTrace(primary, primaryCol, 0.14);
  };

  /**
   * Draws real live time-domain audio waveforms directly along every visible Bezier link cable.
   */
  const drawWireWaveforms = (frameCache: Map<string, { buf: Float32Array; rms: number }>) => {
    const cvs = wireWaveCanvasRef.current;
    const wrap = wrapRef.current;
    if (!cvs || !wrap) return;
    const { w: cw, h: ch } = getCvsDims(cvs);
    if (cw < 20 || ch < 20) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(ch * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const running = audioEngine.isAudioRunning;
    const scale = stateRef.current.waveScale;
    const currentWires = wiresRef.current;
    const sampleSteps = 34;

    for (let i = 0; i < currentWires.length; i++) {
      const wire = currentWires[i];
      const key = `${wire.waveRef.kind}:${wire.waveRef.id}`;
      let entry = frameCache.get(key);
      if (entry === undefined && running) {
        const buf = getCachedBuf(key);
        const ok = audioEngine.readNodeWaveform(wire.waveRef.kind, wire.waveRef.id, buf);
        if (ok) {
          let sumSq = 0;
          for (let j = 0; j < 256; j++) sumSq += buf[j] * buf[j];
          entry = { buf, rms: Math.sqrt(sumSq / 256) };
          frameCache.set(key, entry);
        }
      }

      const rms = entry?.rms ?? 0;
      const hasSignal = running && entry && !wire.isMuted && rms > 0.002;
      if (!hasSignal) continue;

      const amp = Math.min(wire.isHl ? 11 : 7.5, Math.max(1.8, rms * 18 * scale));
      const p1x = wire.x1 + wire.dx;
      const p2x = wire.x2 - wire.dx;

      ctx.save();
      ctx.beginPath();
      const buf = entry.buf;
      const span = Math.min(384, buf.length);
      for (let s = 0; s <= sampleSteps; s++) {
        const t = s / sampleSteps;
        const pt = cubicPoint(wire.x1, wire.y1, p1x, wire.y1, p2x, wire.y2, wire.x2, wire.y2, t);
        const env = Math.sin(t * Math.PI); // taper smoothly at connectors
        const idx = Math.min(span - 1, Math.floor(t * span));
        const val = Math.max(-1, Math.min(1, buf[idx] * scale * 2.2));
        const ox = pt.x + pt.nx * val * amp * env;
        const oy = pt.y + pt.ny * val * amp * env;
        if (s === 0) ctx.moveTo(ox, oy);
        else ctx.lineTo(ox, oy);
      }
      ctx.strokeStyle = wire.isHl ? '#fef08a' : wire.baseColor;
      ctx.lineWidth = wire.isHl ? 1.85 : 1.35;
      ctx.globalAlpha = wire.isHl ? 0.98 : 0.88;
      ctx.shadowColor = wire.isHl ? '#facc15' : wire.baseColor;
      ctx.shadowBlur = wire.isHl ? 5 : 3;
      ctx.stroke();
      ctx.restore();
    }
  };

  /**
   * Draws real live mini-oscilloscope traces inside individual port rows when in CỔNG IN/OUT view.
   */
  const drawMiniPortWaveforms = (frameCache: Map<string, { buf: Float32Array; rms: number }>) => {
    const running = audioEngine.isAudioRunning;
    const scale = stateRef.current.waveScale;

    portWaveCanvasRefs.current.forEach((cvs, portId) => {
      const { w: cw, h: ch } = getCvsDims(cvs);
      if (cw < 16 || ch < 10) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.floor(cw * dpr);
      const h = Math.floor(ch * dpr);
      if (cvs.width !== w || cvs.height !== h) {
        cvs.width = w;
        cvs.height = h;
      }
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#04080f';
      ctx.fillRect(0, 0, cw, ch);

      const midY = ch / 2;
      ctx.strokeStyle = 'rgba(148,163,184,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(cw, midY);
      ctx.stroke();

      const outMeta = OUTPUT_META_BY_ID.get(portId);
      const waveRef: WaveRef = outMeta
        ? outMeta.waveRef
        : resolveNodeWaveSource(portId);
      const isOut = Boolean(outMeta);
      const color = isOut ? (portId === 'out-2' ? '#fb923c' : '#38bdf8') : '#2dd4bf';

      const key = `${waveRef.kind}:${waveRef.id}`;
      let entry = frameCache.get(key);
      if (entry === undefined && running) {
        const buf = getCachedBuf(key);
        if (audioEngine.readNodeWaveform(waveRef.kind, waveRef.id, buf)) {
          let sumSq = 0;
          for (let j = 0; j < 256; j++) sumSq += buf[j] * buf[j];
          entry = { buf, rms: Math.sqrt(sumSq / 256) };
          frameCache.set(key, entry);
        }
      }

      if (!running || !entry || entry.rms < 0.0008) {
        ctx.strokeStyle = isOut ? 'rgba(56,189,248,0.28)' : 'rgba(45,212,191,0.28)';
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(cw, midY);
        ctx.stroke();
        return;
      }

      const buf = entry.buf;
      const trig = findTriggerOffset(buf, buf.length);
      const span = Math.min(384, buf.length - trig);
      if (span < 16) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let px = 0; px <= cw; px += 2) {
        const idx = trig + Math.min(span - 1, Math.floor((px / cw) * span));
        const s = Math.max(-1, Math.min(1, buf[idx] * scale * 1.4));
        const y = midY - s * (ch * 0.42);
        if (px === 0) ctx.moveTo(px, y);
        else ctx.lineTo(px, y);
      }
      ctx.stroke();
    });
  };

  const drawLiveWaveforms = () => {
    const st = stateRef.current;
    const running = audioEngine.isAudioRunning;
    const frameCache = new Map<string, { buf: Float32Array; rms: number }>();

    if (st.viewMode === 'patchbay') {
      drawWireWaveforms(frameCache);
    } else {
      drawMiniPortWaveforms(frameCache);
    }

    // 1) Input / Selected Channel Real Waveform
    const chain =
      audioEngine.chains.get(st.selectedChId) ||
      (st.selectedChId === MASTER_CH_ID ? null : audioEngine.chains.get(1));
    let chWave: Float32Array | null = null;
    if (running && chain) {
      if (st.scopeTap === 'pre') {
        chain.preAnalyser.getFloatTimeDomainData(chain.preTimeData);
        chWave = chain.preTimeData;
      } else {
        chain.analyser.getFloatTimeDomainData(inPostTimeBufRef.current);
        chWave = inPostTimeBufRef.current;
      }
      const chStats = computeWaveformPeakRms(chWave);
      if (inPeakRef.current) {
        inPeakRef.current.textContent =
          chStats.peakDb <= -80 ? '-∞' : `${chStats.peakDb.toFixed(1)}dB`;
      }
      if (inRmsRef.current) {
        inRmsRef.current.textContent =
          chStats.rmsDb <= -80 ? '-∞' : `${chStats.rmsDb.toFixed(1)}dB`;
      }
    } else if (running && st.selectedChId === MASTER_CH_ID && audioEngine.masterAnalyser) {
      audioEngine.masterAnalyser.getFloatTimeDomainData(audioEngine.masterTimeData);
      chWave = audioEngine.masterTimeData;
    } else {
      if (inPeakRef.current) inPeakRef.current.textContent = '-∞';
      if (inRmsRef.current) inRmsRef.current.textContent = '-∞';
    }

    drawScopeCanvas(
      scopeInCanvasRef.current,
      chWave,
      null,
      st.activeChannelMuted ? '#f87171' : '#2dd4bf',
      '#38bdf8',
      st.waveScale,
      running && Boolean(chWave),
      `${st.activeChannelCode} • STANDBY (Bật Mic / USB / File)`,
    );

    // 2) Master Stereo L/R Output Real Waveform
    let waveL: Float32Array | null = null;
    let waveR: Float32Array | null = null;
    if (running) {
      if (audioEngine.masterAnalyserL && audioEngine.masterAnalyserR) {
        audioEngine.masterAnalyserL.getFloatTimeDomainData(audioEngine.masterTimeL);
        audioEngine.masterAnalyserR.getFloatTimeDomainData(audioEngine.masterTimeR);
        waveL = audioEngine.masterTimeL;
        waveR = audioEngine.masterTimeR;
        const mStats = computeStereoPeakRmsAndCorrelation(waveL, waveR);
        const pk = Math.max(mStats.peakLDb, mStats.peakRDb);
        if (outPeakRef.current) {
          outPeakRef.current.textContent = pk <= -80 ? '-∞' : `${pk.toFixed(1)}dB`;
        }
        if (outCorrRef.current) {
          outCorrRef.current.textContent = `Φ ${mStats.correlation >= 0 ? '+' : ''}${mStats.correlation.toFixed(2)}`;
        }
      } else if (audioEngine.masterAnalyser) {
        audioEngine.masterAnalyser.getFloatTimeDomainData(audioEngine.masterTimeData);
        waveL = audioEngine.masterTimeData;
        const mono = computeWaveformPeakRms(waveL);
        if (outPeakRef.current) {
          outPeakRef.current.textContent = mono.peakDb <= -80 ? '-∞' : `${mono.peakDb.toFixed(1)}dB`;
        }
        if (outCorrRef.current) outCorrRef.current.textContent = 'Φ +1.00';
      }
    } else {
      if (outPeakRef.current) outPeakRef.current.textContent = '-∞';
      if (outCorrRef.current) outCorrRef.current.textContent = 'Φ +1.00';
    }

    drawScopeCanvas(
      scopeOutCanvasRef.current,
      waveL,
      waveR,
      '#38bdf8',
      '#fb923c',
      st.waveScale,
      running && Boolean(waveL),
      'MAIN L/R • STANDBY',
    );
  };

  const computeWires = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const base = wrap.getBoundingClientRect();
    if (base.width < 20 || base.height < 20) return;

    const next: WirePath[] = [];
    INOUT_EDGES.forEach(([fromId, toId, label, isSc]) => {
      if (fromId.startsWith('in-') || fromId.startsWith('pb-')) {
        if (!activeInputs.has(fromId)) return;
      }
      if (toId.startsWith('out-') && !activeOutputs.has(toId)) return;

      const elA = nodeRefs.current.get(fromId);
      const elB = nodeRefs.current.get(toId);
      if (!elA || !elB) return;

      const rA = elA.getBoundingClientRect();
      const rB = elB.getBoundingClientRect();
      const x1 = rA.right - base.left;
      const y1 = rA.top + rA.height / 2 - base.top;
      const x2 = rB.left - base.left;
      const y2 = rB.top + rB.height / 2 - base.top;
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.48);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const isHl = fromId === selectedNodeId || toId === selectedNodeId;
      const srcCh = resolveStageChannel(fromId);
      const isMuted = Boolean(srcCh?.mute);
      const baseColor = isMuted
        ? '#f87171'
        : isSc
          ? '#38bdf8'
          : fromId.startsWith('in-') || fromId.startsWith('pb-')
            ? '#2dd4bf'
            : toId === 'out-1'
              ? '#38bdf8'
              : toId === 'out-2'
                ? '#fb923c'
                : toId.startsWith('out-')
                  ? '#f59e0b'
                  : '#34d399';
      next.push({
        fromId,
        toId,
        x1,
        y1,
        x2,
        y2,
        dx,
        d,
        label,
        lx: (x1 + x2) / 2,
        ly: (y1 + y2) / 2 - 4,
        isSc: Boolean(isSc),
        isHl,
        waveRef: resolveNodeWaveSource(fromId, toId),
        baseColor,
        isMuted,
      });
    });
    wiresRef.current = next;
    setWires(next);
  };

  useEffect(() => {
    if (viewMode !== 'patchbay') return;
    computeWires();
    const wrap = wrapRef.current;
    if (!wrap) return;
    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        computeWires();
        drawLiveWaveforms();
      });
    });
    ro.observe(wrap);
    if (wireWaveCanvasRef.current) ro.observe(wireWaveCanvasRef.current);
    if (scopeInCanvasRef.current) ro.observe(scopeInCanvasRef.current);
    if (scopeOutCanvasRef.current) ro.observe(scopeOutCanvasRef.current);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, [activeInputs, activeOutputs, selectedNodeId, viewMode, channels]);

  useEffect(() => {
    idleSettledRef.current = false;
    drawLiveWaveforms();
  }, [selectedChId, scopeTap, waveScale, usbAudioActive, viewMode]);

  useEffect(() => {
    if (!registerTick) return;
    registerTick((info) => {
      stageMeterRefs.current.forEach((barEl, chId) => {
        const pct = Math.max(0, Math.min(100, Math.round(info.chLevels.get(chId) ?? 0)));
        barEl.style.width = `${pct}%`;
      });

      portMeterRefs.current.forEach((barEl, portId) => {
        const outMeta = OUTPUT_META_BY_ID.get(portId);
        let pct = 0;
        if (outMeta) {
          if (outMeta.kind === 'master_l') pct = info.masterLPct ?? 0;
          else if (outMeta.kind === 'master_r') pct = info.masterRPct ?? 0;
          else if (outMeta.kind === 'ch' && outMeta.chId) pct = info.chLevels.get(outMeta.chId) ?? 0;
          else if (outMeta.kind === 'matrix' && outMeta.matrixId) {
            const bus = matrixMr32?.buses[outMeta.matrixId];
            const realMtx = info.mtxLevels?.[outMeta.matrixId - 1];
            pct = bus && !bus.mute
              ? (realMtx ?? Math.round((info.masterLevelPct ?? 0) * (bus.faderPct / 100)))
              : 0;
          }
        } else {
          const chId = INPUT_TO_CH_ID[portId];
          if (chId) pct = info.chLevels.get(chId) ?? 0;
        }
        barEl.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
      });

      if (audioEngine.isAudioRunning) {
        idleSettledRef.current = false;
        drawLiveWaveforms();
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawLiveWaveforms();
      }
      if (signalFlowTickRef.current) {
        signalFlowTickRef.current(info);
      }
    });
    return () => registerTick(null);
  }, [registerTick, matrixMr32]);

  const regNode = (id: string) => (el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  };

  const applyIoPreset = (preset: 'all' | 'vocal_pb' | 'band' | 'default' | 'none') => {
    if (preset === 'all') {
      setActiveInputs(new Set(INOUT_NODES.inputs.map((n) => n.id)));
      setActiveOutputs(new Set(INOUT_NODES.outputs.map((n) => n.id)));
      return;
    }
    if (preset === 'none') {
      setActiveInputs(new Set());
      setActiveOutputs(new Set());
      return;
    }
    if (preset === 'vocal_pb') {
      setActiveInputs(new Set(['in-13', 'in-14', 'in-15', 'pb-l', 'pb-r']));
      setActiveOutputs(new Set(['out-1', 'out-2', 'out-15', 'out-16']));
      setSelectedNodeId('r18');
      return;
    }
    if (preset === 'band') {
      setActiveInputs(
        new Set([...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r']),
      );
      setActiveOutputs(
        new Set(['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16']),
      );
      setSelectedNodeId('r19');
      return;
    }
    setActiveInputs(DEFAULT_INPUTS());
    setActiveOutputs(DEFAULT_OUTPUTS());
  };

  const togglePortEnabled = (nodeId: string, kind: 'in' | 'out') => {
    if (kind === 'in') {
      setActiveInputs((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        return next;
      });
    } else {
      setActiveOutputs((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        return next;
      });
    }
  };

  const renderIoButton = (node: InOutNodeDef, kind: 'in' | 'out') => {
    const isActive = kind === 'in' ? activeInputs.has(node.id) : activeOutputs.has(node.id);
    const isSelected = selectedNodeId === node.id;
    const mappedCh = resolveStageChannel(node.id);
    const outMeta = kind === 'out' ? OUTPUT_META_BY_ID.get(node.id) : undefined;
    const subLabel =
      kind === 'in'
        ? mappedCh?.code || ''
        : outMeta?.label || '';
    const isMuted =
      outMeta?.kind === 'matrix' && outMeta.matrixId
        ? Boolean(matrixMr32?.buses[outMeta.matrixId]?.mute)
        : Boolean(mappedCh?.mute);

    return (
      <div
        key={node.id}
        ref={regNode(node.id)}
        role="button"
        tabIndex={0}
        title={
          isActive
            ? `Chọn chỉnh ${node.label}${subLabel ? ` (${subLabel})` : ''} • Nhấn chấm để ngắt`
            : `Chọn ${node.label} • Nhấn chấm để bật`
        }
        onClick={() => {
          setSelectedNodeId(node.id);
          if (mappedCh && onSelectChannel) onSelectChannel(mappedCh.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedNodeId(node.id);
            if (mappedCh && onSelectChannel) onSelectChannel(mappedCh.id);
          }
        }}
        className={`relative inout-node ${kind === 'in' ? 'inout-node-in' : 'inout-node-out'} ${
          isActive ? 'is-active' : 'is-dim'
        } ${isSelected ? 'is-selected' : ''} ${isMuted ? 'opacity-70' : ''}`}
      >
        <div
          ref={(el) => {
            if (el) portMeterRefs.current.set(node.id, el);
            else portMeterRefs.current.delete(node.id);
          }}
          className={`absolute left-0 bottom-0 h-[2px] pointer-events-none transition-[width] duration-75 ${
            isMuted ? 'bg-rose-500/80' : kind === 'in' ? 'bg-emerald-300/90' : 'bg-white/80'
          }`}
          style={{ width: '0%' }}
        />
        <span className="truncate flex items-center gap-0.5 min-w-0">
          <span className="truncate">{kind === 'in' ? node.label.replace(/^\d+:\s*/, '') : `${outMeta?.num ?? ''}: ${subLabel}`}</span>
          {kind === 'in' && subLabel && (
            <span className="text-[5.5px] opacity-80 font-mono-tech shrink-0">{subLabel}</span>
          )}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePortEnabled(node.id, kind);
          }}
          title={isActive ? 'Tắt link cổng này' : 'Bật link cổng này'}
          className={`w-2.5 h-2.5 rounded-full shrink-0 ml-0.5 border transition-colors ${
            isMuted
              ? 'bg-rose-500 border-rose-200'
              : isActive
                ? 'bg-emerald-400 border-emerald-100'
                : 'bg-slate-800 border-slate-500'
          }`}
        />
      </div>
    );
  };

  const renderRackNode = (node: InOutNodeDef, absPos = false) => {
    if (node.spacer) {
      return <div key={node.id} className="h-1" />;
    }
    const isSelected = selectedNodeId === node.id;
    const liveCh = resolveStageChannel(node.id);
    const isChSelected = liveCh && liveCh.id === selectedChId;
    const isMuted = Boolean(liveCh?.mute);
    const displayName = liveCh ? `${liveCh.code} ${liveCh.name}` : node.name;
    return (
      <button
        key={node.id}
        ref={regNode(node.id)}
        type="button"
        title={
          liveCh
            ? `Chọn ${liveCh.code} ${liveCh.name} (Nhấn chuột phải để Mute/Unmute nhanh)`
            : node.name
        }
        onClick={() => {
          setSelectedNodeId(node.id);
          if (liveCh && onSelectChannel) onSelectChannel(liveCh.id);
        }}
        onContextMenu={(e) => {
          if (!liveCh || !onUpdateChannel) return;
          e.preventDefault();
          onUpdateChannel(liveCh.id, { mute: !liveCh.mute });
        }}
        style={
          absPos && node.topPct
            ? { position: 'absolute', left: 0, right: 0, top: `${node.topPct}%` }
            : undefined
        }
        className={`relative inout-node inout-node-rack ${node.st ? 'is-stage-tall' : ''} ${
          isSelected || isChSelected ? 'is-selected' : ''
        } ${isMuted ? '!border-rose-500/70 !text-rose-300 opacity-75' : ''}`}
      >
        {liveCh && (
          <div
            ref={(el) => {
              if (el) stageMeterRefs.current.set(liveCh.id, el);
              else stageMeterRefs.current.delete(liveCh.id);
            }}
            className="absolute left-0 bottom-0 h-[2px] bg-emerald-400/80 pointer-events-none transition-[width] duration-75"
            style={{ width: '0%' }}
          />
        )}
        <span className="inout-rack-prefix">{node.rack}</span>
        <span className="truncate">{displayName}</span>
        {isMuted && <span className="ml-auto text-[6px] font-extrabold text-rose-400">M</span>}
        {!isMuted && node.st && <span className="inout-st-tag">ST</span>}
      </button>
    );
  };

  const allNodes = [
    ...INOUT_NODES.inputs,
    ...INOUT_NODES.stage1,
    ...INOUT_NODES.stage2,
    ...INOUT_NODES.stage3,
    ...INOUT_NODES.stage4,
    ...INOUT_NODES.outputs,
  ];
  const nodeLabelById = (id: string): string => {
    const outMeta = OUTPUT_META_BY_ID.get(id);
    if (outMeta) return `OUT ${outMeta.num} (${outMeta.label})`;
    const found = allNodes.find((n) => n.id === id);
    const liveCh = resolveStageChannel(id);
    if (liveCh) return `${liveCh.code} (${liveCh.name})`;
    return found?.label || found?.name || id;
  };
  const incomingLinks = INOUT_EDGES.filter(([, toId]) => toId === selectedNodeId).map(
    ([fromId, , lbl]) => `${nodeLabelById(fromId)}${lbl ? ` [${lbl}]` : ''}`,
  );
  const outgoingLinks = INOUT_EDGES.filter(([fromId]) => fromId === selectedNodeId).map(
    ([, toId, lbl]) => `${nodeLabelById(toId)}${lbl ? ` [${lbl}]` : ''}`,
  );

  const selectableChannels = channels.filter(
    (c) => c.kind === 'input' || c.kind === 'fx' || c.kind === 'grp' || c.kind === 'aux' || c.isMaster,
  );

  if (showLinkFlow) {
    return (
      <SignalFlowLinkDiagram
        channels={channels}
        selectedChId={selectedChId}
        matrixMr32={matrixMr32}
        outputDevices={outputDevices}
        multiOutputRoutes={multiOutputRoutes}
        onSelectChannel={onSelectChannel}
        onUpdateChannel={onUpdateChannel}
        onOpenEffectsSlot={onOpenEffectsSlot}
        onOpenConnect={onOpenConnect}
        onNavigatePage={onNavigatePage}
        onSwitchToClassicPatchbay={() => setShowLinkFlow(false)}
        onRegisterLiveTick={(cb) => {
          signalFlowTickRef.current = cb;
        }}
      />
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1">
      {/* Top Bar: View Switch + Mute Groups + Quick I/O Routing Presets */}
      <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <div className="inline-flex items-center rounded border border-slate-700 overflow-hidden mr-0.5">
            <button
              type="button"
              data-testid="inout-tab-patchbay"
              onClick={() => setViewMode('patchbay')}
              className={`px-1.5 py-0.5 text-[7px] font-extrabold cursor-pointer ${
                viewMode === 'patchbay'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              SƠ ĐỒ LINK
            </button>
            <button
              type="button"
              data-testid="inout-tab-ports"
              onClick={() => setViewMode('ports')}
              className={`px-1.5 py-0.5 text-[7px] font-extrabold cursor-pointer ${
                viewMode === 'ports'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              CỔNG IN / OUT
            </button>
          </div>

          <span className="text-[7.5px] font-extrabold text-amber-300 uppercase mr-0.5">
            MUTE:
          </span>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onToggleMuteGroup(idx)}
              aria-pressed={muteGroups[idx]}
              className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${muteGroups[idx] ? 'active-red' : ''}`}
            >
              M{idx + 1}
            </button>
          ))}
          <span className="text-[7px] font-extrabold text-sky-300 uppercase ml-1">PATCH:</span>
          <button
            type="button"
            onClick={() => applyIoPreset('all')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-emerald-300"
          >
            ALL ON
          </button>
          <button
            type="button"
            onClick={() => applyIoPreset('vocal_pb')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-sky-300"
          >
            VOCAL+PB
          </button>
          <button
            type="button"
            onClick={() => applyIoPreset('band')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-amber-300"
          >
            BAND
          </button>
          <button
            type="button"
            onClick={() => applyIoPreset('default')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-bold text-slate-300"
          >
            DEFAULT
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWaveScale((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
            title="Phóng đại biên độ sóng tín hiệu trên link"
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-teal-300"
          >
            SÓNG {waveScale}x
          </button>
          <button
            type="button"
            onClick={onAllMuteToggle}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-rose-300"
          >
            ALL MUTE
          </button>
          <button
            type="button"
            onClick={onClearSolo}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-amber-300"
          >
            CLR SOLO
          </button>
        </div>
      </div>

      {/* Selected Port / Channel Quick Operation Strip */}
      {selectedMatrixBus && selectedOutputMeta?.matrixId && onUpdateMatrixBus ? (
        <div className="bg-[#080d17] border border-amber-700/60 rounded px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[7px] font-mono-tech shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-extrabold text-amber-300">
              CỔNG OUT {selectedOutputMeta.num} ({selectedMatrixBus.name}):
            </span>
            <button
              type="button"
              onClick={() => onUpdateMatrixBus(selectedOutputMeta.matrixId!, (b) => ({ mute: !b.mute }))}
              className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                selectedMatrixBus.mute ? 'active-red' : 'text-emerald-300'
              }`}
            >
              {selectedMatrixBus.mute ? 'MUTED' : 'ON'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateMatrixBus(selectedOutputMeta.matrixId!, (b) => ({ polarity: !b.polarity }))}
              className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                selectedMatrixBus.polarity ? 'active-orange' : 'text-slate-300'
              }`}
            >
              Ø PHASE
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <label className="flex items-center gap-1 text-amber-300">
              <span>OUT LVL</span>
              <input
                type="range"
                min={0}
                max={100}
                value={selectedMatrixBus.faderPct}
                onChange={(e) =>
                  onUpdateMatrixBus(selectedOutputMeta.matrixId!, () => ({ faderPct: Number(e.target.value) }))
                }
                className="w-20 accent-amber-400"
              />
              <span className="w-9 text-right font-bold">{faderToDbLabel(selectedMatrixBus.faderPct)}</span>
            </label>
            <label className="flex items-center gap-1 text-sky-300">
              <span>DLY</span>
              <input
                type="range"
                min={0}
                max={150}
                step={0.5}
                value={selectedMatrixBus.delayMs}
                onChange={(e) =>
                  onUpdateMatrixBus(selectedOutputMeta.matrixId!, () => ({ delayMs: Number(e.target.value) }))
                }
                className="w-16 accent-sky-400"
              />
              <span className="w-10 text-right font-bold">{selectedMatrixBus.delayMs.toFixed(1)}ms</span>
            </label>
          </div>
        </div>
      ) : (
        activeChannel && (
          <div className="bg-[#080d17] border border-slate-800 rounded px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[7px] font-mono-tech shrink-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-extrabold text-sky-300">KÊNH:</span>
              <select
                aria-label="Chọn kênh thao tác IN/OUT"
                value={activeChannel.id}
                onChange={(e) => onSelectChannel?.(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-bold text-amber-300"
              >
                {selectableChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Nguồn đầu vào kênh IN/OUT"
                value={activeChannel.inputSource}
                onChange={(e) => onUpdateChannel?.(activeChannel.id, { inputSource: e.target.value })}
                className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-bold text-emerald-300"
              >
                {CHANNEL_INPUT_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    SRC: {src}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(activeChannel.id, { phantom48v: !activeChannel.phantom48v })}
                aria-pressed={activeChannel.phantom48v}
                className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                  activeChannel.phantom48v ? 'active-red' : 'text-slate-400'
                }`}
              >
                48V
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(activeChannel.id, { phase: !activeChannel.phase })}
                aria-pressed={activeChannel.phase}
                className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                  activeChannel.phase ? 'active-orange' : 'text-slate-400'
                }`}
              >
                Ø
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(activeChannel.id, { mute: !activeChannel.mute })}
                aria-pressed={activeChannel.mute}
                className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                  activeChannel.mute ? 'active-red' : 'text-slate-300'
                }`}
              >
                MUTE
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(activeChannel.id, { solo: !activeChannel.solo })}
                aria-pressed={activeChannel.solo}
                className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                  activeChannel.solo ? 'active-yellow' : 'text-slate-300'
                }`}
              >
                SOLO
              </button>
              {activeChannel.kind === 'input' && (
                <>
                  <select
                    aria-label="Gán nhóm DCA cho kênh"
                    value={activeChannel.dcaIdx >= 0 && activeChannel.dcaIdx <= 7 ? activeChannel.dcaIdx : -1}
                    onChange={(e) => onUpdateChannel?.(activeChannel.id, { dcaIdx: Number(e.target.value) })}
                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-bold text-amber-300"
                  >
                    <option value={-1}>DCA: OFF</option>
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                      <option key={i} value={i}>
                        DCA {i + 1}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Gán MixBus / Subgroup cho kênh"
                    value={activeChannel.grpIdx >= 0 && activeChannel.grpIdx <= 7 ? activeChannel.grpIdx : -1}
                    onChange={(e) => onUpdateChannel?.(activeChannel.id, { grpIdx: Number(e.target.value) })}
                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-bold text-cyan-300"
                  >
                    <option value={-1}>BUS: DIRECT</option>
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                      <option key={i} value={i}>
                        BUS {i + 1}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="flex items-center gap-1 text-teal-300">
                <span>GAIN</span>
                <input
                  type="range"
                  aria-label="IN/OUT Channel Gain"
                  min={-12}
                  max={40}
                  step={0.5}
                  value={activeChannel.gain}
                  onChange={(e) => onUpdateChannel?.(activeChannel.id, { gain: Number(e.target.value) })}
                  className="w-16 accent-teal-400"
                />
                <span className="w-8 text-right font-bold">
                  {activeChannel.gain >= 0 ? `+${activeChannel.gain.toFixed(0)}` : activeChannel.gain.toFixed(0)}dB
                </span>
              </label>
              <label className="flex items-center gap-1 text-sky-300">
                <span>LVL</span>
                <input
                  type="range"
                  aria-label="IN/OUT Channel Level"
                  min={0}
                  max={100}
                  value={activeChannel.fader}
                  onChange={(e) => onUpdateChannel?.(activeChannel.id, { fader: Number(e.target.value) })}
                  className="w-16 accent-sky-400"
                />
                <span className="w-9 text-right font-bold">{faderToDbLabel(activeChannel.fader)}</span>
              </label>
            </div>
          </div>
        )
      )}

      {/* Main Content Area: Patchbay SVG w/ Live Link Waveforms OR Visual Individual Port Matrix */}
      {viewMode === 'patchbay' ? (
        <div ref={wrapRef} className="inout-matrix-wrap">
          <svg
            data-testid="inout-patchbay-svg"
            className="absolute inset-0 w-full h-full pointer-events-none z-[1]"
          >
            {wires.map((w, idx) => (
              <g key={idx}>
                <path
                  d={w.d}
                  fill="none"
                  stroke={w.isHl ? 'rgba(250, 204, 21, 0.72)' : w.baseColor}
                  strokeOpacity={w.isHl ? 0.9 : 0.34}
                  strokeWidth={w.isHl ? 2.1 : 1.2}
                  strokeDasharray={w.isSc ? '4 3' : undefined}
                />
                {w.label && (
                  <g>
                    <rect
                      x={w.lx - (w.label.length * 4 + 6) / 2}
                      y={w.ly - 7.5}
                      width={w.label.length * 4 + 6}
                      height={9.5}
                      rx={2}
                      fill="#05070b"
                      stroke={w.isSc ? '#0284c7' : '#334155'}
                      strokeWidth={0.6}
                    />
                    <text
                      x={w.lx}
                      y={w.ly - 0.5}
                      fill={w.isSc ? '#7dd3fc' : '#fde047'}
                      fontSize="6.5"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {w.label}
                    </text>
                  </g>
                )}
              </g>
            ))}
          </svg>

          {/* Real-time Audio Waveform Canvas drawn directly along active Bezier link paths */}
          <canvas
            ref={wireWaveCanvasRef}
            data-testid="inout-link-wave-canvas"
            className="absolute inset-0 w-full h-full pointer-events-none z-[1]"
          />

          <div className="inout-cols-grid">
            <div className="inout-col">
              <div className="inout-col-hdr flex items-center justify-between gap-1">
                <span>Inputs ({activeInputs.size})</span>
                <span className="flex gap-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveInputs(new Set(INOUT_NODES.inputs.map((n) => n.id)))}
                    className="px-1 rounded bg-slate-800 text-[6px] text-sky-300 hover:bg-slate-700"
                  >
                    ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveInputs(new Set())}
                    className="px-1 rounded bg-slate-800 text-[6px] text-slate-400 hover:bg-slate-700"
                  >
                    0
                  </button>
                </span>
              </div>
              <div className="inout-list">{INOUT_NODES.inputs.map((n) => renderIoButton(n, 'in'))}</div>
            </div>
            <div className="inout-col">
              <div className="inout-col-hdr">Stage 1: Channels</div>
              <div className="inout-list">{INOUT_NODES.stage1.map((n) => renderRackNode(n))}</div>
            </div>
            <div className="inout-col">
              <div className="inout-col-hdr">Stage 2: Subgroups</div>
              <div className="relative flex-1">{INOUT_NODES.stage2.map((n) => renderRackNode(n, true))}</div>
            </div>
            <div className="inout-col">
              <div className="inout-col-hdr">Stage 3: Mix / Aux</div>
              <div className="relative flex-1">{INOUT_NODES.stage3.map((n) => renderRackNode(n, true))}</div>
            </div>
            <div className="inout-col">
              <div className="inout-col-hdr">Stage 4: Main / IEM</div>
              <div className="relative flex-1">{INOUT_NODES.stage4.map((n) => renderRackNode(n, true))}</div>
            </div>
            <div className="inout-col">
              <div className="inout-col-hdr flex items-center justify-between gap-1">
                <span>Outputs ({activeOutputs.size})</span>
                <span className="flex gap-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveOutputs(new Set(INOUT_NODES.outputs.map((n) => n.id)))}
                    className="px-1 rounded bg-slate-800 text-[6px] text-amber-300 hover:bg-slate-700"
                  >
                    ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveOutputs(new Set())}
                    className="px-1 rounded bg-slate-800 text-[6px] text-slate-400 hover:bg-slate-700"
                  >
                    0
                  </button>
                </span>
              </div>
              <div className="inout-list">{INOUT_NODES.outputs.map((n) => renderIoButton(n, 'out'))}</div>
            </div>
          </div>
        </div>
      ) : (
        /* Individual Visual Port Rack View (Easy Per-Port Adjustment + Real Waveform per Port) */
        <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden">
          <div className="bg-[#070b12] border border-slate-800 rounded px-1.5 py-1 flex flex-wrap items-center justify-between gap-1.5 shrink-0 text-[6.8px] font-mono-tech">
            <div className="flex items-center gap-1">
              <span className="text-slate-400 font-bold">LỌC CỔNG:</span>
              {([
                ['all', 'Tất cả'],
                ['on', 'Đang ON'],
                ['muted', 'Đang Mute'],
              ] as const).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`inout-filter-${mode}`}
                  onClick={() => setPortFilter(mode)}
                  className={`px-1.5 py-0.5 rounded border font-extrabold cursor-pointer ${
                    portFilter === mode
                      ? mode === 'muted'
                        ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                        : 'bg-sky-600/30 border-sky-400 text-sky-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                aria-label="Tìm cổng IN hoặc OUT"
                data-testid="inout-port-search"
                value={portQuery}
                onChange={(e) => setPortQuery(e.target.value)}
                placeholder="Tìm cổng, kênh (VD: vocal, mtx, 13)..."
                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[6.8px] w-44 text-slate-200 placeholder:text-slate-500"
              />
              {portQuery && (
                <button
                  type="button"
                  onClick={() => setPortQuery('')}
                  className="px-1 py-0.5 rounded bg-slate-800 text-slate-300 hover:text-white"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          <div
            data-testid="inout-ports-grid"
            className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-1.5 overflow-hidden"
          >
          {/* INPUT PORTS COLUMN */}
          <div className="bg-[#060a11] border border-teal-900/50 rounded p-1.5 flex flex-col min-h-0">
            <div className="flex items-center justify-between pb-1 mb-1 border-b border-slate-800 text-[7.5px] font-extrabold text-teal-300 shrink-0">
              <span>CỔNG VÀO (INPUT PORTS 1–18 + PB L/R)</span>
              <span className="text-[6.5px] text-slate-400 font-mono-tech">
                {activeInputs.size}/20 LINK ON
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
              {INOUT_NODES.inputs.filter((node) => {
                const isActive = activeInputs.has(node.id);
                const ch = resolveStageChannel(node.id);
                if (portFilter === 'on' && !isActive) return false;
                if (portFilter === 'muted' && !ch?.mute) return false;
                const q = portQuery.trim().toLowerCase();
                if (!q) return true;
                const hay = `${node.label} ${node.id} ${ch?.code || ''} ${ch?.name || ''} ${ch?.inputSource || ''}`.toLowerCase();
                return hay.includes(q);
              }).map((node) => {
                const isActive = activeInputs.has(node.id);
                const ch = resolveStageChannel(node.id);
                const isSelected = selectedNodeId === node.id;
                return (
                  <div
                    key={node.id}
                    onClick={() => {
                      setSelectedNodeId(node.id);
                      if (ch && onSelectChannel) onSelectChannel(ch.id);
                    }}
                    className={`rounded border px-1.5 py-1 flex items-center gap-1.5 text-[6.8px] font-mono-tech cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-sky-950/50 border-amber-400'
                        : isActive
                          ? 'bg-[#09131e] border-slate-800 hover:border-teal-600'
                          : 'bg-[#06080d] border-slate-900 opacity-55'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePortEnabled(node.id, 'in');
                      }}
                      className={`px-1 py-0.5 rounded text-[6px] font-extrabold shrink-0 border ${
                        isActive
                          ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-500'
                      }`}
                    >
                      {isActive ? 'ON' : 'OFF'}
                    </button>
                    <div className="w-[78px] shrink-0 min-w-0 leading-tight">
                      <div className="font-extrabold text-sky-300 truncate">{node.label}</div>
                      <div className="text-[6px] text-slate-400 truncate">
                        {ch ? `${ch.code} ${ch.name}` : 'Chưa gán'}
                      </div>
                    </div>

                    {/* Real mini waveform canvas per input port */}
                    <canvas
                      ref={(el) => {
                        if (el) portWaveCanvasRefs.current.set(node.id, el);
                        else portWaveCanvasRefs.current.delete(node.id);
                      }}
                      className="flex-1 min-w-[54px] h-[22px] rounded border border-slate-800"
                    />

                    {ch && (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          aria-label={`Nguồn ${node.label}`}
                          value={ch.inputSource}
                          onChange={(e) => onUpdateChannel?.(ch.id, { inputSource: e.target.value })}
                          className="bg-slate-950 border border-slate-700 rounded px-0.5 py-0.5 text-[6px] text-emerald-300 w-[46px]"
                        >
                          {CHANNEL_INPUT_SOURCES.map((src) => (
                            <option key={src} value={src}>
                              {src}
                            </option>
                          ))}
                        </select>
                        <input
                          type="range"
                          aria-label={`Gain ${node.label}`}
                          min={-12}
                          max={40}
                          step={1}
                          value={ch.gain}
                          onChange={(e) => onUpdateChannel?.(ch.id, { gain: Number(e.target.value) })}
                          className="w-12 accent-teal-400"
                        />
                        <span className="w-7 text-right font-bold text-teal-300">
                          {ch.gain >= 0 ? `+${ch.gain.toFixed(0)}` : ch.gain.toFixed(0)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateChannel?.(ch.id, { mute: !ch.mute })}
                          className={`px-1 py-0.5 rounded text-[6px] font-extrabold border ${
                            ch.mute
                              ? 'bg-rose-600 border-rose-300 text-white'
                              : 'bg-slate-900 border-slate-700 text-slate-300'
                          }`}
                        >
                          M
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* OUTPUT PORTS COLUMN */}
          <div className="bg-[#060a11] border border-amber-900/50 rounded p-1.5 flex flex-col min-h-0">
            <div className="flex items-center justify-between pb-1 mb-1 border-b border-slate-800 text-[7.5px] font-extrabold text-amber-300 shrink-0">
              <span>CỔNG RA (OUTPUT PORTS 1–18 • MAIN / MON / MTX)</span>
              <span className="text-[6.5px] text-slate-400 font-mono-tech">
                {activeOutputs.size}/18 LINK ON
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
              {OUTPUT_PORT_METAS.filter((meta) => {
                const isActive = activeOutputs.has(meta.portId);
                const ch = meta.chId ? channels.find((c) => c.id === meta.chId) : undefined;
                const mtx = meta.matrixId ? matrixMr32?.buses[meta.matrixId] : undefined;
                const isMuted = mtx ? mtx.mute : Boolean(ch?.mute);
                if (portFilter === 'on' && !isActive) return false;
                if (portFilter === 'muted' && !isMuted) return false;
                const q = portQuery.trim().toLowerCase();
                if (!q) return true;
                const hay = `out ${meta.num} ${meta.label} ${meta.portId} ${mtx?.name || ''} ${ch?.code || ''} ${ch?.name || ''}`.toLowerCase();
                return hay.includes(q);
              }).map((meta) => {
                const isActive = activeOutputs.has(meta.portId);
                const isSelected = selectedNodeId === meta.portId;
                const ch = meta.chId ? channels.find((c) => c.id === meta.chId) : undefined;
                const mtx = meta.matrixId ? matrixMr32?.buses[meta.matrixId] : undefined;
                const isMuted = mtx ? mtx.mute : Boolean(ch?.mute);
                const levelVal = mtx ? mtx.faderPct : ch?.fader ?? 75;

                return (
                  <div
                    key={meta.portId}
                    onClick={() => {
                      setSelectedNodeId(meta.portId);
                      if (ch && onSelectChannel) onSelectChannel(ch.id);
                    }}
                    className={`rounded border px-1.5 py-1 flex items-center gap-1.5 text-[6.8px] font-mono-tech cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-amber-950/40 border-amber-400'
                        : isActive
                          ? 'bg-[#120e09] border-slate-800 hover:border-amber-600'
                          : 'bg-[#06080d] border-slate-900 opacity-55'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePortEnabled(meta.portId, 'out');
                      }}
                      className={`px-1 py-0.5 rounded text-[6px] font-extrabold shrink-0 border ${
                        isActive
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-500'
                      }`}
                    >
                      {isActive ? 'ON' : 'OFF'}
                    </button>
                    <div className="w-[74px] shrink-0 min-w-0 leading-tight">
                      <div className="font-extrabold text-amber-300 truncate">
                        OUT {meta.num}: {meta.label}
                      </div>
                      <div className="text-[6px] text-slate-400 truncate">
                        {mtx ? mtx.name : ch ? `${ch.code} ${ch.name}` : 'Hardware'}
                      </div>
                    </div>

                    {/* Real mini waveform canvas per output port */}
                    <canvas
                      ref={(el) => {
                        if (el) portWaveCanvasRefs.current.set(meta.portId, el);
                        else portWaveCanvasRefs.current.delete(meta.portId);
                      }}
                      className="flex-1 min-w-[54px] h-[22px] rounded border border-slate-800"
                    />

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="range"
                        aria-label={`Level OUT ${meta.num}`}
                        min={0}
                        max={100}
                        value={levelVal}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (meta.matrixId && onUpdateMatrixBus) {
                            onUpdateMatrixBus(meta.matrixId, () => ({ faderPct: v }));
                          } else if (ch && onUpdateChannel) {
                            onUpdateChannel(ch.id, { fader: v });
                          }
                        }}
                        className="w-16 accent-amber-400"
                      />
                      <span className="w-9 text-right font-bold text-amber-200">
                        {faderToDbLabel(levelVal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (meta.matrixId && onUpdateMatrixBus) {
                            onUpdateMatrixBus(meta.matrixId, (b) => ({ mute: !b.mute }));
                          } else if (ch && onUpdateChannel) {
                            onUpdateChannel(ch.id, { mute: !ch.mute });
                          }
                        }}
                        className={`px-1 py-0.5 rounded text-[6px] font-extrabold border ${
                          isMuted
                            ? 'bg-rose-600 border-rose-300 text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        M
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Live Real-Time Signal Waveform Oscilloscopes (Channel Input & Master L/R Output) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 shrink-0">
        {/* Selected Channel Real Signal Waveform */}
        <div className="bg-[#060a11] border border-teal-900/50 rounded p-1 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1 text-[6.8px] font-mono-tech">
            <div className="flex items-center gap-1">
              <span className="font-extrabold text-teal-300">
                SÓNG IN ({activeChannel?.code || 'CH01'})
              </span>
              <button
                type="button"
                onClick={() => setScopeTap((t) => (t === 'post' ? 'pre' : 'post'))}
                className="px-1 rounded bg-slate-800 border border-slate-700 text-[6px] font-bold text-sky-300"
              >
                {scopeTap.toUpperCase()}
              </button>
              <button
                type="button"
                onClick={() => setWaveScale((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                className="px-1 rounded bg-slate-800 border border-slate-700 text-[6px] font-bold text-amber-300"
              >
                {waveScale}x
              </button>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span>
                PK:<span ref={inPeakRef} className="text-white font-bold">-∞</span>
              </span>
              <span>
                RMS:<span ref={inRmsRef} className="text-teal-300 font-bold">-∞</span>
              </span>
            </div>
          </div>
          <canvas
            ref={scopeInCanvasRef}
            data-testid="inout-wave-in"
            className="w-full h-[44px] rounded border border-slate-800"
          />
        </div>

        {/* Master L/R Real Signal Waveform */}
        <div className="bg-[#060a11] border border-sky-900/50 rounded p-1 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1 text-[6.8px] font-mono-tech">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sky-300">SÓNG OUT MAIN L / R</span>
              <span className="text-[6px] text-sky-400">■ L</span>
              <span className="text-[6px] text-amber-400">■ R</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span>
                PK:<span ref={outPeakRef} className="text-white font-bold">-∞</span>
              </span>
              <span ref={outCorrRef} className="text-emerald-300 font-bold">
                Φ +1.00
              </span>
            </div>
          </div>
          <canvas
            ref={scopeOutCanvasRef}
            data-testid="inout-wave-out"
            className="w-full h-[44px] rounded border border-slate-800"
          />
        </div>
      </div>

      {/* Signal Route Inspector Bar + Live Wire Color Legend */}
      <div className="bg-[#080c14] border border-slate-800 rounded px-2 py-0.5 flex flex-wrap items-center justify-between gap-2 text-[6.8px] font-mono-tech shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-extrabold">
            ROUTE: {nodeLabelById(selectedNodeId)}
          </span>
          <span className="text-sky-300 truncate">
            IN: {incomingLinks.length > 0 ? incomingLinks.slice(0, 3).join(', ') + (incomingLinks.length > 3 ? ` (+${incomingLinks.length - 3})` : '') : 'Direct'}
          </span>
          <span className="text-emerald-300 truncate">
            OUT: {outgoingLinks.length > 0 ? outgoingLinks.slice(0, 3).join(', ') + (outgoingLinks.length > 3 ? ` (+${outgoingLinks.length - 3})` : '') : 'Hardware Out'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[6px] font-bold opacity-90">
          <span className="flex items-center gap-0.5 text-teal-300"><i className="w-2 h-0.5 bg-teal-400 inline-block" />IN</span>
          <span className="flex items-center gap-0.5 text-emerald-300"><i className="w-2 h-0.5 bg-emerald-400 inline-block" />BUS</span>
          <span className="flex items-center gap-0.5 text-sky-300"><i className="w-2 h-0.5 bg-sky-400 inline-block" />L</span>
          <span className="flex items-center gap-0.5 text-orange-300"><i className="w-2 h-0.5 bg-orange-400 inline-block" />R</span>
          <span className="flex items-center gap-0.5 text-yellow-300"><i className="w-2 h-0.5 bg-yellow-400 inline-block" />SEL</span>
          <span className="flex items-center gap-0.5 text-rose-300"><i className="w-2 h-0.5 bg-rose-400 inline-block" />MUTE</span>
        </div>
      </div>
    </div>
  );
};
