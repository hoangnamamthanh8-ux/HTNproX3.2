import React, { useEffect, useRef, useState } from 'react';
import {
  CHANNEL_INPUT_SOURCES,
  INOUT_EDGES,
  INOUT_NODES,
  MASTER_CH_ID,
} from '../../data/consolePresets';
import { InOutNodeDef, MixerChannel } from '../../types/mixer';
import { audioEngine } from '../../audio/audioEngine';
import {
  computeStereoPeakRmsAndCorrelation,
  computeWaveformPeakRms,
  faderToDbLabel,
} from '../../utils/dspMath';
import { MeterTickPayload } from './MetersHomeView';

interface InOutPatchbayViewProps {
  channels?: MixerChannel[];
  selectedChId?: number;
  usbAudioActive?: boolean;
  muteGroups: boolean[];
  onToggleMuteGroup: (idx: number) => void;
  onAllMuteToggle: () => void;
  onClearSolo: () => void;
  onSelectChannel?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  registerTick?: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

interface WirePath {
  d: string;
  label?: string;
  lx: number;
  ly: number;
  isSc: boolean;
  isHl: boolean;
}

const DEFAULT_INPUTS = () =>
  new Set([...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r']);
const DEFAULT_OUTPUTS = () =>
  new Set(['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16']);

export const InOutPatchbayView: React.FC<InOutPatchbayViewProps> = ({
  channels = [],
  selectedChId = 1,
  usbAudioActive = false,
  muteGroups,
  onToggleMuteGroup,
  onAllMuteToggle,
  onClearSolo,
  onSelectChannel,
  onUpdateChannel,
  registerTick,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const stageMeterRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const scopeInCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeOutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inPeakRef = useRef<HTMLSpanElement | null>(null);
  const inRmsRef = useRef<HTMLSpanElement | null>(null);
  const outPeakRef = useRef<HTMLSpanElement | null>(null);
  const outCorrRef = useRef<HTMLSpanElement | null>(null);
  const inPostTimeBufRef = useRef<Float32Array<ArrayBuffer>>(
    new Float32Array(new ArrayBuffer(1024 * 4)),
  );
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);

  const [activeInputs, setActiveInputs] = useState<Set<string>>(DEFAULT_INPUTS);
  const [activeOutputs, setActiveOutputs] = useState<Set<string>>(DEFAULT_OUTPUTS);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('r13');
  const [wires, setWires] = useState<WirePath[]>([]);
  const [scopeTap, setScopeTap] = useState<'post' | 'pre'>('post');
  const [waveScale, setWaveScale] = useState<1 | 2 | 4>(2);

  const activeChannel =
    channels.find((c) => c.id === selectedChId) ||
    channels[0] ||
    null;

  const stateRef = useRef({
    selectedChId,
    scopeTap,
    waveScale,
    activeChannelCode: activeChannel?.code || 'CH01',
    activeChannelMuted: Boolean(activeChannel?.mute),
  });
  stateRef.current = {
    selectedChId,
    scopeTap,
    waveScale,
    activeChannelCode: activeChannel?.code || 'CH01',
    activeChannelMuted: Boolean(activeChannel?.mute),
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
    // Center 0V & +-50% grid lines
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

      ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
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

  const drawLiveWaveforms = () => {
    const st = stateRef.current;
    const running = audioEngine.isAudioRunning;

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
      `${st.activeChannelCode} • STANDBY (Bật Mic / Band Synth / File)`,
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
      next.push({
        d,
        label,
        lx: (x1 + x2) / 2,
        ly: (y1 + y2) / 2 - 4,
        isSc: Boolean(isSc),
        isHl,
      });
    });
    setWires(next);
  };

  useEffect(() => {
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
    if (scopeInCanvasRef.current) ro.observe(scopeInCanvasRef.current);
    if (scopeOutCanvasRef.current) ro.observe(scopeOutCanvasRef.current);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, [activeInputs, activeOutputs, selectedNodeId]);

  useEffect(() => {
    idleSettledRef.current = false;
    drawLiveWaveforms();
  }, [selectedChId, scopeTap, waveScale, usbAudioActive]);

  useEffect(() => {
    if (!registerTick) return;
    registerTick((info) => {
      // Update live mini signal meters inside Stage 1 Patchbay Nodes
      stageMeterRefs.current.forEach((barEl, chId) => {
        const pct = Math.max(0, Math.min(100, Math.round(info.chLevels.get(chId) ?? 0)));
        barEl.style.width = `${pct}%`;
      });

      if (audioEngine.isAudioRunning) {
        idleSettledRef.current = false;
        drawLiveWaveforms();
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawLiveWaveforms();
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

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

  const renderIoButton = (node: InOutNodeDef, kind: 'in' | 'out') => {
    const isActive = kind === 'in' ? activeInputs.has(node.id) : activeOutputs.has(node.id);
    const isSelected = selectedNodeId === node.id;
    return (
      <button
        key={node.id}
        ref={regNode(node.id)}
        type="button"
        title={isActive ? `Nhấn để ngắt ${node.label}` : `Nhấn để bật ${node.label}`}
        onClick={() => {
          setSelectedNodeId(node.id);
          if (kind === 'in') {
            setActiveInputs((prev) => {
              const next = new Set(prev);
              if (next.has(node.id)) next.delete(node.id);
              else next.add(node.id);
              return next;
            });
          } else {
            setActiveOutputs((prev) => {
              const next = new Set(prev);
              if (next.has(node.id)) next.delete(node.id);
              else next.add(node.id);
              return next;
            });
          }
        }}
        className={`inout-node ${kind === 'in' ? 'inout-node-in' : 'inout-node-out'} ${isActive ? 'is-active' : 'is-dim'} ${isSelected ? 'is-selected' : ''}`}
      >
        <span>{node.label}</span>
      </button>
    );
  };

  const resolveStageChannel = (nodeId: string): MixerChannel | undefined => {
    if (nodeId === 'r21') return channels.find((c) => c.id === 11);
    const m = /^r(\d+)$/.exec(nodeId);
    if (!m) return undefined;
    const num = Number(m[1]);
    if (num >= 1 && num <= 15) return channels.find((c) => c.id === num);
    return undefined;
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

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1">
      {/* Top Bar: Mute Groups + Quick I/O Routing Presets */}
      <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[8px] font-extrabold text-amber-300 uppercase mr-0.5">
            MUTE GRP:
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
          <span className="text-[7px] font-extrabold text-sky-300 uppercase ml-1">QUICK PATCH:</span>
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

      {/* Selected Channel Quick Operation Strip (Easy IN/OUT Control) */}
      {activeChannel && (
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
      )}

      {/* 6-Stage Interactive SVG Patchbay Matrix */}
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
                stroke={
                  w.isSc
                    ? '#38bdf8'
                    : w.isHl
                      ? '#facc15'
                      : 'rgba(245, 158, 11, 0.58)'
                }
                strokeWidth={w.isHl ? 2.1 : 1.25}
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
            className="w-full h-[46px] rounded border border-slate-800"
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
            className="w-full h-[46px] rounded border border-slate-800"
          />
        </div>
      </div>

      {/* Signal Route Inspector Bar */}
      <div className="bg-[#080c14] border border-slate-800 rounded px-2 py-0.5 flex flex-wrap items-center justify-between gap-2 text-[7px] font-mono-tech shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-extrabold">
            ROUTE: {nodeLabelById(selectedNodeId)}
          </span>
          <span className="text-sky-300 truncate">
            IN: {incomingLinks.length > 0 ? incomingLinks.slice(0, 4).join(', ') + (incomingLinks.length > 4 ? ` (+${incomingLinks.length - 4})` : '') : 'Direct'}
          </span>
        </div>
        <div className="text-emerald-300 truncate">
          OUT: {outgoingLinks.length > 0 ? outgoingLinks.slice(0, 4).join(', ') + (outgoingLinks.length > 4 ? ` (+${outgoingLinks.length - 4})` : '') : 'Hardware Out'}
        </div>
      </div>
    </div>
  );
};
