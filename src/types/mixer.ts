export type ChannelKind = 'input' | 'fx' | 'grp' | 'aux' | 'dca' | 'mtx' | 'master';
export type ScribbleColor = 'blue' | 'cyan' | 'amber' | 'purple' | 'red' | 'green';
export type EqBandKey = 'low' | 'lomid' | 'himid' | 'high';
export type EqModel = 'WING' | 'VINTAGE';
export type BankLayerId =
  | '1-12fx'
  | '1-8'
  | '9-16'
  | '17-24'
  | '25-32'
  | 'FX'
  | 'GRP'
  | 'AUX'
  | 'DCA'
  | 'MATRIX';

export type LcdPageId =
  | 'METERS'
  | 'HOME'
  | 'ROUTING'
  | 'SETUP'
  | 'LIBRARY'
  | 'EFFECTS'
  | 'AUTOFBE'
  | 'CONNECT'
  | 'MUTEG'
  | 'UTILITY'
  | 'AI_AGENT';

export type SetupSubTab = 'connect' | 'channels' | 'scenes';

export type StripIconKey =
  | 'auto'
  | 'drums'
  | 'kick'
  | 'snare'
  | 'mic'
  | 'guitar'
  | 'bass'
  | 'keys'
  | 'brass'
  | 'violin'
  | 'dj'
  | 'speaker'
  | 'fx'
  | 'grid';

export interface EqBandParam {
  freq: number;
  gain: number;
}

export interface FbeNotch {
  freq: number;
  q: number;
  gain: number;
  active: boolean;
  band15Idx?: number;
  band15Delta?: number;
  source?: 'fbe' | 'vocal';
  peakDb?: number;
}

export interface HeaterStages {
  sat: boolean;
  tone: boolean;
  eq: boolean;
  cleaner: boolean;
  transients: boolean;
  comp: boolean;
  clipper: boolean;
}

export interface HeaterState {
  mode: 'natural' | 'auto';
  stages: HeaterStages;
  toneLow: number;
  toneMid: number;
  toneHi: number;
  toneLowFreq: number;
  toneMidFreq: number;
  toneHiFreq: number;
  compPct: number;
  compModel: 'Diode Bridge' | 'VCA Punch' | 'Opto 2A' | 'FET 76';
  compAtk: number;
  compRel: number;
  compMix: number;
  compOut: number;
  scFltr: boolean;
  limiter: boolean;
  satPreamp: string;
  satDrive: number;
  satMix: number;
  satCircuit: string;
  masterWidth: number;
  masterChan: 'LR' | 'L' | 'R';
  masterOut: number;
  trIntensity: number;
  trMode: 'Sharp' | 'Punch' | 'Smooth';
  trAtk: number;
  trSustain: number;
  gateThr?: number;
  gateHold: number;
  deEss: number;
  cleanQ: number;
  cleanMode: 'General' | 'Vocal Silk' | 'Harsh Tame';
  adaptive: boolean;
  hpfCut?: number;
  clipThr: number;
  clipOut: number;
  inputTrimDb?: number;
  cleanerThrDb?: number;
  trFocusHz?: number;
  trOutDb?: number;
  clipMode?: 'Smooth' | 'Hard' | 'Tape';
  masterMixPct?: number;
  monoizer?: boolean;
  autoView?: boolean;
  amountPct?: number;
}

export interface MixerChannel {
  id: number;
  kind: ChannelKind;
  code: string;
  name: string;
  group: string;
  color: ScribbleColor;
  customColor: string | null;
  icon: StripIconKey | null;
  fader: number;
  gain: number;
  hpfOn: boolean;
  hpfFreq: number;
  lpfOn: boolean;
  lpfFreq: number;
  gateOn: boolean;
  gateThr: number;
  compOn: boolean;
  compThr: number;
  eqOn: boolean;
  eqModel: EqModel;
  eqBands: Record<EqBandKey, EqBandParam>;
  eq15Gains: number[];
  mute: boolean;
  solo: boolean;
  linked: boolean;
  phantom48v: boolean;
  phase: boolean;
  pan: number;
  xtecInsert: boolean;
  fxSend: number;
  sends: number[];
  inputSource: string;
  grpIdx: number;
  dcaIdx: number;
  fbeNotches: FbeNotch[];
  fbeActive?: boolean;
  vocalAssistActive?: boolean;
  heater: HeaterState;
  recallSafe?: boolean;
  isMaster?: boolean;
  meter: number;
  grMeter: number;
  gateClosed: boolean;
}

export interface ProQBand {
  type: 'hpf' | 'bell' | 'shelf';
  freq: number;
  gain: number;
  q: number;
  color: string;
  fill: string;
  halo: boolean;
  dyn?: number;
}

export interface GeqState {
  active: boolean;
  rtaTap: 'pre' | 'post';
  abSlot: 'A' | 'B';
  targetId: number;
  selectedBand: number;
  peakHold: boolean;
  freeze: boolean;
  hpfOn: boolean;
  hpfFreq: number;
  lpfOn: boolean;
  lpfFreq: number;
  bandsA: number[];
  bandsB: number[];
  subAlign: {
    delayMs: number;
    lpfHz: number;
    polInvert: boolean;
    corrPct: number;
  };
}

export interface XtecSideState {
  gain: number;
  loBoost: number;
  loAtt: number;
  hiBoost: number;
  hiAtt: number;
  attSel: number;
  loFreqIdx: number;
  hiBw: number;
  hiFreqIdx: number;
}

export interface XtecState {
  activeSide: 'A' | 'B';
  active: boolean;
  transformer: boolean;
  A: XtecSideState;
  B: XtecSideState;
}

export type FxProcMode = 'INDEPENDENT' | 'STEREO' | 'DUAL_MONO' | 'PARALLEL';
export type FxRouteMode = 'SEND_RETURN' | 'INSERT_CH' | 'BUS_GROUP' | 'PARALLEL';
export type OutputBusTarget = 'MAIN_LR' | 'MON1' | 'MON2' | 'IEM1' | 'MTX1';
export type WinSoundcardMode = 'MONO' | 'STEREO_SPLIT' | 'MULTI_CH';
export type WinAudioProfile = 'WASAPI_48K' | 'WASAPI_44K' | 'LOW_LATENCY';
export type TestSignalMode = 'pink' | 'sine1k' | 'sweep';
export type ChannelStripPresetId =
  | 'vocal_male'
  | 'vocal_female'
  | 'mc_speech'
  | 'kick'
  | 'snare'
  | 'acoustic'
  | 'music_dj'
  | 'flat';

export type FxSlotId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type FxActiveSlot = FxSlotId | 'XTEC';

export type X32PluginCategory =
  | 'REVERB'
  | 'DELAY'
  | 'MODULATION'
  | 'DYNAMICS'
  | 'EQ_ENHANCER';

export type X32FaceplateTheme =
  | 'emerald-rev'
  | 'amber-delay'
  | 'violet-mod'
  | 'gunmetal-76'
  | 'tube-fair'
  | 'opto-la2a'
  | 'cobalt-xtec'
  | 'ruby-exciter'
  | 'gold-combinator';

export interface X32PluginParamDef {
  key: string;
  label: string;
  shortLabel: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultVal: number;
  accent?: 'cyan' | 'amber' | 'green' | 'purple' | 'orange' | 'red';
}

export interface X32PluginDef {
  id: string;
  name: string;
  hardwareModel: string;
  category: X32PluginCategory;
  faceplateTheme: X32FaceplateTheme;
  summary: string;
  isInsertPreferred: boolean;
  params: X32PluginParamDef[];
}

export type EchoBpmDivision = '1/4' | '1/8d' | '1/8' | '1/16';

export interface EchoParams {
  levelPct: number;
  directPct: number;
  delayMs: number;
  repeatPct: number;
  preDelayMs: number;
  rChDelayOffsetPct: number;
  rChPreDelayPct: number;
  hpfHz: number;
  lpfHz: number;
  mode: 'STEREO' | 'PING_PONG' | 'MOD_TAPE';
  bpmSync: boolean;
  bpmDivision?: EchoBpmDivision;
  modDepthPct: number;
}

export interface FxSlotState {
  power: boolean;
  engine: string;
  route: string;
  procMode: FxProcMode;
  routeMode: FxRouteMode;
  presetModeId?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  ratio: '4:1' | '8:1' | '12:1' | 'ALL';
  p1: number;
  p2: number;
  p3: number;
  pluginParams?: Record<string, number>;
  insertTargetChId?: number;
  echo?: EchoParams;
  title: string;
  sub: string;
}

export interface AutoFxModePreset {
  id: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  name: string;
  sub: string;
  accentColor: string;
  echoPct: number;
  reverbPct: number;
  desc: string;
  echoLevelDirect: string;
  echoDelayMs: number;
  echoRepeatPct: number;
  echoPreDelayMs: number;
  rChDelayPre: string;
  echoHpfLpf: string;
  reverbLevelDirect: string;
  reverbTimeSec: number;
  reverbPreDelayMs: number;
  reverbHpfLpf: string;
  recommendedEngine: string;
  p1: number;
  p2: number;
  p3: number;
}

export interface VocalStage {
  id: number;
  name: string;
  detail: string;
  on: boolean;
  tag: string;
}

export interface FxRackState {
  activeSlot: FxActiveSlot;
  slots: Record<FxSlotId, FxSlotState>;
  vocalPreset: 'pop' | 'bolero' | 'live';
  vocalStages: VocalStage[];
}

export interface GlobalParams {
  monLevel: number;
  talkLevel: number;
}

export interface LicenseState {
  activated: boolean;
  serial: string;
  activationCode: string;
}

export interface ScannedAudioDevice {
  deviceId: string;
  groupId: string;
  label: string;
  shortLabel: string;
  score: number;
  isUsbOrInterface: boolean;
  isMacLoopback: boolean;
  isWinAsio: boolean;
  isBuiltIn: boolean;
  isBluetooth?: boolean;
  usbVidPid?: string;
  driverKind: 'MAC_LPB' | 'WIN_ASIO' | 'USB' | 'MIC' | 'AUDIO';
}

export interface ScannedOutputDevice {
  deviceId: string;
  groupId: string;
  label: string;
  shortLabel: string;
  isDefault: boolean;
}

export interface MultiInputRoute {
  deviceId: string;
  label: string;
  chId: number;
  enabled: boolean;
  channelCount?: number;
  sampleRate?: number;
  splitMode?: WinSoundcardMode;
}

export interface MultiOutputRoute {
  deviceId: string;
  label: string;
  bus: OutputBusTarget;
  enabled: boolean;
  sinkSupported: boolean;
  error?: string;
}

export interface PacketLogEntry {
  id: string;
  ts: string;
  dir: 'TX' | 'RX';
  transport: string;
  msg: string;
}

export type OscLinkStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface HwConnectionState {
  usbConnected: boolean;
  usbDevices: { name: string; vendorId: number; productId: number }[];
  midiInputs: { id: string; name: string }[];
  midiOutputs: { id: string; name: string }[];
  midiLearnActive: boolean;
  lastMidiCc: string | null;
  lanConnected: boolean;
  lanStatus?: OscLinkStatus;
  lanError?: string | null;
  lanIp: string;
  lanPort: number;
  lanLatencyMs: number | null;
  wifiConnected: boolean;
  wifiStatus?: OscLinkStatus;
  wifiError?: string | null;
  wifiSsid: string;
  wifiHost: string;
  wifiAutoReconnect: boolean;
  wifiLatencyMs: number | null;
  packetLogs: PacketLogEntry[];
}

export interface InOutNodeDef {
  id: string;
  label?: string;
  rack?: string;
  name?: string;
  st?: boolean;
  topPct?: number;
  spacer?: boolean;
  type?: 'in' | 'out';
}

export type InOutEdge = [fromId: string, toId: string, label?: string, isSidechain?: boolean];

export interface SceneRecallScope {
  faders: boolean;
  eq: boolean;
  dynamics: boolean;
  fxRouting: boolean;
  preampNames: boolean;
}

export interface MidiBinding {
  cc: number;
  midiChannel: number;
  chId: number;
  target: 'fader' | 'mute' | 'pan';
}

export interface FullShowPayload {
  version: string;
  channels: Partial<MixerChannel>[];
  muteGroups: boolean[];
  xtecState: XtecState;
  geqState: GeqState;
  fxRackState: FxRackState;
  globalParams: GlobalParams;
  autoFbeActive: boolean;
  autoDucking?: boolean;
  proQBands?: ProQBand[];
  roomEqActive?: boolean;
  activeBankLayer: BankLayerId;
  selectedChId: number;
  recallScope?: SceneRecallScope;
  usbAudioPrefs?: {
    preferredDeviceId: string;
    preferredDeviceLabel?: string;
    autoHotplug: boolean;
    winProfile?: WinAudioProfile;
    splitMode?: WinSoundcardMode;
    muteDefaultMasterOnExternalOut?: boolean;
    lanIp?: string;
    lanPort?: number;
    wifiSsid?: string;
    wifiHost?: string;
    wifiAutoReconnect?: boolean;
  };
}

export type AiThinkingLevel = 'low' | 'medium' | 'high';

export interface AiNetworkPermissions {
  autoDirectOnOnline: boolean;
  allowConsoleDirectWrite: boolean;
  allowOscLanWifiBridge: boolean;
  allowWebSearchGrounding: boolean;
}

export interface AiNetworkTelemetry {
  browserOnline: boolean;
  connectionKind: string;
  effectiveType?: string;
  downlinkMbps?: number;
  rttMs?: number;
  lanOscConnected: boolean;
  lanStatus: OscLinkStatus;
  lanIp: string;
  lanPort: number;
  lanLatencyMs: number | null;
  wifiOscConnected: boolean;
  wifiStatus: OscLinkStatus;
  wifiSsid: string;
  wifiHost: string;
  wifiLatencyMs: number | null;
  localInterfaces: { name: string; address: string; subnetPrefix: string }[];
  serverReachable: boolean;
  hasGeminiKey: boolean;
}

export type AiConsoleActionType =
  | 'SET_CHANNEL_MIX'
  | 'SET_CHANNEL_DYNAMICS'
  | 'SET_CHANNEL_PEQ'
  | 'APPLY_CHANNEL_PRESET'
  | 'CONFIGURE_HEATER'
  | 'CONFIGURE_FX_SLOT'
  | 'CONFIGURE_XTEC'
  | 'CONFIGURE_MASTER_GEQ'
  | 'CONFIGURE_FBE_DUCK'
  | 'CONTROL_MUTE_SCENE'
  | 'APPLY_SHOW_MACRO'
  | 'NETWORK_OSC_CONTROL';

export interface AiConsoleAction {
  id: string;
  type: AiConsoleActionType;
  label: string;
  target: string;
  payload: Record<string, unknown>;
}

export interface AiTelemetryChannelSummary {
  id: number;
  code: string;
  name: string;
  kind: ChannelKind;
  fader: number;
  gain: number;
  mute: boolean;
  solo: boolean;
  pan: number;
  fxSend: number;
  hpfOn: boolean;
  hpfFreq: number;
  eqOn: boolean;
  eqModel: EqModel;
  eqBands: Record<EqBandKey, EqBandParam>;
  gateOn: boolean;
  gateThr: number;
  compOn: boolean;
  compThr: number;
  compRatio: string;
  xtecInsert: boolean;
  fbeNotchesCount: number;
  inputSource: string;
  meterPct: number;
}

export interface AiConsoleSnapshot {
  selectedChId: number;
  activeLcdPage: LcdPageId;
  bpm: number;
  autoFbeActive: boolean;
  autoDucking: boolean;
  usbAudioActive: boolean;
  mainPeakLDb: number;
  mainPeakRDb: number;
  phaseCorrelation: number;
  topRtaPeaks: { freqHz: number; db: number }[];
  channels: AiTelemetryChannelSummary[];
  master: {
    fader: number;
    mute: boolean;
    geqActive: boolean;
    geqAbSlot: 'A' | 'B';
    subDelayMs: number;
    subCorrPct: number;
    xtecBypass: boolean;
    xtecLoFreq: number;
    xtecLoBoost: number;
    xtecHiFreq: number;
    xtecHiBoost: number;
  };
  fxSlots: {
    slotId: FxSlotId;
    engine: string;
    power: boolean;
    routeMode: FxRouteMode;
    insertTargetChId?: number;
    mix: number;
    decay: number;
    preDelay: number;
    pluginParams?: Record<string, number>;
  }[];
  muteGroups: boolean[];
  networkStatus?: AiNetworkTelemetry;
  permissions?: AiNetworkPermissions;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  ts: string;
  thinkingSummary?: string;
  toolNames?: string[];
  actions?: AiConsoleAction[];
  applied?: boolean;
}

