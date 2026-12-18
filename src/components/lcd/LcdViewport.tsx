import React from 'react';
import { HEATER_PRESETS_ORDER } from '../../data/consolePresets';
import {
  AiChatMessage,
  AiConsoleAction,
  AiConsoleSnapshot,
  AiNetworkPermissions,
  AiNetworkTelemetry,
  AiThinkingLevel,
  BankLayerId,
  ChannelStripPresetId,
  EqBandKey,
  FxActiveSlot,
  FxRackState,
  FxSlotId,
  FxSlotState,
  GeqState,
  HeaterState,
  HwConnectionState,
  LcdPageId,
  MidiBinding,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ProQBand,
  ScannedAudioDevice,
  ScannedOutputDevice,
  SceneRecallScope,
  ScribbleColor,
  SetupSubTab,
  StripIconKey,
  TestSignalMode,
  WinAudioProfile,
  WinSoundcardMode,
  XtecSideState,
  XtecState,
} from '../../types/mixer';
import { AiAgentView } from './AiAgentView';
import { AutoFbeView } from './AutoFbeView';
import { ChEqView } from './ChEqView';
import { EffectsView } from './EffectsView';
import { EqRtaView } from './EqRtaView';
import { HeaterDynView } from './HeaterDynView';
import { InOutPatchbayView } from './InOutPatchbayView';
import { MeterTickPayload, MetersHomeView } from './MetersHomeView';
import { SetupView } from './SetupView';
import { UtilityView } from './UtilityView';

interface LcdViewportProps {
  activeLcdPage: LcdPageId;
  setupSubTab?: SetupSubTab;
  setupSubTabSignal?: number;
  lcdExpanded: boolean;
  clockText: string;
  usbAudioActive: boolean;
  isRecordingWav: boolean;
  lcdPeakTextRef?: React.RefObject<HTMLSpanElement | null>;
  lcdClipBadgeRef?: React.RefObject<HTMLButtonElement | null>;
  onResetPeakHold?: () => void;
  onStepChannel?: (delta: -1 | 1) => void;
  onOpenEqRta?: () => void;
  sceneNames?: Record<number, string>;
  onRenameScene?: (slot: number, name: string) => void;
  onDeleteScene?: (slot: number) => void;
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  activeEqBand: EqBandKey;
  proQBands: ProQBand[];
  selectedProQIdx: number;
  roomEqActive?: boolean;
  onToggleRoomEq?: () => void;
  geq: GeqState;
  xtec: XtecState;
  fxRack: FxRackState;
  hwState: HwConnectionState;
  audioDevices: ScannedAudioDevice[];
  outputDevices: ScannedOutputDevice[];
  multiInputRoutes: MultiInputRoute[];
  multiOutputRoutes: MultiOutputRoute[];
  muteGroups: boolean[];
  activeBankLayer: BankLayerId;
  autoFbeActive: boolean;
  vocalActivityDetected: boolean;
  bpm: number;
  licenseActivated: boolean;
  licenseSerial: string;
  onOpenLicenseModal: () => void;
  canUndoHeater: boolean;
  hasCopiedChannel: boolean;
  onSelectLcdPage: (page: LcdPageId) => void;
  onToggleLcdExpanded: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
  onSelectChannel: (chId: number) => void;
  onSelectProQBand: (idx: number) => void;
  onUpdateProQBand: (idx: number, patch: Partial<ProQBand>) => void;
  onSelectEqBand: (band: EqBandKey) => void;
  onUpdateEqBand: (band: EqBandKey, freq: number, gain: number) => void;
  onUpdateCh15Band: (chId: number, bandIdx: number, gainDb: number) => void;
  onResetCh15Flat: (chId: number) => void;
  onToggleEqOn: () => void;
  onSetEqModel: (model: 'WING' | 'VINTAGE') => void;
  onToggleHpf: () => void;
  onToggleLpf: () => void;
  onResetEqFlat: () => void;
  onUpdateGeq: (updater: (prev: GeqState) => GeqState) => void;
  onUpdateGeqBand: (idx: number, db: number) => void;
  onApplyGeqPreset: (preset: 'flat' | 'vocal' | 'bolero' | 'edm' | 'antifb') => void;
  onCopyAB: () => void;
  onAutoAlignSub: () => void;
  onRenameChannel: (name: string) => void;
  onSetPresetColor: (color: ScribbleColor) => void;
  onSetCustomColor: (hex: string | null) => void;
  onSetIcon: (icon: StripIconKey | null) => void;
  onExportShow: () => void;
  onImportShowFile: (file: File) => void;
  onCopyChannel: () => void;
  onPasteChannel: () => void;
  onSetChannelInputSource: (chId: number, src: string) => void;
  onAssignDeviceToChannel: (chId: number, deviceId: string) => void;
  onUploadFileToChannel: (chId: number, file: File) => void;
  onOpenHwModal: () => void;
  onUpdateHeater: (updater: (prev: HeaterState) => HeaterState, saveUndo?: boolean) => void;
  onApplyHeaterPreset: (presetKey: (typeof HEATER_PRESETS_ORDER)[number]) => void;
  onUndoHeater: () => void;
  onToggleChannelMuteSolo: (key: 'mute' | 'solo') => void;
  onToggleGate: () => void;
  onUpdateGateThr: (thr: number) => void;
  onAutoSense: () => void;
  onSelectFxSlot: (slot: FxActiveSlot) => void;
  onToggleFxSlotPower: (slot: FxSlotId) => void;
  onUpdateFxSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  onSelectVocalPreset: (preset: 'pop' | 'bolero' | 'live') => void;
  onToggleVocalStage: (id: number) => void;
  onApplyVocalChain: (chId: number) => void;
  onUpdateXtec: (updater: (prev: XtecState) => XtecState) => void;
  onUpdateXtecSide: (patch: Partial<XtecSideState>) => void;
  fbeSensitivity?: 'low' | 'mid' | 'high';
  fbeScanMode?: 'auto' | 'manual' | 'live';
  fbeSubTab?: 'antifb' | 'vocal';
  lastFbeEvent?: string | null;
  onChangeFbeSensitivity?: (s: 'low' | 'mid' | 'high') => void;
  onChangeFbeScanMode?: (m: 'auto' | 'manual' | 'live') => void;
  onChangeFbeSubTab?: (t: 'antifb' | 'vocal') => void;
  onToggleAutoFbe: () => void;
  onToggleChannelFbe?: (chId: number) => void;
  onToggleChannelVocalAssist?: (chId: number) => void;
  onScanFbeChannel: (chId: number, source?: 'fbe' | 'vocal') => void;
  onScanFbeVocalBank: () => void;
  onClearFbeNotches: (chId: number) => void;
  onToggleFbeNotch: (chId: number, idx: number) => void;
  onOpenEqRtaForChannel?: (chId: number) => void;
  onScanUsbDevices: () => void;
  onUnlockAndScanDevices: () => void;
  onToggleMultiInput: (deviceId: string, label: string, chId: number, enabled: boolean) => void;
  onChangeMultiInputChannel: (deviceId: string, label: string, chId: number) => void;
  onToggleMultiOutput: (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => void;
  onChangeMultiOutputBus: (deviceId: string, label: string, bus: OutputBusTarget) => void;
  onRoutePreferredKind: (kind: 'MAC_LPB' | 'WIN_ASIO' | 'AUTO' | 'USB18') => void;
  onToggleLan: () => void;
  onToggleWifi: () => void;
  onToggleMuteGroup: (idx: number) => void;
  onAllMuteToggle: () => void;
  onClearSolo: () => void;
  onSelectBankLayer: (layer: BankLayerId) => void;
  onToggleWavRecord: () => void;
  onTapTempo: () => void;
  onSetInputSource: (src: string) => void;
  onUploadAudioFile: (file: File) => void;
  recallScope: SceneRecallScope;
  currentSceneSlot: number;
  onToggleRecallSafe: (chId: number) => void;
  onToggleRecallScope: (key: keyof SceneRecallScope) => void;
  onLoadScene: (slot: number) => void;
  onSaveScene: () => void;
  midiBindingCount: number;
  midiBindings: MidiBinding[];
  midiLearnTarget: 'fader' | 'mute' | 'pan';
  onChangeMidiLearnTarget: (target: 'fader' | 'mute' | 'pan') => void;
  onDeleteMidiBinding: (idx: number) => void;
  onClearMidiBindings: () => void;
  onResumeAudio: () => void;
  muteDefaultOut: boolean;
  onToggleMuteDefaultOut: () => void;
  onTestOutputDevice: (deviceId: string, label: string) => void;
  onUpdateHwState: (patch: Partial<HwConnectionState>) => void;
  onDownloadOscBridge: () => void;
  onScanMidi: () => void;
  onToggleMidiLearn: () => void;
  canUndoConsole?: boolean;
  canRedoConsole?: boolean;
  onUndoConsole?: () => void;
  onRedoConsole?: () => void;
  usbActiveLabel?: string;
  pinkNoiseActive?: boolean;
  onTogglePinkNoise?: () => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onApplyVocalEqPreset?: (chId: number, preset: 'clean' | 'warm' | 'bright' | 'antimud') => void;
  winAudioProfile: WinAudioProfile;
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  audioTelemetry: {
    sampleRate: number;
    baseLatencyMs: number;
    state?: string;
    activeInputCount: number;
    activeOutputCount: number;
    workletActive?: boolean;
    setSinkIdSupported?: boolean;
    midiSupported?: boolean;
    defaultOutputMuted?: boolean;
  };
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  selectedAudioDeviceId: string;
  onSelectAudioDeviceId: (deviceId: string) => void;
  onConnectSoundcardInput: (deviceId: string, label: string, chId: number) => void;
  onAutoConnectSoundcardPair: () => void;
  onDisconnectAllSoundcards: () => void;
  autoDucking: boolean;
  duckingActive: boolean;
  testSignalMode: TestSignalMode | null;
  testSignalLevelDb: number;
  ecoCpuMode: boolean;
  savedSceneSlots: number[];
  onToggleAutoDucking: () => void;
  onToggleTestSignal: (mode: TestSignalMode) => void;
  onChangeTestSignalLevelDb: (db: number) => void;
  onResetSelectedUnity: () => void;
  onApplyStripPreset: (presetId: ChannelStripPresetId) => void;
  onResetConsole: () => void;
  onToggleEcoCpu: () => void;
  onClearPacketLogs: () => void;
  activeFileName?: string | null;
  onStopAudioFile?: (chId: number) => void;
  onOpenShortcutsModal?: () => void;
  aiMessages: AiChatMessage[];
  aiIsRunning: boolean;
  aiThinkingLevel: AiThinkingLevel;
  aiAutoApply: boolean;
  aiCanUndo: boolean;
  aiPermissions: AiNetworkPermissions;
  aiNetworkStatus: AiNetworkTelemetry;
  onChangeAiThinkingLevel: (level: AiThinkingLevel) => void;
  onChangeAiAutoApply: (val: boolean) => void;
  onToggleAiPermission: (key: keyof AiNetworkPermissions) => void;
  onGrantAllAiNetworkPerms: () => void;
  onRefreshAiNetwork: () => void;
  onSyncAllOsc: () => void;
  onSendAiPrompt: (prompt: string) => void;
  onApplyLocalAiMacro: (profile: string) => void;
  onApplyAiActions: (msgId: string, actions: AiConsoleAction[]) => void;
  onInspectAiTarget: (target: string) => void;
  onUndoAiMix: () => void;
  onClearAiMessages: () => void;
  getLiveAiTelemetry: () => AiConsoleSnapshot;
}

const BEZEL_TABS: { page: LcdPageId; label: string }[] = [
  { page: 'METERS', label: 'HOME' },
  { page: 'ROUTING', label: 'EQ/RTA' },
  { page: 'SETUP', label: 'SETUP/IO' },
  { page: 'LIBRARY', label: 'COM/GATE' },
  { page: 'EFFECTS', label: 'EFFECTS' },
  { page: 'AUTOFBE', label: 'AUTO FBE' },
  { page: 'MUTEG', label: 'IN/OUT' },
  { page: 'UTILITY', label: 'UTILITY' },
  { page: 'AI_AGENT', label: 'AI AGENT' },
];

export const LcdViewport: React.FC<LcdViewportProps> = (props) => {
  const {
    activeLcdPage,
    setupSubTab,
    setupSubTabSignal,
    lcdExpanded,
    clockText,
    usbAudioActive,
    isRecordingWav,
    selectedChannel,
    geq,
    onSelectLcdPage,
    onToggleLcdExpanded,
  } = props;

  return (
    <div
      id="console-lcd-shell"
      className={`flex-1 min-w-0 min-h-[340px] xl:min-h-0 mixer-module p-1.5 flex gap-1.5 xl:h-full ${lcdExpanded ? 'lcd-expanded' : ''}`}
    >
      {/* Main Black-Glass LCD Screen */}
      <div className="flex-1 min-w-0 bg-[#05080f] border-2 border-[#1f293d] rounded-md p-1.5 flex flex-col overflow-hidden">
        {/* Top Console Status Strip */}
        <div className="flex items-center justify-between gap-2 bg-[#0b101a] border border-slate-800/80 rounded px-2 py-0.5 mb-1 shrink-0 text-[8px] font-mono-tech">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-extrabold text-amber-400 tracking-wider shrink-0">
              HTNproX X32
            </span>
            <div className="flex items-center gap-0.5 min-w-0">
              {props.onStepChannel && (
                <button
                  type="button"
                  onClick={() => props.onStepChannel!(-1)}
                  title="Kênh trước (Phím Mũi tên trái)"
                  aria-label="Chọn kênh trước"
                  className="hw-btn px-1 py-0 rounded text-[7px] font-extrabold text-slate-300"
                >
                  ‹
                </button>
              )}
              <span className="text-sky-300 font-bold truncate max-w-[130px]">
                SEL: {selectedChannel.code} {selectedChannel.name}
              </span>
              {props.onStepChannel && (
                <button
                  type="button"
                  onClick={() => props.onStepChannel!(1)}
                  title="Kênh tiếp theo (Phím Mũi tên phải)"
                  aria-label="Chọn kênh tiếp theo"
                  className="hw-btn px-1 py-0 rounded text-[7px] font-extrabold text-slate-300"
                >
                  ›
                </button>
              )}
            </div>
            <span
              className={`px-1 rounded text-[7px] font-extrabold whitespace-nowrap ${usbAudioActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}
            >
              {usbAudioActive
                ? 'USB AUDIO LIVE'
                : typeof window !== 'undefined' && window.htnproxDesktop?.isDesktop
                  ? `DESKTOP ${Math.round(props.audioTelemetry.sampleRate / 1000)}kHz`
                  : `${Math.round(props.audioTelemetry.sampleRate / 1000)}kHz${props.audioTelemetry.workletActive ? ' DSP' : ''}`}
            </span>
            {props.lcdPeakTextRef && (
              <button
                ref={props.lcdClipBadgeRef}
                type="button"
                data-clip="0"
                onClick={props.onResetPeakHold}
                title="Giữ đỉnh Master dBTP (Nhấp để xóa đỉnh Peak Hold)"
                className="px-1.5 py-0 rounded border border-slate-700 bg-slate-900/90 text-[7px] font-mono-tech font-extrabold text-emerald-300 data-[clip=1]:border-rose-500 data-[clip=1]:bg-rose-950/70 data-[clip=1]:text-rose-200 whitespace-nowrap"
              >
                PK <span ref={props.lcdPeakTextRef}>-36.0 dB</span>
              </button>
            )}
            {isRecordingWav && (
              <span className="px-1 rounded bg-rose-600 text-white font-extrabold whitespace-nowrap">
                ● REC WAV
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {props.onUndoConsole && (
              <button
                type="button"
                disabled={!props.canUndoConsole}
                onClick={props.onUndoConsole}
                title="Hoàn tác (Ctrl+Z)"
                aria-label="Hoàn tác thao tác mixer"
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${props.canUndoConsole ? 'text-amber-300' : 'opacity-40 cursor-not-allowed'}`}
              >
                ↶
              </button>
            )}
            {props.onRedoConsole && (
              <button
                type="button"
                disabled={!props.canRedoConsole}
                onClick={props.onRedoConsole}
                title="Làm lại (Ctrl+Shift+Z)"
                aria-label="Làm lại thao tác mixer"
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${props.canRedoConsole ? 'text-sky-300' : 'opacity-40 cursor-not-allowed'}`}
              >
                ↷
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectLcdPage('AI_AGENT')}
              aria-pressed={activeLcdPage === 'AI_AGENT'}
              title="Mở Trợ lý Kỹ sư Âm thanh AI"
              className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                activeLcdPage === 'AI_AGENT'
                  ? 'active-blue border-cyan-400 text-cyan-200'
                  : 'text-cyan-300 border-cyan-500/40'
              }`}
            >
              AI AGENT
            </button>
            <button
              type="button"
              onClick={props.onOpenLicenseModal}
              data-testid="license-status-btn"
              className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold cursor-pointer ${
                props.licenseActivated
                  ? 'border-emerald-500/50 text-emerald-300 bg-emerald-950/40'
                  : 'border-amber-400 text-amber-300 bg-amber-950/50'
              }`}
            >
              {props.licenseActivated ? '🔓 PRO KEY OK' : '🔒 NHẬP KEY OFFLINE'}
            </button>
            <span className="text-slate-300">{clockText}</span>
            {props.onOpenShortcutsModal && (
              <button
                type="button"
                onClick={props.onOpenShortcutsModal}
                title="Phím tắt & Điều khiển chính xác (?)"
                aria-label="Mở bảng phím tắt"
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-slate-300"
              >
                ⌨ ?
              </button>
            )}
            <button
              type="button"
              onClick={onToggleLcdExpanded}
              aria-pressed={lcdExpanded}
              className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${lcdExpanded ? 'active-blue' : ''}`}
            >
              {lcdExpanded ? 'EXIT FULL' : 'FULL'}
            </button>
          </div>
        </div>

        {/* Active LCD View */}
        {activeLcdPage === 'METERS' && (
          <MetersHomeView
            channels={props.channels}
            proQBands={props.proQBands}
            selectedProQIdx={props.selectedProQIdx}
            selectedChannel={selectedChannel}
            onSelectProQBand={props.onSelectProQBand}
            onUpdateProQBand={props.onUpdateProQBand}
            onSelectChannel={props.onSelectChannel}
            onUpdateEqBand={props.onUpdateEqBand}
            onUpdateCh15Band={props.onUpdateCh15Band}
            onResetCh15Flat={props.onResetCh15Flat}
            onUpdateGeqBand={props.onUpdateGeqBand}
            onUpdateChannel={props.onUpdateChannel}
            geqBands={geq.abSlot === 'B' ? geq.bandsB : geq.bandsA}
            geqActive={geq.active}
            roomEqActive={props.roomEqActive}
            onToggleRoomEq={props.onToggleRoomEq}
            onSelectGeqBand={(idx) => props.onUpdateGeq((p) => ({ ...p, selectedBand: idx }))}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'HOME' && (
          <ChEqView
            channel={selectedChannel}
            activeEqBand={props.activeEqBand}
            licenseActivated={props.licenseActivated}
            onSelectEqBand={props.onSelectEqBand}
            onToggleEqOn={props.onToggleEqOn}
            onSetEqModel={props.onSetEqModel}
            onToggleHpf={props.onToggleHpf}
            onToggleLpf={props.onToggleLpf}
            onResetEqFlat={props.onResetEqFlat}
            onUpdateBand={props.onUpdateEqBand}
            onOpenEqRta={props.onOpenEqRta}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'ROUTING' && (
          <EqRtaView
            channels={props.channels}
            selectedChannel={selectedChannel}
            geq={geq}
            pinkNoiseActive={props.pinkNoiseActive}
            testSignalLevelDb={props.testSignalLevelDb}
            licenseActivated={props.licenseActivated}
            licenseSerial={props.licenseSerial}
            onOpenLicenseModal={props.onOpenLicenseModal}
            onUpdateGeq={props.onUpdateGeq}
            onApplyGeqPreset={props.onApplyGeqPreset}
            onCopyAB={props.onCopyAB}
            onAutoAlignSub={props.onAutoAlignSub}
            onSelectChannel={props.onSelectChannel}
            onUpdateCh15Band={props.onUpdateCh15Band}
            onResetCh15Flat={props.onResetCh15Flat}
            onUpdateChannel={props.onUpdateChannel}
            onToggleChannelFbe={props.onToggleChannelFbe}
            onToggleChannelVocalAssist={props.onToggleChannelVocalAssist}
            onClearFbeNotches={props.onClearFbeNotches}
            onTogglePinkNoise={props.onTogglePinkNoise}
            onChangeTestSignalLevelDb={props.onChangeTestSignalLevelDb}
            registerTick={props.registerTick}
          />
        )}

        {(activeLcdPage === 'SETUP' || activeLcdPage === 'CONNECT') && (
          <SetupView
            initialSubTab={activeLcdPage === 'CONNECT' ? 'connect' : setupSubTab || 'connect'}
            subTabSignal={setupSubTabSignal}
            channels={props.channels}
            channel={selectedChannel}
            licenseActivated={props.licenseActivated}
            hwState={props.hwState}
            audioDevices={props.audioDevices}
            outputDevices={props.outputDevices}
            multiInputRoutes={props.multiInputRoutes}
            multiOutputRoutes={props.multiOutputRoutes}
            selectedAudioDeviceId={props.selectedAudioDeviceId}
            usbAudioActive={usbAudioActive}
            winAudioProfile={props.winAudioProfile}
            winSplitMode={props.winSplitMode}
            autoHotplug={props.autoHotplug}
            muteDefaultOut={props.muteDefaultOut}
            audioTelemetry={props.audioTelemetry}
            midiBindings={props.midiBindings}
            midiLearnTarget={props.midiLearnTarget}
            onChangeMidiLearnTarget={props.onChangeMidiLearnTarget}
            onDeleteMidiBinding={props.onDeleteMidiBinding}
            onClearMidiBindings={props.onClearMidiBindings}
            onResumeAudio={props.onResumeAudio}
            onToggleMuteDefaultOut={props.onToggleMuteDefaultOut}
            onTestOutputDevice={props.onTestOutputDevice}
            onUpdateHwState={props.onUpdateHwState}
            onDownloadOscBridge={props.onDownloadOscBridge}
            onChangeWinAudioProfile={props.onChangeWinAudioProfile}
            onChangeWinSplitMode={props.onChangeWinSplitMode}
            onToggleAutoHotplug={props.onToggleAutoHotplug}
            onOpenWinSoundSettings={props.onOpenWinSoundSettings}
            onScanUsbDevices={props.onScanUsbDevices}
            onUnlockAndScanDevices={props.onUnlockAndScanDevices}
            onSelectAudioDeviceId={props.onSelectAudioDeviceId}
            onConnectSoundcardInput={props.onConnectSoundcardInput}
            onAutoConnectSoundcardPair={props.onAutoConnectSoundcardPair}
            onDisconnectAllSoundcards={props.onDisconnectAllSoundcards}
            onScanMidi={props.onScanMidi}
            onToggleMidiLearn={props.onToggleMidiLearn}
            onToggleMultiInput={props.onToggleMultiInput}
            onChangeMultiInputChannel={props.onChangeMultiInputChannel}
            onToggleMultiOutput={props.onToggleMultiOutput}
            onChangeMultiOutputBus={props.onChangeMultiOutputBus}
            onRoutePreferredKind={(k) => props.onRoutePreferredKind(k)}
            onToggleLan={props.onToggleLan}
            onToggleWifi={props.onToggleWifi}
            onOpenHwModal={props.onOpenHwModal}
            onClearPacketLogs={props.onClearPacketLogs}
            onSelectChannel={props.onSelectChannel}
            onSetChannelInputSource={props.onSetChannelInputSource}
            onAssignDeviceToChannel={props.onAssignDeviceToChannel}
            onUploadFileToChannel={props.onUploadFileToChannel}
            onRenameChannel={props.onRenameChannel}
            onSetPresetColor={props.onSetPresetColor}
            onSetCustomColor={props.onSetCustomColor}
            onSetIcon={props.onSetIcon}
            onExportShow={props.onExportShow}
            onImportShowFile={props.onImportShowFile}
            onCopyChannel={props.onCopyChannel}
            onPasteChannel={props.onPasteChannel}
            hasCopiedChannel={props.hasCopiedChannel}
            recallScope={props.recallScope}
            currentSceneSlot={props.currentSceneSlot}
            savedSceneSlots={props.savedSceneSlots}
            sceneNames={props.sceneNames}
            onToggleRecallSafe={props.onToggleRecallSafe}
            onToggleRecallScope={props.onToggleRecallScope}
            onLoadScene={props.onLoadScene}
            onSaveScene={props.onSaveScene}
            onRenameScene={props.onRenameScene}
            onDeleteScene={props.onDeleteScene}
            onResetConsole={props.onResetConsole}
            onApplyStripPreset={props.onApplyStripPreset}
          />
        )}

        {activeLcdPage === 'LIBRARY' && (
          <HeaterDynView
            channel={selectedChannel}
            onUpdateHeater={props.onUpdateHeater}
            onApplyPreset={props.onApplyHeaterPreset}
            onUndoHeater={props.onUndoHeater}
            canUndo={props.canUndoHeater}
            onToggleChannelFlag={props.onToggleChannelMuteSolo}
            onToggleGate={props.onToggleGate}
            onUpdateGateThr={props.onUpdateGateThr}
            onAutoSense={props.onAutoSense}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'EFFECTS' && (
          <EffectsView
            channels={props.channels}
            selectedChId={selectedChannel.id}
            bpm={props.bpm}
            fxRack={props.fxRack}
            xtec={props.xtec}
            licenseActivated={props.licenseActivated}
            licenseSerial={props.licenseSerial}
            onOpenLicenseModal={props.onOpenLicenseModal}
            onSelectSlot={props.onSelectFxSlot}
            onToggleSlotPower={props.onToggleFxSlotPower}
            onUpdateSlot={props.onUpdateFxSlot}
            onSelectVocalPreset={props.onSelectVocalPreset}
            onToggleVocalStage={props.onToggleVocalStage}
            onApplyVocalChain={props.onApplyVocalChain}
            onSelectTargetCh={props.onSelectChannel}
            onUpdateXtec={props.onUpdateXtec}
            onUpdateXtecSide={props.onUpdateXtecSide}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'AUTOFBE' && (
          <AutoFbeView
            channel={selectedChannel}
            channels={props.channels}
            autoFbeActive={props.autoFbeActive}
            vocalActivityDetected={props.vocalActivityDetected}
            usbActiveLabel={props.usbActiveLabel}
            licenseActivated={props.licenseActivated}
            licenseSerial={props.licenseSerial}
            fbeSensitivity={props.fbeSensitivity}
            fbeScanMode={props.fbeScanMode}
            fbeSubTab={props.fbeSubTab}
            lastFbeEvent={props.lastFbeEvent}
            onChangeFbeSensitivity={props.onChangeFbeSensitivity}
            onChangeFbeScanMode={props.onChangeFbeScanMode}
            onChangeFbeSubTab={props.onChangeFbeSubTab}
            onSelectChannel={props.onSelectChannel}
            onOpenLicenseModal={props.onOpenLicenseModal}
            onToggleAutoFbe={props.onToggleAutoFbe}
            onToggleChannelFbe={props.onToggleChannelFbe}
            onToggleChannelVocalAssist={props.onToggleChannelVocalAssist}
            onScanChannel={props.onScanFbeChannel}
            onScanVocalBank={props.onScanFbeVocalBank}
            onClearNotches={props.onClearFbeNotches}
            onToggleNotch={props.onToggleFbeNotch}
            onOpenEqRtaForChannel={props.onOpenEqRtaForChannel}
            onUpdateChannel={props.onUpdateChannel}
            onApplyVocalEqPreset={props.onApplyVocalEqPreset}
            autoDucking={props.autoDucking}
            duckingActive={props.duckingActive}
            onToggleAutoDucking={props.onToggleAutoDucking}
            registerTick={props.registerTick}
          />
        )}


        {activeLcdPage === 'MUTEG' && (
          <InOutPatchbayView
            channels={props.channels}
            selectedChId={selectedChannel.id}
            usbAudioActive={usbAudioActive}
            muteGroups={props.muteGroups}
            onToggleMuteGroup={props.onToggleMuteGroup}
            onAllMuteToggle={props.onAllMuteToggle}
            onClearSolo={props.onClearSolo}
            onSelectChannel={props.onSelectChannel}
            onUpdateChannel={props.onUpdateChannel}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'UTILITY' && (
          <UtilityView
            channels={props.channels}
            selectedChannel={selectedChannel}
            activeBankLayer={props.activeBankLayer}
            bpm={props.bpm}
            isRecordingWav={isRecordingWav}
            autoDucking={props.autoDucking}
            duckingActive={props.duckingActive}
            testSignalMode={props.testSignalMode}
            ecoCpuMode={props.ecoCpuMode}
            onToggleEcoCpu={props.onToggleEcoCpu}
            onSelectBankLayer={props.onSelectBankLayer}
            onSelectChannel={props.onSelectChannel}
            onToggleWavRecord={props.onToggleWavRecord}
            onTapTempo={props.onTapTempo}
            onToggleAutoDucking={props.onToggleAutoDucking}
            onToggleTestSignal={props.onToggleTestSignal}
            onResetSelectedUnity={props.onResetSelectedUnity}
            onCopyChannel={props.onCopyChannel}
            onPasteChannel={props.onPasteChannel}
            hasCopiedChannel={props.hasCopiedChannel}
            onSetInputSource={props.onSetInputSource}
            onUploadAudioFile={props.onUploadAudioFile}
            activeFileName={props.activeFileName}
            onStopAudioFile={props.onStopAudioFile}
            onRoutePreferredKind={(k) => props.onRoutePreferredKind(k)}
            registerTick={props.registerTick}
          />
        )}

        {activeLcdPage === 'AI_AGENT' && (
          <AiAgentView
            selectedChannel={selectedChannel}
            channels={props.channels}
            fxRack={props.fxRack}
            geq={geq}
            bpm={props.bpm}
            autoFbeActive={props.autoFbeActive}
            autoDucking={props.autoDucking}
            usbAudioActive={usbAudioActive}
            messages={props.aiMessages}
            isRunning={props.aiIsRunning}
            thinkingLevel={props.aiThinkingLevel}
            autoApply={props.aiAutoApply}
            canUndoAi={props.aiCanUndo}
            aiPermissions={props.aiPermissions}
            networkStatus={props.aiNetworkStatus}
            onChangeThinkingLevel={props.onChangeAiThinkingLevel}
            onChangeAutoApply={props.onChangeAiAutoApply}
            onToggleAiPermission={props.onToggleAiPermission}
            onGrantAllAiNetworkPerms={props.onGrantAllAiNetworkPerms}
            onRefreshNetwork={props.onRefreshAiNetwork}
            onSyncAllOsc={props.onSyncAllOsc}
            onSendPrompt={props.onSendAiPrompt}
            onApplyLocalMacro={props.onApplyLocalAiMacro}
            onApplyActions={props.onApplyAiActions}
            onInspectTarget={props.onInspectAiTarget}
            onUndoAiMix={props.onUndoAiMix}
            onClearMessages={props.onClearAiMessages}
            getLiveTelemetry={props.getLiveAiTelemetry}
            registerTick={props.registerTick}
          />
        )}
      </div>

      {/* Right Hardware Bezel Column (9 Screen Buttons) */}
      <nav
        aria-label="Console Display Modes"
        className="w-[68px] shrink-0 flex flex-col justify-between gap-1"
      >
        {BEZEL_TABS.map((t) => {
          const isAct = activeLcdPage === t.page || (t.page === 'SETUP' && activeLcdPage === 'CONNECT');
          const isLocked =
            !props.licenseActivated &&
            (t.page === 'ROUTING' || t.page === 'EFFECTS' || t.page === 'AUTOFBE');
          return (
            <button
              key={t.page}
              type="button"
              onClick={() => onSelectLcdPage(t.page)}
              aria-pressed={isAct}
              className={`bezel-btn hw-btn flex-1 rounded text-[7.5px] font-extrabold px-1 flex items-center justify-center gap-0.5 ${isAct ? 'active-blue' : ''}`}
            >
              <span>{t.label}</span>
              {isLocked && <span className="text-[7px] text-amber-300" aria-hidden="true">🔒</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
