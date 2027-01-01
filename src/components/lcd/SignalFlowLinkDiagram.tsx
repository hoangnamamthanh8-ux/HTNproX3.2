import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MASTER_CH_ID } from '../../data/consolePresets';
import {
  MatrixMr32State,
  MixerChannel,
  MultiOutputRoute,
  ScannedOutputDevice,
} from '../../types/mixer';
import { MeterTickPayload } from './MetersHomeView';

export interface SignalFlowLinkDiagramProps {
  channels: MixerChannel[];
  selectedChId?: number;
  matrixMr32?: MatrixMr32State;
  outputDevices?: ScannedOutputDevice[];
  multiOutputRoutes?: MultiOutputRoute[];
  onSelectChannel?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onOpenEffectsSlot?: (slotId: 1 | 2 | 3 | 4) => void;
  onOpenConnect?: () => void;
  onNavigatePage?: (page: 'HOME' | 'AUTOFBE' | 'EFFECTS' | 'MATRIX' | 'CONNECT' | 'SETUP') => void;
  onSwitchToClassicPatchbay?: () => void;
  compact?: boolean;
  onRegisterLiveTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const AUX_ITEMS = [1, 2, 3, 4, 5, 6, 7, 8];

type LayerTab = '1-24' | '25-32' | 'FX RTN' | 'BUS' | 'MATRIX';

const FlowArrowBlue: React.FC<{ active?: boolean; compact?: boolean }> = ({
  active = true,
  compact = false,
}) => (
  <div
    className={`flex items-center justify-center shrink-0 transition-opacity ${
      compact ? 'w-2.5' : 'w-3.5'
    }`}
    style={{ opacity: active ? 1 : 0.25 }}
    aria-hidden="true"
  >
    <svg viewBox="0 0 18 14" className="w-full h-3 overflow-visible">
      <line
        x1="0"
        y1="7"
        x2="12"
        y2="7"
        stroke="#2f8cff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <polygon points="10,2.5 18,7 10,11.5" fill="#4da6ff" />
    </svg>
  </div>
);

const FlowArrowAmber: React.FC<{ active?: boolean; compact?: boolean }> = ({
  active = true,
  compact = false,
}) => (
  <div
    className={`flex items-center justify-center shrink-0 transition-opacity ${
      compact ? 'w-3' : 'w-4'
    }`}
    style={{ opacity: active ? 1 : 0.3 }}
    aria-hidden="true"
  >
    <svg viewBox="0 0 22 14" className="w-full h-3 overflow-visible">
      <line
        x1="0"
        y1="7"
        x2="15"
        y2="7"
        stroke="#f5a524"
        strokeWidth="2"
        strokeDasharray="3.5 2.5"
        className={active ? 'sflow-dash-amber' : ''}
      />
      <polygon points="13,3 21,7 13,11" fill="#fbbf24" />
    </svg>
  </div>
);

export const SignalFlowLinkDiagram: React.FC<SignalFlowLinkDiagramProps> = ({
  channels,
  selectedChId = 1,
  matrixMr32,
  outputDevices = [],
  multiOutputRoutes = [],
  onSelectChannel,
  onUpdateChannel,
  onOpenEffectsSlot,
  onOpenConnect,
  onNavigatePage,
  onSwitchToClassicPatchbay,
  compact = false,
  onRegisterLiveTick,
}) => {
  const ledRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const inBarRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const auxBarRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const rtaBarRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const selIdRef = useRef(selectedChId);
  selIdRef.current = selectedChId;

  const [flowOpts, setFlowOpts] = useState(() => audioEngine.getSignalFlowOptions());
  const [inBank, setInBank] = useState<'1-12' | '13-24' | '25-32'>('1-12');
  const [layerTab, setLayerTab] = useState<LayerTab>('1-24');
  const [clockText, setClockText] = useState(() => {
    const d = new Date();
    return d.toLocaleTimeString('vi-VN', { hour12: false });
  });

  useEffect(() => {
    if (compact) return;
    const t = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString('vi-VN', { hour12: false }));
    }, 1000);
    return () => window.clearInterval(t);
  }, [compact]);

  const inputRange = useMemo(() => {
    if (inBank === '13-24') return [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
    if (inBank === '25-32') return [25, 26, 27, 28, 29, 30, 31, 32];
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  }, [inBank]);

  const inputChs = useMemo(
    () =>
      inputRange
        .map((id) => channels.find((c) => c.id === id))
        .filter((c): c is MixerChannel => Boolean(c)),
    [channels, inputRange],
  );

  const selCh = channels.find((c) => c.id === selectedChId) || channels[0];
  const masterCh = channels.find((c) => c.id === MASTER_CH_ID);
  const fx1Ch = channels.find((c) => c.id === 33);
  const fx2Ch = channels.find((c) => c.id === 34);
  const soloCount = channels.filter((c) => c.solo).length;
  const activeMuteGroups = useMemo(
    () => channels.filter((c) => c.kind === 'input' && c.mute).length,
    [channels],
  );
  const activeMtxCount = useMemo(() => {
    if (!matrixMr32) return 0;
    return Object.values(matrixMr32.buses).filter((b) => !b.mute).length;
  }, [matrixMr32]);

  const handleToggleChannelEqMode = (mode: 'PEQ' | 'EQ15') => {
    audioEngine.setChannelEqMode(mode);
    setFlowOpts(audioEngine.getSignalFlowOptions());
    // Trigger channel DSP gain refresh immediately after topology switch
    if (selCh && onUpdateChannel) {
      onUpdateChannel(selCh.id, { eqOn: selCh.eqOn });
    }
  };

  const handleToggleAuxMonTap = (mode: 'PRE' | 'POST') => {
    audioEngine.setAuxMonTapMode(mode);
    setFlowOpts(audioEngine.getSignalFlowOptions());
  };

  const handleToggleFxToAux = () => {
    audioEngine.setFxReturnToAuxEnabled(!flowOpts.fxReturnToAuxEnabled);
    setFlowOpts(audioEngine.getSignalFlowOptions());
  };

  const setLed = (key: string) => (el: HTMLSpanElement | null) => {
    if (el) ledRefs.current.set(key, el);
    else ledRefs.current.delete(key);
  };

  useEffect(() => {
    const lastBucket = new Map<string, number>();
    const lastInBar = new Map<number, number>();
    const lastAuxBar = new Map<number, number>();
    const lastRtaBar = new Map<number, number>();

    const paintOrb = (key: string, sigPct: number, isMuted = false) => {
      const el = ledRefs.current.get(key);
      if (!el) return;
      const norm = isMuted ? 0 : Math.max(0, Math.min(1, sigPct / 100));
      const bucket = isMuted ? -2 : norm < 0.04 ? -1 : Math.round(norm * 10);
      if (lastBucket.get(key) === bucket) return;
      lastBucket.set(key, bucket);

      if (isMuted || norm < 0.04) {
        el.classList.remove('mx4d-led-on');
        el.classList.add('mx4d-led-off');
        el.style.transform = '';
      } else {
        el.classList.remove('mx4d-led-off');
        el.classList.add('mx4d-led-on');
        el.style.transform = `scale(${(0.92 + norm * 0.2).toFixed(2)})`;
      }
    };

    onRegisterLiveTick((info) => {
      const chs = channelsRef.current;
      const curSel = chs.find((c) => c.id === selIdRef.current) || chs[0];
      const curMaster = chs.find((c) => c.id === MASTER_CH_ID);
      const selLvl = info.chLevels.get(selIdRef.current) ?? info.selectedInPct ?? 0;
      const masterLvl = info.masterLevelPct ?? 0;
      const masterGr = Math.abs(info.masterGrDb ?? 0);

      inBarRefs.current.forEach((el, chId) => {
        const c = chs.find((x) => x.id === chId);
        const pct = c?.mute ? 5 : Math.max(10, Math.min(100, Math.round(info.chLevels.get(chId) ?? 12)));
        if (lastInBar.get(chId) !== pct) {
          lastInBar.set(chId, pct);
          el.style.height = `${pct}%`;
          el.style.opacity = c?.mute ? '0.25' : '1';
        }
      });

      auxBarRefs.current.forEach((el, idx) => {
        const lv = info.chLevels.get(36 + idx) ?? masterLvl * (0.4 + ((idx % 4) * 0.1));
        const pct = Math.max(10, Math.min(100, Math.round(lv)));
        if (lastAuxBar.get(idx) !== pct) {
          lastAuxBar.set(idx, pct);
          el.style.height = `${pct}%`;
        }
      });

      rtaBarRefs.current.forEach((el, idx) => {
        const curve = [0.45, 0.72, 0.92, 1.0, 0.86, 0.7, 0.56, 0.38][idx] ?? 0.5;
        const pct = Math.max(12, Math.min(100, Math.round(masterLvl * curve + (idx % 2) * 6)));
        if (lastRtaBar.get(idx) !== pct) {
          lastRtaBar.set(idx, pct);
          el.style.height = `${pct}%`;
        }
      });

      const mMute = Boolean(curMaster?.mute);
      paintOrb('st-preamp', selLvl, Boolean(curSel?.mute));
      paintOrb('st-gate', curSel?.gateOn ? selLvl : 0, !curSel?.gateOn);
      paintOrb('st-comp', curSel?.compOn || curSel?.deEsserOn ? selLvl : 0, !(curSel?.compOn || curSel?.deEsserOn));
      paintOrb('st-eq', curSel?.eqOn ? selLvl : 0, !curSel?.eqOn);
      paintOrb('st-fader', selLvl, Boolean(curSel?.mute));
      paintOrb('main-out', masterLvl, mMute);
      paintOrb('master-lim', masterGr > 0.2 ? Math.min(100, masterGr * 22) : masterLvl * 0.45, mMute);
      paintOrb('fx-1', info.fxInLevels?.[1] ?? info.chLevels.get(33) ?? 0, Boolean(fx1Ch?.mute));
      paintOrb('fx-2', info.fxInLevels?.[2] ?? info.chLevels.get(34) ?? 0, Boolean(fx2Ch?.mute));
      paintOrb('soundcard-out', masterLvl, mMute);
    });

    return () => onRegisterLiveTick(null);
  }, [fx1Ch?.mute, fx2Ch?.mute, onRegisterLiveTick]);

  const activeRoutes = multiOutputRoutes.filter((r) => r.enabled);
  const primaryOutDev = outputDevices.find((d) => d.isDefault) || outputDevices[0] || null;
  const hasConnectedOutput = activeRoutes.length > 0 || Boolean(primaryOutDev);
  const outDeviceLabel =
    activeRoutes.length > 1
      ? `${activeRoutes[0].label} +${activeRoutes.length - 1}`
      : activeRoutes.length === 1
        ? activeRoutes[0].label
        : primaryOutDev
          ? primaryOutDev.shortLabel || primaryOutDev.label
          : 'Amp / Loa';

  const Orb: React.FC<{ id: string; color: string; size?: number }> = ({
    id,
    color,
    size = 7,
  }) => (
    <span
      ref={setLed(id)}
      style={{ '--c': color, width: `${size}px`, height: `${size}px` } as React.CSSProperties}
      className="mx4d-led mx4d-led-on shrink-0"
    />
  );

  const panAngle = ((selCh?.pan ?? 0) / 100) * 135;

  const handleLayerSelect = (tab: LayerTab) => {
    setLayerTab(tab);
    if (tab === '1-24') {
      setInBank('1-12');
      onSelectChannel?.(1);
    } else if (tab === '25-32') {
      setInBank('25-32');
      onSelectChannel?.(25);
    } else if (tab === 'FX RTN') {
      onSelectChannel?.(33);
    } else if (tab === 'BUS') {
      onSelectChannel?.(37);
    } else if (tab === 'MATRIX') {
      onNavigatePage?.('MATRIX');
    }
  };

  const cardBase =
    'rounded-lg border relative flex flex-col justify-between transition-all min-w-0';
  const blueCard =
    'bg-gradient-to-b from-[#0f1d35]/95 to-[#070d18]/98 border-[#2f8cff]/55 shadow-[0_0_12px_rgba(47,140,255,0.16),inset_0_1px_0_rgba(147,197,253,0.18)]';
  const goldCard =
    'bg-gradient-to-b from-[#2b2010]/95 to-[#0f0b06]/98 border-[#f5a524]/65 shadow-[0_0_12px_rgba(245,165,36,0.18),inset_0_1px_0_rgba(253,224,71,0.18)]';
  const offCard = 'bg-[#080d16]/90 border-slate-700/60 opacity-75 hover:opacity-100';

  return (
    <div
      className={
        compact
          ? 'w-full h-full flex flex-col gap-1 overflow-x-auto overflow-y-hidden px-1 py-0.5 no-scrollbar rounded-md bg-gradient-to-b from-[#070c16] to-[#04070d]'
          : 'rounded-xl border border-[#2f8cff]/30 bg-[radial-gradient(ellipse_at_top,#0c1930_0%,#060a12_55%,#04060b_100%)] p-2.5 flex flex-col gap-2 shrink-0 overflow-x-auto shadow-[0_14px_36px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(148,197,255,0.12)]'
      }
    >
      {/* HEADER */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2f8cff]/20 pb-1.5 min-w-[920px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="leading-tight">
              <h2 className="font-black tracking-wider text-white text-[13px] leading-none">
                SƠ ĐỒ LIÊN KẾT MIXER
              </h2>
              <div className="text-[7px] font-bold tracking-[0.18em] text-[#f5a524] mt-0.5">
                SIGNAL FLOW • SƠ ĐỒ ĐƯỜNG TÍN HIỆU
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[6.8px] font-mono-tech font-bold bg-[#2f8cff]/20 border border-[#2f8cff]/55 text-sky-100">
              {selCh?.code} {selCh?.name}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[6.5px] font-bold bg-emerald-500/15 border border-emerald-400/45 text-emerald-200">
              True-Bypass · Chống nghẹt tiếng
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenConnect?.()}
              className={`px-2.5 py-1 rounded-full text-[6.8px] font-extrabold flex items-center gap-1.5 cursor-pointer border transition ${
                hasConnectedOutput
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-100'
                  : 'bg-amber-500/15 border-amber-400/60 text-amber-100'
              }`}
            >
              <Orb id="soundcard-out" color={hasConnectedOutput ? '#22c55e' : '#f5a524'} size={7} />
              <span className="max-w-[140px] truncate">{outDeviceLabel}</span>
            </button>
            {onSwitchToClassicPatchbay && (
              <button
                type="button"
                onClick={onSwitchToClassicPatchbay}
                className="px-2.5 py-1 rounded-full text-[6.8px] font-extrabold bg-white/5 border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                Patchbay dây
              </button>
            )}
          </div>
        </div>
      )}

      {/* MAIN BLUEPRINT BODY */}
      <div
        className={`flex flex-col relative ${
          compact ? 'gap-1 flex-1 min-h-0 justify-between min-w-[780px]' : 'gap-1.5 min-w-[980px]'
        }`}
      >
        {/* ============ ROW 1: MAIN SIGNAL (12 STAGES) ============ */}
        <div className="flex items-stretch gap-0.5">
          {/* 1. INPUT (XLR / TRS) */}
          <div className={`${cardBase} ${blueCard} ${compact ? 'w-[78px] p-1' : 'w-[96px] p-1.5'} shrink-0`}>
            <div className="text-center leading-none">
              <div className="text-[7px] font-black text-amber-300 tracking-wide">INPUT</div>
              <div className="text-[5.2px] text-sky-200/80 font-mono-tech">XLR / TRS</div>
            </div>
            <div className={`grid grid-cols-6 gap-[2px] my-0.5 px-0.5 py-0.5 rounded bg-black/60 border border-white/10 ${compact ? 'h-[26px]' : 'h-[36px]'} items-end`}>
              {inputChs.slice(0, 12).map((c) => {
                const isSel = c.id === selectedChId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectChannel?.(c.id)}
                    title={`${c.code} ${c.name}`}
                    className={`h-full flex items-end justify-center rounded-[1px] cursor-pointer ${
                      isSel ? 'ring-1 ring-amber-400 bg-amber-500/20' : ''
                    }`}
                  >
                    <div
                      ref={(el) => {
                        if (el) inBarRefs.current.set(c.id, el);
                        else inBarRefs.current.delete(c.id);
                      }}
                      className="w-full rounded-t-[1px] bg-gradient-to-t from-emerald-400 via-[#2f8cff] to-sky-100"
                      style={{ height: '24%' }}
                    />
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-[2px]">
              {(['1-12', '13-24', '25-32'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setInBank(b)}
                  className={`py-[1px] rounded text-[4.8px] font-mono-tech font-bold cursor-pointer border ${
                    inBank === b
                      ? 'bg-[#2f8cff]/40 border-sky-300 text-white'
                      : 'bg-black/45 border-white/10 text-slate-400'
                  }`}
                >
                  {b === '1-12' ? '1–12' : b === '13-24' ? '13–24' : '25–32'}
                </button>
              ))}
            </div>
          </div>

          <FlowArrowBlue compact={compact} />

          {/* 2. PREAMP (Gain, +48V, PAD -20dB, Ø Phase, HPF) */}
          <div className={`${cardBase} ${blueCard} ${compact ? 'w-[86px] p-1' : 'w-[108px] p-1.5'} shrink-0`}>
            <div className="flex items-center justify-between leading-none">
              <span className="text-[7px] font-black text-sky-200 tracking-wide">PREAMP</span>
              <Orb id="st-preamp" color="#2f8cff" size={compact ? 5.5 : 7} />
            </div>
            <div className="text-[5.2px] font-mono-tech text-amber-200 text-center leading-tight my-0.5">
              GAIN {selCh?.gain >= 0 ? `+${selCh.gain}` : selCh?.gain ?? 0} dB
            </div>
            <div className="grid grid-cols-2 gap-[2px]">
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { phantom48v: !selCh.phantom48v })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.phantom48v
                    ? 'bg-amber-500/35 border-amber-300 text-amber-100'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                +48V
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { preampPad20: !selCh.preampPad20 })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.preampPad20
                    ? 'bg-rose-500/30 border-rose-300 text-rose-100'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                PAD -20
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { phase: !selCh.phase })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.phase
                    ? 'bg-sky-500/35 border-sky-300 text-white'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                Ø Phase
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { hpfOn: !selCh.hpfOn })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.hpfOn
                    ? 'bg-cyan-500/35 border-cyan-300 text-cyan-100'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                HPF {selCh?.hpfOn ? `${selCh.hpfFreq ?? 100}` : 'OFF'}
              </button>
            </div>
            {!compact && (
              <div className="text-[4.8px] text-slate-400 text-center leading-tight mt-0.5">
                Lọc tạp âm trầm trước Gate/Comp
              </div>
            )}
          </div>

          <FlowArrowBlue compact={compact} />

          {/* 3. GATE */}
          <button
            type="button"
            onClick={() => onUpdateChannel?.(selCh.id, { gateOn: !selCh.gateOn })}
            className={`${cardBase} ${selCh?.gateOn ? blueCard : offCard} ${
              compact ? 'w-[58px] p-1' : 'w-[74px] p-1.5'
            } shrink-0 cursor-pointer text-left`}
          >
            <div className="flex items-center justify-between w-full leading-none">
              <span className="text-[6.8px] font-black text-sky-200">GATE</span>
              <Orb id="st-gate" color="#22c55e" size={compact ? 5.5 : 6.5} />
            </div>
            <svg viewBox="0 0 60 30" className="w-full h-[26px] my-0.5 bg-black/50 rounded border border-white/10">
              <line x1="8" y1="24" x2="54" y2="24" stroke="#334155" strokeWidth="0.6" />
              <line x1="8" y1="6" x2="8" y2="24" stroke="#334155" strokeWidth="0.6" />
              <polyline
                points="8,24 24,24 28,14 54,4"
                fill="none"
                stroke={selCh?.gateOn ? '#facc15' : '#64748b'}
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <polyline
                points="8,24 24,24 28,14 54,4 54,24"
                fill={selCh?.gateOn ? 'rgba(34,197,94,0.22)' : 'rgba(100,116,139,0.12)'}
              />
            </svg>
            <div className="text-[5.2px] font-mono-tech text-center w-full text-emerald-200 leading-none">
              {selCh?.gateOn ? `${selCh.gateThr ?? -62} dB` : 'BYPASS'}
            </div>
          </button>

          <FlowArrowBlue active={Boolean(selCh?.gateOn || selCh?.compOn || selCh?.deEsserOn)} compact={compact} />

          {/* 4. COMPRESSOR / DE-ESSER */}
          <div
            className={`${cardBase} ${
              selCh?.compOn || selCh?.deEsserOn ? blueCard : offCard
            } ${compact ? 'w-[74px] p-1' : 'w-[92px] p-1.5'} shrink-0`}
          >
            <div className="flex items-center justify-between leading-none">
              <span className="text-[5.8px] font-black text-amber-200 truncate">COMP / DE-ESS</span>
              <Orb id="st-comp" color="#f5a524" size={compact ? 5.5 : 6.5} />
            </div>
            <svg viewBox="0 0 68 24" className="w-full h-[22px] my-0.5 bg-black/50 rounded border border-white/10">
              <line x1="6" y1="20" x2="62" y2="20" stroke="#334155" strokeWidth="0.6" />
              <polyline
                points="6,20 34,10 62,6"
                fill="none"
                stroke={selCh?.compOn ? '#f59e0b' : '#64748b'}
                strokeWidth="2"
              />
              <polyline
                points="6,20 34,10 62,6 62,20"
                fill={selCh?.compOn ? 'rgba(245,158,11,0.2)' : 'rgba(100,116,139,0.1)'}
              />
            </svg>
            <div className="grid grid-cols-2 gap-[2px]">
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { compOn: !selCh.compOn })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.compOn
                    ? 'bg-amber-500/35 border-amber-300 text-amber-100'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                COMP
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { deEsserOn: !selCh.deEsserOn })}
                className={`py-[1.5px] rounded text-[5px] font-extrabold border cursor-pointer ${
                  selCh?.deEsserOn
                    ? 'bg-sky-500/35 border-sky-300 text-sky-100'
                    : 'bg-black/50 border-white/10 text-slate-400'
                }`}
              >
                DE-ESS
              </button>
            </div>
          </div>

          <FlowArrowBlue active={Boolean(selCh?.eqOn)} compact={compact} />

          {/* 5. EQUALIZER (4-Band PEQ | 15-Band) */}
          <div
            className={`${cardBase} ${selCh?.eqOn ? blueCard : offCard} ${
              compact ? 'w-[76px] p-1' : 'w-[94px] p-1.5'
            } shrink-0`}
          >
            <button
              type="button"
              onClick={() => onUpdateChannel?.(selCh.id, { eqOn: !selCh.eqOn })}
              className="flex items-center justify-between w-full leading-none cursor-pointer"
            >
              <span className="text-[6.2px] font-black text-sky-200">EQUALIZER</span>
              <Orb id="st-eq" color="#38bdf8" size={compact ? 5.5 : 6.5} />
            </button>
            <svg viewBox="0 0 72 24" className="w-full h-[22px] my-0.5 bg-black/50 rounded border border-white/10">
              <line x1="0" y1="12" x2="72" y2="12" stroke="#334155" strokeWidth="0.6" strokeDasharray="2 2" />
              <path
                d="M 2 15 C 12 6, 22 20, 34 11 C 46 3, 56 17, 70 10"
                fill="none"
                stroke={selCh?.eqOn ? '#38bdf8' : '#64748b'}
                strokeWidth="2"
              />
              <circle cx="16" cy="12" r="1.8" fill="#60a5fa" />
              <circle cx="34" cy="11" r="1.8" fill="#22d3ee" />
              <circle cx="52" cy="12" r="1.8" fill="#a78bfa" />
            </svg>
            <div className="grid grid-cols-2 gap-[2px]">
              {(['PEQ', 'EQ15'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleToggleChannelEqMode(m)}
                  className={`py-[1.5px] rounded text-[4.8px] font-extrabold border cursor-pointer ${
                    flowOpts.channelEqMode === m
                      ? 'bg-[#2f8cff]/45 border-sky-200 text-white'
                      : 'bg-black/50 border-white/10 text-slate-400'
                  }`}
                >
                  {m === 'PEQ' ? '4-BAND' : '15-BAND'}
                </button>
              ))}
            </div>
          </div>

          <FlowArrowBlue compact={compact} />

          {/* 6. FADER CH (Gold highlight card matching diagram) */}
          <div
            className={`${cardBase} ${goldCard} ${
              compact ? 'w-[70px] p-1' : 'w-[86px] p-1.5'
            } shrink-0`}
          >
            <div className="flex items-center justify-between leading-none">
              <span className="text-[6.2px] font-black text-amber-200">FADER CH</span>
              <Orb id="st-fader" color="#f5a524" size={compact ? 5.5 : 6.5} />
            </div>
            <div className="flex items-center gap-1 my-0.5">
              <span className="text-[6.2px] font-mono-tech font-bold text-amber-100 w-6">
                {selCh?.fader ?? 0}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={selCh?.fader ?? 0}
                onChange={(e) => onUpdateChannel?.(selCh.id, { fader: Number(e.target.value) })}
                aria-label={`Âm lượng ${selCh?.code}`}
                style={{ '--c': '#f5a524' } as React.CSSProperties}
                className="mx4d-range flex-1 min-w-0"
              />
            </div>
            <div className="grid grid-cols-3 gap-[2px]">
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { solo: !selCh.solo })}
                className={`py-[1px] rounded text-[4.5px] font-black border cursor-pointer ${
                  selCh?.solo
                    ? 'bg-amber-400 text-slate-950 border-amber-200'
                    : 'bg-black/55 border-white/10 text-slate-400'
                }`}
              >
                SOLO
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { mute: !selCh.mute })}
                className={`py-[1px] rounded text-[4.5px] font-black border cursor-pointer ${
                  selCh?.mute
                    ? 'bg-rose-500 text-white border-rose-300'
                    : 'bg-black/55 border-white/10 text-slate-400'
                }`}
              >
                MUTE
              </button>
              <button
                type="button"
                onClick={() => onUpdateChannel?.(selCh.id, { mute: false })}
                className={`py-[1px] rounded text-[4.5px] font-black border cursor-pointer ${
                  !selCh?.mute
                    ? 'bg-emerald-500/80 text-slate-950 border-emerald-200'
                    : 'bg-black/55 border-white/10 text-slate-400'
                }`}
              >
                ON
              </button>
            </div>
          </div>

          <FlowArrowBlue active={!selCh?.mute} compact={compact} />

          {/* 7. PAN */}
          <div
            className={`${cardBase} ${blueCard} ${
              compact ? 'w-[54px] p-1' : 'w-[66px] p-1.5'
            } shrink-0 items-center`}
          >
            <div className="text-[6.2px] font-black text-sky-200 leading-none">PAN</div>
            <button
              type="button"
              onClick={() => {
                const cur = selCh?.pan ?? 0;
                const next = cur < -15 ? 0 : cur > 15 ? -60 : 60;
                onUpdateChannel?.(selCh.id, { pan: next });
              }}
              title="Nhấn để xoay nhanh L / C / R"
              className="w-7 h-7 my-0.5 rounded-full bg-radial from-slate-700 to-slate-950 border border-sky-400/55 flex items-center justify-center relative cursor-pointer"
            >
              <span
                className="block w-[2px] h-2.5 bg-amber-300 rounded-full origin-bottom -translate-y-1 transition-transform"
                style={{ transform: `translateY(-2px) rotate(${panAngle}deg)` }}
              />
            </button>
            <div className="text-[5px] font-mono-tech font-bold text-sky-100 leading-none">
              {(selCh?.pan ?? 0) === 0
                ? 'C'
                : (selCh?.pan ?? 0) < 0
                  ? `L${Math.abs(selCh.pan)}`
                  : `R${selCh.pan}`}
            </div>
          </div>

          <FlowArrowBlue active={!masterCh?.mute} compact={compact} />

          {/* 8. MAIN EQ / RTA */}
          <button
            type="button"
            onClick={() => onNavigatePage?.('HOME')}
            className={`${cardBase} ${blueCard} ${
              compact ? 'w-[68px] p-1' : 'w-[84px] p-1.5'
            } shrink-0 cursor-pointer text-center`}
          >
            <div className="text-[5.8px] font-black text-sky-200 leading-none">MAIN EQ / RTA</div>
            <div className="grid grid-cols-8 gap-[1.5px] items-end h-[24px] my-0.5 px-1 py-0.5 rounded bg-black/55 border border-white/10">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <div
                  key={idx}
                  ref={(el) => {
                    if (el) rtaBarRefs.current.set(idx, el);
                    else rtaBarRefs.current.delete(idx);
                  }}
                  className="w-full rounded-t-[1px] bg-gradient-to-t from-sky-500 via-cyan-300 to-emerald-300"
                  style={{ height: `${30 + (idx % 4) * 14}%` }}
                />
              ))}
            </div>
            <div className="text-[4.9px] font-mono-tech text-cyan-200 leading-none">PRO-Q 6B</div>
          </button>

          <FlowArrowBlue active={!masterCh?.mute} compact={compact} />

          {/* 9. LIMITER */}
          <div
            className={`${cardBase} ${goldCard} ${
              compact ? 'w-[60px] p-1' : 'w-[74px] p-1.5'
            } shrink-0`}
          >
            <div className="flex items-center justify-between leading-none">
              <span className="text-[6px] font-black text-amber-200">LIMITER</span>
              <Orb id="master-lim" color="#ff8a00" size={compact ? 5.5 : 6.5} />
            </div>
            <svg viewBox="0 0 60 24" className="w-full h-[22px] my-0.5 bg-black/50 rounded border border-white/10">
              <polyline
                points="6,20 34,9 54,9"
                fill="none"
                stroke="#f97316"
                strokeWidth="2.2"
              />
              <polyline
                points="6,20 34,9 54,9 54,20"
                fill="rgba(249,115,22,0.22)"
              />
            </svg>
            <div className="text-[4.8px] font-mono-tech text-amber-200 text-center leading-none">
              True-Peak -0.5dB
            </div>
          </div>

          <FlowArrowBlue active={!masterCh?.mute} compact={compact} />

          {/* 10. MAIN OUT L / R */}
          <div
            className={`${cardBase} ${blueCard} ${
              compact ? 'w-[56px] p-1' : 'w-[70px] p-1.5'
            } shrink-0 items-center`}
          >
            <div className="flex items-center gap-1 leading-none">
              <span className="text-[5.5px] font-black text-cyan-200">MAIN OUT</span>
              <Orb id="main-out" color="#22d3ee" size={compact ? 5 : 6} />
            </div>
            <div className="flex items-center justify-center gap-1.5 my-1">
              <span className="w-5 h-5 rounded-full bg-black/75 border border-sky-400/75 flex items-center justify-center text-[6px] font-black text-sky-200">
                L
              </span>
              <span className="w-5 h-5 rounded-full bg-black/75 border border-sky-400/75 flex items-center justify-center text-[6px] font-black text-sky-200">
                R
              </span>
            </div>
            <div className="text-[4.8px] text-slate-300 leading-none">XLR Chính</div>
          </div>

          <FlowArrowBlue active={!masterCh?.mute} compact={compact} />

          {/* 11. DRIVE / CROSSOVER */}
          <button
            type="button"
            onClick={() => onOpenConnect?.()}
            className={`${cardBase} ${blueCard} ${
              compact ? 'w-[66px] p-1' : 'w-[82px] p-1.5'
            } shrink-0 cursor-pointer`}
          >
            <div className="text-[5.4px] font-black text-sky-200 text-center leading-none">
              DRIVE / X-OVER
            </div>
            <svg viewBox="0 0 68 24" className="w-full h-[22px] my-0.5 bg-black/55 rounded border border-white/10">
              <path d="M 2 6 L 18 6 C 24 6, 26 20, 32 20" fill="none" stroke="#38bdf8" strokeWidth="1.8" />
              <path d="M 16 20 C 22 20, 25 6, 34 6 C 43 6, 46 20, 52 20" fill="none" stroke="#22c55e" strokeWidth="1.8" />
              <path d="M 36 20 C 42 20, 44 6, 50 6 L 66 6" fill="none" stroke="#ef4444" strokeWidth="1.8" />
            </svg>
            <div className="text-[4.6px] font-mono-tech text-slate-200 text-center leading-none">
              LOW · MID · HIGH
            </div>
          </button>

          <FlowArrowBlue active={!masterCh?.mute} compact={compact} />

          {/* 12. AMP / LOA */}
          <button
            type="button"
            onClick={() => onOpenConnect?.()}
            className={`${cardBase} ${blueCard} flex-1 ${
              compact ? 'min-w-[60px] p-1' : 'min-w-[78px] p-1.5'
            } cursor-pointer items-center`}
          >
            <div className="text-[6px] font-black text-amber-200 leading-none">AMP / LOA</div>
            <svg viewBox="0 0 56 26" className="w-full h-[22px] my-0.5">
              <rect x="2" y="10" width="28" height="13" rx="2" fill="#111827" stroke="#64748b" strokeWidth="1" />
              <circle cx="9" cy="16.5" r="2.5" fill="#38bdf8" />
              <circle cx="21" cy="16.5" r="2.5" fill="#f5a524" />
              <rect x="35" y="2" width="17" height="22" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="1" />
              <circle cx="43.5" cy="8.5" r="3" fill="#1e293b" stroke="#94a3b8" strokeWidth="0.8" />
              <circle cx="43.5" cy="17.5" r="4.5" fill="#1e293b" stroke="#94a3b8" strokeWidth="0.8" />
            </svg>
            <div className="text-[4.7px] text-emerald-200 truncate max-w-full leading-none">
              {outDeviceLabel}
            </div>
          </button>
        </div>

        {/* DASHED AMBER CONNECTOR BAR: SENDS DOWN & FX RETURN -> MAIN */}
        <div className="flex items-center justify-between px-4 h-3.5 text-[5.2px] font-mono-tech font-bold text-amber-300/95">
          <div className="flex items-center gap-1">
            <span className="inline-block w-14 border-t-[1.8px] border-dashed border-amber-400/80" />
            <span>SENDS (từ Fader CH / Pan)</span>
          </div>
          <div className="flex items-center gap-1">
            <span>FX RETURN → MAIN (trước MAIN EQ / RTA)</span>
            <span className="inline-block w-3 h-3 rounded-full bg-amber-500/20 border border-amber-400/70 flex items-center justify-center text-[7px] text-amber-200 mx4d-return-arrow">
              ↑
            </span>
          </div>
        </div>

        {/* ============ ROW 2: BUS/AUX -> FX SEND -> MATRIX -> FX RETURN ============ */}
        <div className="flex items-stretch gap-1">
          {/* BUS / AUX 1-8 */}
          <div className={`${cardBase} ${goldCard} flex-[1.25] ${compact ? 'p-1' : 'p-1.5'}`}>
            <div className="flex items-center justify-between leading-none">
              <span className="text-[6.2px] font-black text-amber-200">BUS / AUX 1–8</span>
              <div className="flex items-center gap-0.5">
                {(['PRE', 'POST'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleToggleAuxMonTap(m)}
                    className={`px-1 py-[1px] rounded text-[4.6px] font-extrabold border cursor-pointer ${
                      flowOpts.auxMonTapMode === m
                        ? 'bg-emerald-500/35 border-emerald-300 text-emerald-100'
                        : 'bg-black/50 border-white/10 text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-8 gap-[3px] items-end h-[24px] my-0.5 px-1 py-0.5 rounded bg-black/55 border border-white/10">
              {AUX_ITEMS.map((idx) => (
                <div
                  key={idx}
                  ref={(el) => {
                    if (el) auxBarRefs.current.set(idx, el);
                    else auxBarRefs.current.delete(idx);
                  }}
                  className="w-full rounded-t-[1px] bg-gradient-to-t from-emerald-500 via-amber-400 to-rose-400"
                  style={{ height: `${28 + (idx % 3) * 18}%` }}
                />
              ))}
            </div>
            <div className="text-[4.8px] text-amber-100/80 leading-none truncate">
              Monitor, livestream, ghi hình… → BUS OUT 1–8
            </div>
          </div>

          <FlowArrowAmber compact={compact} />

          {/* FX SEND (DELAY / REVERB) */}
          <div className={`${cardBase} ${goldCard} flex-[1.2] ${compact ? 'p-1' : 'p-1.5'}`}>
            <div className="text-[6.2px] font-black text-amber-200 leading-none">
              FX SEND <span className="text-[4.8px] font-mono-tech text-amber-300/75">(POST-FADER)</span>
            </div>
            <div className="grid grid-cols-2 gap-1 my-0.5">
              <button
                type="button"
                onClick={() => onOpenEffectsSlot?.(2)}
                className="rounded border border-amber-400/55 bg-black/55 px-1 py-0.5 flex items-center justify-between cursor-pointer hover:border-amber-200"
              >
                <div className="text-left leading-none">
                  <div className="text-[5.5px] font-black text-amber-100">DELAY</div>
                  <div className="text-[4.4px] text-amber-300/80">FX2</div>
                </div>
                <Orb id="fx-2" color="#f5a524" size={6} />
              </button>
              <button
                type="button"
                onClick={() => onOpenEffectsSlot?.(1)}
                className="rounded border border-sky-400/55 bg-black/55 px-1 py-0.5 flex items-center justify-between cursor-pointer hover:border-sky-200"
              >
                <div className="text-left leading-none">
                  <div className="text-[5.5px] font-black text-sky-100">REVERB</div>
                  <div className="text-[4.4px] text-sky-300/80">FX1</div>
                </div>
                <Orb id="fx-1" color="#38bdf8" size={6} />
              </button>
            </div>
            <div className="text-[4.8px] text-slate-300 leading-none truncate">
              Gửi tín hiệu vang Delay / Reverb
            </div>
          </div>

          <FlowArrowAmber compact={compact} />

          {/* MATRIX */}
          <button
            type="button"
            onClick={() => onNavigatePage?.('MATRIX')}
            className={`${cardBase} ${blueCard} flex-[1.05] ${compact ? 'p-1' : 'p-1.5'} cursor-pointer text-left`}
          >
            <div className="flex items-center justify-between w-full leading-none">
              <span className="text-[6.2px] font-black text-sky-200">MATRIX</span>
              <span className="text-[4.8px] font-mono-tech text-cyan-200">
                {activeMtxCount}/6 ON
              </span>
            </div>
            <div className="grid grid-cols-6 gap-[2px] my-0.5 p-1 rounded bg-black/55 border border-white/10">
              {Array.from({ length: 18 }).map((_, i) => (
                <span
                  key={i}
                  className={`h-[4.5px] rounded-[1px] ${
                    (i * 7) % 3 === 0 ? 'bg-sky-400/90' : (i * 5) % 4 === 0 ? 'bg-amber-400/75' : 'bg-slate-700/70'
                  }`}
                />
              ))}
            </div>
            <div className="text-[4.8px] text-sky-100/80 leading-none truncate">
              Trộn Bus / Aux / Main → MATRIX OUT
            </div>
          </button>

          <FlowArrowAmber compact={compact} />

          {/* FX RETURN */}
          <div className={`${cardBase} ${goldCard} flex-[1.1] ${compact ? 'p-1' : 'p-1.5'}`}>
            <div className="flex items-center justify-between leading-none">
              <span className="text-[6.2px] font-black text-amber-200">FX RETURN</span>
              <button
                type="button"
                onClick={handleToggleFxToAux}
                className={`px-1 py-[1px] rounded text-[4.6px] font-extrabold border cursor-pointer ${
                  flowOpts.fxReturnToAuxEnabled
                    ? 'bg-amber-500/40 border-amber-200 text-white'
                    : 'bg-black/55 border-white/15 text-slate-400'
                }`}
              >
                AUX {flowOpts.fxReturnToAuxEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1 my-0.5">
              <button
                type="button"
                onClick={() => onSelectChannel?.(33)}
                className="rounded border border-white/15 bg-black/60 py-0.5 text-center cursor-pointer hover:border-amber-300"
              >
                <div className="text-[5px] font-bold text-amber-100">FX RTN 1</div>
              </button>
              <button
                type="button"
                onClick={() => onSelectChannel?.(34)}
                className="rounded border border-white/15 bg-black/60 py-0.5 text-center cursor-pointer hover:border-amber-300"
              >
                <div className="text-[5px] font-bold text-amber-100">FX RTN 2</div>
              </button>
            </div>
            <div className="text-[4.8px] text-amber-200/90 leading-none truncate">
              Trả thẳng về MAIN L/R (Chống hú AUX)
            </div>
          </div>
        </div>

        {/* ============ ROW 3: UTILITY MODULES & LEGEND (Full Mode) ============ */}
        {!compact && (
          <div className="grid grid-cols-12 gap-1.5 pt-0.5">
            {/* LAYER & ĐIỀU KHIỂN KÊNH */}
            <div className={`${cardBase} bg-[#080f1c]/95 border-[#2f8cff]/35 p-1.5 col-span-5`}>
              <div className="flex items-center justify-between leading-none mb-1">
                <span className="text-[6.2px] font-black text-amber-200 tracking-wide">
                  LAYER & ĐIỀU KHIỂN KÊNH
                </span>
                <span className="text-[4.9px] text-slate-400">
                  Muted: {activeMuteGroups}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(['1-24', '25-32', 'FX RTN', 'BUS', 'MATRIX'] as LayerTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => handleLayerSelect(tab)}
                    className={`px-2 py-0.5 rounded text-[5.4px] font-black border cursor-pointer ${
                      layerTab === tab
                        ? 'bg-[#2f8cff]/35 border-sky-300 text-white'
                        : 'bg-black/50 border-white/15 text-slate-300 hover:border-sky-400/50'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
                <span className="px-1.5 py-0.5 rounded text-[5px] font-bold bg-black/45 border border-white/15 text-slate-300 ml-auto">
                  DCA · MUTE GRP
                </span>
              </div>
              <div className="flex items-center justify-between mt-1 text-[4.8px] text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="flex items-center gap-0.5"><i className="w-2 h-1.5 rounded-[1px] bg-amber-400 inline-block" />SEL</span>
                  <span className="flex items-center gap-0.5"><i className="w-2 h-1.5 rounded-[1px] bg-sky-400 inline-block" />SOLO</span>
                  <span className="flex items-center gap-0.5"><i className="w-2 h-1.5 rounded-[1px] bg-rose-500 inline-block" />MUTE</span>
                  <span className="flex items-center gap-0.5"><i className="w-2 h-1.5 rounded-[1px] bg-emerald-400 inline-block" />ON</span>
                </div>
                <span className="truncate">Preamp → Gate → Comp/De-Ess → EQ → Fader → Pan</span>
              </div>
            </div>

            {/* SOLO / PFL */}
            <div className={`${cardBase} bg-[#080f1c]/95 border-emerald-500/35 p-1.5 col-span-2`}>
              <div className="text-[6px] font-black text-amber-200 leading-none mb-1">
                SOLO / PFL – KIỂM TRA
              </div>
              <div className="grid grid-cols-3 gap-1 my-0.5">
                <span className="py-1 rounded text-[5.2px] font-black text-center bg-black/55 border border-emerald-400/40 text-emerald-200">
                  PFL
                </span>
                <span className="py-1 rounded text-[5.2px] font-black text-center bg-black/55 border border-sky-400/40 text-sky-200">
                  AFL
                </span>
                <span
                  className={`py-1 rounded text-[5.2px] font-black text-center border ${
                    soloCount > 0
                      ? 'bg-amber-400 border-amber-200 text-slate-950'
                      : 'bg-black/55 border-amber-400/40 text-amber-200'
                  }`}
                >
                  {soloCount > 0 ? `SOLO ${soloCount}` : 'SOLO'}
                </span>
              </div>
              <div className="text-[4.6px] text-slate-400 leading-tight">
                Nghe kiểm tra qua Phones không ảnh hưởng loa chính
              </div>
            </div>

            {/* MONITOR / PHONES / TALKBACK */}
            <div className={`${cardBase} bg-[#080f1c]/95 border-emerald-500/35 p-1.5 col-span-3`}>
              <div className="text-[6px] font-black text-emerald-200 leading-none mb-1">
                MONITOR / PHONES / TALKBACK
              </div>
              <div className="flex items-center justify-around my-0.5 text-[5px] text-slate-200">
                <div className="flex flex-col items-center">
                  <span className="text-[11px] leading-none">🎧</span>
                  <span>Phones</span>
                </div>
                <span className="text-emerald-400 font-black">→</span>
                <div className="flex flex-col items-center">
                  <span className="text-[11px] leading-none">🔊</span>
                  <span>Monitor</span>
                </div>
                <span className="text-emerald-400 font-black">→</span>
                <div className="flex flex-col items-center">
                  <span className="text-[11px] leading-none">🎙</span>
                  <span>Talkback</span>
                </div>
              </div>
              <div className="text-[4.6px] text-slate-400 text-center leading-tight">
                Tai nghe · Loa kiểm phòng · Mic TB sân khấu
              </div>
            </div>

            {/* USB / SD RECORDER */}
            <div className={`${cardBase} bg-[#080f1c]/95 border-emerald-500/35 p-1.5 col-span-2`}>
              <div className="text-[6px] font-black text-sky-200 leading-none mb-1">
                USB / SD RECORDER
              </div>
              <div className="flex items-center justify-between gap-1 my-0.5">
                <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[5px] font-bold text-slate-200">
                  USB / SD
                </span>
                <span className="font-mono-tech font-bold text-[8.5px] text-amber-200 tracking-wider">
                  {clockText}
                </span>
              </div>
              <div className="text-[4.6px] text-slate-400 leading-tight">
                Ghi âm / phát nhạc trực tiếp
              </div>
            </div>
          </div>
        )}

        {/* FOOTER LEGEND */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-white/10 ${
            compact ? 'text-[4.6px]' : 'text-[5.5px]'
          }`}
        >
          <div className="text-slate-400 font-mono-tech truncate">
            INPUT → PREAMP (+HPF) → GATE → COMP/DE-ESS → EQ → FADER → PAN → MAIN EQ/RTA → LIMITER → MAIN OUT → X-OVER → AMP/LOA
          </div>
          <div className="flex items-center gap-3 shrink-0 font-bold">
            <span className="flex items-center gap-1 text-sky-200">
              <span className="inline-block w-4 h-[2px] bg-[#2f8cff]" />
              Tín hiệu chính
            </span>
            <span className="flex items-center gap-1 text-amber-200">
              <span className="inline-block w-4 border-t-[2px] border-dashed border-[#f5a524]" />
              Gửi phụ (FX/Bus/Matrix)
            </span>
            <span className="flex items-center gap-1 text-emerald-200">
              <span className="inline-block w-4 h-[2px] bg-[#22c55e]" />
              Kiểm tra (Mon/Solo)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
