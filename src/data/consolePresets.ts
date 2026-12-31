import {
  AutoFxModePreset,
  BankLayerId,
  DriveRackState,
  DriveWayId,
  FxProcMode,
  FxRackState,
  FxRouteMode,
  GeqState,
  HeaterState,
  InOutEdge,
  InOutNodeDef,
  LcdThemeId,
  LcdThemePreset,
  AppThemeId,
  AppThemePreset,
  MatrixBusId,
  MatrixCrosspoint,
  MatrixMr32State,
  MatrixOutputBus,
  MixerChannel,
  OutputBusTarget,
  ProQBand,
  ScribbleColor,
  StripIconKey,
  X32PluginDef,
  XtecState,
} from '../types/mixer';
import { parseAutoFxEchoParams } from '../utils/dspMath';

const APP_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
    ? import.meta.env.BASE_URL
    : './';
export const APP_LOGO_URL = `${APP_BASE_URL}assets/aistudio/htnpro_logo_text_cutout_45f3f0f1.png`;
export const MASTER_CH_ID = 63;
export const FX1_CH_ID = 33;
export const FX2_CH_ID = 34;
export const FX3_CH_ID = 35;
export const FX4_CH_ID = 36;

export const SOF_LABELS = [
  'FX1:V.REV',
  'FX2:HALL',
  'FX3:DLY',
  'FX4:CHR',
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

export const STRIP_ICON_4D_META: { key: StripIconKey; label: string; group: 'inst' | 'spk' }[] = [
  { key: 'kick', label: 'Trống kick', group: 'inst' },
  { key: 'snare', label: 'Snare', group: 'inst' },
  { key: 'hihat', label: 'Hi-hat', group: 'inst' },
  { key: 'tom', label: 'Tom', group: 'inst' },
  { key: 'cymbal', label: 'Cymbal', group: 'inst' },
  { key: 'bass', label: 'Bass guitar', group: 'inst' },
  { key: 'eguitar', label: 'Guitar điện', group: 'inst' },
  { key: 'aguitar', label: 'Guitar acoustic', group: 'inst' },
  { key: 'keys', label: 'Keyboard / Piano', group: 'inst' },
  { key: 'synth', label: 'Synth', group: 'inst' },
  { key: 'mic', label: 'Mic vocal', group: 'inst' },
  { key: 'headmic', label: 'Mic headset', group: 'inst' },
  { key: 'sax', label: 'Kèn sax', group: 'inst' },
  { key: 'trumpet', label: 'Trumpet', group: 'inst' },
  { key: 'violin', label: 'Violin', group: 'inst' },
  { key: 'tranh', label: 'Đàn tranh', group: 'inst' },
  { key: 'dj', label: 'DJ', group: 'inst' },
  { key: 'playback', label: 'Nhạc nền / Playback', group: 'inst' },
  { key: 'full', label: 'Loa full-range', group: 'spk' },
  { key: 'sub', label: 'Loa sub', group: 'spk' },
  { key: 'monitor', label: 'Monitor sân khấu', group: 'spk' },
  { key: 'linearray', label: 'Line array', group: 'spk' },
  { key: 'column', label: 'Loa cột', group: 'spk' },
  { key: 'iem', label: 'Tai nghe IEM', group: 'spk' },
  { key: 'phones', label: 'Tai nghe chụp', group: 'spk' },
  { key: 'amp', label: 'Ampli', group: 'spk' },
];

export const CHANNEL_INPUT_SOURCES = [
  'MIC',
  'XLR IN',
  'USB IN',
  'USB 1-2',
  'USB 3-4',
  'LINE IN',
  'Bluetooth',
  'Dante',
  'Playback',
  'FILE',
] as const;

export const X32_PLUGIN_CATALOG: X32PluginDef[] = [
  {
    id: 'x32_vintage_reverb',
    name: 'X32 Vintage Reverb',
    hardwareModel: 'EMT 250 Vintage Digital',
    category: 'REVERB',
    faceplateTheme: 'emerald-rev',
    summary: 'Huyền thoại EMT 250 âm sắc ấm dày, đuôi reverb mượt sang trọng cho Vocal Ballad & Bolero.',
    isInsertPreferred: false,
    params: [
      { key: 'decay', label: 'DECAY TIME', shortLabel: 'DECAY', min: 0.4, max: 8.0, step: 0.1, unit: 's', defaultVal: 2.4, accent: 'green' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 150, step: 1, unit: 'ms', defaultVal: 26, accent: 'cyan' },
      { key: 'loCut', label: 'LOW CUT', shortLabel: 'LO CUT', min: 20, max: 500, step: 5, unit: 'Hz', defaultVal: 95, accent: 'amber' },
      { key: 'hiCut', label: 'HIGH CUT', shortLabel: 'HI CUT', min: 1500, max: 18000, step: 100, unit: 'Hz', defaultVal: 9800, accent: 'cyan' },
      { key: 'earlyLate', label: 'ER / TAIL', shortLabel: 'ER BAL', min: 0, max: 100, step: 1, unit: '%', defaultVal: 55, accent: 'purple' },
      { key: 'modDepth', label: 'CHORUS MOD', shortLabel: 'MOD', min: 0, max: 100, step: 1, unit: '%', defaultVal: 32, accent: 'green' },
    ],
  },
  {
    id: 'x32_hall_reverb',
    name: 'X32 Hall Reverb',
    hardwareModel: 'Lexicon 480L Concert Hall',
    category: 'REVERB',
    faceplateTheme: 'emerald-rev',
    summary: 'Không gian thính phòng rộng mở, độ sâu tự nhiên cho Vocal chính, Acoustic & Dàn dây.',
    isInsertPreferred: false,
    params: [
      { key: 'decay', label: 'DECAY TIME', shortLabel: 'DECAY', min: 0.5, max: 6.5, step: 0.1, unit: 's', defaultVal: 2.2, accent: 'green' },
      { key: 'size', label: 'ROOM SIZE', shortLabel: 'SIZE', min: 10, max: 100, step: 1, unit: 'm', defaultVal: 68, accent: 'cyan' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 120, step: 1, unit: 'ms', defaultVal: 24, accent: 'amber' },
      { key: 'hiCut', label: 'HI DAMPING', shortLabel: 'DAMP', min: 1500, max: 18000, step: 100, unit: 'Hz', defaultVal: 11000, accent: 'cyan' },
      { key: 'diffusion', label: 'DIFFUSION', shortLabel: 'DIFF', min: 0, max: 100, step: 1, unit: '%', defaultVal: 78, accent: 'purple' },
      { key: 'loCut', label: 'LOW CUT', shortLabel: 'LO CUT', min: 20, max: 400, step: 5, unit: 'Hz', defaultVal: 90, accent: 'amber' },
    ],
  },
  {
    id: 'x32_plate_reverb',
    name: 'X32 Plate Reverb',
    hardwareModel: 'EMT 140 Steel Plate',
    category: 'REVERB',
    faceplateTheme: 'emerald-rev',
    summary: 'Reverb tấm thép phản hồi nhanh, sáng rõ cho Snare, Guitar điện & Nhạc trẻ Pop.',
    isInsertPreferred: false,
    params: [
      { key: 'decay', label: 'DECAY', shortLabel: 'DECAY', min: 0.3, max: 4.5, step: 0.1, unit: 's', defaultVal: 1.6, accent: 'green' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 90, step: 1, unit: 'ms', defaultVal: 14, accent: 'cyan' },
      { key: 'brilliance', label: 'BRILLIANCE', shortLabel: 'BRILL', min: 0, max: 100, step: 1, unit: '%', defaultVal: 72, accent: 'amber' },
      { key: 'loCut', label: 'LOW CUT', shortLabel: 'LO CUT', min: 40, max: 500, step: 5, unit: 'Hz', defaultVal: 120, accent: 'cyan' },
      { key: 'hiCut', label: 'HI CUT', shortLabel: 'HI CUT', min: 2000, max: 20000, step: 100, unit: 'Hz', defaultVal: 14000, accent: 'purple' },
      { key: 'spin', label: 'PLATE SPIN', shortLabel: 'SPIN', min: 0, max: 100, step: 1, unit: '%', defaultVal: 45, accent: 'green' },
    ],
  },
  {
    id: 'x32_vintage_room',
    name: 'X32 Vintage Room',
    hardwareModel: 'Quantec QRS Acoustic Room',
    category: 'REVERB',
    faceplateTheme: 'emerald-rev',
    summary: 'Tái tạo phản xạ sớm (Early Reflections) cực thật, giữ giọng hát mộc không bị ù nền.',
    isInsertPreferred: false,
    params: [
      { key: 'size', label: 'ROOM SIZE', shortLabel: 'SIZE', min: 5, max: 80, step: 1, unit: 'm', defaultVal: 28, accent: 'green' },
      { key: 'decay', label: 'DECAY', shortLabel: 'DECAY', min: 0.2, max: 3.5, step: 0.1, unit: 's', defaultVal: 1.2, accent: 'cyan' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 80, step: 1, unit: 'ms', defaultVal: 12, accent: 'amber' },
      { key: 'erLevel', label: 'EARLY REFL', shortLabel: 'ER LVL', min: 0, max: 100, step: 1, unit: '%', defaultVal: 82, accent: 'purple' },
      { key: 'loMult', label: 'BASS RATIO', shortLabel: 'LO MULT', min: 0.5, max: 2.0, step: 0.1, unit: 'x', defaultVal: 0.9, accent: 'cyan' },
      { key: 'hiCut', label: 'HI CUT', shortLabel: 'HI CUT', min: 2000, max: 16000, step: 100, unit: 'Hz', defaultVal: 12500, accent: 'amber' },
    ],
  },
  {
    id: 'x32_ambience',
    name: 'X32 Ambience / Gated',
    hardwareModel: '80s Gated Snare & Booth',
    category: 'REVERB',
    faceplateTheme: 'emerald-rev',
    summary: 'Không gian phòng thu gọn sạch hoặc Gated Reverb cắt đuôi sắc cho Snare & Kick live.',
    isInsertPreferred: false,
    params: [
      { key: 'holdMs', label: 'GATE HOLD', shortLabel: 'HOLD', min: 20, max: 400, step: 5, unit: 'ms', defaultVal: 140, accent: 'amber' },
      { key: 'decay', label: 'TAIL DECAY', shortLabel: 'DECAY', min: 0.1, max: 2.4, step: 0.05, unit: 's', defaultVal: 0.85, accent: 'green' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 60, step: 1, unit: 'ms', defaultVal: 8, accent: 'cyan' },
      { key: 'attackMs', label: 'ENV ATTACK', shortLabel: 'ATK', min: 1, max: 50, step: 1, unit: 'ms', defaultVal: 6, accent: 'purple' },
      { key: 'density', label: 'DENSITY', shortLabel: 'DENS', min: 0, max: 100, step: 1, unit: '%', defaultVal: 85, accent: 'green' },
      { key: 'hiCut', label: 'HI CUT', shortLabel: 'HI CUT', min: 2000, max: 18000, step: 100, unit: 'Hz', defaultVal: 11500, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_stereo_delay',
    name: 'X32 Stereo Delay',
    hardwareModel: 'TC 2290 Dual Stereo Delay',
    category: 'DELAY',
    faceplateTheme: 'amber-delay',
    summary: 'Delay Stereo độc lập kênh Trái/Phải chuẩn X32 Compact với Cross-Feedback và Tap Tempo.',
    isInsertPreferred: false,
    params: [
      { key: 'timeL', label: 'DELAY TIME L', shortLabel: 'TIME L', min: 10, max: 1000, step: 1, unit: 'ms', defaultVal: 230, accent: 'amber' },
      { key: 'ratioR', label: 'R CH RATIO', shortLabel: 'R RATIO', min: 25, max: 150, step: 1, unit: '%', defaultVal: 110, accent: 'cyan' },
      { key: 'feedback', label: 'FEEDBACK', shortLabel: 'REPEAT', min: 0, max: 90, step: 1, unit: '%', defaultVal: 55, accent: 'orange' },
      { key: 'crossFb', label: 'CROSS FB', shortLabel: 'CROSS', min: 0, max: 85, step: 1, unit: '%', defaultVal: 28, accent: 'purple' },
      { key: 'loCut', label: 'LOW CUT', shortLabel: 'LO CUT', min: 20, max: 600, step: 5, unit: 'Hz', defaultVal: 85, accent: 'green' },
      { key: 'hiCut', label: 'HI CUT', shortLabel: 'HI CUT', min: 1500, max: 18000, step: 100, unit: 'Hz', defaultVal: 12000, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_3tap_delay',
    name: 'X32 3-Tap Delay',
    hardwareModel: 'Triple Rhythmic Multitap',
    category: 'DELAY',
    faceplateTheme: 'amber-delay',
    summary: 'Echo 3 đầu từ (Center / Left / Right) giúp giọng karaoke bay bổng và dày nhịp phách.',
    isInsertPreferred: false,
    params: [
      { key: 'baseMs', label: 'BASE DELAY', shortLabel: 'BASE', min: 40, max: 1000, step: 1, unit: 'ms', defaultVal: 245, accent: 'amber' },
      { key: 'tap2Pct', label: 'TAP L GAIN', shortLabel: 'TAP L', min: 0, max: 100, step: 1, unit: '%', defaultVal: 80, accent: 'cyan' },
      { key: 'tap3Pct', label: 'TAP R GAIN', shortLabel: 'TAP R', min: 0, max: 100, step: 1, unit: '%', defaultVal: 72, accent: 'purple' },
      { key: 'feedback', label: 'FEEDBACK', shortLabel: 'FB', min: 0, max: 88, step: 1, unit: '%', defaultVal: 58, accent: 'orange' },
      { key: 'spread', label: 'STEREO PAN', shortLabel: 'SPREAD', min: 0, max: 100, step: 1, unit: '%', defaultVal: 88, accent: 'green' },
      { key: 'hiCut', label: 'TAPE HI CUT', shortLabel: 'HI CUT', min: 1500, max: 16000, step: 100, unit: 'Hz', defaultVal: 10500, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_rhythm_delay',
    name: 'X32 Rhythm Delay',
    hardwareModel: 'Roland RE-201 Space Echo',
    category: 'DELAY',
    faceplateTheme: 'amber-delay',
    summary: 'Tape Echo băng từ analog có độ nẩy Swing nhịp & lọc ấm đặc trưng cho Bolero / Acoustic.',
    isInsertPreferred: false,
    params: [
      { key: 'delayMs', label: 'TAPE TIME', shortLabel: 'TIME', min: 40, max: 1000, step: 1, unit: 'ms', defaultVal: 260, accent: 'amber' },
      { key: 'swing', label: 'RHYTHM SWING', shortLabel: 'SWING', min: 0, max: 100, step: 1, unit: '%', defaultVal: 54, accent: 'orange' },
      { key: 'feedback', label: 'INTENSITY', shortLabel: 'REPEAT', min: 0, max: 90, step: 1, unit: '%', defaultVal: 62, accent: 'cyan' },
      { key: 'warmth', label: 'TAPE WARMTH', shortLabel: 'WARMTH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 65, accent: 'purple' },
      { key: 'preDelay', label: 'PRE-DELAY', shortLabel: 'PRE-DLY', min: 0, max: 100, step: 1, unit: 'ms', defaultVal: 12, accent: 'green' },
      { key: 'wowFlutter', label: 'TAPE MOD', shortLabel: 'FLUTTER', min: 0, max: 100, step: 1, unit: '%', defaultVal: 28, accent: 'amber' },
    ],
  },
  {
    id: 'x32_stereo_chorus',
    name: 'X32 Stereo Chorus',
    hardwareModel: 'Roland Dimension-D SDD-320',
    category: 'MODULATION',
    faceplateTheme: 'violet-mod',
    summary: 'Chorus 4 nút huyền thoại làm rộng Guitar sạch, Keyboard & Bè điệp khúc.',
    isInsertPreferred: false,
    params: [
      { key: 'speed', label: 'LFO SPEED', shortLabel: 'SPEED', min: 0.1, max: 5.0, step: 0.05, unit: 'Hz', defaultVal: 0.85, accent: 'purple' },
      { key: 'depth', label: 'MOD DEPTH', shortLabel: 'DEPTH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 64, accent: 'cyan' },
      { key: 'preDelay', label: 'DELAY BASE', shortLabel: 'DELAY', min: 1, max: 30, step: 0.5, unit: 'ms', defaultVal: 14, accent: 'amber' },
      { key: 'phase', label: 'L/R PHASE', shortLabel: 'PHASE', min: 0, max: 180, step: 5, unit: '°', defaultVal: 120, accent: 'green' },
      { key: 'loCut', label: 'LOW CUT', shortLabel: 'LO CUT', min: 20, max: 500, step: 5, unit: 'Hz', defaultVal: 100, accent: 'cyan' },
      { key: 'mix', label: 'WET MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 72, accent: 'purple' },
    ],
  },
  {
    id: 'x32_stereo_flanger',
    name: 'X32 Stereo Flanger',
    hardwareModel: 'Analog Jet-Sweep Flanger',
    category: 'MODULATION',
    faceplateTheme: 'violet-mod',
    summary: 'Hiệu ứng xoáy pha kim loại mượt mà cho Intro Guitar, Synth Lead & Drum Overhead.',
    isInsertPreferred: false,
    params: [
      { key: 'speed', label: 'SWEEP RATE', shortLabel: 'SPEED', min: 0.05, max: 4.0, step: 0.05, unit: 'Hz', defaultVal: 0.45, accent: 'purple' },
      { key: 'depth', label: 'SWEEP DEPTH', shortLabel: 'DEPTH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 70, accent: 'cyan' },
      { key: 'feedback', label: 'RESONANCE', shortLabel: 'RESO', min: -80, max: 80, step: 1, unit: '%', defaultVal: 45, accent: 'amber' },
      { key: 'manual', label: 'MANUAL DLY', shortLabel: 'MANUAL', min: 0.5, max: 15, step: 0.5, unit: 'ms', defaultVal: 4.5, accent: 'green' },
      { key: 'phase', label: 'STEREO PHASE', shortLabel: 'PHASE', min: 0, max: 180, step: 5, unit: '°', defaultVal: 90, accent: 'purple' },
      { key: 'mix', label: 'MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 55, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_stereo_phaser',
    name: 'X32 Stereo Phaser',
    hardwareModel: 'Mutron Bi-Phase 12-Stage',
    category: 'MODULATION',
    faceplateTheme: 'violet-mod',
    summary: 'Phaser 12 tầng cổ điển tạo chuyển động xoay không gian cho E.Piano & Guitar Funk.',
    isInsertPreferred: false,
    params: [
      { key: 'speed', label: 'LFO RATE', shortLabel: 'RATE', min: 0.08, max: 4.5, step: 0.05, unit: 'Hz', defaultVal: 0.65, accent: 'purple' },
      { key: 'depth', label: 'MOD DEPTH', shortLabel: 'DEPTH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 68, accent: 'cyan' },
      { key: 'resonance', label: 'RESONANCE', shortLabel: 'RESO', min: 0, max: 90, step: 1, unit: '%', defaultVal: 52, accent: 'amber' },
      { key: 'stages', label: 'STAGES', shortLabel: 'STAGE', min: 4, max: 12, step: 2, unit: 'st', defaultVal: 8, accent: 'green' },
      { key: 'sweep', label: 'FREQ SPAN', shortLabel: 'SPAN', min: 0, max: 100, step: 1, unit: '%', defaultVal: 64, accent: 'purple' },
      { key: 'mix', label: 'MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 60, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_dual_pitch',
    name: 'X32 Dual Pitch',
    hardwareModel: 'Eventide H3000 Micro-Pitch',
    category: 'MODULATION',
    faceplateTheme: 'violet-mod',
    summary: 'Tách đôi giọng bè +/- cents như H3000 giúp Lead Vocal dày rộng chuẩn phòng thu.',
    isInsertPreferred: false,
    params: [
      { key: 'pitchA', label: 'PITCH L (CT)', shortLabel: 'DETUNE L', min: -50, max: 50, step: 1, unit: 'ct', defaultVal: -9, accent: 'cyan' },
      { key: 'pitchB', label: 'PITCH R (CT)', shortLabel: 'DETUNE R', min: -50, max: 50, step: 1, unit: 'ct', defaultVal: 9, accent: 'purple' },
      { key: 'delayA', label: 'DELAY L', shortLabel: 'DLY L', min: 0, max: 50, step: 1, unit: 'ms', defaultVal: 12, accent: 'amber' },
      { key: 'delayB', label: 'DELAY R', shortLabel: 'DLY R', min: 0, max: 50, step: 1, unit: 'ms', defaultVal: 19, accent: 'green' },
      { key: 'hiCut', label: 'HI CUT', shortLabel: 'HI CUT', min: 2000, max: 20000, step: 100, unit: 'Hz', defaultVal: 13500, accent: 'cyan' },
      { key: 'mix', label: 'DOUBLE MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 52, accent: 'purple' },
    ],
  },
  {
    id: 'x32_ultimo_comp',
    name: 'X32 Ultimo Comp',
    hardwareModel: 'UREI 1176LN FET Limiter',
    category: 'DYNAMICS',
    faceplateTheme: 'gunmetal-76',
    summary: 'FET Limiter siêu nhanh chế độ All-Buttons nổi tiếng của X32 Compact cho Vocal, Snare & Bass.',
    isInsertPreferred: true,
    params: [
      { key: 'input', label: 'INPUT DRIVE', shortLabel: 'INPUT', min: -12, max: 36, step: 0.5, unit: 'dB', defaultVal: 14, accent: 'amber' },
      { key: 'output', label: 'OUTPUT TRIM', shortLabel: 'OUTPUT', min: -24, max: 12, step: 0.5, unit: 'dB', defaultVal: 0, accent: 'cyan' },
      { key: 'attack', label: 'ATTACK (1-7)', shortLabel: 'ATTACK', min: 1, max: 7, step: 0.5, unit: '', defaultVal: 4.5, accent: 'orange' },
      { key: 'release', label: 'RELEASE (1-7)', shortLabel: 'RELEASE', min: 1, max: 7, step: 0.5, unit: '', defaultVal: 5.0, accent: 'green' },
      { key: 'scHpf', label: 'SC HPF', shortLabel: 'SC HPF', min: 20, max: 400, step: 5, unit: 'Hz', defaultVal: 80, accent: 'cyan' },
      { key: 'mix', label: 'PARALLEL MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 100, accent: 'amber' },
    ],
  },
  {
    id: 'x32_fair_comp',
    name: 'X32 Fair Comp',
    hardwareModel: 'Fairchild 670 Tube Vari-Mu',
    category: 'DYNAMICS',
    faceplateTheme: 'tube-fair',
    summary: 'Compressor đèn Variable-Mu trứ danh làm mượt Vocal & Mix Bus với độ ấm hài bậc 2.',
    isInsertPreferred: true,
    params: [
      { key: 'inputGain', label: 'INPUT GAIN', shortLabel: 'IN GAIN', min: -12, max: 18, step: 0.5, unit: 'dB', defaultVal: 4.5, accent: 'amber' },
      { key: 'threshold', label: 'DC THRESH', shortLabel: 'THRESH', min: -30, max: 0, step: 0.5, unit: 'dB', defaultVal: -14, accent: 'orange' },
      { key: 'bias', label: 'TUBE BIAS', shortLabel: 'BIAS', min: 0, max: 100, step: 1, unit: '%', defaultVal: 62, accent: 'red' },
      { key: 'timeConst', label: 'TIME CONST', shortLabel: 'TIME', min: 1, max: 6, step: 1, unit: '', defaultVal: 3, accent: 'cyan' },
      { key: 'outGain', label: 'MAKE-UP OUT', shortLabel: 'OUT dB', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 1.5, accent: 'green' },
      { key: 'mix', label: 'DRY / WET', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 92, accent: 'amber' },
    ],
  },
  {
    id: 'x32_leisure_comp',
    name: 'X32 Leisure Comp',
    hardwareModel: 'Teletronix LA-2A Optical',
    category: 'DYNAMICS',
    faceplateTheme: 'opto-la2a',
    summary: 'Opto-Compressor 2 núm huyền thoại êm ái tuyệt đối cho giọng hát Bolero, Acoustic & Bass.',
    isInsertPreferred: true,
    params: [
      { key: 'peakRed', label: 'PEAK REDUCTION', shortLabel: 'PEAK RED', min: 0, max: 100, step: 1, unit: '%', defaultVal: 54, accent: 'amber' },
      { key: 'outGain', label: 'OUTPUT GAIN', shortLabel: 'GAIN', min: -12, max: 18, step: 0.5, unit: 'dB', defaultVal: 2.0, accent: 'cyan' },
      { key: 'symmetry', label: 'HF EMPHASIS', shortLabel: 'EMPH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 48, accent: 'green' },
      { key: 'tubeWarmth', label: 'TUBE WARMTH', shortLabel: 'TUBE', min: 0, max: 100, step: 1, unit: '%', defaultVal: 60, accent: 'orange' },
      { key: 'limitMode', label: 'LIMIT RATIO', shortLabel: 'LIMIT', min: 0, max: 100, step: 1, unit: '%', defaultVal: 35, accent: 'red' },
      { key: 'mix', label: 'OPTO MIX', shortLabel: 'MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 100, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_combinator',
    name: 'X32 Combinator',
    hardwareModel: '5-Band Spectral Mastering',
    category: 'DYNAMICS',
    faceplateTheme: 'gold-combinator',
    summary: 'Multiband Compressor 5 dải tần X32 Compact giúp cân bằng tự động Main L/R và chống vỡ peak.',
    isInsertPreferred: true,
    params: [
      { key: 'threshold', label: 'THRESHOLD', shortLabel: 'THRESH', min: -30, max: 0, step: 0.5, unit: 'dB', defaultVal: -12, accent: 'amber' },
      { key: 'ratio', label: 'BAND RATIO', shortLabel: 'RATIO', min: 1.2, max: 10.0, step: 0.2, unit: ':1', defaultVal: 3.2, accent: 'cyan' },
      { key: 'speed', label: 'ATTACK/REL', shortLabel: 'SPEED', min: 0, max: 100, step: 1, unit: '%', defaultVal: 62, accent: 'green' },
      { key: 'sbc', label: 'SPECTRAL BAL', shortLabel: 'SBC', min: 0, max: 100, step: 1, unit: '%', defaultVal: 58, accent: 'purple' },
      { key: 'ceiling', label: 'PEAK LIMIT', shortLabel: 'CEIL', min: -6, max: 0, step: 0.2, unit: 'dB', defaultVal: -0.8, accent: 'red' },
      { key: 'gain', label: 'MAKE-UP', shortLabel: 'MAKEUP', min: 0, max: 12, step: 0.5, unit: 'dB', defaultVal: 2.5, accent: 'amber' },
    ],
  },
  {
    id: 'x32_deesser_dual',
    name: 'X32 DeEsser Dual',
    hardwareModel: 'Dual-Band Precision DeEsser',
    category: 'DYNAMICS',
    faceplateTheme: 'gunmetal-76',
    summary: 'Triệt tiếng xì "s/ch" gắt trên 2 dải độc lập cho micro nam/nữ ở mức gain cao.',
    isInsertPreferred: true,
    params: [
      { key: 'freqA', label: 'BAND A FREQ', shortLabel: 'FREQ A', min: 3000, max: 10000, step: 100, unit: 'Hz', defaultVal: 5800, accent: 'cyan' },
      { key: 'cutA', label: 'BAND A CUT', shortLabel: 'CUT A', min: 0, max: 18, step: 0.5, unit: 'dB', defaultVal: 6.5, accent: 'amber' },
      { key: 'freqB', label: 'BAND B FREQ', shortLabel: 'FREQ B', min: 5000, max: 14000, step: 100, unit: 'Hz', defaultVal: 8600, accent: 'purple' },
      { key: 'cutB', label: 'BAND B CUT', shortLabel: 'CUT B', min: 0, max: 18, step: 0.5, unit: 'dB', defaultVal: 4.5, accent: 'orange' },
      { key: 'qFactor', label: 'BANDWIDTH Q', shortLabel: 'SHARP Q', min: 0.5, max: 4.0, step: 0.1, unit: 'Q', defaultVal: 2.2, accent: 'green' },
      { key: 'sense', label: 'SENSE THR', shortLabel: 'SENSE', min: 0, max: 100, step: 1, unit: '%', defaultVal: 64, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_stereo_exciter',
    name: 'X32 Stereo Exciter',
    hardwareModel: 'Aphex Aural Exciter + Big Bottom',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'ruby-exciter',
    summary: 'Tăng độ tơi sáng hài âm dải cao & lực bass Big Bottom chắc gọn cho dàn PA & Karaoke.',
    isInsertPreferred: true,
    params: [
      { key: 'hiTune', label: 'HI TUNE FREQ', shortLabel: 'HI TUNE', min: 1500, max: 10000, step: 100, unit: 'Hz', defaultVal: 4800, accent: 'red' },
      { key: 'harmonics', label: 'HARMONICS', shortLabel: 'HARM', min: 0, max: 100, step: 1, unit: '%', defaultVal: 56, accent: 'amber' },
      { key: 'zeroFill', label: 'EXCITER MIX', shortLabel: 'AIR MIX', min: 0, max: 100, step: 1, unit: '%', defaultVal: 48, accent: 'cyan' },
      { key: 'bassTune', label: 'BASS TUNE', shortLabel: 'LO TUNE', min: 45, max: 180, step: 5, unit: 'Hz', defaultVal: 85, accent: 'orange' },
      { key: 'bigBottom', label: 'BIG BOTTOM', shortLabel: 'BOTTOM', min: 0, max: 100, step: 1, unit: '%', defaultVal: 52, accent: 'green' },
      { key: 'outGain', label: 'OUT LEVEL', shortLabel: 'OUT', min: 0, max: 100, step: 1, unit: '%', defaultVal: 85, accent: 'red' },
    ],
  },
  {
    id: 'x32_sub_octaver',
    name: 'X32 Sub Octaver',
    hardwareModel: 'Dual Sub-Harmonic Synth',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'ruby-exciter',
    summary: 'Tổng hợp sóng siêu trầm -1/-2 quãng tám cho Kick, Bass & Sub PA hội trường.',
    isInsertPreferred: true,
    params: [
      { key: 'dryLvl', label: 'DIRECT DRY', shortLabel: 'DRY', min: 0, max: 100, step: 1, unit: '%', defaultVal: 90, accent: 'cyan' },
      { key: 'sub1', label: 'SUB -1 OCT', shortLabel: 'OCT -1', min: 0, max: 100, step: 1, unit: '%', defaultVal: 58, accent: 'red' },
      { key: 'sub2', label: 'SUB -2 OCT', shortLabel: 'OCT -2', min: 0, max: 100, step: 1, unit: '%', defaultVal: 32, accent: 'orange' },
      { key: 'xover', label: 'X-OVER LPF', shortLabel: 'LPF Hz', min: 45, max: 160, step: 5, unit: 'Hz', defaultVal: 95, accent: 'amber' },
      { key: 'drive', label: 'SUB PUNCH', shortLabel: 'PUNCH', min: 0, max: 100, step: 1, unit: '%', defaultVal: 46, accent: 'green' },
      { key: 'tight', label: 'SUB TIGHT', shortLabel: 'TIGHT', min: 0, max: 100, step: 1, unit: '%', defaultVal: 65, accent: 'purple' },
    ],
  },
  {
    id: 'x32_edison_ex1',
    name: 'X32 Edison EX1',
    hardwareModel: 'SPL Stereo Image M/S Processor',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'cobalt-xtec',
    summary: 'Mở rộng trường âm thanh Stereo M/S (Center Depth & Spread) làm không gian Mix thoáng sâu.',
    isInsertPreferred: true,
    params: [
      { key: 'center', label: 'CENTER DEPTH', shortLabel: 'CENTER', min: -50, max: 50, step: 1, unit: '%', defaultVal: 12, accent: 'cyan' },
      { key: 'spread', label: 'STEREO SPREAD', shortLabel: 'SPREAD', min: 0, max: 150, step: 1, unit: '%', defaultVal: 118, accent: 'green' },
      { key: 'lmfSpread', label: 'LMF SPREAD', shortLabel: 'LMF WID', min: 0, max: 100, step: 1, unit: '%', defaultVal: 55, accent: 'amber' },
      { key: 'balance', label: 'L/R BALANCE', shortLabel: 'BAL', min: -50, max: 50, step: 1, unit: '', defaultVal: 0, accent: 'purple' },
      { key: 'stMono', label: 'MONO PHASE', shortLabel: 'PHASE', min: 0, max: 100, step: 1, unit: '%', defaultVal: 88, accent: 'cyan' },
      { key: 'outGain', label: 'OUT GAIN', shortLabel: 'OUT dB', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 0.5, accent: 'amber' },
    ],
  },
  {
    id: 'x32_xtec_eq5',
    name: 'X32 Xtec EQ5',
    hardwareModel: 'Pultec MEQ-5 Midrange Tube EQ',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'cobalt-xtec',
    summary: 'EQ ống chân không dải Mid cổ điển (2 Peak + 1 Dip) đẩy vocal mượt mà không bị chói.',
    isInsertPreferred: true,
    params: [
      { key: 'loPeakHz', label: 'LO PEAK HZ', shortLabel: 'LO HZ', min: 200, max: 1000, step: 50, unit: 'Hz', defaultVal: 300, accent: 'cyan' },
      { key: 'loPeakGain', label: 'LO PEAK GAIN', shortLabel: 'LO BOOST', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 3.5, accent: 'green' },
      { key: 'midDipHz', label: 'MID DIP HZ', shortLabel: 'DIP HZ', min: 200, max: 7000, step: 100, unit: 'Hz', defaultVal: 700, accent: 'amber' },
      { key: 'midDipAtt', label: 'MID DIP ATTEN', shortLabel: 'MID DIP', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 3.0, accent: 'orange' },
      { key: 'hiPeakHz', label: 'HI PEAK HZ', shortLabel: 'HI HZ', min: 1500, max: 5000, step: 100, unit: 'Hz', defaultVal: 3000, accent: 'purple' },
      { key: 'hiPeakGain', label: 'HI PEAK GAIN', shortLabel: 'HI BOOST', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 4.5, accent: 'cyan' },
    ],
  },
  {
    id: 'x32_dual_trueq',
    name: 'X32 Dual TruEQ',
    hardwareModel: 'Klark Teknik Proportional 31-EQ',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'gold-combinator',
    summary: 'Graphic EQ 31-band dạng tỷ lệ Q mượt mà không làm méo pha cho FOH Main hoặc Monitor.',
    isInsertPreferred: true,
    params: [
      { key: 'tiltLow', label: 'SUB / LOW', shortLabel: 'LOW', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 1.5, accent: 'cyan' },
      { key: 'lowMid', label: 'LOW MID', shortLabel: 'LO-MID', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: -1.5, accent: 'amber' },
      { key: 'presence', label: 'PRESENCE', shortLabel: 'PRES', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 2.0, accent: 'green' },
      { key: 'air', label: 'ULTRA AIR', shortLabel: 'AIR', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 2.5, accent: 'purple' },
      { key: 'qFactor', label: 'PROPORTIONAL Q', shortLabel: 'Q SHAPE', min: 0, max: 100, step: 1, unit: '%', defaultVal: 68, accent: 'cyan' },
      { key: 'outTrim', label: 'OUT TRIM', shortLabel: 'TRIM', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 0, accent: 'amber' },
    ],
  },
  {
    id: 'x32_dual_xtec_eq1',
    name: 'X32 Dual Xtec EQ1',
    hardwareModel: 'Pultec EQP-1A Tube Program EQ',
    category: 'EQ_ENHANCER',
    faceplateTheme: 'cobalt-xtec',
    summary: 'Pultec EQP-1A kinh điển kéo Bass sâu & đẩy Treble tơi lụa bằng biến áp ống chân không.',
    isInsertPreferred: true,
    params: [
      { key: 'loBoost', label: 'LO BOOST', shortLabel: 'LO BST', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 4.5, accent: 'cyan' },
      { key: 'loAtt', label: 'LO ATTEN', shortLabel: 'LO ATT', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 3.0, accent: 'amber' },
      { key: 'hiBoost', label: 'HI BOOST', shortLabel: 'HI BST', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 5.0, accent: 'green' },
      { key: 'hiAtt', label: 'HI ATTEN', shortLabel: 'HI ATT', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 1.5, accent: 'orange' },
      { key: 'hiBw', label: 'BANDWIDTH', shortLabel: 'BW', min: 0, max: 10, step: 0.5, unit: '', defaultVal: 5.0, accent: 'purple' },
      { key: 'gain', label: 'TUBE GAIN', shortLabel: 'GAIN', min: -6, max: 6, step: 0.5, unit: 'dB', defaultVal: 0.5, accent: 'cyan' },
    ],
  },
];

export const FX_ENGINE_OPTIONS = [
  ...X32_PLUGIN_CATALOG.map((p) => p.name),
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
      cleaner: false,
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
    compPct: isVoc ? 35 : 30,
    compModel: isVoc ? 'Opto 2A' : 'Diode Bridge',
    compAtk: isVoc ? 12 : 15,
    compRel: 160,
    compMix: 100,
    compOut: 1.0,
    scFltr: false,
    limiter: false,
    satPreamp: 'PRE 04',
    satDrive: isVoc ? 3.5 : 4.0,
    satMix: 40,
    satCircuit: 'Console Brit - LOBE',
    masterWidth: 100,
    masterChan: 'LR',
    masterOut: 0,
    trIntensity: 35,
    trMode: 'Sharp',
    trAtk: 14,
    trSustain: 120,
    gateHold: 90,
    deEss: isVoc ? 1.2 : 0,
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
    { id: 33, kind: 'fx' as const, code: 'FX1', name: 'REVERB', group: 'fx', color: 'purple' as const, fader: 82, gain: 0, hpfFreq: 120, fxSend: 0 },
    { id: 34, kind: 'fx' as const, code: 'FX2', name: 'DELAY', group: 'fx', color: 'purple' as const, fader: 78, gain: 0, hpfFreq: 160, fxSend: 0 },
    { id: 35, kind: 'fx' as const, code: 'FX3', name: 'CHORUS', group: 'fx', color: 'purple' as const, fader: 76, gain: 0, hpfFreq: 110, fxSend: 0 },
    { id: 36, kind: 'fx' as const, code: 'FX4', name: 'PLATE/AMB', group: 'fx', color: 'purple' as const, fader: 78, gain: 0, hpfFreq: 120, fxSend: 0 },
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
      gateThr: -62,
      compOn: kind === 'input',
      compThr: -18,
      eqOn: kind !== 'fx',
      eqModel: 'WING',
      eqBands:
        kind === 'fx'
          ? {
              low: { freq: 100, gain: 0 },
              lomid: { freq: 420, gain: 0 },
              himid: { freq: 2500, gain: 0 },
              high: { freq: 9500, gain: 0 },
            }
          : {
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
      sends:
        kind === 'input'
          ? [fxSend, Math.round(fxSend * 0.35), 0, 0, 45, 45, 50, 50]
          : [0, 0, 0, 0, 0, 0, 0, 0],
      inputSource: item.inputSource || (id <= 10 ? 'MIC' : 'USB IN'),
      grpIdx:
        kind === 'input'
          ? group === 'drums'
            ? 0
            : group === 'music'
              ? 1
              : group === 'vocals'
                ? 2
                : 3
          : -1,
      dcaIdx: kind === 'input' ? (item.dcaIdx ?? 3) : -1,
      fbeNotches: [],
      heater:
        kind === 'fx'
          ? {
              ...createDefaultChannelHeater(group, id),
              stages: {
                sat: false,
                tone: false,
                eq: false,
                cleaner: false,
                transients: false,
                comp: false,
                clipper: false,
              },
              satDrive: 0,
              deEss: 0,
              compOut: 0,
              masterOut: 0,
              trIntensity: 0,
            }
          : createDefaultChannelHeater(group, id),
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
  const mkParams = (pluginId: string): Record<string, number> => {
    const def = X32_PLUGIN_CATALOG.find((p) => p.id === pluginId);
    if (!def) return {};
    const out: Record<string, number> = {};
    def.params.forEach((p) => {
      out[p.key] = p.defaultVal;
    });
    return out;
  };

  return {
    activeSlot: 1,
    slots: {
      1: {
        power: true,
        engine: 'X32 Vintage Reverb',
        route: 'Send/Return FX1',
        procMode: 'STEREO',
        routeMode: 'SEND_RETURN',
        presetModeId: 4,
        ratio: '4:1',
        p1: 68,
        p2: 56,
        p3: 64,
        pluginParams: mkParams('x32_vintage_reverb'),
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[3]),
        title: 'X32 VINTAGE REVERB • EMT 250 CLASSIC',
        sub: 'Reverb không gian sang trọng kiểu EMT 250 của X32 Compact cho Lead Vocal & Ballad',
      },
      2: {
        power: true,
        engine: 'X32 Stereo Delay',
        route: 'Send/Return FX2',
        procMode: 'INDEPENDENT',
        routeMode: 'SEND_RETURN',
        presetModeId: 1,
        ratio: '8:1',
        p1: 58,
        p2: 60,
        p3: 48,
        pluginParams: mkParams('x32_stereo_delay'),
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[0]),
        title: 'X32 STEREO DELAY • DUAL TAP ECHO',
        sub: 'Echo Stereo L/R đồng bộ BPM (1/8 Dotted & Ping-Pong) — Đang bật',
      },
      3: {
        power: false,
        engine: 'X32 Stereo Chorus',
        route: 'Send/Return FX3',
        procMode: 'STEREO',
        routeMode: 'SEND_RETURN',
        presetModeId: 9,
        ratio: '4:1',
        p1: 64,
        p2: 68,
        p3: 72,
        pluginParams: mkParams('x32_stereo_chorus'),
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[8]),
        title: 'X32 STEREO CHORUS • DIMENSION WIDENER',
        sub: 'Mặc định tắt để tránh nghẹt/chồng pha — bật khi cần làm dày',
      },
      4: {
        power: false,
        engine: 'X32 Hall Reverb',
        route: 'Send/Return FX4',
        procMode: 'STEREO',
        routeMode: 'SEND_RETURN',
        presetModeId: 5,
        ratio: '4:1',
        p1: 72,
        p2: 54,
        p3: 66,
        pluginParams: mkParams('x32_hall_reverb'),
        echo: parseAutoFxEchoParams(AUTO_FX_9_MODES[4]),
        title: 'X32 PLATE / AMBIENCE • HALL REVERB',
        sub: 'Mặc định tắt để tránh chồng 2 reverb làm đục giọng hát',
      },
      5: {
        power: true,
        engine: 'X32 Fair Comp',
        route: 'Insert MAIN L/R',
        procMode: 'STEREO',
        routeMode: 'INSERT_CH',
        presetModeId: 7,
        ratio: '4:1',
        p1: 60,
        p2: 52,
        p3: 65,
        insertTargetChId: MASTER_CH_ID,
        pluginParams: mkParams('x32_fair_comp'),
        title: 'X32 FAIR COMP • FAIRCHILD 670 VARI-MU',
        sub: 'Compressor đèn Variable-Mu gắn Insert Mix Bus cho độ ấm mượt chuẩn analog',
      },
      6: {
        power: true,
        engine: 'X32 Ultimo Comp',
        route: 'Insert CH08',
        procMode: 'DUAL_MONO',
        routeMode: 'INSERT_CH',
        presetModeId: 7,
        ratio: '4:1',
        p1: 62,
        p2: 55,
        p3: 58,
        insertTargetChId: 8,
        pluginParams: mkParams('x32_ultimo_comp'),
        title: 'X32 ULTIMO COMP • UREI 1176LN FET',
        sub: 'FET Limiter 1176 cổ điển siêu nhanh gắn Insert cho Lead Vocal & Drum',
      },
      7: {
        power: true,
        engine: 'X32 Stereo Exciter',
        route: 'Insert MAIN L/R',
        procMode: 'STEREO',
        routeMode: 'INSERT_CH',
        presetModeId: 6,
        ratio: '4:1',
        p1: 56,
        p2: 52,
        p3: 64,
        insertTargetChId: MASTER_CH_ID,
        pluginParams: mkParams('x32_stereo_exciter'),
        title: 'X32 STEREO EXCITER • AURAL HARMONICS',
        sub: 'Bơm hài âm sáng lấp lánh dải cao & lực sub Big Bottom cho hệ thống loa PA',
      },
      8: {
        power: true,
        engine: 'X32 Edison EX1',
        route: 'Insert MAIN L/R',
        procMode: 'STEREO',
        routeMode: 'INSERT_CH',
        presetModeId: 8,
        ratio: '4:1',
        p1: 68,
        p2: 58,
        p3: 60,
        insertTargetChId: MASTER_CH_ID,
        pluginParams: mkParams('x32_edison_ex1'),
        title: 'X32 EDISON EX1 • M/S STEREO IMAGER',
        sub: 'Mở rộng không gian Stereo & cân chỉnh Center/Spread chuẩn X32 Compact',
      },
    },
    vocalPreset: 'pop',
    vocalStages: [
      { id: 1, name: 'HPF & Noise Gate', detail: 'Cut <95Hz / Gate -55dB', on: true, tag: 'CLEAN' },
      { id: 2, name: 'De-Esser Pro', detail: 'Tame 6.2kHz Sibilance', on: true, tag: 'DYN' },
      { id: 3, name: 'Subtractive PEQ', detail: '-3.0dB @ 320Hz Mud', on: true, tag: 'EQ' },
      { id: 4, name: 'Opto Comp 2A', detail: 'Smooth -3dB Levelling', on: true, tag: 'COMP' },
      { id: 5, name: 'FET 76 Limiter', detail: 'Fast Peak Punch 4:1', on: true, tag: 'FX6' },
      { id: 6, name: 'Dual Xtec EQ1', detail: 'Silk Air +12kHz Boost', on: true, tag: 'XTEC' },
      { id: 7, name: 'Tube Saturation', detail: '+9.6dB Warm Harmonics', on: true, tag: 'WARM' },
      { id: 8, name: 'Dynamic Resonance', detail: 'Auto 2.4kHz Control', on: true, tag: 'FBE' },
      { id: 9, name: 'X32 Vintage Reverb', detail: '2.4s Decay Pre-Dly 26ms', on: true, tag: 'FX1' },
      { id: 10, name: 'X32 Stereo Delay', detail: 'Stereo 1/4 + Ducking', on: true, tag: 'FX3' },
      { id: 11, name: 'Master Combinator', detail: 'True Peak -0.8 dBTP', on: true, tag: 'OUT' },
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

export const MATRIX_BUS_IDS: MatrixBusId[] = [1, 2, 3, 4, 5, 6];

export interface MatrixSourceDef {
  id: string;
  code: string;
  name: string;
  group: 'MAIN' | 'BUS' | 'AUX' | 'FX' | 'CH';
  chId?: number;
}

export const MATRIX_BUS_SOURCES: MatrixSourceDef[] = [
  { id: 'MAIN_LR', code: 'MAIN L/R', name: 'Main Stereo L/R', group: 'MAIN', chId: MASTER_CH_ID },
  { id: 'MAIN_MONO', code: 'MAIN M/C', name: 'Main Mono / Sub Sum', group: 'MAIN', chId: MASTER_CH_ID },
  { id: 'BUS1', code: 'BUS 1', name: 'Subgroup 1 (Drums)', group: 'BUS', chId: 37 },
  { id: 'BUS2', code: 'BUS 2', name: 'Subgroup 2 (Drums)', group: 'BUS', chId: 38 },
  { id: 'BUS3', code: 'BUS 3', name: 'Subgroup 3 (Bass/Inst)', group: 'BUS', chId: 39 },
  { id: 'BUS4', code: 'BUS 4', name: 'Subgroup 4 (Gtr/Keys)', group: 'BUS', chId: 40 },
  { id: 'BUS5', code: 'BUS 5', name: 'Subgroup 5 (Vocal Grp)', group: 'BUS', chId: 41 },
  { id: 'BUS6', code: 'BUS 6', name: 'Subgroup 6 (Vocal BGV)', group: 'BUS', chId: 42 },
  { id: 'BUS7', code: 'BUS 7', name: 'Subgroup 7 (Brass/Str)', group: 'BUS', chId: 43 },
  { id: 'BUS8', code: 'BUS 8', name: 'Subgroup 8 (Playback)', group: 'BUS', chId: 44 },
  { id: 'AUX1', code: 'MON 1', name: 'Stage Monitor 1', group: 'AUX', chId: 45 },
  { id: 'AUX2', code: 'MON 2', name: 'Stage Monitor 2', group: 'AUX', chId: 46 },
  { id: 'AUX3', code: 'IEM 1', name: 'In-Ear Monitor 1', group: 'AUX', chId: 47 },
  { id: 'AUX4', code: 'IEM 2', name: 'In-Ear Monitor 2', group: 'AUX', chId: 48 },
  { id: 'AUX5', code: 'AUX 5', name: 'Zone Aux 5', group: 'AUX', chId: 49 },
  { id: 'AUX6', code: 'AUX 6', name: 'Zone Aux 6', group: 'AUX', chId: 50 },
  { id: 'FX1', code: 'FX1 RET', name: 'FX1 Reverb Return', group: 'FX', chId: FX1_CH_ID },
  { id: 'FX2', code: 'FX2 RET', name: 'FX2 Plate/Hall Return', group: 'FX', chId: FX2_CH_ID },
  { id: 'FX3', code: 'FX3 RET', name: 'FX3 Delay Return', group: 'FX', chId: FX3_CH_ID },
  { id: 'FX4', code: 'FX4 RET', name: 'FX4 Mod Return', group: 'FX', chId: FX4_CH_ID },
];

export const MATRIX_CHANNEL_SOURCES: MatrixSourceDef[] = Array.from({ length: 32 }, (_, idx) => {
  const chId = idx + 1;
  const code = `CH${String(chId).padStart(2, '0')}`;
  return {
    id: code,
    code,
    name: `Channel ${chId}`,
    group: 'CH',
    chId,
  };
});

export const MATRIX_ALL_SOURCES: MatrixSourceDef[] = [...MATRIX_BUS_SOURCES, ...MATRIX_CHANNEL_SOURCES];

export function createMatrixCrosspoint(
  on = false,
  levelPct = 82,
  tap: 'PRE' | 'POST' = 'POST',
  polarity = false,
): MatrixCrosspoint {
  return { on, levelPct, tap, polarity };
}

function createMatrixBusDefaults(
  id: MatrixBusId,
  name: string,
  overrides?: Partial<MatrixOutputBus>,
): MatrixOutputBus {
  return {
    id,
    name,
    linkedNext: id === 1,
    faderPct: 82,
    mute: false,
    solo: false,
    polarity: false,
    delayMs: 0,
    hpfOn: true,
    hpfFreq: 35,
    hpfSlope: 24,
    lpfOn: false,
    lpfFreq: 18000,
    lpfSlope: 24,
    eqOn: true,
    eqBands: {
      low: { freq: 85, gain: 0, q: 0.9 },
      mid: { freq: 850, gain: 0, q: 1.2 },
      high: { freq: 6500, gain: 0, q: 0.9 },
    },
    limiterOn: true,
    limiterThrDb: -1.5,
    crosspoints: {},
    ...overrides,
  };
}

export function createInitialMatrixMr32State(): MatrixMr32State {
  return {
    selectedMatrixId: 1,
    sourceBank: 'BUSES',
    selectedSourceId: 'MAIN_LR',
    tempCelsius: 25,
    buses: {
      1: createMatrixBusDefaults(1, 'FOH L', {
        linkedNext: true,
        hpfFreq: 32,
        limiterThrDb: -1.0,
        crosspoints: {
          MAIN_LR: createMatrixCrosspoint(true, 82, 'POST'),
        },
      }),
      2: createMatrixBusDefaults(2, 'FOH R', {
        linkedNext: false,
        hpfFreq: 32,
        limiterThrDb: -1.0,
        crosspoints: {
          MAIN_LR: createMatrixCrosspoint(true, 82, 'POST'),
        },
      }),
      3: createMatrixBusDefaults(3, 'SUB LPF', {
        linkedNext: false,
        hpfOn: true,
        hpfFreq: 32,
        hpfSlope: 24,
        lpfOn: true,
        lpfFreq: 105,
        lpfSlope: 24,
        delayMs: 2.8,
        eqBands: {
          low: { freq: 55, gain: 2.0, q: 0.9 },
          mid: { freq: 120, gain: -1.5, q: 1.4 },
          high: { freq: 4000, gain: 0, q: 0.9 },
        },
        limiterThrDb: -1.5,
        crosspoints: {
          MAIN_MONO: createMatrixCrosspoint(true, 82, 'POST'),
          BUS1: createMatrixCrosspoint(true, 55, 'POST'),
        },
      }),
      4: createMatrixBusDefaults(4, 'DELAY TWR', {
        linkedNext: false,
        hpfOn: true,
        hpfFreq: 95,
        hpfSlope: 24,
        delayMs: 35.0,
        limiterThrDb: -2.0,
        crosspoints: {
          MAIN_LR: createMatrixCrosspoint(true, 76, 'POST'),
        },
      }),
      5: createMatrixBusDefaults(5, 'LOBBY ZONE', {
        linkedNext: false,
        hpfOn: true,
        hpfFreq: 100,
        hpfSlope: 12,
        delayMs: 18.0,
        limiterThrDb: -3.0,
        crosspoints: {
          MAIN_LR: createMatrixCrosspoint(true, 68, 'POST'),
          AUX1: createMatrixCrosspoint(true, 35, 'PRE'),
        },
      }),
      6: createMatrixBusDefaults(6, 'STREAM MIX', {
        linkedNext: false,
        hpfOn: true,
        hpfFreq: 42,
        hpfSlope: 12,
        delayMs: 0,
        eqBands: {
          low: { freq: 80, gain: 1.0, q: 0.9 },
          mid: { freq: 400, gain: -1.0, q: 1.2 },
          high: { freq: 10000, gain: 1.5, q: 0.9 },
        },
        limiterThrDb: -0.8,
        crosspoints: {
          MAIN_LR: createMatrixCrosspoint(true, 82, 'POST'),
          FX1: createMatrixCrosspoint(true, 28, 'POST'),
          CH08: createMatrixCrosspoint(true, 45, 'PRE'),
        },
      }),
    },
  };
}

export const LCD_THEME_PRESETS: LcdThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Tối Studio',
    shortLabel: 'Tối',
    desc: 'Nền đen sâu chuẩn phòng thu, dịu mắt ban đêm',
    swatchClass: 'bg-[#080b11] border-[#38bdf8]',
  },
  {
    id: 'navy',
    label: 'Xanh Dương Dịu',
    shortLabel: 'Xanh',
    desc: 'Xanh hải quân dịu, tương phản cao với chữ trắng/vàng',
    swatchClass: 'bg-[#0b2342] border-[#60a5fa]',
  },
  {
    id: 'slate',
    label: 'Xám Rõ Chữ',
    shortLabel: 'Xám',
    desc: 'Nền xám xanh sáng hơn giúp nhìn rõ trong phòng đèn mờ',
    swatchClass: 'bg-[#263449] border-[#94a3b8]',
  },
  {
    id: 'amber',
    label: 'Hổ Phách Đêm',
    shortLabel: 'Ấm',
    desc: 'Ánh hổ phách giảm ánh sáng xanh khi chạy show đêm',
    swatchClass: 'bg-[#2b1d09] border-[#f59e0b]',
  },
  {
    id: 'emerald',
    label: 'Xanh Lá Mắt',
    shortLabel: 'Lá',
    desc: 'Tông xanh ngọc đậm, êm mắt khi nhìn lâu',
    swatchClass: 'bg-[#0d2d20] border-[#34d399]',
  },
  {
    id: 'daylight',
    label: 'Nền Sáng (Ngoài Trời)',
    shortLabel: 'Sáng',
    desc: 'Nền sáng chữ đậm rõ nét khi đánh show ngoài trời nắng',
    swatchClass: 'bg-[#eef2f7] border-[#334155]',
    isLight: true,
  },
];

const VALID_LCD_THEME_IDS = new Set<LcdThemeId>(LCD_THEME_PRESETS.map((t) => t.id));

export function normalizeLcdThemeId(raw: string | null | undefined): LcdThemeId {
  if (raw === 'custom') return 'custom';
  if (raw && VALID_LCD_THEME_IDS.has(raw as LcdThemeId)) {
    return raw as LcdThemeId;
  }
  return 'obsidian';
}

export const APP_THEME_PRESETS: AppThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Obsidian Studio',
    shortLabel: 'Tối',
    desc: 'Đen sâu chuẩn phòng thu, dịu mắt ban đêm',
    swatchHex: '#0a0e16',
    accentHex: '#38bdf8',
    mappedLcdTheme: 'obsidian',
  },
  {
    id: 'navy',
    label: 'Navy Console',
    shortLabel: 'Xanh',
    desc: 'Xanh hải quân sâu, tương phản cao',
    swatchHex: '#081a33',
    accentHex: '#60a5fa',
    mappedLcdTheme: 'navy',
  },
  {
    id: 'slate',
    label: 'Slate Pro',
    shortLabel: 'Xám',
    desc: 'Xám xanh hiện đại, dễ đọc trong phòng đèn mờ',
    swatchHex: '#1f2b3d',
    accentHex: '#94a3b8',
    mappedLcdTheme: 'slate',
  },
  {
    id: 'amber',
    label: 'Amber Vintage',
    shortLabel: 'Hổ phách',
    desc: 'Hổ phách ấm cổ điển giảm ánh sáng xanh khi chạy show đêm',
    swatchHex: '#1f1507',
    accentHex: '#f59e0b',
    mappedLcdTheme: 'amber',
  },
  {
    id: 'emerald',
    label: 'Emerald Matrix',
    shortLabel: 'Lá ngọc',
    desc: 'Xanh ngọc dịu mắt khi vận hành liên tục nhiều giờ',
    swatchHex: '#081f16',
    accentHex: '#34d399',
    mappedLcdTheme: 'emerald',
  },
  {
    id: 'crimson',
    label: 'Crimson Stage',
    shortLabel: 'Đỏ show',
    desc: 'Tông đỏ ruby mạnh mẽ cho sân khấu live & DJ',
    swatchHex: '#1e0b11',
    accentHex: '#f43f5e',
    mappedLcdTheme: 'custom',
  },
  {
    id: 'violet',
    label: 'Violet Club',
    shortLabel: 'Tím club',
    desc: 'Tím neon hiện đại phong cách EDM / Bar / Club',
    swatchHex: '#160d29',
    accentHex: '#a855f7',
    mappedLcdTheme: 'custom',
  },
  {
    id: 'cyan',
    label: 'Cyan Broadcast',
    shortLabel: 'Ngọc lam',
    desc: 'Xanh cyan sắc nét kiểu bàn trộn truyền hình',
    swatchHex: '#061a24',
    accentHex: '#06b6d4',
    mappedLcdTheme: 'custom',
  },
  {
    id: 'rosegold',
    label: 'Rose Gold',
    shortLabel: 'Vàng hồng',
    desc: 'Nâu đen sang trọng điểm nhấn vàng hồng',
    swatchHex: '#1c1215',
    accentHex: '#fb923c',
    mappedLcdTheme: 'custom',
  },
  {
    id: 'daylight',
    label: 'Titanium Sáng',
    shortLabel: 'Sáng',
    desc: 'Nền sáng chữ đậm rõ nét khi chạy show ngoài trời nắng',
    swatchHex: '#e6ecf4',
    accentHex: '#0284c7',
    mappedLcdTheme: 'daylight',
    isLight: true,
  },
];

const VALID_APP_THEME_IDS = new Set<AppThemeId>(APP_THEME_PRESETS.map((t) => t.id));

export function normalizeAppThemeId(raw: string | null | undefined): AppThemeId {
  if (raw === 'custom') return 'custom';
  if (raw && VALID_APP_THEME_IDS.has(raw as AppThemeId)) {
    return raw as AppThemeId;
  }
  return 'obsidian';
}

export const DRIVE_WAY_IDS: DriveWayId[] = ['sub', 'mid', 'high'];

export const DRIVE_CROSSOVER_HZ = {
  subMid: 90,
  midHigh: 2500,
} as const;

export const DRIVE_WAY_COLORS: Record<DriveWayId, string> = {
  sub: '#ff4038',
  mid: '#2ee66b',
  high: '#00cfff',
};

export function createInitialDriveRackState(): DriveRackState {
  return {
    sub: {
      id: 'sub',
      label: 'SUB',
      shortRange: '35-237Hz',
      faderPct: 82,
      mute: false,
      solo: false,
      polarity: false,
      hpfHz: 35,
      lpfHz: 237,
      delayMs: 0,
      routeTarget: 'MAIN',
    },
    mid: {
      id: 'mid',
      label: 'MID',
      shortRange: '237-1.1k',
      faderPct: 82,
      mute: false,
      solo: false,
      polarity: false,
      hpfHz: 237,
      lpfHz: 1120,
      delayMs: 0,
      routeTarget: 'MAIN',
    },
    high: {
      id: 'high',
      label: 'HIGH',
      shortRange: '1.1k-18k',
      faderPct: 82,
      mute: false,
      solo: false,
      polarity: false,
      hpfHz: 1120,
      lpfHz: 18000,
      delayMs: 0,
      routeTarget: 'MAIN',
    },
  };
}

export function hydrateDriveRackState(
  raw: Partial<Record<DriveWayId, Partial<DriveRackState[DriveWayId]>>> | null | undefined,
): DriveRackState {
  const base = createInitialDriveRackState();
  if (!raw || typeof raw !== 'object') return base;
  for (const id of DRIVE_WAY_IDS) {
    const src = raw[id];
    if (!src || typeof src !== 'object') continue;
    const faderVal = typeof src.faderPct === 'number' && Number.isFinite(src.faderPct)
      ? Math.max(0, Math.min(100, src.faderPct))
      : base[id].faderPct;
    base[id] = {
      ...base[id],
      faderPct: faderVal,
      mute: typeof src.mute === 'boolean' ? src.mute : base[id].mute,
      solo: typeof src.solo === 'boolean' ? src.solo : base[id].solo,
      polarity: typeof src.polarity === 'boolean' ? src.polarity : base[id].polarity,
      shortRange: typeof src.shortRange === 'string' && src.shortRange ? src.shortRange : base[id].shortRange,
      hpfHz: typeof src.hpfHz === 'number' && Number.isFinite(src.hpfHz) ? Math.max(20, Math.min(18000, src.hpfHz)) : base[id].hpfHz,
      lpfHz: typeof src.lpfHz === 'number' && Number.isFinite(src.lpfHz) ? Math.max(40, Math.min(20000, src.lpfHz)) : base[id].lpfHz,
      delayMs: typeof src.delayMs === 'number' && Number.isFinite(src.delayMs) ? Math.max(0, Math.min(50, src.delayMs)) : base[id].delayMs,
      routeTarget: src.routeTarget ?? base[id].routeTarget,
      outputPair:
        src.outputPair === 'OUT_1_2' ||
        src.outputPair === 'OUT_3_4' ||
        src.outputPair === 'OUT_5_6' ||
        src.outputPair === 'OUT_7_8'
          ? src.outputPair
          : 'DEFAULT',
    };
  }
  return base;
}
