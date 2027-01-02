import {
  AutoFxModePreset,
  BankLayerId,
  ChannelStripPresetId,
  EchoBpmDivision,
  EchoParams,
  EqBandKey,
  EqBandParam,
  EqModel,
  FbeNotch,
  FullShowPayload,
  FxRackState,
  FxRouteMode,
  FxSlotId,
  FxSlotState,
  HeaterState,
  LcdContrastLevel,
  LcdThemeId,
  MatrixBusId,
  MatrixCrosspoint,
  MatrixMr32PresetId,
  MatrixMr32State,
  MatrixOutputBus,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ProQBand,
  RoomCaptureFrame,
  RoomFxCaptureResult,
  SceneRecallScope,
  ScribbleColor,
  StripIconKey,
  VocalStage,
  X32PluginCategory,
  X32PluginDef,
} from '../types/mixer';

export function faderPctToLinearGain(pct: number): number {
  if (pct <= 0) return 0;
  const clamped = Math.max(0, Math.min(100, pct));
  const db = clamped >= 82 ? ((clamped - 82) / 18) * 10 : ((clamped - 82) / 82) * 60;
  return Math.pow(10, db / 20);
}

export function faderToDbLabel(pct: number): string {
  if (pct <= 0) return '-∞';
  const clamped = Math.max(0, Math.min(100, pct));
  const db = clamped >= 82 ? ((clamped - 82) / 18) * 10 : ((clamped - 82) / 82) * 60;
  return (db >= 0 ? '+' : '') + db.toFixed(1);
}

export function faderPctToDb(pct: number): number {
  if (pct <= 0) return -60;
  const clamped = Math.max(0, Math.min(100, pct));
  return clamped >= 82 ? ((clamped - 82) / 18) * 10 : ((clamped - 82) / 82) * 60;
}

export function dbToFaderPct(db: number): number {
  if (db <= -60) return 0;
  if (db >= 10) return 100;
  return db >= 0 ? 82 + (db / 10) * 18 : 82 + (db / 60) * 82;
}

export function formatHzCompact(hz: number): string {
  return hz >= 1000
    ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k`
    : `${Math.round(hz)}`;
}

export function evalProQBandDb(band: ProQBand, freq: number): number {
  if (band.type === 'hpf') {
    if (freq >= band.freq * 1.45) return 0;
    const oct = Math.max(0, Math.log2((band.freq * 1.45) / Math.max(15, freq)));
    return Math.max(-14, -oct * 13.5);
  }
  if (band.type === 'shelf') {
    const oct = Math.log2(freq / band.freq);
    return band.gain / (1 + Math.exp(-oct * 2.1));
  }
  const oct = Math.log2(freq / band.freq);
  return band.gain * Math.exp(-oct * oct * (band.q * 1.65));
}

export function evalPEQCurveDb(
  freq: number,
  options: {
    eqOn: boolean;
    eqModel: EqModel;
    eqBands: Record<EqBandKey, EqBandParam>;
    hpfOn: boolean;
    hpfFreq: number;
    lpfOn: boolean;
    lpfFreq: number;
    fbeNotches?: FbeNotch[];
    licenseActivated?: boolean;
  },
): number {
  let db = 0;
  const qWidth = options.eqModel === 'VINTAGE' ? 1.05 : 1.6;
  if (options.eqOn) {
    Object.values(options.eqBands).forEach((b) => {
      const octaves = Math.log2(freq / Math.max(15, b.freq));
      db += b.gain * Math.exp(-octaves * octaves * qWidth);
    });
  }
  if (options.hpfOn && freq < options.hpfFreq) {
    db -= Math.min(24, Math.log2(options.hpfFreq / Math.max(15, freq)) * 12);
  }
  if (options.lpfOn && freq > options.lpfFreq) {
    db -= Math.min(24, Math.log2(freq / Math.max(100, options.lpfFreq)) * 12);
  }
  if (options.licenseActivated !== false && Array.isArray(options.fbeNotches)) {
    options.fbeNotches
      .filter((n) => n.active)
      .forEach((n) => {
        const oct = Math.log2(freq / Math.max(20, n.freq));
        db += n.gain * Math.exp(-oct * oct * 36);
      });
  }
  return db;
}

export function evalEq15CurveDb(
  freq: number,
  eqOn: boolean,
  eq15Gains: number[] | undefined,
  freqs15: readonly number[],
): number {
  if (!eqOn || !Array.isArray(eq15Gains) || eq15Gains.length === 0 || !freqs15.length) return 0;
  let db = 0;
  const fSafe = Math.max(15, freq);
  const len = Math.min(eq15Gains.length, freqs15.length);
  for (let i = 0; i < len; i++) {
    const g = eq15Gains[i];
    if (!g) continue;
    const oct = Math.log2(fSafe / Math.max(15, freqs15[i]));
    db += g * Math.exp(-oct * oct * 3.8);
  }
  return db;
}

export function evalCombinedChannelEqDb(
  freq: number,
  options: {
    eqOn: boolean;
    eqModel: EqModel;
    eqBands: Record<EqBandKey, EqBandParam>;
    eq15Gains?: number[];
    freqs15: readonly number[];
    hpfOn: boolean;
    hpfFreq: number;
    lpfOn: boolean;
    lpfFreq: number;
    fbeNotches?: FbeNotch[];
    licenseActivated?: boolean;
  },
): { peqDb: number; eq15Db: number; totalDb: number } {
  const peqDb = evalPEQCurveDb(freq, options);
  const eq15Db = evalEq15CurveDb(freq, options.eqOn, options.eq15Gains, options.freqs15);
  return {
    peqDb,
    eq15Db,
    totalDb: Math.max(-24, Math.min(20, peqDb + eq15Db)),
  };
}

export function makeSaturationCurve(
  driveDb = 0,
  mixPct = 60,
  clipThrDb = 0,
  satOn = true,
  clipperOn = false,
): Float32Array {
  const n = 256;
  const curve = new Float32Array(n);
  const drv = satOn ? 1 + (driveDb / 24) * 4.5 * (mixPct / 100) : 1;
  const ceiling = clipperOn ? Math.max(0.12, Math.pow(10, clipThrDb / 20)) : 1.0;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    let y = satOn ? Math.tanh(x * drv) / Math.tanh(drv) : x;
    if (clipperOn) y = Math.max(-ceiling, Math.min(ceiling, y));
    curve[i] = y;
  }
  return curve;
}

export function computeSubAlignCorrelation(delayMs: number, polInvert: boolean): number {
  const idealDelay = 2.8;
  return Math.max(
    42,
    Math.min(99, Math.round(98 - Math.abs(delayMs - idealDelay) * 8 - (polInvert ? 22 : 0))),
  );
}

export function computeMachineFingerprint(seedInput?: string): string {
  const seed =
    seedInput ??
    (typeof navigator !== 'undefined'
      ? `${navigator.platform || 'DESK'}|${navigator.language || 'vi'}|${navigator.hardwareConcurrency || 4}|${typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : '1280x800'}`
      : 'DESK|vi|4|1440x900');
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `DEV-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export function generateSerialFromDevice(seedInput?: string): string {
  const fp = computeMachineFingerprint(seedInput);
  return `HTNPRO-2026-${fp.replace('DEV-', '').replace('-', '').slice(0, 4) || '0387'}`;
}

export function normalizeSerialInput(raw: string): string {
  const clean = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  const m = clean.match(/^DEV-([A-Z0-9]{4})-[A-Z0-9]{4}$/);
  if (m) return `HTNPRO-2026-${m[1]}`;
  if (/^[A-Z0-9]{4}$/.test(clean)) return `HTNPRO-2026-${clean}`;
  return clean;
}

export function computeExpectedCodeForSerial(serial: string): string {
  const clean = normalizeSerialInput(serial) || 'HTNPRO-2026-0387';
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2 ^ (ch + i * 13), 2246822519);
  }
  return `HTN12-2026-${(Math.abs(h1) % 9000) + 1000}-${(Math.abs(h2) % 9000) + 1000}`;
}

export function verifyOfflineLicenseKey(
  serialRaw: string,
  codeRaw: string,
  fallbackSerial?: string,
): { valid: boolean; serial: string; expectedCode: string } {
  const serial = normalizeSerialInput(serialRaw) || fallbackSerial || generateSerialFromDevice();
  const expectedCode = computeExpectedCodeForSerial(serial);
  const cleanCode = (codeRaw || '').trim().toUpperCase();
  return {
    valid: cleanCode.length > 0 && cleanCode === expectedCode,
    serial,
    expectedCode,
  };
}

export function getLinkPartner(channels: MixerChannel[], ch: MixerChannel | undefined): MixerChannel | null {
  if (!ch || ch.isMaster || ch.id < 1 || ch.id > 62) return null;
  const partnerId = ch.id % 2 === 1 ? ch.id + 1 : ch.id - 1;
  const partner = channels.find((c) => c.id === partnerId);
  if (!partner || partner.kind !== ch.kind) return null;
  return partner;
}

export function getActiveBankLayout(
  channels: MixerChannel[],
  layer: BankLayerId,
): { left: MixerChannel[]; mid: MixerChannel[] } {
  if (layer === '1-12fx') {
    return {
      left: channels.filter((c) => c.id >= 1 && c.id <= 6),
      mid: channels.filter((c) => c.id >= 7 && c.id <= 12),
    };
  }
  if (layer === '13-24') {
    return {
      left: channels.filter((c) => c.id >= 13 && c.id <= 18),
      mid: channels.filter((c) => c.id >= 19 && c.id <= 24),
    };
  }
  let list: MixerChannel[] = [];
  if (layer === '1-8') list = channels.filter((c) => c.id >= 1 && c.id <= 8);
  else if (layer === '9-16') list = channels.filter((c) => c.id >= 9 && c.id <= 16);
  else if (layer === '17-24') list = channels.filter((c) => c.id >= 17 && c.id <= 24);
  else if (layer === '25-32') list = channels.filter((c) => c.id >= 25 && c.id <= 32);
  else if (layer === 'FX') list = channels.filter((c) => (c.id >= 33 && c.id <= 36) || (c.id >= 1 && c.id <= 4));
  else if (layer === 'GRP') list = channels.filter((c) => c.id >= 37 && c.id <= 44);
  else if (layer === 'AUX') list = channels.filter((c) => (c.id >= 45 && c.id <= 50) || c.id === 51 || c.id === 52);
  else if (layer === 'DCA') list = channels.filter((c) => c.id >= 51 && c.id <= 58);
  else if (layer === 'MATRIX') list = channels.filter((c) => (c.id >= 59 && c.id <= 62) || (c.id >= 45 && c.id <= 48));
  else list = channels.filter((c) => c.id >= 1 && c.id <= 8);
  return { left: list.slice(0, 4), mid: list.slice(4, 8) };
}

export function getMuteGroupChannelIds(idx: number): number[] {
  if (idx === 0) return [1, 2, 3, 4];
  if (idx === 1) return [5, 6, 7, 11, 12];
  if (idx === 2) return [8, 9, 10];
  if (idx === 3) return [33, 34, 35, 36];
  if (idx === 4) return [17, 18, 19, 20, 21, 22, 23, 24];
  return [25, 26, 27, 28, 29, 30, 31, 32];
}

export function extractUsbVidPid(label?: string): string | undefined {
  const m = /\(([0-9a-f]{4}:[0-9a-f]{4})\)/i.exec(label || '');
  return m ? m[1].toUpperCase() : undefined;
}

const VIRTUAL_LOOPBACK_KEYWORDS = [
  'blackhole',
  'loopback',
  'soundflower',
  'existential',
  'groundcontrol',
  'jack',
  'aggregate',
  'multi-output',
  'multi output',
  'asio4all',
  'flexasio',
  'asio link',
  'voicemeeter',
  'vb-audio',
  'vb-cable',
  'cable output',
  'cable input',
  'virtual audio',
  'virtual cable',
  'stereo mix',
  'what u hear',
  'wave out mix',
  'dummy',
  'null sink',
  'null output',
  'monitor of',
  'pipewire',
  'pulseaudio',
  'rogue amoeba',
  'ishowu',
  'camtwist',
  'obs virtual',
  'teams audio',
  'zoomaudiodevice',
  'zoom audio device',
  'krisp',
  'eqmac',
  'boom 3d',
  'boomaudio',
  'background music',
  'soundcast',
];

const HARDWARE_SOUNDCARD_KEYWORDS = [
  'usb',
  'scarlett',
  'focusrite',
  'behringer',
  'x-usb',
  'x32',
  'x-air',
  'xr12',
  'xr16',
  'xr18',
  'umc',
  'flow 8',
  'yamaha',
  'ag03',
  'ag06',
  'mg10',
  'mg12',
  'mg16',
  'mg20',
  'tf1',
  'tf3',
  'tf5',
  'dm3',
  'steinberg',
  'audient',
  'evo 4',
  'evo 8',
  'evo 16',
  'motu',
  'presonus',
  'roland',
  'edirol',
  'ua-25',
  'ua25',
  'ua-25ex',
  'ua25ex',
  'ua-55',
  'ua-101',
  'ua-1ex',
  'quad-capture',
  'duo-capture',
  'tri-capture',
  'm-audio',
  'tascam',
  'mackie',
  'dl16',
  'dl32',
  'midas',
  'soundcraft',
  'ui12',
  'ui16',
  'ui24',
  'allen & heath',
  'qu-',
  'sq-',
  'cq-',
  'solid state logic',
  'universal audio',
  'apollo',
  'volt',
  'arturia',
  'minifuse',
  'native instruments',
  'komplete',
  'soundcard',
  'sound card',
  'interface',
  'audio codec',
  'usb pnp',
  'c-media',
  'digital audio interface',
  'analogue',
  'analog 1',
  'spdif',
  's/pdif',
  'adat',
  'creative',
  'sound blaster',
  'zoom',
  'fiio',
  'topping',
  'smsl',
  'mixer',
  'maono',
  'fifine',
  'shure',
  'rode',
  'blue yeti',
  'hyperx',
  'elgato',
  'wave xlr',
  'goxlr',
  'tc helicon',
  'korg',
  'alesis',
  'samson',
  'lexicon',
  'dbx',
  'avid',
  'apogee',
  'antelope',
  'thunderbolt',
  'firewire',
  'pcie',
  'mr12',
  'mr-12',
  'mr18',
  'mr-18',
  'xr-12',
  'xr-16',
  'xr-18',
  'm32',
  'm32r',
  'm32c',
  'dn32',
  'x-live',
  'x-uf',
  'wing',
  'xenyx',
  'flow 8',
  'upod',
  'u16k',
  'alctron',
  'takstar',
  'xox',
  'k10',
  'icon',
  'qcon',
  '2i2',
  '4i4',
  '8i6',
  '18i8',
  '18i20',
  'clarett',
  'saffire',
  'ur22',
  'ur44',
  'ur242',
  'id4',
  'id14',
  'id24',
  'id44',
  'rubix',
  'm-track',
  'air 192',
  'audiobox',
  'quantum',
  'babyface',
  'fireface',
  'dante',
  'avb',
  'soundgrid',
  'digico',
  'usb audio',
  'external',
];

const HARDWARE_SOUNDCARD_REGEX = /\b(rme|ssl|dac|evo|ufx|ucx)\b/i;

const BUILT_IN_AUDIO_KEYWORDS = [
  'built-in',
  'internal',
  'macbook',
  'imac',
  'mac mini',
  'mac studio',
  'realtek',
  'high definition audio',
  'microphone array',
  'speaker array',
  'conexant',
  'idt high definition',
  'display audio',
  'hdmi',
];

const BLUETOOTH_AUDIO_KEYWORDS = ['bluetooth', 'hands-free', 'ag audio', 'bthhfenum', 'airpods'];

function matchesHardwareSoundcardLabel(rawLabel: string): boolean {
  const lbl = rawLabel.toLowerCase();
  return HARDWARE_SOUNDCARD_KEYWORDS.some((k) => lbl.includes(k)) || HARDWARE_SOUNDCARD_REGEX.test(rawLabel);
}

export function isVirtualOrLoopbackAudioLabel(label?: string): boolean {
  const lbl = (label || '').trim().toLowerCase();
  if (!lbl) return false;
  return VIRTUAL_LOOPBACK_KEYWORDS.some((k) => lbl.includes(k));
}

export function isConnectedHardwareSoundcard(dev: { label?: string; deviceId?: string }): boolean {
  const rawLabel = (dev.label || '').trim();
  if (!rawLabel) return false;
  const id = (dev.deviceId || '').trim().toLowerCase();
  if (id === 'default' || id === 'communications') return false;
  if (isVirtualOrLoopbackAudioLabel(rawLabel)) return false;
  const lbl = rawLabel.toLowerCase();
  if (BUILT_IN_AUDIO_KEYWORDS.some((k) => lbl.includes(k))) return false;
  if (BLUETOOTH_AUDIO_KEYWORDS.some((k) => lbl.includes(k))) return false;
  if (/^asio\b/i.test(rawLabel) || /\basio\s*(driver|bridge|router)\b/i.test(rawLabel)) return false;
  const usbVidPid = extractUsbVidPid(rawLabel);
  if (usbVidPid) return true;
  return matchesHardwareSoundcardLabel(rawLabel);
}

export function scoreAudioInputDevice(
  dev: { label?: string; deviceId?: string },
  _platform: { isMac?: boolean; isWin?: boolean } = {},
) {
  const lbl = (dev.label || '').toLowerCase();
  const id = (dev.deviceId || '').toLowerCase();
  const usbVidPid = extractUsbVidPid(dev.label);
  if (!lbl) {
    return {
      score: 1,
      isUsbOrInterface: false,
      isMacLoopback: false,
      isWinAsio: false,
      isBuiltIn: false,
      isBluetooth: false,
      isVirtual: false,
      usbVidPid,
      driverKind: 'AUDIO' as const,
      shortLabel: 'Audio Input',
    };
  }
  const isBuiltIn = BUILT_IN_AUDIO_KEYWORDS.some((k) => lbl.includes(k));
  const isBluetooth = BLUETOOTH_AUDIO_KEYWORDS.some((k) => lbl.includes(k));
  const isDefaultAlias = id === 'default' || id === 'communications';
  const isVirtual = isVirtualOrLoopbackAudioLabel(lbl);
  const isUsbOrInterface =
    !isVirtual &&
    !isBuiltIn &&
    !isBluetooth &&
    (matchesHardwareSoundcardLabel(dev.label || '') || Boolean(usbVidPid));
  let score = 10;
  if (isUsbOrInterface) score += 60;
  if (usbVidPid && !isBuiltIn && !isBluetooth && !isVirtual) score += 15;
  if (!isBuiltIn && !isDefaultAlias && !isBluetooth && !isVirtual) score += 15;
  if (isVirtual) score -= 80;
  if (isBuiltIn) score -= 20;
  if (isBluetooth) score -= 35;
  if (isDefaultAlias) score -= 25;
  const cleanName = (dev.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim();
  const driverKind = isUsbOrInterface ? ('USB' as const) : ('MIC' as const);
  return {
    score,
    isUsbOrInterface,
    isMacLoopback: false,
    isWinAsio: false,
    isBuiltIn,
    isBluetooth,
    isVirtual,
    usbVidPid,
    driverKind,
    shortLabel: cleanName || dev.label || 'Audio Input',
  };
}

export function shadeHexColor(hex: string, factor = 0.72): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '#1e293b';
  const r = Math.max(0, Math.min(255, Math.round(parseInt(m[1], 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(m[2], 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(m[3], 16) * factor)));
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function getContrastInkForHex(hex: string): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '#06090f';
  const lum = (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) / 255;
  return lum > 0.44 ? '#06090f' : '#f8fafc';
}

export function encodeStereoWavBuffer(
  leftChunks: Float32Array[],
  rightChunks: Float32Array[],
  sampleRate: number,
): ArrayBuffer | null {
  const length = leftChunks.reduce((acc, b) => acc + b.length, 0);
  if (length === 0) return null;
  const interleaved = new Float32Array(length * 2);
  let offset = 0;
  for (let i = 0; i < leftChunks.length; i++) {
    const l = leftChunks[i];
    const r = rightChunks[i] || l;
    for (let j = 0; j < l.length; j++) {
      interleaved[offset++] = l[j];
      interleaved[offset++] = r[j];
    }
  }
  const buffer = new ArrayBuffer(44 + interleaved.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + interleaved.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, interleaved.length * 2, true);
  let idx = 44;
  for (let i = 0; i < interleaved.length; i++, idx += 2) {
    const s = Math.max(-1, Math.min(1, interleaved[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export function upsertMultiInputRoute(
  routes: MultiInputRoute[],
  deviceId: string,
  patch: Partial<MultiInputRoute> & { label?: string },
): MultiInputRoute[] {
  const idx = routes.findIndex((r) => r.deviceId === deviceId);
  if (idx === -1) {
    return [
      ...routes,
      {
        deviceId,
        label: patch.label || 'Audio Input',
        chId: patch.chId ?? 1,
        enabled: patch.enabled ?? true,
      },
    ];
  }
  return routes.map((r, i) => (i === idx ? { ...r, ...patch } : r));
}

export function upsertMultiOutputRoute(
  routes: MultiOutputRoute[],
  deviceId: string,
  patch: Partial<MultiOutputRoute> & { label?: string; bus?: OutputBusTarget },
): MultiOutputRoute[] {
  const idx = routes.findIndex((r) => r.deviceId === deviceId);
  if (idx === -1) {
    return [
      ...routes,
      {
        deviceId,
        label: patch.label || 'Audio Output',
        bus: patch.bus ?? 'MAIN_LR',
        enabled: patch.enabled ?? true,
        sinkSupported: patch.sinkSupported ?? false,
      },
    ];
  }
  return routes.map((r, i) => (i === idx ? { ...r, ...patch } : r));
}

export function formatFxRouteBadge(
  slotId: FxSlotId,
  routeMode: FxRouteMode,
  insertTargetChId?: number,
): string {
  if (routeMode === 'INSERT_CH') {
    if (insertTargetChId === 63) return `Insert MAIN`;
    if (insertTargetChId && insertTargetChId >= 1 && insertTargetChId <= 32) {
      return `Insert CH${String(insertTargetChId).padStart(2, '0')}`;
    }
    return `Insert FX${slotId}`;
  }
  if (routeMode === 'BUS_GROUP') return `Bus FX${slotId}`;
  if (routeMode === 'PARALLEL') return `Parallel FX${slotId}`;
  return `Send/Return FX${slotId}`;
}

const LEGACY_ENGINE_ALIAS: Record<string, string> = {
  'XR12 Ultimo / Studio 76': 'x32_ultimo_comp',
  'XR12 Hall Reverb': 'x32_hall_reverb',
  'XR12 Plate Reverb': 'x32_plate_reverb',
  'XR12 Modulation Delay': 'x32_stereo_delay',
  'XR12 Tap Delay': 'x32_rhythm_delay',
  'XR12 Dimension Chorus': 'x32_stereo_chorus',
  'XR12 Vocal Doubler': 'x32_dual_pitch',
};

export function resolveX32PluginDef(catalog: X32PluginDef[], engineName: string): X32PluginDef {
  const lower = (engineName || '').trim().toLowerCase();
  const aliasId = LEGACY_ENGINE_ALIAS[engineName];
  const found =
    catalog.find((p) => p.name.toLowerCase() === lower || p.id.toLowerCase() === lower) ||
    (aliasId ? catalog.find((p) => p.id === aliasId) : undefined);
  return found || catalog[0];
}

export function getDefaultPluginParams(plugin: X32PluginDef): Record<string, number> {
  const out: Record<string, number> = {};
  plugin.params.forEach((p) => {
    out[p.key] = p.defaultVal;
  });
  return out;
}

export function mergePluginParams(
  plugin: X32PluginDef,
  existing?: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {};
  plugin.params.forEach((p) => {
    const val = existing?.[p.key];
    out[p.key] =
      typeof val === 'number' && Number.isFinite(val)
        ? Math.max(p.min, Math.min(p.max, val))
        : p.defaultVal;
  });
  return out;
}

export function isDelayPluginEngine(engineName: string): boolean {
  const lower = (engineName || '').toLowerCase();
  return lower.includes('delay') || lower.includes('echo');
}

export function computeX32PluginCurve(
  plugin: X32PluginDef,
  params: Record<string, number>,
  points = 36,
): number[] {
  const n = Math.max(8, points);
  const out = new Array<number>(n);
  const p = (k: string, d: number) => (Number.isFinite(params[k]) ? params[k] : d);

  if (plugin.category === 'REVERB') {
    const decay = p('decay', 2.2);
    const pre = p('preDelay', 20);
    const preRatio = Math.min(0.28, pre / 500);
    const damping = p('hiCut', 10000) / 20000;
    const rate = 2.2 + (1 - Math.min(1, decay / 7)) * 3.5;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      if (t < preRatio) {
        out[i] = i === 0 ? 0.92 : 0.08;
      } else {
        const dt = (t - preRatio) / Math.max(0.1, 1 - preRatio);
        out[i] = Math.max(0.03, Math.exp(-dt * rate) * (0.72 + damping * 0.28));
      }
    }
    return out;
  }

  if (plugin.category === 'DELAY') {
    const fb = Math.min(0.9, Math.max(0.05, p('feedback', 55) / 100));
    const timeNorm = Math.max(0.12, Math.min(1, (p('timeL', p('baseMs', p('delayMs', 230))) || 230) / 600));
    out.fill(0.04);
    const stride = Math.max(2, Math.round(3 + timeNorm * 5));
    let amp = 0.95;
    for (let pos = 1; pos < n; pos += stride) {
      out[pos] = Math.max(0.06, amp);
      if (pos + 1 < n && plugin.id !== 'x32_stereo_delay') {
        out[pos + 1] = Math.max(0.05, amp * 0.72);
      }
      amp *= fb;
    }
    return out;
  }

  if (plugin.category === 'MODULATION') {
    const depth = Math.max(0.1, p('depth', p('mix', 60)) / 100);
    const speed = Math.max(0.2, Math.min(4.5, p('speed', 0.85)));
    const cycles = 1.2 + speed * 0.9;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      out[i] = 0.5 + 0.44 * depth * Math.sin(t * Math.PI * 2 * cycles);
    }
    return out;
  }

  if (plugin.category === 'DYNAMICS') {
    const thrNorm = Math.max(0.15, Math.min(0.88, 1 + p('threshold', -14) / 36));
    const ratio =
      plugin.id === 'x32_ultimo_comp'
        ? 8
        : plugin.id === 'x32_leisure_comp'
          ? 3.5 + (p('limitMode', 35) / 100) * 6
          : Math.max(1.5, p('ratio', 4));
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1);
      const y = x <= thrNorm ? x : thrNorm + (x - thrNorm) / ratio;
      out[i] = Math.max(0.02, Math.min(0.98, y));
    }
    return out;
  }

  // EQ_ENHANCER
  const tiltLo = p('tiltLow', p('bigBottom', p('sub1', p('loBoost', 40) * 8) / 12));
  const hiLift = p('air', p('harmonics', p('hiBoost', p('spread', 50))) / 15);
  const midCut = -Math.abs(p('midDipAtt', p('lowMid', 1.5)));
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const lo = Math.exp(-Math.pow(t / 0.24, 2)) * (tiltLo * 0.045);
    const mid = Math.exp(-Math.pow((t - 0.45) / 0.2, 2)) * (midCut * 0.035);
    const hi = Math.exp(-Math.pow((1 - t) / 0.28, 2)) * (hiLift * 0.042);
    out[i] = Math.max(0.08, Math.min(0.95, 0.5 + lo + mid + hi));
  }
  return out;
}

export function getBpmDivisionMultiplier(division?: EchoBpmDivision): number {
  switch (division) {
    case '1/4':
      return 1.0;
    case '1/8':
      return 0.5;
    case '1/16':
      return 0.25;
    case '1/8d':
    default:
      return 0.75;
  }
}

export function computeDelayMsFromBpm(bpm: number, division?: EchoBpmDivision): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? Math.max(30, Math.min(300, bpm)) : 120;
  const rawMs = Math.round((60000 / safeBpm) * getBpmDivisionMultiplier(division));
  return Math.max(40, Math.min(1000, rawMs));
}

export function clampEchoParams(raw: Partial<EchoParams>, fallback?: EchoParams): EchoParams {
  const base: EchoParams = fallback ?? {
    levelPct: 100,
    directPct: 100,
    delayMs: 230,
    repeatPct: 60,
    preDelayMs: 10,
    rChDelayOffsetPct: 10,
    rChPreDelayPct: 20,
    hpfHz: 80,
    lpfHz: 12000,
    mode: 'STEREO',
    bpmSync: false,
    bpmDivision: '1/8d',
    modDepthPct: 25,
  };
  const num = (v: number | undefined, d: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v!)) : d;
  const div =
    raw.bpmDivision === '1/4' ||
    raw.bpmDivision === '1/8d' ||
    raw.bpmDivision === '1/8' ||
    raw.bpmDivision === '1/16'
      ? raw.bpmDivision
      : base.bpmDivision ?? '1/8d';
  return {
    levelPct: Math.round(num(raw.levelPct, base.levelPct, 0, 100)),
    directPct: Math.round(num(raw.directPct, base.directPct, 0, 100)),
    delayMs: Math.round(num(raw.delayMs, base.delayMs, 0, 1000)),
    repeatPct: Math.round(num(raw.repeatPct, base.repeatPct, 0, 92)),
    preDelayMs: Math.round(num(raw.preDelayMs, base.preDelayMs, 0, 120)),
    rChDelayOffsetPct: Math.round(num(raw.rChDelayOffsetPct, base.rChDelayOffsetPct, -30, 50)),
    rChPreDelayPct: Math.round(num(raw.rChPreDelayPct, base.rChPreDelayPct, 0, 50)),
    hpfHz: Math.round(num(raw.hpfHz, base.hpfHz, 20, 800)),
    lpfHz: Math.round(num(raw.lpfHz, base.lpfHz, 1500, 20000)),
    mode: raw.mode === 'PING_PONG' || raw.mode === 'MOD_TAPE' || raw.mode === 'STEREO' ? raw.mode : base.mode,
    bpmSync: raw.bpmSync ?? base.bpmSync,
    bpmDivision: div,
    modDepthPct: Math.round(num(raw.modDepthPct, base.modDepthPct, 0, 100)),
  };
}

export function parseAutoFxEchoParams(mode: AutoFxModePreset): EchoParams {
  const lvlMatch = mode.echoLevelDirect.match(/(\d+)\s*%\s*\/\s*(\d+)\s*%/);
  const rMatch = mode.rChDelayPre.match(/([+-]?\d+)\s*%\s*\/\s*(\d+)\s*%/);
  const filtMatch = mode.echoHpfLpf.match(/(\d+(?:\.\d+)?)\s*Hz.*?(\d+(?:\.\d+)?)\s*kHz/i);
  const levelPct = lvlMatch ? Number(lvlMatch[1]) : mode.echoPct;
  const directPct = lvlMatch ? Number(lvlMatch[2]) : 100;
  const rChDelayOffsetPct = rMatch ? Number(rMatch[1]) : 10;
  const rChPreDelayPct = rMatch ? Number(rMatch[2]) : 20;
  const hpfHz = filtMatch ? Number(filtMatch[1]) : 80;
  const lpfHz = filtMatch ? Math.round(Number(filtMatch[2]) * 1000) : 12000;
  return clampEchoParams({
    levelPct,
    directPct,
    delayMs: mode.echoDelayMs,
    repeatPct: mode.echoRepeatPct,
    preDelayMs: mode.echoPreDelayMs,
    rChDelayOffsetPct,
    rChPreDelayPct,
    hpfHz,
    lpfHz,
    mode: mode.id === 9 ? 'MOD_TAPE' : mode.id === 3 || mode.id === 6 ? 'PING_PONG' : 'STEREO',
    bpmSync: false,
    bpmDivision: '1/8d',
    modDepthPct: mode.id === 9 ? 65 : mode.id === 5 ? 35 : 22,
  });
}

export const DEFAULT_RECALL_SCOPE: SceneRecallScope = {
  faders: true,
  eq: true,
  dynamics: true,
  fxRouting: true,
  preampNames: true,
};

export function applySceneWithScope(
  currentChannels: MixerChannel[],
  recalledChannels: MixerChannel[],
  scope: SceneRecallScope,
): MixerChannel[] {
  const recalledById = new Map(recalledChannels.map((c) => [c.id, c]));
  return currentChannels.map((cur) => {
    if (cur.recallSafe) return cur;
    const next = recalledById.get(cur.id);
    if (!next) return cur;
    return {
      ...cur,
      ...(scope.faders
        ? {
            fader: next.fader,
            mute: next.mute,
            solo: next.solo,
            pan: next.pan,
            dcaIdx: next.dcaIdx,
            grpIdx: next.grpIdx,
            linked: next.linked,
          }
        : {}),
      ...(scope.eq
        ? {
            eqOn: next.eqOn,
            eqModel: next.eqModel,
            eqBands: next.eqBands,
            eq15Gains: next.eq15Gains,
            hpfOn: next.hpfOn,
            hpfFreq: next.hpfFreq,
            lpfOn: next.lpfOn,
            lpfFreq: next.lpfFreq,
          }
        : {}),
      ...(scope.dynamics
        ? {
            gateOn: next.gateOn,
            gateThr: next.gateThr,
            compOn: next.compOn,
            compThr: next.compThr,
            heater: next.heater,
          }
        : {}),
      ...(scope.fxRouting
        ? {
            fxSend: next.fxSend,
            sends: next.sends,
            xtecInsert: next.xtecInsert,
            fbeNotches: next.fbeNotches,
            inputSource: next.inputSource,
          }
        : {}),
      ...(scope.preampNames
        ? {
            name: next.name,
            gain: next.gain,
            phantom48v: next.phantom48v,
            phase: next.phase,
            color: next.color,
            customColor: next.customColor,
            icon: next.icon,
          }
        : {}),
    };
  });
}

export function parseMidiCcMessage(
  data: Uint8Array | number[],
): { midiChannel: number; cc: number; value: number; pct: number } | null {
  if (!data || data.length < 3) return null;
  const status = data[0] & 0xf0;
  if (status !== 0xb0) return null;
  const midiChannel = (data[0] & 0x0f) + 1;
  const cc = data[1] & 0x7f;
  const value = data[2] & 0x7f;
  const pct = Math.round((value / 127) * 100);
  return { midiChannel, cc, value, pct };
}

function padOscString(str: string): Uint8Array {
  const encoder = new TextEncoder();
  const raw = encoder.encode(str);
  const totalLen = Math.ceil((raw.length + 1) / 4) * 4;
  const out = new Uint8Array(totalLen);
  out.set(raw);
  return out;
}

export function encodeOscMessage(address: string, floatArg?: number): Uint8Array {
  const addrBytes = padOscString(address.startsWith('/') ? address : `/${address}`);
  if (floatArg === undefined) {
    const tagBytes = padOscString(',');
    const out = new Uint8Array(addrBytes.length + tagBytes.length);
    out.set(addrBytes, 0);
    out.set(tagBytes, addrBytes.length);
    return out;
  }
  const tagBytes = padOscString(',f');
  const valBuf = new ArrayBuffer(4);
  new DataView(valBuf).setFloat32(0, floatArg, false);
  const out = new Uint8Array(addrBytes.length + tagBytes.length + 4);
  out.set(addrBytes, 0);
  out.set(tagBytes, addrBytes.length);
  out.set(new Uint8Array(valBuf), addrBytes.length + tagBytes.length);
  return out;
}

export function decodeOscMessage(
  bytes: Uint8Array | number[],
): { address: string; typeTag: string; args: (number | string)[] } | null {
  if (!bytes || bytes.length < 4) return null;
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const decoder = new TextDecoder();

  let addrEnd = 0;
  while (addrEnd < buf.length && buf[addrEnd] !== 0) addrEnd++;
  const address = decoder.decode(buf.slice(0, addrEnd));
  if (!address.startsWith('/')) return null;

  let offset = Math.ceil((addrEnd + 1) / 4) * 4;
  if (offset >= buf.length) return { address, typeTag: '', args: [] };

  let tagEnd = offset;
  while (tagEnd < buf.length && buf[tagEnd] !== 0) tagEnd++;
  const typeTag = decoder.decode(buf.slice(offset, tagEnd));
  offset = Math.ceil((tagEnd + 1) / 4) * 4;

  const args: (number | string)[] = [];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < typeTag.length; i++) {
    const t = typeTag[i];
    if (t === ',') continue;
    if (t === 'f') {
      if (offset + 4 <= buf.length) {
        args.push(view.getFloat32(offset, false));
        offset += 4;
      }
    } else if (t === 'i') {
      if (offset + 4 <= buf.length) {
        args.push(view.getInt32(offset, false));
        offset += 4;
      }
    } else if (t === 's') {
      let sEnd = offset;
      while (sEnd < buf.length && buf[sEnd] !== 0) sEnd++;
      args.push(decoder.decode(buf.slice(offset, sEnd)));
      offset = Math.ceil((sEnd + 1) / 4) * 4;
    }
  }
  return { address, typeTag, args };
}

const LN10_DIV_10 = Math.LN10 / 10;

export function computeLogRtaSpectrum(
  freqDbData: Float32Array,
  sampleRate: number,
  fftSize: number,
  barCount: number,
  minHz = 20,
  maxHz = 20000,
  minDb = -88,
  maxDb = -6,
  targetOut?: number[],
): number[] {
  const out = targetOut && targetOut.length === barCount ? targetOut : new Array<number>(barCount);
  if (!freqDbData || freqDbData.length === 0 || barCount <= 0 || sampleRate <= 0 || fftSize <= 0) {
    out.fill(0);
    return out;
  }
  const nyquist = sampleRate * 0.5;
  const binHz = sampleRate / fftSize;
  const invBinHz = 1 / binHz;
  const maxIdx = freqDbData.length - 1;
  const invDbSpan = 1 / Math.max(12, maxDb - minDb);
  const ratioLog = Math.log(maxHz / minHz);

  for (let i = 0; i < barCount; i++) {
    const fLow = minHz * Math.exp((i / barCount) * ratioLog);
    const fHigh = minHz * Math.exp(((i + 1) / barCount) * ratioLog);
    const fCenter = Math.sqrt(fLow * fHigh);
    if (fCenter >= nyquist) {
      out[i] = 0;
      continue;
    }

    const binStart = Math.floor(fLow * invBinHz);
    const binEnd = Math.min(maxIdx, Math.ceil(fHigh * invBinHz));

    let bandDb = minDb;
    if (binEnd <= binStart) {
      const exactBin = Math.max(0, Math.min(maxIdx, fCenter * invBinHz));
      const b0 = Math.floor(exactBin);
      const b1 = Math.min(maxIdx, b0 + 1);
      const frac = exactBin - b0;
      const v0 = Number.isFinite(freqDbData[b0]) ? freqDbData[b0] : minDb;
      const v1 = Number.isFinite(freqDbData[b1]) ? freqDbData[b1] : minDb;
      bandDb = v0 * (1 - frac) + v1 * frac;
    } else {
      let maxLin = 0;
      let sumLin = 0;
      let cnt = 0;
      for (let b = binStart < 1 ? 1 : binStart; b <= binEnd; b++) {
        const v = freqDbData[b];
        if (!Number.isFinite(v)) continue;
        const p = Math.exp((v < -110 ? -110 : v) * LN10_DIV_10);
        sumLin += p;
        if (p > maxLin) maxLin = p;
        cnt++;
      }
      if (cnt > 0) {
        const avgLin = (sumLin / cnt) * 0.55 + maxLin * 0.45;
        bandDb = avgLin > 0 ? 10 * Math.log10(avgLin) : minDb;
      }
    }

    const norm = (bandDb - minDb) * invDbSpan;
    out[i] = norm <= 0 ? 0 : norm >= 1 ? 1 : norm;
  }
  return out;
}

export function computeWaveformPeakRms(timeData: Float32Array): {
  peakLin: number;
  rmsLin: number;
  peakDb: number;
  rmsDb: number;
} {
  if (!timeData || timeData.length === 0) {
    return { peakLin: 0, rmsLin: 0, peakDb: -96, rmsDb: -96 };
  }
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < timeData.length; i++) {
    const s = Math.abs(timeData[i]);
    if (s > peak) peak = s;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / timeData.length);
  const peakDb = peak > 1e-5 ? Math.max(-96, 20 * Math.log10(peak)) : -96;
  const rmsDb = rms > 1e-5 ? Math.max(-96, 20 * Math.log10(rms)) : -96;
  return { peakLin: peak, rmsLin: rms, peakDb, rmsDb };
}

export function evaluateGateEnvelope(
  rmsDb: number,
  thresholdDb: number,
  currentlyClosed: boolean,
  holdUntilMs: number,
  nowMs: number,
  holdMs = 140,
): { closed: boolean; nextHoldUntilMs: number } {
  const openThr = thresholdDb;
  const closeThr = thresholdDb - 4;
  if (rmsDb >= openThr) {
    return { closed: false, nextHoldUntilMs: nowMs + holdMs };
  }
  if (!currentlyClosed && nowMs < holdUntilMs) {
    return { closed: false, nextHoldUntilMs: holdUntilMs };
  }
  if (rmsDb < closeThr) {
    return { closed: true, nextHoldUntilMs: holdUntilMs };
  }
  return { closed: currentlyClosed, nextHoldUntilMs: holdUntilMs };
}

export function evalIso226ThresholdDb(freqHz: number, refDb = -48): number {
  const f = Math.max(20, Math.min(20000, freqHz));
  // Smooth psychoacoustic approximation of ISO 226:2003 40-phon equal-loudness offset
  const lowRise = f < 250 ? Math.pow(Math.log2(250 / f), 1.35) * 8.5 : 0;
  const presenceDip = -4.8 * Math.exp(-Math.pow(Math.log2(f / 3200) / 0.85, 2));
  const hfRise = f > 6000 ? Math.pow(Math.log2(f / 6000), 1.25) * 6.5 : 0;
  return Math.max(-96, Math.min(-4, refDb + lowRise + presenceDip + hfRise));
}

export function findLogRtaPeak(
  normBands: number[],
  minHz = 20,
  maxHz = 20000,
  minDb = -88,
  maxDb = -6,
): { freqHz: number; db: number; idx: number } {
  if (!normBands || normBands.length === 0) {
    return { freqHz: 100, db: minDb, idx: 0 };
  }
  let bestIdx = 0;
  let bestVal = -1;
  for (let i = 0; i < normBands.length; i++) {
    const v = normBands[i] ?? 0;
    if (v > bestVal) {
      bestVal = v;
      bestIdx = i;
    }
  }
  const n = normBands.length;
  const fLow = minHz * Math.pow(maxHz / minHz, bestIdx / n);
  const fHigh = minHz * Math.pow(maxHz / minHz, (bestIdx + 1) / n);
  const freqHz = Math.sqrt(fLow * fHigh);
  const db = minDb + Math.max(0, Math.min(1, bestVal)) * (maxDb - minDb);
  return { freqHz, db, idx: bestIdx };
}

export type RoomTargetCurve = 'live' | 'harman' | 'flat' | 'warm';

export function computeRoomTargetDb(freqHz: number, curve: RoomTargetCurve = 'live'): number {
  const f = Math.max(20, Math.min(20000, freqHz));
  if (curve === 'flat') return -34;
  // Sub-bass dip below 55Hz for clean PA headroom, subtle bass contour, flat/presence shelf
  const subRoll = f < 52 ? -18 * Math.exp(-Math.pow((f - 33) / 14, 2)) : 0;
  if (curve === 'harman') {
    const bassLift = f < 180 ? 3.5 * (1 - Math.log2(Math.max(20, f) / 20) / Math.log2(180 / 20)) : 0;
    const hfTilt = f > 2000 ? -2.8 * Math.log2(f / 2000) : 0;
    return -33 + subRoll * 0.65 + bassLift + hfTilt;
  }
  if (curve === 'warm') {
    const warmMid = 2.5 * Math.exp(-Math.pow(Math.log2(f / 220) / 1.1, 2));
    const hfSmooth = f > 4000 ? -4.0 * Math.log2(f / 4000) : 0;
    return -34 + subRoll * 0.7 + warmMid + hfSmooth;
  }
  // 'live' reference curve: sculpted room target (-32dB mid, -44dB sub notch, smooth presence lift)
  const presenceGlow = 3.2 * Math.exp(-Math.pow(Math.log2(f / 3400) / 1.4, 2));
  const airRoll = f > 11000 ? -4.5 * Math.log2(f / 11000) : 0;
  return -35 + subRoll + presenceGlow + airRoll;
}

export function computeAutoRoomGeqBands(
  live31Norm: number[],
  freqs: number[],
  curve: RoomTargetCurve = 'live',
  depthPct = 50,
  minDb = -88,
  maxDb = -6,
): number[] {
  const strength = Math.max(0.2, Math.min(1.5, depthPct / 50));
  return freqs.map((f, i) => {
    const measuredDb = minDb + Math.max(0, Math.min(1, live31Norm[i] ?? 0.3)) * (maxDb - minDb);
    const targetDb = computeRoomTargetDb(f, curve);
    // Cut-biased room correction (cut modes strongly, gentle corrective boost capped at +2.5 dB)
    const rawDelta = (targetDb - measuredDb) * 0.42 * strength;
    const clamped = rawDelta > 0 ? Math.min(2.5, rawDelta * 0.35) : Math.max(-12, rawDelta);
    return Math.round(clamped * 2) / 2;
  });
}

export function isMusicDuckTargetChannel(ch: Pick<MixerChannel, 'id' | 'kind' | 'name' | 'inputSource'>): boolean {
  if (ch.kind !== 'input') return false;
  const upperName = (ch.name || '').toUpperCase();
  const upperSrc = (ch.inputSource || '').toUpperCase();
  const musicNameKeywords = ['MUSIC', 'DJ', 'BEAT', 'PC', 'BT', 'MP3', 'TRACK', 'LPB', 'USB PLAY'];
  if (musicNameKeywords.some((k) => upperName.includes(k))) return true;
  if (upperSrc === 'FILE' || upperSrc === 'USB' || upperSrc === 'LINE') {
    // Only auto-duck playback/music lines (CH9-32 or explicitly named music/PC)
    return ch.id >= 9 || musicNameKeywords.some((k) => upperName.includes(k));
  }
  return false;
}

export function buildChannelStripPresetPatch(presetId: ChannelStripPresetId): Partial<MixerChannel> {
  const flatBands: Record<EqBandKey, { freq: number; gain: number }> = {
    low: { freq: 100, gain: 0 },
    lomid: { freq: 380, gain: 0 },
    himid: { freq: 2400, gain: 0 },
    high: { freq: 9500, gain: 0 },
  };
  const map: Record<ChannelStripPresetId, { label: string; icon: StripIconKey; color: ScribbleColor; patch: Partial<MixerChannel> }> = {
    vocal_male: {
      label: 'VOX NAM',
      icon: 'mic',
      color: 'cyan',
      patch: {
        name: 'VOX NAM',
        icon: 'mic',
        color: 'cyan',
        hpfOn: true,
        hpfFreq: 95,
        lpfOn: false,
        eqOn: true,
        eqBands: {
          low: { freq: 115, gain: -2.5 },
          lomid: { freq: 315, gain: -3.0 },
          himid: { freq: 2800, gain: 2.5 },
          high: { freq: 10500, gain: 3.0 },
        },
        gateOn: true,
        gateThr: -52,
        compOn: true,
        compThr: -18,
        fxSend: 38,
      },
    },
    vocal_female: {
      label: 'VOX NU',
      icon: 'mic',
      color: 'purple',
      patch: {
        name: 'VOX NU',
        icon: 'mic',
        color: 'purple',
        hpfOn: true,
        hpfFreq: 120,
        lpfOn: false,
        eqOn: true,
        eqBands: {
          low: { freq: 140, gain: -1.5 },
          lomid: { freq: 420, gain: -2.5 },
          himid: { freq: 3400, gain: 2.0 },
          high: { freq: 12000, gain: 3.5 },
        },
        gateOn: true,
        gateThr: -50,
        compOn: true,
        compThr: -20,
        fxSend: 44,
      },
    },
    mc_speech: {
      label: 'MC TALK',
      icon: 'mic',
      color: 'amber',
      patch: {
        name: 'MC TALK',
        icon: 'mic',
        color: 'amber',
        hpfOn: true,
        hpfFreq: 110,
        lpfOn: true,
        lpfFreq: 14500,
        eqOn: true,
        eqBands: {
          low: { freq: 130, gain: -3.5 },
          lomid: { freq: 350, gain: -3.5 },
          himid: { freq: 2600, gain: 3.0 },
          high: { freq: 8500, gain: 1.5 },
        },
        gateOn: true,
        gateThr: -48,
        compOn: true,
        compThr: -16,
        fxSend: 8,
      },
    },
    kick: {
      label: 'KICK',
      icon: 'kick',
      color: 'red',
      patch: {
        name: 'KICK',
        icon: 'kick',
        color: 'red',
        hpfOn: true,
        hpfFreq: 35,
        lpfOn: true,
        lpfFreq: 7800,
        eqOn: true,
        eqBands: {
          low: { freq: 62, gain: 4.5 },
          lomid: { freq: 280, gain: -5.5 },
          himid: { freq: 3200, gain: 3.5 },
          high: { freq: 7500, gain: -1.5 },
        },
        gateOn: true,
        gateThr: -42,
        compOn: true,
        compThr: -14,
        fxSend: 0,
      },
    },
    snare: {
      label: 'SNARE',
      icon: 'snare',
      color: 'amber',
      patch: {
        name: 'SNARE',
        icon: 'snare',
        color: 'amber',
        hpfOn: true,
        hpfFreq: 115,
        lpfOn: false,
        eqOn: true,
        eqBands: {
          low: { freq: 195, gain: 2.5 },
          lomid: { freq: 520, gain: -3.5 },
          himid: { freq: 2900, gain: 2.5 },
          high: { freq: 9200, gain: 3.0 },
        },
        gateOn: true,
        gateThr: -44,
        compOn: true,
        compThr: -16,
        fxSend: 24,
      },
    },
    acoustic: {
      label: 'GUITAR',
      icon: 'guitar',
      color: 'green',
      patch: {
        name: 'GUITAR',
        icon: 'guitar',
        color: 'green',
        hpfOn: true,
        hpfFreq: 90,
        lpfOn: false,
        eqOn: true,
        eqBands: {
          low: { freq: 120, gain: -2.0 },
          lomid: { freq: 360, gain: -2.5 },
          himid: { freq: 3000, gain: 2.0 },
          high: { freq: 11000, gain: 3.5 },
        },
        gateOn: false,
        compOn: true,
        compThr: -19,
        fxSend: 22,
      },
    },
    music_dj: {
      label: 'MUSIC',
      icon: 'dj',
      color: 'blue',
      patch: {
        name: 'MUSIC',
        icon: 'dj',
        color: 'blue',
        hpfOn: true,
        hpfFreq: 32,
        lpfOn: false,
        eqOn: true,
        eqBands: {
          low: { freq: 75, gain: 1.5 },
          lomid: { freq: 320, gain: -1.5 },
          himid: { freq: 2600, gain: 1.0 },
          high: { freq: 10500, gain: 2.0 },
        },
        gateOn: false,
        compOn: true,
        compThr: -14,
        fxSend: 0,
      },
    },
    flat: {
      label: 'FLAT',
      icon: 'auto',
      color: 'blue',
      patch: {
        hpfOn: false,
        hpfFreq: 80,
        lpfOn: false,
        lpfFreq: 18000,
        eqOn: true,
        eqBands: flatBands,
        eq15Gains: new Array(15).fill(0),
        gateOn: false,
        compOn: false,
        fxSend: 0,
      },
    },
  };
  return map[presetId]?.patch || map.flat.patch;
}

export function buildVocalChainPatch(
  ch: MixerChannel,
  preset: 'pop' | 'bolero' | 'live',
  stages: VocalStage[],
): Partial<MixerChannel> {
  const isOn = (id: number) => stages.find((s) => s.id === id)?.on ?? true;
  const fx1Send = isOn(9) ? (preset === 'bolero' ? 54 : preset === 'pop' ? 42 : 34) : 0;
  const fx2Send = isOn(11) ? (preset === 'bolero' ? 46 : preset === 'pop' ? 28 : 18) : 0;
  const nextSends = [...(Array.isArray(ch.sends) && ch.sends.length >= 8 ? ch.sends : [ch.fxSend, 0, 15, 10, 45, 45, 50, 50])];
  nextSends[0] = fx1Send;
  nextSends[1] = fx2Send;

  const eqBands: Record<EqBandKey, EqBandParam> =
    preset === 'bolero'
      ? {
          low: { freq: 110, gain: -2.0 },
          lomid: { freq: 315, gain: -3.0 },
          himid: { freq: 2700, gain: 2.2 },
          high: { freq: 11000, gain: 3.2 },
        }
      : preset === 'live'
        ? {
            low: { freq: 120, gain: -3.5 },
            lomid: { freq: 380, gain: -3.5 },
            himid: { freq: 3100, gain: 2.8 },
            high: { freq: 10000, gain: 2.0 },
          }
        : {
            low: { freq: 105, gain: -2.5 },
            lomid: { freq: 340, gain: -2.8 },
            himid: { freq: 3000, gain: 2.5 },
            high: { freq: 11500, gain: 3.0 },
          };

  return {
    hpfOn: isOn(1),
    hpfFreq: preset === 'bolero' ? 90 : preset === 'live' ? 112 : 105,
    gateOn: isOn(1),
    gateThr: preset === 'live' ? -48 : -52,
    eqOn: isOn(3),
    eqBands,
    compOn: isOn(4),
    compThr: preset === 'live' ? -16 : -20,
    xtecInsert: isOn(6),
    fxSend: fx1Send,
    sends: nextSends,
    heater: {
      ...ch.heater,
      deEss: isOn(2) ? (preset === 'live' ? 3.5 : 2.8) : 0,
      compModel: preset === 'live' ? 'FET 76' : 'Opto 2A',
      compPct: preset === 'live' ? 56 : 44,
      satDrive: isOn(7) ? (preset === 'bolero' ? 8.5 : 6.2) : 0,
      stages: {
        ...ch.heater.stages,
        eq: isOn(3),
        cleaner: isOn(2),
        comp: isOn(4),
        sat: isOn(7),
      },
    },
  };
}

export function linearGainToMeterPct(peakLin: number, minDb = -60, maxDb = 0): number {
  if (!Number.isFinite(peakLin) || peakLin <= 0.0001) return 4;
  const db = 20 * Math.log10(peakLin);
  const norm = (db - minDb) / Math.max(1, maxDb - minDb);
  return Math.max(4, Math.min(100, norm * 100));
}

export function computeStereoPeakRmsAndCorrelation(
  left: Float32Array,
  right: Float32Array,
): {
  peakLDb: number;
  peakRDb: number;
  rmsLDb: number;
  rmsRDb: number;
  leftPct: number;
  rightPct: number;
  correlation: number;
} {
  const n = Math.min(left.length, right.length);
  if (n === 0) {
    return {
      peakLDb: -60,
      peakRDb: -60,
      rmsLDb: -60,
      rmsRDb: -60,
      leftPct: 4,
      rightPct: 4,
      correlation: 1,
    };
  }
  let peakL = 0;
  let peakR = 0;
  let sumLL = 0;
  let sumRR = 0;
  let sumLR = 0;
  for (let i = 0; i < n; i++) {
    const l = left[i];
    const r = right[i];
    const al = Math.abs(l);
    const ar = Math.abs(r);
    if (al > peakL) peakL = al;
    if (ar > peakR) peakR = ar;
    sumLL += l * l;
    sumRR += r * r;
    sumLR += l * r;
  }
  const rmsL = Math.sqrt(sumLL / n);
  const rmsR = Math.sqrt(sumRR / n);
  const toDb = (lin: number) => (lin > 1e-5 ? Math.max(-72, Math.min(6, 20 * Math.log10(lin))) : -72);
  const denom = Math.sqrt(sumLL * sumRR);
  const correlation = denom > 1e-9 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;
  return {
    peakLDb: toDb(peakL),
    peakRDb: toDb(peakR),
    rmsLDb: toDb(rmsL),
    rmsRDb: toDb(rmsR),
    leftPct: linearGainToMeterPct(Math.max(peakL * 0.72, rmsL * 1.45)),
    rightPct: linearGainToMeterPct(Math.max(peakR * 0.72, rmsR * 1.45)),
    correlation: Number(correlation.toFixed(2)),
  };
}

export function computeReverbIrParams(
  p1DecayPct: number,
  p3TonePct: number,
  isPlate: boolean,
): {
  seconds: number;
  decayExp: number;
  preDelaySec: number;
  lpfHz: number;
} {
  const dNorm = Math.max(0, Math.min(100, Number.isFinite(p1DecayPct) ? p1DecayPct : 50)) / 100;
  const tNorm = Math.max(0, Math.min(100, Number.isFinite(p3TonePct) ? p3TonePct : 60)) / 100;
  const seconds = Number((isPlate ? 0.65 + dNorm * 2.15 : 0.9 + dNorm * 3.1).toFixed(2));
  const decayExp = Number((isPlate ? 3.4 - dNorm * 1.1 : 3.0 - dNorm * 1.0).toFixed(2));
  const preDelaySec = Number((isPlate ? 0.008 + dNorm * 0.022 : 0.014 + dNorm * 0.036).toFixed(4));
  const lpfHz = Math.round(2800 + tNorm * 13200);
  return { seconds, decayExp, preDelaySec, lpfHz };
}

export function findNearest15BandIndex(freqHz: number, freqs15: readonly number[]): number {
  if (!freqs15 || freqs15.length === 0) return 0;
  const fSafe = Math.max(15, Math.min(24000, Number.isFinite(freqHz) ? freqHz : 1000));
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < freqs15.length; i++) {
    const dist = Math.abs(Math.log2(fSafe / Math.max(15, freqs15[i])));
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function computeFeedbackCutDb(
  peakDb: number,
  freqHz: number,
  sensitivity: 'low' | 'mid' | 'high' = 'mid',
  mode: 'fbe' | 'vocal' = 'fbe',
): number {
  let baseCut = -4.0;
  if (peakDb >= -10) baseCut = mode === 'vocal' ? -10.5 : -12.0;
  else if (peakDb >= -20) baseCut = mode === 'vocal' ? -8.0 : -9.0;
  else if (peakDb >= -40) baseCut = mode === 'vocal' ? -5.0 : -5.5;
  else if (freqHz <= 800 && peakDb >= -55) baseCut = -4.5;
  else baseCut = mode === 'vocal' ? -3.5 : -4.0;

  const sensOffset = sensitivity === 'high' ? -1.0 : sensitivity === 'low' ? 0.5 : 0;
  const raw = Math.max(-15, Math.min(-2.5, baseCut + sensOffset));
  return Math.round(raw * 2) / 2;
}

export function applyFeedbackCutToChannel(
  ch: MixerChannel,
  peakHz: number,
  cutDb: number,
  freqs15: readonly number[],
  opts?: { peakDb?: number; source?: 'fbe' | 'vocal'; q?: number },
): Partial<MixerChannel> {
  const safeFreq = Math.round(Math.max(40, Math.min(18000, peakHz)));
  const source = opts?.source ?? 'fbe';
  const band15Idx = findNearest15BandIndex(safeFreq, freqs15);
  const nextEq15 =
    Array.isArray(ch.eq15Gains) && ch.eq15Gains.length === 15
      ? [...ch.eq15Gains]
      : new Array<number>(15).fill(0);

  const curBandGain = nextEq15[band15Idx] ?? 0;
  const desiredGain = Math.max(-15, Math.min(-2.0, Math.round(cutDb * 2) / 2));
  const curNotches = Array.isArray(ch.fbeNotches) ? [...ch.fbeNotches] : [];

  const existingIdx = curNotches.findIndex(
    (n) => Math.abs(n.freq - safeFreq) < Math.max(35, safeFreq * 0.045),
  );

  if (existingIdx >= 0) {
    const prevNotch = curNotches[existingIdx];
    const deepenedBand =
      curBandGain > desiredGain
        ? Math.max(-15, Math.round(Math.max(desiredGain, curBandGain - 1.5) * 2) / 2)
        : Math.max(-15, Math.round((curBandGain - 1.0) * 2) / 2);
    const bandStepDelta = Number((deepenedBand - curBandGain).toFixed(1));
    nextEq15[band15Idx] = deepenedBand;
    const prevTotalDelta = prevNotch.band15Delta ?? 0;
    const nextNotchGain = Math.max(-15, Math.min(prevNotch.gain, desiredGain));
    curNotches[existingIdx] = {
      ...prevNotch,
      active: true,
      gain: Number(nextNotchGain.toFixed(1)),
      band15Idx,
      band15Delta: Number((prevTotalDelta + bandStepDelta).toFixed(1)),
      source: prevNotch.source ?? source,
      peakDb: opts?.peakDb ?? prevNotch.peakDb,
    };
  } else {
    const nextBandGain = Math.max(
      -15,
      Math.round(Math.min(curBandGain - 2.0, desiredGain) * 2) / 2,
    );
    const bandDelta = Number((nextBandGain - curBandGain).toFixed(1));
    nextEq15[band15Idx] = nextBandGain;
    if (curNotches.length < 8) {
      curNotches.push({
        freq: safeFreq,
        q: opts?.q ?? (source === 'vocal' ? 10 : 12),
        gain: desiredGain,
        active: true,
        band15Idx,
        band15Delta: bandDelta,
        source,
        peakDb: opts?.peakDb,
      });
    }
  }

  const patch: Partial<MixerChannel> = {
    eqOn: true,
    eq15Gains: nextEq15,
    fbeNotches: curNotches,
  };
  if (source === 'vocal' && (!ch.hpfOn || ch.hpfFreq < 75)) {
    patch.hpfOn = true;
    patch.hpfFreq = Math.max(85, ch.hpfFreq || 95);
  }
  return patch;
}

export function toggleChannelFbeNotch(ch: MixerChannel, notchIdx: number): Partial<MixerChannel> {
  const notches = Array.isArray(ch.fbeNotches) ? [...ch.fbeNotches] : [];
  const target = notches[notchIdx];
  if (!target) return {};
  const nextActive = !target.active;
  const nextEq15 =
    Array.isArray(ch.eq15Gains) && ch.eq15Gains.length === 15
      ? [...ch.eq15Gains]
      : new Array<number>(15).fill(0);

  if (
    target.band15Idx !== undefined &&
    target.band15Idx >= 0 &&
    target.band15Idx < 15 &&
    typeof target.band15Delta === 'number' &&
    target.band15Delta !== 0
  ) {
    const idx = target.band15Idx;
    const raw = nextActive
      ? (nextEq15[idx] ?? 0) + target.band15Delta
      : (nextEq15[idx] ?? 0) - target.band15Delta;
    nextEq15[idx] = Math.max(-15, Math.min(15, Math.round(raw * 2) / 2));
  }

  notches[notchIdx] = { ...target, active: nextActive };
  return {
    fbeNotches: notches,
    eq15Gains: nextEq15,
  };
}

export function clearChannelFbeAndRestoreEq15(
  ch: MixerChannel,
  sourceFilter?: 'fbe' | 'vocal',
): Partial<MixerChannel> {
  const notches = Array.isArray(ch.fbeNotches) ? ch.fbeNotches : [];
  const nextEq15 =
    Array.isArray(ch.eq15Gains) && ch.eq15Gains.length === 15
      ? [...ch.eq15Gains]
      : new Array<number>(15).fill(0);

  const kept: FbeNotch[] = [];
  for (const n of notches) {
    const matches = !sourceFilter || (n.source ?? 'fbe') === sourceFilter;
    if (matches) {
      if (
        n.active &&
        n.band15Idx !== undefined &&
        n.band15Idx >= 0 &&
        n.band15Idx < 15 &&
        typeof n.band15Delta === 'number' &&
        n.band15Delta !== 0
      ) {
        const restored = (nextEq15[n.band15Idx] ?? 0) - n.band15Delta;
        nextEq15[n.band15Idx] = Math.max(-15, Math.min(15, Math.round(restored * 2) / 2));
      }
    } else {
      kept.push(n);
    }
  }

  return {
    fbeNotches: kept,
    eq15Gains: nextEq15,
  };
}

export function normalizeSceneName(raw: string, slot: number): string {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned || `Scene ${slot}`;
}

export function validateOscHost(host: string): boolean {
  const trimmed = String(host || '').trim();
  if (!trimmed || trimmed.length > 253) return false;
  if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(trimmed)) {
    return true;
  }
  if (/^[\d.]+$/.test(trimmed)) {
    return false;
  }
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(
    trimmed,
  );
}

export function validateOscPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export interface ParsedOscParamUpdate {
  kind: 'ch_fader' | 'ch_mute' | 'ch_pan' | 'master_fader' | 'master_mute';
  chId?: number;
  faderPct?: number;
  muted?: boolean;
  pan?: number;
}

export function parseOscParamUpdate(decoded: {
  address: string;
  args: (number | string)[];
}): ParsedOscParamUpdate | null {
  if (!decoded || typeof decoded.address !== 'string') return null;
  const firstArg = decoded.args[0];
  if (typeof firstArg !== 'number' || !Number.isFinite(firstArg)) return null;

  const mFader = decoded.address.match(/^\/ch\/(\d{2})\/mix\/fader$/);
  if (mFader) {
    const chId = Number(mFader[1]);
    if (chId >= 1 && chId <= 32) {
      return {
        kind: 'ch_fader',
        chId,
        faderPct: Math.max(0, Math.min(100, Math.round(firstArg * 100))),
      };
    }
  }

  const mOn = decoded.address.match(/^\/ch\/(\d{2})\/mix\/on$/);
  if (mOn) {
    const chId = Number(mOn[1]);
    if (chId >= 1 && chId <= 32) {
      return {
        kind: 'ch_mute',
        chId,
        muted: firstArg === 0,
      };
    }
  }

  const mPan = decoded.address.match(/^\/ch\/(\d{2})\/mix\/pan$/);
  if (mPan) {
    const chId = Number(mPan[1]);
    if (chId >= 1 && chId <= 32) {
      const normalized = firstArg >= 0 && firstArg <= 1 ? (firstArg - 0.5) * 200 : firstArg;
      return {
        kind: 'ch_pan',
        chId,
        pan: Math.max(-100, Math.min(100, Math.round(normalized))),
      };
    }
  }

  if (decoded.address === '/main/st/mix/fader') {
    return {
      kind: 'master_fader',
      faderPct: Math.max(0, Math.min(100, Math.round(firstArg * 100))),
    };
  }

  if (decoded.address === '/main/st/mix/on') {
    return {
      kind: 'master_mute',
      muted: firstArg === 0,
    };
  }

  return null;
}

export function buildOscBridgeScript(
  targetIp = '192.168.1.50',
  targetPort = 10023,
  wsPort = 8080,
): string {
  const safeIp = validateOscHost(targetIp) ? targetIp.trim() : '192.168.1.50';
  const safeUdp = validateOscPort(targetPort) ? targetPort : 10023;
  const safeWs = validateOscPort(wsPort) ? wsPort : 8080;
  return `#!/usr/bin/env node
// HTNproX X32 WebSocket <-> UDP OSC Bridge (Zero Dependencies)
// Run: node osc_bridge.js [MIXER_IP] [MIXER_UDP_PORT] [WS_PORT]
const http = require('http');
const crypto = require('crypto');
const dgram = require('dgram');

const MIXER_IP = process.argv[2] || '${safeIp}';
const MIXER_PORT = Number(process.argv[3] || ${safeUdp});
const WS_PORT = Number(process.argv[4] || ${safeWs});

const udp = dgram.createSocket('udp4');
const clients = new Set();

function encodeWsFrame(payload, opcode = 0x02) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer, onFrame) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let pos = offset + 2;
    if (payloadLen === 126) {
      if (pos + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (payloadLen === 127) {
      if (pos + 8 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + payloadLen > buffer.length) break;
    const mask = masked ? buffer.subarray(pos, pos + 4) : null;
    pos += maskLen;
    const payload = Buffer.from(buffer.subarray(pos, pos + payloadLen));
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    onFrame(opcode, payload);
    offset = pos + payloadLen;
  }
  return buffer.subarray(offset);
}

udp.on('message', (msg) => {
  const frame = encodeWsFrame(msg, 0x02);
  for (const socket of clients) {
    if (!socket.destroyed) socket.write(frame);
  }
});

udp.bind(0, () => {
  console.log('[OSC Bridge] UDP bound -> forwarding to ' + MIXER_IP + ':' + MIXER_PORT);
});

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('HTNproX X32 OSC Bridge running\\n');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\\r\\n' +
      'Upgrade: websocket\\r\\n' +
      'Connection: Upgrade\\r\\n' +
      'Sec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n'
  );
  clients.add(socket);
  let rxBuf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    rxBuf = Buffer.concat([rxBuf, chunk]);
    rxBuf = decodeWsFrames(rxBuf, (opcode, payload) => {
      if (opcode === 0x08) {
        socket.end();
      } else if (opcode === 0x09) {
        socket.write(encodeWsFrame(payload, 0x0a));
      } else if (opcode === 0x02 || opcode === 0x01) {
        udp.send(payload, MIXER_PORT, MIXER_IP);
      }
    });
  });
  socket.on('close', () => clients.delete(socket));
  socket.on('error', () => clients.delete(socket));
});

  server.listen(WS_PORT, '0.0.0.0', () => {
    console.log('[OSC Bridge] WebSocket server ws://localhost:' + WS_PORT);
  });
  `;
}

export function resolveFxSlotCategory(
  catalog: X32PluginDef[],
  engineName: string,
): X32PluginCategory {
  const matched = catalog.find(
    (p) => p.name.toLowerCase() === String(engineName || '').trim().toLowerCase(),
  );
  if (matched) return matched.category;

  const lower = String(engineName || '').toLowerCase();
  if (lower.includes('delay') || lower.includes('echo') || lower.includes('tap')) {
    return 'DELAY';
  }
  if (
    lower.includes('chorus') ||
    lower.includes('flanger') ||
    lower.includes('phaser') ||
    lower.includes('pitch') ||
    lower.includes('mod')
  ) {
    return 'MODULATION';
  }
  if (
    lower.includes('comp') ||
    lower.includes('combinator') ||
    lower.includes('deesser') ||
    lower.includes('limiter')
  ) {
    return 'DYNAMICS';
  }
  if (
    lower.includes('exciter') ||
    lower.includes('octaver') ||
    lower.includes('edison') ||
    lower.includes('xtec') ||
    lower.includes('trueq')
  ) {
    return 'EQ_ENHANCER';
  }
  return 'REVERB';
}

export interface ComputedDelayDspParams {
  delayLSec: number;
  delayRSec: number;
  preDelaySec: number;
  feedbackL: number;
  feedbackR: number;
  crossFeedback: number;
  hpfHz: number;
  lpfHz: number;
  wetGain: number;
  directGain: number;
}

export function computeDelaySlotDspParams(
  slot: FxSlotState,
  bpm = 120,
): ComputedDelayDspParams {
  const p = slot.pluginParams || {};
  const echo = slot.echo;
  const active = Boolean(slot.power);

  let baseMs = 240;
  if (echo?.bpmSync) {
    baseMs = computeDelayMsFromBpm(bpm, echo.bpmDivision);
  } else if (typeof p.delayTime === 'number') {
    baseMs = p.delayTime;
  } else if (typeof p.timeL === 'number') {
    baseMs = p.timeL;
  } else if (typeof p.baseMs === 'number') {
    baseMs = p.baseMs;
  } else if (typeof p.delayMs === 'number') {
    baseMs = p.delayMs;
  } else if (echo) {
    baseMs = echo.delayMs;
  } else {
    baseMs = 120 + (slot.p1 / 100) * 650;
  }
  baseMs = Math.max(10, Math.min(1800, baseMs));

  let rMult = 1.05;
  if (echo?.mode === 'PING_PONG') {
    rMult = 0.5;
  } else if (typeof p.delayRatio === 'number') {
    rMult = Math.max(0.25, Math.min(1.6, p.delayRatio / 100));
  } else if (typeof p.ratioR === 'number') {
    rMult = Math.max(0.25, Math.min(1.6, p.ratioR / 100));
  } else if (typeof p.swing === 'number') {
    rMult = 0.72 + (Math.max(0, Math.min(100, p.swing)) / 100) * 0.56;
  } else if (typeof p.spread === 'number') {
    rMult = 0.8 + (Math.max(0, Math.min(100, p.spread)) / 100) * 0.45;
  } else if (echo) {
    rMult = 1 + echo.rChDelayOffsetPct / 100;
  }

  const rPreOffsetSec = echo ? (echo.rChPreDelayPct / 100) * 0.04 : 0;
  const delayLSec = Math.max(0.005, Math.min(1.8, baseMs / 1000));
  const delayRSec = Math.max(0.005, Math.min(1.9, delayLSec * rMult + rPreOffsetSec));

  const fbPctRaw =
    typeof p.feedback === 'number' && Number.isFinite(p.feedback)
      ? p.feedback
      : echo
        ? echo.repeatPct
        : 20 + (slot.p2 / 100) * 55;
  let fbL = active ? Math.max(0, Math.min(0.86, fbPctRaw / 100)) : 0;
  let fbR = active ? (echo?.mode === 'PING_PONG' ? Math.min(0.84, fbL * 0.92) : fbL) : 0;

  const crossRaw =
    typeof p.crossFb === 'number' && Number.isFinite(p.crossFb)
      ? Math.max(0, Math.min(1, p.crossFb / 100))
      : echo?.mode === 'PING_PONG'
        ? 0.68
        : 0.18;
  let crossFeedback = active ? Math.max(0, Math.min(0.75, crossRaw * fbL)) : 0;

  // Enforce stereo feedback matrix stability: spectral radius <= |fb| + |cross| <= 0.88
  // Prevents runaway exponential build-up / clipping (vỡ tiếng) in Ping-Pong & Stereo modes.
  const maxLoopGain = 0.88;
  const maxSideSum = Math.max(fbL + crossFeedback, fbR + crossFeedback);
  if (maxSideSum > maxLoopGain) {
    const scale = maxLoopGain / maxSideSum;
    fbL *= scale;
    fbR *= scale;
    crossFeedback *= scale;
  }

  const preDelayMs =
    typeof p.predelay === 'number'
      ? p.predelay
      : typeof p.preDelay === 'number'
        ? p.preDelay
        : echo?.preDelayMs ?? 12;
  const preDelaySec = Math.max(0, Math.min(0.2, preDelayMs / 1000));
  const hpfHz = Math.max(
    20,
    Math.min(
      1000,
      typeof p.lowCut === 'number'
        ? p.lowCut
        : typeof p.loCut === 'number'
          ? p.loCut
          : echo?.hpfHz ?? 85,
    ),
  );
  const rawLpf =
    typeof p.highCut === 'number'
      ? p.highCut
      : typeof p.hiCut === 'number'
        ? p.hiCut
        : echo?.lpfHz ?? 11500;
  const lpfHz =
    echo?.mode === 'MOD_TAPE' || typeof p.warmth === 'number'
      ? Math.max(1500, Math.min(rawLpf, 9500 - ((p.warmth ?? 45) / 100) * 2800))
      : Math.max(1500, Math.min(20000, rawLpf));

  const wetPct =
    typeof p.mix === 'number' && Number.isFinite(p.mix)
      ? p.mix
      : echo
        ? echo.levelPct
        : 50 + (slot.p2 / 100) * 45;
  const wetGain = active ? Math.max(0, Math.min(1.15, wetPct / 100)) : 0;
  const directGain = echo ? Math.max(0, Math.min(1.15, echo.directPct / 100)) : 0.75;

  return {
    delayLSec,
    delayRSec,
    preDelaySec,
    feedbackL: fbL,
    feedbackR: fbR,
    crossFeedback,
    hpfHz,
    lpfHz,
    wetGain,
    directGain,
  };
}

export interface ComputedModulationDspParams {
  rateHz: number;
  baseDelaySec: number;
  depthSec: number;
  lfoInvertGain: number;
  feedbackGain: number;
  loCutHz: number;
  wetGain: number;
  dryGain: number;
}

export function computeModulationSlotDspParams(slot: FxSlotState): ComputedModulationDspParams {
  const p = slot.pluginParams || {};
  const eng = slot.engine.toLowerCase();
  const active = Boolean(slot.power);

  const isFlanger = eng.includes('flanger');
  const isPhaser = eng.includes('phaser');
  const isPitch = eng.includes('pitch');

  const rateHz = Math.max(
    0.05,
    Math.min(
      5.5,
      typeof p.flangerRate === 'number' && isFlanger
        ? p.flangerRate
        : typeof p.chorusRate === 'number' && !isFlanger
          ? p.chorusRate
          : typeof p.modRate === 'number'
            ? p.modRate
            : typeof p.speed === 'number'
              ? p.speed
              : isPitch
                ? 0.35
                : 0.25 + (slot.p1 / 100) * 2.8,
    ),
  );

  const baseMs = isFlanger
    ? typeof p.flangerDelay === 'number'
      ? p.flangerDelay
      : typeof p.manual === 'number'
        ? p.manual
        : 4.5
    : isPhaser
      ? 2.8
      : isPitch
        ? typeof p.delayA === 'number'
          ? Math.max(4, p.delayA)
          : 12
        : typeof p.chorusDelay === 'number'
          ? p.chorusDelay
          : typeof p.preDelay === 'number'
            ? p.preDelay
            : 14;
  const baseDelaySec = Math.max(0.001, Math.min(0.045, baseMs / 1000));

  const depthPct =
    typeof p.flangerDepth === 'number' && isFlanger
      ? p.flangerDepth
      : typeof p.chorusDepth === 'number' && !isFlanger
        ? p.chorusDepth
        : typeof p.modDepth === 'number'
          ? p.modDepth
          : typeof p.depth === 'number'
            ? p.depth
            : isPitch
              ? Math.min(100, Math.abs(p.pitchA ?? 9) * 2.2)
              : slot.p2;
  const maxSwingSec = isFlanger ? 0.0032 : isPhaser ? 0.0022 : isPitch ? 0.0018 : 0.0065;
  const depthSec = active
    ? Math.min(baseDelaySec * 0.85, (0.08 + (Math.max(0, Math.min(100, depthPct)) / 100) * 0.92) * maxSwingSec)
    : 0;

  const phaseDeg = typeof p.phase === 'number' ? p.phase : 110;
  // Map 0..180 degrees to +1 .. -1 stereo L/R LFO polarity
  const lfoInvertGain = Math.cos((Math.max(0, Math.min(180, phaseDeg)) * Math.PI) / 180);

  let fbPct = 0;
  if (isFlanger && typeof p.feedback === 'number') fbPct = p.feedback;
  else if (isPhaser && typeof p.resonance === 'number') fbPct = p.resonance;
  const feedbackGain = active ? Math.max(-0.78, Math.min(0.78, fbPct / 100)) : 0;

  const loCutHz = Math.max(
    20,
    Math.min(1000, typeof p.lowCut === 'number' ? p.lowCut : typeof p.loCut === 'number' ? p.loCut : 90),
  );
  const mixPct = typeof p.mix === 'number' ? p.mix : 50 + (slot.p2 / 100) * 40;
  const mixNorm = Math.max(0, Math.min(1, mixPct / 100));

  return {
    rateHz,
    baseDelaySec,
    depthSec,
    lfoInvertGain,
    feedbackGain,
    loCutHz,
    wetGain: active ? mixNorm : 0,
    dryGain: active ? Math.max(0.2, 1 - mixNorm * 0.65) : 0,
  };
}

export function resolveInsertSlotsForTarget(
  fxRack: FxRackState,
  targetChId: number,
  catalog: X32PluginDef[],
): { slot: FxSlotState; pluginDef: X32PluginDef }[] {
  const results: { slot: FxSlotState; pluginDef: X32PluginDef }[] = [];
  for (const id of [5, 6, 7, 8, 1, 2, 3, 4] as FxSlotId[]) {
    const slot = fxRack.slots[id];
    if (!slot || !slot.power) continue;
    if (slot.routeMode === 'SEND_RETURN') continue;

    const assignedTarget = slot.insertTargetChId;
    const isMasterQuery = targetChId === 63;
    const matches = isMasterQuery
      ? slot.routeMode === 'BUS_GROUP' ||
        slot.routeMode === 'PARALLEL' ||
        assignedTarget === undefined ||
        assignedTarget === 63
      : slot.routeMode === 'INSERT_CH' && assignedTarget === targetChId;

    if (matches) {
      results.push({
        slot,
        pluginDef: resolveX32PluginDef(catalog, slot.engine),
      });
    }
  }
  return results;
}

export interface MasterProQFilterSpec {
  type: BiquadFilterType;
  frequency: number;
  gain: number;
  Q: number;
}

export function extractMasterProQFilterSpecs(
  proQBands: ProQBand[],
  active: boolean,
): MasterProQFilterSpec[] {
  return Array.from({ length: 6 }, (_, idx) => {
    const b = proQBands[idx];
    if (!b || !active) {
      return {
        type: 'peaking' as BiquadFilterType,
        frequency: b ? Math.max(20, Math.min(20000, b.freq)) : 1000,
        gain: 0,
        Q: 1.0,
      };
    }
    const freq = Math.max(20, Math.min(20000, b.freq));
    const q = Math.max(0.35, Math.min(12, b.q || 1.2));
    if (b.type === 'hpf') {
      return { type: 'highpass' as BiquadFilterType, frequency: freq, gain: 0, Q: Math.max(0.5, Math.min(2.0, q)) };
    }
    if (b.type === 'shelf') {
      return {
        type: 'highshelf' as BiquadFilterType,
        frequency: freq,
        gain: Math.max(-15, Math.min(15, b.gain)),
        Q: 0.707,
      };
    }
    return {
      type: 'peaking' as BiquadFilterType,
      frequency: freq,
      gain: Math.max(-15, Math.min(15, b.gain)),
      Q: q,
    };
  });
}

export function computeSpeedOfSound(tempCelsius = 25): number {
  const clamped = Math.max(-10, Math.min(50, Number.isFinite(tempCelsius) ? tempCelsius : 25));
  return 331.3 + 0.606 * clamped;
}

export function delayMsToDistance(
  delayMs: number,
  tempCelsius = 25,
): { meters: number; feet: number; speedMs: number } {
  const speedMs = computeSpeedOfSound(tempCelsius);
  const safeMs = Math.max(0, Math.min(250, Number.isFinite(delayMs) ? delayMs : 0));
  const meters = (safeMs / 1000) * speedMs;
  const feet = meters * 3.28084;
  return { meters, feet, speedMs };
}

export function evalMatrixBusCurveDb(freq: number, bus: MatrixOutputBus): number {
  let db = 0;
  if (bus.hpfOn && bus.hpfFreq > 20) {
    const ratio = bus.hpfFreq / Math.max(10, freq);
    const order = bus.hpfSlope === 24 ? 4 : 2;
    db -= 10 * Math.log10(1 + Math.pow(ratio, 2 * order));
  }
  if (bus.lpfOn && bus.lpfFreq < 19500) {
    const ratio = Math.max(10, freq) / bus.lpfFreq;
    const order = bus.lpfSlope === 24 ? 4 : 2;
    db -= 10 * Math.log10(1 + Math.pow(ratio, 2 * order));
  }
  if (bus.eqOn) {
    const { low, mid, high } = bus.eqBands;
    // Low shelf
    if (Math.abs(low.gain) > 0.01) {
      db += low.gain / (1 + Math.pow(freq / Math.max(20, low.freq), 2));
    }
    // Mid bell
    if (Math.abs(mid.gain) > 0.01) {
      const octDiff = Math.log2(Math.max(20, freq) / Math.max(20, mid.freq));
      const bw = Math.max(0.18, 1.4 / Math.max(0.3, mid.q));
      db += mid.gain * Math.exp(-(octDiff * octDiff) / (2 * bw * bw));
    }
    // High shelf
    if (Math.abs(high.gain) > 0.01) {
      db += high.gain / (1 + Math.pow(Math.max(200, high.freq) / Math.max(20, freq), 2));
    }
  }
  return Math.max(-36, Math.min(18, db));
}

export function hydrateMatrixMr32State(
  saved: Partial<MatrixMr32State> | undefined,
  fallback: MatrixMr32State,
): MatrixMr32State {
  if (!saved || !saved.buses) return fallback;
  const buses = { ...fallback.buses };
  ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).forEach((id) => {
    const defBus = fallback.buses[id];
    const sb = (saved.buses as Partial<Record<MatrixBusId, Partial<MatrixOutputBus>>>)?.[id];
    if (!sb) return;
    const crosspoints: Record<string, MatrixCrosspoint> = {};
    if (sb.crosspoints && typeof sb.crosspoints === 'object') {
      Object.entries(sb.crosspoints).forEach(([k, v]) => {
        if (v && typeof v === 'object') {
          crosspoints[k] = {
            on: Boolean(v.on),
            levelPct: typeof v.levelPct === 'number' ? Math.max(0, Math.min(100, v.levelPct)) : 82,
            tap: v.tap === 'PRE' ? 'PRE' : 'POST',
            polarity: Boolean(v.polarity),
          };
        }
      });
    } else {
      Object.assign(crosspoints, defBus.crosspoints);
    }
    buses[id] = {
      ...defBus,
      ...sb,
      id,
      name: typeof sb.name === 'string' && sb.name.trim() ? sb.name.slice(0, 14) : defBus.name,
      faderPct: typeof sb.faderPct === 'number' ? Math.max(0, Math.min(100, sb.faderPct)) : defBus.faderPct,
      delayMs: typeof sb.delayMs === 'number' ? Math.max(0, Math.min(150, sb.delayMs)) : defBus.delayMs,
      hpfFreq: typeof sb.hpfFreq === 'number' ? Math.max(18, Math.min(500, sb.hpfFreq)) : defBus.hpfFreq,
      lpfFreq: typeof sb.lpfFreq === 'number' ? Math.max(60, Math.min(20000, sb.lpfFreq)) : defBus.lpfFreq,
      hpfSlope: sb.hpfSlope === 12 ? 12 : 24,
      lpfSlope: sb.lpfSlope === 12 ? 12 : 24,
      eqBands: {
        low: { ...defBus.eqBands.low, ...(sb.eqBands?.low || {}) },
        mid: { ...defBus.eqBands.mid, ...(sb.eqBands?.mid || {}) },
        high: { ...defBus.eqBands.high, ...(sb.eqBands?.high || {}) },
      },
      crosspoints,
    };
  });
  const selId = saved.selectedMatrixId;
  return {
    selectedMatrixId:
      selId === 1 || selId === 2 || selId === 3 || selId === 4 || selId === 5 || selId === 6
        ? selId
        : fallback.selectedMatrixId,
    sourceBank:
      saved.sourceBank === 'CH1_16' || saved.sourceBank === 'CH17_32' || saved.sourceBank === 'ACTIVE'
        ? saved.sourceBank
        : 'BUSES',
    selectedSourceId: typeof saved.selectedSourceId === 'string' ? saved.selectedSourceId : fallback.selectedSourceId,
    tempCelsius: typeof saved.tempCelsius === 'number' ? Math.max(-10, Math.min(50, saved.tempCelsius)) : 25,
    buses,
  };
}

export function applyMatrixMr32Preset(
  current: MatrixMr32State,
  presetId: MatrixMr32PresetId,
): MatrixMr32State {
  const mkXp = (on: boolean, levelPct = 82, tap: 'PRE' | 'POST' = 'POST'): MatrixCrosspoint => ({
    on,
    levelPct,
    tap,
    polarity: false,
  });

  const nextBuses: Record<MatrixBusId, MatrixOutputBus> = {
    1: { ...current.buses[1], crosspoints: { ...current.buses[1].crosspoints } },
    2: { ...current.buses[2], crosspoints: { ...current.buses[2].crosspoints } },
    3: { ...current.buses[3], crosspoints: { ...current.buses[3].crosspoints } },
    4: { ...current.buses[4], crosspoints: { ...current.buses[4].crosspoints } },
    5: { ...current.buses[5], crosspoints: { ...current.buses[5].crosspoints } },
    6: { ...current.buses[6], crosspoints: { ...current.buses[6].crosspoints } },
  };

  if (presetId === 'flat_reset') {
    ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).forEach((id) => {
      nextBuses[id] = {
        ...nextBuses[id],
        name: `MTX ${id}`,
        linkedNext: id === 1,
        faderPct: 82,
        mute: false,
        solo: false,
        polarity: false,
        delayMs: 0,
        hpfOn: false,
        hpfFreq: 30,
        lpfOn: false,
        lpfFreq: 18000,
        eqOn: false,
        eqBands: {
          low: { freq: 85, gain: 0, q: 0.9 },
          mid: { freq: 850, gain: 0, q: 1.2 },
          high: { freq: 6500, gain: 0, q: 0.9 },
        },
        limiterOn: true,
        limiterThrDb: -1.5,
        crosspoints: id <= 2 ? { MAIN_LR: mkXp(true, 82, 'POST') } : {},
      };
    });
    return { ...current, buses: nextBuses };
  }

  if (presetId === 'foh_sub_delay') {
    nextBuses[1] = {
      ...nextBuses[1],
      name: 'FOH L',
      linkedNext: true,
      faderPct: 82,
      delayMs: 0,
      hpfOn: true,
      hpfFreq: 32,
      hpfSlope: 24,
      lpfOn: false,
      limiterOn: true,
      limiterThrDb: -1.0,
      crosspoints: { MAIN_LR: mkXp(true, 82, 'POST') },
    };
    nextBuses[2] = {
      ...nextBuses[2],
      name: 'FOH R',
      linkedNext: false,
      faderPct: 82,
      delayMs: 0,
      hpfOn: true,
      hpfFreq: 32,
      hpfSlope: 24,
      lpfOn: false,
      limiterOn: true,
      limiterThrDb: -1.0,
      crosspoints: { MAIN_LR: mkXp(true, 82, 'POST') },
    };
    nextBuses[3] = {
      ...nextBuses[3],
      name: 'SUB LPF',
      faderPct: 84,
      delayMs: 2.8,
      hpfOn: true,
      hpfFreq: 32,
      hpfSlope: 24,
      lpfOn: true,
      lpfFreq: 105,
      lpfSlope: 24,
      eqOn: true,
      eqBands: { low: { freq: 55, gain: 2.2, q: 0.9 }, mid: { freq: 120, gain: -1.5, q: 1.4 }, high: { freq: 4000, gain: 0, q: 0.9 } },
      crosspoints: { MAIN_MONO: mkXp(true, 82, 'POST'), BUS1: mkXp(true, 55, 'POST') },
    };
    nextBuses[4] = {
      ...nextBuses[4],
      name: 'DELAY TWR',
      faderPct: 78,
      delayMs: 35.0,
      hpfOn: true,
      hpfFreq: 95,
      hpfSlope: 24,
      lpfOn: false,
      crosspoints: { MAIN_LR: mkXp(true, 76, 'POST') },
    };
    return { ...current, buses: nextBuses };
  }

  if (presetId === 'split_zones') {
    nextBuses[1] = { ...nextBuses[1], name: 'HALL MAIN', linkedNext: true, delayMs: 0, hpfOn: true, hpfFreq: 35, lpfOn: false, crosspoints: { MAIN_LR: mkXp(true, 82, 'POST') } };
    nextBuses[2] = { ...nextBuses[2], name: 'BALCONY', linkedNext: false, delayMs: 26.0, hpfOn: true, hpfFreq: 85, lpfOn: false, crosspoints: { MAIN_LR: mkXp(true, 78, 'POST') } };
    nextBuses[3] = { ...nextBuses[3], name: 'FRONT FILL', delayMs: 8.5, hpfOn: true, hpfFreq: 100, lpfOn: false, crosspoints: { MAIN_MONO: mkXp(true, 74, 'POST'), BUS5: mkXp(true, 45, 'POST') } };
    nextBuses[4] = { ...nextBuses[4], name: 'OUT FILL', delayMs: 14.0, hpfOn: true, hpfFreq: 80, lpfOn: false, crosspoints: { MAIN_LR: mkXp(true, 75, 'POST') } };
    nextBuses[5] = { ...nextBuses[5], name: 'LOBBY', delayMs: 42.0, hpfOn: true, hpfFreq: 110, lpfOn: false, crosspoints: { MAIN_LR: mkXp(true, 66, 'POST'), AUX1: mkXp(true, 32, 'PRE') } };
    nextBuses[6] = { ...nextBuses[6], name: 'VIP ROOM', delayMs: 0, hpfOn: true, hpfFreq: 60, lpfOn: false, crosspoints: { MAIN_LR: mkXp(true, 72, 'POST'), CH08: mkXp(true, 48, 'PRE') } };
    return { ...current, buses: nextBuses };
  }

  if (presetId === 'broadcast_mix') {
    nextBuses[6] = {
      ...nextBuses[6],
      name: 'STREAM MIX',
      faderPct: 84,
      delayMs: 0,
      hpfOn: true,
      hpfFreq: 42,
      hpfSlope: 12,
      lpfOn: false,
      eqOn: true,
      eqBands: {
        low: { freq: 75, gain: 1.5, q: 0.9 },
        mid: { freq: 380, gain: -1.5, q: 1.2 },
        high: { freq: 10000, gain: 2.0, q: 0.9 },
      },
      limiterOn: true,
      limiterThrDb: -0.8,
      crosspoints: {
        MAIN_LR: mkXp(true, 80, 'POST'),
        CH08: mkXp(true, 62, 'PRE'),
        CH09: mkXp(true, 58, 'PRE'),
        FX1: mkXp(true, 38, 'POST'),
        FX3: mkXp(true, 32, 'POST'),
      },
    };
    return { ...current, selectedMatrixId: 6, buses: nextBuses };
  }

  // mono_fill
  nextBuses[3] = {
    ...nextBuses[3],
    name: 'MONO FILL',
    delayMs: 12.0,
    hpfOn: true,
    hpfFreq: 90,
    hpfSlope: 24,
    lpfOn: false,
    crosspoints: {
      MAIN_MONO: mkXp(true, 82, 'POST'),
      CH08: mkXp(true, 50, 'PRE'),
    },
  };
  return { ...current, selectedMatrixId: 3, buses: nextBuses };
}

export function formatMatrixSourceLabel(
  sourceId: string,
  channels: MixerChannel[],
): { code: string; name: string } {
  if (sourceId === 'MAIN_LR') return { code: 'MAIN L/R', name: 'Main Stereo' };
  if (sourceId === 'MAIN_MONO') return { code: 'MAIN M/C', name: 'Main Mono' };
  const busMatch = /^BUS(\d)$/.exec(sourceId);
  if (busMatch) {
    const ch = channels.find((c) => c.id === 36 + Number(busMatch[1]));
    return { code: ch?.code || sourceId, name: ch?.name || sourceId };
  }
  const auxMatch = /^AUX(\d)$/.exec(sourceId);
  if (auxMatch) {
    const ch = channels.find((c) => c.id === 44 + Number(auxMatch[1]));
    return { code: ch?.code || sourceId, name: ch?.name || sourceId };
  }
  const fxMatch = /^FX(\d)$/.exec(sourceId);
  if (fxMatch) {
    const ch = channels.find((c) => c.id === 32 + Number(fxMatch[1]));
    return { code: ch?.code || sourceId, name: ch?.name || sourceId };
  }
  const chMatch = /^CH(\d{2})$/.exec(sourceId);
  if (chMatch) {
    const chId = Number(chMatch[1]);
    const ch = channels.find((c) => c.id === chId);
    return { code: ch?.code || sourceId, name: ch?.name || `CH${chId}` };
  }
  return { code: sourceId, name: sourceId };
}

/**
 * Keeps legacy `fxSend` and `sends[0..3]` synchronized without clobbering other send buses.
 */
export function syncChannelFxSendPatch(
  ch: Pick<MixerChannel, 'fxSend' | 'sends'>,
  pct: number,
  slotIdx: number,
): Partial<MixerChannel> {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const base =
    Array.isArray(ch.sends) && ch.sends.length >= 8
      ? [...ch.sends]
      : [ch.fxSend ?? 0, Math.round((ch.fxSend ?? 0) * 0.7), 15, 10, 45, 45, 50, 50];
  if (slotIdx >= 0 && slotIdx < base.length) {
    base[slotIdx] = clamped;
  }
  return slotIdx === 0 ? { sends: base, fxSend: clamped } : { sends: base };
}

/**
 * Computes linear FX send bus gain for an input channel feeding FX1-FX4.
 * FX1-FX4 Send/Return stay live without gating on `licenseActivated`, and do NOT
 * multiply unrelated plugin parameters (e.g. Reverb Pre-Delay or Room Size mapped to `p2`).
 */
export function computeChannelFxSendGain(
  sendPct: number,
  slot?: Pick<FxSlotState, 'power' | 'procMode' | 'routeMode'>,
): number {
  if (!slot || !slot.power) return 0;
  if (slot.routeMode === 'INSERT_CH') return 0;
  const clampedPct = Math.max(0, Math.min(100, Number.isFinite(sendPct) ? sendPct : 0));
  if (clampedPct <= 0) return 0;
  const modeScale = slot.procMode === 'PARALLEL' ? 1.2 : slot.procMode === 'DUAL_MONO' ? 0.95 : 1.0;
  return (clampedPct / 100) * 0.95 * modeScale;
}

/**
 * Counts how many unmuted input channels have a positive send (> 0%) to the given FX bus index (0..3).
 */
export function countActiveFxSendChannels(
  channels: Pick<MixerChannel, 'kind' | 'mute' | 'fader' | 'fxSend' | 'sends'>[],
  slotIdx: number,
): number {
  let count = 0;
  for (let i = 0; i < channels.length; i++) {
    const c = channels[i];
    if (c.kind !== 'input' || c.mute || c.fader <= 0) continue;
    const pct = Array.isArray(c.sends) && c.sends.length > slotIdx ? c.sends[slotIdx] : slotIdx === 0 ? c.fxSend : 0;
    if ((pct ?? 0) > 0) count++;
  }
  return count;
}

/**
 * Computes linear preamp gain: FX returns run at unity (0 dB when gain = 0),
 * while input channels keep the +10 dB headroom calibration offset.
 */
export function computeChannelPreampLinearGain(
  ch: Pick<MixerChannel, 'kind' | 'gain' | 'phase' | 'heater'> & { preampPad20?: boolean },
): number {
  const phaseSign = ch.phase ? -1 : 1;
  const trimDb = ch.heater?.inputTrimDb ?? 0;
  const padDb = ch.preampPad20 ? -20 : 0;
  const db = ch.kind === 'fx' ? (ch.gain || 0) + trimDb + padDb : ch.gain + trimDb + padDb - 10;
  return Math.pow(10, db / 20) * phaseSign;
}

const MUSICAL_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function freqToMusicalNote(freqHz: number): string {
  if (!Number.isFinite(freqHz) || freqHz <= 10) return '—';
  const midiFloat = 69 + 12 * Math.log2(freqHz / 440);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const noteName = MUSICAL_NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  const cStr = cents >= 0 ? `+${String(cents).padStart(2, '0')}c` : `-${String(Math.abs(cents)).padStart(2, '0')}c`;
  return `${noteName}${octave} ${cStr}`;
}

export function normalizeHexColor(raw: string | null | undefined, fallback = '#102033'): string {
  const cleaned = String(raw || '').trim();
  const shortMatch = /^#?([a-f\d])([a-f\d])([a-f\d])$/i.exec(cleaned);
  if (shortMatch) {
    return `#${shortMatch[1]}${shortMatch[1]}${shortMatch[2]}${shortMatch[2]}${shortMatch[3]}${shortMatch[3]}`.toLowerCase();
  }
  const fullMatch = /^#?([a-f\d]{6})$/i.exec(cleaned);
  if (fullMatch) {
    return `#${fullMatch[1].toLowerCase()}`;
  }
  return fallback.toLowerCase();
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = normalizeHexColor(hexA, '#000000');
  const b = normalizeHexColor(hexB, '#ffffff');
  const t = Math.max(0, Math.min(1, ratioB));
  const ar = parseInt(a.slice(1, 3), 16);
  const ag = parseInt(a.slice(3, 5), 16);
  const ab = parseInt(a.slice(5, 7), 16);
  const br = parseInt(b.slice(1, 3), 16);
  const bg = parseInt(b.slice(3, 5), 16);
  const bb = parseInt(b.slice(5, 7), 16);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export interface LcdCustomPalette {
  bg: string;
  surface: string;
  panel: string;
  subBg: string;
  border: string;
  ink: string;
  muted: string;
  accent: string;
  btnBg: string;
  btnBorder: string;
  btnText: string;
  isLight: boolean;
}

/**
 * Generates high-readability LCD CSS palette tokens for any user-chosen custom background color.
 */
export function computeLcdCustomPalette(rawBgHex: string): LcdCustomPalette {
  const bg = normalizeHexColor(rawBgHex, '#102033');
  const ink = getContrastInkForHex(bg);
  const isLight = ink === '#06090f';
  if (isLight) {
    return {
      bg,
      surface: mixHex(bg, '#ffffff', 0.58),
      panel: mixHex(bg, '#ffffff', 0.45),
      subBg: mixHex(bg, '#0f172a', 0.06),
      border: mixHex(bg, '#334155', 0.42),
      ink: '#0f172a',
      muted: '#334155',
      accent: '#0369a1',
      btnBg: mixHex(bg, '#ffffff', 0.65),
      btnBorder: mixHex(bg, '#475569', 0.45),
      btnText: '#0f172a',
      isLight: true,
    };
  }
  return {
    bg,
    surface: mixHex(bg, '#ffffff', 0.08),
    panel: mixHex(bg, '#ffffff', 0.05),
    subBg: shadeHexColor(bg, 0.78),
    border: mixHex(bg, '#94a3b8', 0.3),
    ink: '#f8fafc',
    muted: '#cbd5e1',
    accent: '#38bdf8',
    btnBg: mixHex(bg, '#ffffff', 0.12),
    btnBorder: mixHex(bg, '#94a3b8', 0.34),
    btnText: '#f1f5f9',
    isLight: false,
  };
}

export interface InOutPatchPersistData {
  activeInputs: string[];
  activeOutputs: string[];
  viewMode: 'patchbay' | 'ports';
}

export function parseInOutPatchState(
  raw: string | null | undefined,
  defaults: InOutPatchPersistData,
): InOutPatchPersistData {
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<InOutPatchPersistData>;
    const validInputs = Array.isArray(parsed.activeInputs)
      ? parsed.activeInputs.filter((v): v is string => typeof v === 'string' && /^(in-\d+|pb-[lr])$/.test(v))
      : defaults.activeInputs;
    const validOutputs = Array.isArray(parsed.activeOutputs)
      ? parsed.activeOutputs.filter((v): v is string => typeof v === 'string' && /^out-\d+$/.test(v))
      : defaults.activeOutputs;
    const viewMode = parsed.viewMode === 'ports' ? 'ports' : 'patchbay';
    return {
      activeInputs: Array.from(new Set(validInputs)),
      activeOutputs: Array.from(new Set(validOutputs)),
      viewMode,
    };
  } catch {
    return defaults;
  }
}

export function serializeInOutPatchState(data: InOutPatchPersistData): string {
  return JSON.stringify({
    activeInputs: Array.from(new Set(data.activeInputs)),
    activeOutputs: Array.from(new Set(data.activeOutputs)),
    viewMode: data.viewMode === 'ports' ? 'ports' : 'patchbay',
  });
}

export function pushCustomSwatchColor(
  swatches: string[],
  rawHex: string,
  maxItems = 6,
): string[] {
  const hex = normalizeHexColor(rawHex, '#102033');
  const rest = swatches
    .map((s) => normalizeHexColor(s, ''))
    .filter((s) => /^#[a-f\d]{6}$/.test(s) && s !== hex);
  return [hex, ...rest].slice(0, Math.max(1, maxItems));
}

export const INOUT_PATCH_STORAGE_KEY = 'htnprox_inout_patch_v1';
export const INOUT_PATCH_EVENT = 'htnprox:inout-patch-import';

export function sanitizeDisplayPrefs(
  raw: Partial<{ lcdTheme: string; lcdContrast: string; lcdCustomBg: string }> | null | undefined,
  normalizeTheme: (id: string | null | undefined) => LcdThemeId,
): { lcdTheme: LcdThemeId; lcdContrast: LcdContrastLevel; lcdCustomBg: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const lcdTheme = normalizeTheme(typeof raw.lcdTheme === 'string' ? raw.lcdTheme : null);
  const lcdContrast: LcdContrastLevel =
    raw.lcdContrast === 'high' || raw.lcdContrast === 'bright' ? raw.lcdContrast : 'normal';
  const lcdCustomBg = normalizeHexColor(raw.lcdCustomBg, '#102033');
  return { lcdTheme, lcdContrast, lcdCustomBg };
}

export function cloneHeaterState(hd: HeaterState): HeaterState {
  return {
    ...hd,
    stages: { ...hd.stages },
  };
}

export type FxSlotClipboard = Pick<
  FxSlotState,
  'engine' | 'procMode' | 'ratio' | 'p1' | 'p2' | 'p3' | 'pluginParams' | 'echo' | 'presetModeId' | 'title' | 'sub'
>;

export function extractFxSlotClipboard(slot: FxSlotState): FxSlotClipboard {
  return {
    engine: slot.engine,
    procMode: slot.procMode,
    ratio: slot.ratio,
    p1: slot.p1,
    p2: slot.p2,
    p3: slot.p3,
    pluginParams: slot.pluginParams ? { ...slot.pluginParams } : undefined,
    echo: slot.echo ? { ...slot.echo } : undefined,
    presetModeId: slot.presetModeId,
    title: slot.title,
    sub: slot.sub,
  };
}

export type MatrixBusDspClipboard = Pick<
  MatrixOutputBus,
  | 'polarity'
  | 'delayMs'
  | 'hpfOn'
  | 'hpfFreq'
  | 'hpfSlope'
  | 'lpfOn'
  | 'lpfFreq'
  | 'lpfSlope'
  | 'eqOn'
  | 'eqBands'
  | 'limiterOn'
  | 'limiterThrDb'
>;

export function extractMatrixBusDspClipboard(bus: MatrixOutputBus): MatrixBusDspClipboard {
  return {
    polarity: bus.polarity,
    delayMs: bus.delayMs,
    hpfOn: bus.hpfOn,
    hpfFreq: bus.hpfFreq,
    hpfSlope: bus.hpfSlope,
    lpfOn: bus.lpfOn,
    lpfFreq: bus.lpfFreq,
    lpfSlope: bus.lpfSlope,
    eqOn: bus.eqOn,
    eqBands: {
      low: { ...bus.eqBands.low },
      mid: { ...bus.eqBands.mid },
      high: { ...bus.eqBands.high },
    },
    limiterOn: bus.limiterOn,
    limiterThrDb: bus.limiterThrDb,
  };
}

export function buildMatrixBusFlatDspPatch(): Partial<MatrixOutputBus> {
  return {
    polarity: false,
    delayMs: 0,
    hpfOn: false,
    lpfOn: false,
    eqOn: true,
    eqBands: {
      low: { freq: 100, gain: 0, q: 0.9 },
      mid: { freq: 1000, gain: 0, q: 1.2 },
      high: { freq: 8000, gain: 0, q: 0.9 },
    },
    limiterOn: false,
    limiterThrDb: -1,
  };
}

export function findNextEmptySceneSlot(savedSlots: number[], totalSlots = 8): number | null {
  const taken = new Set(savedSlots);
  for (let i = 1; i <= totalSlots; i++) {
    if (!taken.has(i)) return i;
  }
  return null;
}

const VOCAL_TARGET_REL_DB_15: readonly number[] = [
  -18, -14, -9, -3.5, -1.0, 0.0, 0.5, 1.0, 1.5, 1.8, 2.0, 1.2, 0.0, -1.5, -4.0,
];

function formatKhzLabel(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

/**
 * Analyzes real captured microphone frames from a room speaker/device playing vocal + reverb + echo.
 * - Echo delayMs & repeatPct via normalized envelope autocorrelation across 80..550 ms lags.
 * - Reverb decay time (RT60) via falling envelope slope regression (dB/s -> -60 / slope).
 * - 15-band vocal EQ profile relative to captured vocal midrange median (aligned to CH_15_EQ_FREQS).
 */
export function analyzeRoomFxCapture(
  frames: RoomCaptureFrame[],
  baseMode: AutoFxModePreset,
  opts: {
    captureChId: number;
    targetModeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    saveEqChId: number;
    capturedAt?: string;
  },
): RoomFxCaptureResult {
  const nowLabel = opts.capturedAt || new Date().toLocaleTimeString('vi-VN', { hour12: false });
  const emptyEq = new Array(15).fill(0);
  const emptySpec = new Array(15).fill(-96);

  if (!frames || frames.length < 12) {
    return {
      captureChId: opts.captureChId,
      targetModeId: opts.targetModeId,
      saveEqChId: opts.saveEqChId,
      durationSec: 0,
      sampleCount: frames?.length || 0,
      peakDb: -96,
      rmsDb: -96,
      valid: false,
      reason: 'Thời gian thu quá ngắn. Hãy thu ít nhất 2–5 giây có âm thanh.',
      echoDetected: false,
      echoDelayMs: baseMode.echoDelayMs || 220,
      echoRepeatPct: baseMode.echoRepeatPct || 50,
      echoPreDelayMs: baseMode.echoPreDelayMs || 10,
      echoLevelPct: baseMode.echoPct || 60,
      echoHpfHz: 90,
      echoLpfHz: 12000,
      echoConfidence: 0,
      reverbTimeSec: baseMode.reverbTimeSec || 1.5,
      reverbPreDelayMs: baseMode.reverbPreDelayMs || 12,
      reverbLevelPct: baseMode.reverbPct || 28,
      reverbHpfHz: 90,
      reverbLpfHz: 15000,
      reverbDampHz: 9500,
      eq15Gains: emptyEq,
      avgSpectrumDb: emptySpec,
      suggestedHpfHz: 90,
      capturedAt: nowLabel,
    };
  }

  const sorted = [...frames].sort((a, b) => a.timeMs - b.timeMs);
  const tStart = sorted[0].timeMs;
  const tEnd = sorted[sorted.length - 1].timeMs;
  const durationSec = Number(Math.max(0.1, (tEnd - tStart) / 1000).toFixed(2));

  let maxPeakDb = -96;
  const activeFrames: RoomCaptureFrame[] = [];
  for (const f of sorted) {
    if (f.peakDb > maxPeakDb) maxPeakDb = f.peakDb;
    if (f.rmsDb > -60) activeFrames.push(f);
  }
  const avgActiveRms =
    activeFrames.length > 0
      ? activeFrames.reduce((s, f) => s + f.rmsDb, 0) / activeFrames.length
      : -96;

  if (maxPeakDb < -52 || activeFrames.length < 4 || avgActiveRms < -60) {
    return {
      captureChId: opts.captureChId,
      targetModeId: opts.targetModeId,
      saveEqChId: opts.saveEqChId,
      durationSec,
      sampleCount: sorted.length,
      peakDb: Number(maxPeakDb.toFixed(1)),
      rmsDb: Number(avgActiveRms.toFixed(1)),
      valid: false,
      reason: `Tín hiệu quá nhỏ (Peak ${Math.round(maxPeakDb)} dB). Hãy mở loa/mic từ thiết bị ngoài gần micro phòng hoặc tăng Gain kênh thu.`,
      echoDetected: false,
      echoDelayMs: baseMode.echoDelayMs || 220,
      echoRepeatPct: baseMode.echoRepeatPct || 50,
      echoPreDelayMs: baseMode.echoPreDelayMs || 10,
      echoLevelPct: baseMode.echoPct || 60,
      echoHpfHz: 90,
      echoLpfHz: 12000,
      echoConfidence: 0,
      reverbTimeSec: baseMode.reverbTimeSec || 1.5,
      reverbPreDelayMs: baseMode.reverbPreDelayMs || 12,
      reverbLevelPct: baseMode.reverbPct || 28,
      reverbHpfHz: 90,
      reverbLpfHz: 15000,
      reverbDampHz: 9500,
      eq15Gains: emptyEq,
      avgSpectrumDb: emptySpec,
      suggestedHpfHz: 90,
      capturedAt: nowLabel,
    };
  }

  // 1) Resample linear amplitude envelope onto uniform dt = 10ms grid for echo autocorrelation
  const dt = 10;
  const gridCount = Math.min(1200, Math.max(20, Math.floor((tEnd - tStart) / dt) + 1));
  const env = new Float64Array(gridCount);
  let srcIdx = 0;
  for (let i = 0; i < gridCount; i++) {
    const t = tStart + i * dt;
    while (srcIdx < sorted.length - 2 && sorted[srcIdx + 1].timeMs < t) srcIdx++;
    const a = sorted[srcIdx];
    const b = sorted[Math.min(sorted.length - 1, srcIdx + 1)];
    const span = Math.max(1e-3, b.timeMs - a.timeMs);
    const frac = Math.max(0, Math.min(1, (t - a.timeMs) / span));
    const db = a.rmsDb + (b.rmsDb - a.rmsDb) * frac;
    env[i] = Math.pow(10, Math.max(-96, Math.min(0, db)) / 20);
  }

  let envMean = 0;
  for (let i = 0; i < gridCount; i++) envMean += env[i];
  envMean /= gridCount;

  const centered = new Float64Array(gridCount);
  let r0 = 0;
  for (let i = 0; i < gridCount; i++) {
    const v = env[i] - envMean;
    centered[i] = v;
    r0 += v * v;
  }

  const minLag = Math.max(8, Math.round(80 / dt)); // 80 ms
  const maxLag = Math.min(Math.floor(gridCount * 0.55), Math.round(550 / dt)); // 550 ms
  const acf = new Float64Array(maxLag + 2);
  if (r0 > 1e-12 && maxLag > minLag + 2) {
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let sum = 0;
      const limit = gridCount - lag;
      for (let i = 0; i < limit; i++) {
        sum += centered[i] * centered[i + lag];
      }
      // Bias-corrected normalization for shorter overlaps
      acf[lag] = (sum / Math.max(1, limit)) / (r0 / gridCount);
    }
  }

  let bestLag = 0;
  let bestCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = acf[lag];
    if (v > bestCorr && v >= acf[lag - 1] && v >= acf[lag + 1]) {
      bestCorr = v;
      bestLag = lag;
    }
  }

  const echoDetected = bestLag > 0 && bestCorr >= 0.22;
  const echoConfidence = Math.round(Math.max(0, Math.min(100, Math.max(0, bestCorr) * 120)));
  let echoDelayMs = baseMode.echoDelayMs > 0 ? baseMode.echoDelayMs : 220;
  let echoRepeatPct = 35;
  let echoLevelPct = 28;
  let echoPreDelayMs = 10;

  if (echoDetected) {
    echoDelayMs = Math.max(80, Math.min(600, Math.round(bestLag * dt)));
    const lag2 = bestLag * 2;
    const secondHarmRatio =
      lag2 <= maxLag && acf[lag2] > 0 ? Math.max(0, Math.min(0.95, acf[lag2] / Math.max(0.05, bestCorr))) : 0;
    const repFromCorr = 28 + bestCorr * 54;
    const repFromHarm = secondHarmRatio > 0.15 ? 25 + secondHarmRatio * 62 : repFromCorr;
    echoRepeatPct = Math.round(Math.max(20, Math.min(84, (repFromCorr + repFromHarm) * 0.5)));
    echoLevelPct = Math.round(Math.max(40, Math.min(98, 36 + bestCorr * 66)));
    echoPreDelayMs = Math.round(Math.max(4, Math.min(35, echoDelayMs * 0.045)));
  } else {
    echoLevelPct = Math.round(Math.max(12, Math.min(45, Math.max(0, bestCorr) * 120)));
    echoRepeatPct = Math.round(Math.max(18, Math.min(42, 18 + Math.max(0, bestCorr) * 80)));
    echoPreDelayMs = Math.max(6, Math.min(20, baseMode.echoPreDelayMs || 10));
  }

  // 2) Reverb decay time (RT60) from falling dB envelope segments
  const slopesDbPerSec: number[] = [];
  const onsetPreDelays: number[] = [];
  const noiseFloorDb = Math.max(-72, avgActiveRms - 18);
  let i = 1;
  while (i < sorted.length - 3) {
    const isPeak = sorted[i].rmsDb >= sorted[i - 1].rmsDb && sorted[i].rmsDb > sorted[i + 1].rmsDb && sorted[i].rmsDb > noiseFloorDb + 6;
    if (isPeak) {
      let j = i + 1;
      while (j < sorted.length - 1 && sorted[j + 1].rmsDb <= sorted[j].rmsDb + 1.2 && sorted[j].rmsDb > noiseFloorDb) {
        j++;
      }
      const spanSec = (sorted[j].timeMs - sorted[i].timeMs) / 1000;
      const dropDb = sorted[j].rmsDb - sorted[i].rmsDb;
      if (spanSec >= 0.12 && dropDb <= -4) {
        const slope = dropDb / spanSec; // negative dB/sec
        if (slope <= -6 && slope >= -140) {
          slopesDbPerSec.push(slope);
        }
        // Approximate early reflection shoulder delay (time to drop first 3 dB)
        for (let k = i + 1; k <= j; k++) {
          if (sorted[k].rmsDb <= sorted[i].rmsDb - 3) {
            onsetPreDelays.push(Math.max(6, Math.min(55, sorted[k].timeMs - sorted[i].timeMs)));
            break;
          }
        }
      }
      i = j + 1;
    } else {
      i++;
    }
  }

  let reverbTimeSec = 1.65;
  if (slopesDbPerSec.length > 0) {
    const sortedSlopes = [...slopesDbPerSec].sort((a, b) => a - b);
    const medianSlope = sortedSlopes[Math.floor(sortedSlopes.length / 2)];
    reverbTimeSec = Number(Math.max(0.55, Math.min(5.2, -60 / medianSlope)).toFixed(2));
  } else {
    const crestDb = Math.max(2, Math.min(24, maxPeakDb - avgActiveRms));
    reverbTimeSec = Number(Math.max(0.95, Math.min(3.2, 3.0 - (crestDb - 4) * 0.095)).toFixed(2));
  }

  const reverbPreDelayMs =
    onsetPreDelays.length > 0
      ? Math.round(onsetPreDelays.reduce((s, v) => s + v, 0) / onsetPreDelays.length)
      : Math.round(Math.max(8, Math.min(32, reverbTimeSec * 8.5)));

  const tailCrestDb = Math.max(1, Math.min(26, maxPeakDb - avgActiveRms));
  const reverbLevelPct = Math.round(
    Math.max(16, Math.min(88, 68 - tailCrestDb * 2.1 + (reverbTimeSec - 1.5) * 11)),
  );

  // 3) 15-Band EQ Spectral Profile across active frames
  const avgSpectrumDb = new Array(15).fill(-96);
  const lowVals: number[] = [];
  const highVals: number[] = [];
  for (let b = 0; b < 15; b++) {
    let sumLin = 0;
    let cnt = 0;
    for (const f of activeFrames) {
      const db = Number.isFinite(f.bandDb15[b]) ? f.bandDb15[b] : -96;
      sumLin += Math.pow(10, Math.max(-96, Math.min(0, db)) / 10);
      cnt++;
    }
    avgSpectrumDb[b] =
      cnt > 0 && sumLin > 0 ? Number(Math.max(-96, 10 * Math.log10(sumLin / cnt)).toFixed(1)) : -96;
  }
  for (const f of activeFrames) {
    lowVals.push(f.lowBandDb);
    highVals.push(f.highBandDb);
  }
  const avgLowDb = lowVals.reduce((s, v) => s + v, 0) / Math.max(1, lowVals.length);
  const avgHighDb = highVals.reduce((s, v) => s + v, 0) / Math.max(1, highVals.length);

  // Midrange reference (400, 630, 1000, 1600, 2500 Hz -> indices 6..10)
  const midSlice = avgSpectrumDb.slice(6, 11).sort((a, b) => a - b);
  const midRefDb = midSlice[Math.floor(midSlice.length / 2)] || avgActiveRms;

  const hfRolloffDb = avgHighDb - midRefDb;
  const reverbLpfHz = Math.round(Math.max(8500, Math.min(17500, 15500 + (hfRolloffDb + 4) * 320)) / 100) * 100;
  const reverbDampHz = Math.round(Math.max(4500, Math.min(13000, reverbLpfHz * 0.72)) / 100) * 100;
  const echoLpfHz = Math.round(Math.max(7000, Math.min(15000, reverbLpfHz - 2200)) / 100) * 100;

  const lowExcessDb = avgLowDb - midRefDb;
  const suggestedHpfHz = lowExcessDb > 2 ? 110 : lowExcessDb > -1 ? 95 : 80;
  const reverbHpfHz = suggestedHpfHz;
  const echoHpfHz = Math.min(140, suggestedHpfHz + 10);

  const rawEq = avgSpectrumDb.map((db, idx) => {
    const rel = db - midRefDb;
    const diff = VOCAL_TARGET_REL_DB_15[idx] - rel;
    // Sub-bass (25, 40, 63 Hz): cut rumble cleanly, avoid boosting room boom
    if (idx <= 2) {
      const cut = Math.min(0, diff * 0.55);
      return Math.max(-9, cut);
    }
    return Math.max(-9, Math.min(6, diff * 0.62));
  });

  // Gentle 3-tap smoothing so EQ curve stays musical & natural
  const eq15Gains = rawEq.map((v, idx) => {
    const prev = idx > 0 ? rawEq[idx - 1] : v;
    const next = idx < rawEq.length - 1 ? rawEq[idx + 1] : v;
    const smoothed = v * 0.64 + prev * 0.18 + next * 0.18;
    return Number((Math.round(smoothed * 2) / 2).toFixed(1));
  });

  return {
    captureChId: opts.captureChId,
    targetModeId: opts.targetModeId,
    saveEqChId: opts.saveEqChId,
    durationSec,
    sampleCount: sorted.length,
    peakDb: Number(maxPeakDb.toFixed(1)),
    rmsDb: Number(avgActiveRms.toFixed(1)),
    valid: true,
    echoDetected,
    echoDelayMs,
    echoRepeatPct,
    echoPreDelayMs,
    echoLevelPct,
    echoHpfHz,
    echoLpfHz,
    echoConfidence,
    reverbTimeSec,
    reverbPreDelayMs,
    reverbLevelPct,
    reverbHpfHz,
    reverbLpfHz,
    reverbDampHz,
    eq15Gains,
    avgSpectrumDb,
    suggestedHpfHz,
    capturedAt: nowLabel,
  };
}

export function buildCapturedAutoFxMode(
  baseMode: AutoFxModePreset,
  res: RoomFxCaptureResult,
): AutoFxModePreset {
  const recommendedEngine =
    res.reverbTimeSec >= 2.2
      ? 'XR12 Hall Reverb'
      : res.echoDetected
        ? 'XR12 Modulation Delay'
        : baseMode.recommendedEngine;
  return {
    ...baseMode,
    sub: `Thu phòng CH${String(res.captureChId).padStart(2, '0')} · ${res.capturedAt}`,
    echoPct: res.echoLevelPct,
    reverbPct: res.reverbLevelPct,
    desc: `Đo từ phòng (CH${String(res.captureChId).padStart(2, '0')}): Echo ${res.echoDetected ? `${res.echoDelayMs}ms / ${res.echoRepeatPct}%` : 'nhẹ'} · Reverb ${res.reverbTimeSec.toFixed(2)}s / Pre ${res.reverbPreDelayMs}ms.`,
    echoLevelDirect: `${res.echoLevelPct} % / 100 %`,
    echoDelayMs: res.echoDelayMs,
    echoRepeatPct: res.echoRepeatPct,
    echoPreDelayMs: res.echoPreDelayMs,
    rChDelayPre: `+${Math.round(Math.min(20, Math.max(6, res.echoDelayMs * 0.045)))} % / ${Math.round(Math.min(30, res.echoRepeatPct * 0.35))} %`,
    echoHpfLpf: `${res.echoHpfHz} Hz · ${formatKhzLabel(res.echoLpfHz)}`,
    reverbLevelDirect: `${res.reverbLevelPct} % / 55 %`,
    reverbTimeSec: res.reverbTimeSec,
    reverbPreDelayMs: res.reverbPreDelayMs,
    reverbHpfLpf: `${res.reverbHpfHz} Hz · ${formatKhzLabel(res.reverbLpfHz)}`,
    recommendedEngine,
    p1: Math.round(Math.max(10, Math.min(100, (res.reverbTimeSec / 4.5) * 100))),
    p2: Math.round(Math.max(10, Math.min(100, res.echoRepeatPct))),
    p3: Math.round(Math.max(10, Math.min(100, res.reverbLevelPct))),
    roomCaptured: true,
    capturedAt: res.capturedAt,
  };
}

export function buildRawMicCleanPatch(ch: MixerChannel): Partial<MixerChannel> {
  const sends = Array.isArray(ch.sends) && ch.sends.length >= 8 ? [...ch.sends] : [0, 0, 0, 0, 0, 0, 0, 0];
  sends[0] = 0;
  sends[1] = 0;
  sends[2] = 0;
  sends[3] = 0;
  return {
    hpfOn: false,
    lpfOn: false,
    gateOn: false,
    compOn: false,
    eqOn: false,
    dynEqOn: false,
    deEsserOn: false,
    xtecInsert: false,
    fbeActive: false,
    vocalAssistActive: false,
    fbeNotches: [],
    fxSend: 0,
    sends,
    eqBands: {
      low: { freq: ch.eqBands?.low?.freq ?? 100, gain: 0 },
      lomid: { freq: ch.eqBands?.lomid?.freq ?? 420, gain: 0 },
      himid: { freq: ch.eqBands?.himid?.freq ?? 2500, gain: 0 },
      high: { freq: ch.eqBands?.high?.freq ?? 9500, gain: 0 },
    },
    eq15Gains: Array(15).fill(0),
    heater: {
      ...ch.heater,
      stages: {
        sat: false,
        tone: false,
        eq: false,
        cleaner: false,
        transients: false,
        comp: false,
        clipper: false,
      },
      toneLow: 0,
      toneMid: 0,
      toneHi: 0,
      compPct: 0,
      compOut: 0,
      trIntensity: 0,
      trOutDb: 0,
      deEss: 0,
      limiter: false,
      masterOut: 0,
    },
  };
}

export function isChannelRawMicClean(ch: MixerChannel): boolean {
  const fxSum = Array.isArray(ch.sends)
    ? (ch.sends[0] ?? 0) + (ch.sends[1] ?? 0) + (ch.sends[2] ?? 0) + (ch.sends[3] ?? 0)
    : ch.fxSend;
  const activeNotches = Array.isArray(ch.fbeNotches) && ch.fbeNotches.some((n) => n.active);
  const st = ch.heater?.stages;
  return (
    !ch.hpfOn &&
    !ch.lpfOn &&
    !ch.gateOn &&
    !ch.compOn &&
    !ch.eqOn &&
    !ch.dynEqOn &&
    !ch.deEsserOn &&
    !ch.xtecInsert &&
    !activeNotches &&
    fxSum === 0 &&
    !st?.sat &&
    !st?.tone &&
    !st?.cleaner &&
    !st?.transients &&
    !st?.clipper
  );
}

export function sanitizeLegacyAudioAutosave(
  saved: Partial<FullShowPayload> | null,
): Partial<FullShowPayload> | null {
  if (!saved || typeof saved !== 'object') return null;

  const cleanChannels = Array.isArray(saved.channels)
    ? saved.channels.map((ch) => {
        if (!ch || typeof ch !== 'object') return ch;
        if (ch.kind === 'fx') {
          return {
            ...ch,
            eqOn: false,
            fader: typeof ch.fader === 'number' ? Math.min(ch.fader, 64) : 64,
            heater: ch.heater
              ? {
                  ...ch.heater,
                  stages: {
                    ...ch.heater.stages,
                    sat: false,
                    tone: false,
                    eq: false,
                    cleaner: false,
                    transients: false,
                    comp: false,
                    clipper: false,
                  },
                  trIntensity: 0,
                  deEss: 0,
                  limiter: false,
                }
              : ch.heater,
          };
        }
        if (ch.isMaster || ch.kind === 'master') {
          return {
            ...ch,
            heater: ch.heater
              ? {
                  ...ch.heater,
                  stages: {
                    ...ch.heater.stages,
                    sat: false,
                    tone: false,
                    cleaner: false,
                    transients: false,
                    comp: false,
                    clipper: false,
                  },
                  trIntensity: 0,
                  deEss: 0,
                  masterWidth: 100,
                }
              : ch.heater,
          };
        }
        if (ch.kind === 'input') {
          const cleanSends =
            Array.isArray(ch.sends) && ch.sends.length >= 8
              ? [0, 0, 0, 0, ch.sends[4] ?? 0, ch.sends[5] ?? 0, ch.sends[6] ?? 0, ch.sends[7] ?? 0]
              : [0, 0, 0, 0, 0, 0, 0, 0];
          return {
            ...ch,
            hpfOn: false,
            lpfOn: false,
            gateOn: false,
            compOn: false,
            eqOn: false,
            dynEqOn: false,
            deEsserOn: false,
            xtecInsert: false,
            fbeActive: false,
            vocalAssistActive: false,
            fbeNotches: [],
            fxSend: 0,
            sends: cleanSends,
            eqBands: ch.eqBands
              ? {
                  low: { freq: ch.eqBands.low?.freq ?? 100, gain: 0 },
                  lomid: { freq: ch.eqBands.lomid?.freq ?? 420, gain: 0 },
                  himid: { freq: ch.eqBands.himid?.freq ?? 2500, gain: 0 },
                  high: { freq: ch.eqBands.high?.freq ?? 9500, gain: 0 },
                }
              : ch.eqBands,
            eq15Gains: Array(15).fill(0),
            heater: ch.heater
              ? {
                  ...ch.heater,
                  stages: {
                    ...ch.heater.stages,
                    sat: false,
                    tone: false,
                    eq: false,
                    cleaner: false,
                    transients: false,
                    comp: false,
                    clipper: false,
                  },
                  toneLow: 0,
                  toneMid: 0,
                  toneHi: 0,
                  compPct: 0,
                  trIntensity: 0,
                  deEss: 0,
                  limiter: false,
                }
              : ch.heater,
          };
        }
        return ch;
      })
    : saved.channels;

  let cleanFxRack = saved.fxRackState;
  if (saved.fxRackState?.slots) {
    const slots = { ...saved.fxRackState.slots };
    const neutralizeSlot = (id: FxSlotId, params: Record<string, number>) => {
      const s = slots[id];
      if (!s) return;
      slots[id] = {
        ...s,
        pluginParams: { ...(s.pluginParams || {}), ...params },
      };
    };
    neutralizeSlot(5, { inputGain: 0, threshold: 0, bias: 0, outGain: 0, mix: 0 });
    neutralizeSlot(6, { input: 0, output: 0, mix: 0 });
    neutralizeSlot(7, { harmonics: 0, zeroFill: 0, bigBottom: 0, outGain: 85 });
    neutralizeSlot(8, { center: 0, spread: 100, lmfSpread: 0, outGain: 0 });
    cleanFxRack = { ...saved.fxRackState, slots };
  }

  const cleanDrive = saved.driveRackState
    ? {
        ...saved.driveRackState,
        sub: { ...saved.driveRackState.sub, delayMs: 0 },
        mid: { ...saved.driveRackState.mid, delayMs: 0 },
        high: { ...saved.driveRackState.high, delayMs: 0 },
      }
    : saved.driveRackState;

  const cleanGeq = saved.geqState?.subAlign
    ? {
        ...saved.geqState,
        subAlign: {
          ...saved.geqState.subAlign,
          delayMs: 0,
        },
      }
    : saved.geqState;

  return {
    ...saved,
    channels: cleanChannels,
    fxRackState: cleanFxRack,
    driveRackState: cleanDrive,
    geqState: cleanGeq,
    roomEqActive: false,
    autoDucking: false,
    usbAudioPrefs: saved.usbAudioPrefs
      ? {
          ...saved.usbAudioPrefs,
          splitMode: 'MONO',
          winProfile: 'ULTRA_LOW_LATENCY',
        }
      : saved.usbAudioPrefs,
  };
}

