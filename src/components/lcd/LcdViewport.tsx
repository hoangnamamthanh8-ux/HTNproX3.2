import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Home,
  LayoutGrid,
  ShieldAlert,
  SlidersHorizontal,
  SlidersVertical,
  Sparkles,
} from 'lucide-react';
import { MidiPresetId } from '../../utils/consoleUpgrades';
import {
  APP_LOGO_URL,
  APP_THEME_PRESETS,
  AUTO_FX_9_MODES,
  HEATER_PRESETS_ORDER,
} from '../../data/consolePresets';
import { computeLcdCustomPalette, normalizeHexColor, pushCustomSwatchColor } from '../../utils/dspMath';
import {
  AppThemeId,
  AutoFxModePreset,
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
  LcdContrastLevel,
  LcdPageId,
  LcdThemeId,
  MatrixBusId,
  MatrixCrosspoint,
  MatrixMr32PresetId,
  MatrixMr32State,
  MatrixOutputBus,
  MatrixSourceBank,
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
  AudioBufferSize,
  AudioTelemetrySnapshot,
  WinAudioProfile,
  WinSoundcardMode,
  XtecSideState,
  XtecState,
} from '../../types/mixer';
import { MeterTickPayload, MetersHomeView } from './MetersHomeView';
import { ConsoleStripLinkBar } from './ConsoleStripLinkBar';
import { audioEngine } from '../../audio/audioEngine';

const AutoFbeView = React.lazy(() => import('./AutoFbeView').then((m) => ({ default: m.AutoFbeView })));
const ChEqView = React.lazy(() => import('./ChEqView').then((m) => ({ default: m.ChEqView })));
const EffectsView = React.lazy(() => import('./EffectsView').then((m) => ({ default: m.EffectsView })));
const HeaterDynView = React.lazy(() => import('./HeaterDynView').then((m) => ({ default: m.HeaterDynView })));
const MatrixMr32View = React.lazy(() => import('./MatrixMr32View').then((m) => ({ default: m.MatrixMr32View })));
const SetupView = React.lazy(() => import('./SetupView').then((m) => ({ default: m.SetupView })));

const LcdLazyFallback = (
  <div className="flex-1 flex items-center justify-center text-[10px] font-mono-tech text-slate-400">
    Đang tải màn hình...
  </div>
);

interface LcdViewportProps {
  activeLcdPage: LcdPageId;
  setupSubTab?: SetupSubTab;
  setupSubTabSignal?: number;
  lcdExpanded: boolean;
  lcdTheme?: LcdThemeId;
  lcdContrast?: LcdContrastLevel;
  lcdCustomBg?: string;
  onChangeLcdTheme?: (id: LcdThemeId) => void;
  onChangeLcdContrast?: (level: LcdContrastLevel) => void;
  onChangeLcdCustomBg?: (hex: string) => void;
  clockText: string;
  usbAudioActive: boolean;
  isRecordingWav: boolean;
  lcdPeakTextRef?: React.RefObject<HTMLSpanElement | null>;
  lcdClipBadgeRef?: React.RefObject<HTMLButtonElement | null>;
  lcdLufsTextRef?: React.RefObject<HTMLSpanElement | null>;
  lcdPhaseTextRef?: React.RefObject<HTMLSpanElement | null>;
  lcdLimGrTextRef?: React.RefObject<HTMLSpanElement | null>;
  onResetPeakHold?: () => void;
  onStepChannel?: (delta: -1 | 1) => void;
  onOpenEqRta?: () => void;
  sceneNames?: Record<number, string>;
  onRenameScene?: (slot: number, name: string) => void;
  onDeleteScene?: (slot: number) => void;
  onDuplicateScene?: () => void;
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
  onOpenAboutModal?: () => void;
  canUndoHeater: boolean;
  hasCopiedChannel: boolean;
  onSelectLcdPage: (page: LcdPageId) => void;
  onNavigatePage?: (page: LcdPageId, setupSub?: SetupSubTab) => void;
  onToggleLcdExpanded: () => void;
  isMobileOrTablet?: boolean;
  mobileFadersOpen?: boolean;
  onToggleMobileFaders?: () => void;
  appTheme?: AppThemeId;
  onChangeAppTheme?: (theme: AppThemeId) => void;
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
  sendsOnFaderIdx?: number | null;
  onToggleSof?: (idx: number) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onToggleFxReturnMute?: (fxChId: number) => void;
  onChangeFxReturnFader?: (fxChId: number, pct: number) => void;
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
  onToggleLockFbeNotch?: (chId: number, idx: number) => void;
  onUndoFbeNotch?: (chId: number) => void;
  onOpenEqRtaForChannel?: (chId: number) => void;
  onApplyRoomFxAndEq?: (payload: {
    modeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    modePreset: AutoFxModePreset;
    saveEqChId: number;
    eq15Gains: number[];
    suggestedHpfHz: number;
    summary: string;
  }) => void;
  onResetCapturedMode?: (modeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => void;
  onEnsureAudio?: () => void;
  onScanUsbDevices: () => void;
  onUnlockAndScanDevices: () => void;
  onToggleMultiInput: (deviceId: string, label: string, chId: number, enabled: boolean) => void;
  onChangeMultiInputChannel: (deviceId: string, label: string, chId: number) => void;
  onToggleMultiOutput: (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => void;
  onChangeMultiOutputBus: (deviceId: string, label: string, bus: OutputBusTarget) => void;
  onRoutePreferredKind: (kind: 'AUTO' | 'USB18') => void;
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
  onApplyMidiPreset?: (presetId: MidiPresetId) => void;
  sidechainKeyChId?: number | null;
  duckDepthDb?: number;
  onChangeSidechainKeyChId?: (chId: number | null) => void;
  onChangeDuckDepthDb?: (db: number) => void;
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
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onApplyVocalEqPreset?: (chId: number, preset: 'clean' | 'warm' | 'bright' | 'antimud') => void;
  winAudioProfile: WinAudioProfile;
  audioBufferSamples?: AudioBufferSize;
  customLatencyMs?: number | null;
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  audioBusy?: boolean;
  audioTelemetry: AudioTelemetrySnapshot;
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeAudioBufferSamples?: (bufferSamples: AudioBufferSize) => void;
  onChangeCustomLatencyMs?: (ms: number | null) => void;
  onApplyAudioLatencyNow?: () => void;
  onQuickLowLatency?: () => void;
  onRefreshAudioTelemetry?: () => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  selectedAudioDeviceId: string;
  onSelectAudioDeviceId: (deviceId: string) => void;
  onConnectSoundcardInput: (deviceId: string, label: string, chId: number) => void;
  onAutoConnectSoundcardPair: () => void;
  onDisconnectAllSoundcards: () => void;
  onUseBuiltInMic?: () => void;
  autoDucking: boolean;
  duckingActive: boolean;
  ecoCpuMode: boolean;
  savedSceneSlots: number[];
  onToggleAutoDucking: () => void;
  onResetSelectedUnity: () => void;
  onApplyStripPreset: (presetId: ChannelStripPresetId) => void;
  onResetConsole: () => void;
  onToggleEcoCpu: () => void;
  remoteSyncEnabled?: boolean;
  remoteSyncStatus?: 'off' | 'connecting' | 'live' | 'error';
  remoteClientCount?: number;
  onOpenRemoteSyncModal?: () => void;
  onClearPacketLogs: () => void;
  activeFileName?: string | null;
  onStopAudioFile?: (chId: number) => void;
  onOpenShortcutsModal?: () => void;
  matrixMr32: MatrixMr32State;
  onUpdateMatrixBus: (
    busId: MatrixBusId,
    updater: (bus: MatrixOutputBus) => Partial<MatrixOutputBus>,
  ) => void;
  onToggleMatrixLink: (oddBusId: 1 | 3 | 5) => void;
  onSelectMatrixBus: (busId: MatrixBusId) => void;
  onChangeMatrixSourceBank: (bank: MatrixSourceBank) => void;
  onSelectMatrixSource: (sourceId: string) => void;
  onChangeMatrixTemp: (tempCelsius: number) => void;
  onUpdateMatrixCrosspoint: (
    busId: MatrixBusId,
    sourceId: string,
    updater: (cur: MatrixCrosspoint) => Partial<MatrixCrosspoint>,
  ) => void;
  onClearMatrixBusRoutes: (busId: MatrixBusId) => void;
  onApplyMatrixPreset: (presetId: MatrixMr32PresetId) => void;
}

const BEZEL_TABS: {
  page: LcdPageId;
  label: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string; style?: React.CSSProperties }>;
}[] = [
  { page: 'METERS', label: 'HOME', Icon: Home },
  { page: 'SETUP', label: 'SETUP/IO', Icon: SlidersHorizontal },
  { page: 'LIBRARY', label: 'HEATER DYN', Icon: Flame },
  { page: 'EFFECTS', label: 'EFFECTS', Icon: Sparkles },
  { page: 'AUTOFBE', label: 'AUTO FBE', Icon: ShieldAlert },
  { page: 'MATRIX', label: 'MATRIX', Icon: LayoutGrid },
];

export const LcdViewport: React.FC<LcdViewportProps> = (props) => {
  const {
    activeLcdPage,
    setupSubTab,
    setupSubTabSignal,
    lcdExpanded,
    appTheme = 'obsidian',
    lcdTheme = 'obsidian',
    lcdContrast = 'normal',
    lcdCustomBg = '#102033',
    onChangeAppTheme,
    onChangeLcdTheme,
    onChangeLcdContrast,
    onChangeLcdCustomBg,
    clockText,
    usbAudioActive,
    isRecordingWav,
    selectedChannel,
    geq,
    onSelectLcdPage,
    onToggleLcdExpanded,
  } = props;

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(lcdCustomBg);
  const [customSwatches, setCustomSwatches] = useState<string[]>(() => {
    const defaults = ['#0b1628', '#1d1430', '#132a20', '#2b1c12', '#dce7f3', '#f3ece1'];
    try {
      const raw = localStorage.getItem('htnprox_lcd_custom_swatches_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((x): x is string => typeof x === 'string' && /^#[a-f\d]{6}$/i.test(x));
          if (valid.length > 0) return valid.slice(0, 6);
        }
      }
    } catch {
      // ignore
    }
    return defaults;
  });
  const shellRef = useRef<HTMLDivElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const activeAppPreset =
    APP_THEME_PRESETS.find((t) => t.id === appTheme) || APP_THEME_PRESETS[0];
  const customPalette = useMemo(() => computeLcdCustomPalette(lcdCustomBg), [lcdCustomBg]);

  useEffect(() => {
    setHexDraft(lcdCustomBg);
  }, [lcdCustomBg]);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    if (lcdTheme === 'custom') {
      el.style.setProperty('--lcd-custom-bg', customPalette.bg);
      el.style.setProperty('--lcd-custom-surface', customPalette.surface);
      el.style.setProperty('--lcd-custom-panel', customPalette.panel);
      el.style.setProperty('--lcd-custom-sub-bg', customPalette.subBg);
      el.style.setProperty('--lcd-custom-border', customPalette.border);
      el.style.setProperty('--lcd-custom-ink', customPalette.ink);
      el.style.setProperty('--lcd-custom-muted', customPalette.muted);
      el.style.setProperty('--lcd-custom-accent', customPalette.accent);
      el.style.setProperty('--lcd-custom-btn-bg', customPalette.btnBg);
      el.style.setProperty('--lcd-custom-btn-border', customPalette.btnBorder);
      el.style.setProperty('--lcd-custom-btn-text', customPalette.btnText);
      el.setAttribute('data-lcd-is-light', customPalette.isLight ? '1' : '0');
    } else {
      el.removeAttribute('data-lcd-is-light');
    }
  }, [lcdTheme, customPalette]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [themeMenuOpen]);

  const contrastOptions: { id: LcdContrastLevel; label: string }[] = [
    { id: 'normal', label: 'Thường' },
    { id: 'high', label: 'Rõ hơn' },
    { id: 'bright', label: 'Rất sáng' },
  ];

  const handleSaveCustomSwatch = () => {
    const next = pushCustomSwatchColor(customSwatches, customPalette.bg, 6);
    setCustomSwatches(next);
    try {
      localStorage.setItem('htnprox_lcd_custom_swatches_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  return (
    <div
      ref={shellRef}
      id="console-lcd-shell"
      data-lcd-theme={lcdTheme}
      data-lcd-contrast={lcdContrast}
      className={`flex-1 min-w-0 ${
        props.isMobileOrTablet && !props.mobileFadersOpen
          ? 'order-first xl:order-none min-h-[430px] sm:min-h-[540px] xl:min-h-0'
          : 'min-h-[340px] xl:min-h-0'
      } sap4d-module p-1.5 flex gap-1.5 xl:h-full ${lcdExpanded ? 'lcd-expanded' : ''}`}
    >
      {/* Main Black-Glass LCD Screen */}
      <div className="flex-1 min-w-0 lcd-glass-surface border border-sky-400/35 rounded-lg p-1.5 flex flex-col overflow-hidden bg-[#020a18]">
        {/* Top Console Status Strip */}
        <div className="relative flex items-center justify-between gap-2 sap4d-lcd-top px-2 py-0.5 mb-1 shrink-0 text-[8px] font-mono-tech">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={props.onOpenAboutModal}
              title="HTNproX X32 — Thông tin phần mềm & bản quyền"
              className="flex items-center gap-1.5 font-extrabold text-amber-400 tracking-wider shrink-0 cursor-pointer hover:text-amber-300 transition"
            >
              <img
                src={APP_LOGO_URL}
                alt="HTNpro Logo"
                className="w-5 h-5 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.55)] shrink-0"
              />
              <span>HTNproX X32</span>
            </button>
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
            {props.lcdLufsTextRef && (
              <span
                title="Độ lớn âm thanh Master LUFS (tính theo thời gian thực)"
                className="hidden sm:inline-flex px-1 py-0 rounded border border-slate-800 bg-slate-950/80 text-[6.8px] font-mono-tech text-sky-300 whitespace-nowrap tabular-nums"
              >
                LUFS <span ref={props.lcdLufsTextRef} className="ml-0.5 font-bold">-38.4</span>
              </span>
            )}
            {props.lcdPhaseTextRef && (
              <span
                title="Tương quan pha Stereo L/R (+1 đồng pha, <0 lệch pha)"
                className="hidden lg:inline-flex px-1 py-0 rounded border border-slate-800 bg-slate-950/80 text-[6.8px] font-mono-tech text-slate-300 whitespace-nowrap tabular-nums"
              >
                Φ <span ref={props.lcdPhaseTextRef} className="ml-0.5 font-bold text-emerald-400">+1.00</span>
              </span>
            )}
            {props.lcdLimGrTextRef && (
              <span
                title="Mức nén Master Limiter (Gain Reduction)"
                className="hidden xl:inline-flex px-1 py-0 rounded border border-slate-800 bg-slate-950/80 text-[6.8px] font-mono-tech text-slate-300 whitespace-nowrap tabular-nums"
              >
                GR <span ref={props.lcdLimGrTextRef} className="ml-0.5 font-bold text-slate-400">0.0dB</span>
              </span>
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
                title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
                aria-label="Làm lại thao tác mixer"
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${props.canRedoConsole ? 'text-sky-300' : 'opacity-40 cursor-not-allowed'}`}
              >
                ↷
              </button>
            )}
            <a
              href="?view=eq"
              target="_blank"
              rel="noopener noreferrer"
              title="Mở cửa sổ EQ/RTA toàn màn hình cho màn hình phụ thứ 2"
              className="hw-btn hidden md:inline-flex items-center px-1.5 py-0.5 rounded text-[6.8px] font-extrabold text-sky-200 no-underline"
            >
              2ND
            </a>
            <button
              type="button"
              onClick={props.onToggleEcoCpu}
              aria-pressed={props.ecoCpuMode}
              title={
                props.ecoCpuMode
                  ? 'ECO CPU đang bật (tối ưu máy cấu hình thấp, 15FPS)'
                  : 'Đang chạy mượt 60FPS — bấm để tối ưu máy cấu hình thấp'
              }
              className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold cursor-pointer ${
                props.ecoCpuMode ? 'active-green' : 'text-slate-300'
              }`}
            >
              {props.ecoCpuMode ? 'ECO ON' : '60FPS'}
            </button>
            {props.onOpenRemoteSyncModal && (
              <button
                type="button"
                onClick={props.onOpenRemoteSyncModal}
                title="Điều khiển từ xa qua Wi-Fi / LAN (iPad / Điện thoại)"
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold cursor-pointer flex items-center gap-1 ${
                  props.remoteSyncStatus === 'live'
                    ? 'active-green'
                    : props.remoteSyncEnabled
                      ? 'active-blue'
                      : 'text-slate-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    props.remoteSyncStatus === 'live'
                      ? 'bg-emerald-300'
                      : props.remoteSyncStatus === 'connecting'
                        ? 'bg-amber-300 animate-pulse'
                        : 'bg-slate-500'
                  }`}
                />
                <span>
                  WI-FI{props.remoteSyncStatus === 'live' && props.remoteClientCount ? ` (${props.remoteClientCount})` : ''}
                </span>
              </button>
            )}
            {(onChangeAppTheme || onChangeLcdTheme) && (
              <div ref={themeMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setThemeMenuOpen((v) => !v)}
                  aria-expanded={themeMenuOpen}
                  aria-haspopup="menu"
                  data-testid="lcd-theme-btn"
                  title="Chọn màu giao diện toàn bộ phần mềm"
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold flex items-center gap-1 cursor-pointer ${
                    themeMenuOpen ? 'active-blue border-sky-400' : 'text-slate-200'
                  }`}
                >
                  <span
                    style={
                      appTheme === 'custom'
                        ? undefined
                        : { backgroundColor: activeAppPreset.swatchHex, borderColor: activeAppPreset.accentHex }
                    }
                    className={`w-2.5 h-2.5 rounded-full border-2 shrink-0 ${
                      appTheme === 'custom'
                        ? 'border-white/70 bg-gradient-to-br from-sky-400 via-emerald-400 to-amber-400'
                        : ''
                    }`}
                  />
                  <span>MÀU</span>
                </button>
                {themeMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Chọn màu toàn bộ phần mềm"
                    data-testid="lcd-theme-popover"
                    className="lcd-theme-popover app-popup-surface absolute right-0 top-full mt-1.5 z-50 w-[304px] rounded-md border border-slate-600/90 bg-[#0d1421] p-2.5 shadow-2xl text-slate-100"
                  >
                    <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-slate-700/70">
                      <span className="text-[9px] font-extrabold tracking-wide uppercase">
                        Màu Toàn Bộ Phần Mềm (10+ Giao Diện)
                      </span>
                      <span className="text-[8px] font-bold opacity-80">
                        {appTheme === 'custom' ? `Custom ${customPalette.bg}` : activeAppPreset.shortLabel}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 mb-2">
                      {APP_THEME_PRESETS.map((preset) => {
                        const isActive = preset.id === appTheme;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isActive}
                            data-testid={`lcd-theme-opt-${preset.id}`}
                            onClick={() => {
                              onChangeAppTheme?.(preset.id);
                              if (preset.mappedLcdTheme === 'custom') {
                                onChangeLcdCustomBg?.(preset.swatchHex);
                                onChangeLcdTheme?.('custom');
                              } else {
                                onChangeLcdTheme?.(preset.mappedLcdTheme);
                              }
                              setThemeMenuOpen(false);
                            }}
                            title={preset.desc}
                            className={`flex items-center gap-1.5 px-1.5 py-1.5 rounded border text-left cursor-pointer transition-colors ${
                              isActive
                                ? 'border-sky-400 bg-sky-500/20'
                                : 'border-slate-700/80 hover:border-slate-500 bg-slate-900/40'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: preset.swatchHex, borderColor: preset.accentHex }}
                              className="w-4 h-4 rounded-sm border-2 shrink-0"
                            />
                            <span className="min-w-0 leading-tight">
                              <span className="block text-[8.5px] font-extrabold truncate">
                                {preset.label}
                              </span>
                              <span className="block text-[6.5px] opacity-75 truncate">
                                {preset.isLight ? 'Ngoài trời sáng' : preset.shortLabel}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {onChangeLcdCustomBg && (
                      <div className="pt-1.5 mt-1.5 border-t border-slate-700/70">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[8px] font-bold opacity-80 uppercase">
                            Màu nền tùy chỉnh toàn app
                          </span>
                          <span className="text-[7px] opacity-75">
                            {customPalette.isLight ? 'Chữ tối tự động' : 'Chữ sáng tự động'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <input
                            type="color"
                            aria-label="Chọn màu nền phần mềm"
                            data-testid="lcd-custom-bg-picker"
                            value={customPalette.bg}
                            onChange={(e) => {
                              const next = normalizeHexColor(e.target.value, '#102033');
                              onChangeLcdCustomBg(next);
                              onChangeLcdTheme?.('custom');
                              onChangeAppTheme?.('custom');
                            }}
                            className="w-8 h-6 rounded border border-slate-500 bg-transparent cursor-pointer p-0 shrink-0"
                          />
                          <input
                            type="text"
                            aria-label="Mã màu hex nền"
                            data-testid="lcd-custom-bg-hex"
                            value={hexDraft}
                            onChange={(e) => {
                              const val = e.target.value;
                              setHexDraft(val);
                              if (/^#?[a-f\d]{6}$/i.test(val.trim())) {
                                const norm = normalizeHexColor(val, '#102033');
                                onChangeLcdCustomBg(norm);
                                onChangeLcdTheme?.('custom');
                                onChangeAppTheme?.('custom');
                              }
                            }}
                            onBlur={() => setHexDraft(customPalette.bg)}
                            maxLength={7}
                            placeholder="#102033"
                            className="flex-1 min-w-0 h-6 px-1.5 rounded border border-slate-600 bg-slate-900/70 text-[8.5px] font-mono-tech uppercase"
                          />
                          <button
                            type="button"
                            data-testid="lcd-theme-opt-custom"
                            onClick={() => {
                              onChangeLcdTheme?.('custom');
                              onChangeAppTheme?.('custom');
                            }}
                            className={`px-2 h-6 rounded border text-[7.5px] font-extrabold cursor-pointer ${
                              appTheme === 'custom'
                                ? 'border-sky-400 bg-sky-500/25 text-sky-300'
                                : 'border-slate-600 hover:border-slate-400'
                            }`}
                          >
                            Dùng
                          </button>
                        </div>
                        <div className="grid grid-cols-6 gap-1 mb-1.5">
                          {customSwatches.map((sw) => (
                            <button
                              key={sw}
                              type="button"
                              title={`Đặt màu nền ${sw}`}
                              aria-label={`Chọn màu nền ${sw}`}
                              onClick={() => {
                                onChangeLcdCustomBg(sw);
                                onChangeLcdTheme?.('custom');
                                onChangeAppTheme?.('custom');
                              }}
                              style={{ backgroundColor: sw }}
                              className={`h-4 rounded-sm border cursor-pointer ${
                                appTheme === 'custom' && customPalette.bg === sw
                                  ? 'border-amber-400 ring-1 ring-amber-400'
                                  : 'border-slate-500/80 hover:border-white'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            data-testid="lcd-custom-save-swatch"
                            onClick={handleSaveCustomSwatch}
                            className="flex-1 py-0.5 rounded border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 text-[7px] font-extrabold cursor-pointer hover:bg-emerald-500/25"
                          >
                            + Lưu màu này
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onChangeLcdCustomBg('#102033');
                              onChangeLcdTheme?.('obsidian');
                              onChangeAppTheme?.('obsidian');
                            }}
                            className="px-2 py-0.5 rounded border border-slate-600 text-[7px] font-bold opacity-85 cursor-pointer hover:border-slate-400"
                          >
                            Mặc định
                          </button>
                        </div>
                      </div>
                    )}
                    {onChangeLcdContrast && (
                      <div className="pt-1.5 mt-1.5 border-t border-slate-700/70">
                        <div className="text-[8px] font-bold opacity-80 mb-1 uppercase">
                          Độ sáng & Tương phản
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {contrastOptions.map((opt) => {
                            const active = lcdContrast === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-testid={`lcd-contrast-opt-${opt.id}`}
                                onClick={() => onChangeLcdContrast(opt.id)}
                                className={`py-1 rounded border text-[8px] font-extrabold cursor-pointer ${
                                  active
                                    ? 'border-amber-400 bg-amber-500/25 text-amber-300'
                                    : 'border-slate-700/80 hover:border-slate-500 opacity-85'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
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

        {/* Persistent Live Per-Channel Signal Chain Bar (hidden on main EQ screens) */}
        {activeLcdPage !== 'METERS' && activeLcdPage !== 'ROUTING' && activeLcdPage !== 'HOME' && (
          <ConsoleStripLinkBar
            channel={selectedChannel}
            channels={props.channels}
            activeLcdPage={activeLcdPage}
            matrixMr32={props.matrixMr32}
            multiInputRoutes={props.multiInputRoutes}
            multiOutputRoutes={props.multiOutputRoutes}
            sendsOnFaderIdx={props.sendsOnFaderIdx}
            autoFbeActive={props.autoFbeActive}
            roomEqActive={props.roomEqActive}
            geqActive={geq.active}
            duganEnabled={audioEngine.getDuganTelemetry().enabled}
            speakerLimiterOn={audioEngine.getMasterLoudnessTelemetry().speakerLimitEnabled}
            autoDucking={props.autoDucking}
            duckingActive={props.duckingActive}
            bpm={props.bpm}
            onNavigatePage={(page, sub) => {
              if (props.onNavigatePage) props.onNavigatePage(page, sub);
              else onSelectLcdPage(page);
            }}
            onTapTempo={props.onTapTempo}
          />
        )}

        {/* Active LCD View */}
        {(activeLcdPage === 'METERS' || activeLcdPage === 'ROUTING') && (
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
            onToggleChannelFbe={props.onToggleChannelFbe}
            onScanFbeChannel={props.onScanFbeChannel}
            onClearFbeNotches={props.onClearFbeNotches}
            onToggleFbeNotch={props.onToggleFbeNotch}
            lastFbeEvent={props.lastFbeEvent}
            matrixMr32={props.matrixMr32}
            outputDevices={props.outputDevices}
            multiOutputRoutes={props.multiOutputRoutes}
            onOpenEffectsSlot={(slotId) => {
              props.onSelectFxSlot(slotId);
              onSelectLcdPage('EFFECTS');
            }}
            onOpenConnect={() => {
              if (props.onNavigatePage) props.onNavigatePage('SETUP', 'connect');
              else onSelectLcdPage('CONNECT');
            }}
            registerTick={props.registerTick}
          />
        )}

        <Suspense fallback={LcdLazyFallback}>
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
            onUpdateChannel={props.onUpdateChannel}
            onOpenEqRta={props.onOpenEqRta}
            onNavigatePage={(page) => {
              if (props.onNavigatePage) props.onNavigatePage(page);
              else onSelectLcdPage(page);
            }}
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
            audioBusy={props.audioBusy}
            midiBindings={props.midiBindings}
            midiLearnTarget={props.midiLearnTarget}
            onChangeMidiLearnTarget={props.onChangeMidiLearnTarget}
            onDeleteMidiBinding={props.onDeleteMidiBinding}
            onClearMidiBindings={props.onClearMidiBindings}
            onApplyMidiPreset={props.onApplyMidiPreset}
            sidechainKeyChId={props.sidechainKeyChId}
            duckDepthDb={props.duckDepthDb}
            onChangeSidechainKeyChId={props.onChangeSidechainKeyChId}
            onChangeDuckDepthDb={props.onChangeDuckDepthDb}
            onResumeAudio={props.onResumeAudio}
            onToggleMuteDefaultOut={props.onToggleMuteDefaultOut}
            onTestOutputDevice={props.onTestOutputDevice}
            onUpdateHwState={props.onUpdateHwState}
            onDownloadOscBridge={props.onDownloadOscBridge}
            onChangeWinAudioProfile={props.onChangeWinAudioProfile}
            audioBufferSamples={props.audioBufferSamples}
            customLatencyMs={props.customLatencyMs}
            onChangeAudioBufferSamples={props.onChangeAudioBufferSamples}
            onChangeCustomLatencyMs={props.onChangeCustomLatencyMs}
            onApplyAudioLatencyNow={props.onApplyAudioLatencyNow}
            onQuickLowLatency={props.onQuickLowLatency}
            onRefreshAudioTelemetry={props.onRefreshAudioTelemetry}
            onChangeWinSplitMode={props.onChangeWinSplitMode}
            onToggleAutoHotplug={props.onToggleAutoHotplug}
            onOpenWinSoundSettings={props.onOpenWinSoundSettings}
            onScanUsbDevices={props.onScanUsbDevices}
            onUnlockAndScanDevices={props.onUnlockAndScanDevices}
            onSelectAudioDeviceId={props.onSelectAudioDeviceId}
            onConnectSoundcardInput={props.onConnectSoundcardInput}
            onAutoConnectSoundcardPair={props.onAutoConnectSoundcardPair}
            onDisconnectAllSoundcards={props.onDisconnectAllSoundcards}
            onUseBuiltInMic={props.onUseBuiltInMic}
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
            onDuplicateScene={props.onDuplicateScene}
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
            sendsOnFaderIdx={props.sendsOnFaderIdx}
            onToggleSof={props.onToggleSof}
            onUpdateChannelSend={props.onUpdateChannelSend}
            onToggleFxReturnMute={props.onToggleFxReturnMute}
            onChangeFxReturnFader={props.onChangeFxReturnFader}
            onRenameFxFader={(fxChId, name) => props.onUpdateChannel(fxChId, { name })}
            onSelectVocalPreset={props.onSelectVocalPreset}
            onToggleVocalStage={props.onToggleVocalStage}
            onApplyVocalChain={props.onApplyVocalChain}
            onSelectTargetCh={props.onSelectChannel}
            onUpdateXtec={props.onUpdateXtec}
            onUpdateXtecSide={props.onUpdateXtecSide}
            onResetCapturedMode={props.onResetCapturedMode}
            onEnsureAudio={props.onEnsureAudio}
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
            onToggleLockNotch={props.onToggleLockFbeNotch}
            onUndoNotch={props.onUndoFbeNotch}
            onOpenEqRtaForChannel={props.onOpenEqRtaForChannel}
            onUpdateChannel={props.onUpdateChannel}
            onApplyVocalEqPreset={props.onApplyVocalEqPreset}
            fxModes={AUTO_FX_9_MODES.map((m) => props.fxRack.customAutoFxModes?.[m.id] || m)}
            onApplyRoomFxAndEq={props.onApplyRoomFxAndEq}
            onOpenEffects={() => onSelectLcdPage('EFFECTS')}
            onEnsureAudio={props.onEnsureAudio}
            autoDucking={props.autoDucking}
            duckingActive={props.duckingActive}
            onToggleAutoDucking={props.onToggleAutoDucking}
            registerTick={props.registerTick}
          />
        )}


        {(activeLcdPage === 'MATRIX' || activeLcdPage === 'MUTEG') && (
          <MatrixMr32View
            channels={props.channels}
            selectedChannel={selectedChannel}
            activeBankLayer={props.activeBankLayer}
            matrixMr32={props.matrixMr32}
            bpm={props.bpm}
            isRecordingWav={isRecordingWav}
            autoDucking={props.autoDucking}
            duckingActive={props.duckingActive}
            ecoCpuMode={props.ecoCpuMode}
            outputDevices={props.outputDevices}
            multiOutputRoutes={props.multiOutputRoutes}
            onOpenEffectsSlot={(slotId) => {
              props.onSelectFxSlot(slotId);
              onSelectLcdPage('EFFECTS');
            }}
            onOpenConnect={() => {
              if (props.onNavigatePage) props.onNavigatePage('SETUP', 'connect');
              else onSelectLcdPage('CONNECT');
            }}
            onUpdateMatrixBus={props.onUpdateMatrixBus}
            onToggleMatrixLink={props.onToggleMatrixLink}
            onSelectMatrixBus={props.onSelectMatrixBus}
            onChangeMatrixSourceBank={props.onChangeMatrixSourceBank}
            onSelectMatrixSource={props.onSelectMatrixSource}
            onChangeMatrixTemp={props.onChangeMatrixTemp}
            onUpdateMatrixCrosspoint={props.onUpdateMatrixCrosspoint}
            onClearMatrixBusRoutes={props.onClearMatrixBusRoutes}
            onApplyMatrixPreset={props.onApplyMatrixPreset}
            onToggleEcoCpu={props.onToggleEcoCpu}
            onSelectBankLayer={props.onSelectBankLayer}
            onSelectChannel={props.onSelectChannel}
            onToggleWavRecord={props.onToggleWavRecord}
            onTapTempo={props.onTapTempo}
            onToggleAutoDucking={props.onToggleAutoDucking}
            onResetSelectedUnity={props.onResetSelectedUnity}
            onCopyChannel={props.onCopyChannel}
            onPasteChannel={props.onPasteChannel}
            hasCopiedChannel={props.hasCopiedChannel}
            onSetInputSource={props.onSetInputSource}
            onUploadAudioFile={props.onUploadAudioFile}
            activeFileName={props.activeFileName}
            onStopAudioFile={props.onStopAudioFile}
            onRoutePreferredKind={(k) => props.onRoutePreferredKind(k)}
            onUpdateChannel={props.onUpdateChannel}
            registerTick={props.registerTick}
          />
        )}
        </Suspense>
      </div>

      {/* Right Hardware Bezel Column (4D Glass + Rotating LED Menu Buttons) */}
      <nav
        aria-label="Console Display Modes"
        className={`${
          props.isMobileOrTablet ? 'w-[76px] sm:w-[82px]' : 'w-[72px]'
        } shrink-0 flex flex-col justify-between gap-[5px] pb-[4px]`}
      >
        <button
          type="button"
          onClick={props.onOpenAboutModal}
          title="Thông tin phần mềm HTNproX X32"
          aria-label="Mở thông tin phần mềm HTNpro"
          className="shrink-0 flex flex-col items-center justify-center rounded-lg border border-sky-500/40 bg-[#050b18] py-1 px-1 hover:border-sky-400 hover:shadow-[0_0_12px_rgba(56,189,248,0.45)] transition cursor-pointer"
        >
          <img
            src={APP_LOGO_URL}
            alt="HTNpro"
            className="w-10 h-10 object-contain drop-shadow-[0_0_10px_rgba(56,189,248,0.45)]"
          />
        </button>
        {BEZEL_TABS.map(({ page, label, Icon }) => {
          const isAct =
            activeLcdPage === page ||
            (page === 'SETUP' && activeLcdPage === 'CONNECT') ||
            (page === 'MATRIX' && activeLcdPage === 'MUTEG');
          return (
            <button
              key={page}
              type="button"
              onClick={() => onSelectLcdPage(page)}
              aria-pressed={isAct}
              aria-current={isAct ? 'page' : undefined}
              className={`sap4d-bezel-btn flex-1 min-h-0 flex flex-col items-center justify-center gap-0.5 px-1 py-0.5 text-[7.5px] font-extrabold leading-[1.05] text-center ${
                isAct ? 'sap4d-bezel-active' : ''
              }`}
            >
              <Icon
                size={props.isMobileOrTablet ? 15 : 13}
                strokeWidth={2.2}
                className="relative z-[3] shrink-0"
                style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.55))' }}
              />
              <span className="relative z-[3] [overflow-wrap:anywhere]">{label}</span>
            </button>
          );
        })}
        {props.isMobileOrTablet && props.onToggleMobileFaders && (
          <button
            type="button"
            onClick={props.onToggleMobileFaders}
            aria-pressed={Boolean(props.mobileFadersOpen)}
            title={
              props.mobileFadersOpen
                ? 'Ẩn toàn bộ hàng Pader để ưu tiên màn hình lớn'
                : 'Hiện hàng Pader điều khiển kênh'
            }
            aria-label={props.mobileFadersOpen ? 'Ẩn hàng Pader' : 'Hiện hàng Pader'}
            className={`sap4d-bezel-btn flex-1 min-h-0 flex flex-col items-center justify-center gap-0.5 px-1 py-0.5 text-[7.5px] font-extrabold leading-[1.05] text-center ${
              props.mobileFadersOpen ? 'sap4d-bezel-active' : ''
            }`}
          >
            <SlidersVertical
              size={15}
              strokeWidth={2.2}
              className="relative z-[3] shrink-0"
              style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.55))' }}
            />
            <span className="relative z-[3]">PADER</span>
          </button>
        )}
      </nav>
    </div>
  );
};
