import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from './audio/audioEngine';
import { midiController } from './audio/midiEngine';
import { wifiOscClient } from './audio/oscClient';
import {
  buildMidiPresetBindings,
  clampFineFaderStep,
  isEqPopoutQuery,
  MIDI_CONTROLLER_PRESETS,
  MidiPresetId,
} from './utils/consoleUpgrades';
import {
  detectSoundcardSpec,
  getRecommendedLowLatencyProfile,
  resolveAudioLatencyConfig,
} from './utils/hardwareProfiles';
import type {
  LocalNetInterface,
  RemoteSyncRole,
  RemoteSyncStatus,
} from './components/RemoteSyncModal';
const DriveCrossoverPopup = lazy(() =>
  import('./components/DriveCrossoverPopup').then((m) => ({ default: m.DriveCrossoverPopup })),
);
const FaderChannelPopup = lazy(() =>
  import('./components/FaderChannelPopup').then((m) => ({ default: m.FaderChannelPopup })),
);
const FxSlotPopup = lazy(() =>
  import('./components/FxSlotPopup').then((m) => ({ default: m.FxSlotPopup })),
);
const MasterDspPopup = lazy(() =>
  import('./components/MasterDspPopup').then((m) => ({ default: m.MasterDspPopup })),
);
const MobileRemoteView = lazy(() =>
  import('./components/MobileRemoteView').then((m) => ({ default: m.MobileRemoteView })),
);
const RemoteSyncModal = lazy(() =>
  import('./components/RemoteSyncModal').then((m) => ({ default: m.RemoteSyncModal })),
);
import { StripMeterHandles } from './components/FaderStrip';
import { LeftConsoleDeck } from './components/LeftConsoleDeck';
import { DriveMeterHandles, MasterDock } from './components/MasterDock';
import { ActiveModalType, ConsoleModals } from './components/Modals';
import { LcdViewport } from './components/lcd/LcdViewport';
import { MeterTickPayload } from './components/lcd/MetersHomeView';
import {
  CH_15_EQ_FREQS,
  DRIVE_WAY_IDS,
  GEQ_31_FREQS,
  HEATER_PRESETS_ORDER,
  MASTER_CH_ID,
  createInitialChannels,
  createInitialDriveRackState,
  createInitialFxRackState,
  createInitialGeqState,
  createInitialMatrixMr32State,
  createInitialProQBands,
  createInitialXtecState,
  hydrateDriveRackState,
  normalizeAppThemeId,
  normalizeLcdThemeId,
  APP_THEME_PRESETS,
} from './data/consolePresets';
import {
  AppThemeId,
  BankLayerId,
  ChannelStripPresetId,
  DriveRackState,
  DriveWayId,
  EqBandKey,
  FullShowPayload,
  FxRackState,
  FxSlotId,
  FxSlotState,
  GeqState,
  GlobalParams,
  HeaterState,
  HwConnectionState,
  LcdContrastLevel,
  LcdPageId,
  LcdThemeId,
  LicenseState,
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
  PreampModel,
  ProQBand,
  ScannedAudioDevice,
  ScannedOutputDevice,
  SceneRecallScope,
  ScribbleColor,
  SetupSubTab,
  StripIconKey,
  AudioBufferSize,
  WinAudioProfile,
  WinSoundcardMode,
  XtecSideState,
  XtecState,
} from './types/mixer';

declare global {
  interface Window {
    htnproxDesktop?: {
      isDesktop?: boolean;
      platform?: string;
      arch?: string;
      sendOsc?: (ip: string, port: number, bytes: number[]) => Promise<{ ok: boolean; error?: string }>;
      onOscRx?: (cb: (data: { ip: string; port: number; bytes: number[] }) => void) => () => void;
      openWinSoundSettings?: () => Promise<{ ok: boolean; error?: string }>;
      openMacAudioMidiSetup?: () => Promise<{ ok: boolean; error?: string }>;
      saveFile?: (payload: {
        defaultName: string;
        contentBase64?: string;
        textContent?: string;
        filters?: { name: string; extensions: string[] }[];
      }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      requestMicPermission?: () => Promise<{ granted: boolean; status: string; platform: string; error?: string }>;
      getSystemInfo?: () => Promise<{
        platform: string;
        arch: string;
        release: string;
        electronVersion: string;
        cpuCores?: number;
        totalMemGb?: number;
        isLowSpec?: boolean;
      }>;
    };
  }
}
import {
  DEFAULT_RECALL_SCOPE,
  applyFeedbackCutToChannel,
  applyMatrixMr32Preset,
  applySceneWithScope,
  buildChannelStripPresetPatch,
  buildOscBridgeScript,
  buildRawMicCleanPatch,
  buildVocalChainPatch,
  clearChannelFbeAndRestoreEq15,
  computeDelayMsFromBpm,
  computeLcdCustomPalette,
  computeSubAlignCorrelation,
  decodeOscMessage,
  encodeOscMessage,
  extractUsbVidPid,
  INOUT_PATCH_EVENT,
  INOUT_PATCH_STORAGE_KEY,
  findNextEmptySceneSlot,
  formatHzCompact,
  generateSerialFromDevice,
  getBpmDivisionMultiplier,
  getLinkPartner,
  getMuteGroupChannelIds,
  hydrateMatrixMr32State,
  isConnectedHardwareSoundcard,
  normalizeSceneName,
  parseAutoFxEchoParams,
  parseInOutPatchState,
  parseOscParamUpdate,
  sanitizeDisplayPrefs,
  sanitizeLegacyAudioAutosave,
  scoreAudioInputDevice,
  serializeInOutPatchState,
  syncChannelFxSendPatch,
  toggleChannelFbeNotch,
  upsertMultiInputRoute,
  upsertMultiOutputRoute,
  validateOscHost,
  validateOscPort,
  verifyOfflineLicenseKey,
} from './utils/dspMath';
import { buildStereoLinkMirrorPatch } from './utils/consoleLink';

const AUTOSAVE_KEY = 'htnprox_autosave_v1';
const AUDIO_CLARITY_MIGRATION_KEY = 'htnprox_raw_mic_fix_v4';
const ECO_KEY = 'htnprox_eco_cpu_v1';
const LICENSE_KEY = 'htnprox_offline_license_v1';
const MIDI_BINDINGS_KEY = 'htnprox_midi_bindings_v1';
const SCENE_NAMES_KEY = 'htnprox_scene_names_v1';
const APP_THEME_KEY = 'htnprox_app_theme_v1';
const LCD_THEME_KEY = 'htnprox_lcd_theme_v1';
const LCD_CONTRAST_KEY = 'htnprox_lcd_contrast_v1';
const LCD_CUSTOM_BG_KEY = 'htnprox_lcd_custom_bg_v1';

interface ConsoleUndoSnapshot {
  channels: MixerChannel[];
  geqState: GeqState;
  muteGroups: boolean[];
  xtecState: XtecState;
  fxRackState: FxRackState;
  matrixMr32State: MatrixMr32State;
}

const LCD_PAGE_CYCLE: LcdPageId[] = [
  'METERS',
  'HOME',
  'SETUP',
  'LIBRARY',
  'EFFECTS',
  'AUTOFBE',
  'MATRIX',
];

function withMediaTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout (${ms}ms): ${label}`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function buildRawMicConstraints(opts?: {
  deviceId?: string;
  exactDevice?: boolean;
  channelCount?: number;
  sampleRate?: number;
  latencySec?: number;
}): MediaTrackConstraints & { latency?: ConstrainDouble } {
  const isSafari =
    typeof navigator !== 'undefined' &&
    /Safari/i.test(navigator.userAgent || '') &&
    !/Chrome|Chromium|Edg|OPR/i.test(navigator.userAgent || '');
  const constraints: MediaTrackConstraints & {
    latency?: ConstrainDouble;
    advanced?: Array<Record<string, boolean>>;
  } = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  if (opts?.deviceId) {
    constraints.deviceId = opts.exactDevice ? { exact: opts.deviceId } : { ideal: opts.deviceId };
  }
  if (opts?.channelCount) constraints.channelCount = { ideal: opts.channelCount };
  if (opts?.sampleRate) constraints.sampleRate = { ideal: opts.sampleRate };
  if (opts?.latencySec && opts.latencySec >= 0.003) {
    constraints.latency = { ideal: opts.latencySec };
  }
  // Keep legacy Chromium flags inside `advanced` on non-Safari browsers so Safari/iOS WebKit never rejects them
  if (!isSafari) {
    constraints.advanced = [
      {
        googEchoCancellation: false,
        googAutoGainControl: false,
        googNoiseSuppression: false,
        googHighpassFilter: false,
        googTypingNoiseDetection: false,
      },
    ];
  }
  return constraints;
}

function loadInitialLicense(): LicenseState {
  const defaultSerial = generateSerialFromDevice();
  return {
    activated: true,
    serial: defaultSerial,
    activationCode: '',
  };
}

function loadAutosave(): Partial<FullShowPayload> | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<FullShowPayload>) : null;
    if (!localStorage.getItem(AUDIO_CLARITY_MIGRATION_KEY)) {
      localStorage.setItem(AUDIO_CLARITY_MIGRATION_KEY, '1');
      // One-time cleanup: remove stale Dugan automix & aggressive speaker limiter ceiling
      try {
        const duganRaw = localStorage.getItem('htnprox_dugan_automix_v1');
        if (duganRaw) {
          const d = JSON.parse(duganRaw);
          localStorage.setItem('htnprox_dugan_automix_v1', JSON.stringify({ ...d, enabled: false }));
        }
      } catch {
        // ignore
      }
      try {
        localStorage.setItem(
          'htnprox_speaker_lim_v1',
          JSON.stringify({ enabled: true, ceilingDb: -0.5 }),
        );
      } catch {
        // ignore
      }
      const cleaned = sanitizeLegacyAudioAutosave(parsed);
      if (cleaned) {
        try {
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(cleaned));
        } catch {
          // ignore quota error
        }
      }
      return cleaned;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hydrateChannelList(
  current: MixerChannel[],
  savedList?: Partial<MixerChannel>[],
): MixerChannel[] {
  if (!savedList) return current;
  return current.map((c) => {
    const s = savedList.find((x) => x.id === c.id);
    if (!s) return c;
    return {
      ...c,
      ...s,
      eqBands: s.eqBands ? { ...c.eqBands, ...s.eqBands } : c.eqBands,
      eq15Gains:
        Array.isArray(s.eq15Gains) && s.eq15Gains.length === 15 ? s.eq15Gains : c.eq15Gains,
      sends:
        Array.isArray(s.sends) && s.sends.length >= 8
          ? s.sends.slice(0, 8).map((v, idx) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : c.sends[idx] ?? 0))
          : c.sends,
      heater: s.heater
        ? { ...c.heater, ...s.heater, stages: { ...c.heater.stages, ...(s.heater.stages || {}) } }
        : c.heater,
    };
  });
}

function hydrateFxRackState(saved?: Partial<FxRackState>): FxRackState {
  const def = createInitialFxRackState();
  if (!saved) return def;
  const legacySavedSlots = saved.slots as Partial<Record<FxSlotId, Partial<FxSlotState>>> | undefined;
  const wasLegacyXtec = (saved.activeSlot as number | string) === 5 && !legacySavedSlots?.[5];
  const hydrateSlot = (id: FxSlotId): FxSlotState => ({
    ...def.slots[id],
    ...(legacySavedSlots?.[id] || {}),
    echo: legacySavedSlots?.[id]?.echo || def.slots[id].echo,
    pluginParams: {
      ...(def.slots[id].pluginParams || {}),
      ...(legacySavedSlots?.[id]?.pluginParams || {}),
    },
  });
  return {
    ...def,
    ...saved,
    activeSlot: wasLegacyXtec ? 'XTEC' : (saved.activeSlot ?? def.activeSlot),
    slots: {
      1: hydrateSlot(1),
      2: hydrateSlot(2),
      3: hydrateSlot(3),
      4: hydrateSlot(4),
      5: hydrateSlot(5),
      6: hydrateSlot(6),
      7: hydrateSlot(7),
      8: hydrateSlot(8),
    },
    customAutoFxModes: saved.customAutoFxModes ? { ...saved.customAutoFxModes } : undefined,
  };
}

export default function App() {
  const savedShow = useRef<Partial<FullShowPayload> | null>(loadAutosave()).current;

  const [channels, setChannels] = useState<MixerChannel[]>(() =>
    hydrateChannelList(createInitialChannels(), savedShow?.channels),
  );

  const [activeBankLayer, setActiveBankLayer] = useState<BankLayerId>(
    savedShow?.activeBankLayer || '1-12fx',
  );
  const [selectedChId, setSelectedChId] = useState<number>(savedShow?.selectedChId || 1);
  const [activeLcdPage, setActiveLcdPage] = useState<LcdPageId>('METERS');
  const [setupSubTab, setSetupSubTab] = useState<SetupSubTab>('connect');
  const [setupSubTabSignal, setSetupSubTabSignal] = useState<number>(0);
  const [lcdExpanded, setLcdExpanded] = useState<boolean>(() => isEqPopoutQuery());
  const [isMobileOrTablet, setIsMobileOrTablet] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isMobileOrTabletUA = /iPhone|iPad|iPod|Android|Tablet|Silk|PlayBook|Kindle/i.test(ua);
    const isIpadOS =
      (navigator.platform === 'MacIntel' || /Macintosh/i.test(ua)) &&
      (navigator.maxTouchPoints || 0) > 1;
    const isCoarsePointerTablet =
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) && window.innerWidth <= 1366;
    const isNarrowScreen = window.innerWidth < 1024;
    return isMobileOrTabletUA || isIpadOS || isCoarsePointerTablet || isNarrowScreen;
  });
  const [mobileFadersOpen, setMobileFadersOpen] = useState<boolean>(false);
  useEffect(() => {
    const checkViewport = () => {
      const ua = navigator.userAgent || '';
      const isMobileOrTabletUA = /iPhone|iPad|iPod|Android|Tablet|Silk|PlayBook|Kindle/i.test(ua);
      const isIpadOS =
        (navigator.platform === 'MacIntel' || /Macintosh/i.test(ua)) &&
        (navigator.maxTouchPoints || 0) > 1;
      const isCoarsePointerTablet =
        Boolean(window.matchMedia?.('(pointer: coarse)').matches) && window.innerWidth <= 1366;
      const isNarrowScreen = window.innerWidth < 1024;
      setIsMobileOrTablet(
        isMobileOrTabletUA || isIpadOS || isCoarsePointerTablet || isNarrowScreen,
      );
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
    };
  }, []);
  const hideFaderDeck = isMobileOrTablet && !mobileFadersOpen;
  const [sidechainKeyChId, setSidechainKeyChId] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem('htnprox_sc_key_v1');
      const n = raw ? Number(raw) : NaN;
      return Number.isInteger(n) && n >= 1 && n <= 32 ? n : null;
    } catch {
      return null;
    }
  });
  const [duckDepthDb, setDuckDepthDb] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('htnprox_duck_depth_v1');
      const n = raw ? Number(raw) : 10;
      return Number.isFinite(n) ? Math.max(3, Math.min(18, n)) : 10;
    } catch {
      return 10;
    }
  });
  const [activeEqBand, setActiveEqBand] = useState<EqBandKey>('low');
  const [sendsOnFaderIdx, setSendsOnFaderIdx] = useState<number | null>(null);
  const [currentSceneSlot, setCurrentSceneSlot] = useState<number>(1);
  const [recallScope, setRecallScope] = useState<SceneRecallScope>(
    savedShow?.recallScope ? { ...DEFAULT_RECALL_SCOPE, ...savedShow.recallScope } : DEFAULT_RECALL_SCOPE,
  );
  const [midiBindings, setMidiBindings] = useState<MidiBinding[]>(() => {
    try {
      const raw = localStorage.getItem(MIDI_BINDINGS_KEY);
      return raw ? (JSON.parse(raw) as MidiBinding[]) : [];
    } catch {
      return [];
    }
  });
  const [midiLearnTarget, setMidiLearnTarget] = useState<'fader' | 'mute' | 'pan'>('fader');
  const armedMidiTargetRef = useRef<{ chId: number; target: 'fader' | 'mute' | 'pan' }>({
    chId: 1,
    target: 'fader',
  });
  const [muteGroups, setMuteGroups] = useState<boolean[]>(
    savedShow?.muteGroups && savedShow.muteGroups.length === 6
      ? savedShow.muteGroups
      : [false, false, false, false, false, false],
  );
  const [geqState, setGeqState] = useState<GeqState>(() =>
    savedShow?.geqState ? { ...createInitialGeqState(), ...savedShow.geqState } : createInitialGeqState(),
  );
  const [xtecState, setXtecState] = useState<XtecState>(() =>
    savedShow?.xtecState ? { ...createInitialXtecState(), ...savedShow.xtecState } : createInitialXtecState(),
  );
  const [fxRackState, setFxRackState] = useState<FxRackState>(() =>
    hydrateFxRackState(savedShow?.fxRackState),
  );
  const [matrixMr32State, setMatrixMr32State] = useState<MatrixMr32State>(() =>
    hydrateMatrixMr32State(savedShow?.matrixMr32State, createInitialMatrixMr32State()),
  );
  const [driveRackState, setDriveRackState] = useState<DriveRackState>(() =>
    hydrateDriveRackState(savedShow?.driveRackState),
  );
  const [proQBands, setProQBands] = useState<ProQBand[]>(() =>
    Array.isArray(savedShow?.proQBands) && savedShow.proQBands.length > 0
      ? savedShow.proQBands
      : createInitialProQBands(),
  );
  const [selectedProQIdx, setSelectedProQIdx] = useState<number>(3);
  const [roomEqActive, setRoomEqActive] = useState<boolean>(() => Boolean(savedShow?.roomEqActive));
  const [globalParams, setGlobalParams] = useState<GlobalParams>(
    savedShow?.globalParams || { monLevel: 80, talkLevel: 55 },
  );
  const [talkbackActive, setTalkbackActive] = useState(false);
  const [autoDucking, setAutoDucking] = useState<boolean>(savedShow?.autoDucking ?? false);
  const [duckingActive, setDuckingActive] = useState(false);
  const duckingActiveRef = useRef(false);
  const [monoSumActive, setMonoSumActive] = useState(false);
  const [autoFbeActive, setAutoFbeActive] = useState<boolean>(savedShow?.autoFbeActive ?? false);
  const [fbeSensitivity, setFbeSensitivity] = useState<'low' | 'mid' | 'high'>('mid');
  const [fbeScanMode, setFbeScanMode] = useState<'auto' | 'manual' | 'live'>('auto');
  const [fbeSubTab, setFbeSubTab] = useState<'antifb' | 'vocal'>('antifb');
  const [lastFbeEvent, setLastFbeEvent] = useState<string | null>(null);
  const fbeHoldMapRef = useRef<Map<string, { freq: number; firstMs: number }>>(new Map());
  const [vocalActivityDetected, setVocalActivityDetected] = useState(false);
  const [isRecordingWav, setIsRecordingWav] = useState(false);
  const [activeFilesByCh, setActiveFilesByCh] = useState<Record<number, string>>({});
  const [bpm, setBpm] = useState(124);
  const [savedSceneSlots, setSavedSceneSlots] = useState<number[]>(() => {
    const slots: number[] = [];
    try {
      for (let i = 1; i <= 8; i++) {
        if (localStorage.getItem(`x32_pro_scene_${i}`)) slots.push(i);
      }
    } catch {
      // ignore
    }
    return slots;
  });
  const [sceneNames, setSceneNames] = useState<Record<number, string>>(() => {
    const defaults: Record<number, string> = {};
    for (let i = 1; i <= 8; i++) defaults[i] = `Scene ${i}`;
    try {
      const raw = localStorage.getItem(SCENE_NAMES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        for (let i = 1; i <= 8; i++) {
          if (parsed[String(i)]) defaults[i] = normalizeSceneName(parsed[String(i)], i);
        }
      }
    } catch {
      // ignore
    }
    return defaults;
  });
  const [ecoCpuMode, setEcoCpuMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ECO_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
      const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
      const mem = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory || 8 : 8;
      return cores <= 4 || mem <= 4;
    } catch {
      return false;
    }
  });
  const [appTheme, setAppTheme] = useState<AppThemeId>(() => {
    try {
      return normalizeAppThemeId(localStorage.getItem(APP_THEME_KEY));
    } catch {
      return 'obsidian';
    }
  });
  const [lcdTheme, setLcdTheme] = useState<LcdThemeId>(() => {
    try {
      return normalizeLcdThemeId(localStorage.getItem(LCD_THEME_KEY));
    } catch {
      return 'obsidian';
    }
  });
  const [lcdContrast, setLcdContrast] = useState<LcdContrastLevel>(() => {
    try {
      const raw = localStorage.getItem(LCD_CONTRAST_KEY);
      if (raw === 'high' || raw === 'bright') return raw;
      return 'normal';
    } catch {
      return 'normal';
    }
  });
  const [lcdCustomBg, setLcdCustomBg] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(LCD_CUSTOM_BG_KEY);
      if (raw && /^#[a-f\d]{6}$/i.test(raw)) return raw.toLowerCase();
      return '#102033';
    } catch {
      return '#102033';
    }
  });
  const [licenseState, setLicenseState] = useState<LicenseState>(() => loadInitialLicense());
  const [copiedChannel, setCopiedChannel] = useState<Partial<MixerChannel> | null>(null);
  const [heaterUndoMap, setHeaterUndoMap] = useState<Record<number, HeaterState[]>>({});
  const [consoleUndoStack, setConsoleUndoStack] = useState<ConsoleUndoSnapshot[]>([]);
  const [consoleRedoStack, setConsoleRedoStack] = useState<ConsoleUndoSnapshot[]>([]);
  const lastUndoPushMsRef = useRef<number>(0);
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [popupChId, setPopupChId] = useState<number | null>(null);
  const [fxPopupSlotId, setFxPopupSlotId] = useState<FxSlotId | null>(null);
  const [drivePopupWayId, setDrivePopupWayId] = useState<DriveWayId | null>(null);
  const [masterDspPopupOpen, setMasterDspPopupOpen] = useState<boolean>(false);
  const masterDspTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // LAN / Wi-Fi Remote Control Sync (Host <-> iPad/Phone via /api/remote/*)
  const initialIsRemoteParam =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('remote') === '1';
  const [remoteModalOpen, setRemoteModalOpen] = useState<boolean>(false);
  const [mobileRemoteOpen, setMobileRemoteOpen] = useState<boolean>(initialIsRemoteParam);
  const [remoteSyncEnabled, setRemoteSyncEnabled] = useState<boolean>(initialIsRemoteParam);
  const [remoteSyncRole, setRemoteSyncRole] = useState<RemoteSyncRole>(
    initialIsRemoteParam ? 'remote' : 'host',
  );
  const [remoteSyncStatus, setRemoteSyncStatus] = useState<RemoteSyncStatus>('off');
  const [remoteClientCount, setRemoteClientCount] = useState<number>(0);
  const [remoteLastSyncAt, setRemoteLastSyncAt] = useState<string | null>(null);
  const [remoteErrorText, setRemoteErrorText] = useState<string | null>(null);
  const [remoteInterfaces, setRemoteInterfaces] = useState<LocalNetInterface[]>([]);
  const remoteClientIdRef = useRef<string>(
    `cli_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`,
  );
  const skipNextRemotePushRef = useRef<boolean>(false);
  const remotePushTimerRef = useRef<number | null>(null);

  const [audioDevices, setAudioDevices] = useState<ScannedAudioDevice[]>([]);
  const [outputDevices, setOutputDevices] = useState<ScannedOutputDevice[]>([]);
  const [multiInputRoutes, setMultiInputRoutes] = useState<MultiInputRoute[]>([]);
  const [multiOutputRoutes, setMultiOutputRoutes] = useState<MultiOutputRoute[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState<string>(
    savedShow?.usbAudioPrefs?.preferredDeviceId || '',
  );
  const [winAudioProfile, setWinAudioProfile] = useState<WinAudioProfile>(
    savedShow?.usbAudioPrefs?.winProfile || 'ULTRA_LOW_LATENCY',
  );
  const [audioBufferSamples, setAudioBufferSamples] = useState<AudioBufferSize>(
    savedShow?.usbAudioPrefs?.bufferSamples ?? 0,
  );
  const [customLatencyMs, setCustomLatencyMs] = useState<number | null>(
    typeof savedShow?.usbAudioPrefs?.customLatencyMs === 'number' &&
      Number.isFinite(savedShow.usbAudioPrefs.customLatencyMs) &&
      savedShow.usbAudioPrefs.customLatencyMs > 0
      ? savedShow.usbAudioPrefs.customLatencyMs
      : null,
  );
  const [winSplitMode, setWinSplitMode] = useState<WinSoundcardMode>(
    savedShow?.usbAudioPrefs?.splitMode || 'MONO',
  );
  const [autoHotplug, setAutoHotplug] = useState<boolean>(
    savedShow?.usbAudioPrefs?.autoHotplug ?? true,
  );
  const [usbAudioActive, setUsbAudioActive] = useState(false);
  const [usbActiveLabel, setUsbActiveLabel] = useState('');
  const [muteDefaultOut, setMuteDefaultOut] = useState<boolean>(
    savedShow?.usbAudioPrefs?.muteDefaultMasterOnExternalOut ?? false,
  );
  const [audioBusy, setAudioBusy] = useState(false);
  const audioConnectLockRef = useRef(false);
  const lastAudioConnectAtRef = useRef(0);
  const [audioTelemetry, setAudioTelemetry] = useState(() => audioEngine.getAudioTelemetry());

  const [hwState, setHwState] = useState<HwConnectionState>({
    usbConnected: false,
    usbDevices: [],
    midiInputs: [],
    midiOutputs: [],
    midiLearnActive: false,
    lastMidiCc: null,
    lanConnected: false,
    lanStatus: 'disconnected',
    lanError: null,
    lanIp: savedShow?.usbAudioPrefs?.lanIp || '192.168.1.50',
    lanPort: savedShow?.usbAudioPrefs?.lanPort || 10023,
    lanLatencyMs: null,
    wifiConnected: false,
    wifiStatus: 'disconnected',
    wifiError: null,
    wifiSsid: savedShow?.usbAudioPrefs?.wifiSsid || 'HTNproX-X32-5G',
    wifiHost: savedShow?.usbAudioPrefs?.wifiHost || 'ws://192.168.1.50:8080',
    wifiAutoReconnect: savedShow?.usbAudioPrefs?.wifiAutoReconnect ?? true,
    wifiLatencyMs: null,
    packetLogs: [],
  });

  const [clockText, setClockText] = useState('--:--:--');
  const [uptimeText, setUptimeText] = useState('00:00');
  const tapTimesRef = useRef<number[]>([]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const preampMeterRef = useRef<HTMLDivElement | null>(null);
  const gateGrRef = useRef<HTMLDivElement | null>(null);
  const dynGrRef = useRef<HTMLDivElement | null>(null);
  const stripMeterRefs = useRef<Map<number, StripMeterHandles>>(new Map());
  const driveMeterRefs = useRef<Record<DriveWayId, DriveMeterHandles | null>>({
    sub: null,
    mid: null,
    high: null,
  });
  const lcdTickCbRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const lcdPeakTextRef = useRef<HTMLSpanElement | null>(null);
  const lcdClipBadgeRef = useRef<HTMLButtonElement | null>(null);
  const lcdLufsTextRef = useRef<HTMLSpanElement | null>(null);
  const lcdPhaseTextRef = useRef<HTMLSpanElement | null>(null);
  const lcdLimGrTextRef = useRef<HTMLSpanElement | null>(null);
  const masterPeakHoldDbRef = useRef<number>(-60);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const pushPacketLog = useCallback((dir: 'TX' | 'RX', transport: string, msg: string) => {
    const ts = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    setHwState((prev) => ({
      ...prev,
      packetLogs: [{ id: `${Date.now()}-${Math.random()}`, ts, dir, transport, msg }, ...prev.packetLogs].slice(0, 30),
    }));
  }, []);

  const stateRef = useRef({
    channels,
    selectedChId,
    activeBankLayer,
    activeLcdPage,
    xtecState,
    fxRackState,
    geqState,
    proQBands,
    roomEqActive,
    muteGroups,
    globalParams,
    talkbackActive,
    monoSumActive,
    licenseState,
    bpm,
    autoFbeActive,
    fbeSensitivity,
    fbeScanMode,
    fbeSubTab,
    autoDucking,
    sidechainKeyChId,
    duckDepthDb,
    ecoCpuMode,
    matrixMr32State,
    hwState,
  });
  stateRef.current = {
    channels,
    selectedChId,
    activeBankLayer,
    activeLcdPage,
    xtecState,
    fxRackState,
    geqState,
    proQBands,
    roomEqActive,
    muteGroups,
    globalParams,
    talkbackActive,
    monoSumActive,
    licenseState,
    bpm,
    autoFbeActive,
    fbeSensitivity,
    fbeScanMode,
    fbeSubTab,
    autoDucking,
    sidechainKeyChId,
    duckDepthDb,
    ecoCpuMode,
    matrixMr32State,
    hwState,
  };

  const prevAudioSyncRef = useRef<{
    channels: MixerChannel[];
    xtec: XtecState;
    fxRack: FxRackState;
    geq: GeqState;
    proQBands: ProQBand[];
    roomEqActive: boolean;
    global: GlobalParams;
    talkback: boolean;
    monoSum: boolean;
    licenseActivated: boolean;
    matrixMr32: MatrixMr32State;
    driveRack: DriveRackState;
  } | null>(null);

  // Sync audio DSP selectively whenever mixer state changes
  useEffect(() => {
    if (!audioEngine.ctx) {
      prevAudioSyncRef.current = null;
      return;
    }
    const prev = prevAudioSyncRef.current;
    const xtecOrFxChanged =
      !prev ||
      prev.xtec !== xtecState ||
      prev.fxRack !== fxRackState ||
      prev.monoSum !== monoSumActive ||
      prev.licenseActivated !== licenseState.activated;

    const prevMasterCh = prev?.channels.find((c) => c.isMaster);
    const curMasterCh = channels.find((c) => c.isMaster);
    const masterChanged = !prev || prevMasterCh !== curMasterCh;
    const busAuxChanged =
      !prev ||
      prev.channels.some((pc, idx) => {
        const cc = channels[idx];
        return cc && (cc.id === 45 || cc.id === 46 || cc.id === 47 || cc.id === 59) && cc !== pc;
      });

    audioEngine.updateAllChannels(
      channels,
      {
        xtec: xtecState,
        fxRack: fxRackState,
        geq: geqState,
        global: globalParams,
        talkback: talkbackActive,
        monoSum: monoSumActive,
        licenseActivated: licenseState.activated,
        proQBands,
        roomEqActive,
      },
      {
        prevChannels: prev?.channels,
        forceAllChannels: xtecOrFxChanged,
        skipMaster:
          Boolean(prev) &&
          !masterChanged &&
          !busAuxChanged &&
          prev!.geq === geqState &&
          prev!.proQBands === proQBands &&
          prev!.roomEqActive === roomEqActive &&
          prev!.global === globalParams &&
          prev!.talkback === talkbackActive &&
          prev!.licenseActivated === licenseState.activated,
        skipWorklet:
          Boolean(prev) &&
          !masterChanged &&
          prev!.fxRack === fxRackState &&
          prev!.monoSum === monoSumActive &&
          prev!.licenseActivated === licenseState.activated,
        skipFxRack:
          Boolean(prev) &&
          prev!.fxRack === fxRackState &&
          prev!.licenseActivated === licenseState.activated,
      },
    );

    if (
      !prev ||
      prev.matrixMr32 !== matrixMr32State ||
      prev.channels !== channels ||
      prev.licenseActivated !== licenseState.activated
    ) {
      audioEngine.updateMatrixMr32(matrixMr32State, channels, licenseState.activated);
    }

    if (!prev || prev.driveRack !== driveRackState) {
      audioEngine.updateDriveRack(driveRackState);
    }

    prevAudioSyncRef.current = {
      channels,
      xtec: xtecState,
      fxRack: fxRackState,
      geq: geqState,
      proQBands,
      roomEqActive,
      global: globalParams,
      talkback: talkbackActive,
      monoSum: monoSumActive,
      licenseActivated: licenseState.activated,
      matrixMr32: matrixMr32State,
      driveRack: driveRackState,
    };
  }, [
    channels,
    xtecState,
    fxRackState,
    geqState,
    proQBands,
    roomEqActive,
    globalParams,
    talkbackActive,
    monoSumActive,
    licenseState.activated,
    matrixMr32State,
    driveRackState,
  ]);

  // Body ECO class sync
  useEffect(() => {
    document.body.classList.toggle('eco-mode', ecoCpuMode);
    try {
      localStorage.setItem(ECO_KEY, ecoCpuMode ? '1' : '0');
    } catch {
      // ignore
    }
  }, [ecoCpuMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-app-theme', appTheme);
    const preset = APP_THEME_PRESETS.find((t) => t.id === appTheme);
    if (appTheme === 'custom' || (preset && preset.mappedLcdTheme === 'custom')) {
      const baseHex = appTheme === 'custom' ? lcdCustomBg : preset!.swatchHex;
      const pal = computeLcdCustomPalette(baseHex);
      root.style.setProperty('--app-bg', pal.subBg);
      root.style.setProperty('--app-chassis-top', pal.surface);
      root.style.setProperty('--app-chassis-mid', pal.bg);
      root.style.setProperty('--app-chassis-bot', pal.subBg);
      root.style.setProperty('--app-module-top', pal.panel);
      root.style.setProperty('--app-module-bot', pal.subBg);
      root.style.setProperty('--app-strip-top', pal.surface);
      root.style.setProperty('--app-strip-mid', pal.panel);
      root.style.setProperty('--app-strip-bot', pal.subBg);
      root.style.setProperty('--app-bay-bg', pal.subBg);
      root.style.setProperty('--app-border', pal.border);
      root.style.setProperty('--app-accent', preset?.accentHex || pal.accent);
      root.style.setProperty('--app-text', pal.ink);
      root.style.setProperty('--app-muted', pal.muted);
      root.style.setProperty('--app-popup-bg', pal.panel);
      root.style.setProperty('--app-popup-border', pal.border);
    } else {
      [
        '--app-bg',
        '--app-chassis-top',
        '--app-chassis-mid',
        '--app-chassis-bot',
        '--app-module-top',
        '--app-module-bot',
        '--app-strip-top',
        '--app-strip-mid',
        '--app-strip-bot',
        '--app-bay-bg',
        '--app-border',
        '--app-accent',
        '--app-text',
        '--app-muted',
        '--app-popup-bg',
        '--app-popup-border',
      ].forEach((k) => root.style.removeProperty(k));
    }
    try {
      localStorage.setItem(APP_THEME_KEY, appTheme);
    } catch {
      // ignore
    }
  }, [appTheme, lcdCustomBg]);

  useEffect(() => {
    try {
      localStorage.setItem(LCD_THEME_KEY, lcdTheme);
    } catch {
      // ignore
    }
  }, [lcdTheme]);

  useEffect(() => {
    try {
      localStorage.setItem(LCD_CONTRAST_KEY, lcdContrast);
    } catch {
      // ignore
    }
  }, [lcdContrast]);

  useEffect(() => {
    try {
      localStorage.setItem(LCD_CUSTOM_BG_KEY, lcdCustomBg);
    } catch {
      // ignore
    }
  }, [lcdCustomBg]);

  // Debounced localStorage autosave (1200ms to prevent JSON serialization hitches during active fader drags)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const payload: FullShowPayload = {
          version: '2.0',
          channels: channels.map(({ meter: _m, grMeter: _g, gateClosed: _gc, ...rest }) => rest),
          muteGroups,
          xtecState,
          geqState,
          fxRackState,
          matrixMr32State,
          driveRackState,
          globalParams,
          autoFbeActive,
          autoDucking,
          proQBands,
          roomEqActive,
          activeBankLayer,
          selectedChId,
          recallScope,
          usbAudioPrefs: {
            preferredDeviceId: selectedAudioDeviceId,
            preferredDeviceLabel: usbActiveLabel,
            autoHotplug,
            winProfile: winAudioProfile,
            bufferSamples: audioBufferSamples,
            customLatencyMs,
            splitMode: winSplitMode,
            muteDefaultMasterOnExternalOut: muteDefaultOut,
            lanIp: hwState.lanIp,
            lanPort: hwState.lanPort,
            wifiSsid: hwState.wifiSsid,
            wifiHost: hwState.wifiHost,
            wifiAutoReconnect: hwState.wifiAutoReconnect,
          },
        };
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
      } catch {
        // ignore quota errors
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [
    channels,
    muteGroups,
    xtecState,
    geqState,
    fxRackState,
    matrixMr32State,
    driveRackState,
    globalParams,
    autoFbeActive,
    autoDucking,
    proQBands,
    roomEqActive,
    activeBankLayer,
    selectedChId,
    recallScope,
    selectedAudioDeviceId,
    usbActiveLabel,
    autoHotplug,
    winAudioProfile,
    audioBufferSamples,
    customLatencyMs,
    winSplitMode,
    muteDefaultOut,
    hwState.lanIp,
    hwState.lanPort,
    hwState.wifiSsid,
    hwState.wifiHost,
    hwState.wifiAutoReconnect,
  ]);

  // Clock & Uptime
  useEffect(() => {
    const startMs = Date.now();
    const updateTime = () => {
      const now = new Date();
      setClockText(now.toLocaleTimeString('vi-VN', { hour12: false }));
      const sec = Math.floor((Date.now() - startMs) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      setUptimeText(`${mm}:${ss}`);
    };
    updateTime();
    const id = setInterval(updateTime, 1000);
    return () => clearInterval(id);
  }, []);

  // 60FPS / 15FPS Imperative Meter & Canvas RAF Loop (0 React state churn + DOM write cache)
  useEffect(() => {
    let rafId = 0;
    let lastDraw = 0;
    const chLevels = new Map<number, number>();
    const chGrs = new Map<number, number>();
    const lastDomPct = new Map<number, number>();
    const lastDrivePct: Record<DriveWayId, number> = { sub: -1, mid: -1, high: -1 };
    let lastPreampPct = -1;
    let lastGatePct = '';
    let lastDynPct = -1;
    const emptyGateMap = new Map<number, boolean>();

    const loop = (ts: number) => {
      rafId = requestAnimationFrame(loop);
      const s = stateRef.current;
      const running = audioEngine.isAudioRunning;
      const minInterval = s.ecoCpuMode ? 66 : running ? 16 : 50;
      if (ts - lastDraw < minInterval) return;
      lastDraw = ts;

      let maxMasterPct = 0;
      const pollAllForLcd = s.activeLcdPage === 'MATRIX';
      const auxTel = running ? audioEngine.getAuxBusLevels() : { mon1: 0, mon2: 0, iem1: 0 };
      const mtxTelLive =
        running && (pollAllForLcd || s.activeLcdPage === 'MUTEG' || s.channels.some((c) => c.kind === 'mtx' && stripMeterRefs.current.has(c.id)))
          ? audioEngine.getMatrixTelemetry()
          : undefined;

      // Pass 1: Real Web Audio FFT/RMS levels for input & FX return channels
      const inputLvlByGrp = new Map<number, number>();
      const inputLvlByDca = new Map<number, number>();
      for (let idx = 0; idx < s.channels.length; idx++) {
        const ch = s.channels[idx];
        if (ch.kind !== 'input' && ch.kind !== 'fx') continue;
        const handles = stripMeterRefs.current.get(ch.id);
        const isNeededForLcd =
          pollAllForLcd ||
          ch.id === s.selectedChId ||
          (s.activeLcdPage === 'EFFECTS' && ch.id >= 33 && ch.id <= 36) ||
          (running && ch.kind === 'input' && (ch.grpIdx !== undefined || ch.dcaIdx !== undefined));

        if (!handles && !isNeededForLcd) continue;

        let lvl = 0;
        let gr = 0;
        const chain = running ? audioEngine.chains.get(ch.id) : undefined;
        if (running && chain && !ch.mute) {
          chain.analyser.getByteFrequencyData(chain.fftData);
          let sum = 0;
          for (let i = 0; i < 32; i++) sum += chain.fftData[i];
          lvl = sum > 0 ? Math.min(100, (sum / 32 / 255) * 145) : 0;
          if (ch.compOn) {
            const red = Math.abs(chain.comp.reduction || 0);
            gr = Math.min(100, (red / 14) * 100);
          }
          if (ch.kind === 'input' && lvl > 0) {
            if (ch.grpIdx !== undefined && ch.grpIdx >= 0 && ch.grpIdx <= 7) {
              inputLvlByGrp.set(ch.grpIdx, Math.max(inputLvlByGrp.get(ch.grpIdx) ?? 0, lvl));
            }
            if (ch.dcaIdx !== undefined && ch.dcaIdx >= 0 && ch.dcaIdx <= 7) {
              inputLvlByDca.set(ch.dcaIdx, Math.max(inputLvlByDca.get(ch.dcaIdx) ?? 0, lvl));
            }
          }
        }

        chLevels.set(ch.id, lvl);
        chGrs.set(ch.id, gr);

        if (handles) {
          const rounded = Math.max(0, Math.min(100, Math.round(lvl)));
          if (lastDomPct.get(ch.id) !== rounded) {
            lastDomPct.set(ch.id, rounded);
            const pctStr = `${rounded}%`;
            if (handles.tel) handles.tel.style.height = pctStr;
            if (handles.rail) handles.rail.style.height = pctStr;
            if (handles.slot) handles.slot.style.height = pctStr;
          }
        }
      }

      // Pass 2: Real derived bus meters (GRP/DCA/AUX/MTX/MASTER) — zero fake Math.sin bounce
      for (let idx = 0; idx < s.channels.length; idx++) {
        const ch = s.channels[idx];
        if (ch.kind === 'input' || ch.kind === 'fx') continue;
        const handles = stripMeterRefs.current.get(ch.id);
        const isNeededForLcd = pollAllForLcd || ch.id === s.selectedChId || ch.isMaster;
        if (!handles && !isNeededForLcd) continue;

        let lvl = 0;
        let gr = 0;
        if (ch.isMaster) {
          if (running && audioEngine.masterAnalyser && !ch.mute) {
            audioEngine.masterAnalyser.getByteFrequencyData(audioEngine.masterFft);
            let sum = 0;
            for (let i = 0; i < 48; i++) sum += audioEngine.masterFft[i];
            lvl = sum > 0 ? Math.min(100, (sum / 48 / 255) * 145) : 0;
          }
          maxMasterPct = lvl;
        } else if (running && !ch.mute) {
          if (ch.kind === 'grp' && ch.id >= 37 && ch.id <= 44) {
            lvl = inputLvlByGrp.get(ch.id - 37) ?? 0;
          } else if (ch.kind === 'dca' && ch.id >= 51 && ch.id <= 58) {
            lvl = inputLvlByDca.get(ch.id - 51) ?? 0;
          } else if (ch.kind === 'aux') {
            if (ch.id === 45) lvl = auxTel.mon1;
            else if (ch.id === 46) lvl = auxTel.mon2;
            else if (ch.id === 47) lvl = auxTel.iem1;
          } else if (ch.kind === 'mtx' && ch.id >= 59 && ch.id <= 62 && mtxTelLive) {
            lvl = mtxTelLive.levels[ch.id - 59] ?? 0;
            gr = mtxTelLive.grs[ch.id - 59] ?? 0;
          }
        }

        chLevels.set(ch.id, lvl);
        chGrs.set(ch.id, gr);

        if (handles) {
          const rounded = Math.max(0, Math.min(100, Math.round(lvl)));
          if (lastDomPct.get(ch.id) !== rounded) {
            lastDomPct.set(ch.id, rounded);
            const pctStr = `${rounded}%`;
            if (handles.tel) handles.tel.style.height = pctStr;
            if (handles.rail) handles.rail.style.height = pctStr;
            if (handles.slot) handles.slot.style.height = pctStr;
          }
        }
      }

      const driveLevels = audioEngine.getDriveWayLevels();
      for (const wayId of DRIVE_WAY_IDS) {
        const dHandles = driveMeterRefs.current[wayId];
        if (!dHandles) continue;
        const dPct = Math.max(0, Math.min(100, Math.round(driveLevels[wayId])));
        if (lastDrivePct[wayId] !== dPct) {
          lastDrivePct[wayId] = dPct;
          const pctStr = `${dPct}%`;
          if (dHandles.rail) dHandles.rail.style.height = pctStr;
          if (dHandles.slot) dHandles.slot.style.height = pctStr;
        }
      }

      const rtDyn = running
        ? audioEngine.processRealtimeDynamics(s.channels, ts, {
            autoDucking: s.autoDucking,
            duckDepthDb: s.duckDepthDb,
            sidechainKeyChId: s.sidechainKeyChId,
          })
        : {
            peakDb: -96,
            rmsDb: -96,
            leftPct: 0,
            rightPct: 0,
            correlation: 1,
            gateClosedMap: emptyGateMap,
            duckingActive: false,
            masterLimiterGrDb: 0,
          };

      if (rtDyn.duckingActive !== duckingActiveRef.current) {
        duckingActiveRef.current = rtDyn.duckingActive;
        setDuckingActive(rtDyn.duckingActive);
      }

      const selLvl = chLevels.get(s.selectedChId) ?? 0;
      const selGr = chGrs.get(s.selectedChId) ?? 0;
      const selCh = s.channels.find((c) => c.id === s.selectedChId);
      const selGateClosed = rtDyn.gateClosedMap.get(s.selectedChId) ?? false;

      const prePct = Math.max(0, Math.round(selLvl));
      if (preampMeterRef.current && prePct !== lastPreampPct) {
        lastPreampPct = prePct;
        preampMeterRef.current.style.height = `${prePct}%`;
      }
      const gateStr = running && selCh?.gateOn && selGateClosed ? '72%' : '0%';
      if (gateGrRef.current && gateStr !== lastGatePct) {
        lastGatePct = gateStr;
        gateGrRef.current.style.height = gateStr;
      }
      const dynPct = Math.round(selGr);
      if (dynGrRef.current && dynPct !== lastDynPct) {
        lastDynPct = dynPct;
        dynGrRef.current.style.height = `${dynPct}%`;
      }

      const tpDbNum = running ? Math.max(-96, Math.min(0.5, rtDyn.peakDb)) : -96;
      const lufsNum = running ? Math.max(-96, Math.min(-0.5, rtDyn.rmsDb - 0.6)) : -96;

      if (running && tpDbNum > masterPeakHoldDbRef.current) {
        masterPeakHoldDbRef.current = tpDbNum;
      }
      if (lcdPeakTextRef.current) {
        const displayPeak = running ? masterPeakHoldDbRef.current : -96;
        const text = `${displayPeak > -60 ? displayPeak.toFixed(1) : '-∞'} dB`;
        if (lcdPeakTextRef.current.textContent !== text) {
          lcdPeakTextRef.current.textContent = text;
        }
      }
      if (lcdClipBadgeRef.current) {
        const clipped = running && masterPeakHoldDbRef.current > -0.3;
        lcdClipBadgeRef.current.dataset.clip = clipped ? '1' : '0';
      }
      if (lcdLufsTextRef.current) {
        const lStr = lufsNum > -60 ? lufsNum.toFixed(1) : '-∞';
        if (lcdLufsTextRef.current.textContent !== lStr) lcdLufsTextRef.current.textContent = lStr;
      }
      if (lcdPhaseTextRef.current) {
        const pVal = running ? rtDyn.correlation : 1;
        const pStr = `${pVal >= 0 ? '+' : ''}${pVal.toFixed(2)}`;
        if (lcdPhaseTextRef.current.textContent !== pStr) {
          lcdPhaseTextRef.current.textContent = pStr;
          lcdPhaseTextRef.current.style.color = pVal < 0 ? '#f87171' : pVal < 0.35 ? '#fbbf24' : '#34d399';
        }
      }
      if (lcdLimGrTextRef.current) {
        const gVal = running ? rtDyn.masterLimiterGrDb : 0;
        const gStr = `${gVal <= -0.1 ? gVal.toFixed(1) : '0.0'}dB`;
        if (lcdLimGrTextRef.current.textContent !== gStr) {
          lcdLimGrTextRef.current.textContent = gStr;
          lcdLimGrTextRef.current.style.color = gVal <= -4 ? '#fb7185' : gVal <= -0.2 ? '#fbbf24' : '#94a3b8';
        }
      }

      const mtxTel =
        s.activeLcdPage === 'MATRIX' || s.activeLcdPage === 'MUTEG'
          ? mtxTelLive || audioEngine.getMatrixTelemetry()
          : undefined;
      const fxInLevels =
        s.activeLcdPage === 'METERS' ||
        s.activeLcdPage === 'HOME' ||
        s.activeLcdPage === 'EFFECTS' ||
        s.activeLcdPage === 'MATRIX' ||
        s.activeLcdPage === 'MUTEG'
          ? audioEngine.getFxInputLevels()
          : undefined;

      const tickPayload: MeterTickPayload = {
        tpDb: tpDbNum > -60 ? `${tpDbNum.toFixed(1)} dBTP` : '-∞ dBTP',
        lufsStr: lufsNum > -60 ? lufsNum.toFixed(1) : '-∞',
        isClip: running && tpDbNum > -0.3,
        masterLevelPct: maxMasterPct,
        masterLPct: running ? rtDyn.leftPct : 0,
        masterRPct: running ? rtDyn.rightPct : 0,
        phaseCorr: running ? rtDyn.correlation : 1,
        masterGrDb: running ? rtDyn.masterLimiterGrDb : 0,
        selectedInPct: Math.min(100, selLvl * 0.92),
        selectedOutPct: selLvl,
        selectedGrPct: selGr,
        chLevels,
        chGrs,
        mtxLevels: mtxTel?.levels,
        mtxGrs: mtxTel?.grs,
        fxInLevels,
      };
      lcdTickCbRef.current?.(tickPayload);
      masterDspTickRef.current?.(tickPayload);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const hasPerChannelFbeOrVocal = channels.some((c) => Boolean(c.fbeActive || c.vocalAssistActive));

  // Auto FBE & Vocal Assistant per-channel real-time feedback scanner loop (builds cuts straight to channel EQ/RTA)
  useEffect(() => {
    if (!licenseState.activated || (!autoFbeActive && !hasPerChannelFbeOrVocal)) {
      fbeHoldMapRef.current.clear();
      return;
    }
    const id = setInterval(() => {
      const s = stateRef.current;
      const selId = s.selectedChId;
      setVocalActivityDetected(audioEngine.isVocalEnergyPresent(selId));
      if (!audioEngine.isAudioRunning) return;

      const nowMs = performance.now();
      const anyExplicitFbe = s.channels.some((x) => Boolean(x.fbeActive));
      const holdRequiredMs = s.fbeScanMode === 'live' ? 220 : 380;
      const updates = new Map<number, Partial<MixerChannel>>();
      const events: string[] = [];

      for (const c of s.channels) {
        if (c.kind !== 'input' && c.kind !== 'fx') continue;
        const runFbe = Boolean(
          (c.fbeActive || (s.autoFbeActive && !anyExplicitFbe && c.id === selId)) &&
            s.fbeScanMode !== 'manual',
        );
        const runVocal = Boolean(c.vocalAssistActive);
        if (!runFbe && !runVocal) continue;

        if (runFbe) {
          const peak = audioEngine.detectFeedbackPeak(c.id, {
            sensitivity: s.fbeSensitivity,
            vocalProtect: s.fbeScanMode === 'live',
            preferPostEq: true,
          });
          const key = `fbe-${c.id}`;
          if (peak) {
            const prevHold = fbeHoldMapRef.current.get(key);
            if (prevHold && Math.abs(prevHold.freq - peak.freqHz) < Math.max(40, peak.freqHz * 0.06)) {
              if (nowMs - prevHold.firstMs >= holdRequiredMs) {
                fbeHoldMapRef.current.delete(key);
                const patch = applyFeedbackCutToChannel(
                  c,
                  peak.freqHz,
                  peak.recommendedCutDb,
                  CH_15_EQ_FREQS,
                  { peakDb: peak.db, source: 'fbe' },
                );
                updates.set(c.id, patch);
                const bandHz = CH_15_EQ_FREQS[peak.band15Idx] || peak.freqHz;
                events.push(
                  `${c.code}: Chống hú cắt ${formatHzCompact(peak.freqHz)}Hz → Hạ EQ/RTA ${formatHzCompact(bandHz)}Hz (${peak.recommendedCutDb.toFixed(1)} dB)`,
                );
              }
            } else {
              fbeHoldMapRef.current.set(key, { freq: peak.freqHz, firstMs: nowMs });
            }
          } else {
            fbeHoldMapRef.current.delete(key);
          }
        }

        if (runVocal) {
          const baseCh = updates.has(c.id) ? { ...c, ...updates.get(c.id)! } : c;
          const peak = audioEngine.detectFeedbackPeak(c.id, {
            sensitivity: s.fbeSensitivity,
            vocalProtect: true,
            preferPostEq: true,
          });
          const key = `vox-${c.id}`;
          if (peak) {
            const prevHold = fbeHoldMapRef.current.get(key);
            if (prevHold && Math.abs(prevHold.freq - peak.freqHz) < Math.max(40, peak.freqHz * 0.06)) {
              if (nowMs - prevHold.firstMs >= holdRequiredMs) {
                fbeHoldMapRef.current.delete(key);
                const patch = applyFeedbackCutToChannel(
                  baseCh,
                  peak.freqHz,
                  peak.recommendedCutDb,
                  CH_15_EQ_FREQS,
                  { peakDb: peak.db, source: 'vocal' },
                );
                updates.set(c.id, { ...(updates.get(c.id) || {}), ...patch });
                const bandHz = CH_15_EQ_FREQS[peak.band15Idx] || peak.freqHz;
                events.push(
                  `${c.code}: Trợ lý Vocal cắt ${formatHzCompact(peak.freqHz)}Hz → Hạ EQ/RTA ${formatHzCompact(bandHz)}Hz (${peak.recommendedCutDb.toFixed(1)} dB)`,
                );
              }
            } else {
              fbeHoldMapRef.current.set(key, { freq: peak.freqHz, firstMs: nowMs });
            }
          } else {
            fbeHoldMapRef.current.delete(key);
          }
        }
      }

      if (updates.size > 0) {
        setChannels((prev) =>
          prev.map((c) => {
            const p = updates.get(c.id);
            return p ? { ...c, ...p } : c;
          }),
        );
        if (events.length > 0) {
          setLastFbeEvent(events[0]);
          showToast(events[0]);
        }
      }
    }, 260);
    return () => clearInterval(id);
  }, [autoFbeActive, hasPerChannelFbeOrVocal, licenseState.activated, showToast]);

  const ensureAudio = useCallback(() => {
    const s = stateRef.current;
    return audioEngine.ensureInitialized(s.channels, {
      xtec: s.xtecState,
      fxRack: s.fxRackState,
      geq: s.geqState,
      global: s.globalParams,
      talkback: s.talkbackActive,
      monoSum: s.monoSumActive,
      licenseActivated: s.licenseState.activated,
      bpm: s.bpm,
      proQBands: s.proQBands,
      roomEqActive: s.roomEqActive,
      matrixMr32: s.matrixMr32State,
    });
  }, []);

  const registerMeterRef = useCallback((chId: number, handles: StripMeterHandles | null) => {
    if (handles) stripMeterRefs.current.set(chId, handles);
    else stripMeterRefs.current.delete(chId);
  }, []);

  const registerDriveMeterRef = useCallback((wayId: DriveWayId, handles: DriveMeterHandles | null) => {
    driveMeterRefs.current[wayId] = handles;
  }, []);

  const handleDriveFaderChange = useCallback((wayId: DriveWayId, pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setDriveRackState((prev) => ({
      ...prev,
      [wayId]: { ...prev[wayId], faderPct: clamped },
    }));
  }, []);

  const handleDriveToggleMute = useCallback((wayId: DriveWayId) => {
    setDriveRackState((prev) => ({
      ...prev,
      [wayId]: { ...prev[wayId], mute: !prev[wayId].mute },
    }));
  }, []);

  const handleDriveToggleSolo = useCallback((wayId: DriveWayId) => {
    setDriveRackState((prev) => ({
      ...prev,
      [wayId]: { ...prev[wayId], solo: !prev[wayId].solo },
    }));
  }, []);

  const handleDriveTogglePolarity = useCallback((wayId: DriveWayId) => {
    setDriveRackState((prev) => ({
      ...prev,
      [wayId]: { ...prev[wayId], polarity: !prev[wayId].polarity },
    }));
  }, []);

  const registerLcdTick = useCallback((cb: ((info: MeterTickPayload) => void) | null) => {
    lcdTickCbRef.current = cb;
  }, []);

  const selectedChannel = channels.find((c) => c.id === selectedChId) || channels[0];
  const masterChannel = channels.find((c) => c.isMaster) || channels[channels.length - 1];

  const cloneConsoleSnapshot = useCallback((): ConsoleUndoSnapshot => {
    const s = stateRef.current;
    return {
      channels: s.channels.map((c) => ({
        ...c,
        eqBands: { ...c.eqBands },
        eq15Gains: [...c.eq15Gains],
        sends: [...c.sends],
        fbeNotches: [...c.fbeNotches],
      })),
      geqState: {
        ...s.geqState,
        bandsA: [...s.geqState.bandsA],
        bandsB: [...s.geqState.bandsB],
      },
      muteGroups: [...s.muteGroups],
      xtecState: {
        ...s.xtecState,
        A: { ...s.xtecState.A },
        B: { ...s.xtecState.B },
      },
      fxRackState: hydrateFxRackState(s.fxRackState),
      matrixMr32State: hydrateMatrixMr32State(s.matrixMr32State, createInitialMatrixMr32State()),
    };
  }, []);

  const recordUndoSnapshot = useCallback(() => {
    const now = performance.now();
    if (now - lastUndoPushMsRef.current < 550) return;
    lastUndoPushMsRef.current = now;
    const snap = cloneConsoleSnapshot();
    setConsoleUndoStack((prev) => [...prev.slice(-24), snap]);
    setConsoleRedoStack([]);
  }, [cloneConsoleSnapshot]);

  const handleUndoConsole = useCallback(() => {
    setConsoleUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const curSnap = cloneConsoleSnapshot();
      setConsoleRedoStack((r) => [...r.slice(-24), curSnap]);
      setChannels(last.channels);
      setGeqState(last.geqState);
      setMuteGroups(last.muteGroups);
      setXtecState(last.xtecState);
      setFxRackState(last.fxRackState);
      setMatrixMr32State(last.matrixMr32State);
      showToast('Đã hoàn tác thao tác trước (Undo)');
      return prev.slice(0, -1);
    });
  }, [cloneConsoleSnapshot, showToast]);

  const handleRedoConsole = useCallback(() => {
    setConsoleRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      const curSnap = cloneConsoleSnapshot();
      setConsoleUndoStack((u) => [...u.slice(-24), curSnap]);
      setChannels(next.channels);
      setGeqState(next.geqState);
      setMuteGroups(next.muteGroups);
      setXtecState(next.xtecState);
      setFxRackState(next.fxRackState);
      setMatrixMr32State(next.matrixMr32State);
      showToast('Đã khôi phục thao tác (Redo)');
      return prev.slice(0, -1);
    });
  }, [cloneConsoleSnapshot, showToast]);

  // Channel Update Helpers (respecting Stereo Link + MIDI Motor Fader Feedback)
  const updateChannelWithLink = useCallback(
    (chId: number, updater: (ch: MixerChannel) => Partial<MixerChannel>) => {
      recordUndoSnapshot();
      setChannels((prev) => {
        const target = prev.find((c) => c.id === chId);
        const partner = target?.linked ? getLinkPartner(prev, target) : null;
        return prev.map((c) => {
          if (c.id === chId) {
            const patch = updater(c);
            const nextCh = { ...c, ...patch };
            const rt = midiRuntimeRef.current.midiBindings;
            if (patch.fader !== undefined) {
              rt.filter((b) => b.chId === chId && b.target === 'fader').forEach((b) =>
                midiController.sendCcFeedback(b, nextCh.fader),
              );
            }
            if (patch.mute !== undefined) {
              rt.filter((b) => b.chId === chId && b.target === 'mute').forEach((b) =>
                midiController.sendCcFeedback(b, nextCh.mute ? 100 : 0),
              );
            }
            if (patch.pan !== undefined) {
              rt.filter((b) => b.chId === chId && b.target === 'pan').forEach((b) =>
                midiController.sendCcFeedback(b, Math.round((nextCh.pan + 100) / 2)),
              );
            }
            return nextCh;
          }
          if (partner && c.id === partner.id) {
            const patch = updater(target!);
            const mirror = buildStereoLinkMirrorPatch(patch);
            return { ...c, ...mirror };
          }
          return c;
        });
      });
    },
    [recordUndoSnapshot],
  );

  const oscHttpThrottleRef = useRef<Map<string, number>>(new Map());

  const applyIncomingOscMessage = useCallback(
    (decoded: { address: string; typeTag: string; args: (number | string)[] }, transportLabel: string) => {
      pushPacketLog('RX', transportLabel, `${decoded.address} ${decoded.args.join(',')}`);
      const upd = parseOscParamUpdate(decoded);
      if (!upd) return;
      const applyRemoteChannelPatch = (chId: number, patch: Partial<MixerChannel>) => {
        setChannels((prev) => {
          const target = prev.find((c) => c.id === chId);
          const partner = target?.linked ? getLinkPartner(prev, target) : null;
          const mirror = partner ? buildStereoLinkMirrorPatch(patch) : null;
          return prev.map((c) => {
            if (c.id === chId) {
              const nextCh = { ...c, ...patch };
              const rt = midiRuntimeRef.current.midiBindings;
              if (patch.fader !== undefined) {
                rt.filter((b) => b.chId === chId && b.target === 'fader').forEach((b) =>
                  midiController.sendCcFeedback(b, nextCh.fader),
                );
              }
              if (patch.mute !== undefined) {
                rt.filter((b) => b.chId === chId && b.target === 'mute').forEach((b) =>
                  midiController.sendCcFeedback(b, nextCh.mute ? 100 : 0),
                );
              }
              if (patch.pan !== undefined) {
                rt.filter((b) => b.chId === chId && b.target === 'pan').forEach((b) =>
                  midiController.sendCcFeedback(b, Math.round((nextCh.pan + 100) / 2)),
                );
              }
              return nextCh;
            }
            if (partner && mirror && c.id === partner.id) {
              return { ...c, ...mirror };
            }
            return c;
          });
        });
      };
      if (upd.kind === 'ch_fader' && upd.chId !== undefined && upd.faderPct !== undefined) {
        applyRemoteChannelPatch(upd.chId, { fader: upd.faderPct });
      } else if (upd.kind === 'ch_mute' && upd.chId !== undefined && upd.muted !== undefined) {
        applyRemoteChannelPatch(upd.chId, { mute: upd.muted });
      } else if (upd.kind === 'ch_pan' && upd.chId !== undefined && upd.pan !== undefined) {
        applyRemoteChannelPatch(upd.chId, { pan: upd.pan });
      } else if (upd.kind === 'master_fader' && upd.faderPct !== undefined) {
        const fader = upd.faderPct;
        setChannels((prev) => prev.map((c) => (c.isMaster ? { ...c, fader } : c)));
      } else if (upd.kind === 'master_mute' && upd.muted !== undefined) {
        const mute = upd.muted;
        setChannels((prev) => prev.map((c) => (c.isMaster ? { ...c, mute } : c)));
      }
    },
    [pushPacketLog],
  );

  const sendOscParam = useCallback(
    (addr: string, val?: number) => {
      const bridge = window.htnproxDesktop;
      const bytes = Array.from(encodeOscMessage(addr, val));

      if (hwState.lanConnected) {
        if (bridge?.sendOsc) {
          void bridge.sendOsc(hwState.lanIp, hwState.lanPort, bytes);
        } else if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
          const now = performance.now();
          const last = oscHttpThrottleRef.current.get(addr) ?? 0;
          if (addr === '/xremote' || addr === '/xinfo' || now - last >= 45) {
            oscHttpThrottleRef.current.set(addr, now);
            void fetch('/api/osc/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ip: hwState.lanIp, port: hwState.lanPort, bytes }),
            }).catch(() => {
              // ignore transient HTTP UDP send error
            });
          }
        }
      }

      if (wifiOscClient.isConnected) {
        wifiOscClient.sendOsc(addr, val);
      }
    },
    [hwState.lanConnected, hwState.lanIp, hwState.lanPort],
  );

  const probeOrConnectLanTarget = useCallback(
    async (rawIp: string, rawPort: number, connectOnSuccess: boolean) => {
      const targetHost = rawIp.trim();
      const targetPort = Number(rawPort);
      if (!validateOscHost(targetHost) || !validateOscPort(targetPort)) {
        const errMsg = !validateOscHost(targetHost)
          ? 'Địa chỉ IP / Hostname mixer không hợp lệ.'
          : 'Cổng UDP OSC phải nằm trong khoảng 1–65535.';
        setHwState((p) => ({
          ...p,
          lanConnected: false,
          lanStatus: 'error',
          lanLatencyMs: null,
          lanError: errMsg,
        }));
        showToast(errMsg);
        return;
      }

      setHwState((p) => ({
        ...p,
        lanIp: targetHost,
        lanPort: targetPort,
        lanStatus: 'connecting',
        lanError: null,
      }));
      pushPacketLog('TX', 'LAN-OSC', `Probe /xinfo -> ${targetHost}:${targetPort}`);

      try {
        const hasHttpApi = typeof window !== 'undefined' && window.location?.protocol?.startsWith('http');
        if (hasHttpApi) {
          const t0 = performance.now();
          const res = await fetch('/api/osc/probe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ip: targetHost, port: targetPort, timeoutMs: 1200 }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            reachable?: boolean;
            latencyMs?: number | null;
            xinfo?: string;
            error?: string;
          };
          if (data.reachable) {
            const rtt = data.latencyMs ?? Math.max(1, Math.round(performance.now() - t0));
            setHwState((p) => ({
              ...p,
              lanIp: targetHost,
              lanPort: targetPort,
              lanConnected: connectOnSuccess ? true : p.lanConnected,
              lanStatus: connectOnSuccess ? 'connected' : p.lanStatus,
              lanLatencyMs: rtt,
              lanError: null,
            }));
            pushPacketLog(
              'RX',
              'LAN-OSC',
              `${connectOnSuccess ? 'Connected' : 'Probe OK'} ${targetHost}:${targetPort} (${rtt}ms) ${data.xinfo || ''}`.trim(),
            );
            showToast(
              connectOnSuccess
                ? `Đã kết nối LAN OSC -> ${targetHost}:${targetPort} (${rtt}ms)`
                : `Probe LAN OSC OK -> ${targetHost}:${targetPort} (${rtt}ms)`,
            );
            return;
          }
          const reason =
            data.error || `Không có phản hồi /xinfo từ ${targetHost}:${targetPort}`;
          setHwState((p) => ({
            ...p,
            lanConnected: false,
            lanStatus: 'error',
            lanLatencyMs: null,
            lanError: reason,
          }));
          pushPacketLog('RX', 'LAN-OSC', `Probe thất bại: ${reason}`);
          showToast(reason);
          return;
        }

        if (window.htnproxDesktop?.sendOsc) {
          const bytes = Array.from(encodeOscMessage('/xinfo'));
          const res = await window.htnproxDesktop.sendOsc(targetHost, targetPort, bytes);
          if (res.ok) {
            setHwState((p) => ({
              ...p,
              lanIp: targetHost,
              lanPort: targetPort,
              lanConnected: connectOnSuccess ? true : p.lanConnected,
              lanStatus: connectOnSuccess ? 'connected' : p.lanStatus,
              lanLatencyMs: 2,
              lanError: null,
            }));
            pushPacketLog('RX', 'LAN-OSC', `Electron UDP Ready -> ${targetHost}:${targetPort}`);
            showToast(`Đã bật LAN UDP OSC -> ${targetHost}:${targetPort}`);
          } else {
            const errMsg = res.error || 'Không gửi được gói UDP LAN OSC.';
            setHwState((p) => ({ ...p, lanConnected: false, lanStatus: 'error', lanLatencyMs: null, lanError: errMsg }));
            showToast(errMsg);
          }
          return;
        }

        const fallbackErr = 'Chế độ file offline không thể mở socket UDP LAN trực tiếp; hãy dùng Electron Desktop hoặc Wi-Fi WS Bridge.';
        setHwState((p) => ({ ...p, lanConnected: false, lanStatus: 'error', lanLatencyMs: null, lanError: fallbackErr }));
        showToast(fallbackErr);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi kết nối LAN OSC.';
        setHwState((p) => ({ ...p, lanConnected: false, lanStatus: 'error', lanLatencyMs: null, lanError: msg }));
        pushPacketLog('RX', 'LAN-OSC', `Lỗi probe: ${msg}`);
        showToast(msg);
      }
    },
    [pushPacketLog, showToast],
  );

  const handleToggleLan = useCallback(async () => {
    if (hwState.lanConnected || hwState.lanStatus === 'connecting') {
      setHwState((p) => ({
        ...p,
        lanConnected: false,
        lanStatus: 'disconnected',
        lanLatencyMs: null,
        lanError: null,
      }));
      pushPacketLog('TX', 'LAN-OSC', `Ngắt kết nối LAN ${hwState.lanIp}:${hwState.lanPort}`);
      showToast('Đã ngắt kết nối LAN OSC');
      return;
    }

    await probeOrConnectLanTarget(hwState.lanIp, hwState.lanPort, true);
  }, [hwState.lanConnected, hwState.lanStatus, hwState.lanIp, hwState.lanPort, probeOrConnectLanTarget, pushPacketLog, showToast]);

  const connectWifiTarget = useCallback(
    (wsUrl: string, ssid?: string) => {
      const cleanHost = wsUrl.trim();
      setHwState((p) => ({
        ...p,
        wifiHost: cleanHost,
        wifiSsid: ssid?.trim() ? ssid.trim() : p.wifiSsid,
      }));
      wifiOscClient.connect(cleanHost, hwState.wifiAutoReconnect ?? true, {
        onStatusChange: (status, latencyMs, error) => {
          setHwState((p) => ({
            ...p,
            wifiConnected: status === 'connected',
            wifiStatus: status,
            wifiLatencyMs: latencyMs,
            wifiError: error ?? null,
          }));
          if (status === 'connected' && !error) {
            showToast(`Wi-Fi OSC đã kết nối -> ${cleanHost}`);
          } else if (status === 'error' && error) {
            pushPacketLog('RX', 'WIFI-OSC', error);
          }
        },
        onOscMessage: (decoded) => {
          applyIncomingOscMessage(decoded, 'WIFI-OSC');
        },
        onLog: (dir, transport, msg) => {
          pushPacketLog(dir, transport, msg);
        },
      });
    },
    [applyIncomingOscMessage, hwState.wifiAutoReconnect, pushPacketLog, showToast],
  );

  const handleToggleWifi = useCallback(() => {
    if (hwState.wifiConnected || hwState.wifiStatus === 'connecting') {
      wifiOscClient.disconnect(true);
      setHwState((p) => ({
        ...p,
        wifiConnected: false,
        wifiStatus: 'disconnected',
        wifiLatencyMs: null,
        wifiError: null,
      }));
      pushPacketLog('TX', 'WIFI-OSC', `Ngắt WebSocket ${hwState.wifiHost}`);
      showToast('Đã ngắt Wi-Fi WebSocket OSC');
      return;
    }

    connectWifiTarget(hwState.wifiHost);
  }, [hwState.wifiConnected, hwState.wifiStatus, hwState.wifiHost, connectWifiTarget, pushPacketLog, showToast]);

  useEffect(() => {
    return () => {
      wifiOscClient.disconnect(true);
    };
  }, []);

  // Electron Bi-directional UDP OSC Listener + /xremote keep-alive
  useEffect(() => {
    const bridge = window.htnproxDesktop;
    if (!hwState.lanConnected) return;

    sendOscParam('/xremote');
    const keepAlive = setInterval(() => {
      sendOscParam('/xremote');
    }, 8000);

    const unsub = bridge?.onOscRx?.((pkt) => {
      const decoded = decodeOscMessage(pkt.bytes);
      if (!decoded) return;
      applyIncomingOscMessage(decoded, 'LAN-OSC');
    });

    return () => {
      clearInterval(keepAlive);
      unsub?.();
    };
  }, [applyIncomingOscMessage, hwState.lanConnected, sendOscParam]);

  const handleFaderChange = useCallback(
    (chId: number, pct: number) => {
      const clamped = Math.max(0, Math.min(100, pct));
      armedMidiTargetRef.current = { chId, target: 'fader' };
      if (sendsOnFaderIdx !== null) {
        ensureAudio();
        updateChannelWithLink(chId, (c) => {
          if (c.kind !== 'input') return { fader: clamped };
          return syncChannelFxSendPatch(c, clamped, sendsOnFaderIdx);
        });
      } else {
        updateChannelWithLink(chId, () => ({ fader: clamped }));
        if (chId >= 59 && chId <= 62) {
          const mId = (chId - 58) as MatrixBusId;
          setMatrixMr32State((prev) => {
            const oddId = (mId % 2 === 1 ? mId : mId - 1) as 1 | 3 | 5;
            const evenId = (oddId + 1) as MatrixBusId;
            const isLinkedPair = prev.buses[oddId]?.linkedNext;
            const nextBuses = {
              ...prev.buses,
              [mId]: { ...prev.buses[mId], faderPct: Math.round(clamped) },
            };
            if (isLinkedPair) {
              const partnerMId = mId === oddId ? evenId : oddId;
              nextBuses[partnerMId] = { ...prev.buses[partnerMId], faderPct: Math.round(clamped) };
            }
            return { ...prev, buses: nextBuses };
          });
        }
        const oscAddr =
          chId === MASTER_CH_ID
            ? '/main/st/mix/fader'
            : `/ch/${String(chId).padStart(2, '0')}/mix/fader`;
        sendOscParam(oscAddr, clamped / 100);
      }
    },
    [sendsOnFaderIdx, ensureAudio, updateChannelWithLink, sendOscParam],
  );

  const handleToggleMute = useCallback(
    (id: number) => {
      armedMidiTargetRef.current = { chId: id, target: 'mute' };
      const curCh = stateRef.current.channels.find((c) => c.id === id);
      if (curCh) {
        const addr =
          id === MASTER_CH_ID ? '/main/st/mix/on' : `/ch/${String(id).padStart(2, '0')}/mix/on`;
        sendOscParam(addr, curCh.mute ? 1 : 0);
        if (id >= 59 && id <= 62) {
          const mId = (id - 58) as MatrixBusId;
          const nextMute = !curCh.mute;
          setMatrixMr32State((prev) => {
            const oddId = (mId % 2 === 1 ? mId : mId - 1) as 1 | 3 | 5;
            const evenId = (oddId + 1) as MatrixBusId;
            const isLinkedPair = prev.buses[oddId]?.linkedNext;
            const nextBuses = {
              ...prev.buses,
              [mId]: { ...prev.buses[mId], mute: nextMute },
            };
            if (isLinkedPair) {
              const partnerMId = mId === oddId ? evenId : oddId;
              nextBuses[partnerMId] = { ...prev.buses[partnerMId], mute: nextMute };
            }
            return { ...prev, buses: nextBuses };
          });
        }
      }
      updateChannelWithLink(id, (c) => ({ mute: !c.mute }));
    },
    [sendOscParam, updateChannelWithLink],
  );

  const handleToggleSolo = useCallback(
    (id: number) => {
      updateChannelWithLink(id, (c) => ({ solo: !c.solo }));
    },
    [updateChannelWithLink],
  );

  const handleClearSolo = useCallback(() => {
    setChannels((prev) => prev.map((c) => (c.solo ? { ...c, solo: false } : c)));
    showToast('Đã tắt toàn bộ SOLO');
  }, [showToast]);

  const handleUnmuteAll = useCallback(() => {
    recordUndoSnapshot();
    setChannels((prev) => prev.map((c) => (c.kind === 'input' && c.mute ? { ...c, mute: false } : c)));
    showToast('Đã mở tiếng tất cả kênh đầu vào');
  }, [recordUndoSnapshot, showToast]);

  const handleToggleSof = useCallback((idx: number) => {
    setSendsOnFaderIdx((cur) => (cur === idx ? null : idx));
  }, []);

  const handleExitSof = useCallback(() => {
    setSendsOnFaderIdx(null);
  }, []);

  const handleUpdatePreamp = useCallback(
    (
      chId: number,
      patch: Partial<
        Pick<
          MixerChannel,
          | 'gain'
          | 'phantom48v'
          | 'phase'
          | 'preampPad20'
          | 'preampModel'
          | 'preampDrive'
          | 'hpfOn'
          | 'hpfFreq'
          | 'pan'
        >
      >,
    ) => {
      const preampMap: Record<PreampModel, string> = {
        CLEAN: 'PRE 01',
        SSL: 'PRE 02',
        API: 'PRE 03',
        TUBE: 'PRE 04',
        NEVE: 'PRE 08',
      };
      updateChannelWithLink(chId, (ch) => {
        const next: Partial<MixerChannel> = { ...patch };
        if (patch.preampModel !== undefined || patch.preampDrive !== undefined) {
          const nextDrive = patch.preampDrive ?? ch.preampDrive ?? 0;
          const nextModel = patch.preampModel ?? ch.preampModel ?? 'CLEAN';
          const mappedSatDrive = Number(((Math.max(0, Math.min(100, nextDrive)) / 100) * 24).toFixed(1));
          next.heater = {
            ...ch.heater,
            satPreamp: preampMap[nextModel] || 'PRE 01',
            satDrive: mappedSatDrive,
            stages: {
              ...ch.heater.stages,
              sat: nextDrive > 0 || (nextModel !== 'CLEAN' && mappedSatDrive > 0),
            },
          };
        }
        return next;
      });
    },
    [updateChannelWithLink],
  );

  const handleToggleLink = useCallback(
    (chId: number) => {
      recordUndoSnapshot();
      setChannels((prev) => {
        const ch = prev.find((c) => c.id === chId);
        const partner = getLinkPartner(prev, ch);
        if (!ch || !partner) return prev;
        const nextLinked = !ch.linked;
        if ((chId === 59 || chId === 60) && (partner.id === 59 || partner.id === 60)) {
          setMatrixMr32State((mPrev) => ({
            ...mPrev,
            buses: {
              ...mPrev.buses,
              1: { ...mPrev.buses[1], linkedNext: nextLinked },
              2: {
                ...mPrev.buses[2],
                faderPct: nextLinked ? mPrev.buses[1].faderPct : mPrev.buses[2].faderPct,
              },
            },
          }));
        }
        return prev.map((c) => {
          if (c.id === ch.id) {
            return { ...c, linked: nextLinked, pan: nextLinked ? (c.id < partner.id ? -100 : 100) : 0 };
          }
          if (c.id === partner.id) {
            return {
              ...c,
              linked: nextLinked,
              fader: nextLinked ? ch.fader : c.fader,
              pan: nextLinked ? (partner.id < ch.id ? -100 : 100) : 0,
            };
          }
          return c;
        });
      });
    },
    [recordUndoSnapshot],
  );

  const handleToggleMuteGroup = useCallback(
    (idx: number) => {
      recordUndoSnapshot();
      const targetIds = getMuteGroupChannelIds(idx);
      const idSet = new Set(targetIds);
      const nextVal = !muteGroups[idx];
      setMuteGroups((prev) => prev.map((v, i) => (i === idx ? nextVal : v)));
      setChannels((chs) => chs.map((c) => (idSet.has(c.id) ? { ...c, mute: nextVal } : c)));
      const rt = midiRuntimeRef.current.midiBindings;
      targetIds.forEach((cid) => {
        rt.filter((b) => b.chId === cid && b.target === 'mute').forEach((b) =>
          midiController.sendCcFeedback(b, nextVal ? 100 : 0),
        );
        sendOscParam(`/ch/${String(cid).padStart(2, '0')}/mix/on`, nextVal ? 0 : 1);
      });
    },
    [muteGroups, recordUndoSnapshot, sendOscParam],
  );

  const handleRenameScene = useCallback((slot: number, rawName: string) => {
    const cleanTyping = String(rawName ?? '').slice(0, 16);
    setSceneNames((prev) => {
      const next = { ...prev, [slot]: cleanTyping };
      try {
        localStorage.setItem(SCENE_NAMES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleDeleteScene = useCallback(
    (slot: number) => {
      try {
        localStorage.removeItem(`x32_pro_scene_${slot}`);
        setSavedSceneSlots((prev) => prev.filter((s) => s !== slot));
        showToast(`Đã xóa bản lưu Scene SC0${slot}`);
      } catch {
        showToast('Không thể xóa Scene');
      }
    },
    [showToast],
  );

  const handleSaveCurrentScene = useCallback(() => {
    const payload = {
      channels: channels.map(({ meter: _m, grMeter: _g, gateClosed: _gc, ...r }) => r),
      muteGroups,
      xtecState,
      geqState,
      fxRackState,
      matrixMr32State,
      globalParams,
      proQBands,
      roomEqActive,
      autoFbeActive,
      autoDucking,
      bpm,
    };
    try {
      localStorage.setItem(`x32_pro_scene_${currentSceneSlot}`, JSON.stringify(payload));
      setSavedSceneSlots((prev) =>
        prev.includes(currentSceneSlot) ? prev : [...prev, currentSceneSlot].sort((a, b) => a - b),
      );
      const sLabel = sceneNames[currentSceneSlot] || `Scene ${currentSceneSlot}`;
      showToast(`Đã lưu SC0${currentSceneSlot} (${sLabel})`);
    } catch {
      showToast('Không thể lưu Scene vào localStorage');
    }
  }, [channels, muteGroups, xtecState, geqState, fxRackState, matrixMr32State, globalParams, proQBands, roomEqActive, autoFbeActive, autoDucking, bpm, currentSceneSlot, sceneNames, showToast]);

  const handleDuplicateScene = useCallback(() => {
    const targetSlot = findNextEmptySceneSlot(savedSceneSlots, 8);
    if (!targetSlot) {
      showToast('Tất cả 8 slot Scene đã đầy — hãy xóa bớt trước khi nhân bản');
      return;
    }
    const payload = {
      channels: channels.map(({ meter: _m, grMeter: _g, gateClosed: _gc, ...r }) => r),
      muteGroups,
      xtecState,
      geqState,
      fxRackState,
      matrixMr32State,
      globalParams,
      proQBands,
      roomEqActive,
      autoFbeActive,
      autoDucking,
      bpm,
    };
    const baseName = sceneNames[currentSceneSlot] || `Scene ${currentSceneSlot}`;
    const dupName = normalizeSceneName(`${baseName} B`, targetSlot);
    try {
      localStorage.setItem(`x32_pro_scene_${targetSlot}`, JSON.stringify(payload));
      setSavedSceneSlots((prev) =>
        prev.includes(targetSlot) ? prev : [...prev, targetSlot].sort((a, b) => a - b),
      );
      setSceneNames((prev) => {
        const next = { ...prev, [targetSlot]: dupName };
        try {
          localStorage.setItem(SCENE_NAMES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      setCurrentSceneSlot(targetSlot);
      showToast(`Đã nhân bản SC0${currentSceneSlot} → SC0${targetSlot} (${dupName})`);
    } catch {
      showToast('Không thể nhân bản Scene vào localStorage');
    }
  }, [savedSceneSlots, channels, muteGroups, xtecState, geqState, fxRackState, matrixMr32State, globalParams, proQBands, roomEqActive, autoFbeActive, autoDucking, bpm, currentSceneSlot, sceneNames, showToast]);

  const handleLoadScene = useCallback(
    (slot: number) => {
      setCurrentSceneSlot(slot);
      try {
        const raw = localStorage.getItem(`x32_pro_scene_${slot}`);
        if (!raw) {
          showToast(`Đã chọn Scene SC0${slot} (chưa có bản lưu, nhấn SAVE SCN để ghi)`);
          return;
        }
        const parsed = JSON.parse(raw) as Partial<FullShowPayload> & { bpm?: number };
        recordUndoSnapshot();
        if (parsed.channels) {
          const startSnap = stateRef.current.channels;
          const hydrated = hydrateChannelList(startSnap, parsed.channels);
          const targetChannels = applySceneWithScope(startSnap, hydrated, recallScope);
          if (stateRef.current.ecoCpuMode) {
            setChannels(targetChannels);
          } else {
            // Smooth 420ms eased fader crossfade while switching non-fader params immediately
            const targetFaders = new Map(targetChannels.map((c) => [c.id, c.fader]));
            const startFaders = new Map(startSnap.map((c) => [c.id, c.fader]));
            setChannels(
              targetChannels.map((c) => ({ ...c, fader: startFaders.get(c.id) ?? c.fader })),
            );
            const t0 = performance.now();
            const dur = 420;
            const step = (now: number) => {
              const p = Math.min(1, (now - t0) / dur);
              const eased = 1 - Math.pow(1 - p, 3);
              setChannels((prev) =>
                prev.map((c) => {
                  const s = startFaders.get(c.id);
                  const e = targetFaders.get(c.id);
                  if (s === undefined || e === undefined || Math.abs(e - s) < 0.05) return c;
                  return { ...c, fader: p >= 1 ? e : s + (e - s) * eased };
                }),
              );
              if (p < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }
        }
        if (parsed.muteGroups) setMuteGroups(parsed.muteGroups);
        if (parsed.xtecState && recallScope.eq) {
          setXtecState({ ...createInitialXtecState(), ...parsed.xtecState });
        }
        if (parsed.geqState && recallScope.eq) {
          setGeqState({ ...createInitialGeqState(), ...parsed.geqState });
        }
        if (Array.isArray(parsed.proQBands) && parsed.proQBands.length > 0 && recallScope.eq) {
          setProQBands(parsed.proQBands);
        }
        if (typeof parsed.roomEqActive === 'boolean' && recallScope.eq) {
          setRoomEqActive(parsed.roomEqActive);
        }
        if (parsed.fxRackState && recallScope.fxRouting) {
          setFxRackState(hydrateFxRackState(parsed.fxRackState));
        }
        if (parsed.matrixMr32State && recallScope.fxRouting) {
          setMatrixMr32State(hydrateMatrixMr32State(parsed.matrixMr32State, createInitialMatrixMr32State()));
        }
        if (parsed.driveRackState && recallScope.fxRouting) {
          setDriveRackState(hydrateDriveRackState(parsed.driveRackState));
        }
        if (parsed.globalParams) setGlobalParams(parsed.globalParams);
        if (typeof parsed.autoDucking === 'boolean') setAutoDucking(parsed.autoDucking);
        if (typeof parsed.autoFbeActive === 'boolean' && stateRef.current.licenseState.activated) {
          setAutoFbeActive(parsed.autoFbeActive);
        }
        if (typeof parsed.bpm === 'number' && parsed.bpm >= 55 && parsed.bpm <= 200) {
          setBpm(parsed.bpm);
          audioEngine.updateDelayTime(parsed.bpm);
        }
        const sLabel = sceneNames[slot] || `Scene ${slot}`;
        showToast(`Đã gọi SC0${slot} (${sLabel}) theo Recall Scope`);
      } catch {
        showToast(`Lỗi khi đọc Scene SC0${slot}`);
      }
    },
    [recallScope, recordUndoSnapshot, sceneNames, showToast],
  );

  const midiRuntimeRef = useRef({ midiLearnActive: false, midiBindings });
  midiRuntimeRef.current = { midiLearnActive: hwState.midiLearnActive, midiBindings };

  const handleScanMidi = useCallback(async () => {
    const res = await midiController.connect(
      ({ deviceName, midiChannel, cc, value, pct }) => {
        const ccLabel = `CH${midiChannel} CC${cc}:${value}`;
        setHwState((p) => ({ ...p, lastMidiCc: ccLabel }));
        pushPacketLog('RX', 'MIDI', `${deviceName} -> ${ccLabel}`);

        const rt = midiRuntimeRef.current;
        if (rt.midiLearnActive) {
          const target = armedMidiTargetRef.current;
          const nextBinding: MidiBinding = { cc, midiChannel, chId: target.chId, target: target.target };
          setMidiBindings((prev) => {
            const filtered = prev.filter(
              (b) => !(b.cc === cc && b.midiChannel === midiChannel) && !(b.chId === target.chId && b.target === target.target),
            );
            const updated = [...filtered, nextBinding];
            try {
              localStorage.setItem(MIDI_BINDINGS_KEY, JSON.stringify(updated));
            } catch {
              // ignore
            }
            return updated;
          });
          setHwState((p) => ({ ...p, midiLearnActive: false }));
          showToast(`Đã gán MIDI CC${cc} (CH${midiChannel}) -> CH${target.chId} ${target.target.toUpperCase()}`);
          return;
        }

        const matched = rt.midiBindings.find((b) => b.cc === cc && b.midiChannel === midiChannel);
        if (matched) {
          if (matched.target === 'fader') {
            updateChannelWithLink(matched.chId, () => ({ fader: pct }));
          } else if (matched.target === 'mute') {
            updateChannelWithLink(matched.chId, () => ({ mute: value >= 64 }));
          } else if (matched.target === 'pan') {
            updateChannelWithLink(matched.chId, () => ({ pan: Math.round((pct - 50) * 2) }));
          }
        }
      },
      ({ inputs, outputs }) => {
        setHwState((p) => ({ ...p, midiInputs: inputs, midiOutputs: outputs }));
        pushPacketLog('RX', 'MIDI-HP', `Cập nhật MIDI hotplug: ${inputs.length} In / ${outputs.length} Out`);
      },
    );

    setHwState((p) => ({
      ...p,
      midiInputs: res.inputs,
      midiOutputs: res.outputs,
    }));
    if (!res.supported) {
      showToast('Trình duyệt hiện tại chưa bật Web MIDI API (hỗ trợ trên Chrome/Edge/Electron)');
      return;
    }
    pushPacketLog('RX', 'MIDI', `Found ${res.inputs.length} MIDI In / ${res.outputs.length} MIDI Out`);
    showToast(`Đã quét MIDI: ${res.inputs.length} Input, ${res.outputs.length} Output`);
  }, [pushPacketLog, showToast, updateChannelWithLink]);

  const handleDeleteMidiBinding = useCallback(
    (idx: number) => {
      setMidiBindings((prev) => {
        const updated = prev.filter((_, i) => i !== idx);
        try {
          localStorage.setItem(MIDI_BINDINGS_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      showToast('Đã xóa ánh xạ MIDI');
    },
    [showToast],
  );

  const handleClearMidiBindings = useCallback(() => {
    setMidiBindings([]);
    try {
      localStorage.removeItem(MIDI_BINDINGS_KEY);
    } catch {
      // ignore
    }
    showToast('Đã xóa toàn bộ ánh xạ MIDI');
  }, [showToast]);

  const handleApplyMidiPreset = useCallback(
    (presetId: MidiPresetId) => {
      const bindings = buildMidiPresetBindings(presetId);
      setMidiBindings(bindings);
      try {
        localStorage.setItem(MIDI_BINDINGS_KEY, JSON.stringify(bindings));
      } catch {
        // ignore
      }
      const meta = MIDI_CONTROLLER_PRESETS.find((p) => p.id === presetId);
      showToast(`Đã nạp preset MIDI ${meta?.label || presetId} (${bindings.length} ánh xạ)`);
    },
    [showToast],
  );

  // Sync default output mute state and Windows audio driver profile to audioEngine
  useEffect(() => {
    audioEngine.setMuteDefaultDestination(muteDefaultOut);
    setAudioTelemetry(audioEngine.getAudioTelemetry());
  }, [muteDefaultOut]);

  useEffect(() => {
    audioEngine.setWinAudioProfile(winAudioProfile, audioBufferSamples, customLatencyMs);
    setAudioTelemetry(audioEngine.getAudioTelemetry());
  }, [winAudioProfile, audioBufferSamples, customLatencyMs]);

  // Audio Device Scanning (Inputs + Outputs) — ONLY currently connected real hardware soundcards
  const scanAudioDevices = useCallback(async (opts?: { silent?: boolean }) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const isMac = /mac/i.test(navigator.platform || navigator.userAgent || '');
    const isWin = /win/i.test(navigator.platform || navigator.userAgent || '');
    try {
      const devs = await withMediaTimeout(
        navigator.mediaDevices.enumerateDevices(),
        4500,
        'enumerateDevices',
      );
      const seenIn = new Set<string>();
      const inputs: ScannedAudioDevice[] = devs
        .filter((d) => d.kind === 'audioinput' && isConnectedHardwareSoundcard(d))
        .filter((d) => {
          if (!d.deviceId || seenIn.has(d.deviceId)) return false;
          seenIn.add(d.deviceId);
          return true;
        })
        .map((d) => {
          const s = scoreAudioInputDevice(d, { isMac, isWin });
          return {
            deviceId: d.deviceId,
            groupId: d.groupId,
            label: d.label,
            ...s,
          };
        })
        .sort((a, b) => b.score - a.score);

      const seenOut = new Set<string>();
      const outputs: ScannedOutputDevice[] = devs
        .filter((d) => d.kind === 'audiooutput' && isConnectedHardwareSoundcard(d))
        .filter((d) => {
          if (!d.deviceId || seenOut.has(d.deviceId)) return false;
          seenOut.add(d.deviceId);
          return true;
        })
        .map((d) => {
          const rawLabel = d.label;
          const usbVidPid = extractUsbVidPid(rawLabel);
          const shortLabel = rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim() || rawLabel;
          return {
            deviceId: d.deviceId,
            groupId: d.groupId,
            label: rawLabel,
            shortLabel,
            usbVidPid,
            isDefault: false,
          };
        });

      const usbHardware = inputs.map((d) => {
        const [vidHex = '0000', pidHex = '0000'] = (d.usbVidPid || '').split(':');
        return {
          name: d.shortLabel,
          vendorId: parseInt(vidHex, 16) || 0,
          productId: parseInt(pidHex, 16) || 0,
        };
      });

      const connectedInIds = new Set(inputs.map((d) => d.deviceId));
      const connectedOutIds = new Set(outputs.map((d) => d.deviceId));

      // Prune disconnected input/output routes so Setup/IO only shows live connected cards
      setMultiInputRoutes((prev) => {
        const removed = prev.filter((r) => !connectedInIds.has(r.deviceId));
        removed.forEach((r) => {
          if (r.enabled) audioEngine.stopInputDeviceByDeviceId(r.deviceId);
        });
        const kept = prev.filter((r) => connectedInIds.has(r.deviceId));
        return kept.length === prev.length ? prev : kept;
      });
      setMultiOutputRoutes((prev) => {
        const removed = prev.filter((r) => !connectedOutIds.has(r.deviceId));
        removed.forEach((r) => {
          if (r.enabled) audioEngine.stopOutputSink(r.deviceId);
        });
        const kept = prev.filter((r) => connectedOutIds.has(r.deviceId));
        return kept.length === prev.length ? prev : kept;
      });

      setAudioDevices(inputs);
      setOutputDevices(outputs);
      setHwState((prev) => ({
        ...prev,
        usbConnected: inputs.length > 0 || outputs.length > 0,
        usbDevices: usbHardware,
      }));
      setSelectedAudioDeviceId((prev) =>
        prev && connectedInIds.has(prev) ? prev : inputs[0]?.deviceId || '',
      );
      setUsbAudioActive(audioEngine.micStreams.size > 0);
      if (inputs.length === 0) {
        setUsbActiveLabel('');
      }
      setAudioTelemetry(audioEngine.getAudioTelemetry());
      pushPacketLog(
        'RX',
        'AUDIO-IO',
        inputs.length > 0 || outputs.length > 0
          ? `Soundcard đang cắm: ${inputs.length} IN • ${outputs.length} OUT`
          : 'Chưa phát hiện Soundcard nào đang cắm',
      );
      if (!opts?.silent) {
        showToast(
          inputs.length > 0 || outputs.length > 0
            ? `Phát hiện Soundcard: ${inputs.length} Input & ${outputs.length} Output`
            : 'Chưa có Soundcard nào đang cắm (đã bỏ qua Loopback, BlackHole, ASIO ảo)',
        );
      }
      return inputs;
    } catch {
      if (!opts?.silent) {
        showToast('Trình duyệt không cho phép liệt kê thiết bị audio');
      }
      return [];
    }
  }, [pushPacketLog, showToast]);

  const unlockAndScanDevices = useCallback(async () => {
    if (audioConnectLockRef.current) {
      showToast('Đang xử lý kết nối soundcard, vui lòng chờ...');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      await scanAudioDevices();
      return;
    }
    audioConnectLockRef.current = true;
    setAudioBusy(true);
    try {
      const probe = await withMediaTimeout(
        navigator.mediaDevices.getUserMedia({ audio: buildRawMicConstraints() }),
        7000,
        'getUserMedia-permission',
      );
      probe.getTracks().forEach((t) => t.stop());
      // Brief CoreAudio release window before re-scanning
      await new Promise((r) => setTimeout(r, 120));
      await scanAudioDevices();
    } catch (err) {
      const msg = err instanceof Error && err.message.startsWith('Timeout')
        ? 'Trình duyệt phản hồi quá chậm khi xin quyền Micro — thử bấm lại hoặc cấp quyền trong System Settings'
        : 'Chưa được cấp quyền Micro; hiển thị danh sách mặc định';
      showToast(msg);
      await scanAudioDevices();
    } finally {
      lastAudioConnectAtRef.current = Date.now();
      audioConnectLockRef.current = false;
      setAudioBusy(false);
    }
  }, [scanAudioDevices, showToast]);

  const routeDeviceStreamToChannel = useCallback(
    async (
      deviceId?: string,
      labelHint?: string,
      targetChId?: number,
      overrideSplitMode?: WinSoundcardMode,
      overrideLatency?: {
        profile?: WinAudioProfile;
        bufferSamples?: AudioBufferSize;
        customLatencyMs?: number | null;
      },
      opts?: { preOpenedStream?: MediaStream; skipLock?: boolean },
    ): Promise<{ ok: boolean; routedChannels: number[]; channelCount: number; sampleRate: number }> => {
      const chId = targetChId ?? selectedChId;
      const targetCh = channels.find((c) => c.id === chId) || selectedChannel;
      const effectiveSplit = overrideSplitMode ?? winSplitMode;
      const effectiveProfile = overrideLatency?.profile ?? winAudioProfile;
      const effectiveBuffer = overrideLatency?.bufferSamples ?? audioBufferSamples;
      const effectiveCustomMs =
        overrideLatency && 'customLatencyMs' in overrideLatency
          ? (overrideLatency.customLatencyMs ?? null)
          : customLatencyMs;
      if (!navigator.mediaDevices?.getUserMedia && !opts?.preOpenedStream) {
        showToast('Trình duyệt không hỗ trợ ghi âm / USB Audio');
        return { ok: false, routedChannels: [], channelCount: 1, sampleRate: 48000 };
      }
      if (!opts?.skipLock && audioConnectLockRef.current) {
        showToast('Đang kết nối soundcard khác, vui lòng chờ...');
        return { ok: false, routedChannels: [], channelCount: 1, sampleRate: 48000 };
      }
      const ownsLock = !opts?.skipLock;
      if (ownsLock) {
        audioConnectLockRef.current = true;
        setAudioBusy(true);
      }
      let openedStream: MediaStream | null = null;
      try {
        const cardSpec = detectSoundcardSpec(labelHint || '');
        const isLegacyUsb = Boolean(cardSpec.isLegacyUsb);
        const recLegacyProfile =
          isLegacyUsb && !overrideLatency?.profile
            ? getRecommendedLowLatencyProfile(labelHint || '')
            : null;
        const targetProfile: WinAudioProfile =
          recLegacyProfile?.profile ?? effectiveProfile;
        const targetBuffer: AudioBufferSize =
          isLegacyUsb && effectiveBuffer === 0
            ? (recLegacyProfile?.bufferSamples ?? 256)
            : effectiveBuffer;
        const targetCustomMs: number | null =
          recLegacyProfile ? null : effectiveCustomMs;
        const latencyCfg = resolveAudioLatencyConfig(targetProfile, targetBuffer, targetCustomMs);
        const idealCh = effectiveSplit === 'MULTI_CH' ? 8 : effectiveSplit === 'STEREO_SPLIT' ? 2 : 1;
        const targetSr =
          isLegacyUsb && targetProfile === 'WASAPI_44K'
            ? 44100
            : audioEngine.ctx?.sampleRate || latencyCfg.sampleRate;
        const idealLatency =
          isLegacyUsb && effectiveBuffer === 0
            ? 256 / 44100
            : latencyCfg.idealInputLatencySec;

        let stream: MediaStream;
        if (opts?.preOpenedStream && opts.preOpenedStream.active) {
          stream = opts.preOpenedStream;
        } else {
          // Step 1: Open hardware MediaStream FIRST (with timeout) before touching AudioContext to prevent CoreAudio deadlocks
          const rawConstraints = buildRawMicConstraints({
            deviceId,
            exactDevice: true,
            channelCount: idealCh,
            sampleRate: targetSr,
            latencySec: targetBuffer > 0 || targetCustomMs ? idealLatency : undefined,
          });
          try {
            stream = await withMediaTimeout(
              navigator.mediaDevices.getUserMedia({ audio: rawConstraints }),
              6500,
              'getUserMedia-raw',
            );
          } catch {
            try {
              // Stage 2: relax sampleRate/channelCount/latency while keeping raw uncompressed mic path
              stream = await withMediaTimeout(
                navigator.mediaDevices.getUserMedia({
                  audio: {
                    ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                  },
                }),
                6000,
                'getUserMedia-relaxed',
              );
            } catch {
              // Stage 3: drop deviceId constraint, NEVER fall back to bare `audio: true` (prevents muffled browser DSP)
              stream = await withMediaTimeout(
                navigator.mediaDevices.getUserMedia({
                  audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                  },
                }),
                5500,
                'getUserMedia-raw-default',
              );
            }
          }
          openedStream = stream;
        }

        // Step 2: Lock AudioContext sampleRate & numeric buffer BEFORE creating/using DSP graph (Zero Resample)
        const trackSr = Number(stream.getAudioTracks()[0]?.getSettings?.().sampleRate) || 0;
        let lockProfile: WinAudioProfile = targetProfile;
        let lockBuffer: AudioBufferSize = targetBuffer;
        let lockCustomMs: number | null = targetCustomMs;
        if (isLegacyUsb && trackSr === 44100) {
          lockProfile = 'WASAPI_44K';
          lockBuffer = effectiveBuffer > 0 ? effectiveBuffer : 256;
          lockCustomMs = effectiveBuffer > 0 ? effectiveCustomMs : null;
        } else if (isLegacyUsb && trackSr === 48000 && targetProfile === 'WASAPI_44K') {
          lockProfile = 'ULTRA_LOW_LATENCY';
          lockBuffer = effectiveBuffer > 0 ? effectiveBuffer : 256;
          lockCustomMs = effectiveBuffer > 0 ? effectiveCustomMs : null;
        }
        const desiredSr =
          trackSr === 44100 || trackSr === 48000
            ? trackSr
            : resolveAudioLatencyConfig(lockProfile, lockBuffer, lockCustomMs).sampleRate;
        const shouldRecreateForRate =
          Boolean(audioEngine.ctx) &&
          Math.abs((audioEngine.ctx?.sampleRate || desiredSr) - desiredSr) > 200;

        let outputsToReconnect: { deviceId: string; bus: OutputBusTarget }[] = [];
        if (lockProfile !== winAudioProfile) setWinAudioProfile(lockProfile);
        if (lockBuffer !== audioBufferSamples && (isLegacyUsb || overrideLatency?.bufferSamples !== undefined)) {
          setAudioBufferSamples(lockBuffer);
        }
        if (isLegacyUsb && recLegacyProfile && customLatencyMs !== null) {
          setCustomLatencyMs(null);
        }

        if (shouldRecreateForRate) {
          const resetRes = await audioEngine.resetContextKeepingExternalStream(
            lockProfile,
            lockBuffer,
            lockCustomMs,
            stream,
          );
          outputsToReconnect = resetRes.activeOutputs;
          await new Promise((r) => setTimeout(r, 90));
        } else {
          audioEngine.setWinAudioProfile(lockProfile, lockBuffer, lockCustomMs);
        }

        // Yield one frame so browser finishes painting before building Web Audio DSP graph
        await new Promise((r) => setTimeout(r, 0));
        const ctx = ensureAudio();
        void audioEngine.resumeAudio();
        if (outputsToReconnect.length > 0) {
          for (const out of outputsToReconnect) {
            try {
              const outRes = await audioEngine.startOutputSink(out.deviceId, out.bus);
              if (!outRes.ok) {
                setMultiOutputRoutes((prev) =>
                  prev.map((r) => (r.deviceId === out.deviceId ? { ...r, enabled: false, error: outRes.error } : r)),
                );
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Lỗi kết nối lại Output';
              setMultiOutputRoutes((prev) =>
                prev.map((r) => (r.deviceId === out.deviceId ? { ...r, enabled: false, error: msg } : r)),
              );
            }
          }
        }

        const resolvedDeviceId =
          deviceId || stream.getAudioTracks()[0]?.getSettings?.().deviceId || `live-${chId}`;
        const routed = audioEngine.routeUsbInputStream(stream, {
          deviceId: resolvedDeviceId,
          label: labelHint || 'USB Soundcard',
          targetChId: chId,
          splitMode: effectiveSplit,
          onEnded: (endedId, endedLabel) => {
            setMultiInputRoutes((prev) =>
              upsertMultiInputRoute(prev, endedId, {
                label: endedLabel,
                chId,
                enabled: false,
              }),
            );
            setUsbAudioActive(audioEngine.micStreams.size > 0);
            setAudioTelemetry(audioEngine.getAudioTelemetry());
            pushPacketLog('RX', 'HOTPLUG', `Thiết bị Input đã ngắt kết nối: ${endedLabel}`);
            showToast(`Thiết bị "${endedLabel}" đã ngắt kết nối`);
          },
        });

        setUsbAudioActive(audioEngine.micStreams.size > 0);
        setUsbActiveLabel(labelHint || 'USB AUDIO');
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        setMultiInputRoutes((prev) =>
          upsertMultiInputRoute(prev, resolvedDeviceId, {
            label: labelHint || 'USB Soundcard',
            chId,
            enabled: true,
            channelCount: routed.channelCount,
            sampleRate: routed.sampleRate,
            splitMode: effectiveSplit,
          }),
        );
        const primaryRoutedCh = routed.routedChannels[0];
        let autoArmedFxNote = '';
        setChannels((prev) =>
          prev.map((c) => {
            if (!routed.routedChannels.includes(c.id)) return c;
            const nextSource =
              labelHint?.toLowerCase().includes('usb') || routed.channelCount >= 2 ? 'USB' : 'MIC';
            const fxSum =
              (c.sends?.[0] ?? c.fxSend ?? 0) +
              (c.sends?.[1] ?? 0) +
              (c.sends?.[2] ?? 0) +
              (c.sends?.[3] ?? 0);
            if (c.id === primaryRoutedCh && fxSum === 0) {
              const curRack = stateRef.current.fxRackState;
              const baseSends =
                Array.isArray(c.sends) && c.sends.length >= 8
                  ? [...c.sends]
                  : [0, 0, 0, 0, 45, 45, 50, 50];
              if (curRack.slots[1]?.power) baseSends[0] = 30;
              if (curRack.slots[2]?.power) baseSends[1] = 18;
              if (baseSends[0] > 0 || baseSends[1] > 0) {
                autoArmedFxNote = ` • FX1 ${baseSends[0]}% / FX2 ${baseSends[1]}%`;
              }
              return {
                ...c,
                inputSource: nextSource,
                fxSend: baseSends[0],
                sends: baseSends,
              };
            }
            return { ...c, inputSource: nextSource };
          }),
        );
        const chSpanLabel =
          routed.routedChannels.length > 1
            ? `CH${String(routed.routedChannels[0]).padStart(2, '0')}-CH${String(routed.routedChannels[routed.routedChannels.length - 1]).padStart(2, '0')}`
            : targetCh.code;
        const lockSmp = lockBuffer > 0 ? lockBuffer : Math.round((ctx.sampleRate * Math.max(2, routed.latencyMs)) / 1000);
        const lockMs = lockBuffer > 0 ? ((lockBuffer / ctx.sampleRate) * 1000).toFixed(1) : String(routed.latencyMs);
        pushPacketLog(
          'RX',
          isLegacyUsb ? 'USB-1.1' : 'WIN-USB',
          `Routed ${labelHint || 'USB Audio'} (${(routed.sampleRate / 1000).toFixed(1)}kHz • ${routed.channelCount}CH • ${lockSmp} smp / ~${lockMs}ms) -> ${chSpanLabel} [SR:${ctx.sampleRate}]${routed.sampleRateMismatch ? ' [MISMATCH]' : ' [ZERO-RESAMPLE]'}${autoArmedFxNote}`,
        );
        if (routed.sampleRateMismatch) {
          showToast(
            `Đã nối ${labelHint || 'USB Audio'} nhưng lệch tần số (${(routed.sampleRate / 1000).toFixed(1)}kHz ≠ ${(ctx.sampleRate / 1000).toFixed(1)}kHz) — hãy chỉnh công tắc mặt sau ${isLegacyUsb ? 'UA-25EX ' : ''}khớp nhau để hết rè nghẹt!`,
          );
        } else {
          showToast(
            `Đã khóa ${labelHint || 'USB Audio'}: ${(ctx.sampleRate / 1000).toFixed(1)}kHz • ${lockSmp} smp (~${lockMs}ms) • Zero Resample → ${chSpanLabel}${autoArmedFxNote}`,
          );
        }
        return {
          ok: routed.routedChannels.length > 0,
          routedChannels: routed.routedChannels,
          channelCount: routed.channelCount,
          sampleRate: routed.sampleRate,
        };
      } catch (err) {
        if (openedStream) {
          openedStream.getTracks().forEach((t) => {
            try { t.stop(); } catch { /* ignore */ }
          });
        }
        const isTimeout = err instanceof Error && err.message.startsWith('Timeout');
        showToast(
          isTimeout
            ? 'Soundcard phản hồi quá lâu (timeout) — kiểm tra cáp USB, quyền Micro macOS/Windows và thử lại'
            : 'Không thể mở USB Soundcard / Micro (kiểm tra quyền Micro, cáp USB & công tắc 44.1/48kHz mặt sau)',
        );
        return { ok: false, routedChannels: [], channelCount: 1, sampleRate: 48000 };
      } finally {
        lastAudioConnectAtRef.current = Date.now();
        if (ownsLock) {
          audioConnectLockRef.current = false;
          setAudioBusy(false);
        }
      }
    },
    [audioBufferSamples, channels, customLatencyMs, ensureAudio, pushPacketLog, selectedChId, selectedChannel, showToast, winAudioProfile, winSplitMode],
  );

  const handleApplyAudioLatencyNow = useCallback(
    async (
      overrideProfile?: WinAudioProfile,
      overrideBuffer?: AudioBufferSize,
      customNote?: string,
      overrideCustomMs?: number | null,
    ) => {
      if (audioConnectLockRef.current) {
        showToast('Đang áp dụng cấu hình âm thanh, vui lòng chờ...');
        return;
      }
      audioConnectLockRef.current = true;
      setAudioBusy(true);
      try {
        const nextProfile = overrideProfile ?? winAudioProfile;
        const nextBuffer = overrideBuffer ?? audioBufferSamples;
        const nextCustomMs =
          overrideCustomMs !== undefined ? overrideCustomMs : customLatencyMs;
        setWinAudioProfile(nextProfile);
        setAudioBufferSamples(nextBuffer);
        setCustomLatencyMs(nextCustomMs);
        const res = await audioEngine.forceRecreateContextForLatency(
          nextProfile,
          nextBuffer,
          nextCustomMs,
        );
        // Brief yield lets CoreAudio release USB handles cleanly after closing previous AudioContext
        await new Promise((r) => setTimeout(r, 120));
        const ctx = ensureAudio();
        await audioEngine.resumeAudio();

        // Reconnect active soundcard inputs with low-latency constraints matching new ctx.sampleRate
        const failedInputs: { deviceId: string; label: string; targetChId: number }[] = [];
        for (const inp of res.activeInputs) {
          const r = await routeDeviceStreamToChannel(
            inp.deviceId,
            inp.label,
            inp.targetChId,
            inp.splitMode,
            { profile: nextProfile, bufferSamples: nextBuffer, customLatencyMs: nextCustomMs },
            { skipLock: true },
          );
          if (!r.ok) failedInputs.push(inp);
        }
        if (failedInputs.length > 0) {
          setMultiInputRoutes((prev) =>
            failedInputs.reduce(
              (acc, f) => upsertMultiInputRoute(acc, f.deviceId, { label: f.label, chId: f.targetChId, enabled: false }),
              prev,
            ),
          );
        }
        // Reconnect active output sinks onto the freshly created AudioContext
        for (const out of res.activeOutputs) {
          try {
            const outRes = await audioEngine.startOutputSink(out.deviceId, out.bus);
            if (!outRes.ok) {
              setMultiOutputRoutes((prev) =>
                prev.map((r) => (r.deviceId === out.deviceId ? { ...r, enabled: false, error: outRes.error } : r)),
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Lỗi kết nối lại Output';
            setMultiOutputRoutes((prev) =>
              prev.map((r) => (r.deviceId === out.deviceId ? { ...r, enabled: false, error: msg } : r)),
            );
          }
        }

        const tel = audioEngine.getAudioTelemetry();
        setUsbAudioActive(audioEngine.micStreams.size > 0);
        setAudioTelemetry(tel);
        pushPacketLog(
          'RX',
          'LATENCY',
          `Restart DSP ${Math.round(ctx.sampleRate / 1000)}kHz · ${tel.baseLatencyMs}ms (~${tel.bufferFrames} smp) · IN:${res.activeInputs.length - failedInputs.length}/${res.activeInputs.length} OUT:${res.activeOutputs.length}`,
        );
        showToast(
          failedInputs.length > 0
            ? `Đã áp dụng ${Math.round(ctx.sampleRate / 1000)}kHz · ${tel.baseLatencyMs}ms (${failedInputs.length} ngõ vào cần nối lại)`
            : customNote
              ? `${customNote} → ${Math.round(ctx.sampleRate / 1000)}kHz · ${tel.baseLatencyMs}ms (~${tel.bufferFrames} smp)`
              : `Đã áp dụng giảm trễ: ${Math.round(ctx.sampleRate / 1000)}kHz · ${tel.baseLatencyMs}ms (~${tel.bufferFrames} smp)`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể khởi động lại DSP';
        showToast(`Lỗi áp dụng độ trễ: ${msg}`);
      } finally {
        lastAudioConnectAtRef.current = Date.now();
        audioConnectLockRef.current = false;
        setAudioBusy(false);
      }
    },
    [audioBufferSamples, customLatencyMs, ensureAudio, pushPacketLog, routeDeviceStreamToChannel, showToast, winAudioProfile],
  );

  const handleChangeWinAudioProfile = useCallback(
    (profile: WinAudioProfile) => {
      setWinAudioProfile(profile);
      setCustomLatencyMs(null);
      void audioEngine.resetContextForProfileIfIdle(profile, audioBufferSamples, null).then((r) => {
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        showToast(
          r.recreated
            ? `Audio Profile: ${resolveAudioLatencyConfig(profile, audioBufferSamples, null).label}`
            : r.pendingRestart
              ? `Đã chọn ${resolveAudioLatencyConfig(profile, audioBufferSamples, null).label} — bấm "↻ Áp dụng ngay"`
              : `Audio Profile: ${resolveAudioLatencyConfig(profile, audioBufferSamples, null).label}`,
        );
      });
    },
    [audioBufferSamples, showToast],
  );

  const handleChangeAudioBufferSamples = useCallback(
    (buf: AudioBufferSize) => {
      setAudioBufferSamples(buf);
      setCustomLatencyMs(null);
      void audioEngine.resetContextForProfileIfIdle(winAudioProfile, buf, null).then((r) => {
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        const lbl = buf === 0 ? 'Auto' : `${buf} mẫu`;
        showToast(
          r.recreated
            ? `Buffer: ${lbl} (${Math.round(r.sampleRate / 1000)}kHz sẵn sàng)`
            : r.pendingRestart
              ? `Đã chọn Buffer ${lbl} — bấm "↻ Áp dụng ngay"`
              : `Buffer: ${lbl}`,
        );
      });
    },
    [showToast, winAudioProfile],
  );

  const handleChangeCustomLatencyMs = useCallback(
    (ms: number | null) => {
      const normalized =
        typeof ms === 'number' && Number.isFinite(ms) && ms > 0
          ? Number(Math.max(0.5, Math.min(40.0, ms)).toFixed(1))
          : null;
      setCustomLatencyMs(normalized);
      void audioEngine.resetContextForProfileIfIdle(winAudioProfile, audioBufferSamples, normalized).then(() => {
        setAudioTelemetry(audioEngine.getAudioTelemetry());
      });
    },
    [audioBufferSamples, winAudioProfile],
  );

  const handleQuickLowLatency = useCallback(() => {
    const activeDevLabel =
      usbActiveLabel ||
      audioDevices.find((d) => d.deviceId === selectedAudioDeviceId)?.label ||
      audioDevices[0]?.label ||
      '';
    const rec = getRecommendedLowLatencyProfile(activeDevLabel);
    void handleApplyAudioLatencyNow(rec.profile, rec.bufferSamples, rec.reason, null);
  }, [audioDevices, handleApplyAudioLatencyNow, selectedAudioDeviceId, usbActiveLabel]);

  // Windows / macOS USB Soundcard Hotplug Auto-Detection
  const prevUsbSignatureRef = useRef<string>('');
  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onDeviceChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        // Ignore self-triggered devicechange storms during or immediately after connect/probe
        if (audioConnectLockRef.current || Date.now() - lastAudioConnectAtRef.current < 2500) {
          return;
        }
        void scanAudioDevices({ silent: true }).then((inputs) => {
          if (!inputs) return;
          const usbList = inputs;
          const sig = usbList.map((d) => `${d.deviceId}:${d.shortLabel}`).join('|');
          if (sig !== prevUsbSignatureRef.current) {
            prevUsbSignatureRef.current = sig;
            if (usbList.length > 0) {
              pushPacketLog('RX', 'HOTPLUG', `Soundcard phát hiện: ${usbList[0].shortLabel}`);
              showToast(`🔌 Phát hiện Soundcard: ${usbList[0].shortLabel}`);
              if (autoHotplug && usbAudioActive && !audioConnectLockRef.current) {
                const match =
                  usbList.find((d) => d.deviceId === selectedAudioDeviceId) ||
                  usbList.find((d) => usbActiveLabel && d.shortLabel === usbActiveLabel) ||
                  usbList[0];
                if (match && !audioEngine.splitInputRoutes.has(match.deviceId)) {
                  setSelectedAudioDeviceId(match.deviceId);
                  void routeDeviceStreamToChannel(match.deviceId, match.shortLabel);
                }
              }
            } else {
              pushPacketLog('RX', 'HOTPLUG', 'Soundcard đã được rút ra');
              showToast('🔌 Soundcard đã ngắt kết nối');
            }
          }
        });
      }, 650);
    };
    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      if (timer) clearTimeout(timer);
      navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [autoHotplug, pushPacketLog, routeDeviceStreamToChannel, scanAudioDevices, selectedAudioDeviceId, showToast, usbActiveLabel, usbAudioActive]);

  // Automatic Cross-Platform Microphone Permission & Low-Spec Detection on Launch (Win / Mac / Web)
  useEffect(() => {
    let cancelled = false;
    const bootstrapSystem = async () => {
      // 1. Electron desktop: query hardware profile & auto-enable ECO if low-spec (when user hasn't explicitly chosen)
      if (window.htnproxDesktop?.getSystemInfo) {
        try {
          const info = await window.htnproxDesktop.getSystemInfo();
          if (!cancelled && info?.isLowSpec && localStorage.getItem(ECO_KEY) === null) {
            setEcoCpuMode(true);
            pushPacketLog('RX', 'ECO', `Tự động tối ưu ECO CPU (${info.cpuCores ?? '?'} nhân / ${info.totalMemGb ?? '?'}GB RAM)`);
          }
        } catch {
          // ignore
        }
      }

      // 2. Request OS-level mic permission automatically (macOS TCC / Windows Media Session)
      if (window.htnproxDesktop?.requestMicPermission) {
        try {
          const perm = await window.htnproxDesktop.requestMicPermission();
          if (!cancelled && perm?.granted) {
            pushPacketLog('RX', 'MIC', `Đã nhận quyền Micro tự động (${perm.platform})`);
            void scanAudioDevices({ silent: true });
            return;
          }
        } catch {
          // fall through to browser permission check
        }
      }

      // 3. Browser / Electron Web Audio silent mic permission check + probe
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (status.state === 'granted' && !cancelled) {
            void scanAudioDevices({ silent: true });
            return;
          }
        }
        if (navigator.mediaDevices?.getUserMedia && !cancelled && !audioConnectLockRef.current) {
          const probe = await withMediaTimeout(
            navigator.mediaDevices.getUserMedia({ audio: buildRawMicConstraints() }),
            4500,
            'bootstrap-probe',
          );
          probe.getTracks().forEach((t) => t.stop());
          if (!cancelled) {
            await new Promise((r) => setTimeout(r, 120));
            void scanAudioDevices({ silent: true });
          }
        }
      } catch {
        if (!cancelled) {
          void scanAudioDevices({ silent: true });
        }
      }
    };
    const timer = setTimeout(() => void bootstrapSystem(), 550);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pushPacketLog, scanAudioDevices]);

  const handleToggleMultiInput = useCallback(
    async (deviceId: string, label: string, chId: number, enabled: boolean) => {
      if (!deviceId) return;
      if (!enabled) {
        audioEngine.stopInputDeviceByDeviceId(deviceId);
        setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: false }));
        setUsbAudioActive(audioEngine.micStreams.size > 0);
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-IN', `Ngắt Input ${label}`);
        return;
      }
      if (audioConnectLockRef.current) {
        showToast('Đang kết nối soundcard khác, vui lòng chờ...');
        return;
      }
      const res = await routeDeviceStreamToChannel(deviceId, label, chId);
      if (!res.ok) {
        setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: false }));
      } else {
        setMultiInputRoutes((prev) =>
          upsertMultiInputRoute(prev, deviceId, {
            label,
            chId,
            enabled: true,
            channelCount: res.channelCount,
            sampleRate: res.sampleRate,
            splitMode: winSplitMode,
          }),
        );
      }
    },
    [pushPacketLog, routeDeviceStreamToChannel, showToast, winSplitMode],
  );

  const handleChangeMultiInputChannel = useCallback(
    async (deviceId: string, label: string, chId: number) => {
      if (!deviceId) return;
      const existing = multiInputRoutes.find((r) => r.deviceId === deviceId);
      const isEnabled = Boolean(existing?.enabled);
      if (!isEnabled) {
        setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: false }));
        return;
      }
      if (audioConnectLockRef.current) {
        showToast('Đang xử lý kết nối soundcard, vui lòng chờ...');
        return;
      }
      audioEngine.stopInputDeviceByDeviceId(deviceId);
      await new Promise((r) => setTimeout(r, 120));
      const res = await routeDeviceStreamToChannel(deviceId, label, chId);
      setMultiInputRoutes((prev) =>
        upsertMultiInputRoute(prev, deviceId, {
          label,
          chId,
          enabled: res.ok,
          channelCount: res.ok ? res.channelCount : existing?.channelCount,
          sampleRate: res.ok ? res.sampleRate : existing?.sampleRate,
          splitMode: winSplitMode,
        }),
      );
    },
    [multiInputRoutes, routeDeviceStreamToChannel, showToast, winSplitMode],
  );

  // Silent initial audio device scan on startup (populates device list if permission already granted)
  useEffect(() => {
    void scanAudioDevices({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleMultiOutput = useCallback(
    async (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => {
      if (!deviceId) return;
      if (!enabled) {
        audioEngine.stopOutputSink(deviceId);
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: false, error: undefined }),
        );
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-OUT', `Ngắt Output ${label}`);
        return;
      }
      try {
        ensureAudio();
        const res = await audioEngine.startOutputSink(deviceId, bus);
        if (res.ok && res.sinkSupported && bus === 'MAIN_LR' && deviceId !== 'default') {
          setMuteDefaultOut(true);
          audioEngine.setMuteDefaultDestination(true);
        }
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, {
            label,
            bus,
            enabled: res.ok,
            sinkSupported: res.sinkSupported,
            error: res.error,
          }),
        );
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-OUT', `Routed ${bus} -> ${label}${res.error ? ` (${res.error})` : ''}`);
        if (!res.sinkSupported && deviceId !== 'default') {
          showToast(res.error || `Trình duyệt chưa cho phép setSinkId tới "${label}" — giữ phát qua loa mặc định (tránh dội tiếng)`);
        } else if (res.ok) {
          showToast(`Đã xuất ${bus} ra ${label}`);
        } else {
          showToast(res.error || `Không thể mở ngõ ra ${label}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi kết nối Output';
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: false, error: msg }),
        );
        showToast(`Lỗi xuất ${label}: ${msg}`);
      }
    },
    [ensureAudio, pushPacketLog, showToast],
  );

  const handleChangeMultiOutputBus = useCallback(
    async (deviceId: string, label: string, bus: OutputBusTarget) => {
      if (!deviceId) return;
      const existing = multiOutputRoutes.find((r) => r.deviceId === deviceId);
      const isEnabled = Boolean(existing?.enabled);
      if (!isEnabled) {
        setMultiOutputRoutes((prev) => upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: false }));
        return;
      }
      try {
        ensureAudio();
        const res = await audioEngine.startOutputSink(deviceId, bus);
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, {
            label,
            bus,
            enabled: res.ok,
            sinkSupported: res.sinkSupported,
            error: res.error,
          }),
        );
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-OUT', `Chuyển Output ${label} -> ${bus}${res.error ? ` (${res.error})` : ''}`);
        if (!res.sinkSupported && deviceId !== 'default') {
          showToast(res.error || `Trình duyệt chưa hỗ trợ chuyển cổng ${label}`);
        } else if (res.ok) {
          showToast(`Đã chuyển ${label} sang ${bus}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi đổi bus Output';
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: false, error: msg }),
        );
        showToast(`Lỗi đổi bus ${label}: ${msg}`);
      }
    },
    [ensureAudio, multiOutputRoutes, pushPacketLog, showToast],
  );

  const handleAutoConnectSoundcardPair = useCallback(async () => {
    if (audioConnectLockRef.current) {
      showToast('Đang xử lý kết nối soundcard, vui lòng chờ...');
      return;
    }
    audioConnectLockRef.current = true;
    setAudioBusy(true);
    let probeStream: MediaStream | null = null;
    try {
      let inputs = audioDevices;
      let outputs = outputDevices;
      if (inputs.length === 0 && navigator.mediaDevices?.getUserMedia) {
        try {
          probeStream = await withMediaTimeout(
            navigator.mediaDevices.getUserMedia({ audio: buildRawMicConstraints() }),
            6500,
            'autoconnect-probe',
          );
        } catch {
          probeStream = null;
        }
      }
      if (inputs.length === 0 || outputs.length === 0) {
        const scanned = await scanAudioDevices({ silent: true });
        if (scanned) inputs = scanned;
        if (navigator.mediaDevices?.enumerateDevices) {
          try {
            const all = await withMediaTimeout(
              navigator.mediaDevices.enumerateDevices(),
              4000,
              'autoconnect-enumerate',
            );
            const seenOut = new Set<string>();
            outputs = all
              .filter((d) => d.kind === 'audiooutput' && isConnectedHardwareSoundcard(d))
              .filter((d) => {
                if (!d.deviceId || seenOut.has(d.deviceId)) return false;
                seenOut.add(d.deviceId);
                return true;
              })
              .map((d) => {
                const rawLabel = d.label;
                return {
                  deviceId: d.deviceId,
                  groupId: d.groupId,
                  label: rawLabel,
                  shortLabel: rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim() || rawLabel,
                  usbVidPid: extractUsbVidPid(rawLabel),
                  isDefault: false,
                };
              });
          } catch {
            // ignore
          }
        }
      }

      const bestIn = inputs[0];
      const targetCh = selectedChId <= 32 ? selectedChId : 1;

      if (!bestIn && outputs.length === 0) {
        showToast('Chưa phát hiện Soundcard đang cắm — hãy cắm Soundcard và cấp quyền Audio');
        return;
      }

      if (bestIn) {
        setSelectedAudioDeviceId(bestIn.deviceId);
        // Reuse probe stream directly if it already opened the target device (avoids close+reopen CoreAudio freeze!)
        const probeDevId = probeStream?.getAudioTracks()[0]?.getSettings?.().deviceId;
        const canReuseProbe = Boolean(
          probeStream && probeStream.active && (probeDevId === bestIn.deviceId || inputs.length === 1),
        );
        let reusable: MediaStream | undefined;
        if (canReuseProbe && probeStream) {
          reusable = probeStream;
          probeStream = null;
        } else if (probeStream) {
          probeStream.getTracks().forEach((t) => t.stop());
          probeStream = null;
          await new Promise((r) => setTimeout(r, 180));
        }

        setMultiInputRoutes((prev) =>
          upsertMultiInputRoute(prev, bestIn.deviceId, { label: bestIn.shortLabel, chId: targetCh, enabled: true }),
        );
        const res = await routeDeviceStreamToChannel(
          bestIn.deviceId,
          bestIn.shortLabel,
          targetCh,
          undefined,
          undefined,
          { preOpenedStream: reusable, skipLock: true },
        );
        if (!res.ok) {
          setMultiInputRoutes((prev) =>
            upsertMultiInputRoute(prev, bestIn.deviceId, { label: bestIn.shortLabel, chId: targetCh, enabled: false }),
          );
        } else {
          setMultiInputRoutes((prev) =>
            upsertMultiInputRoute(prev, bestIn.deviceId, {
              label: bestIn.shortLabel,
              chId: targetCh,
              enabled: true,
              channelCount: res.channelCount,
              sampleRate: res.sampleRate,
              splitMode: winSplitMode,
            }),
          );
        }
      }

      const bestOut =
        (bestIn?.groupId && outputs.find((o) => o.groupId && o.groupId === bestIn.groupId)) ||
        outputs[0];

      if (bestOut) {
        await handleToggleMultiOutput(bestOut.deviceId, bestOut.shortLabel, 'MAIN_LR', true);
      }
    } finally {
      if (probeStream) {
        probeStream.getTracks().forEach((t) => {
          try { t.stop(); } catch { /* ignore */ }
        });
      }
      lastAudioConnectAtRef.current = Date.now();
      audioConnectLockRef.current = false;
      setAudioBusy(false);
    }
  }, [
    audioDevices,
    outputDevices,
    scanAudioDevices,
    selectedChId,
    showToast,
    routeDeviceStreamToChannel,
    winSplitMode,
    handleToggleMultiOutput,
  ]);

  const handleDisconnectAllSoundcards = useCallback(() => {
    multiInputRoutes.forEach((r) => {
      if (r.enabled) audioEngine.stopInputDeviceByDeviceId(r.deviceId);
    });
    for (const devId of Array.from(audioEngine.splitInputRoutes.keys())) {
      audioEngine.stopInputDeviceByDeviceId(devId);
    }
    for (const chId of Array.from(audioEngine.micStreams.keys())) {
      audioEngine.stopInputOnChannel(chId);
    }
    multiOutputRoutes.forEach((r) => {
      if (r.enabled) audioEngine.stopOutputSink(r.deviceId);
    });
    for (const devId of Array.from(audioEngine.outputSinks.keys())) {
      audioEngine.stopOutputSink(devId);
    }
    setMultiInputRoutes((prev) => prev.map((r) => ({ ...r, enabled: false })));
    setMultiOutputRoutes((prev) => prev.map((r) => ({ ...r, enabled: false })));
    setMuteDefaultOut(false);
    audioEngine.setMuteDefaultDestination(false);
    setUsbAudioActive(false);
    setUsbActiveLabel('');
    setAudioTelemetry(audioEngine.getAudioTelemetry());
    pushPacketLog('TX', 'AUDIO-IO', 'Đã ngắt toàn bộ kết nối Soundcard Input & Output');
    showToast('Đã ngắt toàn bộ Soundcard Input & Output');
  }, [multiInputRoutes, multiOutputRoutes, pushPacketLog, showToast]);

  const handleUseBuiltInMic = useCallback(async () => {
    try {
      const navSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (navSession) navSession.type = 'play-and-record';
    } catch {
      // ignore unsupported browsers
    }
    setSelectedChId(1);
    setChannels((prev) =>
      prev.map((c) =>
        c.id === 1
          ? {
              ...c,
              ...buildRawMicCleanPatch(c),
              mute: false,
              solo: false,
              fader: Math.max(c.fader, 82),
            }
          : c,
      ),
    );
    setRoomEqActive(false);
    setAutoDucking(false);
    audioEngine.setDuganConfig({ enabled: false });
    const res = await routeDeviceStreamToChannel(undefined, 'Micro máy (Built-in)', 1, 'MONO');
    if (res.ok) {
      const t = audioEngine.getAudioTelemetry();
      showToast(`Đã bật Micro máy (CH01 mộc sạch) · ${Math.round(res.sampleRate / 1000)}kHz · ${t.baseLatencyMs}ms`);
    }
  }, [routeDeviceStreamToChannel, showToast]);

  const handleResetConsole = useCallback(() => {
    for (const chId of Array.from(audioEngine.fileSources.keys())) {
      audioEngine.stopFileOnChannel(chId);
    }
    setActiveFilesByCh({});
    setAutoDucking(false);
    setAutoFbeActive(false);
    setChannels(createInitialChannels());
    setGeqState(createInitialGeqState());
    setXtecState(createInitialXtecState());
    setFxRackState(createInitialFxRackState());
    setMatrixMr32State(createInitialMatrixMr32State());
    setDriveRackState(createInitialDriveRackState());
    setProQBands(createInitialProQBands());
    setRoomEqActive(false);
    setMuteGroups([false, false, false, false, false, false]);
    setGlobalParams({ monLevel: 80, talkLevel: 55 });
    setConsoleUndoStack([]);
    setConsoleRedoStack([]);
    setSelectedChId(1);
    showToast('Đã khôi phục toàn bộ Console về cài đặt mặc định');
  }, [showToast]);

  const handleApplyStripPreset = useCallback(
    (presetId: ChannelStripPresetId) => {
      const patch = buildChannelStripPresetPatch(presetId);
      updateChannelWithLink(selectedChId, () => patch);
      showToast(`Đã nạp Preset Soundcheck (${presetId.toUpperCase()}) cho ${selectedChannel.code}`);
    },
    [selectedChId, selectedChannel.code, showToast, updateChannelWithLink],
  );

  const handleResetSelectedUnity = useCallback(() => {
    updateChannelWithLink(selectedChId, () => ({ fader: 82 }));
    showToast(`Đã đưa fader ${selectedChannel.code} về 0.0 dB (Unity)`);
  }, [selectedChId, selectedChannel.code, showToast, updateChannelWithLink]);

  const handleSetRawMicSelected = useCallback(() => {
    ensureAudio();
    updateChannelWithLink(selectedChId, (c) => buildRawMicCleanPatch(c));
    setRoomEqActive(false);
    setAutoDucking(false);
    audioEngine.setDuganConfig({ enabled: false });
    showToast(`Đã bật Micro Mộc sạch 100% cho ${selectedChannel.code} (bỏ qua EQ/Comp/Gate/FX)`);
  }, [ensureAudio, selectedChId, selectedChannel.code, showToast, updateChannelWithLink]);

  const handleToggleAutoDucking = useCallback(() => {
    setAutoDucking((prev) => {
      const next = !prev;
      showToast(
        next
          ? 'Đã bật Auto-Ducking MC/Vocal (tự động giảm nhạc nền -10dB khi có tiếng mic)'
          : 'Đã tắt Auto-Ducking',
      );
      return next;
    });
  }, [showToast]);

  const requireLicense = useCallback(
    (featureLabel: string): boolean => {
      if (stateRef.current.licenseState.activated) return true;
      setActiveModal('license');
      showToast(`Chức năng ${featureLabel} đang khóa — hãy nhập Key Offline để mở khóa`);
      return false;
    },
    [showToast],
  );

  const handleFbeScanChannel = useCallback(
    (chId: number, explicitSource?: 'fbe' | 'vocal') => {
      if (!requireLicense('Auto FBE')) return;
      ensureAudio();
      recordUndoSnapshot();
      const s = stateRef.current;
      const source = explicitSource ?? (s.fbeSubTab === 'vocal' ? 'vocal' : 'fbe');
      const livePeak =
        audioEngine.detectFeedbackPeak(chId, {
          sensitivity: s.fbeSensitivity,
          vocalProtect: source === 'vocal',
          preferPostEq: true,
        }) ||
        audioEngine.findStrongestRtaResonance(chId, { vocalProtect: source === 'vocal' });
      const fallbackFreqs = [880, 1450, 2380, 3150, 4600, 6200];

      let toastText = `Đã quét & hạ tần số hú trên kênh ${chId} thẳng vào EQ/RTA`;
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== chId) return c;
          const used = c.fbeNotches.length;
          const freq = livePeak?.freqHz ?? fallbackFreqs[used % fallbackFreqs.length];
          const cutDb = livePeak?.recommendedCutDb ?? (source === 'vocal' ? -6.5 : -8.5);
          const patch = applyFeedbackCutToChannel(c, freq, cutDb, CH_15_EQ_FREQS, {
            peakDb: livePeak?.db,
            source,
          });
          const bandIdx = livePeak?.band15Idx ?? 8;
          const bandHz = CH_15_EQ_FREQS[bandIdx] || freq;
          toastText = `${c.code}: ${source === 'vocal' ? 'Trợ lý Vocal' : 'Auto FBE'} cắt ${formatHzCompact(freq)}Hz → Hạ EQ/RTA ${formatHzCompact(bandHz)}Hz (${cutDb.toFixed(1)} dB)`;
          return { ...c, ...patch };
        }),
      );
      setLastFbeEvent(toastText);
      showToast(toastText);
    },
    [ensureAudio, recordUndoSnapshot, requireLicense, showToast],
  );

  const handleToggleChannelFbe = useCallback(
    (chId: number) => {
      if (!requireLicense('Auto FBE')) return;
      ensureAudio();
      const target = stateRef.current.channels.find((c) => c.id === chId);
      const nextVal = !target?.fbeActive;
      setChannels((prev) => {
        const nextList = prev.map((c) =>
          c.id === chId ? { ...c, fbeActive: nextVal, eqOn: nextVal ? true : c.eqOn } : c,
        );
        const anyFbe = nextList.some((x) => Boolean(x.fbeActive || x.vocalAssistActive));
        setAutoFbeActive(anyFbe);
        return nextList;
      });
      if (target) {
        showToast(
          nextVal
            ? `Đã bật Auto FBE chống hú trực tiếp cho ${target.code} (tự hạ vào EQ/RTA)`
            : `Đã dừng Auto FBE cho ${target.code}`,
        );
      }
    },
    [ensureAudio, requireLicense, showToast],
  );

  const handleToggleChannelVocalAssist = useCallback(
    (chId: number) => {
      if (!requireLicense('Auto FBE')) return;
      ensureAudio();
      const target = stateRef.current.channels.find((c) => c.id === chId);
      const nextVal = !target?.vocalAssistActive;
      setChannels((prev) => {
        const nextList = prev.map((c) =>
          c.id === chId
            ? {
                ...c,
                vocalAssistActive: nextVal,
                eqOn: nextVal ? true : c.eqOn,
                hpfOn: nextVal ? true : c.hpfOn,
                hpfFreq: nextVal ? Math.max(85, c.hpfFreq || 95) : c.hpfFreq,
              }
            : c,
        );
        const anyActive = nextList.some((x) => Boolean(x.fbeActive || x.vocalAssistActive));
        setAutoFbeActive(anyActive);
        return nextList;
      });
      if (target) {
        showToast(
          nextVal
            ? `Đã bật Trợ lý giọng hát cho ${target.code} (tự bắt hú & hạ vào EQ/RTA)`
            : `Đã dừng Trợ lý giọng hát cho ${target.code}`,
        );
      }
    },
    [ensureAudio, requireLicense, showToast],
  );

  const handleApplyHeaterPreset = useCallback(
    (presetKey: (typeof HEATER_PRESETS_ORDER)[number]) => {
      setHeaterUndoMap((prev) => ({
        ...prev,
        [selectedChId]: [...(prev[selectedChId] || []).slice(-15), selectedChannel.heater],
      }));
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== selectedChId) return c;
          const hd = { ...c.heater, stages: { ...c.heater.stages } };
          if (presetKey === 'kickPunch') {
            hd.toneLow = 3.5; hd.toneMid = -2.0; hd.compPct = 55; hd.satDrive = 11.2; hd.trIntensity = 88;
          } else if (presetKey === 'snareCrack') {
            hd.toneMid = 2.5; hd.toneHi = 3.0; hd.compModel = 'FET 76'; hd.compPct = 62; hd.trIntensity = 92;
          } else if (presetKey === 'vocalAir') {
            hd.toneHi = 4.0; hd.deEss = 3.2; hd.compModel = 'Opto 2A'; hd.compPct = 44; hd.satDrive = 7.4;
          } else if (presetKey === 'bassGrowl') {
            hd.toneLow = 4.2; hd.satPreamp = 'PRE 08'; hd.satDrive = 14.5; hd.compPct = 52;
          } else if (presetKey === 'acousticShine') {
            hd.toneLow = -1.5; hd.toneHi = 3.8; hd.satDrive = 5.5; hd.trIntensity = 65;
          } else if (presetKey === 'flatReset') {
            hd.toneLow = 0; hd.toneMid = 0; hd.toneHi = 0; hd.satDrive = 0; hd.compPct = 20; hd.deEss = 0;
          }
          return { ...c, heater: hd };
        }),
      );
      showToast(`Đã nạp Heater preset: ${presetKey}`);
    },
    [selectedChId, selectedChannel.heater, showToast],
  );

  const handleApplyGeqPreset = useCallback(
    (preset: 'flat' | 'vocal' | 'bolero' | 'edm' | 'antifb') => {
      if (!requireLicense('EQ/RTA')) return;
      setGeqState((prev) => {
        const next = new Array(31).fill(0);
        if (preset === 'vocal') {
          next[5] = -3; next[9] = -2.5; next[14] = -1.5; next[21] = 2.5; next[26] = 3.5; next[28] = 3.0;
        } else if (preset === 'bolero') {
          next[3] = 2.0; next[6] = 1.5; next[13] = -1.5; next[22] = 2.0; next[27] = 3.5;
        } else if (preset === 'edm') {
          next[2] = 3.5; next[4] = 3.0; next[12] = -2.0; next[25] = 2.5; next[28] = 3.5;
        } else if (preset === 'antifb') {
          next[16] = -4.5; next[20] = -5.0; next[23] = -4.0; next[26] = -3.5;
        }
        return prev.abSlot === 'B' ? { ...prev, bandsB: next } : { ...prev, bandsA: next };
      });
      showToast(`GEQ Preset: ${preset.toUpperCase()}`);
    },
    [requireLicense, showToast],
  );

  const handleSelectVocalPreset = useCallback((preset: 'pop' | 'bolero' | 'live') => {
    if (!requireLicense('Effects')) return;
    setFxRackState((prev) => ({
      ...prev,
      vocalPreset: preset,
      vocalStages: prev.vocalStages.map((s) => {
        if (preset === 'bolero' && s.id === 9) return { ...s, detail: '3.1s Lush Hall Decay' };
        if (preset === 'live' && s.id === 8) return { ...s, detail: 'Aggressive Anti-FB Hold' };
        if (preset === 'pop' && s.id === 9) return { ...s, detail: '2.2s Decay Pre-Dly 28ms' };
        return s;
      }),
    }));
  }, [requireLicense]);

  const handleApplyVocalChain = useCallback(
    (chId: number) => {
      if (!requireLicense('Effects')) return;
      updateChannelWithLink(chId, (c) =>
        buildVocalChainPatch(c, fxRackState.vocalPreset, fxRackState.vocalStages),
      );
      showToast(`Đã áp dụng Chuỗi Vocal 11 tầng (${fxRackState.vocalPreset.toUpperCase()})`);
    },
    [fxRackState, requireLicense, updateChannelWithLink, showToast],
  );

  const handleToggleWavRecord = useCallback(() => {
    ensureAudio();
    if (!audioEngine.isRecordingWav) {
      if (audioEngine.startWavRecording()) {
        setIsRecordingWav(true);
        showToast('Đang thu âm Stereo WAV 24-bit Master...');
      }
    } else {
      const blob = audioEngine.stopAndExportWav();
      setIsRecordingWav(false);
      if (blob) {
        const filename = `HTNproX_Master_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.wav`;
        const saveNative = window.htnproxDesktop?.saveFile;
        if (saveNative) {
          void blob.arrayBuffer().then(async (buf) => {
            const bytes = new Uint8Array(buf);
            let bin = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            const res = await saveNative({
              defaultName: filename,
              contentBase64: btoa(bin),
              filters: [{ name: 'WAV Audio', extensions: ['wav'] }],
            });
            if (res.ok) {
              showToast(`Đã lưu WAV: ${res.filePath || filename}`);
            } else if (!res.canceled) {
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = filename;
              a.click();
              URL.revokeObjectURL(url);
              showToast('Đã xuất file Stereo .WAV thành công');
            }
          });
        } else {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
          showToast('Đã xuất file Stereo .WAV thành công');
        }
      }
    }
  }, [ensureAudio, showToast]);

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) sum += recent[i] - recent[i - 1];
      const nextBpm = Math.max(55, Math.min(200, Math.round(60000 / (sum / (recent.length - 1)))));
      setBpm(nextBpm);
      let activeMult = 0.75;
      setFxRackState((prev) => {
        const nextSlots = { ...prev.slots };
        ([1, 2, 3, 4, 5, 6, 7, 8] as const).forEach((id) => {
          const sl = nextSlots[id];
          if (sl?.echo?.bpmSync) {
            const div = sl.echo.bpmDivision ?? '1/8d';
            const syncedMs = computeDelayMsFromBpm(nextBpm, div);
            if (prev.activeSlot === id || activeMult === 0.75) {
              activeMult = getBpmDivisionMultiplier(div);
            }
            nextSlots[id] = {
              ...sl,
              echo: { ...sl.echo, delayMs: syncedMs },
              p1: Math.round(Math.min(100, (syncedMs / 500) * 100)),
            };
          }
        });
        return { ...prev, slots: nextSlots };
      });
      audioEngine.updateDelayTime(nextBpm, activeMult);
      showToast(`Tap Tempo: ${nextBpm} BPM`);
    }
  }, [showToast]);

  const triggerTextDownload = (filename: string, content: string, mime = 'text/plain') => {
    const saveNative = window.htnproxDesktop?.saveFile;
    if (saveNative) {
      const ext = filename.split('.').pop() || 'txt';
      void saveNative({
        defaultName: filename,
        textContent: content,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      }).then((res) => {
        if (res.ok) {
          showToast(`Đã lưu: ${res.filePath || filename}`);
        } else if (!res.canceled) {
          const blob = new Blob([content], { type: mime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
        }
      });
      return;
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const fKeyPages: LcdPageId[] = [
      'METERS',
      'SETUP',
      'LIBRARY',
      'EFFECTS',
      'AUTOFBE',
      'MATRIX',
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (e.key === 'Escape') {
        if (activeModal) {
          setActiveModal(null);
          return;
        }
        if (lcdExpanded) {
          setLcdExpanded(false);
          return;
        }
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (/^F[1-9]$/.test(e.key)) {
        const idx = Number(e.key.slice(1)) - 1;
        if (fKeyPages[idx]) {
          e.preventDefault();
          setActiveLcdPage(fKeyPages[idx]);
          return;
        }
      }
      const role = el?.getAttribute('role');
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && role !== 'slider') {
        e.preventDefault();
        setSelectedChId((cur) => {
          if (cur > 32) return 1;
          return e.key === 'ArrowRight' ? (cur >= 32 ? 1 : cur + 1) : cur <= 1 ? 32 : cur - 1;
        });
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-8]$/.test(e.key)) {
        e.preventDefault();
        handleLoadScene(Number(e.key));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedoConsole();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndoConsole();
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey && role !== 'slider') {
        e.preventDefault();
        updateChannelWithLink(selectedChId, (c) => ({
          fader: clampFineFaderStep(c.fader, e.key === 'ArrowUp' ? 2.5 : -2.5, true),
        }));
      } else if (e.key === ' ' && tag !== 'BUTTON' && role !== 'slider' && role !== 'button') {
        e.preventDefault();
        handleTapTempo();
      } else if (e.key === 'm' || e.key === 'M') {
        updateChannelWithLink(selectedChId, (c) => ({ mute: !c.mute }));
      } else if (e.key === 's' && !e.ctrlKey && !e.metaKey) {
        updateChannelWithLink(selectedChId, (c) => ({ solo: !c.solo }));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveCurrentScene();
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleToggleWavRecord();
      } else if (e.key === 'f' || e.key === 'F') {
        if (!requireLicense('Auto FBE')) return;
        setAutoFbeActive((v) => !v);
      } else if (e.key === '?') {
        e.preventDefault();
        setActiveModal((cur) => (cur === 'shortcuts' ? null : 'shortcuts'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, lcdExpanded, handleSaveCurrentScene, handleLoadScene, handleToggleWavRecord, handleUndoConsole, handleRedoConsole, handleTapTempo, requireLicense, selectedChId, updateChannelWithLink]);

  const refreshRemoteInfo = useCallback(async () => {
    try {
      const resp = await fetch('/api/remote/state');
      if (!resp.ok) throw new Error('Máy chủ chưa sẵn sàng');
      const data = (await resp.json()) as {
        ok?: boolean;
        clients?: number;
        localInterfaces?: LocalNetInterface[];
      };
      if (Array.isArray(data.localInterfaces)) setRemoteInterfaces(data.localInterfaces);
      if (typeof data.clients === 'number') setRemoteClientCount(data.clients);
      setRemoteErrorText(null);
    } catch {
      setRemoteErrorText('Không kết nối được API đồng bộ Wi-Fi trên máy chủ nội bộ (chỉ hoạt động khi chạy qua server/Desktop).');
    }
  }, []);

  // Connect EventSource stream when LAN remote sync is enabled
  useEffect(() => {
    if (!remoteSyncEnabled) {
      setRemoteSyncStatus('off');
      return;
    }
    setRemoteSyncStatus('connecting');
    void refreshRemoteInfo();

    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/remote/stream');
    } catch {
      setRemoteSyncStatus('error');
      setRemoteErrorText('Trình duyệt không hỗ trợ EventSource.');
      return;
    }

    const applyIncoming = (payload: Record<string, unknown>) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.originId === remoteClientIdRef.current) return;

      skipNextRemotePushRef.current = true;
      const incomingChannels = Array.isArray(payload.channels)
        ? (payload.channels as Array<{ id: number; fader?: number; mute?: boolean; solo?: boolean; pan?: number }>)
        : null;
      if (incomingChannels && incomingChannels.length > 0) {
        const patchMap = new Map(incomingChannels.map((item) => [item.id, item]));
        setChannels((prev) =>
          prev.map((ch) => {
            const p = patchMap.get(ch.id);
            if (!p) return ch;
            return {
              ...ch,
              fader: typeof p.fader === 'number' ? Math.max(0, Math.min(100, p.fader)) : ch.fader,
              mute: typeof p.mute === 'boolean' ? p.mute : ch.mute,
              solo: typeof p.solo === 'boolean' ? p.solo : ch.solo,
              pan: typeof p.pan === 'number' ? Math.max(-50, Math.min(50, p.pan)) : ch.pan,
            };
          }),
        );
      }
      if (payload.driveRack && typeof payload.driveRack === 'object') {
        setDriveRackState(hydrateDriveRackState(payload.driveRack as Partial<DriveRackState>));
      }
      if (typeof payload.sceneSlot === 'number' && payload.sceneSlot >= 1 && payload.sceneSlot <= 8) {
        setCurrentSceneSlot(payload.sceneSlot);
      }
      if (typeof payload.appTheme === 'string') {
        setAppTheme(normalizeAppThemeId(payload.appTheme));
      }
      setRemoteLastSyncAt(new Date().toLocaleTimeString('vi-VN'));
    };

    es.onopen = () => {
      setRemoteSyncStatus('live');
      setRemoteErrorText(null);
      void refreshRemoteInfo();
    };

    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as {
          type?: string;
          clients?: number;
          state?: Record<string, unknown>;
          patch?: Record<string, unknown>;
        };
        if (typeof msg.clients === 'number') setRemoteClientCount(msg.clients);
        if (msg.type === 'snapshot' && msg.state) {
          if (remoteSyncRole === 'remote') applyIncoming(msg.state);
        } else if (msg.type === 'patch' && msg.patch) {
          applyIncoming(msg.patch);
        }
      } catch {
        // ignore malformed frame
      }
    };

    es.onerror = () => {
      setRemoteSyncStatus('error');
      setRemoteErrorText('Mất kết nối tạm thời tới luồng Wi-Fi — đang tự thử kết nối lại.');
    };

    return () => {
      es?.close();
    };
  }, [remoteSyncEnabled, remoteSyncRole, refreshRemoteInfo]);

  // Throttled broadcast of mixer state changes to connected LAN/Wi-Fi peers
  useEffect(() => {
    if (!remoteSyncEnabled) return;
    if (skipNextRemotePushRef.current) {
      skipNextRemotePushRef.current = false;
      return;
    }
    if (remotePushTimerRef.current !== null) {
      window.clearTimeout(remotePushTimerRef.current);
    }
    remotePushTimerRef.current = window.setTimeout(() => {
      remotePushTimerRef.current = null;
      const body = {
        state: {
          originId: remoteClientIdRef.current,
          channels: channels
            .filter((c) => c.kind === 'input' || c.kind === 'fx' || c.isMaster)
            .map((c) => ({
              id: c.id,
              fader: Math.round(c.fader * 10) / 10,
              mute: c.mute,
              solo: c.solo,
              pan: c.pan,
            })),
          masterFader: channels.find((c) => c.isMaster)?.fader ?? 75,
          masterMute: channels.find((c) => c.isMaster)?.mute ?? false,
          driveRack: driveRackState,
          sceneSlot: currentSceneSlot,
          appTheme,
        },
      };
      fetch('/api/remote/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { clients?: number } | null) => {
          if (d && typeof d.clients === 'number') setRemoteClientCount(d.clients);
          setRemoteLastSyncAt(new Date().toLocaleTimeString('vi-VN'));
        })
        .catch(() => {
          // ignore transient network drop
        });
    }, 80);
    return () => {
      if (remotePushTimerRef.current !== null) {
        window.clearTimeout(remotePushTimerRef.current);
        remotePushTimerRef.current = null;
      }
    };
  }, [remoteSyncEnabled, channels, driveRackState, currentSceneSlot, appTheme]);

  const handleUpdateMatrixBus = useCallback(
    (busId: MatrixBusId, updater: (bus: MatrixOutputBus) => Partial<MatrixOutputBus>) => {
      recordUndoSnapshot();
      let updatedBusSnapshot: MatrixOutputBus | null = null;
      let partnerBusSnapshot: { id: MatrixBusId; bus: MatrixOutputBus } | null = null;

      setMatrixMr32State((prev) => {
        const cur = prev.buses[busId];
        const patch = updater(cur);
        const nextBus: MatrixOutputBus = { ...cur, ...patch };
        updatedBusSnapshot = nextBus;

        const oddId = (busId % 2 === 1 ? busId : busId - 1) as 1 | 3 | 5;
        const evenId = (oddId + 1) as MatrixBusId;
        const isLinkedPair = prev.buses[oddId]?.linkedNext;
        const nextBuses = { ...prev.buses, [busId]: nextBus };

        if (isLinkedPair) {
          const partnerId = busId === oddId ? evenId : oddId;
          const pCur = prev.buses[partnerId];
          const mirror: Partial<MatrixOutputBus> = {};
          if (patch.faderPct !== undefined) mirror.faderPct = patch.faderPct;
          if (patch.mute !== undefined) mirror.mute = patch.mute;
          if (patch.solo !== undefined) mirror.solo = patch.solo;
          if (patch.polarity !== undefined) mirror.polarity = patch.polarity;
          if (patch.delayMs !== undefined) mirror.delayMs = patch.delayMs;
          if (patch.hpfOn !== undefined) mirror.hpfOn = patch.hpfOn;
          if (patch.hpfFreq !== undefined) mirror.hpfFreq = patch.hpfFreq;
          if (patch.hpfSlope !== undefined) mirror.hpfSlope = patch.hpfSlope;
          if (patch.lpfOn !== undefined) mirror.lpfOn = patch.lpfOn;
          if (patch.lpfFreq !== undefined) mirror.lpfFreq = patch.lpfFreq;
          if (patch.lpfSlope !== undefined) mirror.lpfSlope = patch.lpfSlope;
          if (patch.eqOn !== undefined) mirror.eqOn = patch.eqOn;
          if (patch.eqBands !== undefined) mirror.eqBands = patch.eqBands;
          if (patch.limiterOn !== undefined) mirror.limiterOn = patch.limiterOn;
          if (patch.limiterThrDb !== undefined) mirror.limiterThrDb = patch.limiterThrDb;
          const nextPartner = { ...pCur, ...mirror };
          nextBuses[partnerId] = nextPartner;
          partnerBusSnapshot = { id: partnerId, bus: nextPartner };
        }

        return { ...prev, buses: nextBuses };
      });

      if (busId <= 4 || (partnerBusSnapshot && partnerBusSnapshot.id <= 4)) {
        setChannels((prevCh) =>
          prevCh.map((c) => {
            if (updatedBusSnapshot && busId <= 4 && c.id === 58 + busId) {
              return {
                ...c,
                fader: updatedBusSnapshot.faderPct,
                mute: updatedBusSnapshot.mute,
              };
            }
            if (partnerBusSnapshot && partnerBusSnapshot.id <= 4 && c.id === 58 + partnerBusSnapshot.id) {
              return {
                ...c,
                fader: partnerBusSnapshot.bus.faderPct,
                mute: partnerBusSnapshot.bus.mute,
              };
            }
            return c;
          }),
        );
      }
    },
    [recordUndoSnapshot],
  );

  const handleToggleMatrixLink = useCallback(
    (oddBusId: 1 | 3 | 5) => {
      recordUndoSnapshot();
      const evenBusId = (oddBusId + 1) as MatrixBusId;
      let nextLinkedFlag = false;
      let oddBusFader = 82;
      let oddBusMute = false;

      setMatrixMr32State((prev) => {
        const odd = prev.buses[oddBusId];
        const even = prev.buses[evenBusId];
        nextLinkedFlag = !odd.linkedNext;
        oddBusFader = odd.faderPct;
        oddBusMute = odd.mute;
        return {
          ...prev,
          buses: {
            ...prev.buses,
            [oddBusId]: { ...odd, linkedNext: nextLinkedFlag },
            [evenBusId]: nextLinkedFlag
              ? {
                  ...even,
                  faderPct: odd.faderPct,
                  mute: odd.mute,
                  polarity: odd.polarity,
                  delayMs: odd.delayMs,
                  hpfOn: odd.hpfOn,
                  hpfFreq: odd.hpfFreq,
                  hpfSlope: odd.hpfSlope,
                  lpfOn: odd.lpfOn,
                  lpfFreq: odd.lpfFreq,
                  lpfSlope: odd.lpfSlope,
                  eqOn: odd.eqOn,
                  eqBands: {
                    low: { ...odd.eqBands.low },
                    mid: { ...odd.eqBands.mid },
                    high: { ...odd.eqBands.high },
                  },
                  limiterOn: odd.limiterOn,
                  limiterThrDb: odd.limiterThrDb,
                  crosspoints: Object.fromEntries(
                    Object.entries(odd.crosspoints).map(([k, v]) => [k, { ...v }]),
                  ),
                }
              : even,
          },
        };
      });

      if (oddBusId === 1 || oddBusId === 3) {
        const oddChId = 58 + oddBusId;
        const evenChId = 58 + evenBusId;
        setChannels((prevCh) =>
          prevCh.map((c) => {
            if (c.id === oddChId) return { ...c, linked: nextLinkedFlag };
            if (c.id === evenChId) {
              return {
                ...c,
                linked: nextLinkedFlag,
                fader: nextLinkedFlag ? oddBusFader : c.fader,
                mute: nextLinkedFlag ? oddBusMute : c.mute,
              };
            }
            return c;
          }),
        );
      }
      showToast(
        nextLinkedFlag
          ? `Đã Link Stereo Matrix MTX ${oddBusId}-${evenBusId}`
          : `Đã tách Mono Matrix MTX ${oddBusId} / ${evenBusId}`,
      );
    },
    [recordUndoSnapshot, showToast],
  );

  const handleUpdateMatrixCrosspoint = useCallback(
    (busId: MatrixBusId, sourceId: string, updater: (cur: MatrixCrosspoint) => Partial<MatrixCrosspoint>) => {
      recordUndoSnapshot();
      setMatrixMr32State((prev) => {
        const bus = prev.buses[busId];
        const curXp = bus.crosspoints[sourceId] || {
          on: false,
          levelPct: 82,
          tap: 'POST' as const,
          polarity: false,
        };
        const patch = updater(curXp);
        const nextXp: MatrixCrosspoint = { ...curXp, ...patch };
        const oddId = (busId % 2 === 1 ? busId : busId - 1) as 1 | 3 | 5;
        const evenId = (oddId + 1) as MatrixBusId;
        const isLinkedPair = prev.buses[oddId]?.linkedNext;
        const nextBuses = {
          ...prev.buses,
          [busId]: {
            ...bus,
            crosspoints: {
              ...bus.crosspoints,
              [sourceId]: nextXp,
            },
          },
        };
        if (isLinkedPair) {
          const partnerId = busId === oddId ? evenId : oddId;
          const partnerBus = prev.buses[partnerId];
          nextBuses[partnerId] = {
            ...partnerBus,
            crosspoints: {
              ...partnerBus.crosspoints,
              [sourceId]: { ...nextXp },
            },
          };
        }
        return { ...prev, buses: nextBuses };
      });
    },
    [recordUndoSnapshot],
  );

  const handleClearMatrixBusRoutes = useCallback(
    (busId: MatrixBusId) => {
      recordUndoSnapshot();
      setMatrixMr32State((prev) => ({
        ...prev,
        buses: {
          ...prev.buses,
          [busId]: {
            ...prev.buses[busId],
            crosspoints: {},
          },
        },
      }));
      showToast(`Đã xóa toàn bộ Crosspoint vào MTX ${busId}`);
    },
    [recordUndoSnapshot, showToast],
  );

  const handleApplyMatrixPreset = useCallback(
    (presetId: MatrixMr32PresetId) => {
      recordUndoSnapshot();
      let appliedState: MatrixMr32State | null = null;
      setMatrixMr32State((prev) => {
        appliedState = applyMatrixMr32Preset(prev, presetId);
        return appliedState;
      });
      if (appliedState) {
        const snap = appliedState as MatrixMr32State;
        setChannels((prevCh) =>
          prevCh.map((c) => {
            if (c.id >= 59 && c.id <= 62) {
              const mId = (c.id - 58) as MatrixBusId;
              const mb = snap.buses[mId];
              return mb ? { ...c, fader: mb.faderPct, mute: mb.mute } : c;
            }
            return c;
          }),
        );
      }
      showToast(`Đã nạp Preset Matrix MR32: ${presetId.toUpperCase()}`);
    },
    [recordUndoSnapshot, showToast],
  );

  return (
    <div className="mixer-chassis flex-1 flex flex-col gap-1.5 p-1.5 min-h-0 overflow-y-auto xl:overflow-hidden">
      {/* Top Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 border border-sky-400 text-sky-100 px-3 py-1.5 rounded-md text-xs font-bold shadow-xl pointer-events-none"
        >
          {toastMsg}
        </div>
      )}

      {/* TOP HARDWARE DECK: Left Strip + Center LCD Viewport + Right Bezel */}
      <div
        className={`flex flex-col xl:flex-row gap-1.5 ${
          hideFaderDeck ? 'flex-1 min-h-[430px]' : 'xl:h-[51%] min-h-[295px] shrink-0'
        }`}
      >
        <LeftConsoleDeck
          selectedChannel={selectedChannel}
          masterChannel={masterChannel}
          globalParams={globalParams}
          talkbackActive={talkbackActive}
          monoSumActive={monoSumActive}
          autoFbeActive={autoFbeActive}
          uptimeText={uptimeText}
          activeEqBand={activeEqBand}
          usbConnected={hwState.usbConnected || usbAudioActive}
          lanConnected={hwState.lanConnected}
          wifiConnected={hwState.wifiConnected}
          usbAudioActive={usbAudioActive}
          usbActiveLabel={usbActiveLabel}
          preampMeterRef={preampMeterRef}
          gateGrRef={gateGrRef}
          dynGrRef={dynGrRef}
          onUpdateGlobalParam={(k, v) => setGlobalParams((p) => ({ ...p, [k]: v }))}
          onUpdateChannelField={(k, v) => {
            if (k === 'fxSend') ensureAudio();
            updateChannelWithLink(selectedChId, (c) =>
              k === 'fxSend' ? syncChannelFxSendPatch(c, Number(v), 0) : { [k]: v },
            );
          }}
          onToggleChannelFlag={(flag) =>
            updateChannelWithLink(selectedChId, (c) => ({ [flag]: !c[flag] }))
          }
          onSelectEqBand={setActiveEqBand}
          onUpdateEqBandParam={(param, val) =>
            updateChannelWithLink(selectedChId, (c) => ({
              eqBands: {
                ...c.eqBands,
                [activeEqBand]: { ...c.eqBands[activeEqBand], [param]: val },
              },
            }))
          }
          onToggleTalkback={() => setTalkbackActive((v) => !v)}
          onToggleUsbMic={() => {
            if (usbAudioActive) {
              handleDisconnectAllSoundcards();
            } else {
              void handleAutoConnectSoundcardPair();
            }
          }}
          onOpenViewEq={() => setActiveLcdPage('HOME')}
          onOpenEqRta={() => setActiveLcdPage('METERS')}
          onSetUnitySelected={handleResetSelectedUnity}
          onSetRawMicSelected={handleSetRawMicSelected}
          onToggleSoloSelected={() =>
            updateChannelWithLink(selectedChId, (c) => ({ solo: !c.solo }))
          }
          onToggleMonoSum={() => setMonoSumActive((v) => !v)}
          onToggleMainStereo={() =>
            setChannels((prev) => prev.map((c) => (c.isMaster ? { ...c, mute: !c.mute } : c)))
          }
          onToggleAutoFbe={() => {
            if (!requireLicense('Auto FBE')) return;
            setAutoFbeActive((v) => !v);
          }}
          onCycleView={() => {
            const idx = LCD_PAGE_CYCLE.indexOf(activeLcdPage);
            setActiveLcdPage(LCD_PAGE_CYCLE[(idx + 1) % LCD_PAGE_CYCLE.length]);
          }}
          onOpenConnectTab={() => {
            setSetupSubTab('connect');
            setSetupSubTabSignal((n) => n + 1);
            setActiveLcdPage('SETUP');
          }}
        />

        <LcdViewport
          activeLcdPage={activeLcdPage}
          setupSubTab={setupSubTab}
          setupSubTabSignal={setupSubTabSignal}
          lcdExpanded={lcdExpanded}
          isMobileOrTablet={isMobileOrTablet}
          mobileFadersOpen={mobileFadersOpen}
          onToggleMobileFaders={() => setMobileFadersOpen((v) => !v)}
          clockText={clockText}
          remoteSyncEnabled={remoteSyncEnabled}
          remoteSyncStatus={remoteSyncStatus}
          remoteClientCount={remoteClientCount}
          onOpenRemoteSyncModal={() => {
            setRemoteModalOpen(true);
            void refreshRemoteInfo();
          }}
          usbAudioActive={usbAudioActive}
          isRecordingWav={isRecordingWav}
          lcdPeakTextRef={lcdPeakTextRef}
          lcdClipBadgeRef={lcdClipBadgeRef}
          lcdLufsTextRef={lcdLufsTextRef}
          lcdPhaseTextRef={lcdPhaseTextRef}
          lcdLimGrTextRef={lcdLimGrTextRef}
          onResetPeakHold={() => {
            masterPeakHoldDbRef.current = -60;
            if (lcdPeakTextRef.current) lcdPeakTextRef.current.textContent = '-∞ dB';
            if (lcdClipBadgeRef.current) lcdClipBadgeRef.current.dataset.clip = '0';
          }}
          onStepChannel={(delta) =>
            setSelectedChId((cur) => {
              if (cur > 32) return delta > 0 ? 1 : 32;
              const next = cur + delta;
              if (next < 1) return 32;
              if (next > 32) return 1;
              return next;
            })
          }
          onOpenEqRta={() => setActiveLcdPage('METERS')}
          sceneNames={sceneNames}
          onRenameScene={handleRenameScene}
          onDeleteScene={handleDeleteScene}
          onDuplicateScene={handleDuplicateScene}
          channels={channels}
          selectedChannel={selectedChannel}
          activeEqBand={activeEqBand}
          proQBands={proQBands}
          selectedProQIdx={selectedProQIdx}
          roomEqActive={roomEqActive}
          onToggleRoomEq={() => setRoomEqActive((v) => !v)}
          geq={geqState}
          xtec={xtecState}
          fxRack={fxRackState}
          hwState={hwState}
          audioDevices={audioDevices}
          outputDevices={outputDevices}
          multiInputRoutes={multiInputRoutes}
          multiOutputRoutes={multiOutputRoutes}
          muteGroups={muteGroups}
          activeBankLayer={activeBankLayer}
          autoFbeActive={autoFbeActive}
          vocalActivityDetected={vocalActivityDetected}
          bpm={bpm}
          licenseActivated={licenseState.activated}
          licenseSerial={licenseState.serial}
          onOpenLicenseModal={() => setActiveModal('license')}
          onOpenAboutModal={() => setActiveModal('about')}
          canUndoHeater={(heaterUndoMap[selectedChId]?.length || 0) > 0}
          hasCopiedChannel={Boolean(copiedChannel)}
          onSelectLcdPage={setActiveLcdPage}
          onNavigatePage={(page, sub) => {
            if (sub) {
              setSetupSubTab(sub);
              setSetupSubTabSignal((n) => n + 1);
            }
            setActiveLcdPage(page);
          }}
          onToggleLcdExpanded={() => setLcdExpanded((v) => !v)}
          appTheme={appTheme}
          onChangeAppTheme={setAppTheme}
          lcdTheme={lcdTheme}
          lcdContrast={lcdContrast}
          lcdCustomBg={lcdCustomBg}
          onChangeLcdTheme={setLcdTheme}
          onChangeLcdContrast={setLcdContrast}
          onChangeLcdCustomBg={setLcdCustomBg}
          registerTick={registerLcdTick}
          onSelectChannel={setSelectedChId}
          onSelectProQBand={setSelectedProQIdx}
          onUpdateProQBand={(idx, patch) =>
            setProQBands((prev) => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)))
          }
          onSelectEqBand={setActiveEqBand}
          onUpdateEqBand={(band, freq, gain) =>
            updateChannelWithLink(selectedChId, (c) => ({
              eqBands: { ...c.eqBands, [band]: { freq, gain } },
            }))
          }
          onUpdateCh15Band={(chId, bandIdx, gainDb) =>
            updateChannelWithLink(chId, (c) => {
              const next15 = [...(c.eq15Gains && c.eq15Gains.length === 15 ? c.eq15Gains : new Array(15).fill(0))];
              next15[bandIdx] = gainDb;
              return { eq15Gains: next15 };
            })
          }
          onResetCh15Flat={(chId) => {
            updateChannelWithLink(chId, () => ({ eq15Gains: new Array(15).fill(0) }));
            showToast(`Đã đưa EQ 15-Band kênh ${chId} về 0.0 dB`);
          }}
          onToggleEqOn={() => updateChannelWithLink(selectedChId, (c) => ({ eqOn: !c.eqOn }))}
          onSetEqModel={(model) => updateChannelWithLink(selectedChId, () => ({ eqModel: model }))}
          onToggleHpf={() => updateChannelWithLink(selectedChId, (c) => ({ hpfOn: !c.hpfOn }))}
          onToggleLpf={() => updateChannelWithLink(selectedChId, (c) => ({ lpfOn: !c.lpfOn }))}
          onResetEqFlat={() =>
            updateChannelWithLink(selectedChId, (c) => ({
              eqBands: {
                low: { ...c.eqBands.low, gain: 0 },
                lomid: { ...c.eqBands.lomid, gain: 0 },
                himid: { ...c.eqBands.himid, gain: 0 },
                high: { ...c.eqBands.high, gain: 0 },
              },
            }))
          }
          onUpdateGeq={(updater) => {
            if (!requireLicense('EQ/RTA')) return;
            setGeqState(updater);
          }}
          onUpdateGeqBand={(idx, db) =>
            setGeqState((p) => {
              const a = [...p.bandsA];
              const b = [...p.bandsB];
              if (p.abSlot === 'B') b[idx] = db;
              else a[idx] = db;
              return { ...p, bandsA: a, bandsB: b };
            })
          }
          onApplyGeqPreset={handleApplyGeqPreset}
          onCopyAB={() => {
            if (!requireLicense('EQ/RTA')) return;
            setGeqState((p) =>
              p.abSlot === 'A' ? { ...p, bandsB: [...p.bandsA] } : { ...p, bandsA: [...p.bandsB] },
            );
          }}
          onAutoAlignSub={() => {
            if (!requireLicense('EQ/RTA')) return;
            setGeqState((p) => {
              const delayMs = 2.8;
              const polInvert = false;
              return {
                ...p,
                subAlign: {
                  ...p.subAlign,
                  delayMs,
                  polInvert,
                  corrPct: computeSubAlignCorrelation(delayMs, polInvert),
                },
              };
            });
          }}
          onRenameChannel={(name) =>
            setChannels((prev) => prev.map((c) => (c.id === selectedChId ? { ...c, name } : c)))
          }
          onSetPresetColor={(color: ScribbleColor) =>
            setChannels((prev) =>
              prev.map((c) => (c.id === selectedChId ? { ...c, color, customColor: null } : c)),
            )
          }
          onSetCustomColor={(customColor) =>
            setChannels((prev) => prev.map((c) => (c.id === selectedChId ? { ...c, customColor } : c)))
          }
          onSetIcon={(icon: StripIconKey | null) =>
            setChannels((prev) => prev.map((c) => (c.id === selectedChId ? { ...c, icon } : c)))
          }
          onExportShow={() => {
            let inOutPatch: FullShowPayload['inOutPatch'];
            try {
              const rawPatch = localStorage.getItem(INOUT_PATCH_STORAGE_KEY);
              if (rawPatch) {
                inOutPatch = parseInOutPatchState(rawPatch, {
                  activeInputs: [...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r'],
                  activeOutputs: ['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16'],
                  viewMode: 'patchbay',
                });
              }
            } catch {
              // ignore storage errors
            }
            const payload: FullShowPayload = {
              version: '2.0',
              channels: channels.map(({ meter: _m, grMeter: _g, gateClosed: _gc, ...rest }) => rest),
              muteGroups,
              xtecState,
              geqState,
              fxRackState,
              matrixMr32State,
              driveRackState,
              globalParams,
              autoFbeActive,
              autoDucking,
              proQBands,
              roomEqActive,
              activeBankLayer,
              selectedChId,
              recallScope,
              inOutPatch,
              displayPrefs: {
                appTheme,
                lcdTheme,
                lcdContrast,
                lcdCustomBg,
              },
              usbAudioPrefs: {
                preferredDeviceId: selectedAudioDeviceId,
                preferredDeviceLabel: usbActiveLabel || undefined,
                autoHotplug,
                winProfile: winAudioProfile,
                bufferSamples: audioBufferSamples,
                customLatencyMs,
                splitMode: winSplitMode,
                muteDefaultMasterOnExternalOut: muteDefaultOut,
                lanIp: hwState.lanIp,
                lanPort: hwState.lanPort,
                wifiSsid: hwState.wifiSsid,
                wifiHost: hwState.wifiHost,
                wifiAutoReconnect: hwState.wifiAutoReconnect,
              },
            };
            triggerTextDownload(
              `HTNproX_X32_Show_${new Date().toISOString().slice(0, 10)}.json`,
              JSON.stringify(payload, null, 2),
              'application/json',
            );
            showToast('Đã xuất Show (.json) gồm 32CH, FX, Matrix, IN/OUT & màu LCD');
          }}
          onImportShowFile={(file) => {
            void file.text().then((txt) => {
              try {
                const rawParsed: unknown = JSON.parse(txt);
                if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
                  showToast('File Show JSON không đúng cấu trúc bàn mixer');
                  return;
                }
                const p = rawParsed as Partial<FullShowPayload>;
                recordUndoSnapshot();
                const restoredSections: string[] = [];
                if (Array.isArray(p.channels) && p.channels.length > 0) {
                  setChannels((prev) => hydrateChannelList(prev, p.channels));
                  restoredSections.push(`${p.channels.length}CH`);
                }
                if (p.muteGroups) setMuteGroups(p.muteGroups);
                if (p.xtecState) setXtecState({ ...createInitialXtecState(), ...p.xtecState });
                if (p.geqState) setGeqState({ ...createInitialGeqState(), ...p.geqState });
                if (p.fxRackState) {
                  setFxRackState(hydrateFxRackState(p.fxRackState));
                  restoredSections.push('FX');
                }
                if (p.matrixMr32State) {
                  setMatrixMr32State(hydrateMatrixMr32State(p.matrixMr32State, createInitialMatrixMr32State()));
                  restoredSections.push('Matrix');
                }
                if (p.driveRackState) {
                  setDriveRackState(hydrateDriveRackState(p.driveRackState));
                  restoredSections.push('Drive');
                }
                if (p.globalParams) setGlobalParams(p.globalParams);
                if (typeof p.autoDucking === 'boolean') setAutoDucking(p.autoDucking);
                if (typeof p.autoFbeActive === 'boolean' && stateRef.current.licenseState.activated) {
                  setAutoFbeActive(p.autoFbeActive);
                }
                if (Array.isArray(p.proQBands) && p.proQBands.length > 0) setProQBands(p.proQBands);
                if (typeof p.roomEqActive === 'boolean') setRoomEqActive(p.roomEqActive);
                if (p.activeBankLayer) setActiveBankLayer(p.activeBankLayer);
                if (typeof p.selectedChId === 'number' && p.selectedChId >= 1 && p.selectedChId <= 63) {
                  setSelectedChId(p.selectedChId);
                }
                if (p.recallScope) setRecallScope({ ...DEFAULT_RECALL_SCOPE, ...p.recallScope });
                if (p.inOutPatch) {
                  const validatedPatch = parseInOutPatchState(JSON.stringify(p.inOutPatch), {
                    activeInputs: [...Array.from({ length: 15 }, (_, i) => `in-${i + 1}`), 'pb-l', 'pb-r'],
                    activeOutputs: ['out-1', 'out-2', 'out-3', 'out-4', 'out-5', 'out-15', 'out-16'],
                    viewMode: 'patchbay',
                  });
                  try {
                    localStorage.setItem(INOUT_PATCH_STORAGE_KEY, serializeInOutPatchState(validatedPatch));
                    window.dispatchEvent(new Event(INOUT_PATCH_EVENT));
                    restoredSections.push('IN/OUT');
                  } catch {
                    // ignore storage errors
                  }
                }
                const nextPrefs = sanitizeDisplayPrefs(p.displayPrefs, normalizeLcdThemeId);
                if (nextPrefs) {
                  setLcdTheme(nextPrefs.lcdTheme);
                  setLcdContrast(nextPrefs.lcdContrast);
                  setLcdCustomBg(nextPrefs.lcdCustomBg);
                  if (p.displayPrefs?.appTheme) {
                    setAppTheme(normalizeAppThemeId(p.displayPrefs.appTheme));
                  }
                  restoredSections.push('Màu giao diện');
                }
                if (p.usbAudioPrefs && typeof p.usbAudioPrefs === 'object') {
                  const u = p.usbAudioPrefs;
                  const validProfiles: WinAudioProfile[] = ['ULTRA_LOW_LATENCY', 'LOW_LATENCY', 'WASAPI_48K', 'WASAPI_44K'];
                  const validBuffers: AudioBufferSize[] = [0, 32, 64, 128, 256, 512, 1024];
                  const validSplits: WinSoundcardMode[] = ['STEREO_SPLIT', 'MULTI_CH', 'MONO'];
                  const nextProfile = u.winProfile && validProfiles.includes(u.winProfile) ? u.winProfile : winAudioProfile;
                  const nextBuf = typeof u.bufferSamples === 'number' && validBuffers.includes(u.bufferSamples)
                    ? u.bufferSamples
                    : audioBufferSamples;
                  const nextCustomMs =
                    typeof u.customLatencyMs === 'number' && Number.isFinite(u.customLatencyMs) && u.customLatencyMs > 0
                      ? Number(Math.max(0.5, Math.min(40.0, u.customLatencyMs)).toFixed(1))
                      : null;
                  if (u.winProfile && validProfiles.includes(u.winProfile)) setWinAudioProfile(nextProfile);
                  if (typeof u.bufferSamples === 'number' && validBuffers.includes(u.bufferSamples)) setAudioBufferSamples(nextBuf);
                  if ('customLatencyMs' in u) setCustomLatencyMs(nextCustomMs);
                  audioEngine.setWinAudioProfile(nextProfile, nextBuf, nextCustomMs);
                  if (u.splitMode && validSplits.includes(u.splitMode)) setWinSplitMode(u.splitMode);
                  if (typeof u.autoHotplug === 'boolean') setAutoHotplug(u.autoHotplug);
                  if (typeof u.muteDefaultMasterOnExternalOut === 'boolean') {
                    setMuteDefaultOut(u.muteDefaultMasterOnExternalOut);
                    audioEngine.setMuteDefaultDestination(u.muteDefaultMasterOnExternalOut);
                  }
                  const hwPatch: Partial<HwConnectionState> = {};
                  if (typeof u.lanIp === 'string' && u.lanIp.trim()) hwPatch.lanIp = u.lanIp.trim();
                  if (typeof u.lanPort === 'number' && u.lanPort >= 1 && u.lanPort <= 65535) hwPatch.lanPort = Math.round(u.lanPort);
                  if (typeof u.wifiSsid === 'string') hwPatch.wifiSsid = u.wifiSsid;
                  if (typeof u.wifiHost === 'string') hwPatch.wifiHost = u.wifiHost;
                  if (typeof u.wifiAutoReconnect === 'boolean') hwPatch.wifiAutoReconnect = u.wifiAutoReconnect;
                  if (Object.keys(hwPatch).length > 0) {
                    setHwState((prev) => ({ ...prev, ...hwPatch }));
                  }
                  setAudioTelemetry(audioEngine.getAudioTelemetry());
                  restoredSections.push('Soundcard');
                }
                showToast(
                  restoredSections.length > 0
                    ? `Đã nạp Show: ${file.name} (${restoredSections.join(' · ')})`
                    : `Đã nạp Show: ${file.name}`,
                );
              } catch {
                showToast('File Show JSON không hợp lệ');
              }
            });
          }}
          onCopyChannel={() => {
            const { id: _id, code: _code, name: _name, isMaster: _im, ...rest } = selectedChannel;
            setCopiedChannel(rest);
            showToast(`Đã copy cài đặt từ ${selectedChannel.code}`);
          }}
          onPasteChannel={() => {
            if (!copiedChannel) return;
            updateChannelWithLink(selectedChId, () => copiedChannel);
            showToast(`Đã paste vào ${selectedChannel.code}`);
          }}
          onSetChannelInputSource={(chId, src) => {
            updateChannelWithLink(chId, () => ({ inputSource: src }));
            if (src === 'MIC') {
              if (!selectedAudioDeviceId) {
                showToast('Chưa có Soundcard Input đang cắm để mở MIC');
              } else {
                void routeDeviceStreamToChannel(selectedAudioDeviceId, usbActiveLabel || 'Soundcard', chId);
              }
            }
            const target = channels.find((c) => c.id === chId);
            showToast(`Input ${target?.code || `CH${chId}`}: ${src}`);
          }}
          onAssignDeviceToChannel={(chId, deviceId) => {
            if (!deviceId) return;
            const dev = audioDevices.find((d) => d.deviceId === deviceId);
            setSelectedAudioDeviceId(deviceId);
            setSelectedChId(chId);
            void routeDeviceStreamToChannel(deviceId, dev?.shortLabel || 'USB Audio', chId);
          }}
          onUploadFileToChannel={(chId, file) => {
            ensureAudio();
            void file.arrayBuffer().then(async (buf) => {
              const ok = await audioEngine.decodeAndPlayFile(chId, buf, file.name);
              if (ok) {
                const target = channels.find((c) => c.id === chId);
                setActiveFilesByCh((prev) => ({ ...prev, [chId]: file.name }));
                updateChannelWithLink(chId, () => ({ inputSource: 'FILE' }));
                showToast(`Đang phát loop file "${file.name}" trên ${target?.code || `CH${chId}`}`);
              }
            });
          }}
          onOpenHwModal={() => setActiveModal('hw')}
          onUpdateHeater={(updater, saveUndo) => {
            if (saveUndo) {
              setHeaterUndoMap((prev) => ({
                ...prev,
                [selectedChId]: [...(prev[selectedChId] || []).slice(-15), selectedChannel.heater],
              }));
            }
            setChannels((prev) =>
              prev.map((c) => (c.id === selectedChId ? { ...c, heater: updater(c.heater) } : c)),
            );
          }}
          onApplyHeaterPreset={handleApplyHeaterPreset}
          onUndoHeater={() => {
            const hist = heaterUndoMap[selectedChId] || [];
            if (hist.length === 0) return;
            const prevState = hist[hist.length - 1];
            setHeaterUndoMap((prev) => ({ ...prev, [selectedChId]: hist.slice(0, -1) }));
            setChannels((prev) =>
              prev.map((c) => (c.id === selectedChId ? { ...c, heater: prevState } : c)),
            );
          }}
          onToggleChannelMuteSolo={(key) =>
            updateChannelWithLink(selectedChId, (c) => ({ [key]: !c[key] }))
          }
          onToggleGate={() =>
            updateChannelWithLink(selectedChId, (c) => ({ gateOn: !c.gateOn }))
          }
          onUpdateGateThr={(thr) =>
            updateChannelWithLink(selectedChId, () => ({ gateThr: thr }))
          }
          onAutoSense={() => {
            setHeaterUndoMap((prev) => ({
              ...prev,
              [selectedChId]: [...(prev[selectedChId] || []).slice(-15), selectedChannel.heater],
            }));
            updateChannelWithLink(selectedChId, (c) => ({
              heater: {
                ...c.heater,
                mode: 'auto',
                deEss: 2.8,
                satDrive: 9.2,
                compPct: 48,
                stages: { ...c.heater.stages, sat: true, cleaner: true, comp: true },
              },
            }));
            showToast('SENSE™ đã tự động cân chỉnh Dynamics');
          }}
          onSelectFxSlot={(slot) => {
            setFxRackState((p) => ({ ...p, activeSlot: slot }));
            if (typeof slot === 'number' && slot >= 1 && slot <= 4) {
              setSelectedChId(32 + slot);
            }
          }}
          onToggleFxSlotPower={(slot) => {
            if (slot >= 5 && !requireLicense('Effects')) return;
            ensureAudio();
            setFxRackState((p) => ({
              ...p,
              slots: {
                ...p.slots,
                [slot]: { ...p.slots[slot], power: !p.slots[slot].power },
              },
            }));
          }}
          onUpdateFxSlot={(
            slot: FxSlotId,
            patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
          ) => {
            if (slot >= 5 && !requireLicense('Effects')) return;
            ensureAudio();
            setFxRackState((p) => {
              const cur = p.slots[slot];
              const resolved = typeof patch === 'function' ? patch(cur) : patch;
              return {
                ...p,
                slots: { ...p.slots, [slot]: { ...cur, ...resolved } },
              };
            });
          }}
          sendsOnFaderIdx={sendsOnFaderIdx}
          onToggleSof={handleToggleSof}
          onUpdateChannelSend={(chId, slotIdx, pct) => {
            ensureAudio();
            updateChannelWithLink(chId, (c) => syncChannelFxSendPatch(c, pct, slotIdx));
          }}
          onToggleFxReturnMute={(fxChId) => {
            ensureAudio();
            handleToggleMute(fxChId);
          }}
          onChangeFxReturnFader={(fxChId, pct) => {
            ensureAudio();
            updateChannelWithLink(fxChId, () => ({ fader: Math.max(0, Math.min(100, pct)) }));
          }}
          onSelectVocalPreset={handleSelectVocalPreset}
          onToggleVocalStage={(id) => {
            if (!requireLicense('Effects')) return;
            setFxRackState((p) => ({
              ...p,
              vocalStages: p.vocalStages.map((st) => (st.id === id ? { ...st, on: !st.on } : st)),
            }));
          }}
          onApplyVocalChain={handleApplyVocalChain}
          onUpdateXtec={(updater) => {
            if (!requireLicense('Effects')) return;
            setXtecState(updater);
          }}
          onUpdateXtecSide={(patch: Partial<XtecSideState>) => {
            if (!requireLicense('Effects')) return;
            setXtecState((p) => ({ ...p, [p.activeSide]: { ...p[p.activeSide], ...patch } }));
          }}
          fbeSensitivity={fbeSensitivity}
          fbeScanMode={fbeScanMode}
          fbeSubTab={fbeSubTab}
          lastFbeEvent={lastFbeEvent}
          onChangeFbeSensitivity={setFbeSensitivity}
          onChangeFbeScanMode={setFbeScanMode}
          onChangeFbeSubTab={setFbeSubTab}
          onToggleAutoFbe={() => handleToggleChannelFbe(selectedChId)}
          onToggleChannelFbe={handleToggleChannelFbe}
          onToggleChannelVocalAssist={handleToggleChannelVocalAssist}
          onScanFbeChannel={(chId, src) => handleFbeScanChannel(chId, src)}
          onScanFbeVocalBank={() => {
            if (!requireLicense('Auto FBE')) return;
            const src = fbeSubTab === 'vocal' ? 'vocal' : 'fbe';
            [1, 2, 3, 4, 5, 6, 7, 8].forEach((id) => handleFbeScanChannel(id, src));
          }}
          onClearFbeNotches={(chId) => {
            if (!requireLicense('Auto FBE')) return;
            recordUndoSnapshot();
            let keptLocked = 0;
            setChannels((prev) =>
              prev.map((c) => {
                if (c.id !== chId) return c;
                const locked = (c.fbeNotches || []).filter((n) => n.locked);
                keptLocked = locked.length;
                if (locked.length === 0) {
                  return { ...c, ...clearChannelFbeAndRestoreEq15(c) };
                }
                return { ...c, fbeNotches: locked };
              }),
            );
            showToast(
              keptLocked > 0
                ? `Đã xả notch mở (giữ lại ${keptLocked} notch đang khóa 🔒) kênh ${chId}`
                : `Đã xả Notch & khôi phục EQ/RTA kênh ${chId}`,
            );
          }}
          onToggleFbeNotch={(chId, idx) => {
            if (!requireLicense('Auto FBE')) return;
            recordUndoSnapshot();
            setChannels((prev) =>
              prev.map((c) => (c.id === chId ? { ...c, ...toggleChannelFbeNotch(c, idx) } : c)),
            );
          }}
          onToggleLockFbeNotch={(chId, idx) => {
            recordUndoSnapshot();
            setChannels((prev) =>
              prev.map((c) => {
                if (c.id !== chId) return c;
                const next = (c.fbeNotches || []).map((n, i) =>
                  i === idx ? { ...n, locked: !n.locked } : n,
                );
                return { ...c, fbeNotches: next };
              }),
            );
          }}
          onUndoFbeNotch={(chId) => {
            recordUndoSnapshot();
            setChannels((prev) =>
              prev.map((c) => {
                if (c.id !== chId || !c.fbeNotches || c.fbeNotches.length === 0) return c;
                const next = c.fbeNotches.slice(0, -1);
                return { ...c, fbeNotches: next };
              }),
            );
            showToast(`Đã hoàn tác điểm cắt mới nhất kênh ${chId}`);
          }}
          onOpenEqRtaForChannel={(chId) => {
            setSelectedChId(chId);
            setActiveLcdPage('METERS');
          }}
          onEnsureAudio={() => {
            ensureAudio();
          }}
          onApplyRoomFxAndEq={({ modeId, modePreset, saveEqChId, eq15Gains, suggestedHpfHz, summary }) => {
            ensureAudio();
            recordUndoSnapshot();
            setFxRackState((prev) => {
              const parsedEcho = parseAutoFxEchoParams(modePreset);
              const nextRev = prev.slots[1];
              const nextDly = prev.slots[3];
              return {
                ...prev,
                customAutoFxModes: {
                  ...(prev.customAutoFxModes || {}),
                  [modeId]: modePreset,
                },
                slots: {
                  ...prev.slots,
                  1: {
                    ...nextRev,
                    power: true,
                    presetModeId: modeId,
                    p1: modePreset.p1,
                    p2: modePreset.p2,
                    p3: modePreset.p3,
                    pluginParams: {
                      ...(nextRev.pluginParams || {}),
                      decay: Number(modePreset.reverbTimeSec.toFixed(2)),
                      preDelay: modePreset.reverbPreDelayMs,
                      mix: modePreset.reverbPct,
                    },
                    title: `MODE ${modeId}: ${modePreset.name.toUpperCase()} • FX1`,
                    sub: modePreset.desc,
                  },
                  3: {
                    ...nextDly,
                    power: true,
                    presetModeId: modeId,
                    p1: Math.round(Math.min(100, (parsedEcho.delayMs / 500) * 100)),
                    p2: parsedEcho.repeatPct,
                    p3: Math.round(((parsedEcho.lpfHz - 1500) / 18500) * 100),
                    echo: parsedEcho,
                    title: `MODE ${modeId}: ${modePreset.name.toUpperCase()} • FX3`,
                    sub: modePreset.desc,
                  },
                },
              };
            });
            setChannels((prev) =>
              prev.map((c) =>
                c.id === saveEqChId
                  ? {
                      ...c,
                      eqOn: true,
                      eq15Gains: [...eq15Gains],
                      hpfOn: true,
                      hpfFreq: suggestedHpfHz,
                    }
                  : c,
              ),
            );
            setLastFbeEvent(summary);
            showToast(summary);
          }}
          onResetCapturedMode={(modeId) => {
            setFxRackState((prev) => {
              if (!prev.customAutoFxModes?.[modeId]) return prev;
              const nextModes = { ...prev.customAutoFxModes };
              delete nextModes[modeId];
              return {
                ...prev,
                customAutoFxModes: Object.keys(nextModes).length > 0 ? nextModes : undefined,
              };
            });
            showToast(`Đã khôi phục thông số gốc cho Mode ${modeId}`);
          }}
          onScanUsbDevices={() => void scanAudioDevices()}
          onUnlockAndScanDevices={() => void unlockAndScanDevices()}
          onToggleMultiInput={(deviceId, label, chId, enabled) =>
            void handleToggleMultiInput(deviceId, label, chId, enabled)
          }
          onChangeMultiInputChannel={(deviceId, label, chId) =>
            void handleChangeMultiInputChannel(deviceId, label, chId)
          }
          onToggleMultiOutput={(deviceId, label, bus, enabled) =>
            void handleToggleMultiOutput(deviceId, label, bus, enabled)
          }
          onChangeMultiOutputBus={(deviceId, label, bus) =>
            void handleChangeMultiOutputBus(deviceId, label, bus)
          }
          onRoutePreferredKind={(kind) => {
            if (audioDevices.length === 0) {
              void scanAudioDevices();
              return;
            }
            const pick = audioDevices[0];
            if (pick) {
              setSelectedAudioDeviceId(pick.deviceId);
              if (kind === 'USB18') setWinSplitMode('MULTI_CH');
              void routeDeviceStreamToChannel(
                pick.deviceId,
                pick.shortLabel,
                kind === 'USB18' ? 1 : undefined,
                kind === 'USB18' ? 'MULTI_CH' : undefined,
              );
            }
          }}
          onToggleLan={() => void handleToggleLan()}
          onToggleWifi={handleToggleWifi}
          onToggleMuteGroup={handleToggleMuteGroup}
          onAllMuteToggle={() => {
            const allMuted = channels.filter((c) => c.kind === 'input').every((c) => c.mute);
            setChannels((prev) =>
              prev.map((c) => (c.kind === 'input' ? { ...c, mute: !allMuted } : c)),
            );
          }}
          onClearSolo={() => setChannels((prev) => prev.map((c) => ({ ...c, solo: false })))}
          onSelectBankLayer={setActiveBankLayer}
          onToggleWavRecord={handleToggleWavRecord}
          onTapTempo={handleTapTempo}
          onSetInputSource={(src) => {
            updateChannelWithLink(selectedChId, () => ({ inputSource: src }));
            if (src === 'MIC') {
              if (!selectedAudioDeviceId) {
                showToast('Chưa có Soundcard Input đang cắm để mở MIC');
              } else {
                void routeDeviceStreamToChannel(selectedAudioDeviceId, usbActiveLabel || 'Soundcard');
              }
            }
          }}
          onUploadAudioFile={(file) => {
            ensureAudio();
            void file.arrayBuffer().then(async (buf) => {
              const ok = await audioEngine.decodeAndPlayFile(selectedChId, buf, file.name);
              if (ok) {
                setActiveFilesByCh((prev) => ({ ...prev, [selectedChId]: file.name }));
                updateChannelWithLink(selectedChId, () => ({ inputSource: 'FILE' }));
                showToast(`Đang phát loop file "${file.name}" trên ${selectedChannel.code}`);
              }
            });
          }}
          recallScope={recallScope}
          currentSceneSlot={currentSceneSlot}
          onToggleRecallSafe={(chId) =>
            setChannels((prev) =>
              prev.map((c) => (c.id === chId ? { ...c, recallSafe: !c.recallSafe } : c)),
            )
          }
          onToggleRecallScope={(key) =>
            setRecallScope((prev) => ({ ...prev, [key]: !prev[key] }))
          }
          onLoadScene={handleLoadScene}
          onSaveScene={handleSaveCurrentScene}
          midiBindingCount={midiBindings.length}
          midiBindings={midiBindings}
          midiLearnTarget={midiLearnTarget}
          onChangeMidiLearnTarget={(t) => {
            setMidiLearnTarget(t);
            armedMidiTargetRef.current = { chId: selectedChId, target: t };
          }}
          onDeleteMidiBinding={handleDeleteMidiBinding}
          onClearMidiBindings={handleClearMidiBindings}
          onApplyMidiPreset={handleApplyMidiPreset}
          sidechainKeyChId={sidechainKeyChId}
          duckDepthDb={duckDepthDb}
          onChangeSidechainKeyChId={(chId) => {
            setSidechainKeyChId(chId);
            try {
              if (chId === null) localStorage.removeItem('htnprox_sc_key_v1');
              else localStorage.setItem('htnprox_sc_key_v1', String(chId));
            } catch {
              // ignore
            }
            showToast(chId === null ? 'Sidechain Ducking: Auto Vocal' : `Sidechain Key: CH${String(chId).padStart(2, '0')}`);
          }}
          onChangeDuckDepthDb={(db) => {
            setDuckDepthDb(db);
            try {
              localStorage.setItem('htnprox_duck_depth_v1', String(db));
            } catch {
              // ignore
            }
          }}
          onResumeAudio={() => {
            ensureAudio();
            void audioEngine.resumeAudio().then((state) => {
              setAudioTelemetry(audioEngine.getAudioTelemetry());
              showToast(`DSP AudioContext: ${state.toUpperCase()}`);
            });
          }}
          muteDefaultOut={muteDefaultOut}
          onToggleMuteDefaultOut={() => {
            setMuteDefaultOut((v) => {
              const next = !v;
              audioEngine.setMuteDefaultDestination(next);
              setAudioTelemetry(audioEngine.getAudioTelemetry());
              showToast(next ? 'Đã tắt loa mặc định trình duyệt (Chỉ xuất External Soundcard)' : 'Đã bật lại loa mặc định trình duyệt');
              return next;
            });
          }}
          onTestOutputDevice={(deviceId, label) => {
            ensureAudio();
            void audioEngine.playOutputTestChime(deviceId).then((res) => {
              if (res.ok) showToast(`Đang phát âm Ping thử ra ${label}`);
              else showToast(res.error || `Không thể thử loa ${label}`);
            });
          }}
          onUpdateHwState={(patch) => setHwState((p) => ({ ...p, ...patch }))}
          onDownloadOscBridge={() => {
            triggerTextDownload(
              'osc_bridge.js',
              buildOscBridgeScript(hwState.lanIp, hwState.lanPort, 8080),
            );
            showToast('Đã tải file osc_bridge.js (Node.js WS <-> UDP Bridge)');
          }}
          onScanMidi={() => void handleScanMidi()}
          onToggleMidiLearn={() => {
            armedMidiTargetRef.current = { chId: selectedChId, target: midiLearnTarget };
            setHwState((p) => ({ ...p, midiLearnActive: !p.midiLearnActive }));
            void handleScanMidi();
          }}
          canUndoConsole={consoleUndoStack.length > 0}
          canRedoConsole={consoleRedoStack.length > 0}
          onUndoConsole={handleUndoConsole}
          onRedoConsole={handleRedoConsole}
          usbActiveLabel={usbActiveLabel}
          onUpdateChannel={(chId, patch) => updateChannelWithLink(chId, () => patch)}
          onApplyVocalEqPreset={(chId, preset) => {
            if (!requireLicense('Auto FBE')) return;
            updateChannelWithLink(chId, (c) => {
              const g15 = [...(c.eq15Gains && c.eq15Gains.length === 15 ? c.eq15Gains : new Array(15).fill(0))];
              if (preset === 'antimud') {
                g15[5] = -4.0; // 250Hz cut
                g15[6] = -2.5; // 400Hz cut
                return { hpfOn: true, hpfFreq: 105, eqOn: true, eq15Gains: g15 };
              }
              if (preset === 'clean') {
                g15[4] = -3.0; g15[6] = -2.0; g15[10] = 2.0; g15[12] = 2.5;
                return { hpfOn: true, hpfFreq: 99, eqOn: true, eq15Gains: g15 };
              }
              if (preset === 'warm') {
                g15[4] = 1.5; g15[9] = 2.0; g15[13] = 2.5;
                return { hpfOn: true, hpfFreq: 88, eqOn: true, eq15Gains: g15 };
              }
              g15[11] = 2.5; g15[13] = 3.5; g15[14] = 3.0;
              return { hpfOn: true, hpfFreq: 100, eqOn: true, eq15Gains: g15 };
            });
            showToast(`Đã áp dụng Trợ lý EQ giọng hát: ${preset.toUpperCase()}`);
          }}
          winAudioProfile={winAudioProfile}
          audioBufferSamples={audioBufferSamples}
          customLatencyMs={customLatencyMs}
          winSplitMode={winSplitMode}
          autoHotplug={autoHotplug}
          audioBusy={audioBusy}
          audioTelemetry={audioTelemetry}
          onChangeWinAudioProfile={handleChangeWinAudioProfile}
          onChangeAudioBufferSamples={handleChangeAudioBufferSamples}
          onChangeCustomLatencyMs={handleChangeCustomLatencyMs}
          onApplyAudioLatencyNow={() => void handleApplyAudioLatencyNow()}
          onQuickLowLatency={handleQuickLowLatency}
          onRefreshAudioTelemetry={() => setAudioTelemetry(audioEngine.getAudioTelemetry())}
          onChangeWinSplitMode={(mode) => {
            setWinSplitMode(mode);
            if (usbAudioActive && selectedAudioDeviceId && audioEngine.splitInputRoutes.has(selectedAudioDeviceId)) {
              if (audioConnectLockRef.current) {
                showToast('Đang xử lý kết nối soundcard, vui lòng chờ...');
                return;
              }
              const activeRoute = audioEngine.splitInputRoutes.get(selectedAudioDeviceId);
              const devLabel = activeRoute?.label || usbActiveLabel || 'USB Audio';
              const devCh = activeRoute?.routedChannels[0] ?? selectedChId;
              audioEngine.stopInputDeviceByDeviceId(selectedAudioDeviceId);
              void new Promise((r) => setTimeout(r, 120)).then(() =>
                routeDeviceStreamToChannel(
                  selectedAudioDeviceId,
                  devLabel,
                  devCh,
                  mode,
                  { profile: audioEngine.preferredProfile, bufferSamples: audioEngine.preferredBufferSamples },
                ),
              );
            }
          }}
          onToggleAutoHotplug={() => {
            setAutoHotplug((v) => {
              showToast(!v ? 'Đã bật tự động kết nối khi cắm USB Soundcard' : 'Đã tắt Auto-Hotplug USB');
              return !v;
            });
          }}
          onOpenWinSoundSettings={() => {
            const isMac = /mac/i.test(navigator.platform || navigator.userAgent || '');
            if (isMac && window.htnproxDesktop?.openMacAudioMidiSetup) {
              void window.htnproxDesktop.openMacAudioMidiSetup().then((r) => {
                if (!r?.ok) showToast('Mở Spotlight (Cmd+Space) gõ "Audio MIDI Setup" để cấu hình 48kHz');
              });
            } else if (window.htnproxDesktop?.openWinSoundSettings) {
              void window.htnproxDesktop.openWinSoundSettings().then((r) => {
                if (!r?.ok) showToast('Mở Windows Settings > Sound (hoặc nhấn Win+R gõ mmsys.cpl)');
              });
            } else {
              showToast(
                isMac
                  ? 'Trên macOS: mở Spotlight (Cmd+Space) gõ "Audio MIDI Setup" để chọn 48kHz / Aggregate'
                  : 'Trên Windows: nhấn Win+R gõ "mmsys.cpl" để chỉnh 48000 Hz / 24-bit',
              );
            }
          }}
          selectedAudioDeviceId={selectedAudioDeviceId}
          onSelectAudioDeviceId={setSelectedAudioDeviceId}
          onConnectSoundcardInput={(deviceId, label, chId) => {
            setSelectedAudioDeviceId(deviceId);
            void handleToggleMultiInput(deviceId, label, chId, true);
          }}
          onAutoConnectSoundcardPair={() => void handleAutoConnectSoundcardPair()}
          onDisconnectAllSoundcards={handleDisconnectAllSoundcards}
          onUseBuiltInMic={() => void handleUseBuiltInMic()}
          autoDucking={autoDucking}
          duckingActive={duckingActive}
          ecoCpuMode={ecoCpuMode}
          savedSceneSlots={savedSceneSlots}
          onToggleAutoDucking={handleToggleAutoDucking}
          onResetSelectedUnity={handleResetSelectedUnity}
          onApplyStripPreset={handleApplyStripPreset}
          onResetConsole={handleResetConsole}
          onToggleEcoCpu={() => {
            setEcoCpuMode((v) => {
              const next = !v;
              showToast(next ? 'Đã bật ECO CPU 15FPS (tiết kiệm pin & CPU)' : 'Đã bật chế độ mượt 60FPS PRO');
              return next;
            });
          }}
          onClearPacketLogs={() => setHwState((p) => ({ ...p, packetLogs: [] }))}
          activeFileName={activeFilesByCh[selectedChId] || null}
          onStopAudioFile={(chId) => {
            if (audioEngine.stopFileOnChannel(chId)) {
              setActiveFilesByCh((prev) => {
                const next = { ...prev };
                delete next[chId];
                return next;
              });
              showToast(`Đã dừng phát file trên CH${chId}`);
            }
          }}
          onOpenShortcutsModal={() => setActiveModal('shortcuts')}
          matrixMr32={matrixMr32State}
          onUpdateMatrixBus={handleUpdateMatrixBus}
          onToggleMatrixLink={handleToggleMatrixLink}
          onSelectMatrixBus={(busId) =>
            setMatrixMr32State((prev) => ({ ...prev, selectedMatrixId: busId }))
          }
          onChangeMatrixSourceBank={(bank: MatrixSourceBank) =>
            setMatrixMr32State((prev) => ({ ...prev, sourceBank: bank }))
          }
          onSelectMatrixSource={(sourceId) =>
            setMatrixMr32State((prev) => ({ ...prev, selectedSourceId: sourceId }))
          }
          onChangeMatrixTemp={(tempCelsius) =>
            setMatrixMr32State((prev) => ({ ...prev, tempCelsius }))
          }
          onUpdateMatrixCrosspoint={handleUpdateMatrixCrosspoint}
          onClearMatrixBusRoutes={handleClearMatrixBusRoutes}
          onApplyMatrixPreset={handleApplyMatrixPreset}
        />
      </div>

      {/* BOTTOM FADER BAY + MASTER DOCK */}
      <div className={hideFaderDeck ? 'hidden' : 'flex-1 min-h-0 flex flex-col'}>
        <MasterDock
          channels={channels}
          activeBankLayer={activeBankLayer}
          selectedChId={selectedChId}
          sendsOnFaderIdx={sendsOnFaderIdx}
          currentSceneSlot={currentSceneSlot}
          savedSceneSlots={savedSceneSlots}
          sceneNames={sceneNames}
          muteGroups={muteGroups}
          driveRack={driveRackState}
          onSelectBankLayer={setActiveBankLayer}
          onSelectChannel={(chId) => {
            setSelectedChId(chId);
            if (chId >= 33 && chId <= 36) {
              setFxRackState((p) => ({ ...p, activeSlot: (chId - 32) as FxSlotId }));
            }
          }}
          onToggleMute={handleToggleMute}
          onUnmuteAll={handleUnmuteAll}
          onToggleSolo={handleToggleSolo}
          onClearSolo={handleClearSolo}
          onToggleLink={handleToggleLink}
          onToggleStripFlag={(chId, flag) =>
            updateChannelWithLink(chId, (c) => {
              if (flag === 'phantom48v') {
                return c.kind === 'input' ? { phantom48v: !c.phantom48v } : {};
              }
              return { [flag]: !c[flag] };
            })
          }
          onFaderChange={handleFaderChange}
          onDriveFaderChange={handleDriveFaderChange}
          onDriveToggleMute={handleDriveToggleMute}
          onDriveToggleSolo={handleDriveToggleSolo}
          onDriveTogglePolarity={handleDriveTogglePolarity}
          onOpenDriveRack={() => setActiveLcdPage('MATRIX')}
          onOpenDrivePopup={(wayId) => setDrivePopupWayId(wayId)}
          onRegisterDriveMeterRef={registerDriveMeterRef}
          onToggleSof={handleToggleSof}
          onExitSof={handleExitSof}
          onSaveCurrentScene={handleSaveCurrentScene}
          onLoadScene={handleLoadScene}
          onToggleMuteGroup={handleToggleMuteGroup}
          onRegisterMeterRef={registerMeterRef}
          onOpenChannelPopup={(chId) => {
            setSelectedChId(chId);
            const target = channels.find((c) => c.id === chId);
            if (target?.isMaster) {
              setMasterDspPopupOpen(true);
            } else if (target?.kind === 'fx' && chId >= 33 && chId <= 36) {
              setFxPopupSlotId((chId - 32) as FxSlotId);
            } else {
              setPopupChId(chId);
            }
          }}
        />
      </div>

      <Suspense fallback={null}>
      {fxPopupSlotId !== null && (() => {
        const fxCh = channels.find((c) => c.id === 32 + fxPopupSlotId);
        const slot = fxRackState.slots[fxPopupSlotId];
        if (!fxCh || !slot) return null;
        const activeMicTarget =
          channels.find((c) => c.id === selectedChId && c.kind === 'input')?.id ??
          channels.find((c) => c.kind === 'input' && (c.inputSource === 'USB' || c.inputSource === 'MIC'))?.id ??
          channels.find((c) => c.id === 8 && c.kind === 'input')?.id ??
          1;
        return (
          <FxSlotPopup
            slotId={fxPopupSlotId}
            slot={slot}
            allSlots={fxRackState.slots}
            inputChannels={channels}
            activeChannelId={activeMicTarget}
            fxChannel={fxCh}
            onClose={() => setFxPopupSlotId(null)}
            onSwitchSlot={(sid) => {
              setSelectedChId(32 + sid);
              setFxPopupSlotId(sid);
              setFxRackState((p) => ({ ...p, activeSlot: sid }));
            }}
            onUpdateSlot={(sid, patch) => {
              ensureAudio();
              setFxRackState((p) => {
                const cur = p.slots[sid];
                const resolved = typeof patch === 'function' ? patch(cur) : patch;
                return { ...p, slots: { ...p.slots, [sid]: { ...cur, ...resolved } } };
              });
            }}
            onUpdateFxChannel={(chId, patch) => {
              ensureAudio();
              setChannels((prev) => prev.map((c) => (c.id === chId ? { ...c, ...patch } : c)));
            }}
            onUpdateChannelSend={(chId, slotIdx, pct) => {
              ensureAudio();
              updateChannelWithLink(chId, (c) => syncChannelFxSendPatch(c, pct, slotIdx));
            }}
            onUpdateReturnFader={handleFaderChange}
            onToggleReturnMute={handleToggleMute}
            onOpenFullRack={(sid) => {
              setFxRackState((p) => ({ ...p, activeSlot: sid }));
              setActiveLcdPage('EFFECTS');
            }}
          />
        );
      })()}

      {drivePopupWayId !== null && (
        <DriveCrossoverPopup
          driveRack={driveRackState}
          initialWayId={drivePopupWayId}
          onEnsureAudio={ensureAudio}
          onClose={() => setDrivePopupWayId(null)}
          onUpdateDriveRack={(updater) => {
            ensureAudio();
            setDriveRackState((prev) => updater(prev));
          }}
        />
      )}

      {remoteModalOpen && (
        <RemoteSyncModal
          enabled={remoteSyncEnabled}
          role={remoteSyncRole}
          status={remoteSyncStatus}
          clientCount={remoteClientCount}
          lastSyncAt={remoteLastSyncAt}
          errorText={remoteErrorText}
          localInterfaces={remoteInterfaces}
          onToggleEnabled={() => setRemoteSyncEnabled((v) => !v)}
          onChangeRole={(r) => setRemoteSyncRole(r)}
          onRefreshInfo={() => void refreshRemoteInfo()}
          onOpenMobileView={() => setMobileRemoteOpen(true)}
          onClose={() => setRemoteModalOpen(false)}
        />
      )}

      {mobileRemoteOpen && (
        <MobileRemoteView
          channels={channels}
          driveRack={driveRackState}
          activeScene={currentSceneSlot}
          syncStatus={remoteSyncStatus}
          clientCount={remoteClientCount}
          onFaderChange={handleFaderChange}
          onToggleMute={handleToggleMute}
          onToggleSolo={handleToggleSolo}
          onDriveFaderChange={handleDriveFaderChange}
          onDriveToggleMute={handleDriveToggleMute}
          onDriveTogglePolarity={handleDriveTogglePolarity}
          onLoadScene={handleLoadScene}
          onOpenFullConsole={() => setMobileRemoteOpen(false)}
        />
      )}

      {masterDspPopupOpen && (() => {
        const masterCh = channels.find((c) => c.isMaster);
        if (!masterCh) return null;
        return (
          <MasterDspPopup
            masterChannel={masterCh}
            channels={channels}
            roomEqActive={roomEqActive}
            proQBands={proQBands}
            onUpdateProQBands={(nextBands) => {
              ensureAudio();
              setRoomEqActive(true);
              setProQBands(nextBands);
            }}
            onToggleRoomEq={() => setRoomEqActive((v) => !v)}
            onUpdateMaster={(patch) => updateChannelWithLink(masterCh.id, () => patch)}
            onResetMasterEqFlat={() =>
              updateChannelWithLink(masterCh.id, (c) => ({
                eqOn: true,
                eqBands: {
                  low: { ...c.eqBands.low, gain: 0 },
                  lomid: { ...c.eqBands.lomid, gain: 0 },
                  himid: { ...c.eqBands.himid, gain: 0 },
                  high: { ...c.eqBands.high, gain: 0 },
                },
                eq15Gains: new Array(15).fill(0),
              }))
            }
            onClose={() => setMasterDspPopupOpen(false)}
            onOpenChannelSettings={() => {
              setMasterDspPopupOpen(false);
              setSelectedChId(masterCh.id);
              setPopupChId(masterCh.id);
            }}
            onRegisterLiveTick={(cb) => {
              masterDspTickRef.current = cb;
            }}
          />
        );
      })()}

      {popupChId !== null && (() => {
        const popupCh = channels.find((c) => c.id === popupChId);
        if (!popupCh) return null;
        const popupPartner = getLinkPartner(channels, popupCh);
        return (
          <FaderChannelPopup
            channel={popupCh}
            partner={popupPartner}
            allChannels={channels}
            onSwitchChannel={(id) => {
              setSelectedChId(id);
              setPopupChId(id);
            }}
            onClose={() => setPopupChId(null)}
            onRename={(chId, name) =>
              setChannels((prev) => prev.map((c) => (c.id === chId ? { ...c, name } : c)))
            }
            onSetCustomColor={(chId, customColor) =>
              setChannels((prev) => prev.map((c) => (c.id === chId ? { ...c, customColor } : c)))
            }
            onSetIcon={(chId, icon: StripIconKey | null) =>
              setChannels((prev) => prev.map((c) => (c.id === chId ? { ...c, icon } : c)))
            }
            onSetInputSource={(chId, src) => {
              updateChannelWithLink(chId, () => ({ inputSource: src }));
              if (src === 'MIC') {
                if (!selectedAudioDeviceId) {
                  showToast('Chưa có Soundcard Input đang cắm để mở MIC');
                } else {
                  void routeDeviceStreamToChannel(selectedAudioDeviceId, usbActiveLabel || 'Soundcard', chId);
                }
              }
            }}
            onToggleLink={handleToggleLink}
            onUpdateChannel={(chId, patch) => updateChannelWithLink(chId, () => patch)}
            onUpdatePreamp={handleUpdatePreamp}
            onResetFaderUnity={(chId) => handleFaderChange(chId, 82)}
            onOpenEqRta={(chId) => {
              setSelectedChId(chId);
              setActiveLcdPage('METERS');
              setPopupChId(null);
            }}
          />
        );
      })()}
      </Suspense>

      <ConsoleModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        hwState={hwState}
        audioDevices={audioDevices}
        selectedAudioDeviceId={selectedAudioDeviceId}
        selectedChannel={selectedChannel}
        winAudioProfile={winAudioProfile}
        audioBufferSamples={audioBufferSamples}
        customLatencyMs={customLatencyMs}
        winSplitMode={winSplitMode}
        autoHotplug={autoHotplug}
        audioBusy={audioBusy}
        audioTelemetry={audioTelemetry}
        onChangeWinAudioProfile={handleChangeWinAudioProfile}
        onChangeAudioBufferSamples={handleChangeAudioBufferSamples}
        onChangeCustomLatencyMs={handleChangeCustomLatencyMs}
        onApplyAudioLatencyNow={() => void handleApplyAudioLatencyNow()}
        onQuickLowLatency={handleQuickLowLatency}
        onChangeWinSplitMode={(mode) => {
          setWinSplitMode(mode);
          if (usbAudioActive && selectedAudioDeviceId && audioEngine.splitInputRoutes.has(selectedAudioDeviceId)) {
            if (audioConnectLockRef.current) {
              showToast('Đang xử lý kết nối soundcard, vui lòng chờ...');
              return;
            }
            const activeRoute = audioEngine.splitInputRoutes.get(selectedAudioDeviceId);
            const devLabel = activeRoute?.label || usbActiveLabel || 'USB Audio';
            const devCh = activeRoute?.routedChannels[0] ?? selectedChId;
            audioEngine.stopInputDeviceByDeviceId(selectedAudioDeviceId);
            void new Promise((r) => setTimeout(r, 120)).then(() =>
              routeDeviceStreamToChannel(
                selectedAudioDeviceId,
                devLabel,
                devCh,
                mode,
                { profile: audioEngine.preferredProfile, bufferSamples: audioEngine.preferredBufferSamples },
              ),
            );
          }
        }}
        onToggleAutoHotplug={() => setAutoHotplug((v) => !v)}
        onOpenWinSoundSettings={() => {
          const isMac = /mac/i.test(navigator.platform || navigator.userAgent || '');
          if (isMac && window.htnproxDesktop?.openMacAudioMidiSetup) {
            void window.htnproxDesktop.openMacAudioMidiSetup();
          } else if (window.htnproxDesktop?.openWinSoundSettings) {
            void window.htnproxDesktop.openWinSoundSettings();
          } else {
            showToast(
              isMac
                ? 'Trên macOS: mở Spotlight gõ "Audio MIDI Setup" để cấu hình 48kHz'
                : 'Trên Windows: nhấn Win+R gõ "mmsys.cpl" để chỉnh 48000 Hz / 24-bit',
            );
          }
        }}
        onScanUsbDevices={() => void scanAudioDevices()}
        onSelectAudioDevice={(id) => {
          setSelectedAudioDeviceId(id);
          const found = audioDevices.find((d) => d.deviceId === id);
          if (id) void routeDeviceStreamToChannel(id, found?.shortLabel || 'USB Audio');
        }}
        onUpdateHwState={(patch) => {
          setHwState((p) => ({ ...p, ...patch }));
          if (patch.midiLearnActive) {
            armedMidiTargetRef.current = { chId: selectedChId, target: midiLearnTarget };
            void handleScanMidi();
          }
        }}
        onToggleLan={() => void handleToggleLan()}
        onToggleWifi={handleToggleWifi}
        onDownloadOscBridge={() => {
          triggerTextDownload(
            'osc_bridge.js',
            buildOscBridgeScript(hwState.lanIp, hwState.lanPort, 8080),
          );
          showToast('Đã tải file osc_bridge.js (Node.js WS <-> UDP Bridge)');
        }}
        onDownloadMacCommand={() =>
          triggerTextDownload(
            'HTNproX_Build_Mac_DMG.command',
            `#!/bin/bash\nset -e\necho "============================================================"\necho " HTNproX X32 - Tao File Cai Dat .DMG & .ZIP cho macOS"\necho "============================================================"\nDIR="$(cd "$(dirname "$0")" && pwd)"\ncd "$DIR"\nif [ -f "HTNproX-X32-Source/scripts/build-mac.sh" ]; then\n  bash "HTNproX-X32-Source/scripts/build-mac.sh"\n  exit $?\nfi\nif [ -f "scripts/build-mac.sh" ]; then\n  bash "scripts/build-mac.sh"\n  exit $?\nfi\necho "[HUONG DAN] Hay giai nen file HTNproX-X32-Offline.zip vao cung thu muc nay roi chay lai!"\nread -r -p "Nhan Enter de dong..." _\n`,
          )
        }
        onDownloadWinExeBuilder={() =>
          triggerTextDownload(
            'HTNproX_Build_Win_EXE.bat',
            `@echo off\r\nchcp 65001 >nul\r\necho ============================================================\r\necho  HTNproX X32 - Tao File Cai Dat .EXE cho Windows 7/8/10/11\r\necho ============================================================\r\ncd /d "%~dp0"\r\nif exist "HTNproX-X32-Source\\scripts\\build-win7.bat" (\r\n  call "HTNproX-X32-Source\\scripts\\build-win7.bat"\r\n  exit /b %errorlevel%\r\n)\r\nif exist "scripts\\build-win7.bat" (\r\n  call "scripts\\build-win7.bat"\r\n  exit /b %errorlevel%\r\n)\r\necho [HUONG DAN] Hay giai nen file HTNproX-X32-Offline.zip vao cung thu muc nay roi chay lai!\r\npause\r\n`,
          )
        }
        onDownloadOfflineHtml={() => {
          const a = document.createElement('a');
          a.href = '/downloads/HTNproX-X32-Offline.zip';
          a.download = 'HTNproX-X32-Offline.zip';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }}
        onDownloadStandaloneHtml={() => {
          const a = document.createElement('a');
          a.href = '/downloads/HTNproX_X32_32CH_Offline.html';
          a.download = 'HTNproX_X32_32CH_Offline.html';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }}
        licenseState={licenseState}
        onActivateLicense={(serialRaw, codeRaw) => {
          const res = verifyOfflineLicenseKey(serialRaw, codeRaw, licenseState.serial);
          const cleanCode = (codeRaw || '').trim().toUpperCase();
          if (res.valid) {
            const next: LicenseState = { activated: true, serial: res.serial, activationCode: cleanCode };
            setLicenseState(next);
            try {
              localStorage.setItem(LICENSE_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
            showToast('Kích hoạt thành công! Đã mở khóa EQ/RTA, Effects & Auto FBE.');
            return { ok: true, msg: 'Kích hoạt thành công! Đã mở khóa EQ/RTA, Effects & Auto FBE.' };
          }
          return { ok: false, msg: `Mã kích hoạt chưa khớp cho Serial ${res.serial}.` };
        }}
        onDeactivateLicense={() => {
          const next: LicenseState = { activated: false, serial: licenseState.serial, activationCode: '' };
          setLicenseState(next);
          setAutoFbeActive(false);
          try {
            localStorage.removeItem(LICENSE_KEY);
          } catch {
            // ignore
          }
          showToast('Đã khóa lại Key Offline.');
        }}
        onOpenModal={(m) => setActiveModal(m)}
      />
    </div>
  );
}
