import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from './audio/audioEngine';
import { midiController } from './audio/midiEngine';
import { wifiOscClient } from './audio/oscClient';
import { StripMeterHandles } from './components/FaderStrip';
import { LeftConsoleDeck } from './components/LeftConsoleDeck';
import { MasterDock } from './components/MasterDock';
import { ActiveModalType, ConsoleModals } from './components/Modals';
import { LcdViewport } from './components/lcd/LcdViewport';
import { MeterTickPayload } from './components/lcd/MetersHomeView';
import {
  CH_15_EQ_FREQS,
  GEQ_31_FREQS,
  HEATER_PRESETS_ORDER,
  MASTER_CH_ID,
  createInitialChannels,
  createInitialFxRackState,
  createInitialGeqState,
  createInitialProQBands,
  createInitialXtecState,
} from './data/consolePresets';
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
  FullShowPayload,
  FxRackState,
  FxSlotId,
  FxSlotState,
  GeqState,
  GlobalParams,
  HeaterState,
  HwConnectionState,
  LcdPageId,
  LicenseState,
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
      getSystemInfo?: () => Promise<{ platform: string; arch: string; release: string; electronVersion: string }>;
    };
  }
}
import {
  DEFAULT_RECALL_SCOPE,
  applyFeedbackCutToChannel,
  applySceneWithScope,
  buildChannelStripPresetPatch,
  buildOscBridgeScript,
  buildVocalChainPatch,
  clearChannelFbeAndRestoreEq15,
  computeDelayMsFromBpm,
  computeLogRtaSpectrum,
  computeSubAlignCorrelation,
  decodeOscMessage,
  encodeOscMessage,
  formatHzCompact,
  generateSerialFromDevice,
  getBpmDivisionMultiplier,
  getLinkPartner,
  getMuteGroupChannelIds,
  normalizeSceneName,
  parseOscParamUpdate,
  scoreAudioInputDevice,
  toggleChannelFbeNotch,
  upsertMultiInputRoute,
  upsertMultiOutputRoute,
  validateOscHost,
  validateOscPort,
  verifyOfflineLicenseKey,
} from './utils/dspMath';
import {
  SHOW_MACRO_PRESETS,
  applyFxSlotPatchFromAgent,
  buildChannelDynamicsPatchFromAgent,
  buildChannelMixPatchFromAgent,
  buildChannelPeqPatchFromAgent,
  buildConsoleSnapshot,
  buildMasterGeqPatchFromAgent,
  buildOscSyncPacketsForChannels,
  buildXtecPatchFromAgent,
  clampNum,
  createMacroActionList,
} from './utils/aiConsoleAgent';

const AUTOSAVE_KEY = 'htnprox_autosave_v1';
const ECO_KEY = 'htnprox_eco_cpu_v1';
const LICENSE_KEY = 'htnprox_offline_license_v1';
const MIDI_BINDINGS_KEY = 'htnprox_midi_bindings_v1';
const AI_CHAT_STORAGE_KEY = 'htnprox_ai_chat_v1';
const AI_PERMISSIONS_KEY = 'htnprox_ai_permissions_v1';
const SCENE_NAMES_KEY = 'htnprox_scene_names_v1';

const DEFAULT_AI_PERMISSIONS: AiNetworkPermissions = {
  autoDirectOnOnline: true,
  allowConsoleDirectWrite: true,
  allowOscLanWifiBridge: true,
  allowWebSearchGrounding: true,
};

function loadInitialAiPermissions(): AiNetworkPermissions {
  try {
    const raw = localStorage.getItem(AI_PERMISSIONS_KEY);
    if (!raw) return DEFAULT_AI_PERMISSIONS;
    const parsed = JSON.parse(raw) as Partial<AiNetworkPermissions>;
    return {
      autoDirectOnOnline:
        typeof parsed.autoDirectOnOnline === 'boolean'
          ? parsed.autoDirectOnOnline
          : DEFAULT_AI_PERMISSIONS.autoDirectOnOnline,
      allowConsoleDirectWrite:
        typeof parsed.allowConsoleDirectWrite === 'boolean'
          ? parsed.allowConsoleDirectWrite
          : DEFAULT_AI_PERMISSIONS.allowConsoleDirectWrite,
      allowOscLanWifiBridge:
        typeof parsed.allowOscLanWifiBridge === 'boolean'
          ? parsed.allowOscLanWifiBridge
          : DEFAULT_AI_PERMISSIONS.allowOscLanWifiBridge,
      allowWebSearchGrounding:
        typeof parsed.allowWebSearchGrounding === 'boolean'
          ? parsed.allowWebSearchGrounding
          : DEFAULT_AI_PERMISSIONS.allowWebSearchGrounding,
    };
  } catch {
    return DEFAULT_AI_PERMISSIONS;
  }
}

interface NavigatorConnectionLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (event: string, cb: () => void) => void;
  removeEventListener?: (event: string, cb: () => void) => void;
}

function readNavigatorConnectionSnapshot(): {
  connectionKind: string;
  effectiveType?: string;
  downlinkMbps?: number;
  rttMs?: number;
} {
  if (typeof navigator === 'undefined') {
    return { connectionKind: 'offline' };
  }
  const nav = navigator as Navigator & {
    connection?: NavigatorConnectionLike;
    mozConnection?: NavigatorConnectionLike;
    webkitConnection?: NavigatorConnectionLike;
  };
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!navigator.onLine) {
    return { connectionKind: 'offline' };
  }
  const kind = conn?.type || (conn?.effectiveType ? `wifi/lan (${conn.effectiveType})` : 'wifi/lan');
  return {
    connectionKind: kind,
    effectiveType: conn?.effectiveType,
    downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
    rttMs: typeof conn?.rtt === 'number' ? conn.rtt : undefined,
  };
}

interface ConsoleUndoSnapshot {
  channels: MixerChannel[];
  geqState: GeqState;
  muteGroups: boolean[];
  xtecState: XtecState;
  fxRackState: FxRackState;
}

const LCD_PAGE_CYCLE: LcdPageId[] = [
  'METERS',
  'HOME',
  'ROUTING',
  'SETUP',
  'LIBRARY',
  'EFFECTS',
  'AUTOFBE',
  'MUTEG',
  'UTILITY',
  'AI_AGENT',
];

function loadInitialLicense(): LicenseState {
  const defaultSerial = generateSerialFromDevice();
  try {
    const raw = localStorage.getItem(LICENSE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LicenseState>;
      if (parsed && parsed.activated && parsed.serial && parsed.activationCode) {
        const check = verifyOfflineLicenseKey(parsed.serial, parsed.activationCode, defaultSerial);
        if (check.valid) {
          return {
            activated: true,
            serial: check.serial,
            activationCode: parsed.activationCode.trim().toUpperCase(),
          };
        }
      }
    }
  } catch {
    // ignore storage read error
  }
  return {
    activated: false,
    serial: defaultSerial,
    activationCode: '',
  };
}

function loadAutosave(): Partial<FullShowPayload> | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<FullShowPayload>;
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
  const [lcdExpanded, setLcdExpanded] = useState(false);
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
  const [pinkNoiseActive, setPinkNoiseActive] = useState(false);
  const [testSignalMode, setTestSignalMode] = useState<TestSignalMode | null>(null);
  const [testSignalLevelDb, setTestSignalLevelDb] = useState<number>(-24);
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
  const [isBandSynthPlaying, setIsBandSynthPlaying] = useState(false);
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
      return localStorage.getItem(ECO_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [licenseState, setLicenseState] = useState<LicenseState>(() => loadInitialLicense());
  const [copiedChannel, setCopiedChannel] = useState<Partial<MixerChannel> | null>(null);
  const [heaterUndoMap, setHeaterUndoMap] = useState<Record<number, HeaterState[]>>({});
  const [consoleUndoStack, setConsoleUndoStack] = useState<ConsoleUndoSnapshot[]>([]);
  const [consoleRedoStack, setConsoleRedoStack] = useState<ConsoleUndoSnapshot[]>([]);
  const lastUndoPushMsRef = useRef<number>(0);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>(() => {
    try {
      const raw = localStorage.getItem(AI_CHAT_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AiChatMessage[]).slice(-30) : [];
    } catch {
      return [];
    }
  });
  const [aiIsRunning, setAiIsRunning] = useState(false);
  const [aiThinkingLevel, setAiThinkingLevel] = useState<AiThinkingLevel>('medium');
  const [aiAutoApply, setAiAutoApply] = useState(true);
  const [aiPermissions, setAiPermissions] = useState<AiNetworkPermissions>(loadInitialAiPermissions);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [navConnection, setNavConnection] = useState(readNavigatorConnectionSnapshot);
  const [serverNetInfo, setServerNetInfo] = useState<{
    serverReachable: boolean;
    hasGeminiKey: boolean;
    localInterfaces: { name: string; address: string; subnetPrefix: string }[];
  }>({
    serverReachable: false,
    hasGeminiKey: false,
    localInterfaces: [],
  });

  useEffect(() => {
    try {
      localStorage.setItem(AI_PERMISSIONS_KEY, JSON.stringify(aiPermissions));
    } catch {
      // ignore storage quota errors
    }
  }, [aiPermissions]);

  useEffect(() => {
    try {
      if (aiMessages.length === 0) {
        localStorage.removeItem(AI_CHAT_STORAGE_KEY);
      } else {
        localStorage.setItem(AI_CHAT_STORAGE_KEY, JSON.stringify(aiMessages.slice(-30)));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [aiMessages]);
  const [aiUndoStack, setAiUndoStack] = useState<
    {
      channels: MixerChannel[];
      fxRackState: FxRackState;
      geqState: GeqState;
      xtecState: XtecState;
      autoFbeActive: boolean;
      autoDucking: boolean;
      bpm: number;
    }[]
  >([]);
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [audioDevices, setAudioDevices] = useState<ScannedAudioDevice[]>([]);
  const [outputDevices, setOutputDevices] = useState<ScannedOutputDevice[]>([]);
  const [multiInputRoutes, setMultiInputRoutes] = useState<MultiInputRoute[]>([]);
  const [multiOutputRoutes, setMultiOutputRoutes] = useState<MultiOutputRoute[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState<string>(
    savedShow?.usbAudioPrefs?.preferredDeviceId || '',
  );
  const [winAudioProfile, setWinAudioProfile] = useState<WinAudioProfile>(
    savedShow?.usbAudioPrefs?.winProfile || 'WASAPI_48K',
  );
  const [winSplitMode, setWinSplitMode] = useState<WinSoundcardMode>(
    savedShow?.usbAudioPrefs?.splitMode || 'STEREO_SPLIT',
  );
  const [autoHotplug, setAutoHotplug] = useState<boolean>(
    savedShow?.usbAudioPrefs?.autoHotplug ?? true,
  );
  const [usbAudioActive, setUsbAudioActive] = useState(false);
  const [usbActiveLabel, setUsbActiveLabel] = useState('');
  const [muteDefaultOut, setMuteDefaultOut] = useState<boolean>(
    savedShow?.usbAudioPrefs?.muteDefaultMasterOnExternalOut ?? false,
  );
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
  const lcdTickCbRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const lcdPeakTextRef = useRef<HTMLSpanElement | null>(null);
  const lcdClipBadgeRef = useRef<HTMLButtonElement | null>(null);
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
    ecoCpuMode,
    aiPermissions,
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
    ecoCpuMode,
    aiPermissions,
    hwState,
  };

  const refreshAiNetworkStatus = useCallback(async () => {
    const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setBrowserOnline(onlineNow);
    setNavConnection(readNavigatorConnectionSnapshot());

    const hasHttpApi = typeof window !== 'undefined' && window.location?.protocol?.startsWith('http');
    if (!hasHttpApi) {
      setServerNetInfo((prev) => ({ ...prev, serverReachable: false }));
      return;
    }

    try {
      const res = await fetch('/api/network/status', { cache: 'no-store' });
      if (!res.ok) {
        setServerNetInfo((prev) => ({ ...prev, serverReachable: false }));
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        hasGeminiKey?: boolean;
        localInterfaces?: { name: string; address: string; subnetPrefix: string }[];
      };
      setServerNetInfo({
        serverReachable: Boolean(data?.ok),
        hasGeminiKey: Boolean(data?.hasGeminiKey),
        localInterfaces: Array.isArray(data?.localInterfaces) ? data.localInterfaces : [],
      });
    } catch {
      setServerNetInfo((prev) => ({ ...prev, serverReachable: false }));
    }
  }, []);

  useEffect(() => {
    void refreshAiNetworkStatus();

    const handleOnline = () => {
      setBrowserOnline(true);
      setNavConnection(readNavigatorConnectionSnapshot());
      if (stateRef.current.aiPermissions.autoDirectOnOnline) {
        setAiAutoApply(true);
        showToast('Đã kết nối Wi-Fi/LAN — AI Agent tự bật quyền thực thi trực tiếp');
      }
      void refreshAiNetworkStatus();
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      setNavConnection(readNavigatorConnectionSnapshot());
      void refreshAiNetworkStatus();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const nav = navigator as Navigator & {
      connection?: NavigatorConnectionLike;
      mozConnection?: NavigatorConnectionLike;
      webkitConnection?: NavigatorConnectionLike;
    };
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    const handleConnChange = () => {
      setNavConnection(readNavigatorConnectionSnapshot());
    };
    conn?.addEventListener?.('change', handleConnChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      conn?.removeEventListener?.('change', handleConnChange);
    };
  }, [refreshAiNetworkStatus, showToast]);

  useEffect(() => {
    if (aiPermissions.autoDirectOnOnline && (browserOnline || hwState.lanConnected || hwState.wifiConnected)) {
      setAiAutoApply(true);
    }
  }, [aiPermissions.autoDirectOnOnline, browserOnline, hwState.lanConnected, hwState.wifiConnected]);

  const aiNetworkStatus: AiNetworkTelemetry = {
    browserOnline,
    connectionKind: navConnection.connectionKind,
    effectiveType: navConnection.effectiveType,
    downlinkMbps: navConnection.downlinkMbps,
    rttMs: navConnection.rttMs,
    lanOscConnected: hwState.lanConnected,
    lanStatus: hwState.lanStatus,
    lanIp: hwState.lanIp,
    lanPort: hwState.lanPort,
    lanLatencyMs: hwState.lanLatencyMs,
    wifiOscConnected: hwState.wifiConnected,
    wifiStatus: hwState.wifiStatus,
    wifiSsid: hwState.wifiSsid,
    wifiHost: hwState.wifiHost,
    wifiLatencyMs: hwState.wifiLatencyMs,
    localInterfaces: serverNetInfo.localInterfaces,
    serverReachable: serverNetInfo.serverReachable,
    hasGeminiKey: serverNetInfo.hasGeminiKey,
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
          prev!.monoSum === monoSumActive &&
          prev!.licenseActivated === licenseState.activated,
        skipFxRack:
          Boolean(prev) &&
          prev!.fxRack === fxRackState &&
          prev!.licenseActivated === licenseState.activated,
      },
    );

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
    };
  }, [channels, xtecState, fxRackState, geqState, proQBands, roomEqActive, globalParams, talkbackActive, monoSumActive, licenseState.activated]);

  // Body ECO class sync
  useEffect(() => {
    document.body.classList.toggle('eco-mode', ecoCpuMode);
    try {
      localStorage.setItem(ECO_KEY, ecoCpuMode ? '1' : '0');
    } catch {
      // ignore
    }
  }, [ecoCpuMode]);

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

      const tSec = ts * 0.001;
      let maxMasterPct = 6;
      const pollAllForLcd = s.activeLcdPage === 'UTILITY';
      let masterUnmuted = false;
      for (let i = s.channels.length - 1; i >= 0; i--) {
        if (s.channels[i].isMaster) {
          masterUnmuted = !s.channels[i].mute;
          break;
        }
      }

      for (let idx = 0; idx < s.channels.length; idx++) {
        const ch = s.channels[idx];
        const handles = stripMeterRefs.current.get(ch.id);
        const isNeededForLcd =
          pollAllForLcd ||
          ch.id === s.selectedChId ||
          ch.isMaster ||
          (s.activeLcdPage === 'EFFECTS' && ch.id >= 33 && ch.id <= 36);

        if (!handles && !isNeededForLcd) continue;

        let lvl = 6;
        let gr = 0;
        const chain = running ? audioEngine.chains.get(ch.id) : undefined;
        if (running && chain && !ch.mute) {
          chain.analyser.getByteFrequencyData(chain.fftData);
          let sum = 0;
          for (let i = 0; i < 32; i++) sum += chain.fftData[i];
          lvl = Math.min(100, Math.max(6, (sum / 32 / 255) * 145));
          if (ch.compOn) {
            const red = Math.abs(chain.comp.reduction || 0);
            gr = Math.min(100, (red / 14) * 100);
          }
        } else if (running && !ch.mute && ch.kind !== 'input' && ch.kind !== 'fx') {
          lvl = Math.min(92, (ch.fader / 100) * 62 + Math.sin(tSec * 4 + ch.id) * 6);
        } else if (!running && !ch.mute && ch.id <= 16 && masterUnmuted) {
          lvl = 6 + (ch.fader / 100) * 4;
        }

        if (ch.isMaster) {
          if (running && audioEngine.masterAnalyser && !ch.mute) {
            audioEngine.masterAnalyser.getByteFrequencyData(audioEngine.masterFft);
            let sum = 0;
            for (let i = 0; i < 48; i++) sum += audioEngine.masterFft[i];
            lvl = Math.min(100, Math.max(8, (sum / 48 / 255) * 145));
          } else {
            lvl = running && !ch.mute ? Math.min(95, (ch.fader / 100) * 68) : 6;
          }
          maxMasterPct = lvl;
        }

        chLevels.set(ch.id, lvl);
        chGrs.set(ch.id, gr);

        if (handles) {
          const rounded = Math.max(4, Math.min(100, Math.round(lvl)));
          if (lastDomPct.get(ch.id) !== rounded) {
            lastDomPct.set(ch.id, rounded);
            const pctStr = `${rounded}%`;
            if (handles.tel) handles.tel.style.height = pctStr;
            if (handles.rail) handles.rail.style.height = pctStr;
            if (handles.slot) handles.slot.style.height = pctStr;
          }
        }
      }

      const rtDyn = running
        ? audioEngine.processRealtimeDynamics(s.channels, ts, {
            autoDucking: s.autoDucking,
            duckDepthDb: 10,
          })
        : {
            peakDb: -36,
            rmsDb: -38.4,
            leftPct: 6,
            rightPct: 6,
            correlation: 1,
            gateClosedMap: emptyGateMap,
            duckingActive: false,
            masterLimiterGrDb: 0,
          };

      if (rtDyn.duckingActive !== duckingActiveRef.current) {
        duckingActiveRef.current = rtDyn.duckingActive;
        setDuckingActive(rtDyn.duckingActive);
      }

      const selLvl = chLevels.get(s.selectedChId) ?? 8;
      const selGr = chGrs.get(s.selectedChId) ?? 0;
      const selCh = s.channels.find((c) => c.id === s.selectedChId);
      const selGateClosed = rtDyn.gateClosedMap.get(s.selectedChId) ?? false;

      const prePct = Math.max(6, Math.round(selLvl));
      if (preampMeterRef.current && prePct !== lastPreampPct) {
        lastPreampPct = prePct;
        preampMeterRef.current.style.height = `${prePct}%`;
      }
      const gateStr = selCh?.gateOn && (!running || selGateClosed) ? '72%' : '0%';
      if (gateGrRef.current && gateStr !== lastGatePct) {
        lastGatePct = gateStr;
        gateGrRef.current.style.height = gateStr;
      }
      const dynPct = Math.round(selGr);
      if (dynGrRef.current && dynPct !== lastDynPct) {
        lastDynPct = dynPct;
        dynGrRef.current.style.height = `${dynPct}%`;
      }

      const tpDbNum = running ? Math.max(-60, Math.min(0.5, rtDyn.peakDb)) : -36;
      const lufsNum = running ? Math.max(-62, Math.min(-0.5, rtDyn.rmsDb - 0.6)) : -38.4;

      if (running && tpDbNum > masterPeakHoldDbRef.current) {
        masterPeakHoldDbRef.current = tpDbNum;
      }
      if (lcdPeakTextRef.current) {
        const displayPeak = running ? masterPeakHoldDbRef.current : -36.0;
        const text = `${displayPeak > -60 ? displayPeak.toFixed(1) : '-∞'} dB`;
        if (lcdPeakTextRef.current.textContent !== text) {
          lcdPeakTextRef.current.textContent = text;
        }
      }
      if (lcdClipBadgeRef.current) {
        const clipped = running && masterPeakHoldDbRef.current > -0.3;
        lcdClipBadgeRef.current.dataset.clip = clipped ? '1' : '0';
      }

      lcdTickCbRef.current?.({
        tpDb: `${tpDbNum.toFixed(1)} dBTP`,
        lufsStr: lufsNum.toFixed(1),
        isClip: tpDbNum > -0.3,
        masterLevelPct: maxMasterPct,
        masterLPct: running ? rtDyn.leftPct : maxMasterPct,
        masterRPct: running ? rtDyn.rightPct : maxMasterPct,
        phaseCorr: running ? rtDyn.correlation : 1,
        masterGrDb: running ? rtDyn.masterLimiterGrDb : 0,
        selectedInPct: Math.min(100, selLvl * 0.92),
        selectedOutPct: selLvl,
        selectedGrPct: selGr,
        chLevels,
        chGrs,
      });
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
    });
  }, []);

  const registerMeterRef = useCallback((chId: number, handles: StripMeterHandles | null) => {
    if (handles) stripMeterRefs.current.set(chId, handles);
    else stripMeterRefs.current.delete(chId);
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
            return nextCh;
          }
          if (partner && c.id === partner.id) {
            const patch = updater(target!);
            const mirror: Partial<MixerChannel> = {};
            if (patch.fader !== undefined) mirror.fader = patch.fader;
            if (patch.mute !== undefined) mirror.mute = patch.mute;
            if (patch.solo !== undefined) mirror.solo = patch.solo;
            if (patch.gain !== undefined) mirror.gain = patch.gain;
            if (patch.eqOn !== undefined) mirror.eqOn = patch.eqOn;
            if (patch.eqModel !== undefined) mirror.eqModel = patch.eqModel;
            if (patch.eqBands !== undefined) mirror.eqBands = patch.eqBands;
            if (patch.eq15Gains !== undefined) mirror.eq15Gains = patch.eq15Gains;
            if (patch.hpfOn !== undefined) mirror.hpfOn = patch.hpfOn;
            if (patch.hpfFreq !== undefined) mirror.hpfFreq = patch.hpfFreq;
            if (patch.lpfOn !== undefined) mirror.lpfOn = patch.lpfOn;
            if (patch.lpfFreq !== undefined) mirror.lpfFreq = patch.lpfFreq;
            if (patch.gateOn !== undefined) mirror.gateOn = patch.gateOn;
            if (patch.gateThr !== undefined) mirror.gateThr = patch.gateThr;
            if (patch.compOn !== undefined) mirror.compOn = patch.compOn;
            if (patch.compThr !== undefined) mirror.compThr = patch.compThr;
            if (patch.sends !== undefined) mirror.sends = patch.sends;
            if (patch.fxSend !== undefined) mirror.fxSend = patch.fxSend;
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
      if (upd.kind === 'ch_fader' && upd.chId !== undefined && upd.faderPct !== undefined) {
        const fader = upd.faderPct;
        setChannels((prev) => prev.map((c) => (c.id === upd.chId ? { ...c, fader } : c)));
      } else if (upd.kind === 'ch_mute' && upd.chId !== undefined && upd.muted !== undefined) {
        const mute = upd.muted;
        setChannels((prev) => prev.map((c) => (c.id === upd.chId ? { ...c, mute } : c)));
      } else if (upd.kind === 'ch_pan' && upd.chId !== undefined && upd.pan !== undefined) {
        const pan = upd.pan;
        setChannels((prev) => prev.map((c) => (c.id === upd.chId ? { ...c, pan } : c)));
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

  const syncChannelsToOsc = useCallback(
    (targetIds?: number[], notifyIfDisconnected = false) => {
      const s = stateRef.current;
      const hasTransport = s.hwState.lanConnected || wifiOscClient.isConnected;
      if (!hasTransport) {
        if (notifyIfDisconnected) {
          showToast('Chưa mở kết nối LAN UDP hoặc Wi-Fi OSC tới mixer');
        }
        return 0;
      }
      const pkts = buildOscSyncPacketsForChannels(s.channels, targetIds);
      pkts.forEach((pkt) => sendOscParam(pkt.address, pkt.value));
      pushPacketLog(
        'TX',
        s.hwState.lanConnected ? 'LAN-OSC' : 'WIFI-OSC',
        `AI Sync ${pkts.length} gói OSC (${targetIds ? targetIds.length : '32CH'} kênh)`,
      );
      return pkts.length;
    },
    [pushPacketLog, sendOscParam, showToast],
  );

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
        updateChannelWithLink(chId, (c) => {
          if (c.kind !== 'input') return { fader: clamped };
          const nextSends = [...(c.sends || [c.fxSend, 0, 15, 10, 45, 45, 50, 50])];
          nextSends[sendsOnFaderIdx] = Math.round(clamped);
          return {
            sends: nextSends,
            fxSend: sendsOnFaderIdx === 0 ? Math.round(clamped) : c.fxSend,
          };
        });
      } else {
        updateChannelWithLink(chId, () => ({ fader: clamped }));
        const oscAddr =
          chId === MASTER_CH_ID
            ? '/main/st/mix/fader'
            : `/ch/${String(chId).padStart(2, '0')}/mix/fader`;
        sendOscParam(oscAddr, clamped / 100);
      }
    },
    [sendsOnFaderIdx, updateChannelWithLink, sendOscParam],
  );

  const handleToggleMute = useCallback(
    (id: number) => {
      armedMidiTargetRef.current = { chId: id, target: 'mute' };
      const curCh = stateRef.current.channels.find((c) => c.id === id);
      if (curCh) {
        const addr =
          id === MASTER_CH_ID ? '/main/st/mix/on' : `/ch/${String(id).padStart(2, '0')}/mix/on`;
        sendOscParam(addr, curCh.mute ? 1 : 0);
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

  const handleToggleSof = useCallback((idx: number) => {
    setSendsOnFaderIdx((cur) => (cur === idx ? null : idx));
  }, []);

  const handleExitSof = useCallback(() => {
    setSendsOnFaderIdx(null);
  }, []);

  const handleToggleLink = useCallback(
    (chId: number) => {
      recordUndoSnapshot();
      setChannels((prev) => {
        const ch = prev.find((c) => c.id === chId);
        const partner = getLinkPartner(prev, ch);
        if (!ch || !partner) return prev;
        const nextLinked = !ch.linked;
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

  const handleToggleMuteGroup = useCallback((idx: number) => {
    recordUndoSnapshot();
    const ids = new Set(getMuteGroupChannelIds(idx));
    setMuteGroups((prev) => {
      const nextVal = !prev[idx];
      const next = [...prev];
      next[idx] = nextVal;
      setChannels((chs) => chs.map((c) => (ids.has(c.id) ? { ...c, mute: nextVal } : c)));
      return next;
    });
  }, [recordUndoSnapshot]);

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
  }, [channels, muteGroups, xtecState, geqState, fxRackState, globalParams, proQBands, roomEqActive, autoFbeActive, autoDucking, bpm, currentSceneSlot, sceneNames, showToast]);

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
          setChannels((prev) => {
            const hydrated = hydrateChannelList(prev, parsed.channels);
            return applySceneWithScope(prev, hydrated, recallScope);
          });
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

  // Sync default output mute state and Windows audio driver profile to audioEngine
  useEffect(() => {
    audioEngine.setMuteDefaultDestination(muteDefaultOut);
    setAudioTelemetry(audioEngine.getAudioTelemetry());
  }, [muteDefaultOut]);

  useEffect(() => {
    audioEngine.setWinAudioProfile(winAudioProfile);
    setAudioTelemetry(audioEngine.getAudioTelemetry());
  }, [winAudioProfile]);

  // Audio Device Scanning (Inputs + Outputs) & Multi-Device Live Routing
  const scanAudioDevices = useCallback(async (opts?: { silent?: boolean }) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const isMac = /mac/i.test(navigator.platform || navigator.userAgent || '');
    const isWin = /win/i.test(navigator.platform || navigator.userAgent || '');
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const inputs: ScannedAudioDevice[] = devs
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => {
          const s = scoreAudioInputDevice(d, { isMac, isWin });
          const fallbackLabel = d.label || `Audio Input ${idx + 1}`;
          return {
            deviceId: d.deviceId || `in-${idx}`,
            groupId: d.groupId,
            label: fallbackLabel,
            ...s,
            shortLabel: d.label ? s.shortLabel : fallbackLabel,
          };
        })
        .sort((a, b) => b.score - a.score);

      const outputs: ScannedOutputDevice[] = devs
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => {
          const rawLabel = d.label || (d.deviceId === 'default' ? 'System Default Output' : `Audio Output ${idx + 1}`);
          const shortLabel = rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim() || rawLabel;
          return {
            deviceId: d.deviceId || `out-${idx}`,
            groupId: d.groupId,
            label: rawLabel,
            shortLabel,
            isDefault: d.deviceId === 'default' || idx === 0,
          };
        });

      const usbHardware = inputs
        .filter((d) => d.isUsbOrInterface || d.isWinAsio)
        .map((d) => {
          const [vidHex = '0000', pidHex = '0000'] = (d.usbVidPid || '').split(':');
          return {
            name: d.shortLabel,
            vendorId: parseInt(vidHex, 16) || 0,
            productId: parseInt(pidHex, 16) || 0,
          };
        });

      setAudioDevices(inputs);
      setOutputDevices(outputs);
      setHwState((prev) => ({
        ...prev,
        usbConnected: usbHardware.length > 0 || prev.usbConnected,
        usbDevices: usbHardware,
      }));
      if (!selectedAudioDeviceId && inputs[0]?.deviceId) {
        setSelectedAudioDeviceId(inputs[0].deviceId);
      }
      setAudioTelemetry(audioEngine.getAudioTelemetry());
      pushPacketLog(
        'RX',
        'AUDIO-IO',
        `Quét thấy ${inputs.length} Input (${usbHardware.length} USB/ASIO) • ${outputs.length} Output`,
      );
      if (!opts?.silent) {
        showToast(`Đã quét ${inputs.length} Input (${usbHardware.length} USB) & ${outputs.length} Output`);
      }
      return inputs;
    } catch {
      if (!opts?.silent) {
        showToast('Trình duyệt không cho phép liệt kê thiết bị audio');
      }
      return [];
    }
  }, [pushPacketLog, selectedAudioDeviceId, showToast]);

  const unlockAndScanDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      await scanAudioDevices();
      return;
    }
    try {
      const probe = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      probe.getTracks().forEach((t) => t.stop());
      await scanAudioDevices();
    } catch {
      showToast('Chưa được cấp quyền Micro; hiển thị danh sách mặc định');
      await scanAudioDevices();
    }
  }, [scanAudioDevices, showToast]);

  const routeDeviceStreamToChannel = useCallback(
    async (
      deviceId?: string,
      labelHint?: string,
      targetChId?: number,
      overrideSplitMode?: WinSoundcardMode,
    ): Promise<{ ok: boolean; routedChannels: number[]; channelCount: number; sampleRate: number }> => {
      const chId = targetChId ?? selectedChId;
      const targetCh = channels.find((c) => c.id === chId) || selectedChannel;
      const effectiveSplit = overrideSplitMode ?? winSplitMode;
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast('Trình duyệt không hỗ trợ ghi âm / USB Audio');
        return { ok: false, routedChannels: [], channelCount: 1, sampleRate: 48000 };
      }
      try {
        const ctx = ensureAudio();
        const idealCh = effectiveSplit === 'MULTI_CH' ? 8 : effectiveSplit === 'STEREO_SPLIT' ? 2 : 1;
        const idealSr = winAudioProfile === 'WASAPI_44K' ? 44100 : 48000;
        const idealLatency = winAudioProfile === 'LOW_LATENCY' ? 0.005 : 0.01;
        const rawConstraints: MediaTrackConstraints & Record<string, unknown> = {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          channelCount: { ideal: idealCh },
          sampleRate: { ideal: idealSr },
          sampleSize: { ideal: 24 },
          latency: { ideal: idealLatency },
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          googEchoCancellation: false,
          googAutoGainControl: false,
          googNoiseSuppression: false,
          googHighpassFilter: false,
        };
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: rawConstraints });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              deviceId: deviceId ? { exact: deviceId } : undefined,
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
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
        setChannels((prev) =>
          prev.map((c) =>
            routed.routedChannels.includes(c.id)
              ? { ...c, inputSource: labelHint?.toLowerCase().includes('usb') || routed.channelCount >= 2 ? 'USB' : 'MIC' }
              : c,
          ),
        );
        const chSpanLabel =
          routed.routedChannels.length > 1
            ? `CH${String(routed.routedChannels[0]).padStart(2, '0')}-CH${String(routed.routedChannels[routed.routedChannels.length - 1]).padStart(2, '0')}`
            : targetCh.code;
        pushPacketLog(
          'RX',
          'WIN-USB',
          `Routed ${labelHint || 'USB Audio'} (${Math.round(routed.sampleRate / 1000)}kHz • ${routed.channelCount}CH • ${routed.latencyMs}ms) -> ${chSpanLabel} [SR:${ctx.sampleRate}]`,
        );
        showToast(
          `Đã kết nối ${labelHint || 'USB Audio'} (${Math.round(routed.sampleRate / 1000)}kHz • ${routed.channelCount}CH → ${chSpanLabel})`,
        );
        return {
          ok: routed.routedChannels.length > 0,
          routedChannels: routed.routedChannels,
          channelCount: routed.channelCount,
          sampleRate: routed.sampleRate,
        };
      } catch {
        showToast('Không thể mở USB Soundcard / Micro (kiểm tra quyền Windows Privacy & Sample Rate)');
        return { ok: false, routedChannels: [], channelCount: 1, sampleRate: 48000 };
      }
    },
    [channels, ensureAudio, pushPacketLog, selectedChId, selectedChannel, showToast, winAudioProfile, winSplitMode],
  );

  // Windows / macOS USB Soundcard Hotplug Auto-Detection
  const prevUsbSignatureRef = useRef<string>('');
  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onDeviceChange = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void scanAudioDevices({ silent: true }).then((inputs) => {
          if (!inputs) return;
          const usbList = inputs.filter((d) => d.isUsbOrInterface || d.isWinAsio);
          const sig = usbList.map((d) => `${d.deviceId}:${d.shortLabel}`).join('|');
          if (sig !== prevUsbSignatureRef.current) {
            prevUsbSignatureRef.current = sig;
            if (usbList.length > 0) {
              pushPacketLog('RX', 'HOTPLUG', `USB Soundcard phát hiện: ${usbList[0].shortLabel}`);
              showToast(`🔌 Phát hiện USB Soundcard: ${usbList[0].shortLabel}`);
              if (autoHotplug && usbAudioActive) {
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
              pushPacketLog('RX', 'HOTPLUG', 'USB Soundcard đã được rút ra');
            }
          }
        });
      }, 450);
    };
    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      if (timer) clearTimeout(timer);
      navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [autoHotplug, pushPacketLog, routeDeviceStreamToChannel, scanAudioDevices, selectedAudioDeviceId, showToast, usbActiveLabel, usbAudioActive]);

  const handleToggleMultiInput = useCallback(
    async (deviceId: string, label: string, chId: number, enabled: boolean) => {
      if (!enabled) {
        audioEngine.stopInputDeviceByDeviceId(deviceId);
        setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: false }));
        setUsbAudioActive(audioEngine.micStreams.size > 0);
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-IN', `Ngắt Input ${label}`);
        return;
      }
      setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: true }));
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
    [pushPacketLog, routeDeviceStreamToChannel, winSplitMode],
  );

  const handleChangeMultiInputChannel = useCallback(
    async (deviceId: string, label: string, chId: number) => {
      const existing = multiInputRoutes.find((r) => r.deviceId === deviceId);
      const isEnabled = Boolean(existing?.enabled);
      setMultiInputRoutes((prev) => upsertMultiInputRoute(prev, deviceId, { label, chId, enabled: isEnabled }));
      if (isEnabled) {
        audioEngine.stopInputDeviceByDeviceId(deviceId);
        await routeDeviceStreamToChannel(deviceId, label, chId);
      }
    },
    [multiInputRoutes, routeDeviceStreamToChannel],
  );

  // Silent initial audio device scan on startup (populates device list if permission already granted)
  useEffect(() => {
    void scanAudioDevices({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleMultiOutput = useCallback(
    async (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => {
      if (!enabled) {
        audioEngine.stopOutputSink(deviceId);
        setMultiOutputRoutes((prev) =>
          upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: false, error: undefined }),
        );
        setAudioTelemetry(audioEngine.getAudioTelemetry());
        pushPacketLog('TX', 'MULTI-OUT', `Ngắt Output ${label}`);
        return;
      }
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
      pushPacketLog('TX', 'MULTI-OUT', `Routed ${bus} -> ${label}${res.error ? ` (${res.error})` : ''}`);
      if (!res.sinkSupported && deviceId !== 'default') {
        showToast(res.error || `Trình duyệt chưa cho phép setSinkId tới "${label}" — phát qua loa mặc định`);
      } else {
        showToast(`Đã xuất ${bus} ra ${label}`);
      }
    },
    [ensureAudio, pushPacketLog, showToast],
  );

  const handleChangeMultiOutputBus = useCallback(
    async (deviceId: string, label: string, bus: OutputBusTarget) => {
      const existing = multiOutputRoutes.find((r) => r.deviceId === deviceId);
      const isEnabled = Boolean(existing?.enabled);
      setMultiOutputRoutes((prev) => upsertMultiOutputRoute(prev, deviceId, { label, bus, enabled: isEnabled }));
      if (isEnabled) {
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
        pushPacketLog('TX', 'MULTI-OUT', `Chuyển Output ${label} -> ${bus}`);
      }
    },
    [ensureAudio, multiOutputRoutes, pushPacketLog],
  );

  const handleAutoConnectSoundcardPair = useCallback(async () => {
    let inputs = audioDevices;
    let outputs = outputDevices;
    if (inputs.length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const probe = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        probe.getTracks().forEach((t) => t.stop());
      } catch {
        // continue with enumerateDevices
      }
      const scanned = await scanAudioDevices({ silent: true });
      if (scanned) inputs = scanned;
      if (navigator.mediaDevices?.enumerateDevices) {
        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          outputs = all
            .filter((d) => d.kind === 'audiooutput')
            .map((d, idx) => {
              const rawLabel =
                d.label || (d.deviceId === 'default' ? 'System Default Output' : `Audio Output ${idx + 1}`);
              return {
                deviceId: d.deviceId || `out-${idx}`,
                groupId: d.groupId,
                label: rawLabel,
                shortLabel: rawLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim() || rawLabel,
                isDefault: d.deviceId === 'default' || idx === 0,
              };
            });
        } catch {
          // ignore
        }
      }
    }

    const bestIn =
      inputs.find((d) => d.isUsbOrInterface || d.isWinAsio) ||
      inputs.find((d) => d.isMacLoopback) ||
      inputs[0];
    const targetCh = selectedChId <= 32 ? selectedChId : 1;

    if (bestIn) {
      setSelectedAudioDeviceId(bestIn.deviceId);
      await handleToggleMultiInput(bestIn.deviceId, bestIn.shortLabel, targetCh, true);
    } else {
      await routeDeviceStreamToChannel(undefined, 'USB Soundcard', targetCh);
    }

    const bestOut =
      (bestIn?.groupId && outputs.find((o) => o.groupId && o.groupId === bestIn.groupId)) ||
      outputs.find((o) => !o.isDefault && /usb|asio|scarlett|behringer|focusrite|yamaha|audio/i.test(o.label)) ||
      outputs[0];

    if (bestOut) {
      await handleToggleMultiOutput(bestOut.deviceId, bestOut.shortLabel, 'MAIN_LR', true);
    }
  }, [
    audioDevices,
    outputDevices,
    scanAudioDevices,
    selectedChId,
    handleToggleMultiInput,
    handleToggleMultiOutput,
    routeDeviceStreamToChannel,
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
    setUsbAudioActive(false);
    setUsbActiveLabel('');
    setAudioTelemetry(audioEngine.getAudioTelemetry());
    pushPacketLog('TX', 'AUDIO-IO', 'Đã ngắt toàn bộ kết nối Soundcard Input & Output');
    showToast('Đã ngắt toàn bộ Soundcard Input & Output');
  }, [multiInputRoutes, multiOutputRoutes, pushPacketLog, showToast]);

  const handleToggleBandSynth = useCallback(() => {
    ensureAudio();
    if (audioEngine.isBandSynthPlaying) {
      audioEngine.stopBandSynth();
      setIsBandSynthPlaying(false);
    } else {
      audioEngine.startBandSynth(bpm);
      setIsBandSynthPlaying(true);
      showToast('Đang phát Live Band Synth 32CH');
    }
  }, [ensureAudio, bpm, showToast]);

  const handleStopBandSynth = useCallback(() => {
    audioEngine.stopBandSynth();
    setIsBandSynthPlaying(false);
    audioEngine.stopTestSignal();
    setPinkNoiseActive(false);
    setTestSignalMode(null);
  }, []);

  const handleToggleTestSignal = useCallback(
    (mode: TestSignalMode) => {
      ensureAudio();
      const res = audioEngine.toggleTestSignal(mode, selectedChId);
      setTestSignalMode(res.mode);
      setPinkNoiseActive(res.mode === 'pink');
      const labels: Record<TestSignalMode, string> = {
        pink: 'Pink Noise',
        sine1k: 'Sine 1kHz (-18 dBFS)',
        sweep: 'Log Sweep 20Hz–20kHz',
      };
      showToast(res.active ? `${labels[mode]} -> ${selectedChannel.code}` : `Đã tắt ${labels[mode]}`);
    },
    [ensureAudio, selectedChId, selectedChannel.code, showToast],
  );

  const handleTogglePinkNoise = useCallback(() => {
    handleToggleTestSignal('pink');
  }, [handleToggleTestSignal]);

  const handleChangeTestSignalLevelDb = useCallback((db: number) => {
    const clamped = Math.max(-72, Math.min(-3, Math.round(db)));
    setTestSignalLevelDb(clamped);
    audioEngine.setTestSignalLevelDb(clamped);
  }, []);

  const handleResetConsole = useCallback(() => {
    audioEngine.stopBandSynth();
    audioEngine.stopTestSignal();
    for (const chId of Array.from(audioEngine.fileSources.keys())) {
      audioEngine.stopFileOnChannel(chId);
    }
    setActiveFilesByCh({});
    setIsBandSynthPlaying(false);
    setPinkNoiseActive(false);
    setTestSignalMode(null);
    setAutoDucking(false);
    setAutoFbeActive(false);
    setChannels(createInitialChannels());
    setGeqState(createInitialGeqState());
    setXtecState(createInitialXtecState());
    setFxRackState(createInitialFxRackState());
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
      'ROUTING',
      'SETUP',
      'LIBRARY',
      'EFFECTS',
      'AUTOFBE',
      'MUTEG',
      'UTILITY',
      'AI_AGENT',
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
      if (e.code === 'Space') {
        e.preventDefault();
        handleToggleBandSynth();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRedoConsole();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndoConsole();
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
  }, [activeModal, lcdExpanded, handleToggleBandSynth, handleSaveCurrentScene, handleLoadScene, handleToggleWavRecord, handleUndoConsole, handleRedoConsole, requireLicense, selectedChId, updateChannelWithLink]);

  const getLiveAiTelemetry = useCallback((): AiConsoleSnapshot => {
    const s = stateRef.current;
    const stereo = audioEngine.getMasterStereoTelemetry();
    let liveRtaSpectrum: number[] | undefined;
    if (audioEngine.isAudioRunning && audioEngine.masterAnalyser) {
      audioEngine.masterAnalyser.getFloatFrequencyData(audioEngine.masterFloatFft);
      liveRtaSpectrum = computeLogRtaSpectrum(
        audioEngine.masterFloatFft,
        audioEngine.sampleRate,
        audioEngine.masterAnalyser.fftSize,
        31,
      );
    }
    return buildConsoleSnapshot({
      channels: s.channels,
      selectedChId: s.selectedChId,
      activeLcdPage: s.activeLcdPage,
      bpm: s.bpm,
      autoFbeActive: s.autoFbeActive,
      autoDucking: s.autoDucking,
      usbAudioActive,
      fxRackState: s.fxRackState,
      geqState: s.geqState,
      xtecState: s.xtecState,
      muteGroups,
      liveRtaSpectrum,
      mainPeakLDb: stereo.peakDb,
      mainPeakRDb: stereo.peakDb,
      phaseCorrelation: stereo.correlation,
      networkStatus: aiNetworkStatus,
      permissions: s.aiPermissions,
    });
  }, [aiNetworkStatus, muteGroups, usbAudioActive]);

  const pushAiUndoSnapshot = useCallback(() => {
    const s = stateRef.current;
    setAiUndoStack((prev) => [
      ...prev.slice(-11),
      {
        channels: s.channels.map((c) => ({
          ...c,
          eqBands: { ...c.eqBands },
          eq15Gains: [...c.eq15Gains],
          sends: [...c.sends],
          fbeNotches: [...c.fbeNotches],
          heater: { ...c.heater, stages: { ...c.heater.stages } },
        })),
        fxRackState: {
          ...s.fxRackState,
          slots: { ...s.fxRackState.slots },
        },
        geqState: {
          ...s.geqState,
          bandsA: [...s.geqState.bandsA],
          bandsB: [...s.geqState.bandsB],
          subAlign: { ...s.geqState.subAlign },
        },
        xtecState: { ...s.xtecState, A: { ...s.xtecState.A }, B: { ...s.xtecState.B } },
        autoFbeActive: s.autoFbeActive,
        autoDucking: s.autoDucking,
        bpm: s.bpm,
      },
    ]);
  }, []);

  const executeAiActions = useCallback(
    (rawActions: AiConsoleAction[], markMsgId?: string) => {
      if (!rawActions || rawActions.length === 0) return;
      pushAiUndoSnapshot();

      const expanded: AiConsoleAction[] = [];
      for (const act of rawActions) {
        if (act.type === 'APPLY_SHOW_MACRO') {
          const prof = String(act.payload?.profile || 'live_band');
          expanded.push(...createMacroActionList(prof));
        } else {
          expanded.push(act);
        }
      }

      const touchedChIds = new Set<number>();

      for (const act of expanded) {
        const p = act.payload || {};
        const chId = Math.max(1, Math.min(63, Math.round(clampNum(p.chId, 1, 63, selectedChId))));

        if (act.type === 'SET_CHANNEL_MIX') {
          touchedChIds.add(chId);
          updateChannelWithLink(chId, (c) => buildChannelMixPatchFromAgent(c, p));
        } else if (act.type === 'SET_CHANNEL_DYNAMICS') {
          touchedChIds.add(chId);
          updateChannelWithLink(chId, (c) => buildChannelDynamicsPatchFromAgent(c, p));
        } else if (act.type === 'SET_CHANNEL_PEQ') {
          touchedChIds.add(chId);
          updateChannelWithLink(chId, (c) => buildChannelPeqPatchFromAgent(c, p));
        } else if (act.type === 'APPLY_CHANNEL_PRESET') {
          touchedChIds.add(chId);
          updateChannelWithLink(chId, (c) => {
            let next = { ...c };
            if (typeof p.stripPreset === 'string') {
              next = { ...next, ...buildChannelStripPresetPatch(p.stripPreset as ChannelStripPresetId) };
            }
            if (p.vocalStyle === 'pop' || p.vocalStyle === 'bolero' || p.vocalStyle === 'live') {
              next = { ...next, ...buildVocalChainPatch(next, p.vocalStyle, stateRef.current.fxRackState.vocalStages) };
            }
            return next;
          });
        } else if (act.type === 'CONFIGURE_HEATER') {
          touchedChIds.add(chId);
          setChannels((prev) =>
            prev.map((c) => {
              if (c.id !== chId) return c;
              const hd = { ...c.heater, stages: { ...c.heater.stages } };
              if (p.presetKey === 'vocalAir') {
                hd.toneHi = 4.0; hd.deEss = 3.2; hd.compModel = 'Opto 2A'; hd.compPct = 44; hd.satDrive = 7.4;
              } else if (p.presetKey === 'kickPunch') {
                hd.toneLow = 3.5; hd.toneMid = -2.0; hd.compPct = 55; hd.satDrive = 11.2;
              } else if (p.presetKey === 'snareCrack') {
                hd.toneMid = 2.5; hd.toneHi = 3.0; hd.compModel = 'FET 76'; hd.compPct = 62;
              } else if (p.presetKey === 'flatReset') {
                hd.toneLow = 0; hd.toneMid = 0; hd.toneHi = 0; hd.satDrive = 0; hd.deEss = 0;
              }
              if (typeof p.satDrive === 'number') {
                hd.satDrive = clampNum(p.satDrive, 0, 24, hd.satDrive);
                hd.stages.sat = hd.satDrive > 0;
              }
              if (typeof p.toneLow === 'number') { hd.toneLow = clampNum(p.toneLow, -12, 12, hd.toneLow); hd.stages.tone = true; }
              if (typeof p.toneMid === 'number') { hd.toneMid = clampNum(p.toneMid, -12, 12, hd.toneMid); hd.stages.tone = true; }
              if (typeof p.toneHi === 'number') { hd.toneHi = clampNum(p.toneHi, -12, 12, hd.toneHi); hd.stages.tone = true; }
              if (typeof p.deEss === 'number') { hd.deEss = clampNum(p.deEss, 0, 12, hd.deEss); hd.stages.cleaner = hd.deEss > 0; }
              if (p.compModel === 'Diode Bridge' || p.compModel === 'VCA Punch' || p.compModel === 'Opto 2A' || p.compModel === 'FET 76') {
                hd.compModel = p.compModel;
              }
              if (typeof p.clipperOn === 'boolean') hd.stages.clipper = p.clipperOn;
              return { ...c, heater: hd };
            }),
          );
        } else if (act.type === 'CONFIGURE_FX_SLOT') {
          setFxRackState((prev) => applyFxSlotPatchFromAgent(prev, p));
        } else if (act.type === 'CONFIGURE_XTEC') {
          setXtecState((prev) => buildXtecPatchFromAgent(prev, p));
        } else if (act.type === 'CONFIGURE_MASTER_GEQ') {
          setGeqState((prev) => buildMasterGeqPatchFromAgent(prev, p));
        } else if (act.type === 'CONFIGURE_FBE_DUCK') {
          if (typeof p.autoFbeOn === 'boolean') {
            setAutoFbeActive(p.autoFbeOn);
            setChannels((prev) =>
              prev.map((c) =>
                c.id === stateRef.current.selectedChId ? { ...c, fbeActive: p.autoFbeOn as boolean } : c,
              ),
            );
          }
          if (typeof p.autoDuckingOn === 'boolean') setAutoDucking(p.autoDuckingOn);
          if (p.scanVocalFbe === true) {
            [8, 9, 10, 13].forEach((id) => handleFbeScanChannel(id, 'fbe'));
          }
          if (typeof p.clearFbeChId === 'number') {
            setChannels((prev) =>
              prev.map((c) =>
                c.id === p.clearFbeChId ? { ...c, ...clearChannelFbeAndRestoreEq15(c) } : c,
              ),
            );
          }
          if (typeof p.addNotchChId === 'number' && typeof p.notchFreqHz === 'number') {
            const targetId = p.addNotchChId;
            const freq = clampNum(p.notchFreqHz, 80, 16000, 2500);
            const gain = clampNum(p.notchGainDb, -18, -1, -8);
            setChannels((prev) =>
              prev.map((c) =>
                c.id === targetId
                  ? {
                      ...c,
                      ...applyFeedbackCutToChannel(c, freq, gain, CH_15_EQ_FREQS, {
                        source: 'fbe',
                      }),
                    }
                  : c,
              ),
            );
          }
        } else if (act.type === 'CONTROL_MUTE_SCENE') {
          if (typeof p.muteGroupIdx === 'number' && typeof p.muteState === 'boolean') {
            const grpIdx = Math.max(0, Math.min(5, Math.round(p.muteGroupIdx) - 1));
            const targetState = p.muteState;
            setMuteGroups((prev) => prev.map((v, i) => (i === grpIdx ? targetState : v)));
            const memberIds = getMuteGroupChannelIds(grpIdx);
            memberIds.forEach((id) => touchedChIds.add(id));
            setChannels((prev) =>
              prev.map((c) => (memberIds.includes(c.id) ? { ...c, mute: targetState } : c)),
            );
          }
          if (typeof p.tapBpm === 'number') {
            const nextBpm = Math.round(clampNum(p.tapBpm, 55, 200, 124));
            setBpm(nextBpm);
            audioEngine.updateDelayTime(nextBpm);
          }
          if (typeof p.navigateLcdPage === 'string') {
            const pg = p.navigateLcdPage as LcdPageId;
            if (pg === 'CONNECT') {
              setSetupSubTab('connect');
              setSetupSubTabSignal((n) => n + 1);
              setActiveLcdPage('SETUP');
            } else if (LCD_PAGE_CYCLE.includes(pg)) {
              setActiveLcdPage(pg);
            }
          }
        } else if (act.type === 'NETWORK_OSC_CONTROL') {
          if (!stateRef.current.aiPermissions.allowOscLanWifiBridge) {
            showToast('Quyền điều khiển OSC qua LAN/Wi-Fi đang tắt');
            continue;
          }
          const op = String(p.operation || '').trim();
          const curHw = stateRef.current.hwState;
          if (op === 'probe_lan') {
            const ip = typeof p.lanIp === 'string' && p.lanIp.trim() ? p.lanIp.trim() : curHw.lanIp;
            const port = typeof p.lanPort === 'number' ? p.lanPort : curHw.lanPort;
            void probeOrConnectLanTarget(ip, port, false);
          } else if (op === 'connect_lan') {
            const ip = typeof p.lanIp === 'string' && p.lanIp.trim() ? p.lanIp.trim() : curHw.lanIp;
            const port = typeof p.lanPort === 'number' ? p.lanPort : curHw.lanPort;
            void probeOrConnectLanTarget(ip, port, true);
          } else if (op === 'disconnect_lan') {
            setHwState((prev) => ({
              ...prev,
              lanConnected: false,
              lanStatus: 'disconnected',
              lanLatencyMs: null,
              lanError: null,
            }));
            pushPacketLog('TX', 'LAN-OSC', `AI ngắt kết nối LAN ${curHw.lanIp}:${curHw.lanPort}`);
          } else if (op === 'connect_wifi') {
            const host = typeof p.wifiHost === 'string' && p.wifiHost.trim() ? p.wifiHost.trim() : curHw.wifiHost;
            connectWifiTarget(host, typeof p.wifiSsid === 'string' ? p.wifiSsid : undefined);
          } else if (op === 'disconnect_wifi') {
            wifiOscClient.disconnect(true);
            setHwState((prev) => ({
              ...prev,
              wifiConnected: false,
              wifiStatus: 'disconnected',
              wifiLatencyMs: null,
              wifiError: null,
            }));
            pushPacketLog('TX', 'WIFI-OSC', `AI ngắt kết nối Wi-Fi ${curHw.wifiHost}`);
          } else if (op === 'sync_all_osc') {
            const ids = Array.isArray(p.targetChIds)
              ? p.targetChIds.map((x) => Number(x)).filter((n) => Number.isFinite(n))
              : undefined;
            const count = syncChannelsToOsc(ids && ids.length > 0 ? ids : undefined, true);
            if (count > 0) {
              showToast(`AI đã đồng bộ ${count} tham số OSC qua mạng LAN/Wi-Fi`);
            }
          } else if (op === 'send_raw_osc') {
            const addr = typeof p.oscAddress === 'string' ? p.oscAddress.trim() : '';
            const val = p.oscValue !== undefined ? Number(p.oscValue) : undefined;
            if (/^\/[a-zA-Z0-9/_-]+$/.test(addr) && (val === undefined || Number.isFinite(val))) {
              sendOscParam(addr, val);
              pushPacketLog('TX', curHw.lanConnected ? 'LAN-OSC' : 'WIFI-OSC', `AI OSC ${addr}${val !== undefined ? `=${val}` : ''}`);
            }
          }
        }
      }

      if (
        stateRef.current.aiPermissions.allowOscLanWifiBridge &&
        (stateRef.current.hwState.lanConnected || wifiOscClient.isConnected) &&
        touchedChIds.size > 0
      ) {
        const idsSnapshot = Array.from(touchedChIds);
        setTimeout(() => {
          syncChannelsToOsc(idsSnapshot, false);
        }, 40);
      }

      if (markMsgId) {
        setAiMessages((prev) =>
          prev.map((m) => (m.id === markMsgId ? { ...m, applied: true } : m)),
        );
      }
      showToast(`AI Agent đã áp dụng ${expanded.length} thay đổi lên bàn mixer`);
    },
    [
      pushAiUndoSnapshot,
      selectedChId,
      updateChannelWithLink,
      handleFbeScanChannel,
      probeOrConnectLanTarget,
      connectWifiTarget,
      syncChannelsToOsc,
      sendOscParam,
      pushPacketLog,
      showToast,
    ],
  );

  const handleUndoAiMix = useCallback(() => {
    setAiUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setChannels(last.channels);
      setFxRackState(last.fxRackState);
      setGeqState(last.geqState);
      setXtecState(last.xtecState);
      setAutoFbeActive(last.autoFbeActive);
      setAutoDucking(last.autoDucking);
      setBpm(last.bpm);
      showToast('Đã hoàn tác toàn bộ chỉnh sửa của AI Agent');
      return prev.slice(0, -1);
    });
  }, [showToast]);

  const handleSendAiPrompt = useCallback(
    async (prompt: string) => {
      const ts = new Date().toLocaleTimeString('vi-VN', { hour12: false });
      const userMsg: AiChatMessage = {
        id: `usr-${Date.now()}`,
        role: 'user',
        text: prompt,
        ts,
      };

      const historyPayload = aiMessages
        .filter((m): m is AiChatMessage & { role: 'user' | 'assistant' } => m.role === 'user' || m.role === 'assistant')
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      setAiMessages((prev) => [...prev, userMsg]);
      setAiIsRunning(true);

      try {
        const res = await fetch('/api/ai-agent/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            thinkingLevel: aiThinkingLevel,
            snapshot: getLiveAiTelemetry(),
            history: historyPayload,
            permissions: aiPermissions,
          }),
        });
        const data = (await res.json()) as {
          replyText?: string;
          thinkingSummary?: string;
          toolNames?: string[];
          actions?: AiConsoleAction[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data?.error || `Lỗi máy chủ (${res.status})`);
        }

        const msgId = `ast-${Date.now()}`;
        const actions = Array.isArray(data.actions) ? data.actions : [];
        const hasNetworkOscOnly =
          actions.length > 0 && actions.every((a) => a.type === 'NETWORK_OSC_CONTROL');
        const canDirectConsole = aiPermissions.allowConsoleDirectWrite || hasNetworkOscOnly;
        const shouldAutoApply = aiAutoApply && canDirectConsole && actions.length > 0;

        if (shouldAutoApply) {
          executeAiActions(actions);
        }

        const astMsg: AiChatMessage = {
          id: msgId,
          role: 'assistant',
          text: data.replyText || 'Đã xử lý xong yêu cầu.',
          ts: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
          thinkingSummary: data.thinkingSummary || undefined,
          toolNames: data.toolNames,
          actions,
          applied: shouldAutoApply,
        };
        setAiMessages((prev) => [...prev, astMsg]);
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : 'Không thể kết nối tới AI Agent.';
        setAiMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'error',
            text: errMsg,
            ts: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
          },
        ]);
      } finally {
        setAiIsRunning(false);
      }
    },
    [aiMessages, aiThinkingLevel, aiAutoApply, aiPermissions, getLiveAiTelemetry, executeAiActions],
  );

  const handleToggleAiPermission = useCallback(
    (key: keyof AiNetworkPermissions) => {
      setAiPermissions((prev) => {
        const nextVal = !prev[key];
        const next = { ...prev, [key]: nextVal };
        if (key === 'autoDirectOnOnline' && nextVal && (browserOnline || hwState.lanConnected || hwState.wifiConnected)) {
          setAiAutoApply(true);
        }
        return next;
      });
    },
    [browserOnline, hwState.lanConnected, hwState.wifiConnected],
  );

  const handleGrantAllAiNetworkPerms = useCallback(() => {
    setAiPermissions({
      autoDirectOnOnline: true,
      allowConsoleDirectWrite: true,
      allowOscLanWifiBridge: true,
      allowWebSearchGrounding: true,
    });
    setAiAutoApply(true);
    void refreshAiNetworkStatus();
    showToast('Đã cấp toàn quyền AI trực tiếp qua Wi-Fi / LAN & Google Search');
  }, [refreshAiNetworkStatus, showToast]);

  const handleApplyLocalAiMacro = useCallback(
    (profile: string) => {
      const title = SHOW_MACRO_PRESETS[profile]?.title || profile;
      const actions = createMacroActionList(profile);
      executeAiActions(actions);
      showToast(`Đã áp dụng cấu hình cục bộ: ${title}`);
    },
    [executeAiActions, showToast],
  );

  const handleInspectAiTarget = useCallback(
    (target: string) => {
      const clean = target.trim().toUpperCase();
      const chMatch = /^CH(\d{1,2})$/.exec(clean);
      if (chMatch) {
        const chId = Math.max(1, Math.min(63, Number(chMatch[1])));
        setSelectedChId(chId);
        setActiveLcdPage('HOME');
        return;
      }
      const fxMatch = /^FX([1-8])$/.exec(clean);
      if (fxMatch) {
        const slot = Number(fxMatch[1]) as FxSlotId;
        setFxRackState((p) => ({ ...p, activeSlot: slot }));
        setActiveLcdPage('EFFECTS');
        return;
      }
      if (clean === 'XTEC' || clean === 'MASTER') {
        setFxRackState((p) => ({ ...p, activeSlot: 'XTEC' }));
        setActiveLcdPage('EFFECTS');
        return;
      }
      if (clean === 'MAIN') {
        setActiveLcdPage('ROUTING');
        return;
      }
      if (clean === 'SYSTEM' || clean === 'FBE') {
        setActiveLcdPage('AUTOFBE');
      }
    },
    [],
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
      <div className="flex flex-col xl:flex-row gap-1.5 xl:h-[51%] min-h-[295px] shrink-0">
        <LeftConsoleDeck
          selectedChannel={selectedChannel}
          masterChannel={masterChannel}
          globalParams={globalParams}
          talkbackActive={talkbackActive}
          pinkNoiseActive={pinkNoiseActive}
          monoSumActive={monoSumActive}
          autoFbeActive={autoFbeActive}
          isBandSynthPlaying={isBandSynthPlaying}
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
          onUpdateChannelField={(k, v) => updateChannelWithLink(selectedChId, () => ({ [k]: v }))}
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
          onTogglePinkNoise={handleTogglePinkNoise}
          onToggleBandSynth={handleToggleBandSynth}
          onStopBandSynth={handleStopBandSynth}
          onToggleUsbMic={() => {
            if (usbAudioActive) {
              handleDisconnectAllSoundcards();
            } else {
              void handleAutoConnectSoundcardPair();
            }
          }}
          onOpenViewEq={() => setActiveLcdPage('HOME')}
          onOpenEqRta={() => setActiveLcdPage('ROUTING')}
          onSetUnitySelected={handleResetSelectedUnity}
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
          clockText={clockText}
          usbAudioActive={usbAudioActive}
          isRecordingWav={isRecordingWav}
          lcdPeakTextRef={lcdPeakTextRef}
          lcdClipBadgeRef={lcdClipBadgeRef}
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
          onOpenEqRta={() => setActiveLcdPage('ROUTING')}
          sceneNames={sceneNames}
          onRenameScene={handleRenameScene}
          onDeleteScene={handleDeleteScene}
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
          canUndoHeater={(heaterUndoMap[selectedChId]?.length || 0) > 0}
          hasCopiedChannel={Boolean(copiedChannel)}
          onSelectLcdPage={setActiveLcdPage}
          onToggleLcdExpanded={() => setLcdExpanded((v) => !v)}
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
            const payload: FullShowPayload = {
              version: '2.0',
              channels: channels.map(({ meter: _m, grMeter: _g, gateClosed: _gc, ...rest }) => rest),
              muteGroups,
              xtecState,
              geqState,
              fxRackState,
              globalParams,
              autoFbeActive,
              autoDucking,
              proQBands,
              roomEqActive,
              activeBankLayer,
              selectedChId,
              recallScope,
            };
            triggerTextDownload(
              `HTNproX_X32_Show_${new Date().toISOString().slice(0, 10)}.json`,
              JSON.stringify(payload, null, 2),
              'application/json',
            );
            showToast('Đã xuất Show (.json)');
          }}
          onImportShowFile={(file) => {
            void file.text().then((txt) => {
              try {
                const p = JSON.parse(txt) as Partial<FullShowPayload>;
                recordUndoSnapshot();
                if (p.channels) {
                  setChannels((prev) => hydrateChannelList(prev, p.channels));
                }
                if (p.muteGroups) setMuteGroups(p.muteGroups);
                if (p.xtecState) setXtecState({ ...createInitialXtecState(), ...p.xtecState });
                if (p.geqState) setGeqState({ ...createInitialGeqState(), ...p.geqState });
                if (p.fxRackState) setFxRackState(hydrateFxRackState(p.fxRackState));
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
                showToast(`Đã nạp Show: ${file.name}`);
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
            if (src === 'PINK') {
              ensureAudio();
              const res = audioEngine.toggleTestSignal('pink', chId);
              setTestSignalMode(res.mode);
              setPinkNoiseActive(res.mode === 'pink');
            } else if (src === 'MIC') {
              void routeDeviceStreamToChannel(selectedAudioDeviceId || undefined, 'LIVE MIC', chId);
            }
            const target = channels.find((c) => c.id === chId);
            showToast(`Input ${target?.code || `CH${chId}`}: ${src}`);
          }}
          onAssignDeviceToChannel={(chId, deviceId) => {
            const dev = audioDevices.find((d) => d.deviceId === deviceId);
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
          onSelectFxSlot={(slot) => setFxRackState((p) => ({ ...p, activeSlot: slot }))}
          onToggleFxSlotPower={(slot) => {
            if (!requireLicense('Effects')) return;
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
            if (!requireLicense('Effects')) return;
            setFxRackState((p) => {
              const cur = p.slots[slot];
              const resolved = typeof patch === 'function' ? patch(cur) : patch;
              return {
                ...p,
                slots: { ...p.slots, [slot]: { ...cur, ...resolved } },
              };
            });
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
            setChannels((prev) =>
              prev.map((c) => (c.id === chId ? { ...c, ...clearChannelFbeAndRestoreEq15(c) } : c)),
            );
            showToast(`Đã xả Notch & khôi phục EQ/RTA kênh ${chId}`);
          }}
          onToggleFbeNotch={(chId, idx) => {
            if (!requireLicense('Auto FBE')) return;
            recordUndoSnapshot();
            setChannels((prev) =>
              prev.map((c) => (c.id === chId ? { ...c, ...toggleChannelFbeNotch(c, idx) } : c)),
            );
          }}
          onOpenEqRtaForChannel={(chId) => {
            setSelectedChId(chId);
            setActiveLcdPage('ROUTING');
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
            const pick =
              kind === 'MAC_LPB'
                ? audioDevices.find((d) => d.isMacLoopback) || audioDevices[0]
                : kind === 'WIN_ASIO'
                  ? audioDevices.find((d) => d.isWinAsio || d.isUsbOrInterface) || audioDevices[0]
                  : audioDevices.find((d) => d.isUsbOrInterface) || audioDevices[0];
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
            if (src === 'PINK') handleTogglePinkNoise();
            else if (src === 'MIC') void routeDeviceStreamToChannel(selectedAudioDeviceId || undefined, 'LIVE MIC');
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
          pinkNoiseActive={pinkNoiseActive}
          onTogglePinkNoise={handleTogglePinkNoise}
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
          winSplitMode={winSplitMode}
          autoHotplug={autoHotplug}
          audioTelemetry={audioTelemetry}
          onChangeWinAudioProfile={(profile) => {
            setWinAudioProfile(profile);
            void audioEngine.resetContextForProfileIfIdle(profile).then((r) => {
              setAudioTelemetry(audioEngine.getAudioTelemetry());
              showToast(
                r.recreated
                  ? `Audio Profile: ${profile} (${Math.round(r.sampleRate / 1000)}kHz sẵn sàng)`
                  : `Audio Profile: ${profile} (áp dụng khi khởi động DSP mới)`,
              );
            });
          }}
          onChangeWinSplitMode={(mode) => {
            setWinSplitMode(mode);
            if (usbAudioActive && selectedAudioDeviceId) {
              void routeDeviceStreamToChannel(selectedAudioDeviceId, usbActiveLabel || 'USB Audio', selectedChId, mode);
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
          autoDucking={autoDucking}
          duckingActive={duckingActive}
          testSignalMode={testSignalMode}
          testSignalLevelDb={testSignalLevelDb}
          ecoCpuMode={ecoCpuMode}
          savedSceneSlots={savedSceneSlots}
          onToggleAutoDucking={handleToggleAutoDucking}
          onToggleTestSignal={handleToggleTestSignal}
          onChangeTestSignalLevelDb={handleChangeTestSignalLevelDb}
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
          aiMessages={aiMessages}
          aiIsRunning={aiIsRunning}
          aiThinkingLevel={aiThinkingLevel}
          aiAutoApply={aiAutoApply}
          aiCanUndo={aiUndoStack.length > 0}
          aiPermissions={aiPermissions}
          aiNetworkStatus={aiNetworkStatus}
          onChangeAiThinkingLevel={setAiThinkingLevel}
          onChangeAiAutoApply={setAiAutoApply}
          onToggleAiPermission={handleToggleAiPermission}
          onGrantAllAiNetworkPerms={handleGrantAllAiNetworkPerms}
          onRefreshAiNetwork={() => void refreshAiNetworkStatus()}
          onSyncAllOsc={() => {
            const count = syncChannelsToOsc(undefined, true);
            if (count > 0) {
              showToast(`Đã đồng bộ ${count} tham số 32CH sang Mixer OSC`);
            }
          }}
          onSendAiPrompt={(prompt) => void handleSendAiPrompt(prompt)}
          onApplyLocalAiMacro={handleApplyLocalAiMacro}
          onApplyAiActions={(msgId, actions) => executeAiActions(actions, msgId)}
          onInspectAiTarget={handleInspectAiTarget}
          onUndoAiMix={handleUndoAiMix}
          onClearAiMessages={() => setAiMessages([])}
          getLiveAiTelemetry={getLiveAiTelemetry}
        />
      </div>

      {/* BOTTOM FADER BAY + MASTER DOCK */}
      <MasterDock
        channels={channels}
        activeBankLayer={activeBankLayer}
        selectedChId={selectedChId}
        sendsOnFaderIdx={sendsOnFaderIdx}
        currentSceneSlot={currentSceneSlot}
        savedSceneSlots={savedSceneSlots}
        sceneNames={sceneNames}
        muteGroups={muteGroups}
        onSelectBankLayer={setActiveBankLayer}
        onSelectChannel={setSelectedChId}
        onToggleMute={handleToggleMute}
        onToggleSolo={handleToggleSolo}
        onClearSolo={handleClearSolo}
        onToggleLink={handleToggleLink}
        onFaderChange={handleFaderChange}
        onToggleSof={handleToggleSof}
        onExitSof={handleExitSof}
        onSaveCurrentScene={handleSaveCurrentScene}
        onLoadScene={handleLoadScene}
        onToggleMuteGroup={handleToggleMuteGroup}
        onRegisterMeterRef={registerMeterRef}
      />

      <ConsoleModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        hwState={hwState}
        audioDevices={audioDevices}
        selectedAudioDeviceId={selectedAudioDeviceId}
        selectedChannel={selectedChannel}
        winAudioProfile={winAudioProfile}
        winSplitMode={winSplitMode}
        autoHotplug={autoHotplug}
        audioTelemetry={audioTelemetry}
        onChangeWinAudioProfile={(profile) => {
          setWinAudioProfile(profile);
          void audioEngine.resetContextForProfileIfIdle(profile).then((r) => {
            setAudioTelemetry(audioEngine.getAudioTelemetry());
            showToast(
              r.recreated
                ? `Audio Profile: ${profile} (${Math.round(r.sampleRate / 1000)}kHz sẵn sàng)`
                : `Audio Profile: ${profile}`,
            );
          });
        }}
        onChangeWinSplitMode={(mode) => {
          setWinSplitMode(mode);
          if (usbAudioActive && selectedAudioDeviceId) {
            void routeDeviceStreamToChannel(selectedAudioDeviceId, usbActiveLabel || 'USB Audio', selectedChId, mode);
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
      />
    </div>
  );
}
