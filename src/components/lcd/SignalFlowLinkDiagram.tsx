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
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onOpenEffectsSlot?: (slotId: 1 | 2 | 3 | 4) => void;
  onOpenConnect?: () => void;
  onNavigatePage?: (page: 'HOME' | 'AUTOFBE' | 'EFFECTS' | 'MATRIX' | 'CONNECT' | 'SETUP') => void;
  onSwitchToClassicPatchbay?: () => void;
  compact?: boolean;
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

const SignalLink: React.FC<{ color: string; active?: boolean }> = ({ color, active = true }) => (
  <div
    className="mx4d-signal-line flex-1 min-w-[10px]"
    style={{ '--c': color, opacity: active ? 1 : 0.25 } as React.CSSProperties}
  >
    {active && <span className="mx4d-signal-dot" />}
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
  onSwitchToClassicPatchbay,
  compact = false,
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

  const selCh = channels.find((c) => c.id === selectedChId) || channels[0];
  const masterCh = channels.find((c) => c.id === MASTER_CH_ID);
  const auxMasterCh = channels.find((c) => c.id === 37);

  const handleToggleChannelEqMode = (mode: 'PEQ' | 'EQ15') => {
    audioEngine.setChannelEqMode(mode);
    setFlowOpts(audioEngine.getSignalFlowOptions());
  };

  const handleToggleMasterEqMode = () => {
    audioEngine.setMasterEqMode('PROQ');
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
        el.style.transform = `scale(${(0.95 + norm * 0.22).toFixed(2)})`;
      }
    };

    onRegisterLiveTick((info) => {
      const chs = channelsRef.current;
      const curSel = chs.find((c) => c.id === selIdRef.current) || chs[0];
      const curMaster = chs.find((c) => c.id === MASTER_CH_ID);
      const selLvl = info.chLevels.get(selIdRef.current) ?? info.selectedInPct ?? 0;
      const masterLvl = info.masterLevelPct ?? 0;
      const masterGr = Math.abs(info.masterGrDb ?? 0);

      barRefs.current.forEach((el, chId) => {
        const c = chs.find((x) => x.id === chId);
        const pct = c?.mute ? 5 : Math.max(8, Math.min(100, Math.round(info.chLevels.get(chId) ?? 10)));
        if (lastBar.get(chId) !== pct) {
          lastBar.set(chId, pct);
          el.style.height = `${pct}%`;
          el.style.opacity = c?.mute ? '0.28' : '1';
        }
      });

      paintOrb('st-preamp', selLvl, Boolean(curSel?.mute));
      paintOrb('st-hpf', curSel?.hpfOn ? selLvl : 0, !curSel?.hpfOn);
      paintOrb('st-gate', curSel?.gateOn ? selLvl : 0, !curSel?.gateOn);
      paintOrb('st-comp', curSel?.compOn ? selLvl : 0, !curSel?.compOn);
      paintOrb('st-eq', curSel?.eqOn ? selLvl : 0, !curSel?.eqOn);
      paintOrb('st-fader', selLvl, Boolean(curSel?.mute));

      let fxPeak = 0;
      FX_MODULES.forEach((f) => {
        const lv = info.fxInLevels?.[f.slot] ?? info.chLevels.get(f.chId) ?? 0;
        if (lv > fxPeak) fxPeak = lv;
        paintOrb(`fx-${f.slot}`, lv, !f.defaultOn && lv < 6);
      });
      paintOrb('fx-return', fxPeak, false);

      let auxPeak = 0;
      AUX_ITEMS.forEach((i) => {
        const lv = info.chLevels.get(36 + i) ?? masterLvl * 0.55;
        if (lv > auxPeak) auxPeak = lv;
        paintOrb(`aux-${i}`, lv, false);
      });
      paintOrb('bus-master', auxPeak, false);

      let monPeak = 0;
      MON_ITEMS.forEach((i) => {
        const mtxLv = info.mtxLevels?.[i - 1] ?? 0;
        const lv = mtxLv > 0 ? mtxLv : info.chLevels.get(44 + i) ?? 0;
        if (lv > monPeak) monPeak = lv;
        paintOrb(`mon-${i}`, lv, Boolean(matrixMr32?.buses[i as 1 | 2 | 3 | 4 | 5 | 6]?.mute));
      });

      const mMute = Boolean(curMaster?.mute);
      paintOrb('master-eq', curMaster?.eqOn ? masterLvl : 0, mMute || !curMaster?.eqOn);
      paintOrb('master-comp', curMaster?.compOn ? masterLvl : 0, mMute || !curMaster?.compOn);
      paintOrb('master-lim', masterGr > 0.2 ? Math.min(100, masterGr * 18) : masterLvl * 0.5, mMute);
      paintOrb('main-out', masterLvl, mMute);
      paintOrb('soundcard-out', masterLvl, mMute);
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

  const Orb: React.FC<{ id: string; color: string; size?: number }> = ({
    id,
    color,
    size = 9,
  }) => (
    <span
      ref={setLed(id)}
      style={{ '--c': color, width: `${size}px`, height: `${size}px` } as React.CSSProperties}
      className="mx4d-led mx4d-led-on shrink-0"
    />
  );

  return (
    <div
      className={
        compact
          ? 'w-full h-full flex flex-col gap-1.5 overflow-x-auto overflow-y-hidden px-1 py-1 no-scrollbar'
          : 'mx4d-panel rounded-xl p-2.5 flex flex-col gap-2 shrink-0 overflow-x-auto'
      }
    >
      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-1.5 border-b border-sky-400/20 ${
          compact ? 'pb-1' : 'pb-1.5'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`mx4d-led mx4d-led-on shrink-0 ${compact ? 'w-2 h-2' : 'w-3 h-3'}`}
            style={{ '--c': '#25e86e' } as React.CSSProperties}
          />
          <h2
            className={`font-extrabold tracking-widest text-sky-100 leading-none whitespace-nowrap ${
              compact ? 'text-[7.5px]' : 'text-[10.5px]'
            }`}
          >
            {compact ? 'SƠ ĐỒ LIÊN KẾT' : 'SƠ ĐỒ LUỒNG TÍN HIỆU'}
          </h2>
          <span
            className={`mx4d-pill font-mono-tech font-bold bg-[#2ea8ff]/18 border border-[#2ea8ff]/50 text-sky-200 whitespace-nowrap ${
              compact ? 'px-1.5 py-[1px] text-[5.8px]' : 'px-2 py-0.5 text-[6.5px]'
            }`}
          >
            {selCh?.code} {selCh?.name}
          </span>
          {!compact && (
            <span className="text-[6.8px] font-bold text-emerald-300 hidden sm:inline">
              Chống nghẹt tiếng · 1 EQ duy nhất (Đã bỏ GEQ31)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onOpenConnect?.()}
            className={`mx4d-pill font-extrabold flex items-center gap-1 cursor-pointer border transition ${
              compact ? 'px-1.5 py-[2px] text-[5.8px]' : 'px-2.5 py-1 text-[6.8px]'
            } ${
              hasConnectedOutput
                ? 'bg-[#25e86e]/15 border-[#25e86e]/65 text-emerald-100'
                : 'bg-amber-500/15 border-amber-400/65 text-amber-100'
            }`}
          >
            <Orb id="soundcard-out" color={hasConnectedOutput ? '#25e86e' : '#fbbf24'} size={compact ? 6 : 8} />
            <span className={compact ? 'max-w-[92px] truncate' : 'max-w-[140px] truncate'}>
              {outDeviceLabel}
            </span>
          </button>
          {onSwitchToClassicPatchbay && !compact && (
            <button
              type="button"
              onClick={onSwitchToClassicPatchbay}
              className="mx4d-pill px-2.5 py-1 text-[6.8px] font-extrabold bg-white/5 border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              Patchbay dây
            </button>
          )}
        </div>
      </div>

      {/* Main 4D Flow Diagram */}
      <div
        className={`flex flex-col ${
          compact ? 'gap-1 flex-1 min-h-0 justify-between min-w-[660px]' : 'gap-2 min-w-[820px]'
        }`}
      >
        {/* ROW 1: INPUT + CHANNEL STRIP (1..6) -> MAIN L/R BUS */}
        <div className="flex items-stretch gap-1.5">
          {/* Input Meter Block */}
          <div
            className="mx4d-chain-cell mx4d-flow-on w-[118px] shrink-0 p-1.5 flex flex-col justify-between gap-1"
            style={{ '--c': '#2ea8ff' } as React.CSSProperties}
          >
            <div className="flex items-center justify-between">
              <span className="text-[6.8px] font-extrabold text-sky-100 tracking-wide">
                INPUT {inBank}
              </span>
              <span className="text-[5.5px] font-mono-tech text-sky-300/80">12CH</span>
            </div>
            <div className="grid grid-cols-12 gap-[2px] items-end h-[36px] px-0.5 py-1 rounded bg-black/55 border border-white/10">
              {inputChs.map((c) => {
                const isSel = c.id === selectedChId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectChannel?.(c.id)}
                    title={`${c.code} ${c.name}`}
                    className={`h-full flex flex-col items-center justify-end cursor-pointer rounded-[1px] ${
                      isSel ? 'ring-1 ring-[#2ea8ff] bg-[#2ea8ff]/20' : ''
                    }`}
                  >
                    <div
                      ref={(el) => {
                        if (el) barRefs.current.set(c.id, el);
                        else barRefs.current.delete(c.id);
                      }}
                      className="w-full rounded-t-[1px] bg-gradient-to-t from-[#25e86e] via-[#2ea8ff] to-sky-100"
                      style={{ height: '18%' }}
                    />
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
                  className={`py-[1px] rounded text-[5.2px] font-mono-tech font-extrabold cursor-pointer border ${
                    inBank === b
                      ? 'bg-[#2ea8ff]/35 border-[#2ea8ff] text-white'
                      : 'bg-black/40 border-white/10 text-slate-400'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#2ea8ff" />
          </div>

          {/* 1-Row Channel Strip Cards */}
          <div className="flex-1 flex items-stretch gap-1">
            {/* 1. PREAMP */}
            <div
              className="mx4d-chain-cell mx4d-flow-on flex-1 p-1.5 flex flex-col justify-between"
              style={{ '--c': '#2ea8ff' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[6.2px] font-extrabold text-sky-100">1. PREAMP</span>
                <Orb id="st-preamp" color="#2ea8ff" />
              </div>
              <div className="text-[6px] font-mono-tech text-sky-200/80 text-center">
                {selCh?.gain >= 0 ? `+${selCh.gain}` : selCh?.gain ?? 0} dB
              </div>
            </div>

            <div className="flex items-center w-3 shrink-0">
              <SignalLink color="#2ea8ff" />
            </div>

            {/* 2. HPF */}
            <button
              type="button"
              onClick={() => onUpdateChannel?.(selCh.id, { hpfOn: !selCh.hpfOn })}
              className={`mx4d-chain-cell flex-1 p-1.5 flex flex-col justify-between text-left cursor-pointer ${
                selCh?.hpfOn ? 'mx4d-flow-on' : 'mx4d-flow-off'
              }`}
              style={{ '--c': '#22d3ee' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-[6.2px] font-extrabold text-cyan-100">2. HPF</span>
                <Orb id="st-hpf" color="#22d3ee" />
              </div>
              <div className="text-[6px] font-mono-tech text-cyan-200 text-center w-full">
                {selCh?.hpfOn ? `${selCh.hpfFreq ?? 100}Hz` : 'TẮT'}
              </div>
            </button>

            <div className="flex items-center w-3 shrink-0">
              <SignalLink color="#22d3ee" active={Boolean(selCh?.hpfOn)} />
            </div>

            {/* 3. GATE */}
            <button
              type="button"
              onClick={() => onUpdateChannel?.(selCh.id, { gateOn: !selCh.gateOn })}
              className={`mx4d-chain-cell flex-1 p-1.5 flex flex-col justify-between text-left cursor-pointer ${
                selCh?.gateOn ? 'mx4d-flow-on' : 'mx4d-flow-off'
              }`}
              style={{ '--c': '#2ea8ff' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-[6.2px] font-extrabold text-sky-100">3. GATE</span>
                <Orb id="st-gate" color="#2ea8ff" />
              </div>
              <div className="text-[6px] font-mono-tech text-sky-200 text-center w-full">
                {selCh?.gateOn ? `${selCh.gateThr ?? -62}dB` : 'TẮT'}
              </div>
            </button>

            <div className="flex items-center w-3 shrink-0">
              <SignalLink color="#25e86e" active={Boolean(selCh?.gateOn)} />
            </div>

            {/* 4. COMP */}
            <button
              type="button"
              onClick={() => onUpdateChannel?.(selCh.id, { compOn: !selCh.compOn })}
              className={`mx4d-chain-cell flex-1 p-1.5 flex flex-col justify-between text-left cursor-pointer ${
                selCh?.compOn ? 'mx4d-flow-on' : 'mx4d-flow-off'
              }`}
              style={{ '--c': '#25e86e' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-[6.2px] font-extrabold text-emerald-100">4. COMP</span>
                <Orb id="st-comp" color="#25e86e" />
              </div>
              <div className="text-[6px] font-mono-tech text-emerald-200 text-center w-full">
                {selCh?.compOn ? 'BẬT' : 'TẮT'}
              </div>
            </button>

            <div className="flex items-center w-3 shrink-0">
              <SignalLink color="#b45cff" active={Boolean(selCh?.eqOn)} />
            </div>

            {/* 5. EQ (PEQ | 15-BAND toggle) */}
            <div
              className={`mx4d-chain-cell flex-[1.22] p-1.5 flex flex-col justify-between gap-1 ${
                selCh?.eqOn ? 'mx4d-flow-on' : 'mx4d-flow-off'
              }`}
              style={{ '--c': '#b45cff' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[6.2px] font-extrabold text-purple-100">5. EQ</span>
                <Orb id="st-eq" color="#b45cff" />
              </div>
              <div className="grid grid-cols-2 gap-0.5">
                {(['PEQ', 'EQ15'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleToggleChannelEqMode(m)}
                    className={`mx4d-pill py-[2px] text-[5.2px] font-extrabold cursor-pointer border ${
                      flowOpts.channelEqMode === m
                        ? 'bg-[#b45cff]/45 border-purple-200 text-white'
                        : 'bg-black/40 border-white/15 text-slate-400'
                    }`}
                  >
                    {m === 'PEQ' ? 'PEQ' : '15-BAND'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center w-3 shrink-0">
              <SignalLink color="#2ea8ff" />
            </div>

            {/* 6. CHANNEL FADER */}
            <div
              className="mx4d-chain-cell mx4d-flow-on flex-[1.25] p-1.5 flex flex-col justify-between gap-1"
              style={{ '--c': '#2ea8ff' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[6.2px] font-extrabold text-sky-100">6. FADER</span>
                <div className="flex items-center gap-1">
                  <span className="text-[5.8px] font-mono-tech text-sky-200">{selCh?.fader ?? 0}%</span>
                  <Orb id="st-fader" color="#2ea8ff" />
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={selCh?.fader ?? 0}
                onChange={(e) => onUpdateChannel?.(selCh.id, { fader: Number(e.target.value) })}
                aria-label={`Âm lượng ${selCh?.code}`}
                style={{ '--c': '#2ea8ff' } as React.CSSProperties}
                className="mx4d-range w-full"
              />
            </div>
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#2ea8ff" active={!masterCh?.mute} />
          </div>

          {/* MASTER CHAIN (EQ -> COMP -> LIM -> MAIN L/R) */}
          <div className="flex items-stretch gap-1 w-[268px] shrink-0">
            <div
              className="mx4d-chain-cell mx4d-flow-on flex-[1.2] p-1.5 flex flex-col justify-between gap-1"
              style={{ '--c': '#2ea8ff' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[5.8px] font-extrabold text-sky-100">MST EQ</span>
                <Orb id="master-eq" color="#2ea8ff" />
              </div>
              <button
                type="button"
                onClick={handleToggleMasterEqMode}
                className="mx4d-pill py-[2px] text-[5.2px] font-extrabold cursor-pointer border bg-[#2ea8ff]/40 border-sky-200 text-white"
              >
                PRO-Q / 15B
              </button>
            </div>

            <div
              className="mx4d-chain-cell mx4d-flow-on flex-1 p-1.5 flex flex-col justify-between"
              style={{ '--c': '#25e86e' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[5.8px] font-extrabold text-emerald-100">COMP</span>
                <Orb id="master-comp" color="#25e86e" />
              </div>
              <div className="text-[5.8px] font-mono-tech text-emerald-200 text-center">-12dB</div>
            </div>

            <div
              className="mx4d-chain-cell mx4d-flow-on flex-1 p-1.5 flex flex-col justify-between"
              style={{ '--c': '#ff8a00' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[5.8px] font-extrabold text-amber-100">LIM</span>
                <Orb id="master-lim" color="#ff8a00" />
              </div>
              <div className="text-[5.8px] font-mono-tech text-amber-200 text-center">-1.5dB</div>
            </div>

            <div
              className="mx4d-chain-cell mx4d-flow-on flex-1 p-1.5 flex flex-col justify-between"
              style={{ '--c': '#22d3ee' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="text-[5.8px] font-extrabold text-cyan-100">MAIN</span>
                <Orb id="main-out" color="#22d3ee" />
              </div>
              <div className="text-[5.8px] font-mono-tech text-cyan-100 text-center font-bold">L / R</div>
            </div>
          </div>
        </div>

        {/* ROW 2: FX SEND -> FX1..FX4 -> RETURN (bouncing arrow up) */}
        <div className="flex items-center gap-1.5">
          <div
            className="mx4d-chain-cell mx4d-flow-on w-[118px] shrink-0 px-2 py-1.5 flex items-center justify-between"
            style={{ '--c': '#ff8a00' } as React.CSSProperties}
          >
            <div>
              <div className="text-[6.8px] font-extrabold text-orange-100">FX SEND</div>
              <div className="text-[5.4px] font-mono-tech text-orange-200/80">POST-FADER</div>
            </div>
            <span className="mx4d-pill px-1.5 py-0.5 text-[5px] font-bold bg-black/45 text-orange-200 border border-[#ff8a00]/50">
              1–4
            </span>
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#ff8a00" />
          </div>

          <div className="flex-1 grid grid-cols-4 gap-1.5">
            {FX_MODULES.map((fx) => (
              <button
                key={fx.slot}
                type="button"
                onClick={() => onOpenEffectsSlot?.(fx.slot)}
                style={{ '--c': '#ff8a00' } as React.CSSProperties}
                className={`mx4d-chain-cell px-2 py-1.5 flex items-center justify-between cursor-pointer ${
                  fx.defaultOn ? 'mx4d-flow-on' : 'mx4d-flow-off opacity-75 hover:opacity-100'
                }`}
              >
                <div className="text-left">
                  <div className="text-[6.5px] font-extrabold text-orange-100 leading-none">
                    {fx.tag} · {fx.title}
                  </div>
                  <div
                    className={`text-[5.2px] font-bold mt-0.5 ${
                      fx.defaultOn ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {fx.defaultOn ? 'ĐANG BẬT' : 'MẶC ĐỊNH TẮT'}
                  </div>
                </div>
                <Orb id={`fx-${fx.slot}`} color="#ff8a00" />
              </button>
            ))}
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#ff8a00" />
          </div>

          <div
            className="mx4d-chain-cell mx4d-flow-on w-[178px] shrink-0 px-2 py-1.5 flex items-center justify-between gap-1.5"
            style={{ '--c': '#ff8a00' } as React.CSSProperties}
          >
            <div className="flex items-center gap-1.5">
              <span className="mx4d-return-arrow text-[12px] font-black text-[#ff8a00] leading-none">
                ↑
              </span>
              <div>
                <div className="text-[6.5px] font-extrabold text-orange-100 leading-none">
                  FX RETURN
                </div>
                <div className="text-[5.2px] text-orange-200/80 mt-0.5">→ Master EQ</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleFxToAux}
              className={`mx4d-pill px-1.5 py-1 text-[5.2px] font-extrabold cursor-pointer border ${
                flowOpts.fxReturnToAuxEnabled
                  ? 'bg-amber-500/35 border-amber-300 text-white'
                  : 'bg-black/45 border-white/15 text-slate-400 hover:text-slate-200'
              }`}
            >
              Trả AUX: {flowOpts.fxReturnToAuxEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* ROW 3: AUX / MON PRE-POST -> BUS LEDS -> MASTER FADER SLIDER */}
        <div className="flex items-center gap-1.5">
          <div
            className="mx4d-chain-cell mx4d-flow-on w-[118px] shrink-0 p-1.5 flex flex-col gap-1"
            style={{ '--c': '#25e86e' } as React.CSSProperties}
          >
            <div className="text-[6.4px] font-extrabold text-emerald-100 text-center">
              AUX / MON TAP
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => handleToggleAuxMonTap('PRE')}
                className={`mx4d-pill py-0.5 text-[5.5px] font-extrabold cursor-pointer border ${
                  flowOpts.auxMonTapMode === 'PRE'
                    ? 'bg-[#25e86e]/35 border-emerald-200 text-white'
                    : 'bg-black/45 border-white/15 text-slate-400'
                }`}
              >
                PRE
              </button>
              <button
                type="button"
                onClick={() => handleToggleAuxMonTap('POST')}
                className={`mx4d-pill py-0.5 text-[5.5px] font-extrabold cursor-pointer border ${
                  flowOpts.auxMonTapMode === 'POST'
                    ? 'bg-[#b45cff]/40 border-purple-200 text-white'
                    : 'bg-black/45 border-white/15 text-slate-400'
                }`}
              >
                POST
              </button>
            </div>
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#25e86e" />
          </div>

          {/* AUX 1-8 & MON 1-6 Live Orbs */}
          <div className="flex-1 grid grid-cols-2 gap-1.5">
            <div
              className="mx4d-chain-cell mx4d-flow-on px-2 py-1 flex items-center justify-between gap-2"
              style={{ '--c': '#25e86e' } as React.CSSProperties}
            >
              <span className="text-[6.5px] font-extrabold text-emerald-100 shrink-0">AUX 1–8</span>
              <div className="flex items-center gap-1.5">
                {AUX_ITEMS.map((n) => (
                  <div key={n} className="flex flex-col items-center gap-[2px]">
                    <Orb id={`aux-${n}`} color="#25e86e" size={8} />
                    <span className="text-[4.8px] font-mono-tech text-emerald-200/80 leading-none">
                      {n}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="mx4d-chain-cell mx4d-flow-on px-2 py-1 flex items-center justify-between gap-2"
              style={{ '--c': '#b45cff' } as React.CSSProperties}
            >
              <span className="text-[6.5px] font-extrabold text-purple-100 shrink-0">MON 1–6</span>
              <div className="flex items-center gap-2">
                {MON_ITEMS.map((n) => (
                  <div key={n} className="flex flex-col items-center gap-[2px]">
                    <Orb id={`mon-${n}`} color="#b45cff" size={8} />
                    <span className="text-[4.8px] font-mono-tech text-purple-200/80 leading-none">
                      {n}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center w-4 shrink-0">
            <SignalLink color="#25e86e" />
          </div>

          {/* Bus Master Fader Slider */}
          <div
            className="mx4d-chain-cell mx4d-flow-on w-[178px] shrink-0 px-2 py-1.5 flex flex-col gap-1"
            style={{ '--c': '#25e86e' } as React.CSSProperties}
          >
            <div className="flex items-center justify-between">
              <span className="text-[6.2px] font-extrabold text-emerald-100">
                BUS MASTER (AUX1)
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[5.5px] font-mono-tech text-emerald-200">
                  {auxMasterCh?.fader ?? 75}%
                </span>
                <Orb id="bus-master" color="#25e86e" size={8} />
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={auxMasterCh?.fader ?? 75}
              onChange={(e) => {
                if (auxMasterCh && onUpdateChannel) {
                  onUpdateChannel(auxMasterCh.id, { fader: Number(e.target.value) });
                }
              }}
              aria-label="Âm lượng tổng AUX 1"
              style={{ '--c': '#25e86e' } as React.CSSProperties}
              className="mx4d-range w-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
