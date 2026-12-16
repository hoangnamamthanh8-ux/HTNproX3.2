import {
  AutoFxModePreset,
  BankLayerId,
  ChannelStripPresetId,
  EchoParams,
  EqBandKey,
  EqBandParam,
  EqModel,
  FbeNotch,
  FxRouteMode,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ProQBand,
  SceneRecallScope,
  ScribbleColor,
  StripIconKey,
  VocalStage,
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

export function scoreAudioInputDevice(
  dev: { label?: string; deviceId?: string },
  platform: { isMac?: boolean; isWin?: boolean } = {},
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
      usbVidPid,
      driverKind: 'AUDIO' as const,
      shortLabel: 'Microphone / Audio Input',
    };
  }
  const macLoopKeywords = ['blackhole', 'loopback', 'soundflower', 'existential', 'groundcontrol', 'jack', 'aggregate', 'multi-output'];
  const winAsioKeywords = [
    'asio',
    'asio4all',
    'flexasio',
    'voicemeeter',
    'vb-audio',
    'vb-cable',
    'cable output',
    'virtual audio',
    'stereo mix',
    'what u hear',
    'wasapi',
    'wdm',
    'steinberg',
    'focusrite',
    'scarlett',
    'behringer',
    'x-usb',
    'umc',
    'motu',
    'presonus',
    'rme',
    'audient',
    'evo',
    'solid state logic',
    'universal audio',
    'apollo',
    'volt',
    'tascam',
    'allen & heath',
    'soundcraft',
    'midas',
    'mackie',
    'arturia',
    'minifuse',
    'native instruments',
    'komplete',
    'yamaha',
    'ag03',
    'ag06',
  ];
  const usbKeywords = [
    'usb',
    'scarlett',
    'focusrite',
    'behringer',
    'x-usb',
    'x32',
    'xr12',
    'xr18',
    'umc',
    'yamaha',
    'steinberg',
    'audient',
    'evo',
    'motu',
    'presonus',
    'roland',
    'm-audio',
    'tascam',
    'mackie',
    'midas',
    'soundcraft',
    'allen & heath',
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
    'digital audio interface',
    'analogue',
    'analog 1',
    'spdif',
    's/pdif',
    'adat',
    'podcast',
    'condenser',
    'shure',
    'rode',
    'blue yeti',
    'hyperx',
    'fifine',
    'maono',
    'creative',
    'sound blaster',
    'zoom',
    'asio',
    'blackhole',
    'loopback',
    'voicemeeter',
    'vb-cable',
  ];
  const builtInKeywords = ['built-in', 'internal', 'macbook', 'imac', 'realtek', 'high definition audio', 'array', 'conexant', 'idt high definition'];
  const bluetoothKeywords = ['bluetooth', 'hands-free', 'ag audio', 'bthhfenum', 'airpods'];
  const isBuiltIn = builtInKeywords.some((k) => lbl.includes(k));
  const isBluetooth = bluetoothKeywords.some((k) => lbl.includes(k));
  const isDefaultAlias = id === 'default' || id === 'communications';
  const isMacLoopback = macLoopKeywords.some((k) => lbl.includes(k));
  const isWinAsio = winAsioKeywords.some((k) => lbl.includes(k));
  const isUsbOrInterface = usbKeywords.some((k) => lbl.includes(k)) || Boolean(usbVidPid);
  let score = 10;
  if (isUsbOrInterface) score += 50;
  if (usbVidPid && !isBuiltIn && !isBluetooth) score += 10;
  if (platform.isMac && isMacLoopback) score += 40;
  if (platform.isWin && isWinAsio) score += 40;
  if (!isBuiltIn && !isDefaultAlias && !isBluetooth) score += 15;
  if (isBuiltIn) score -= 20;
  if (isBluetooth) score -= 35;
  if (isDefaultAlias) score -= 25;
  const cleanName = (dev.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim();
  const driverKind = isMacLoopback
    ? ('MAC_LPB' as const)
    : isWinAsio
      ? ('WIN_ASIO' as const)
      : isUsbOrInterface
        ? ('USB' as const)
        : ('MIC' as const);
  return {
    score,
    isUsbOrInterface,
    isMacLoopback,
    isWinAsio,
    isBuiltIn,
    isBluetooth,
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

export function formatFxRouteBadge(slotId: 1 | 2 | 3 | 4, routeMode: FxRouteMode): string {
  if (routeMode === 'INSERT_CH') return `Insert FX${slotId}`;
  if (routeMode === 'BUS_GROUP') return `Bus FX${slotId}`;
  if (routeMode === 'PARALLEL') return `Parallel FX${slotId}`;
  return `Send/Return FX${slotId}`;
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
    modDepthPct: 25,
  };
  const num = (v: number | undefined, d: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v!)) : d;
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

export function computeLogRtaSpectrum(
  freqDbData: Float32Array,
  sampleRate: number,
  fftSize: number,
  barCount: number,
  minHz = 20,
  maxHz = 20000,
  minDb = -88,
  maxDb = -6,
): number[] {
  const out = new Array<number>(barCount).fill(0);
  if (!freqDbData || freqDbData.length === 0 || barCount <= 0 || sampleRate <= 0 || fftSize <= 0) {
    return out;
  }
  const nyquist = sampleRate / 2;
  const binHz = sampleRate / fftSize;
  const maxIdx = freqDbData.length - 1;
  const dbSpan = Math.max(12, maxDb - minDb);

  for (let i = 0; i < barCount; i++) {
    const fLow = minHz * Math.pow(maxHz / minHz, i / barCount);
    const fHigh = minHz * Math.pow(maxHz / minHz, (i + 1) / barCount);
    const fCenter = Math.sqrt(fLow * fHigh);
    if (fCenter >= nyquist) {
      out[i] = 0;
      continue;
    }

    const binStart = Math.floor(fLow / binHz);
    const binEnd = Math.min(maxIdx, Math.ceil(fHigh / binHz));

    let bandDb = minDb;
    if (binEnd <= binStart) {
      const exactBin = Math.max(0, Math.min(maxIdx, fCenter / binHz));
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
      for (let b = Math.max(1, binStart); b <= binEnd; b++) {
        const v = freqDbData[b];
        if (!Number.isFinite(v)) continue;
        const p = Math.pow(10, Math.max(-110, v) / 10);
        sumLin += p;
        if (p > maxLin) maxLin = p;
        cnt++;
      }
      if (cnt > 0) {
        const avgLin = (sumLin / cnt) * 0.55 + maxLin * 0.45;
        bandDb = avgLin > 0 ? 10 * Math.log10(avgLin) : minDb;
      }
    }

    out[i] = Math.max(0, Math.min(1, (bandDb - minDb) / dbSpan));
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






