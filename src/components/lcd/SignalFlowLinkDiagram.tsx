import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MASTER_CH_ID } from '../../data/consolePresets';
import { MatrixMr32State, MixerChannel, MultiOutputRoute, ScannedOutputDevice } from '../../types/mixer';
import { MeterTickPayload } from './MetersHomeView';

export interface SignalFlowLinkDiagramProps {
  channels: MixerChannel[];
  selectedChId?: number;
  matrixMr32?: MatrixMr32State;
  outputDevices?: ScannedOutputDevice[];
  multiOutputRoutes?: MultiOutputRoute[];
  onSelectChannel?: (chId: number) => void;
  onOpenEffectsSlot?: (slotId: 1 | 2 | 3 | 4) => void;
  onOpenConnect?: () => void;
  onNavigatePage?: (page: 'HOME' | 'AUTOFBE' | 'EFFECTS' | 'MATRIX' | 'CONNECT' | 'SETUP') => void;
  onSwitchToClassicPatchbay?: () => void;
  onRegisterLiveTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const FX_MODULES: {
  slot: 1 | 2 | 3 | 4;
  chId: number;
  title: string;
  tag: string;
  defaultOn: boolean;
}[] = [
  { slot: 1, chId: 33, title: 'REVERB', tag: 'FX1', defaultOn: true },
  { slot: 2, chId: 34, title: 'DELAY', tag: 'FX2', defaultOn: true },
  { slot: 3, chId: 35, title: 'CHORUS', tag: 'FX3', defaultOn: false },
  { slot: 4, chId: 36, title: 'PLATE', tag: 'FX4', defaultOn: false },
];

const AUX_ITEMS = [1, 2, 3, 4, 5, 6, 7, 8];
const MON_ITEMS = [1, 2, 3, 4, 5, 6];

/* Clean inline 3D-lit hardware vector glyphs matching the reference diagram */
const GlyphMicJack: React.FC = () => (
  <svg viewBox="0 0 64 20" className="w-12 h-4 mx-auto" fill="none" aria-hidden="true">
    <rect x="6" y="2" width="7" height="10" rx="3.5" fill="#bae6fd" />
    <path d="M4 9a5.5 5.5 0 0 0 11 0M9.5 14.5v3.5M6.5 18h6" stroke="#7dd3fc" strokeWidth="1.4" strokeLinecap="round" />
    <line x1="22" y1="10" x2="29" y2="10" stroke="#38bdf8" strokeWidth="1.4" strokeLinecap="round" />
    <g stroke="#e0f2fe" strokeWidth="1.4" strokeLinecap="round">
      <rect x="36" y="7" width="4" height="10" rx="1" fill="#38bdf8" stroke="none" />
      <path d="M38 2.5v4.5" />
      <rect x="44" y="7" width="4" height="10" rx="1" fill="#38bdf8" stroke="none" />
      <path d="M46 2.5v4.5" />
      <rect x="52" y="7" width="4" height="10" rx="1" fill="#7dd3fc" stroke="none" />
      <path d="M54 2.5v4.5" />
    </g>
  </svg>
);

const GlyphKnob: React.FC = () => (
  <svg viewBox="0 0 36 28" className="w-8 h-6" fill="none" aria-hidden="true">
    <circle cx="18" cy="14" r="11" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="50 24" transform="rotate(135 18 14)" opacity="0.85" />
    <circle cx="18" cy="14" r="7.5" fill="#0b1a30" stroke="#7dd3fc" strokeWidth="1.2" />
    <line x1="18" y1="14" x2="22" y2="9" stroke="#e0f2fe" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const GlyphHpf: React.FC = () => (
  <svg viewBox="0 0 40 28" className="w-9 h-6" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="36" height="22" rx="3" fill="#061322" stroke="#1e3a5f" strokeWidth="1" />
    <path d="M4 22h32M4 15h32M14 4v20M26 4v20" stroke="#16324f" strokeWidth="0.7" />
    <path d="M5 23 L13 21 C18 19 20 9 27 8 H36 V23 Z" fill="rgba(249,115,22,0.22)" />
    <path d="M5 23 C12 22 17 18 20 12 C22 8.5 25 8 36 8" stroke="#fb923c" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

const GlyphGate: React.FC = () => (
  <svg viewBox="0 0 40 28" className="w-9 h-6" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="36" height="22" rx="3" fill="#061322" stroke="#1e3a5f" strokeWidth="1" />
    <path d="M4 14h32" stroke="#38bdf8" strokeWidth="0.7" strokeDasharray="2 2" opacity="0.6" />
    <path d="M5 14 L9 14 L11 8 L13 20 L15 6 L17 22 L19 10 L21 18 L24 14 L35 14" stroke="#38bdf8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M19 14 L25 9 L35 14" stroke="#fb7185" strokeWidth="1.2" opacity="0.85" />
  </svg>
);

const GlyphComp: React.FC<{ soft?: boolean }> = ({ soft = false }) => (
  <svg viewBox="0 0 40 28" className="w-9 h-6" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="36" height="22" rx="3" fill="#041816" stroke="#145348" strokeWidth="1" />
    <path d="M6 22 L34 6" stroke="#1f5f52" strokeWidth="0.9" strokeDasharray="2 2" />
    <path
      d={soft ? 'M6 22 L18 15 C23 12 27 10 35 9' : 'M6 22 L20 13 C24 10 28 8 35 8'}
      stroke="#34d399"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const GlyphLimiter: React.FC = () => (
  <svg viewBox="0 0 40 28" className="w-9 h-6" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="36" height="22" rx="3" fill="#1c1206" stroke="#7c4a12" strokeWidth="1" />
    <line x1="6" y1="8" x2="34" y2="8" stroke="#fbbf24" strokeWidth="1" strokeDasharray="2 2" />
    <path d="M6 22 L22 8 H35" stroke="#fb923c" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 22 L22 8 H35 V23 H6 Z" fill="rgba(251,146,60,0.16)" />
  </svg>
);

const GlyphSliders: React.FC<{ color: string; count?: number }> = ({ color, count = 4 }) => {
  const xs = count === 3 ? [10, 20, 30] : count === 5 ? [6, 13, 20, 27, 34] : [8, 16, 24, 32];
  const knobs = count === 3 ? [17, 10, 14] : count === 5 ? [14, 9, 17, 11, 15] : [16, 10, 18, 12];
  return (
    <svg viewBox="0 0 40 28" className="w-9 h-6" fill="none" aria-hidden="true">
      {xs.map((x, i) => (
        <g key={x}>
          <line x1={x} y1="4" x2={x} y2="24" stroke="rgba(148,163,184,0.35)" strokeWidth="2" strokeLinecap="round" />
          <line x1={x} y1={knobs[i]} x2={x} y2="24" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
          <rect x={x - 3} y={knobs[i] - 2.5} width="6" height="5" rx="1.2" fill="#e2e8f0" stroke={color} strokeWidth="0.9" />
        </g>
      ))}
    </svg>
  );
};

const GlyphEqBars: React.FC<{ accent?: string }> = ({ accent = '#38bdf8' }) => {
  const bars = [10, 16, 12, 20, 15, 19, 11, 14, 17];
  return (
    <svg viewBox="0 0 48 24" className="w-11 h-5" fill="none" aria-hidden="true">
      {bars.map((h, i) => (
        <rect
          key={i}
          x={2 + i * 5}
          y={22 - h}
          width="3.2"
          height={h}
          rx="1"
          fill={accent}
          opacity={0.45 + (h / 24) * 0.55}
        />
      ))}
    </svg>
  );
};

const GlyphWave: React.FC<{ mode: 'reverb' | 'delay' | 'chorus' | 'plate'; active: boolean }> = ({ mode, active }) => {
  if (mode === 'plate') {
    return (
      <svg viewBox="0 0 44 24" className="w-11 h-6" fill="none" aria-hidden="true">
        <ellipse cx="22" cy="12" rx="16" ry="8" stroke={active ? '#fb923c' : '#64748b'} strokeWidth="1.4" opacity="0.7" />
        <ellipse cx="22" cy="12" rx="9" ry="4.8" stroke={active ? '#fdba74' : '#475569'} strokeWidth="1.5" />
      </svg>
    );
  }
  const stroke1 = active ? '#fb923c' : '#64748b';
  const stroke2 = active ? '#38bdf8' : '#475569';
  return (
    <svg viewBox="0 0 48 24" className="w-12 h-6" fill="none" aria-hidden="true">
      {mode === 'reverb' && (
        <>
          <path d="M2 12 C6 2 10 22 14 12 C18 4 22 20 26 12 C30 7 34 17 38 12 C42 10 44 14 46 12" stroke={stroke1} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M2 12 C7 19 11 5 16 12 C21 17 25 7 30 12 C35 15 40 9 46 12" stroke={stroke2} strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
        </>
      )}
      {mode === 'delay' && (
        <>
          <path d="M3 12 L7 3 L10 21 L13 12 L18 12 L21 6 L24 18 L27 12 L32 12 L34 8 L36 16 L38 12 L45 12" stroke={stroke1} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13 12 H44" stroke={stroke2} strokeWidth="0.9" strokeDasharray="2 3" opacity="0.65" />
        </>
      )}
      {mode === 'chorus' && (
        <>
          <path d="M2 12 Q8 3 14 12 T26 12 T38 12 T46 12" stroke={stroke1} strokeWidth="1.4" />
          <path d="M5 12 Q11 5 17 12 T29 12 T41 12" stroke={stroke2} strokeWidth="1.1" opacity="0.7" />
        </>
      )}
    </svg>
  );
};

const GlyphSpeaker3D: React.FC = () => (
  <svg viewBox="0 0 36 38" className="w-8 h-9 shrink-0" fill="none" aria-hidden="true">
    <rect x="7" y="2" width="22" height="34" rx="4" fill="#08203c" stroke="#38bdf8" strokeWidth="1.6" />
    <circle cx="18" cy="11" r="4.3" fill="#0b1220" stroke="#7dd3fc" strokeWidth="1.3" />
    <circle cx="18" cy="11" r="1.4" fill="#bae6fd" />
    <circle cx="18" cy="24.5" r="7.5" fill="#0b1220" stroke="#38bdf8" strokeWidth="1.5" />
    <circle cx="18" cy="24.5" r="3.4" fill="#1e3a5f" stroke="#7dd3fc" strokeWidth="1" />
  </svg>
);

export const SignalFlowLinkDiagram: React.FC<SignalFlowLinkDiagramProps> = ({
  channels,
  selectedChId = 1,
  matrixMr32,
  outputDevices = [],
  multiOutputRoutes = [],
  onSelectChannel,
  onOpenEffectsSlot,
  onOpenConnect,
  onSwitchToClassicPatchbay,
  onRegisterLiveTick,
}) => {
  const ledRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const barRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const selIdRef = useRef(selectedChId);
  selIdRef.current = selectedChId;

  const [flowOpts, setFlowOpts] = useState(() => audioEngine.getSignalFlowOptions());
  const [inBank, setInBank] = useState<'1-12' | '13-24' | '25-32'>('1-12');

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

  const handleToggleChannelEqMode = (mode: 'PEQ' | 'EQ15') => {
    audioEngine.setChannelEqMode(mode);
    setFlowOpts(audioEngine.getSignalFlowOptions());
  };

  const handleToggleMasterEqMode = (mode: 'GEQ31' | 'PROQ') => {
    audioEngine.setMasterEqMode(mode);
    setFlowOpts(audioEngine.getSignalFlowOptions());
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
    const lastBar = new Map<number, number>();

    const paintLed = (
      key: string,
      sigPct: number,
      color: 'blue' | 'cyan' | 'green' | 'purple' | 'orange' | 'red',
      muted = false,
    ) => {
      const el = ledRefs.current.get(key);
      if (!el) return;
      const norm = muted ? 0 : Math.max(0, Math.min(1, sigPct / 100));

      if (muted || norm < 0.04) {
        if (lastBucket.get(key) === -1) return;
        lastBucket.set(key, -1);
        el.style.background = muted ? '#3b0712' : '#0b1220';
        el.style.borderColor = muted ? '#9f1239' : '#334155';
        el.style.boxShadow = 'none';
        el.style.opacity = muted ? '0.65' : '0.42';
        return;
      }

      const fBucket = Math.round(norm * 14);
      if (lastBucket.get(key) === fBucket) return;
      lastBucket.set(key, fBucket);

      const glow = Math.round(5 + norm * 14);
      const alpha = (0.48 + norm * 0.52).toFixed(2);
      const palette = {
        blue: ['#e0f2fe', '#38bdf8', `rgba(56,189,248,${alpha})`],
        cyan: ['#ecfeff', '#22d3ee', `rgba(34,211,238,${alpha})`],
        green: ['#dcfce7', '#22c55e', `rgba(34,197,94,${alpha})`],
        purple: ['#f3e8ff', '#a855f7', `rgba(168,85,247,${alpha})`],
        orange: ['#ffedd5', '#f97316', `rgba(249,115,22,${alpha})`],
        red: ['#ffe4e6', '#fb7185', `rgba(244,63,94,${alpha})`],
      }[color];

      el.style.opacity = '1';
      el.style.background = `radial-gradient(circle at 38% 34%, ${norm > 0.65 ? '#ffffff' : palette[0]} 0%, ${palette[1]} 58%, #0f172a 100%)`;
      el.style.borderColor = norm > 0.65 ? '#ffffff' : palette[1];
      el.style.boxShadow = `0 0 ${glow}px ${palette[2]}`;
    };

    onRegisterLiveTick((info) => {
      const chs = channelsRef.current;
      const selCh = chs.find((c) => c.id === selIdRef.current) || chs[0];
      const masterCh = chs.find((c) => c.id === MASTER_CH_ID);
      const selLvl = info.chLevels.get(selIdRef.current) ?? info.selectedInPct ?? 0;
      const masterLvl = info.masterLevelPct ?? 0;
      const masterGr = Math.abs(info.masterGrDb ?? 0);

      barRefs.current.forEach((el, chId) => {
        const c = chs.find((x) => x.id === chId);
        const pct = c?.mute ? 4 : Math.max(8, Math.min(100, Math.round(info.chLevels.get(chId) ?? 12)));
        if (lastBar.get(chId) !== pct) {
          lastBar.set(chId, pct);
          el.style.height = `${pct}%`;
          el.style.opacity = c?.mute ? '0.28' : '1';
        }
      });

      paintLed('st-preamp', selLvl, 'blue', Boolean(selCh?.mute));
      paintLed('st-hpf', selCh?.hpfOn ? selLvl : 0, 'cyan', !selCh?.hpfOn);
      paintLed('st-gate', selCh?.gateOn ? selLvl : 0, 'blue', !selCh?.gateOn);
      paintLed('st-comp', selCh?.compOn ? selLvl : 0, 'green', !selCh?.compOn);
      paintLed('st-eq', selCh?.eqOn ? selLvl : 0, 'purple', !selCh?.eqOn);
      paintLed('st-fader', selLvl, 'blue', Boolean(selCh?.mute));

      let fxPeak = 0;
      FX_MODULES.forEach((f) => {
        const lv = info.fxInLevels?.[f.slot] ?? info.chLevels.get(f.chId) ?? 0;
        if (lv > fxPeak) fxPeak = lv;
        paintLed(`fx-${f.slot}`, lv, 'orange', !f.defaultOn && lv < 6);
      });
      paintLed('fx-return', fxPeak, 'orange', false);

      let auxPeak = 0;
      AUX_ITEMS.forEach((i) => {
        const lv = info.chLevels.get(36 + i) ?? masterLvl * 0.55;
        if (lv > auxPeak) auxPeak = lv;
        paintLed(`aux-${i}`, lv, 'green', false);
      });
      paintLed('bus-eq', auxPeak, 'green', false);
      paintLed('bus-master', auxPeak, 'green', false);
      paintLed('aux-out', auxPeak, 'green', false);

      let monPeak = 0;
      MON_ITEMS.forEach((i) => {
        const mtxLv = info.mtxLevels?.[i - 1] ?? 0;
        const lv = mtxLv > 0 ? mtxLv : info.chLevels.get(44 + i) ?? 0;
        if (lv > monPeak) monPeak = lv;
        paintLed(`mon-${i}`, lv, 'purple', Boolean(matrixMr32?.buses[i as 1 | 2 | 3 | 4 | 5 | 6]?.mute));
      });
      paintLed('mon-out', monPeak, 'purple', false);

      const mMute = Boolean(masterCh?.mute);
      paintLed('master-eq', masterCh?.eqOn ? masterLvl : 0, 'blue', mMute || !masterCh?.eqOn);
      paintLed('master-comp', masterCh?.compOn ? masterLvl : 0, 'green', mMute || !masterCh?.compOn);
      paintLed(
        'master-lim',
        masterGr > 0.2 ? Math.min(100, masterGr * 18) : masterLvl * 0.5,
        masterGr > 1.5 ? 'red' : 'orange',
        mMute,
      );
      paintLed('main-out', masterLvl, 'cyan', mMute);
      paintLed('soundcard-out', masterLvl, 'green', mMute);
    });

    return () => onRegisterLiveTick(null);
  }, [matrixMr32, onRegisterLiveTick]);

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
          : 'Sound Card';

  const LedDot: React.FC<{ id: string }> = ({ id }) => (
    <span
      ref={setLed(id)}
      className="w-2.5 h-2.5 rounded-full border border-slate-600 bg-[#0b1220] shrink-0 transition-shadow duration-75"
    />
  );

  const selCh = channels.find((c) => c.id === selectedChId) || channels[0];

  return (
    <div className="sf3d-stage flex-1 min-h-0 flex flex-col gap-2 rounded-lg border border-sky-900/60 p-2.5 overflow-auto">
      {/* Clean single-row header (no duplicated badges or redundant nav strip) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-sky-900/45 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg sf3d-card sf3d-green flex items-center justify-center text-emerald-200 text-xs font-extrabold shrink-0">
            ✓
          </div>
          <div className="flex flex-wrap items-baseline gap-2 min-w-0">
            <h2 className="text-xs font-extrabold tracking-wide text-slate-50 leading-none">
              SƠ ĐỒ MATRIX LIÊN KẾT 3D
            </h2>
            <span className="text-[9.5px] font-bold text-amber-300 leading-none">
              Chống nghẹt tiếng · {selCh?.code} {selCh?.name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenConnect?.()}
            className={`sf3d-card sf3d-card-btn px-2.5 py-1 rounded-md text-[7px] font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              hasConnectedOutput ? 'sf3d-green text-emerald-100' : 'sf3d-amber text-amber-100'
            }`}
          >
            <LedDot id="soundcard-out" />
            <span className="max-w-[140px] truncate">{outDeviceLabel}</span>
          </button>
          {onSwitchToClassicPatchbay && (
            <button
              type="button"
              onClick={onSwitchToClassicPatchbay}
              className="hw-btn px-2.5 py-1 rounded-md text-[7px] font-extrabold text-slate-200 hover:text-sky-200 whitespace-nowrap"
            >
              Patchbay dây
            </button>
          )}
        </div>
      </div>

      {/* 3D Signal Flow Topology (Matches reference diagram exactly, zero clutter) */}
      <div className="flex-1 min-h-[296px] flex flex-col justify-between gap-2 min-w-[900px]">
        {/* TIER 1: INPUT TOWER + 1-ROW CHANNEL STRIP (1..6) + 3-BRANCH MANIFOLD + MAIN L/R BUS */}
        <div className="grid grid-cols-[120px_18px_minmax(0,1fr)_36px_328px] items-stretch gap-1 shrink-0">
          {/* 3D Input Tower */}
          <div className="sf3d-card sf3d-blue rounded-xl p-1.5 flex flex-col justify-between gap-1">
            <div>
              <GlyphMicJack />
              <div className="text-[7.5px] font-extrabold text-sky-100 text-center tracking-wide mt-0.5">
                CH {inBank} INPUT
              </div>
            </div>
            <div className="flex-1 grid grid-cols-12 gap-[2px] items-end min-h-[54px] px-0.5 py-1 rounded-md bg-[#040a16]/85 border border-sky-900/50 shadow-inner">
              {inputChs.map((c) => {
                const isSel = c.id === selectedChId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectChannel?.(c.id)}
                    title={`${c.code} ${c.name}`}
                    className={`h-full flex flex-col items-center justify-end gap-0.5 cursor-pointer rounded-[2px] ${
                      isSel ? 'bg-sky-500/20 ring-1 ring-sky-300/70' : 'hover:bg-sky-500/10'
                    }`}
                  >
                    <div
                      ref={(el) => {
                        if (el) barRefs.current.set(c.id, el);
                        else barRefs.current.delete(c.id);
                      }}
                      className="sf3d-meter-bar w-full"
                      style={{ height: '18%' }}
                    />
                    <span className="text-[5px] font-mono-tech font-bold text-sky-200/85 leading-none">
                      {c.id}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-0.5">
              {(['1-12', '13-24', '25-32'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setInBank(b)}
                  className={`py-[1px] rounded text-[5.2px] font-mono-tech font-extrabold cursor-pointer border transition ${
                    inBank === b
                      ? 'bg-sky-500/40 border-sky-300 text-white'
                      : 'bg-slate-900/70 border-slate-700/70 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          {/* 3D Input Arrow */}
          <svg viewBox="0 0 20 80" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 40 H14" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" className="sf3d-pipe-anim" />
            <polygon points="10,33 20,40 10,47" fill="#38bdf8" />
          </svg>

          {/* 3D 1-Row Channel Strip Housing */}
          <div className="sf3d-housing-blue rounded-xl p-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-[7px] font-extrabold text-sky-200 tracking-wide">
                THỨ TỰ CHANNEL STRIP (1 HÀNG)
              </span>
              <div className="flex items-center gap-1">
                {(['PEQ', 'EQ15'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleToggleChannelEqMode(m)}
                    className={`px-1.5 py-[1px] rounded border text-[5.8px] font-extrabold cursor-pointer transition ${
                      flowOpts.channelEqMode === m
                        ? 'border-purple-300 bg-purple-600/60 text-white shadow-[0_0_8px_rgba(168,85,247,0.45)]'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m === 'PEQ' ? 'PEQ' : '15-BAND'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[1fr_10px_1fr_10px_1fr_10px_1fr_10px_1.08fr_10px_1fr] items-stretch gap-0.5 flex-1">
              <div className="sf3d-card sf3d-blue p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-sky-300">1</span>
                  <LedDot id="st-preamp" />
                </div>
                <GlyphKnob />
                <div>
                  <div className="text-[6.8px] font-extrabold text-slate-50 leading-tight">PREAMP</div>
                  <div className="text-[5.4px] text-sky-200/75">Độ lợi</div>
                </div>
              </div>

              <div className="flex items-center justify-center text-sky-400 text-[9px] font-bold">›</div>

              <div className="sf3d-card sf3d-cyan p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-cyan-300">2</span>
                  <LedDot id="st-hpf" />
                </div>
                <GlyphHpf />
                <div>
                  <div className="text-[6.8px] font-extrabold text-slate-50 leading-tight">
                    HPF {selCh?.hpfFreq ?? 100}Hz
                  </div>
                  <div className="text-[5.4px] text-cyan-200/75">Lọc ù thấp</div>
                </div>
              </div>

              <div className="flex items-center justify-center text-sky-400 text-[9px] font-bold">›</div>

              <div className="sf3d-card sf3d-blue p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-sky-300">3</span>
                  <LedDot id="st-gate" />
                </div>
                <GlyphGate />
                <div>
                  <div className="text-[6.8px] font-extrabold text-slate-50 leading-tight">GATE</div>
                  <div className="text-[5.4px] text-sky-200/75 font-mono-tech">{selCh?.gateThr ?? -62}dB</div>
                </div>
              </div>

              <div className="flex items-center justify-center text-emerald-400 text-[9px] font-bold">›</div>

              <div className="sf3d-card sf3d-green p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-emerald-300">4</span>
                  <LedDot id="st-comp" />
                </div>
                <GlyphComp soft />
                <div>
                  <div className="text-[6.8px] font-extrabold text-emerald-50 leading-tight">COMP nhẹ</div>
                  <div className="text-[5.4px] text-emerald-200/75">Nén tự nhiên</div>
                </div>
              </div>

              <div className="flex items-center justify-center text-purple-400 text-[9px] font-bold">›</div>

              <div className="sf3d-card sf3d-purple p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-purple-300">5</span>
                  <LedDot id="st-eq" />
                </div>
                <GlyphSliders color="#c084fc" count={4} />
                <div>
                  <div className="text-[6.8px] font-extrabold text-purple-50 leading-tight">
                    {flowOpts.channelEqMode === 'PEQ' ? 'PEQ' : '15-BAND'}
                  </div>
                  <div className="text-[5.4px] text-purple-200/80">1 EQ duy nhất</div>
                </div>
              </div>

              <div className="flex items-center justify-center text-sky-400 text-[9px] font-bold">›</div>

              <div className="sf3d-card sf3d-blue p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-mono-tech font-extrabold text-sky-300">6</span>
                  <LedDot id="st-fader" />
                </div>
                <GlyphSliders color="#38bdf8" count={3} />
                <div>
                  <div className="text-[6.8px] font-extrabold text-slate-50 leading-tight">FADER / PAN</div>
                  <div className="text-[5.4px] text-sky-200/75">Chia 3 nhánh</div>
                </div>
              </div>
            </div>
          </div>

          {/* 3D Curved 3-Branch Manifold Pipe */}
          <svg viewBox="0 0 38 118" className="w-full h-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 58 C16 58 14 48 34 48" fill="none" stroke="#38bdf8" strokeWidth="3.2" className="sf3d-pipe-anim" />
            <polygon points="30,43 38,48 30,53" fill="#38bdf8" />
            <path d="M0 64 C16 64 20 92 20 124" fill="none" stroke="#fb923c" strokeWidth="2.8" className="sf3d-pipe-anim" />
            <path d="M0 70 C10 70 10 104 10 128" fill="none" stroke="#34d399" strokeWidth="2.4" opacity="0.88" className="sf3d-pipe-anim" />
          </svg>

          {/* Branch 1: MAIN L/R BUS 3D Chain */}
          <div className="sf3d-housing-blue rounded-xl p-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-[7px] font-extrabold text-sky-200 tracking-wide">
                ① MAIN L/R BUS
              </span>
              <span className="text-[5.6px] font-mono-tech text-amber-300 font-bold">
                1 Master EQ · Limiter -1.5dB
              </span>
            </div>

            <div className="grid grid-cols-[1.15fr_0.95fr_0.85fr_1.05fr] gap-1.5 flex-1">
              {/* Master EQ (mutually exclusive) */}
              <div className="sf3d-card sf3d-blue p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[6px] font-extrabold text-sky-100">MASTER EQ</span>
                  <LedDot id="master-eq" />
                </div>
                <GlyphEqBars accent="#38bdf8" />
                <div className="grid grid-cols-2 gap-0.5 w-full">
                  <button
                    type="button"
                    onClick={() => handleToggleMasterEqMode('GEQ31')}
                    className={`py-[1px] rounded border text-[5.3px] font-extrabold cursor-pointer ${
                      flowOpts.masterEqMode === 'GEQ31'
                        ? 'border-sky-300 bg-sky-500/55 text-white'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400'
                    }`}
                  >
                    GEQ31
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleMasterEqMode('PROQ')}
                    className={`py-[1px] rounded border text-[5.3px] font-extrabold cursor-pointer ${
                      flowOpts.masterEqMode === 'PROQ'
                        ? 'border-sky-300 bg-sky-500/55 text-white'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400'
                    }`}
                  >
                    15B
                  </button>
                </div>
              </div>

              {/* Master Comp */}
              <div className="sf3d-card sf3d-green p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[5.8px] font-extrabold text-emerald-100">COMP</span>
                  <LedDot id="master-comp" />
                </div>
                <GlyphComp soft />
                <div className="text-[5.8px] font-mono-tech font-bold text-emerald-200">-12 dB</div>
              </div>

              {/* Limiter */}
              <div className="sf3d-card sf3d-amber p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[5.8px] font-extrabold text-amber-100">LIMIT</span>
                  <LedDot id="master-lim" />
                </div>
                <GlyphLimiter />
                <div className="text-[5.8px] font-mono-tech font-bold text-amber-200">-1.5 dB</div>
              </div>

              {/* Main Out L/R FOH */}
              <div className="sf3d-card sf3d-cyan p-1.5 flex flex-col items-center justify-between text-center">
                <div className="w-full flex items-center justify-between">
                  <span className="text-[5.8px] font-extrabold text-cyan-100">FOH</span>
                  <LedDot id="main-out" />
                </div>
                <GlyphSpeaker3D />
                <div className="text-[5.8px] font-extrabold text-cyan-50 leading-none">MAIN L/R</div>
              </div>
            </div>
          </div>
        </div>

        {/* TIER 2: BRANCH 2 — FX SEND (POST-FADER) -> FX1..FX4 -> 1-WAY RETURN UP INTO MASTER EQ */}
        <div className="grid grid-cols-[128px_18px_minmax(0,1fr)_18px_142px_186px] items-stretch gap-1 shrink-0">
          <div className="sf3d-card sf3d-orange px-2 py-1.5 flex items-center justify-between gap-1.5">
            <div>
              <div className="text-[7px] font-extrabold text-orange-100">② FX SEND</div>
              <div className="text-[5.5px] font-mono-tech text-orange-200/80">POST-FADER</div>
            </div>
            <GlyphSliders color="#fb923c" count={3} />
          </div>

          <svg viewBox="0 0 20 50" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 25 H14" stroke="#fb923c" strokeWidth="3" className="sf3d-pipe-anim" />
            <polygon points="10,19 20,25 10,31" fill="#fb923c" />
          </svg>

          {/* 3D FX Rack (FX1 Reverb + FX2 Delay ON, FX3 Chorus + FX4 Plate OFF) */}
          <div className="grid grid-cols-4 gap-2">
            {FX_MODULES.map((fx) => {
              const mode = fx.slot === 1 ? 'reverb' : fx.slot === 2 ? 'delay' : fx.slot === 3 ? 'chorus' : 'plate';
              return (
                <button
                  key={fx.slot}
                  type="button"
                  onClick={() => onOpenEffectsSlot?.(fx.slot)}
                  className={`sf3d-card sf3d-card-btn px-2 py-1.5 flex flex-col items-center justify-between gap-0.5 cursor-pointer text-center ${
                    fx.defaultOn ? 'sf3d-orange' : 'sf3d-off opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <span className={`text-[6.2px] font-mono-tech font-extrabold ${fx.defaultOn ? 'text-orange-200' : 'text-slate-400'}`}>
                      {fx.tag} {fx.title}
                    </span>
                    <LedDot id={`fx-${fx.slot}`} />
                  </div>
                  <GlyphWave mode={mode} active={fx.defaultOn} />
                  <span className={`text-[5.4px] font-bold ${fx.defaultOn ? 'text-emerald-300' : 'text-slate-500'}`}>
                    {fx.defaultOn ? '✓ ĐANG BẬT' : 'TẮT'}
                  </span>
                </button>
              );
            })}
          </div>

          <svg viewBox="0 0 20 50" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 25 H14" stroke="#fb923c" strokeWidth="3" className="sf3d-pipe-anim" />
            <polygon points="10,19 20,25 10,31" fill="#fb923c" />
          </svg>

          {/* 3D FX Return Block */}
          <div className="sf3d-card sf3d-orange px-2 py-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[6.8px] font-extrabold text-orange-100">FX RETURN</span>
              <LedDot id="fx-return" />
            </div>
            <div className="text-[5.5px] text-orange-200/80">1 đường về MAIN L/R</div>
            <button
              type="button"
              onClick={handleToggleFxToAux}
              className={`w-full py-0.5 rounded border text-[5.6px] font-extrabold cursor-pointer transition ${
                flowOpts.fxReturnToAuxEnabled
                  ? 'border-amber-300 bg-amber-600/60 text-white'
                  : 'border-slate-700 bg-slate-950/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              Trả AUX: {flowOpts.fxReturnToAuxEnabled ? 'BẬT' : 'TẮT'}
            </button>
          </div>

          {/* 3D Curved Orange Return Pipe shooting straight up into MASTER EQ */}
          <div className="relative flex items-center">
            <svg viewBox="0 0 186 64" className="w-full h-full overflow-visible" aria-hidden="true">
              <path
                d="M0 32 C68 32 76 24 76 -8"
                fill="none"
                stroke="#fb923c"
                strokeWidth="5"
                strokeLinecap="round"
                className="sf3d-pipe-anim"
              />
              <polygon points="68,-4 76,-16 84,-4" fill="#fb923c" />
              <text x="86" y="24" fill="#fdba74" fontSize="9.5" fontWeight="700">
                1 đường duy nhất
              </text>
              <text x="86" y="38" fill="#94a3b8" fontSize="8">
                → lên Master EQ
              </text>
            </svg>
          </div>
        </div>

        {/* TIER 3: BRANCH 3 — AUX / MON SEND (PRE/POST) -> BUS 1-8 & 1-6 -> EQ BUS -> MASTER -> OUT */}
        <div className="grid grid-cols-[136px_18px_minmax(0,1fr)_18px_82px_18px_98px_18px_124px] items-stretch gap-1 shrink-0">
          {/* AUX/MON Split with physical 3D PRE/POST toggle */}
          <div className="sf3d-card sf3d-purple px-2 py-1.5 flex flex-col justify-between gap-1">
            <div className="text-[7px] font-extrabold text-emerald-200 tracking-wide">
              ③ AUX / MON
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => handleToggleAuxMonTap('PRE')}
                className={`py-1 rounded border text-[6px] font-extrabold cursor-pointer transition ${
                  flowOpts.auxMonTapMode === 'PRE'
                    ? 'border-emerald-300 bg-emerald-500/60 text-white shadow-[0_0_8px_rgba(52,211,153,0.45)]'
                    : 'border-slate-700 bg-slate-950/80 text-slate-400'
                }`}
              >
                PRE
              </button>
              <button
                type="button"
                onClick={() => handleToggleAuxMonTap('POST')}
                className={`py-1 rounded border text-[6px] font-extrabold cursor-pointer transition ${
                  flowOpts.auxMonTapMode === 'POST'
                    ? 'border-purple-300 bg-purple-500/60 text-white shadow-[0_0_8px_rgba(168,85,247,0.45)]'
                    : 'border-slate-700 bg-slate-950/80 text-slate-400'
                }`}
              >
                POST
              </button>
            </div>
          </div>

          <svg viewBox="0 0 20 74" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 30 L14 20" stroke="#34d399" strokeWidth="2.8" className="sf3d-pipe-anim" />
            <polygon points="10,15 19,17 14,25" fill="#34d399" />
            <path d="M0 44 L14 54" stroke="#a855f7" strokeWidth="2.8" className="sf3d-pipe-anim" />
            <polygon points="10,59 19,57 14,49" fill="#a855f7" />
          </svg>

          {/* Dual 3D Bus Racks: AUX 1-8 + MON 1-6 */}
          <div className="flex flex-col gap-1.5 justify-between">
            <div className="sf3d-card sf3d-green px-2 py-1 flex items-center gap-2">
              <div className="w-[62px] shrink-0 text-[6.5px] font-extrabold text-emerald-100 leading-tight">
                AUX 1–8
              </div>
              <div className="flex-1 grid grid-cols-8 gap-1">
                {AUX_ITEMS.map((n) => (
                  <div
                    key={n}
                    className="rounded bg-[#04140f]/85 border border-emerald-500/35 px-1 py-0.5 flex items-center justify-between gap-0.5"
                  >
                    <span className="text-[5.2px] font-mono-tech font-bold text-emerald-200">{n}</span>
                    <LedDot id={`aux-${n}`} />
                  </div>
                ))}
              </div>
            </div>

            <div className="sf3d-card sf3d-purple px-2 py-1 flex items-center gap-2">
              <div className="w-[62px] shrink-0 text-[6.5px] font-extrabold text-purple-100 leading-tight">
                MON 1–6
              </div>
              <div className="flex-1 grid grid-cols-6 gap-1">
                {MON_ITEMS.map((n) => (
                  <div
                    key={n}
                    className="rounded bg-[#110824]/85 border border-purple-500/35 px-1.5 py-0.5 flex items-center justify-between gap-0.5"
                  >
                    <span className="text-[5.2px] font-mono-tech font-bold text-purple-200">{n}</span>
                    <LedDot id={`mon-${n}`} />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <svg viewBox="0 0 20 74" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 20 L16 37" stroke="#34d399" strokeWidth="2.4" className="sf3d-pipe-anim" />
            <path d="M0 54 L16 37" stroke="#a855f7" strokeWidth="2.4" className="sf3d-pipe-anim" />
          </svg>

          {/* 3D EQ Bus */}
          <div className="sf3d-card sf3d-blue p-1.5 flex flex-col items-center justify-between text-center">
            <div className="w-full flex items-center justify-between">
              <span className="text-[5.8px] font-extrabold text-sky-100">EQ BUS</span>
              <LedDot id="bus-eq" />
            </div>
            <GlyphEqBars accent="#34d399" />
            <span className="text-[5.2px] text-sky-200/75">Aux / Mon</span>
          </div>

          <svg viewBox="0 0 20 74" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 37 H14" stroke="#34d399" strokeWidth="3" className="sf3d-pipe-anim" />
            <polygon points="10,31 20,37 10,43" fill="#34d399" />
          </svg>

          {/* 3D Aux/Mon Master Fader */}
          <div className="sf3d-card sf3d-green p-1.5 flex flex-col items-center justify-between text-center">
            <div className="w-full flex items-center justify-between">
              <span className="text-[5.6px] font-extrabold text-emerald-100">MASTER</span>
              <LedDot id="bus-master" />
            </div>
            <GlyphSliders color="#34d399" count={5} />
            <span className="text-[5.2px] text-emerald-200/75">Aux / Mon</span>
          </div>

          <svg viewBox="0 0 20 74" className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 32 L14 20" stroke="#34d399" strokeWidth="2.8" className="sf3d-pipe-anim" />
            <polygon points="10,15 19,17 14,25" fill="#34d399" />
            <path d="M0 42 L14 54" stroke="#a855f7" strokeWidth="2.8" className="sf3d-pipe-anim" />
            <polygon points="10,59 19,57 14,49" fill="#a855f7" />
          </svg>

          {/* 3D Output Blocks */}
          <div className="flex flex-col gap-1.5 justify-between">
            <div className="sf3d-card sf3d-green px-2.5 py-1.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[6.8px] font-extrabold text-emerald-50">AUX OUT</div>
                <div className="text-[5.2px] text-emerald-200/75">1–8 · IEM</div>
              </div>
              <LedDot id="aux-out" />
            </div>
            <div className="sf3d-card sf3d-purple px-2.5 py-1.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[6.8px] font-extrabold text-purple-50">MON OUT</div>
                <div className="text-[5.2px] text-purple-200/75">1–6 · Wedge</div>
              </div>
              <LedDot id="mon-out" />
            </div>
          </div>
        </div>

        {/* Single quiet color legend line (zero duplicated warning text) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[6.5px] font-mono-tech text-slate-400 pt-0.5 shrink-0 border-t border-sky-900/35">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1 text-sky-300">
              <span className="w-3.5 h-0.5 bg-sky-400 rounded-full" /> MAIN
            </span>
            <span className="flex items-center gap-1 text-orange-300">
              <span className="w-3.5 h-0.5 bg-orange-400 rounded-full" /> FX (1-way)
            </span>
            <span className="flex items-center gap-1 text-emerald-300">
              <span className="w-3.5 h-0.5 bg-emerald-400 rounded-full" /> AUX ({flowOpts.auxMonTapMode})
            </span>
            <span className="flex items-center gap-1 text-purple-300">
              <span className="w-3.5 h-0.5 bg-purple-400 rounded-full" /> MON
            </span>
          </div>
          <span>Trái → Phải: Input → Channel Strip → 3 nhánh độc lập</span>
        </div>
      </div>
    </div>
  );
};
