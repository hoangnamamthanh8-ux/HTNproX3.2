import {
  AutoFxModePreset,
  BankLayerId,
  FxProcMode,
  FxRackState,
  FxRouteMode,
  GeqState,
  HeaterState,
  InOutEdge,
  InOutNodeDef,
  MixerChannel,
  OutputBusTarget,
  ProQBand,
  ScribbleColor,
  StripIconKey,
  XtecState,
} from '../types/mixer';
import { parseAutoFxEchoParams } from '../utils/dspMath';

export const MASTER_CH_ID = 63;
export const FX1_CH_ID = 33;
export const FX2_CH_ID = 34;
export const FX3_CH_ID = 35;
export const FX4_CH_ID = 36;

export const SOF_LABELS = [
  'FX1:HALL',
  'FX2:DLY',
  'FX3:CHR',
  'FX4:PLT',
  'MON 1',
  'MON 2',
  'IEM 1',
  'IEM 2',
];

export const BANK_LAYERS: { id: BankLayerId; label: string }[] = [
  { id: '1-12fx', label: '1-12+FX' },
  { id: '1-8', label: 'CH 1-8' },
  { id: '9-16', label: 'CH 9-16' },
  { id: '17-24', label: 'CH 17-24' },
  { id: '25-32', label: 'CH 25-32' },
  { id: 'FX', label: 'FX RET' },
  { id: 'GRP', label: 'BUS 1-8' },
  { id: 'AUX', label: 'AUX/MON' },
  { id: 'DCA', label: 'DCA 1-8' },
  { id: 'MATRIX', label: 'MATRIX' },
];

export const GEQ_31_FREQS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500,
  16000, 20000,
];

export const LO_FREQS = [20, 30, 60, 100];
export const HI_FREQS = [3000, 4000, 5000, 8000, 10000, 12000, 16000];
export const ATT_SELS = ['5k', '10k', '20k'];

export const HEATER_PRESETS_ORDER = [
  'initial',
  'kickPunch',
  'snareCrack',
  'vocalAir',
  'bassGrowl',
  'acousticShine',
  'flatReset',
] as const;

export const SAT_PREAMPS_ORDER = [
  'PRE 01',
  'PRE 02',
  'PRE 03',
  'PRE 04',
  'PRE 08',
  'TAPE 15',
];

export const SAT_CIRCUITS_ORDER = [
  'Console Brit - LOBE',
  'Tube Triode - WARM',
  'Tape 15ips - IRON',
  'Class-A Transformer',
];

export const COMP_MODELS_ORDER: HeaterState['compModel'][] = [
  'Diode Bridge',
  'VCA Punch',
  'Opto 2A',
  'FET 76',
];

export const TR_MODES_ORDER: HeaterState['trMode'][] = ['Sharp', 'Punch', 'Smooth'];
export const CLEAN_MODES_ORDER: HeaterState['cleanMode'][] = ['General', 'Vocal Silk', 'Harsh Tame'];
export const CLIP_MODES_ORDER: ('Smooth' | 'Hard' | 'Tape')[] = ['Smooth', 'Hard', 'Tape'];

export const STRIP_ICON_META: { key: StripIconKey; label: string }[] = [
  { key: 'auto', label: 'Auto' },
  { key: 'drums', label: 'Drums' },
  { key: 'kick', label: 'Kick' },
  { key: 'snare', label: 'Snare' },
  { key: 'mic', label: 'Vocal' },
  { key: 'guitar', label: 'Guitar' },
  { key: 'bass', label: 'Bass' },
  { key: 'keys', label: 'Keys' },
  { key: 'brass', label: 'Brass' },
  { key: 'violin', label: 'Strings' },
  { key: 'dj', label: 'DJ/Track' },
  { key: 'speaker', label: 'PA/Mon' },
  { key: 'fx', label: 'FX' },
  { key: 'grid', label: 'Matrix' },
];

export const CHANNEL_INPUT_SOURCES = [
  'SYNTH',
  'MIC',
  'PINK',
  'USB IN',
  'USB 1-2',
  'USB 3-4',
  'LPB L',
  'LPB R',
  'ASIO IN',
  'FILE',
] as const;

export const FX_ENGINE_OPTIONS = [
  'XR12 Ultimo / Studio 76',
  'XR12 Hall Reverb',
  'XR12 Plate Reverb',
  'XR12 Modulation Delay',
  'XR12 Tap Delay',
  'XR12 Dimension Chorus',
  'XR12 Vocal Doubler',
] as const;

export const FX_PROC_MODES: { id: FxProcMode; label: string }[] = [
  { id: 'INDEPENDENT', label: 'Độc lập (IND)' },
  { id: 'STEREO', label: 'Stereo' },
  { id: 'DUAL_MONO', label: 'Dual Mono' },
  { id: 'PARALLEL', label: 'Parallel' },
];

export const FX_ROUTE_MODES: { id: FxRouteMode; label: string }[] = [
  { id: 'SEND_RETURN', label: 'Send / Return' },
  { id: 'INSERT_CH', label: 'Insert CH' },
  { id: 'BUS_GROUP', label: 'Bus / Group' },
  { id: 'PARALLEL', label: 'Parallel Mix' },
];

export const OUTPUT_BUS_TARGETS: { id: OutputBusTarget; label: string }[] = [
  { id: 'MAIN_LR', label: 'MAIN L/R' },
  { id: 'MON1', label: 'MON 1' },
  { id: 'MON2', label: 'MON 2' },
  { id: 'IEM1', label: 'IEM 1' },
  { id: 'MTX1', label: 'MATRIX 1' },
];

export const CH_15_EQ_FREQS = [
  25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000,
] as const;

export const CH_15_NODE_COLORS = [
  '#f97316',
  '#fb923c',
  '#facc15',
  '#a3e635',
  '#4ade80',
  '#22c55e',
  '#10b981',
  '#14b8a6',
  '#06b6d4',
  '#38bdf8',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#ef4444',
] as const;

export const AUTO_FX_9_MODES: AutoFxModePreset[] = [
  {
    id: 1,
    name: 'Effect chuẩn',
    sub: 'Chuẩn HN AUDIO PRO',
    accentColor: '#ef4444',
    echoPct: 86,
    reverbPct: 22,
    desc: 'Echo rõ, lặp vừa; reverb nhẹ làm nền. Dùng tốt cho hầu hết phòng karaoke.',
    echoLevelDirect: '100 % / 100 %',
    echoDelayMs: 230,
    echoRepeatPct: 60,
    echoPreDelayMs: 10,
    rChDelayPre: '+10 % / 20 %',
    echoHpfLpf: '80 Hz · 12.0 kHz',
    reverbLevelDirect: '30 % / 50 %',
    reverbTimeSec: 1.5,
    reverbPreDelayMs: 10,
    reverbHpfLpf: '80 Hz · 16.0 kHz',
    recommendedEngine: 'XR12 Modulation Delay',
    p1: 58,
    p2: 60,
    p3: 48,
  },
  {
    id: 2,
    name: 'Effect chuẩn 2',
    sub: 'Từ Mode 1',
    accentColor: '#3b82f6',
    echoPct: 90,
    reverbPct: 28,
    desc: 'Echo dày hơn nhẹ và đuôi Reverb cân bằng cho giọng hát sáng tự nhiên.',
    echoLevelDirect: '100 % / 100 %',
    echoDelayMs: 240,
    echoRepeatPct: 62,
    echoPreDelayMs: 12,
    rChDelayPre: '+12 % / 20 %',
    echoHpfLpf: '90 Hz · 12.5 kHz',
    reverbLevelDirect: '36 % / 50 %',
    reverbTimeSec: 1.75,
    reverbPreDelayMs: 12,
    reverbHpfLpf: '90 Hz · 16.0 kHz',
    recommendedEngine: 'XR12 Modulation Delay',
    p1: 62,
    p2: 64,
    p3: 54,
  },
  {
    id: 3,
    name: 'Echo nhiều – Reverb ít',
    sub: 'Từ Mode 1',
    accentColor: '#f97316',
    echoPct: 94,
    reverbPct: 10,
    desc: 'Ưu tiên tiếng Echo rõ nhịp, Reverb tối giản giúp chống ù trong phòng nhỏ.',
    echoLevelDirect: '100 % / 95 %',
    echoDelayMs: 255,
    echoRepeatPct: 68,
    echoPreDelayMs: 8,
    rChDelayPre: '+15 % / 25 %',
    echoHpfLpf: '100 Hz · 11.5 kHz',
    reverbLevelDirect: '15 % / 40 %',
    reverbTimeSec: 1.15,
    reverbPreDelayMs: 8,
    reverbHpfLpf: '110 Hz · 14.0 kHz',
    recommendedEngine: 'XR12 Tap Delay',
    p1: 68,
    p2: 72,
    p3: 42,
  },
  {
    id: 4,
    name: 'Chỉ Reverb',
    sub: 'Không echo',
    accentColor: '#8b5cf6',
    echoPct: 0,
    reverbPct: 58,
    desc: 'Tắt hoàn toàn Echo, tập trung không gian Reverb Acoustic mộc cho vocal hay.',
    echoLevelDirect: '0 % / 100 %',
    echoDelayMs: 0,
    echoRepeatPct: 0,
    echoPreDelayMs: 0,
    rChDelayPre: '0 % / 0 %',
    echoHpfLpf: 'BYPASS',
    reverbLevelDirect: '72 % / 65 %',
    reverbTimeSec: 2.35,
    reverbPreDelayMs: 22,
    reverbHpfLpf: '95 Hz · 15.0 kHz',
    recommendedEngine: 'XR12 Hall Reverb',
    p1: 72,
    p2: 66,
    p3: 68,
  },
  {
    id: 5,
    name: 'Bolero – Trữ tình',
    sub: 'Từ Mode 1',
    accentColor: '#ec4899',
    echoPct: 88,
    reverbPct: 38,
    desc: 'Echo mềm ngân dài kết hợp Reverb Hall sâu mượt chuyên trị nhạc Bolero.',
    echoLevelDirect: '95 % / 100 %',
    echoDelayMs: 265,
    echoRepeatPct: 64,
    echoPreDelayMs: 14,
    rChDelayPre: '+12 % / 22 %',
    echoHpfLpf: '85 Hz · 10.5 kHz',
    reverbLevelDirect: '48 % / 55 %',
    reverbTimeSec: 2.8,
    reverbPreDelayMs: 24,
    reverbHpfLpf: '85 Hz · 14.5 kHz',
    recommendedEngine: 'XR12 Hall Reverb',
    p1: 74,
    p2: 76,
    p3: 62,
  },
  {
    id: 6,
    name: 'Nhạc trẻ – Pop',
    sub: 'Từ Mode 1',
    accentColor: '#22c55e',
    echoPct: 84,
    reverbPct: 24,
    desc: 'Tiết tấu nhanh gọn, Echo sạch không dính đuôi, giữ độ nét lời hát Pop/Remix.',
    echoLevelDirect: '90 % / 100 %',
    echoDelayMs: 205,
    echoRepeatPct: 54,
    echoPreDelayMs: 8,
    rChDelayPre: '+8 % / 16 %',
    echoHpfLpf: '110 Hz · 13.0 kHz',
    reverbLevelDirect: '32 % / 50 %',
    reverbTimeSec: 1.65,
    reverbPreDelayMs: 14,
    reverbHpfLpf: '110 Hz · 16.0 kHz',
    recommendedEngine: 'XR12 Plate Reverb',
    p1: 54,
    p2: 56,
    p3: 64,
  },
  {
    id: 7,
    name: 'Giọng yếu – Người mới hát',
    sub: 'Từ Mode 1',
    accentColor: '#f59e0b',
    echoPct: 86,
    reverbPct: 18,
    desc: 'Nâng đỡ lực hát bằng Echo dày và lặp nhẹ giúp người hát nhẹ hơi đỡ mệt.',
    echoLevelDirect: '100 % / 100 %',
    echoDelayMs: 225,
    echoRepeatPct: 58,
    echoPreDelayMs: 10,
    rChDelayPre: '+10 % / 18 %',
    echoHpfLpf: '95 Hz · 11.0 kHz',
    reverbLevelDirect: '28 % / 55 %',
    reverbTimeSec: 1.45,
    reverbPreDelayMs: 12,
    reverbHpfLpf: '95 Hz · 15.0 kHz',
    recommendedEngine: 'XR12 Ultimo / Studio 76',
    p1: 66,
    p2: 58,
    p3: 60,
  },
  {
    id: 8,
    name: 'Hội trường – Ngoài trời',
    sub: 'Không gian rộng',
    accentColor: '#64748b',
    echoPct: 26,
    reverbPct: 38,
    desc: 'Giảm echo tránh dội âm ngoài trời, mở rộng không gian sân khấu lớn.',
    echoLevelDirect: '45 % / 100 %',
    echoDelayMs: 180,
    echoRepeatPct: 35,
    echoPreDelayMs: 18,
    rChDelayPre: '+6 % / 12 %',
    echoHpfLpf: '120 Hz · 10.0 kHz',
    reverbLevelDirect: '55 % / 60 %',
    reverbTimeSec: 3.1,
    reverbPreDelayMs: 28,
    reverbHpfLpf: '120 Hz · 14.0 kHz',
    recommendedEngine: 'XR12 Hall Reverb',
    p1: 78,
    p2: 52,
    p3: 70,
  },
  {
    id: 9,
    name: 'Chorus giả lập (Double giọng)',
    sub: 'Từ Mode 1',
    accentColor: '#0ea5e9',
    echoPct: 78,
    reverbPct: 14,
    desc: 'Tạo hiệu ứng bè đôi Stereo rộng dày cho giọng chính và điệp khúc.',
    echoLevelDirect: '88 % / 100 %',
    echoDelayMs: 165,
    echoRepeatPct: 48,
    echoPreDelayMs: 6,
    rChDelayPre: '+14 % / 24 %',
    echoHpfLpf: '100 Hz · 13.5 kHz',
    reverbLevelDirect: '22 % / 50 %',
    reverbTimeSec: 1.35,
    reverbPreDelayMs: 10,
    reverbHpfLpf: '100 Hz · 16.0 kHz',
    recommendedEngine: 'XR12 Dimension Chorus',
    p1: 64,
    p2: 68,
    p3: 72,
  },
];

export const BASE_INPUT_PRESETS: {
  code: string;
  name: string;
  group: string;
  color: ScribbleColor;
  fader: number;
  gain: number;
  hpfFreq: number;
  fxSend: number;
  inputSource?: string;
}[] = [
  { code: 'CH01', name: 'KICK', group: 'drums', color: 'blue', fader: 83, gain: 14, hpfFreq: 35, fxSend: 10 },
  { code: 'CH02', name: 'SNR', group: 'drums', color: 'blue', fader: 79, gain: 12, hpfFreq: 95, fxSend: 35 },
  { code: 'CH03', name: 'HH', group: 'drums', color: 'blue', fader: 72, gain: 8, hpfFreq: 220, fxSend: 25 },
  { code: 'CH04', name: 'TOM/OH', group: 'drums', color: 'blue', fader: 75, gain: 10, hpfFreq: 75, fxSend: 20 },
  { code: 'CH05', name: 'BASS', group: 'music', color: 'cyan', fader: 81, gain: 12, hpfFreq: 30, fxSend: 8 },
  { code: 'CH06', name: 'E.GTR', group: 'music', color: 'cyan', fader: 75, gain: 9, hpfFreq: 85, fxSend: 30 },
  { code: 'CH07', name: 'KB', group: 'music', color: 'cyan', fader: 76, gain: 8, hpfFreq: 60, fxSend: 35 },
  { code: 'CH08', name: 'LEAD', group: 'vocals', color: 'amber', fader: 85, gain: 16, hpfFreq: 100, fxSend: 42 },
  { code: 'CH09', name: 'BGV1', group: 'vocals', color: 'amber', fader: 74, gain: 12, hpfFreq: 110, fxSend: 40 },
  { code: 'CH10', name: 'BGV2', group: 'vocals', color: 'amber', fader: 73, gain: 12, hpfFreq: 110, fxSend: 40 },
  { code: 'CH11', name: 'LPB L', group: 'music', color: 'cyan', fader: 74, gain: 8, hpfFreq: 40, fxSend: 15, inputSource: 'LPB L' },
  { code: 'CH12', name: 'LPB R', group: 'music', color: 'cyan', fader: 74, gain: 8, hpfFreq: 40, fxSend: 15, inputSource: 'LPB R' },
  { code: 'CH13', name: 'MC', group: 'vocals', color: 'amber', fader: 78, gain: 14, hpfFreq: 115, fxSend: 28 },
  { code: 'CH14', name: 'SAX', group: 'music', color: 'cyan', fader: 74, gain: 10, hpfFreq: 95, fxSend: 30 },
  { code: 'CH15', name: 'PERC L', group: 'drums', color: 'blue', fader: 72, gain: 8, hpfFreq: 120, fxSend: 25 },
  { code: 'CH16', name: 'PERC R', group: 'drums', color: 'blue', fader: 72, gain: 8, hpfFreq: 120, fxSend: 25 },
];

export function createDefaultChannelHeater(group: string, id: number): HeaterState {
  const isVoc = group === 'vocals' || (id >= 8 && id <= 10);
  return {
    mode: 'natural',
    stages: {
      sat: true,
      tone: true,
      eq: true,
      cleaner: true,
      transients: true,
      comp: true,
      clipper: false,
    },
    toneLow: 0,
    toneMid: 0,
    toneHi: 0,
    toneLowFreq: 100,
    toneMidFreq: 420,
    toneHiFreq: 16000,
    compPct: isVoc ? 40 : 34,
    compModel: isVoc ? 'Opto 2A' : 'Diode Bridge',
    compAtk: isVoc ? 10 : 13,
    compRel: 151,
    compMix: 100,
    compOut: 2.0,
    scFltr: false,
    limiter: false,
    satPreamp: 'PRE 04',
    satDrive: isVoc ? 8.0 : 9.6,
    satMix: 60,
    satCircuit: 'Console Brit - LOBE',
    masterWidth: 100,
    masterChan: 'LR',
    masterOut: -1.5,
    trIntensity: 75,
    trMode: 'Sharp',
    trAtk: 18,
    trSustain: 258,
    gateHold: 50,
    deEss: isVoc ? 2.1 : 1.68,
    cleanQ: 0.68,
    cleanMode: 'General',
    adaptive: true,
    clipThr: -11,
    clipOut: 0,
    inputTrimDb: 0,
    cleanerThrDb: 2.6,
    trFocusHz: 1800,
    trOutDb: 0,
    clipMode: 'Smooth',
    masterMixPct: 100,
    monoizer: false,
    autoView: true,
    amountPct: 100,
  };
}

export function createInitialChannels(): MixerChannel[] {
  const raw: Partial<MixerChannel>[] = [];

  for (let i = 1; i <= 32; i++) {
    const p = BASE_INPUT_PRESETS[i - 1] || {
      code: `CH${String(i).padStart(2, '0')}`,
      name: i <= 24 ? `MIC ${i}` : `STAGE${i}`,
      group: i <= 24 ? 'bank3' : 'bank4',
      color: (i <= 24 ? 'green' : 'purple') as ScribbleColor,
      fader: 75,
      gain: 10,
      hpfFreq: 85,
      fxSend: 20,
    };
    raw.push({
      id: i,
      kind: 'input',
      ...p,
      dcaIdx: i <= 4 ? 0 : i >= 8 && i <= 10 ? 1 : i === 11 || i === 12 ? 2 : 3,
    });
  }

  [
    { id: 33, kind: 'fx' as const, code: 'FX1', name: 'HALL REV', group: 'fx', color: 'purple' as const, fader: 76, gain: 0, hpfFreq: 140, fxSend: 0 },
    { id: 34, kind: 'fx' as const, code: 'FX2', name: 'TAP DLY', group: 'fx', color: 'purple' as const, fader: 72, gain: 0, hpfFreq: 180, fxSend: 0 },
    { id: 35, kind: 'fx' as const, code: 'FX3', name: 'CHORUS', group: 'fx', color: 'purple' as const, fader: 70, gain: 0, hpfFreq: 120, fxSend: 0 },
    { id: 36, kind: 'fx' as const, code: 'FX4', name: 'PLATE', group: 'fx', color: 'purple' as const, fader: 72, gain: 0, hpfFreq: 150, fxSend: 0 },
  ].forEach((c) => raw.push(c));

  for (let i = 1; i <= 8; i++) {
    raw.push({
      id: 36 + i,
      kind: 'grp',
      code: `BUS${i}`,
      name: `GRP ${i}`,
      group: 'grp',
      color: 'cyan',
      fader: 78,
      gain: 0,
      hpfFreq: 20,
      fxSend: 0,
    });
  }

  ['MON1', 'MON2', 'IEM1', 'IEM2', 'AUX5', 'AUX6'].forEach((nm, idx) => {
    raw.push({
      id: 45 + idx,
      kind: 'aux',
      code: `AUX${idx + 1}`,
      name: nm,
      group: 'aux',
      color: 'green',
      fader: 76,
      gain: 0,
      hpfFreq: 20,
      fxSend: 0,
    });
  });

  for (let i = 1; i <= 8; i++) {
    raw.push({
      id: 50 + i,
      kind: 'dca',
      code: `DCA${i}`,
      name: `DCA ${i}`,
      group: 'dca',
      color: 'amber',
      fader: 82,
      gain: 0,
      hpfFreq: 20,
      fxSend: 0,
    });
  }

  for (let i = 1; i <= 4; i++) {
    raw.push({
      id: 58 + i,
      kind: 'mtx',
      code: `MTX${i}`,
      name: `MATRIX${i}`,
      group: 'mtx',
      color: 'blue',
      fader: 78,
      gain: 0,
      hpfFreq: 20,
      fxSend: 0,
    });
  }

  raw.push({
    id: MASTER_CH_ID,
    kind: 'master',
    code: 'MAIN',
    name: 'MASTER',
    group: 'master',
    color: 'red',
    fader: 82,
    gain: 0,
    hpfFreq: 20,
    fxSend: 0,
    isMaster: true,
  });

  return raw.map((item) => {
    const id = item.id!;
    const kind = item.kind!;
    const group = item.group!;
    const fxSend = item.fxSend ?? 20;
    const isLinkedPair = id === 11 || id === 12;
    return {
      id,
      kind,
      code: item.code!,
      name: item.name!,
      group,
      color: item.color!,
      customColor: null,
      icon: null,
      fader: item.fader ?? 76,
      gain: item.gain ?? 0,
      hpfOn: kind === 'input',
      hpfFreq: item.hpfFreq ?? 85,
      lpfOn: false,
      lpfFreq: 16500,
      gateOn: kind === 'input',
      gateThr: -55,
      compOn: true,
      compThr: -18,
      eqOn: true,
      eqModel: 'WING',
      eqBands: {
        low: { freq: 100, gain: 1.5 },
        lomid: { freq: 420, gain: -1.0 },
        himid: { freq: 2500, gain: 2.0 },
        high: { freq: 9500, gain: 2.0 },
      },
      eq15Gains: new Array(15).fill(0),
      mute: false,
      solo: false,
      linked: isLinkedPair,
      phantom48v: id <= 16,
      phase: false,
      pan: id === 11 ? -100 : id === 12 ? 100 : 0,
      xtecInsert: id === 1 || id === 5 || id === 8,
      fxSend,
      sends: [fxSend, Math.round(fxSend * 0.7), 15, 10, 45, 45, 50, 50],
      inputSource: item.inputSource || (id <= 10 ? 'SYNTH' : 'USB IN'),
      grpIdx: group === 'drums' ? 0 : group === 'music' ? 1 : group === 'vocals' ? 2 : 3,
      dcaIdx: item.dcaIdx ?? 3,
      fbeNotches: [],
      heater: createDefaultChannelHeater(group, id),
      isMaster: item.isMaster,
      meter: 0,
      grMeter: 0,
      gateClosed: false,
    };
  });
}

export function createInitialGeqState(): GeqState {
  return {
    active: true,
    rtaTap: 'post',
    abSlot: 'A',
    targetId: MASTER_CH_ID,
    selectedBand: 14,
    peakHold: true,
    freeze: false,
    hpfOn: false,
    hpfFreq: 30,
    lpfOn: false,
    lpfFreq: 18500,
    bandsA: [
      0, 0, 0, 0, 0.5, 1.5, 0.5, 0, 0, 0, 0, -2.0, -1.5, -0.5, 0, 0, 0, 0, 0,
      0, 0.5, 1.0, 0.5, 0, 0, 0, 0.5, 2.0, 1.5, 1.0, 0,
    ],
    bandsB: new Array(31).fill(0),
    subAlign: { delayMs: 1.2, lpfHz: 95, polInvert: false, corrPct: 86 },
  };
}

export function createInitialXtecState(): XtecState {
  return {
    activeSide: 'A',
    active: true,
    transformer: true,
    A: {
      gain: 0.0,
      loBoost: 4.5,
      loAtt: 3.3,
      hiBoost: 5.0,
      hiAtt: 1.5,
      attSel: 1,
      loFreqIdx: 1,
      hiBw: 5.0,
      hiFreqIdx: 3,
    },
    B: {
      gain: 1.0,
      loBoost: 3.5,
      loAtt: 2.0,
      hiBoost: 4.0,
      hiAtt: 1.0,
      attSel: 1,
      loFreqIdx: 2,
      hiBw: 4.5,
      hiFreqIdx: 4,
    },
  };
}

export function createInitialFxRackState(): FxRackState {
  return {
    activeSlot: 5,
    slots: {
      1: {
        power: true,
        engine: 'XR12 Ultimo / Studio 76',
        route: 'Insert CH 03/04',
        procMode: 'INDEPENDENT',
        routeMode: 'INSERT_CH',
        presetModeId: 7,
        ratio: 'ALL',
        p1: 62,
        p2: 48,
        p3: 55,
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[6]),
        title: 'STUDIO 76 LIMITER • XR12 DYNAMICS ENGINE',
        sub: 'FET Limiter 1176 cổ điển siêu nhanh cho Vocal & Drum Bus',
      },
      2: {
        power: true,
        engine: 'XR12 Hall Reverb',
        route: 'Send/Return FX2',
        procMode: 'INDEPENDENT',
        routeMode: 'SEND_RETURN',
        presetModeId: 4,
        ratio: '4:1',
        p1: 68,
        p2: 52,
        p3: 64,
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[3]),
        title: 'XR12 HALL REVERB • STUDIO ACOUSTIC',
        sub: 'Không gian hội trường rộng sâu mượt cho Lead Vocal & Ballad',
      },
      3: {
        power: true,
        engine: 'XR12 Modulation Delay',
        route: 'Send/Return FX3',
        procMode: 'INDEPENDENT',
        routeMode: 'SEND_RETURN',
        presetModeId: 1,
        ratio: '8:1',
        p1: 58,
        p2: 60,
        p3: 48,
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[0]),
        title: 'XR12 MODULATION DELAY • TAP ECHO',
        sub: 'Echo Stereo đồng bộ BPM (1/8 Dotted & Ping-Pong)',
      },
      4: {
        power: true,
        engine: 'XR12 Dimension Chorus',
        route: 'Send/Return FX4',
        procMode: 'INDEPENDENT',
        routeMode: 'SEND_RETURN',
        presetModeId: 9,
        ratio: '4:1',
        p1: 64,
        p2: 68,
        p3: 72,
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[8]),
        title: 'XR12 DIMENSION CHORUS • WIDENER',
        sub: 'Tăng chiều rộng Stereo cho Guitar, Keyboard & Backing Vocal',
      },
    },
    vocalPreset: 'pop',
    vocalStages: [
      { id: 1, name: 'HPF & Noise Gate', detail: 'Cut <95Hz / Gate -55dB', on: true, tag: 'CLEAN' },
      { id: 2, name: 'De-Esser Pro', detail: 'Tame 6.2kHz Sibilance', on: true, tag: 'DYN' },
      { id: 3, name: 'Subtractive PEQ', detail: '-3.0dB @ 320Hz Mud', on: true, tag: 'EQ' },
      { id: 4, name: 'Opto Comp 2A', detail: 'Smooth -3dB Levelling', on: true, tag: 'COMP' },
      { id: 5, name: 'FET 76 Limiter', detail: 'Fast Peak Punch 4:1', on: true, tag: 'FX1' },
      { id: 6, name: 'Dual Xtec EQ1', detail: 'Silk Air +12kHz Boost', on: true, tag: 'XTEC' },
      { id: 7, name: 'Tube Saturation', detail: '+9.6dB Warm Harmonics', on: true, tag: 'WARM' },
      { id: 8, name: 'Dynamic Resonance', detail: 'Auto 2.4kHz Control', on: true, tag: 'FBE' },
      { id: 9, name: 'Studio Hall Reverb', detail: '2.2s Decay Pre-Dly 28ms', on: true, tag: 'FX2' },
      { id: 10, name: 'Tempo Tap Delay', detail: 'Stereo 1/4 + Ducking', on: true, tag: 'FX3' },
      { id: 11, name: 'Master Bus Limiter', detail: 'True Peak -1.0 dBTP', on: true, tag: 'OUT' },
    ],
  };
}

export function createInitialProQBands(): ProQBand[] {
  return [
    { type: 'hpf', freq: 38, gain: -7.5, q: 1.4, color: '#eab308', fill: 'rgba(234, 179, 8, 0.14)', halo: false },
    { type: 'bell', freq: 96, gain: 4.5, q: 3.4, color: '#ef4444', fill: 'rgba(239, 68, 68, 0.24)', halo: false },
    { type: 'bell', freq: 168, gain: -12.0, q: 5.5, color: '#38bdf8', fill: 'rgba(56, 189, 248, 0.26)', halo: true },
    { type: 'bell', freq: 495, gain: 8.6, q: 1.15, color: '#d946ef', fill: 'rgba(192, 38, 211, 0.36)', halo: true, dyn: -2.2 },
    { type: 'bell', freq: 1380, gain: -6.2, q: 1.5, color: '#8b5cf6', fill: 'rgba(99, 102, 241, 0.38)', halo: true, dyn: -1.8 },
    { type: 'shelf', freq: 4400, gain: 2.8, q: 0.9, color: '#10b981', fill: 'rgba(16, 185, 129, 0.28)', halo: false },
  ];
}

export const INOUT_NODES: {
  inputs: InOutNodeDef[];
  stage1: InOutNodeDef[];
  stage2: InOutNodeDef[];
  stage3: InOutNodeDef[];
  stage4: InOutNodeDef[];
  outputs: InOutNodeDef[];
} = {
  inputs: [
    ...Array.from({ length: 18 }, (_, i) => ({ id: `in-${i + 1}`, label: `${i + 1}: In ${i + 1}`, type: 'in' as const })),
    { id: 'pb-l', label: 'Playback L', type: 'in' },
    { id: 'pb-r', label: 'Playback R', type: 'in' },
  ],
  stage1: [
    { id: 'r2', rack: 'Rack 2', name: 'kick out' },
    { id: 'r3', rack: 'Rack 3', name: 'snare top' },
    { id: 'r4', rack: 'Rack 4', name: 'snare bottom' },
    { id: 'r5', rack: 'Rack 5', name: 'floor tom' },
    { id: 'r6', rack: 'Rack 6', name: 'rack tom 12' },
    { id: 'r7', rack: 'Rack 7', name: 'rack tom 10' },
    { id: 'r8', rack: 'Rack 8', name: 'oh L' },
    { id: 'r9', rack: 'Rack 9', name: 'oh R' },
    { id: 'r1', rack: 'Rack 1', name: 'kick in' },
    { id: 'sp-1', spacer: true },
    { id: 'r10', rack: 'Rack 10', name: 'bass' },
    { id: 'r11', rack: 'Rack 11', name: 'guitar 1' },
    { id: 'r12', rack: 'Rack 12', name: 'guitar 2' },
    { id: 'sp-2', spacer: true },
    { id: 'r13', rack: 'Rack 13', name: 'vocal 1 dry' },
    { id: 'r25', rack: 'Rack 25', name: 'vocal 1 wet' },
    { id: 'r14', rack: 'Rack 14', name: 'vocal 2' },
    { id: 'r15', rack: 'Rack 15', name: 'vocal 3' },
    { id: 'r21', rack: 'Rack 21', name: 'PLAYBACK', st: true },
  ],
  stage2: [
    { id: 'r16', rack: 'Rack 16', name: 'DRUMS', st: true, topPct: 24 },
    { id: 'r17', rack: 'Rack 17', name: 'INST', st: true, topPct: 50 },
    { id: 'r18', rack: 'Rack 18', name: 'VOCALS', st: true, topPct: 73 },
  ],
  stage3: [
    { id: 'r19', rack: 'Rack 19', name: 'DRUMS+INST', st: true, topPct: 37 },
    { id: 'r22', rack: 'Rack 22', name: 'MONITOR1', topPct: 78 },
    { id: 'r23', rack: 'Rack 23', name: 'MONITOR2', topPct: 84 },
    { id: 'r24', rack: 'Rack 24', name: 'MONITOR3', topPct: 90 },
  ],
  stage4: [
    { id: 'r20', rack: 'Rack 20', name: 'MIX', st: true, topPct: 12 },
    { id: 'r26', rack: 'Rack 26', name: 'IEM', st: true, topPct: 50 },
  ],
  outputs: Array.from({ length: 18 }, (_, i) => ({
    id: `out-${i + 1}`,
    label: `${i + 1}: Out ${i + 1}`,
    type: 'out' as const,
  })),
};

export const INOUT_EDGES: InOutEdge[] = [
  ['in-1', 'r2'], ['in-2', 'r3'], ['in-3', 'r4'], ['in-4', 'r5'], ['in-5', 'r6'],
  ['in-6', 'r7'], ['in-7', 'r8'], ['in-8', 'r9'], ['in-9', 'r1'],
  ['in-10', 'r11'], ['in-11', 'r12'], ['in-12', 'r10'],
  ['in-13', 'r13'], ['in-13', 'r25'], ['in-14', 'r14'], ['in-15', 'r15'],
  ['pb-l', 'r21', 'L'], ['pb-r', 'r21', 'R'],
  ['r1', 'r10', 'Sidechain', true],
  ['r2', 'r16'], ['r3', 'r16'], ['r4', 'r16'], ['r5', 'r16'], ['r6', 'r16'], ['r7', 'r16'],
  ['r8', 'r16', 'L100'], ['r9', 'r16', 'R100'], ['r1', 'r16'],
  ['r10', 'r17'], ['r11', 'r17'], ['r12', 'r17'],
  ['r13', 'r18'], ['r25', 'r18'], ['r14', 'r18'], ['r15', 'r18'],
  ['r21', 'r22'], ['r21', 'r23'], ['r21', 'r24'], ['r21', 'r26'],
  ['r16', 'r19'], ['r17', 'r19'], ['r17', 'r22'], ['r17', 'r23'], ['r17', 'r24'],
  ['r18', 'r19', 'Sidechain', true],
  ['r18', 'r22', 'L100'], ['r18', 'r23', 'R100'], ['r18', 'r24'],
  ['r18', 'r20'], ['r18', 'r26'],
  ['r19', 'r20'], ['r19', 'r26'],
  ['r22', 'out-3'], ['r23', 'out-4'], ['r24', 'out-5'],
  ['r20', 'out-1', 'L'], ['r20', 'out-2', 'R'],
  ['r26', 'out-15', 'L'], ['r26', 'out-16', 'R'],
];
