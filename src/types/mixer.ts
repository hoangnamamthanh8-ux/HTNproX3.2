export type ChannelKind = 'input' | 'fx' | 'grp' | 'aux' | 'dca' | 'mtx' | 'master';
export type ScribbleColor = 'blue' | 'cyan' | 'amber' | 'purple' | 'red' | 'green';
export type EqBandKey = 'low' | 'lomid' | 'himid' | 'high';
export type EqModel = 'WING' | 'VINTAGE';
export type BankLayerId =
  | '1-12fx'
  | '13-24'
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
  | 'MATRIX';

export type SetupSubTab = 'connect' | 'channels' | 'scenes';

export type LcdThemeId = 'obsidian' | 'navy' | 'slate' | 'amber' | 'emerald' | 'daylight' | 'custom';
export type LcdContrastLevel = 'normal' | 'high' | 'bright';

export interface LcdThemePreset {
  id: LcdThemeId;
  label: string;
  shortLabel: string;
  desc: string;
  swatchClass: string;
  isLight?: boolean;
}

export type AppThemeId =
  | 'obsidian'
  | 'navy'
  | 'slate'
  | 'amber'
  | 'emerald'
  | 'crimson'
  | 'violet'
  | 'cyan'
  | 'rosegold'
  | 'daylight'
  | 'custom';

export interface AppThemePreset {
  id: AppThemeId;
  label: string;
  shortLabel: string;
  desc: string;
  swatchHex: string;
  accentHex: string;
  mappedLcdTheme: LcdThemeId;
  isLight?: boolean;
}

export type StripIconKey =
  | 'auto'
  | 'drums'
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'tom'
  | 'cymbal'
  | 'mic'
  | 'headmic'
  | 'guitar'
  | 'eguitar'
  | 'aguitar'
  | 'bass'
  | 'keys'
  | 'synth'
  | 'brass'
  | 'sax'
  | 'trumpet'
  | 'violin'
  | 'tranh'
  | 'dj'
  | 'playback'
  | 'speaker'
  | 'full'
  | 'sub'
  | 'monitor'
  | 'linearray'
  | 'column'
  | 'iem'
  | 'phones'
  | 'amp'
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
  locked?: boolean;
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
  preampPad20?: boolean;
  preampModel?: PreampModel;
  preampDrive?: number;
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
  dynEqOn?: boolean;
  dynEqFreq?: number;
  dynEqQ?: number;
  dynEqThreshDb?: number;
  dynEqMaxCutDb?: number;
  deEsserOn?: boolean;
  deEsserFreq?: number;
  deEsserThreshDb?: number;
  deEsserMaxCutDb?: number;
  heater: HeaterState;
  recallSafe?: boolean;
  isMaster?: boolean;
  meter: number;
  grMeter: number;
  gateClosed: boolean;
}

export type PreampModel = 'CLEAN' | 'TUBE' | 'NEVE' | 'SSL' | 'API';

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
export type WinAudioProfile =
  | 'ULTRA_LOW_LATENCY'
  | 'LOW_LATENCY'
  | 'WASAPI_48K'
  | 'WASAPI_44K';
export type AudioBufferSize = 0 | 32 | 64 | 128 | 256 | 512 | 1024;

export interface AudioTelemetrySnapshot {
  sampleRate: number;
  baseLatencyMs: number;
  ctxBaseLatencyMs?: number;
  outputLatencyMs?: number;
  streamLatencyMs?: number | null;
  bufferFrames?: number;
  targetLatencyMs?: number;
  targetBufferSamples?: AudioBufferSize;
  customLatencyMs?: number | null;
  pendingRestart?: boolean;
  latencyMeasured?: boolean;
  state?: string;
  activeInputCount: number;
  activeOutputCount: number;
  workletActive?: boolean;
  setSinkIdSupported?: boolean;
  midiSupported?: boolean;
  defaultOutputMuted?: boolean;
  inputSampleRate?: number | null;
  sampleRateMismatch?: boolean;
  splitSummary?: {
    deviceId: string;
    label: string;
    channelCount: number;
    sampleRate: number;
    routedChannels: number[];
  }[];
}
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

export type FxEqBandType = 'bell' | 'highpass' | 'lowshelf' | 'highshelf' | 'notch';

export interface FxEqBand {
  type: FxEqBandType;
  freq: number;
  gain: number;
  q: number;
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
  eqBands?: FxEqBand[];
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
  roomCaptured?: boolean;
  capturedAt?: string;
}

export interface RoomCaptureFrame {
  timeMs: number;
  rmsDb: number;
  peakDb: number;
  bandDb15: number[];
  highBandDb: number;
  lowBandDb: number;
}

export interface RoomFxCaptureResult {
  captureChId: number;
  targetModeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  saveEqChId: number;
  durationSec: number;
  sampleCount: number;
  peakDb: number;
  rmsDb: number;
  valid: boolean;
  reason?: string;
  echoDetected: boolean;
  echoDelayMs: number;
  echoRepeatPct: number;
  echoPreDelayMs: number;
  echoLevelPct: number;
  echoHpfHz: number;
  echoLpfHz: number;
  echoConfidence: number;
  reverbTimeSec: number;
  reverbPreDelayMs: number;
  reverbLevelPct: number;
  reverbHpfHz: number;
  reverbLpfHz: number;
  reverbDampHz: number;
  eq15Gains: number[];
  avgSpectrumDb: number[];
  suggestedHpfHz: number;
  capturedAt: string;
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
  customAutoFxModes?: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, AutoFxModePreset>>;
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
  isVirtual?: boolean;
  usbVidPid?: string;
  driverKind: 'MAC_LPB' | 'WIN_ASIO' | 'USB' | 'MIC' | 'AUDIO';
}

export interface ScannedOutputDevice {
  deviceId: string;
  groupId: string;
  label: string;
  shortLabel: string;
  usbVidPid?: string;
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
  matrixMr32State?: MatrixMr32State;
  driveRackState?: DriveRackState;
  globalParams: GlobalParams;
  autoFbeActive: boolean;
  autoDucking?: boolean;
  proQBands?: ProQBand[];
  roomEqActive?: boolean;
  activeBankLayer: BankLayerId;
  selectedChId: number;
  recallScope?: SceneRecallScope;
  inOutPatch?: {
    activeInputs: string[];
    activeOutputs: string[];
    viewMode: 'patchbay' | 'ports';
  };
  displayPrefs?: {
    appTheme?: AppThemeId;
    lcdTheme: LcdThemeId;
    lcdContrast: LcdContrastLevel;
    lcdCustomBg: string;
  };
  usbAudioPrefs?: {
    preferredDeviceId: string;
    preferredDeviceLabel?: string;
    autoHotplug: boolean;
    winProfile?: WinAudioProfile;
    bufferSamples?: AudioBufferSize;
    customLatencyMs?: number | null;
    splitMode?: WinSoundcardMode;
    muteDefaultMasterOnExternalOut?: boolean;
    lanIp?: string;
    lanPort?: number;
    wifiSsid?: string;
    wifiHost?: string;
    wifiAutoReconnect?: boolean;
  };
}

export type MatrixBusId = 1 | 2 | 3 | 4 | 5 | 6;
export type MatrixSourceBank = 'BUSES' | 'CH1_16' | 'CH17_32' | 'ACTIVE';
export type MatrixTapMode = 'PRE' | 'POST';
export type MatrixSlope = 12 | 24;
export type MatrixMr32PresetId =
  | 'foh_sub_delay'
  | 'split_zones'
  | 'broadcast_mix'
  | 'mono_fill'
  | 'flat_reset';

export interface MatrixCrosspoint {
  on: boolean;
  levelPct: number;
  tap: MatrixTapMode;
  polarity: boolean;
}

export interface MatrixEqBand {
  freq: number;
  gain: number;
  q: number;
}

export interface MatrixOutputBus {
  id: MatrixBusId;
  name: string;
  linkedNext: boolean;
  faderPct: number;
  mute: boolean;
  solo: boolean;
  polarity: boolean;
  delayMs: number;
  hpfOn: boolean;
  hpfFreq: number;
  hpfSlope: MatrixSlope;
  lpfOn: boolean;
  lpfFreq: number;
  lpfSlope: MatrixSlope;
  eqOn: boolean;
  eqBands: {
    low: MatrixEqBand;
    mid: MatrixEqBand;
    high: MatrixEqBand;
  };
  limiterOn: boolean;
  limiterThrDb: number;
  crosspoints: Record<string, MatrixCrosspoint>;
}

export interface MatrixMr32State {
  selectedMatrixId: MatrixBusId;
  sourceBank: MatrixSourceBank;
  selectedSourceId: string;
  tempCelsius: number;
  buses: Record<MatrixBusId, MatrixOutputBus>;
}

export type DriveWayId = 'sub' | 'mid' | 'high';

export type DriveRouteTarget =
  | 'MAIN'
  | 'AUX1'
  | 'AUX2'
  | 'AUX3'
  | 'AUX4'
  | 'AUX5'
  | 'AUX6'
  | 'MON1'
  | 'MON2'
  | 'MON3'
  | 'MON4'
  | 'MON5';

export type DriveHardwareOutPair =
  | 'DEFAULT'
  | 'OUT_1_2'
  | 'OUT_3_4'
  | 'OUT_5_6'
  | 'OUT_7_8';

export interface DriveWayState {
  id: DriveWayId;
  label: 'SUB' | 'MID' | 'HIGH';
  shortRange: string;
  faderPct: number;
  mute: boolean;
  solo: boolean;
  polarity: boolean;
  hpfHz?: number;
  lpfHz?: number;
  delayMs?: number;
  slope?: 6 | 12 | 24 | 48;
  inputDb?: number;
  mixPct?: number;
  outputDb?: number;
  autoGain?: boolean;
  routeTarget?: DriveRouteTarget;
  outputPair?: DriveHardwareOutPair;
}

export type DriveRackState = Record<DriveWayId, DriveWayState>;
