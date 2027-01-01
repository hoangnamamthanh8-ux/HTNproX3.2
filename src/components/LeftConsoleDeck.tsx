import React from 'react';
import { APP_LOGO_URL } from '../data/consolePresets';
import { EqBandKey, GlobalParams, MixerChannel } from '../types/mixer';
import { isChannelRawMicClean } from '../utils/dspMath';
import { X32GainLedKnob } from './X32GainLedKnob';

interface LeftConsoleDeckProps {
  selectedChannel: MixerChannel;
  masterChannel: MixerChannel;
  globalParams: GlobalParams;
  talkbackActive: boolean;
  monoSumActive: boolean;
  autoFbeActive: boolean;
  uptimeText: string;
  activeEqBand: EqBandKey;
  usbConnected: boolean;
  lanConnected: boolean;
  wifiConnected: boolean;
  usbAudioActive: boolean;
  usbActiveLabel: string;
  preampMeterRef: React.RefObject<HTMLDivElement | null>;
  gateGrRef: React.RefObject<HTMLDivElement | null>;
  dynGrRef: React.RefObject<HTMLDivElement | null>;
  onUpdateGlobalParam: (key: keyof GlobalParams, val: number) => void;
  onUpdateChannelField: <K extends keyof MixerChannel>(
    key: K,
    val: MixerChannel[K],
  ) => void;
  onToggleChannelFlag: (
    key: 'phantom48v' | 'phase' | 'hpfOn' | 'gateOn' | 'compOn' | 'eqOn' | 'xtecInsert',
  ) => void;
  onSelectEqBand: (band: EqBandKey) => void;
  onUpdateEqBandParam: (param: 'freq' | 'gain', val: number) => void;
  onToggleTalkback: () => void;
  onToggleUsbMic: () => void;
  onOpenViewEq: () => void;
  onOpenEqRta?: () => void;
  onSetUnitySelected?: () => void;
  onSetRawMicSelected?: () => void;
  onToggleSoloSelected: () => void;
  onToggleMonoSum: () => void;
  onToggleMainStereo: () => void;
  onToggleAutoFbe: () => void;
  onCycleView: () => void;
  onOpenConnectTab?: () => void;
}

export const LeftConsoleDeck: React.FC<LeftConsoleDeckProps> = ({
  selectedChannel: ch,
  masterChannel,
  globalParams,
  talkbackActive,
  monoSumActive,
  autoFbeActive,
  uptimeText,
  activeEqBand,
  usbConnected,
  lanConnected,
  wifiConnected,
  usbAudioActive,
  usbActiveLabel,
  preampMeterRef,
  gateGrRef,
  dynGrRef,
  onUpdateGlobalParam,
  onUpdateChannelField,
  onToggleChannelFlag,
  onSelectEqBand,
  onUpdateEqBandParam,
  onToggleTalkback,
  onToggleUsbMic,
  onOpenViewEq,
  onOpenEqRta,
  onSetUnitySelected,
  onSetRawMicSelected,
  onToggleSoloSelected,
  onToggleMonoSum,
  onToggleMainStereo,
  onToggleAutoFbe,
  onCycleView,
  onOpenConnectTab,
}) => {
  const curEqBand = ch.eqBands[activeEqBand];
  const panDisplay =
    ch.pan === 0
      ? 'CENTER'
      : ch.pan < 0
        ? `L${Math.abs(Math.round(ch.pan))}`
        : `R${Math.round(ch.pan)}`;

  return (
    <div className="xl:w-[434px] xl:shrink-0 flex flex-col sm:flex-row items-stretch gap-1.5 h-full">
      {/* Left Module Group: Talkback/Preamp/Gate + DSP/EQ */}
      <div className="xl:w-[346px] xl:shrink-0 flex flex-col sm:flex-row gap-1 h-full">
        {/* Sub-Column 1: Talkback/Mon + Config/Preamp + Gate/Dynamics */}
        <div className="sm:w-[202px] sm:shrink-0 flex flex-col justify-between gap-1 h-full">
          {/* TALKBACK / MONITOR */}
          <div className="sap4d-module p-1.5">
            <div className="flex items-center justify-between border-b border-sky-400/20 pb-0.5 mb-1">
              <span className="text-[8.5px] font-extrabold tracking-wider text-slate-300 uppercase">
                Talkback / Mon
              </span>
              <span className="flex items-center gap-1 text-[8.5px] font-extrabold italic text-amber-400">
                <img
                  src={APP_LOGO_URL}
                  alt="HTNpro"
                  className="w-5 h-5 object-contain drop-shadow-[0_0_6px_rgba(56,189,248,0.5)] shrink-0"
                />
                HTNproX
              </span>
            </div>
            <div className="flex items-center justify-between gap-1">
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={onToggleTalkback}
                  aria-pressed={talkbackActive}
                  className={`sap4d-btn w-full px-1.5 py-0.5 rounded text-[8px] font-extrabold ${talkbackActive ? 'active-red' : ''}`}
                  title="Giảm nhẹ nhạc nền để đàm thoại"
                >
                  TALKBACK
                </button>
              </div>
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="MON LVL"
                  value={globalParams.monLevel}
                  min={0}
                  max={100}
                  defVal={80}
                  step={1}
                  palette="cyan"
                  onChange={(v) => onUpdateGlobalParam('monLevel', v)}
                />
                <span className="text-[6.5px] font-bold text-slate-300 mt-0.5">
                  MON LVL
                </span>
              </div>
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="PHONES"
                  value={globalParams.talkLevel}
                  min={0}
                  max={100}
                  defVal={55}
                  step={1}
                  palette="amber"
                  onChange={(v) => onUpdateGlobalParam('talkLevel', v)}
                />
                <span className="text-[6.5px] font-bold text-slate-300 mt-0.5">
                  PHONES
                </span>
              </div>
            </div>
          </div>

          {/* CONFIG / PREAMP */}
          <div className="sap4d-module p-1.5 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1 border-b border-sky-400/20 pb-0.5">
              <div className="flex items-center gap-1">
                <span className="text-[8.5px] font-extrabold tracking-wider text-slate-300 uppercase">
                  Preamp
                </span>
                {(ch.fbeActive || ch.vocalAssistActive) && (
                  <span className="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[6.5px] font-mono-tech font-extrabold">
                    {ch.fbeActive && ch.vocalAssistActive ? 'FBE+VOX' : ch.fbeActive ? 'FBE' : 'VOX'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[8px] font-mono-tech font-bold text-amber-300 truncate max-w-[68px]">
                  {ch.code} {ch.name}
                </span>
                {onSetRawMicSelected && ch.kind === 'input' && (
                  <button
                    type="button"
                    onClick={onSetRawMicSelected}
                    title={`Micro Mộc sạch 100% cho ${ch.code} — bỏ qua EQ/Comp/Gate/De-Esser/FX`}
                    className={`sap4d-btn px-1 py-0.5 rounded text-[6.5px] font-mono-tech font-extrabold shrink-0 ${
                      isChannelRawMicClean(ch) ? 'active-green' : 'text-emerald-200'
                    }`}
                  >
                    MỘC
                  </button>
                )}
                {onSetUnitySelected && (
                  <button
                    type="button"
                    onClick={onSetUnitySelected}
                    title={`Đưa fader ${ch.code} về 0.0 dB (Unity)`}
                    className="sap4d-btn px-1 py-0.5 rounded text-[6.5px] font-mono-tech font-extrabold text-cyan-200 shrink-0"
                  >
                    0dB
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-1 my-1">
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="GAIN"
                  value={ch.gain}
                  min={-12}
                  max={40}
                  defVal={12}
                  step={0.5}
                  palette="gain"
                  showStatusLeds
                  phantomOn={ch.phantom48v}
                  phaseOn={ch.phase}
                  signalMeterRef={preampMeterRef}
                  channelKey={ch.id}
                  onChange={(v) => onUpdateChannelField('gain', v)}
                />
                <span className="text-[7.5px] font-mono-tech font-bold text-amber-300 -mt-0.5 tabular-nums">
                  {ch.gain >= 0 ? '+' : ''}
                  {ch.gain.toFixed(1)}dB
                </span>
              </div>

              <div className="flex flex-col items-center">
                <span className="text-[6.5px] font-bold text-slate-400">PRE</span>
                <div className="w-2.5 h-10 bg-black rounded border border-slate-800 p-0.5 flex flex-col justify-end">
                  <div
                    ref={preampMeterRef}
                    className="w-full bg-gradient-to-t from-emerald-500 via-yellow-400 to-red-500 rounded-sm"
                    style={{ height: '14%' }}
                  />
                </div>
              </div>

              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="LOW CUT"
                  value={ch.hpfFreq}
                  min={20}
                  max={400}
                  defVal={85}
                  step={1}
                  palette="cyan"
                  channelKey={ch.id}
                  onChange={(v) => onUpdateChannelField('hpfFreq', v)}
                />
                <span className="text-[7.5px] font-mono-tech font-bold text-sky-300 -mt-0.5 tabular-nums">
                  {Math.round(ch.hpfFreq)}Hz
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onToggleChannelFlag('phantom48v')}
                aria-pressed={ch.phantom48v}
                className={`sap4d-btn py-0.5 rounded text-[7.5px] font-extrabold ${ch.phantom48v ? 'active-red' : ''}`}
              >
                48V
              </button>
              <button
                type="button"
                onClick={() => onToggleChannelFlag('phase')}
                aria-pressed={ch.phase}
                className={`sap4d-btn py-0.5 rounded text-[7.5px] font-extrabold ${ch.phase ? 'active-blue' : ''}`}
              >
                Ø 180
              </button>
              <button
                type="button"
                onClick={() => onToggleChannelFlag('hpfOn')}
                aria-pressed={ch.hpfOn}
                className={`sap4d-btn py-0.5 rounded text-[7.5px] font-extrabold ${ch.hpfOn ? 'active-blue' : ''}`}
              >
                LCUT
              </button>
            </div>
          </div>

          {/* GATE & DYNAMICS */}
          <div className="sap4d-module p-1.5 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between border-b border-sky-400/20 pb-0.5">
              <span className="text-[8.5px] font-extrabold tracking-wider text-slate-300 uppercase">
                Gate &amp; Dyn
              </span>
              <span className="text-[7.5px] font-mono-tech text-emerald-400">
                DSP 32
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 my-1">
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="THRESH"
                  value={ch.gateThr}
                  min={-80}
                  max={-5}
                  defVal={-55}
                  step={1}
                  palette="green"
                  channelKey={ch.id}
                  onChange={(v) => onUpdateChannelField('gateThr', v)}
                />
                <span className="text-[7px] font-mono-tech text-emerald-300 -mt-0.5 tabular-nums">
                  {Math.round(ch.gateThr)}dB
                </span>
              </div>

              <div className="flex items-end gap-1">
                <div className="flex flex-col items-center">
                  <span className="text-[6px] text-slate-400">GT</span>
                  <div className="w-1.5 h-10 bg-black border border-slate-800 rounded overflow-hidden flex flex-col justify-start">
                    <div
                      ref={gateGrRef}
                      className="w-full bg-rose-500"
                      style={{ height: '0%' }}
                    />
                  </div>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[6px] text-slate-400">CP</span>
                  <div className="w-1.5 h-10 bg-black border border-slate-800 rounded overflow-hidden flex flex-col justify-start">
                    <div
                      ref={dynGrRef}
                      className="w-full bg-amber-400"
                      style={{ height: '0%' }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="COMP"
                  value={ch.compThr}
                  min={-50}
                  max={0}
                  defVal={-18}
                  step={1}
                  palette="amber"
                  channelKey={ch.id}
                  onChange={(v) => onUpdateChannelField('compThr', v)}
                />
                <span className="text-[7px] font-mono-tech text-amber-300 -mt-0.5 tabular-nums">
                  {Math.round(ch.compThr)}dB
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onToggleChannelFlag('gateOn')}
                aria-pressed={ch.gateOn}
                className={`sap4d-btn py-0.5 rounded text-[7.5px] font-extrabold ${ch.gateOn ? 'active-green' : ''}`}
              >
                GATE
              </button>
              <button
                type="button"
                onClick={() => onToggleChannelFlag('compOn')}
                aria-pressed={ch.compOn}
                className={`sap4d-btn py-0.5 rounded text-[7.5px] font-extrabold ${ch.compOn ? 'active-amber active-yellow' : ''}`}
              >
                COMP
              </button>
            </div>
          </div>
        </div>

        {/* Sub-Column 2: DSP Transport + 4-Band Equaliser */}
        <div className="sm:w-[140px] sm:shrink-0 flex flex-col justify-between gap-1 h-full">
          {/* DSP ENGINE + LIVE MIC */}
          <div className="sap4d-module p-1.5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[8px] font-extrabold text-slate-300 uppercase">
                AUDIO I/O
              </span>
              <span className="text-[7.5px] font-mono-tech text-emerald-400">
                {uptimeText}
              </span>
            </div>
            <div className="flex items-center gap-1 mb-1.5 text-[7px] font-mono-tech">
              <button
                type="button"
                onClick={onOpenConnectTab}
                title="Mở tab SETUP/IO -> Kết nối USB Soundcard"
                className={`px-1 rounded cursor-pointer transition-colors ${usbConnected ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'}`}
              >
                USB
              </button>
              <button
                type="button"
                onClick={onOpenConnectTab}
                title="Mở tab SETUP/IO -> Kết nối LAN OSC"
                className={`px-1 rounded cursor-pointer transition-colors ${lanConnected ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40' : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'}`}
              >
                LAN
              </button>
              <button
                type="button"
                onClick={onOpenConnectTab}
                title="Mở tab SETUP/IO -> Kết nối Wi-Fi WebSocket OSC"
                className={`px-1 rounded cursor-pointer transition-colors ${wifiConnected ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'}`}
              >
                WF
              </button>
            </div>
            <button
              type="button"
              onClick={onToggleUsbMic}
              title={usbAudioActive ? 'Nhấn để ngắt kết nối USB Soundcard / Mic' : 'Kết nối tự động USB Soundcard / Mic'}
              className={`sap4d-btn w-full py-0.5 rounded text-[7.5px] font-bold truncate px-1 ${ch.inputSource === 'MIC' || usbAudioActive ? 'active-green' : ''}`}
            >
              {usbAudioActive && usbActiveLabel
                ? `🎙 ${usbActiveLabel.slice(0, 12)}`
                : '🎙 USB MIC AUTO'}
            </button>
          </div>

          {/* 4-BAND EQUALISER */}
          <div className="sap4d-module p-1.5 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between border-b border-sky-400/20 pb-0.5">
              <span className="text-[8.5px] font-extrabold tracking-wider text-sky-100 uppercase">
                Equaliser
              </span>
              <button
                type="button"
                onClick={() => onToggleChannelFlag('eqOn')}
                aria-pressed={ch.eqOn}
                className={`sap4d-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${ch.eqOn ? 'active-green' : ''}`}
              >
                EQ ON
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 my-1">
              {(
                [
                  ['high', 'HIGH'],
                  ['himid', 'HI-MID'],
                  ['lomid', 'LO-MID'],
                  ['low', 'LOW'],
                ] as const
              ).map(([bandKey, label]) => (
                <button
                  key={bandKey}
                  type="button"
                  onClick={() => onSelectEqBand(bandKey)}
                  aria-pressed={activeEqBand === bandKey}
                  className={`sap4d-btn py-0.5 rounded text-[7px] font-extrabold ${activeEqBand === bandKey ? 'active-yellow' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-around gap-1 my-1">
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="EQ GAIN"
                  value={curEqBand.gain}
                  min={-15}
                  max={15}
                  defVal={0}
                  step={0.5}
                  fineStep={0.1}
                  palette="amber"
                  bipolar
                  channelKey={`${ch.id}-${activeEqBand}`}
                  onChange={(v) => onUpdateEqBandParam('gain', v)}
                />
                <span className="text-[6.5px] font-bold text-slate-400 -mt-0.5">
                  GAIN
                </span>
              </div>
              <div className="flex flex-col items-center">
                <X32GainLedKnob
                  label="EQ FREQ"
                  value={curEqBand.freq}
                  min={30}
                  max={18000}
                  defVal={1000}
                  step={10}
                  fineStep={1}
                  palette="cyan"
                  channelKey={`${ch.id}-${activeEqBand}`}
                  onChange={(v) => onUpdateEqBandParam('freq', v)}
                />
                <span className="text-[6.5px] font-bold text-slate-400 -mt-0.5">
                  FREQ
                </span>
              </div>
            </div>

            <div className="bg-[#070a10] border border-slate-800 rounded px-1.5 py-0.5 flex items-center justify-between text-[7.5px] font-mono-tech">
              <span className="text-sky-300 font-bold">
                {curEqBand.freq >= 1000
                  ? `${(curEqBand.freq / 1000).toFixed(1)}kHz`
                  : `${Math.round(curEqBand.freq)}Hz`}
              </span>
              <span className="text-amber-300 font-bold">
                {curEqBand.gain >= 0 ? '+' : ''}
                {curEqBand.gain.toFixed(1)}dB
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 mt-1">
              <button
                type="button"
                onClick={onOpenViewEq}
                title="Mở đồ thị 4-Band Parametric EQ"
                className="sap4d-btn py-1 rounded text-[7px] font-extrabold whitespace-nowrap"
              >
                PEQ
              </button>
              {onOpenEqRta ? (
                <button
                  type="button"
                  onClick={onOpenEqRta}
                  title="Mở 15-Band EQ & RTA cho kênh đang chọn"
                  className="sap4d-btn py-1 rounded text-[7px] font-extrabold text-cyan-200 whitespace-nowrap"
                >
                  EQ/RTA
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={onToggleSoloSelected}
                aria-pressed={ch.solo}
                className={`sap4d-btn py-1 rounded text-[7px] font-extrabold whitespace-nowrap ${ch.solo ? 'active-yellow' : ''}`}
              >
                SOLO
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. COMPACT MAIN BUS STRIP */}
      <div className="xl:w-[84px] xl:shrink-0 sap4d-module p-1.5 flex flex-col justify-between h-full">
        <div className="flex items-center justify-between border-b border-sky-400/20 pb-0.5">
          <span className="text-[8.5px] font-extrabold text-sky-100 uppercase">
            Main Bus
          </span>
        </div>

        <button
          type="button"
          onClick={() => onToggleChannelFlag('xtecInsert')}
          aria-pressed={ch.xtecInsert}
          className={`sap4d-btn w-full py-1 rounded text-[7px] font-extrabold ${ch.xtecInsert ? 'active-blue' : ''}`}
        >
          XTEC INS
        </button>

        <div className="flex flex-col items-center">
          <X32GainLedKnob
            label="PAN"
            value={ch.pan}
            min={-100}
            max={100}
            defVal={0}
            step={1}
            palette="cyan"
            bipolar
            channelKey={ch.id}
            onChange={(v) => onUpdateChannelField('pan', v)}
          />
          <span className="text-[7px] font-mono-tech font-bold text-sky-300 -mt-0.5">
            {panDisplay}
          </span>
        </div>

        <div className="flex flex-col items-center">
          <X32GainLedKnob
            label="FX SEND"
            value={ch.fxSend}
            min={0}
            max={100}
            defVal={25}
            step={1}
            palette="purple"
            channelKey={ch.id}
            onChange={(v) => onUpdateChannelField('fxSend', v)}
          />
          <span className="text-[7px] font-mono-tech font-bold text-purple-300 -mt-0.5 tabular-nums">
            FX {Math.round(ch.fxSend)}%
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={onToggleMonoSum}
            aria-pressed={monoSumActive}
            className={`sap4d-btn w-full py-0.5 rounded text-[7.5px] font-extrabold ${monoSumActive ? 'active-orange' : ''}`}
          >
            MONO
          </button>
          <button
            type="button"
            onClick={onToggleMainStereo}
            aria-pressed={!masterChannel.mute}
            className={`sap4d-btn w-full py-0.5 rounded text-[7.5px] font-extrabold ${!masterChannel.mute ? 'active-red' : ''}`}
          >
            MAIN LR
          </button>
          <button
            type="button"
            onClick={onToggleAutoFbe}
            aria-pressed={autoFbeActive}
            className={`sap4d-btn w-full py-0.5 rounded text-[7.5px] font-extrabold ${autoFbeActive ? 'active-orange' : ''}`}
          >
            🛡 FBE
          </button>
          <button
            type="button"
            onClick={onCycleView}
            className="sap4d-btn active-blue w-full py-0.5 rounded text-[7.5px] font-extrabold"
          >
            VIEW
          </button>
        </div>
      </div>
    </div>
  );
};
