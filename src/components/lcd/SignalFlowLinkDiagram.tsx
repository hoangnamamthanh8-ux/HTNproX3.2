import React, { useEffect, useRef } from 'react';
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

const FX_CARDS: { slot: 1 | 2 | 3 | 4; chId: number; name: string; sub: string }[] = [
  { slot: 1, chId: 33, name: 'FX 1 REVERB', sub: 'Vang không gian' },
  { slot: 2, chId: 34, name: 'FX 2 DELAY', sub: 'Lặp tiếng vang' },
  { slot: 3, chId: 35, name: 'FX 3 CHORUS', sub: 'Tạo độ dày' },
  { slot: 4, chId: 36, name: 'FX 4 PLATE / AMB', sub: 'Vang ấm' },
];

const AUX_ITEMS = [1, 2, 3, 4, 5, 6, 7, 8];
const MON_ITEMS = [1, 2, 3, 4, 5, 6];

export const SignalFlowLinkDiagram: React.FC<SignalFlowLinkDiagramProps> = ({
  channels,
  selectedChId = 1,
  matrixMr32,
  outputDevices = [],
  multiOutputRoutes = [],
  onSelectChannel,
  onOpenEffectsSlot,
  onOpenConnect,
  onNavigatePage,
  onSwitchToClassicPatchbay,
  onRegisterLiveTick,
}) => {
  const ledRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const selIdRef = useRef(selectedChId);
  selIdRef.current = selectedChId;

  const setLed = (key: string) => (el: HTMLSpanElement | null) => {
    if (el) ledRefs.current.set(key, el);
    else ledRefs.current.delete(key);
  };

  useEffect(() => {
    const lastBucket = new Map<string, number>();

    const paintLed = (key: string, sigPct: number, color: 'blue' | 'cyan' | 'green' | 'purple' | 'orange' | 'red', muted = false) => {
      const el = ledRefs.current.get(key);
      if (!el) return;
      const norm = muted ? 0 : Math.max(0, Math.min(1, sigPct / 100));

      if (muted || norm < 0.04) {
        if (lastBucket.get(key) === -1) return;
        lastBucket.set(key, -1);
        el.style.background = muted ? '#3b0712' : '#0b1220';
        el.style.borderColor = muted ? '#9f1239' : '#334155';
        el.style.boxShadow = 'none';
        el.style.transform = 'scale(1)';
        el.style.opacity = muted ? '0.75' : '0.45';
        const pBtn = el.closest('button') as HTMLElement | null;
        if (pBtn) pBtn.style.boxShadow = '';
        return;
      }

      const pulse = norm > 0.14 ? 0.5 + 0.5 * Math.sin(performance.now() / (norm > 0.55 ? 70 : 140)) : 0;
      const flashNorm = Math.min(1, norm * (0.8 + pulse * 0.45));
      const fBucket = Math.round(flashNorm * 16);
      if (lastBucket.get(key) === fBucket) return;
      lastBucket.set(key, fBucket);

      const glow = Math.round(5 + flashNorm * 16);
      const alpha = (0.45 + flashNorm * 0.55).toFixed(2);
      const palette = {
        blue: ['#e0f2fe', '#38bdf8', `rgba(56,189,248,${alpha})`, 'rgba(56,189,248,0.4)'],
        cyan: ['#ecfeff', '#22d3ee', `rgba(34,211,238,${alpha})`, 'rgba(34,211,238,0.4)'],
        green: ['#dcfce7', '#22c55e', `rgba(34,197,94,${alpha})`, 'rgba(34,197,94,0.4)'],
        purple: ['#f3e8ff', '#a855f7', `rgba(168,85,247,${alpha})`, 'rgba(168,85,247,0.4)'],
        orange: ['#ffedd5', '#f97316', `rgba(249,115,22,${alpha})`, 'rgba(249,115,22,0.42)'],
        red: ['#ffe4e6', '#fb7185', `rgba(244,63,94,${alpha})`, 'rgba(244,63,94,0.45)'],
      }[color];

      el.style.opacity = '1';
      el.style.transform = `scale(${(0.98 + flashNorm * 0.3).toFixed(2)})`;
      el.style.background = `radial-gradient(circle at 38% 35%, ${flashNorm > 0.62 ? '#ffffff' : palette[0]} 0%, ${palette[1]} 55%, #0f172a 100%)`;
      el.style.borderColor = flashNorm > 0.62 ? '#ffffff' : palette[1];
      el.style.boxShadow = `0 0 ${glow}px ${palette[2]}`;
      const pBtn = el.closest('button') as HTMLElement | null;
      if (pBtn) {
        pBtn.style.boxShadow = flashNorm > 0.45 ? `0 0 10px ${palette[3]}, inset 0 0 6px ${palette[3]}` : '';
      }
    };

    onRegisterLiveTick((info) => {
      const chs = channelsRef.current;
      const selCh = chs.find((c) => c.id === selIdRef.current) || chs[0];
      const masterCh = chs.find((c) => c.id === MASTER_CH_ID);
      const selLvl = info.chLevels.get(selIdRef.current) ?? info.selectedInPct ?? 0;
      const masterLvl = info.masterLevelPct ?? 0;
      const masterGr = Math.abs(info.masterGrDb ?? 0);

      // Input channel LEDs
      [1, 2, 3, 4, 31, 32].forEach((id) => {
        const c = chs.find((x) => x.id === id);
        paintLed(`in-${id}`, info.chLevels.get(id) ?? 0, 'blue', Boolean(c?.mute));
      });

      // Stage 2 per-channel DSP LEDs
      paintLed('st-gate', selCh?.gateOn ? selLvl : 0, 'blue', !selCh?.gateOn);
      paintLed('st-comp', selCh?.compOn ? selLvl : 0, 'green', !selCh?.compOn);
      paintLed('st-eq', selCh?.eqOn ? selLvl : 0, 'purple', !selCh?.eqOn);
      paintLed('eq-out', selLvl, 'blue', Boolean(selCh?.mute));

      // FX Send & Effect Rack LEDs
      let fxPeak = 0;
      FX_CARDS.forEach((f) => {
        const lv = info.fxInLevels?.[f.slot] ?? info.chLevels.get(f.chId) ?? 0;
        if (lv > fxPeak) fxPeak = lv;
        paintLed(`fx-${f.slot}`, lv, 'orange', false);
      });
      paintLed('fx-send', fxPeak, 'orange', false);

      // AUX Bus 1-8 LEDs
      let auxPeak = 0;
      AUX_ITEMS.forEach((i) => {
        const chId = 36 + i; // GRP / Bus 1-8
        const lv = info.chLevels.get(chId) ?? masterLvl * 0.65;
        if (lv > auxPeak) auxPeak = lv;
        paintLed(`aux-${i}`, lv, 'green', false);
      });
      paintLed('aux-send', auxPeak, 'green', false);
      paintLed('aux-eq', auxPeak, 'green', false);
      paintLed('aux-fader', auxPeak, 'green', false);
      paintLed('aux-out', auxPeak, 'green', false);

      // MON Bus 1-6 LEDs
      let monPeak = 0;
      MON_ITEMS.forEach((i) => {
        const mtxLv = info.mtxLevels?.[i - 1] ?? 0;
        const lv = mtxLv > 0 ? mtxLv : info.chLevels.get(44 + i) ?? 0;
        if (lv > monPeak) monPeak = lv;
        paintLed(`mon-${i}`, lv, 'purple', Boolean(matrixMr32?.buses[i as 1 | 2 | 3 | 4 | 5 | 6]?.mute));
      });
      paintLed('mon-send', monPeak, 'purple', false);
      paintLed('mon-eq', monPeak, 'purple', false);
      paintLed('mon-fader', monPeak, 'purple', false);
      paintLed('mon-out', monPeak, 'purple', false);

      // MAIN L/R Master lane LEDs
      const mMute = Boolean(masterCh?.mute);
      paintLed('main-fader', selLvl, 'blue', Boolean(selCh?.mute));
      paintLed('main-bus', masterLvl, 'blue', mMute);
      paintLed('master-eq', masterCh?.eqOn ? masterLvl : 0, 'green', mMute || !masterCh?.eqOn);
      paintLed('master-comp', masterCh?.compOn ? masterLvl : 0, 'green', mMute || !masterCh?.compOn);
      paintLed('master-lim', masterGr > 0.2 ? Math.min(100, masterGr * 18) : masterLvl * 0.5, masterGr > 1.5 ? 'red' : 'orange', mMute);
      paintLed('main-out', masterLvl, 'cyan', mMute);
      paintLed('soundcard-out', masterLvl, 'green', mMute);
    });

    return () => onRegisterLiveTick(null);
  }, [matrixMr32, onRegisterLiveTick]);

  const inputChs = [1, 2, 3, 4, 31, 32]
    .map((id) => channels.find((c) => c.id === id))
    .filter((c): c is MixerChannel => Boolean(c));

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
          : 'Loa / Thiết bị mặc định';
  const outDeviceSub = hasConnectedOutput
    ? activeRoutes.length > 0
      ? `Sound Card • ${activeRoutes.map((r) => r.bus).slice(0, 2).join(', ')}`
      : 'Sound Card / Thiết bị kết nối'
    : 'Bấm để chọn Sound Card';

  const LedDot: React.FC<{ id: string; title?: string }> = ({ id, title }) => (
    <span
      ref={setLed(id)}
      title={title}
      className="w-2.5 h-2.5 rounded-full border border-slate-600 bg-[#0b1220] shrink-0 transition-shadow duration-75"
    />
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 bg-[#04070f] rounded-lg border border-[#1a2942] p-2 overflow-auto">
      {/* Header matching Image 1 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800/90 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-md bg-sky-950/70 border border-sky-400/50 flex items-center justify-center text-sky-300 text-xs font-extrabold shrink-0">
            ⊞
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold tracking-wide text-slate-100 leading-tight">
              SƠ ĐỒ MATRIX LIÊN KẾT
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[7px] font-mono-tech text-slate-400">
              <span>TÍN HIỆU MIXER DIGITAL LIVE — SIGNAL FLOW</span>
              <span className="px-1.5 py-0.2 rounded-full bg-slate-900 border border-slate-700 text-sky-300 font-bold">
                CH1–CH32 → GATE → COMP → EQ → FX / AUX / MON / MAIN → MASTER OUT → SOUND CARD
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[7px] font-mono-tech text-slate-400 hidden sm:inline">
            → Đọc từ trái sang phải → LEFT TO RIGHT
          </span>
          {onSwitchToClassicPatchbay && (
            <button
              type="button"
              onClick={onSwitchToClassicPatchbay}
              className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-slate-300 hover:text-sky-200"
            >
              PATCHBAY DÂY
            </button>
          )}
        </div>
      </div>

      {/* Unified Live Console Status & One-Click Navigation Strip */}
      {onNavigatePage && (() => {
        const dynCount = channels.filter((c) => c.dynEqOn).length;
        const deEssCount = channels.filter((c) => c.deEsserOn).length;
        const notchCount = channels.reduce(
          (acc, c) => acc + (c.fbeNotches?.filter((n) => n.active).length ?? 0),
          0,
        );
        const mtxActiveCount = matrixMr32
          ? Object.values(matrixMr32.buses).filter((b) => !b.mute).length
          : 0;
        let duganOn = false;
        let limOn = true;
        try {
          const dRaw = localStorage.getItem('htnprox_dugan_automix_v1');
          if (dRaw) duganOn = Boolean(JSON.parse(dRaw).enabled);
          const lRaw = localStorage.getItem('htnprox_speaker_lim_v1');
          if (lRaw) limOn = JSON.parse(lRaw).enabled !== false;
        } catch {
          // ignore
        }
        return (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[6.8px] font-mono-tech">
            <span className="text-slate-500 font-bold uppercase tracking-wider mr-0.5">LIÊN KẾT NHANH:</span>
            <button
              type="button"
              onClick={() => onNavigatePage('AUTOFBE')}
              className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer transition ${
                duganOn || notchCount > 0
                  ? 'border-cyan-400/60 bg-cyan-950/50 text-cyan-200 hover:border-cyan-300'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              FBE / DUGAN · {notchCount} Cắt {duganOn ? '· AUTO-MIX ON' : ''}
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('HOME')}
              className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer transition ${
                dynCount > 0 || deEssCount > 0
                  ? 'border-fuchsia-400/60 bg-fuchsia-950/50 text-fuchsia-200 hover:border-fuchsia-300'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              EQ / DYN EQ · {dynCount} Dyn · {deEssCount} De-Ess
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('EFFECTS')}
              className="px-2 py-0.5 rounded border border-orange-400/50 bg-orange-950/40 text-orange-200 hover:border-orange-300 font-extrabold cursor-pointer transition"
            >
              IQ REVERB 3D / FX 1–4
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('MATRIX')}
              className="px-2 py-0.5 rounded border border-emerald-400/50 bg-emerald-950/40 text-emerald-200 hover:border-emerald-300 font-extrabold cursor-pointer transition"
            >
              MATRIX &amp; ALIGN PHA · {mtxActiveCount} Zone
            </button>
            <button
              type="button"
              onClick={() => onOpenConnect?.()}
              className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer transition ${
                limOn
                  ? 'border-amber-400/60 bg-amber-950/40 text-amber-200 hover:border-amber-300'
                  : 'border-rose-500/60 bg-rose-950/50 text-rose-200'
              }`}
            >
              {limOn ? 'LIMITER ON' : 'LIM BYP'} → SOUND CARD
            </button>
          </div>
        );
      })()}

      {/* Main Left-to-Right Signal Flow Grid */}
      <div className="flex-1 min-h-[260px] flex flex-col justify-between gap-2 min-w-[920px]">
        {/* Top Row: Stage 1 (Input) -> Stage 2 (Per-Channel) -> Stage 3 (EQ OUT Split) -> 3 Live Lanes */}
        <div className="flex items-stretch gap-2 flex-1 min-h-0">
          {/* STAGE 1: ĐẦU VÀO */}
          <div className="w-[106px] shrink-0 rounded-lg border border-sky-500/40 bg-[#080f1d] p-1.5 flex flex-col gap-1">
            <div className="flex items-center gap-1 border-b border-slate-800 pb-0.5">
              <span className="px-1 rounded bg-sky-600/30 border border-sky-400/60 text-[6.5px] font-extrabold text-sky-200">1</span>
              <span className="text-[7px] font-extrabold text-slate-100">ĐẦU VÀO</span>
            </div>
            <div className="flex-1 flex flex-col justify-between gap-1">
              {inputChs.map((c) => {
                const isSel = c.id === selectedChId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectChannel?.(c.id)}
                    className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border text-left transition ${
                      isSel
                        ? 'bg-sky-900/45 border-sky-400 text-sky-100'
                        : 'bg-[#0b1426] border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="text-[7.5px] font-mono-tech font-extrabold truncate">
                      {c.code}
                    </span>
                    <LedDot id={`in-${c.id}`} title={`Đèn tín hiệu ${c.code}`} />
                  </button>
                );
              })}
            </div>
            <div className="text-[6px] font-mono-tech text-slate-500 text-center border-t border-slate-800 pt-0.5">
              32 kênh độc lập
            </div>
          </div>

          <div className="flex items-center text-sky-400 text-xs font-extrabold">➜</div>

          {/* STAGE 2: XỬ LÝ THEO KÊNH (GATE -> COMP -> EQ) */}
          <div className="flex flex-col justify-center gap-1 shrink-0">
            <div className="flex items-center gap-1 px-1">
              <span className="px-1 rounded bg-sky-600/30 border border-sky-400/60 text-[6.5px] font-extrabold text-sky-200">2</span>
              <span className="text-[6.5px] font-extrabold text-slate-300">XỬ LÝ THEO KÊNH</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-[74px] h-[94px] rounded-lg border border-sky-400/55 bg-gradient-to-b from-sky-950/35 to-[#070d18] p-1.5 flex flex-col items-center justify-between">
                <LedDot id="st-gate" title="Trạng thái GATE kênh đang chọn" />
                <span className="text-[11px] font-mono-tech text-sky-300 font-bold">∿</span>
                <div className="text-center">
                  <div className="text-[8px] font-extrabold text-slate-100">GATE</div>
                  <div className="text-[5.5px] text-slate-400">Loại tạp âm</div>
                </div>
              </div>
              <span className="text-sky-400 text-[10px]">➜</span>
              <div className="w-[74px] h-[94px] rounded-lg border border-emerald-400/55 bg-gradient-to-b from-emerald-950/35 to-[#070d18] p-1.5 flex flex-col items-center justify-between">
                <LedDot id="st-comp" title="Trạng thái COMP kênh đang chọn" />
                <span className="text-[11px] font-mono-tech text-emerald-300 font-bold">⌒</span>
                <div className="text-center">
                  <div className="text-[8px] font-extrabold text-slate-100">COMP</div>
                  <div className="text-[5.5px] text-slate-400">Nén động</div>
                </div>
              </div>
              <span className="text-purple-400 text-[10px]">➜</span>
              <div className="w-[74px] h-[94px] rounded-lg border border-purple-400/55 bg-gradient-to-b from-purple-950/35 to-[#070d18] p-1.5 flex flex-col items-center justify-between">
                <LedDot id="st-eq" title="Trạng thái EQ kênh đang chọn" />
                <span className="text-[11px] font-mono-tech text-purple-300 font-bold">▁▄█</span>
                <div className="text-center">
                  <div className="text-[8px] font-extrabold text-slate-100">EQ</div>
                  <div className="text-[5.5px] text-slate-400">Equalizer</div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center text-sky-400 text-xs font-extrabold">➜</div>

          {/* STAGE 3: EQ OUT SPLIT HUB */}
          <div className="w-[46px] shrink-0 rounded-lg border border-sky-400/70 bg-gradient-to-b from-[#0b1f3b] via-[#0d1830] to-[#081224] p-1 flex flex-col items-center justify-between shadow-[0_0_14px_rgba(56,189,248,0.2)]">
            <span className="px-1 rounded bg-sky-600/35 border border-sky-400/60 text-[6px] font-extrabold text-sky-100">3</span>
            <LedDot id="eq-out" title="Tín hiệu tổng sau EQ" />
            <div className="text-center leading-tight">
              <div className="text-[7.5px] font-extrabold text-sky-200">EQ</div>
              <div className="text-[7.5px] font-extrabold text-sky-200">OUT</div>
            </div>
            <div className="text-[5px] text-slate-400 text-center">Chia nhánh</div>
          </div>

          {/* 3 PARALLEL COLOR-CODED SEND LANES */}
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
            {/* ORANGE: FX SEND -> EFFECT RACK */}
            <div className="flex items-center gap-1.5">
              <span className="text-orange-400 text-xs font-extrabold">➜</span>
              <div className="w-[92px] shrink-0 rounded-lg border border-orange-500/60 bg-orange-950/20 px-2 py-1 flex items-center justify-between gap-1">
                <div>
                  <div className="text-[7.5px] font-extrabold text-orange-300">FX SEND</div>
                  <div className="text-[6px] text-orange-200/70">1–4 • Rack</div>
                </div>
                <LedDot id="fx-send" title="Tín hiệu gửi FX" />
              </div>
              <span className="text-orange-400 text-xs font-extrabold">➜</span>
              <div className="flex-1 rounded-lg border border-orange-500/55 bg-[#120b06] p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[7px] font-extrabold text-orange-300">
                  <span>EFFECT RACK — Hiệu ứng dùng chung</span>
                  <span className="text-[5.8px] text-orange-200/70">FX RETURN 1–4</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {FX_CARDS.map((fx) => (
                    <button
                      key={fx.slot}
                      type="button"
                      onClick={() => onOpenEffectsSlot?.(fx.slot)}
                      className="rounded border border-orange-500/40 bg-orange-950/30 hover:border-orange-300 px-1.5 py-1 flex flex-col items-start gap-0.5 transition cursor-pointer"
                    >
                      <div className="w-full flex items-center justify-between gap-1">
                        <span className="text-[6.8px] font-extrabold text-orange-200 truncate">{fx.name}</span>
                        <LedDot id={`fx-${fx.slot}`} title={`Đèn tín hiệu ${fx.name}`} />
                      </div>
                      <span className="text-[5.5px] text-orange-200/65 truncate">{fx.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* GREEN: AUX SEND -> AUX BUS 1-8 -> EQ BUS -> MASTER -> AUX OUT */}
            <div className="flex items-center gap-1.5">
              <span className="text-emerald-400 text-xs font-extrabold">➜</span>
              <div className="w-[92px] shrink-0 rounded-lg border border-emerald-500/60 bg-emerald-950/20 px-2 py-1 flex items-center justify-between gap-1">
                <div>
                  <div className="text-[7.5px] font-extrabold text-emerald-300">AUX SEND</div>
                  <div className="text-[6px] text-emerald-200/70">1–8 • Aux Bus</div>
                </div>
                <LedDot id="aux-send" />
              </div>
              <span className="text-emerald-400 text-xs font-extrabold">➜</span>
              <div className="flex-1 rounded-lg border border-emerald-500/45 bg-[#06130d] p-1 flex flex-col gap-0.5">
                <div className="text-[6.5px] font-extrabold text-emerald-300">AUX BUS 1–8</div>
                <div className="grid grid-cols-4 gap-0.5">
                  {AUX_ITEMS.map((n) => (
                    <div key={n} className="rounded bg-emerald-950/50 border border-emerald-500/30 px-1 py-0.5 flex items-center justify-between gap-0.5">
                      <span className="text-[5.5px] font-mono-tech font-bold text-emerald-200">AUX {n}</span>
                      <LedDot id={`aux-${n}`} />
                    </div>
                  ))}
                </div>
              </div>
              <span className="text-emerald-400 text-[10px]">➜</span>
              <div className="w-[54px] shrink-0 rounded-lg border border-emerald-500/45 bg-[#06130d] p-1 flex flex-col items-center gap-0.5">
                <LedDot id="aux-eq" />
                <span className="text-[6.2px] font-extrabold text-emerald-200 text-center">EQ BUS</span>
              </div>
              <span className="text-emerald-400 text-[10px]">➜</span>
              <div className="w-[62px] shrink-0 rounded-lg border border-emerald-500/45 bg-[#06130d] p-1 flex flex-col items-center gap-0.5">
                <LedDot id="aux-fader" />
                <span className="text-[6px] font-extrabold text-emerald-200 text-center leading-tight">AUX MASTER</span>
              </div>
              <span className="text-emerald-400 text-[10px]">➜</span>
              <div className="w-[62px] shrink-0 rounded-lg border border-emerald-400/70 bg-emerald-950/40 p-1 flex flex-col items-center gap-0.5">
                <LedDot id="aux-out" />
                <span className="text-[6.5px] font-extrabold text-emerald-100 text-center">AUX OUT</span>
                <span className="text-[5px] text-emerald-300/80">1–8</span>
              </div>
            </div>

            {/* PURPLE: MON SEND -> MON BUS 1-6 -> EQ BUS -> MASTER -> MON OUT */}
            <div className="flex items-center gap-1.5">
              <span className="text-purple-400 text-xs font-extrabold">➜</span>
              <div className="w-[92px] shrink-0 rounded-lg border border-purple-500/60 bg-purple-950/20 px-2 py-1 flex items-center justify-between gap-1">
                <div>
                  <div className="text-[7.5px] font-extrabold text-purple-300">MON SEND</div>
                  <div className="text-[6px] text-purple-200/70">1–6 • Kiểm âm</div>
                </div>
                <LedDot id="mon-send" />
              </div>
              <span className="text-purple-400 text-xs font-extrabold">➜</span>
              <div className="flex-1 rounded-lg border border-purple-500/45 bg-[#0e0717] p-1 flex flex-col gap-0.5">
                <div className="text-[6.5px] font-extrabold text-purple-300">MON BUS 1–6</div>
                <div className="grid grid-cols-3 gap-0.5">
                  {MON_ITEMS.map((n) => (
                    <div key={n} className="rounded bg-purple-950/50 border border-purple-500/30 px-1 py-0.5 flex items-center justify-between gap-0.5">
                      <span className="text-[5.5px] font-mono-tech font-bold text-purple-200">MON {n}</span>
                      <LedDot id={`mon-${n}`} />
                    </div>
                  ))}
                </div>
              </div>
              <span className="text-purple-400 text-[10px]">➜</span>
              <div className="w-[54px] shrink-0 rounded-lg border border-purple-500/45 bg-[#0e0717] p-1 flex flex-col items-center gap-0.5">
                <LedDot id="mon-eq" />
                <span className="text-[6.2px] font-extrabold text-purple-200 text-center">EQ BUS</span>
              </div>
              <span className="text-purple-400 text-[10px]">➜</span>
              <div className="w-[62px] shrink-0 rounded-lg border border-purple-500/45 bg-[#0e0717] p-1 flex flex-col items-center gap-0.5">
                <LedDot id="mon-fader" />
                <span className="text-[6px] font-extrabold text-purple-200 text-center leading-tight">MON MASTER</span>
              </div>
              <span className="text-purple-400 text-[10px]">➜</span>
              <div className="w-[62px] shrink-0 rounded-lg border border-purple-400/70 bg-purple-950/40 p-1 flex flex-col items-center gap-0.5">
                <LedDot id="mon-out" />
                <span className="text-[6.5px] font-extrabold text-purple-100 text-center">MON OUT</span>
                <span className="text-[5px] text-purple-300/80">1–6</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom MAIN L/R MASTER Signal Path */}
        <div className="flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-gradient-to-r from-[#061224] via-[#07152a] to-[#081930] px-2 py-1.5 shrink-0">
          <div className="px-2 py-1 rounded bg-sky-600/25 border border-sky-400/50 text-[7px] font-extrabold text-sky-200 whitespace-nowrap">
            ĐƯỜNG CHÍNH MAIN
          </div>
          <span className="text-sky-400 text-xs font-extrabold">➜</span>
          <div className="flex-1 rounded border border-sky-500/40 bg-[#081326] px-2 py-1 flex items-center justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-sky-200">FADER / PAN</div>
              <div className="text-[5.5px] text-slate-400">CH1–CH32</div>
            </div>
            <LedDot id="main-fader" />
          </div>
          <span className="text-sky-400 text-xs font-extrabold">➜</span>
          <div className="flex-1 rounded border border-sky-500/45 bg-[#081529] px-2 py-1 flex items-center justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-sky-200">MAIN L / R BUS</div>
              <div className="text-[5.5px] text-slate-400">Bus tổng chính</div>
            </div>
            <LedDot id="main-bus" />
          </div>
          <span className="text-sky-400 text-xs font-extrabold">➜</span>
          <div className="flex-1 rounded border border-emerald-500/45 bg-[#061816] px-2 py-1 flex items-center justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-emerald-200">MASTER EQ</div>
              <div className="text-[5.5px] text-slate-400">Chỉnh tổng</div>
            </div>
            <LedDot id="master-eq" />
          </div>
          <span className="text-sky-400 text-xs font-extrabold">➜</span>
          <div className="flex-1 rounded border border-emerald-500/45 bg-[#061816] px-2 py-1 flex items-center justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-emerald-200">MASTER COMP</div>
              <div className="text-[5.5px] text-slate-400">Nén kiểm soát</div>
            </div>
            <LedDot id="master-comp" />
          </div>
          <span className="text-orange-400 text-xs font-extrabold">➜</span>
          <div className="flex-1 rounded border border-rose-500/50 bg-[#1a0910] px-2 py-1 flex items-center justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-rose-200">LIMITER</div>
              <div className="text-[5.5px] text-rose-300/70">Chặn vỡ đỉnh</div>
            </div>
            <LedDot id="master-lim" />
          </div>
          <span className="text-cyan-400 text-xs font-extrabold">➜</span>
          <div className="px-2 py-1 rounded border border-cyan-400/70 bg-sky-900/40 flex items-center gap-1.5 shadow-[0_0_12px_rgba(56,189,248,0.28)] shrink-0">
            <div className="text-center leading-tight">
              <div className="text-[7px] font-extrabold text-cyan-100">MASTER OUT</div>
              <div className="text-[5.2px] text-cyan-200/80">MAIN L / R</div>
            </div>
            <LedDot id="main-out" title="Đèn tín hiệu Master Out L/R" />
          </div>
          <span className="text-emerald-400 text-xs font-extrabold">➜</span>
          <button
            type="button"
            onClick={() => onOpenConnect?.()}
            title={`${outDeviceLabel} — ${outDeviceSub}`}
            className={`px-2.5 py-1 rounded border flex items-center gap-1.5 shrink-0 text-left transition cursor-pointer ${
              hasConnectedOutput
                ? 'border-emerald-400/80 bg-emerald-950/60 hover:border-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.3)]'
                : 'border-amber-400/60 bg-amber-950/35 hover:border-amber-300'
            }`}
          >
            <div className="leading-tight max-w-[140px]">
              <div className="text-[6.8px] font-extrabold text-emerald-100 truncate">
                {outDeviceLabel}
              </div>
              <div className="text-[5.2px] font-mono-tech text-emerald-300/85 truncate">
                {outDeviceSub}
              </div>
            </div>
            <LedDot id="soundcard-out" title="Đèn tín hiệu ra Sound Card / Thiết bị kết nối" />
          </button>
        </div>

        {/* Legend & Notes Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[6.5px] font-mono-tech text-slate-400 pt-0.5 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1 text-orange-300">
              <span className="w-3 h-0.5 bg-orange-400 rounded" /> FX SEND / RETURN
            </span>
            <span className="flex items-center gap-1 text-emerald-300">
              <span className="w-3 h-0.5 bg-emerald-400 rounded" /> AUX BUS
            </span>
            <span className="flex items-center gap-1 text-purple-300">
              <span className="w-3 h-0.5 bg-purple-400 rounded" /> MON BUS
            </span>
            <span className="flex items-center gap-1 text-sky-300">
              <span className="w-3 h-0.5 bg-sky-400 rounded" /> MAIN BUS
            </span>
            <span className="flex items-center gap-1 text-emerald-300">
              <span className="w-3 h-0.5 bg-emerald-400 rounded" /> SOUND CARD / OUT
            </span>
          </div>
          <span className="text-slate-500">
            ● Mỗi ô hiển thị đèn tín hiệu âm thanh thật • MASTER OUT → Sound Card / Thiết bị kết nối
          </span>
        </div>
      </div>
    </div>
  );
};
