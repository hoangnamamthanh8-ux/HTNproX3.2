import {
  computeDuckTargetLinear,
  isSidechainTriggerChannel,
} from '../utils/consoleUpgrades';
import {
  CH_15_EQ_FREQS,
  DRIVE_CROSSOVER_HZ,
  DRIVE_WAY_IDS,
  FX1_CH_ID,
  FX2_CH_ID,
  FX3_CH_ID,
  FX4_CH_ID,
  HI_FREQS,
  LO_FREQS,
  MASTER_CH_ID,
  X32_PLUGIN_CATALOG,
} from '../data/consolePresets';
import {
  AudioBufferSize,
  AudioTelemetrySnapshot,
  DriveRackState,
  DriveWayId,
  FxRackState,
  FxSlotId,
  GeqState,
  GlobalParams,
  MatrixBusId,
  MatrixMr32State,
  MixerChannel,
  OutputBusTarget,
  ProQBand,
  RoomCaptureFrame,
  WinAudioProfile,
  WinSoundcardMode,
  XtecState,
} from '../types/mixer';
import { resolveAudioLatencyConfig } from '../utils/hardwareProfiles';
import {
  computeChannelFxSendGain,
  computeChannelPreampLinearGain,
  computeDelaySlotDspParams,
  computeFeedbackCutDb,
  computeModulationSlotDspParams,
  computeReverbIrParams,
  computeStereoPeakRmsAndCorrelation,
  computeWaveformPeakRms,
  encodeStereoWavBuffer,
  evaluateGateEnvelope,
  extractMasterProQFilterSpecs,
  faderPctToLinearGain,
  findNearest15BandIndex,
  isMusicDuckTargetChannel,
  linearGainToMeterPct,
  makeSaturationCurve,
  resolveFxSlotCategory,
  resolveInsertSlotsForTarget,
} from '../utils/dspMath';
import { MASTER_DSP_WORKLET_CODE, MASTER_DSP_WORKLET_NAME } from './dspWorkletCode';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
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

export interface ChannelDspChain {
  inputGain: GainNode;
  gateGain: GainNode;
  hpf: BiquadFilterNode;
  lpf: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqLoMid: BiquadFilterNode;
  eqHiMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  eq15Filters: BiquadFilterNode[];
  fbeNotches: BiquadFilterNode[];
  dynEq: BiquadFilterNode;
  deEsser: BiquadFilterNode;
  xtecLowBoost: BiquadFilterNode;
  xtecLowAtt: BiquadFilterNode;
  xtecHigh: BiquadFilterNode;
  shaper: WaveShaperNode;
  trimGain: GainNode;
  comp: DynamicsCompressorNode;
  panner: StereoPannerNode;
  duckGain: GainNode;
  faderGain: GainNode;
  preAnalyser: AnalyserNode;
  analyser: AnalyserNode;
  fx1SendGain: GainNode;
  fx2SendGain: GainNode;
  fx3SendGain: GainNode;
  fx4SendGain: GainNode;
  mon1SendGain: GainNode;
  mon2SendGain: GainNode;
  iem1SendGain: GainNode;
  satKey: string;
  fftData: Uint8Array<ArrayBuffer>;
  postFloatFft: Float32Array<ArrayBuffer>;
  preFftData: Float32Array<ArrayBuffer>;
  preTimeData: Float32Array<ArrayBuffer>;
  gateClosed: boolean;
  gateHoldUntilMs: number;
  lastDuckTarget: number;
  compBypassed: boolean;
  shaperBypassed: boolean;
  rawBypassed: boolean;
  chainSig: string;
  activeMidNodes: AudioNode[];
  lastChainCfg: {
    hpf: boolean;
    lpf: boolean;
    comp: boolean;
    deEsser: boolean;
    eqActive: boolean;
    isFx: boolean;
    fbeCount: number;
    dynEq: boolean;
    xtec: boolean;
    shaper: boolean;
  };
}

export interface MatrixDspChain {
  id: MatrixBusId;
  sumGain: GainNode;
  hpf1: BiquadFilterNode;
  hpf2: BiquadFilterNode;
  lpf1: BiquadFilterNode;
  lpf2: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  delay: DelayNode;
  limiter: DynamicsCompressorNode;
  outGain: GainNode;
  analyser: AnalyserNode;
  fftData: Uint8Array<ArrayBuffer>;
  taps: Map<string, { gains: GainNode[]; srcNodes: AudioNode[] }>;
  routeSig: string;
}

export class MixerAudioEngine {
  ctx: AudioContext | null = null;
  masterBusGain: GainNode | null = null;
  masterHpf: BiquadFilterNode | null = null;
  masterLpf: BiquadFilterNode | null = null;
  masterProQFilters: BiquadFilterNode[] = [];
  masterGeqFilters: BiquadFilterNode[] = [];
  masterSubDelay: DelayNode | null = null;
  masterExciterShelf: BiquadFilterNode | null = null;
  masterSubOctShelf: BiquadFilterNode | null = null;
  masterMidSculpt: BiquadFilterNode | null = null;
  masterPreAnalyser: AnalyserNode | null = null;
  masterCompressor: DynamicsCompressorNode | null = null;
  masterSafetyLimiter: DynamicsCompressorNode | null = null;
  masterPostCompBus: GainNode | null = null;
  private masterTailSig = '00';
  masterWorklet: AudioWorkletNode | null = null;
  masterWorkletActive = false;
  masterLimiterGrDb = 0;
  private lufsRingBuf = new Float64Array(48);
  private lufsRingIdx = 0;
  private lufsRingCount = 0;
  private lufsIntegratedSum = 0;
  private lufsIntegratedCount = 0;
  private gateClosedMapBuf = new Map<number, boolean>();
  private duganActiveSetBuf = new Set<number>();
  private duganEnergiesBuf = new Map<number, number>();
  private fxReverbIrTimer: ReturnType<typeof setTimeout> | null = null;
  private fxPlateIrTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityListenerBound = false;
  private masterTruePeakDb = -70;
  private masterTruePeakHoldDb = -70;
  private masterShortLufs = -70;
  private masterIntLufs = -70;
  private masterPhaseCorr = 1;
  private masterClipEvents = 0;
  private speakerLimitEnabled = true;
  private speakerLimitCeilingDb = -0.5;
  private duganEnabled = false;
  private duganStrengthPct = 85;
  private duganMaxAttenDb = -12;
  private duganChannels: number[] = [1, 2, 3, 4, 5, 6, 7, 8];
  private duganGainMap: Record<number, number> = {};
  private channelDynTelemetry = new Map<number, { dynEqGrDb: number; deEsserGrDb: number }>();
  masterAnalyser: AnalyserNode | null = null;
  masterSplitter: ChannelSplitterNode | null = null;
  masterAnalyserL: AnalyserNode | null = null;
  masterAnalyserR: AnalyserNode | null = null;
  masterFft: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(2048));
  masterFloatFft: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  masterPreFloatFft: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  masterTimeData: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  masterTimeL: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(1024 * 4));
  masterTimeR: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(1024 * 4));

  mon1BusGain: GainNode | null = null;
  mon2BusGain: GainNode | null = null;
  iem1BusGain: GainNode | null = null;
  mon1Analyser: AnalyserNode | null = null;
  mon2Analyser: AnalyserNode | null = null;
  iem1Analyser: AnalyserNode | null = null;
  private auxTimeBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(1024 * 4));
  mtx1Analyser: AnalyserNode | null = null;
  matrixChains = new Map<MatrixBusId, MatrixDspChain>();

  fxSlotInputGains: Record<1 | 2 | 3 | 4, GainNode | null> = { 1: null, 2: null, 3: null, 4: null };
  fxSlotInputAnalysers: Record<1 | 2 | 3 | 4, AnalyserNode | null> = { 1: null, 2: null, 3: null, 4: null };
  private fxInputFfts: Record<1 | 2 | 3 | 4, Uint8Array<ArrayBuffer>> = {
    1: new Uint8Array(new ArrayBuffer(256)),
    2: new Uint8Array(new ArrayBuffer(256)),
    3: new Uint8Array(new ArrayBuffer(256)),
    4: new Uint8Array(new ArrayBuffer(256)),
  };
  private fxInputTimeBufs: Record<1 | 2 | 3 | 4, Float32Array<ArrayBuffer>> = {
    1: new Float32Array(new ArrayBuffer(512 * 4)),
    2: new Float32Array(new ArrayBuffer(512 * 4)),
    3: new Float32Array(new ArrayBuffer(512 * 4)),
    4: new Float32Array(new ArrayBuffer(512 * 4)),
  };
  private fxRouteSignature = '';
  private fxEngineAssignments: Record<1 | 2 | 3 | 4, 'REVERB_A' | 'REVERB_B' | 'DELAY' | 'MOD' | 'BYPASS'> = {
    1: 'REVERB_A',
    2: 'REVERB_B',
    3: 'DELAY',
    4: 'MOD',
  };
  currentBpm = 124;

  fxReverbConvolver: ConvolverNode | null = null;
  fxReverbLayer2Convolver: ConvolverNode | null = null;
  private fxReverbLayer2Connected = false;
  fxReverbLayer2Gain: GainNode | null = null;
  fxReverbPreDelay: DelayNode | null = null;
  fxReverbInGain: GainNode | null = null;
  fxReverbEarlyGain: GainNode | null = null;
  fxReverbHpf: BiquadFilterNode | null = null;
  fxReverbLpf: BiquadFilterNode | null = null;
  fxReverbModDelay: DelayNode | null = null;
  fxReverbModLfo: OscillatorNode | null = null;
  fxReverbModDepth: GainNode | null = null;
  fxReverbSat: WaveShaperNode | null = null;
  fxReverbComp: DynamicsCompressorNode | null = null;
  fxReverbLowShelf: BiquadFilterNode | null = null;
  fxReverbMidPeak: BiquadFilterNode | null = null;
  fxReverbHighShelf: BiquadFilterNode | null = null;
  fxReverbGateGain: GainNode | null = null;
  fxReverbDuckGain: GainNode | null = null;
  fxReverbPanner: StereoPannerNode | null = null;
  fxReverbMsSplitter: ChannelSplitterNode | null = null;
  fxReverbMsSideGain: GainNode | null = null;
  fxReverbMsMerger: ChannelMergerNode | null = null;
  fxReverbWetGain: GainNode | null = null;
  fxReverbAnalyser: AnalyserNode | null = null;
  fxReverbInAnalyser: AnalyserNode | null = null;
  fxDelayDuckGain: GainNode | null = null;
  fxDelayToReverbGain: GainNode | null = null;
  private fxReverbFftBuf = new Uint8Array(new ArrayBuffer(128));
  private fxReverbInBuf = new Float32Array(new ArrayBuffer(512));
  private fxReverbShape: 'normal' | 'plate' | 'gated' | 'reverse' | 'spring' = 'normal';
  private fxReverbGatePct = 14;
  private fxDuckAmountPct = 0;
  private fxDuckAttackMs = 24;
  private fxDuckReleaseMs = 260;
  private fxLastDuckDb = 0;
  private fxLastDryPct = 0;
  private fxReverbIrKey = '';
  fxDelayNode: DelayNode | null = null;
  fxDelayRNode: DelayNode | null = null;
  fxDelayFeedback: GainNode | null = null;
  fxDelayRFeedback: GainNode | null = null;
  fxDelayCrossLtoR: GainNode | null = null;
  fxDelayCrossRtoL: GainNode | null = null;
  fxEchoPreDelay: DelayNode | null = null;
  fxEchoHpf: BiquadFilterNode | null = null;
  fxEchoLpf: BiquadFilterNode | null = null;
  fxEchoWetGain: GainNode | null = null;
  fxEchoDirectGain: GainNode | null = null;
  fxEchoMerger: ChannelMergerNode | null = null;
  fxModInput: GainNode | null = null;
  fxModHpf: BiquadFilterNode | null = null;
  fxChorusDelay: DelayNode | null = null;
  fxModDelayR: DelayNode | null = null;
  fxChorusLfo: OscillatorNode | null = null;
  fxChorusDepth: GainNode | null = null;
  fxModLfoInvertGain: GainNode | null = null;
  fxModFeedbackL: GainNode | null = null;
  fxModFeedbackR: GainNode | null = null;
  fxModMerger: ChannelMergerNode | null = null;
  fxModWetGain: GainNode | null = null;
  fxModDryGain: GainNode | null = null;
  fxModOutBus: GainNode | null = null;
  fxPlateConvolver: ConvolverNode | null = null;
  fxPlatePreDelay: DelayNode | null = null;
  fxPlateHpf: BiquadFilterNode | null = null;
  fxPlateLpf: BiquadFilterNode | null = null;
  fxPlateWetGain: GainNode | null = null;
  private fxPlateIrKey = '';

  chains = new Map<number, ChannelDspChain>();
  micStreams = new Map<
    number,
    {
      stream: MediaStream;
      node: MediaStreamAudioSourceNode | GainNode;
      deviceId?: string;
    }
  >();
  splitInputRoutes = new Map<
    string,
    {
      stream: MediaStream;
      source: MediaStreamAudioSourceNode;
      splitter: ChannelSplitterNode | null;
      gains: GainNode[];
      routedChannels: number[];
      deviceId: string;
      label: string;
      sampleRate: number;
      channelCount: number;
      latencyMs: number;
      splitMode?: WinSoundcardMode;
    }
  >();
  outputSinks = new Map<string, { bus: OutputBusTarget; dest: MediaStreamAudioDestinationNode; audioEl: HTMLAudioElement; gainNode: GainNode }>();
  fileSources = new Map<number, AudioBufferSourceNode>();
  activeFileNames = new Map<number, string>();
  loopbackStream: MediaStream | null = null;
  usbAudioStream: MediaStream | null = null;
  usbAudioSourceNode: MediaStreamAudioSourceNode | null = null;
  usbAudioSplitter: ChannelSplitterNode | null = null;
  preferredSampleRate: 44100 | 48000 = 48000;
  preferredLatencyHint: AudioContextLatencyCategory | number = 'interactive';
  preferredProfile: WinAudioProfile = 'ULTRA_LOW_LATENCY';
  preferredBufferSamples: AudioBufferSize = 0;
  preferredCustomLatencyMs: number | null = null;
  targetLatencyMs = 2.7;
  appliedSampleRate: number | null = null;
  appliedLatencyHint: AudioContextLatencyCategory | number | null = null;
  appliedBufferSamples: AudioBufferSize = 0;
  appliedCustomLatencyMs: number | null = null;
  defaultOutGain: GainNode | null = null;
  defaultDestinationMuted = false;
  driveOutSum: GainNode | null = null;
  driveSubFilter: BiquadFilterNode | null = null;
  driveMidFilter: BiquadFilterNode | null = null;
  private driveUpperSum: GainNode | null = null;
  driveWayGains: Record<DriveWayId, GainNode | null> = { sub: null, mid: null, high: null };
  driveWayDelays: Record<DriveWayId, DelayNode | null> = { sub: null, mid: null, high: null };
  driveAnalysers: Record<DriveWayId, AnalyserNode | null> = { sub: null, mid: null, high: null };
  private driveOutMerger: ChannelMergerNode | null = null;
  private driveSumSplitter: ChannelSplitterNode | null = null;
  private driveWaySplitters: Record<DriveWayId, ChannelSplitterNode | null> = { sub: null, mid: null, high: null };
  private driveRoutingSignature = '';
  private driveTimeBufs: Record<DriveWayId, Float32Array<ArrayBuffer>> = {
    sub: new Float32Array(new ArrayBuffer(256 * 4)),
    mid: new Float32Array(new ArrayBuffer(256 * 4)),
    high: new Float32Array(new ArrayBuffer(256 * 4)),
  };
  private lastDriveRackState: DriveRackState | null = null;
  private duckIdleResetDone = true;
  private customReverbIrActive = false;
  private testGenNode: AudioNode | null = null;
  private testGenGain: GainNode | null = null;
  private testGenMode: 'off' | 'pink' | 'white' | 'sine' | 'sweep' = 'off';
  private testGenTarget: 'MAIN' | 'SUB' | 'MID' | 'HIGH' = 'MAIN';
  private testGenFreq = 1000;
  private testGenLevelDb = -18;
  private testGenSweepTimer: number | null = null;
  channelEqMode: 'PEQ' | 'EQ15' = 'PEQ';
  masterEqMode: 'GEQ31' | 'PROQ' = 'PROQ';
  auxMonTapMode: 'PRE' | 'POST' = 'PRE';
  fxReturnToAuxEnabled = false;
  private lastGeqState: GeqState | null = null;
  private lastProQBands: ProQBand[] | null = null;
  private lastRoomEqActive = false;
  private lastLicenseActivated = true;
  private fxReturnToAuxGains: GainNode[] = [];

  isRecordingWav = false;
  private wavProcessor: ScriptProcessorNode | null = null;
  private wavSinkGain: GainNode | null = null;
  private recordedLeft: Float32Array[] = [];
  private recordedRight: Float32Array[] = [];

  get isAudioRunning(): boolean {
    return Boolean(
      this.micStreams.size > 0 ||
        this.fileSources.size > 0 ||
        this.loopbackStream ||
        this.usbAudioStream ||
        this.testGenMode !== 'off',
    );
  }

  get sampleRate(): number {
    return this.ctx ? this.ctx.sampleRate : 48000;
  }

  ensureInitialized(
    channels: MixerChannel[],
    ctxParams: {
      xtec: XtecState;
      fxRack: FxRackState;
      geq: GeqState;
      global: GlobalParams;
      talkback: boolean;
      monoSum: boolean;
      licenseActivated: boolean;
      bpm: number;
      proQBands?: ProQBand[];
      roomEqActive?: boolean;
      matrixMr32?: MatrixMr32State;
    },
  ): AudioContext {
    this.currentBpm = ctxParams.bpm || 124;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const isAppleMobile =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/i.test(navigator.userAgent || '') ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    try {
      const ctxOptions: AudioContextOptions = { latencyHint: this.preferredLatencyHint };
      // Let iOS/iPadOS run at native hardware rate to avoid software resampler latency
      if (!isAppleMobile || this.preferredProfile === 'WASAPI_44K') {
        ctxOptions.sampleRate = this.preferredSampleRate;
      }
      this.ctx = new AC(ctxOptions);
    } catch {
      try {
        this.ctx = new AC({ latencyHint: this.preferredLatencyHint });
      } catch {
        this.ctx = new AC();
      }
    }

    const ctx = this.ctx;
    ctx.onstatechange = () => {
      if (
        this.ctx === ctx &&
        this.isAudioRunning &&
        (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')
      ) {
        void ctx.resume().catch(() => {});
      }
    };
    if (!this.visibilityListenerBound && typeof document !== 'undefined') {
      this.visibilityListenerBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.ctx && this.isAudioRunning) {
          const st = this.ctx.state as string;
          if (st === 'suspended' || st === 'interrupted') {
            void this.ctx.resume().catch(() => {});
          }
        }
      });
    }
    this.appliedSampleRate = ctx.sampleRate;
    this.appliedLatencyHint = this.preferredLatencyHint;
    this.appliedBufferSamples = this.preferredBufferSamples;
    this.appliedCustomLatencyMs = this.preferredCustomLatencyMs;
    this.masterBusGain = ctx.createGain();
    this.masterBusGain.gain.value = 0.85;

    this.masterPreAnalyser = ctx.createAnalyser();
    this.masterPreAnalyser.fftSize = 2048;
    this.masterPreAnalyser.smoothingTimeConstant = 0.72;

    this.masterHpf = ctx.createBiquadFilter();
    this.masterHpf.type = 'highpass';
    this.masterHpf.frequency.value = 15;

    this.masterLpf = ctx.createBiquadFilter();
    this.masterLpf.type = 'lowpass';
    this.masterLpf.frequency.value = 20000;

    // Master 6-Band Room Pro-Q Biquad Bank
    this.masterProQFilters = Array.from({ length: 6 }, () => {
      const bf = ctx.createBiquadFilter();
      bf.type = 'peaking';
      bf.frequency.value = 1000;
      bf.Q.value = 1.0;
      bf.gain.value = 0;
      return bf;
    });

    // GEQ31 removed to avoid stacked/redundant master EQ filtering
    this.masterGeqFilters = [];

    this.masterSubDelay = ctx.createDelay(0.05);
    this.masterSubDelay.delayTime.value = 0;

    this.masterSubOctShelf = ctx.createBiquadFilter();
    this.masterSubOctShelf.type = 'lowshelf';
    this.masterSubOctShelf.frequency.value = 85;
    this.masterSubOctShelf.gain.value = 0;

    this.masterMidSculpt = ctx.createBiquadFilter();
    this.masterMidSculpt.type = 'peaking';
    this.masterMidSculpt.frequency.value = 700;
    this.masterMidSculpt.Q.value = 1.2;
    this.masterMidSculpt.gain.value = 0;

    this.masterExciterShelf = ctx.createBiquadFilter();
    this.masterExciterShelf.type = 'highshelf';
    this.masterExciterShelf.frequency.value = 5200;
    this.masterExciterShelf.gain.value = 0;

    this.masterCompressor = ctx.createDynamicsCompressor();
    this.masterCompressor.threshold.value = 0;
    this.masterCompressor.knee.value = 18;
    this.masterCompressor.ratio.value = 1;
    this.masterCompressor.attack.value = 0.03;
    this.masterCompressor.release.value = 0.22;

    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 2048;
    this.masterAnalyser.smoothingTimeConstant = 0.72;

    // Independent Monitor / IEM / Matrix summing buses
    this.mon1BusGain = ctx.createGain();
    this.mon1BusGain.gain.value = 0.85;
    this.mon1Analyser = ctx.createAnalyser();
    this.mon1Analyser.fftSize = 1024;
    this.mon1BusGain.connect(this.mon1Analyser);

    this.mon2BusGain = ctx.createGain();
    this.mon2BusGain.gain.value = 0.85;
    this.mon2Analyser = ctx.createAnalyser();
    this.mon2Analyser.fftSize = 1024;
    this.mon2BusGain.connect(this.mon2Analyser);

    this.iem1BusGain = ctx.createGain();
    this.iem1BusGain.gain.value = 0.85;
    this.iem1Analyser = ctx.createAnalyser();
    this.iem1Analyser.fftSize = 1024;
    this.iem1BusGain.connect(this.iem1Analyser);

    // Initialize 6-bus Matrix MR32 DSP chains (Crosspoint Sum -> HPF 12/24 -> LPF 12/24 -> 3-Band PEQ -> Delay -> Limiter -> Output)
    this.matrixChains.clear();
    ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).forEach((mId) => {
      const sumGain = ctx.createGain();
      sumGain.gain.value = 1.0;

      const hpf1 = ctx.createBiquadFilter();
      hpf1.type = 'highpass';
      hpf1.frequency.value = 30;
      const hpf2 = ctx.createBiquadFilter();
      hpf2.type = 'highpass';
      hpf2.frequency.value = 30;

      const lpf1 = ctx.createBiquadFilter();
      lpf1.type = 'lowpass';
      lpf1.frequency.value = 20000;
      const lpf2 = ctx.createBiquadFilter();
      lpf2.type = 'lowpass';
      lpf2.frequency.value = 20000;

      const eqLow = ctx.createBiquadFilter();
      eqLow.type = 'lowshelf';
      eqLow.frequency.value = 85;
      eqLow.gain.value = 0;

      const eqMid = ctx.createBiquadFilter();
      eqMid.type = 'peaking';
      eqMid.frequency.value = 850;
      eqMid.Q.value = 1.2;
      eqMid.gain.value = 0;

      const eqHigh = ctx.createBiquadFilter();
      eqHigh.type = 'highshelf';
      eqHigh.frequency.value = 6500;
      eqHigh.gain.value = 0;

      const delay = ctx.createDelay(0.25);
      delay.delayTime.value = 0;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.ratio.value = 20;
      limiter.knee.value = 2;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      const outGain = ctx.createGain();
      outGain.gain.value = 1.0;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;

      sumGain.connect(hpf1);
      hpf1.connect(hpf2);
      hpf2.connect(lpf1);
      lpf1.connect(lpf2);
      lpf2.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqHigh);
      eqHigh.connect(delay);
      delay.connect(limiter);
      limiter.connect(outGain);
      outGain.connect(analyser);

      this.matrixChains.set(mId, {
        id: mId,
        sumGain,
        hpf1,
        hpf2,
        lpf1,
        lpf2,
        eqLow,
        eqMid,
        eqHigh,
        delay,
        limiter,
        outGain,
        analyser,
        fftData: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
        taps: new Map(),
        routeSig: '',
      });
    });
    this.mtx1Analyser = this.matrixChains.get(1)?.analyser ?? null;

    this.masterBusGain.connect(this.masterPreAnalyser);
    this.masterBusGain.connect(this.masterHpf);
    this.masterHpf.connect(this.masterLpf);
    let mTail: AudioNode = this.masterLpf;
    this.masterProQFilters.forEach((pqf) => {
      mTail.connect(pqf);
      mTail = pqf;
    });
    this.masterGeqFilters.forEach((gf) => {
      mTail.connect(gf);
      mTail = gf;
    });
    mTail.connect(this.masterSubDelay);
    this.masterPostCompBus = ctx.createGain();
    this.masterPostCompBus.gain.value = 1;
    this.masterTailSig = '00';
    // Fallback safety brickwall limiter active whenever AudioWorklet is unavailable or still loading
    this.masterSafetyLimiter = ctx.createDynamicsCompressor();
    this.masterSafetyLimiter.threshold.value = this.speakerLimitEnabled ? this.speakerLimitCeilingDb : 0;
    this.masterSafetyLimiter.knee.value = 0;
    this.masterSafetyLimiter.ratio.value = this.speakerLimitEnabled ? 20 : 1;
    this.masterSafetyLimiter.attack.value = 0.002;
    this.masterSafetyLimiter.release.value = 0.08;
    // Bypass inactive master insert tone EQ & compressor by default for a clean transparent main bus
    this.masterSubDelay.connect(this.masterPostCompBus);
    this.masterPostCompBus.connect(this.masterSafetyLimiter);
    this.masterSafetyLimiter.connect(this.masterAnalyser);
    this.defaultOutGain = ctx.createGain();
    this.defaultOutGain.gain.value = this.defaultDestinationMuted ? 0 : 1;

    // Complementary 3-Way Drive Crossover (SUB <90Hz, MID 90-2.5kHz, HIGH >2.5kHz)
    // Exact algebraic unity sum: sub + mid + ((x - sub) - mid) === x
    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = DRIVE_CROSSOVER_HZ.subMid;
    subFilter.Q.value = -6.02;

    const subInvert = ctx.createGain();
    subInvert.gain.value = -1;

    const upperSum = ctx.createGain();
    upperSum.gain.value = 1;
    this.driveUpperSum = upperSum;

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'lowpass';
    midFilter.frequency.value = DRIVE_CROSSOVER_HZ.midHigh;
    midFilter.Q.value = -6.02;
    this.driveSubFilter = subFilter;
    this.driveMidFilter = midFilter;

    const midInvert = ctx.createGain();
    midInvert.gain.value = -1;

    const highSum = ctx.createGain();
    highSum.gain.value = 1;

    const driveOutSum = ctx.createGain();
    driveOutSum.gain.value = 1;
    this.driveOutSum = driveOutSum;

    // Pre-wire internal crossover graph; only tap masterAnalyser into it when Drive is non-unity or discrete
    subFilter.connect(subInvert);
    subInvert.connect(upperSum);

    upperSum.connect(midFilter);
    upperSum.connect(highSum);
    midFilter.connect(midInvert);
    midInvert.connect(highSum);

    const bandSources: Record<DriveWayId, AudioNode> = {
      sub: subFilter,
      mid: midFilter,
      high: highSum,
    };

    DRIVE_WAY_IDS.forEach((wayId) => {
      const g = ctx.createGain();
      g.gain.value = 1;
      const dly = ctx.createDelay(0.1);
      dly.delayTime.value = 0;
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.72;
      bandSources[wayId].connect(dly);
      dly.connect(g);
      g.connect(driveOutSum);
      g.connect(an);
      this.driveWayDelays[wayId] = dly;
      this.driveWayGains[wayId] = g;
      this.driveAnalysers[wayId] = an;
    });

    // Direct clean bypass on Main L/R by default (zero crossover phase smear / comb-filtering)
    this.driveRoutingSignature = 'bypass';
    this.masterAnalyser.connect(this.defaultOutGain);
    this.defaultOutGain.connect(ctx.destination);
    if (this.lastDriveRackState) {
      this.updateDriveRack(this.lastDriveRackState);
    }

    this.masterSplitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser();
    this.masterAnalyserL.fftSize = 1024;
    this.masterAnalyserR = ctx.createAnalyser();
    this.masterAnalyserR.fftSize = 1024;
    this.masterAnalyser.connect(this.masterSplitter);
    this.masterSplitter.connect(this.masterAnalyserL, 0);
    this.masterSplitter.connect(this.masterAnalyserR, 1);

    // Asynchronously load AudioWorkletNode for sample-accurate True-Peak Limiter, Width, Transients & Clipper
    if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
      const blob = new Blob([MASTER_DSP_WORKLET_CODE], { type: 'application/javascript' });
      const workletUrl = URL.createObjectURL(blob);
      ctx.audioWorklet
        .addModule(workletUrl)
        .then(() => {
          URL.revokeObjectURL(workletUrl);
          if (!this.ctx || !this.masterPostCompBus || !this.masterAnalyser) return;
          const node = new AudioWorkletNode(this.ctx, MASTER_DSP_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          try {
            this.masterPostCompBus.disconnect(this.masterAnalyser);
          } catch {
            // ignore
          }
          if (this.masterSafetyLimiter) {
            try {
              this.masterPostCompBus.disconnect(this.masterSafetyLimiter);
              this.masterSafetyLimiter.disconnect(this.masterAnalyser);
            } catch {
              // ignore
            }
          }
          this.masterPostCompBus.connect(node);
          node.connect(this.masterAnalyser);
          node.port.onmessage = (ev: MessageEvent) => {
            const data = ev.data as { type?: string; limGrDb?: number } | null;
            if (data?.type === 'telemetry' && typeof data.limGrDb === 'number' && Number.isFinite(data.limGrDb)) {
              this.masterLimiterGrDb = Math.max(-24, Math.min(0, data.limGrDb));
            }
          };
          node.onprocessorerror = () => {
            if (this.masterWorklet !== node) return;
            try {
              this.masterPostCompBus?.disconnect(node);
            } catch {
              // ignore
            }
            try {
              node.disconnect();
            } catch {
              // ignore
            }
            if (this.masterPostCompBus && this.masterAnalyser) {
              if (this.masterSafetyLimiter) {
                try {
                  this.masterPostCompBus.connect(this.masterSafetyLimiter);
                  this.masterSafetyLimiter.connect(this.masterAnalyser);
                } catch {
                  // ignore
                }
              } else {
                try {
                  this.masterPostCompBus.connect(this.masterAnalyser);
                } catch {
                  // ignore
                }
              }
            }
            this.masterWorklet = null;
            this.masterWorkletActive = false;
          };
          this.masterWorklet = node;
          this.masterWorkletActive = true;
          this.hydratePersistedConsoleDsp();
        })
        .catch(() => {
          URL.revokeObjectURL(workletUrl);
          this.masterWorkletActive = false;
        });
    }

    this.fxSlotInputGains = {
      1: ctx.createGain(),
      2: ctx.createGain(),
      3: ctx.createGain(),
      4: ctx.createGain(),
    };
    ([1, 2, 3, 4] as const).forEach((sid) => {
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.7;
      this.fxSlotInputGains[sid]!.connect(an);
      this.fxSlotInputAnalysers[sid] = an;
      this.fxInputFfts[sid] = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
      this.fxInputTimeBufs[sid] = new Float32Array(new ArrayBuffer(an.fftSize * 4));
    });
    this.fxRouteSignature = '';

    // Engine A: Main Studio Reverb (In Gain → PreDelay → Early/Tail + Layer 2 + Mod + Sat + Comp + Gate + Analyser)
    this.fxReverbPreDelay = ctx.createDelay(0.25);
    this.fxReverbPreDelay.delayTime.value = 0.025;
    this.fxReverbInGain = ctx.createGain();
    this.fxReverbInGain.gain.value = 1.0;
    this.fxReverbHpf = ctx.createBiquadFilter();
    this.fxReverbHpf.type = 'highpass';
    this.fxReverbHpf.frequency.value = 95;
    this.fxReverbConvolver = ctx.createConvolver();
    this.fxReverbConvolver.buffer = this.createImpulseResponse(2.2, 2.6, 'normal');
    this.fxReverbIrKey = '2.20_2.60_normal';
    this.fxReverbLayer2Convolver = ctx.createConvolver();
    this.fxReverbLayer2Convolver.buffer = this.createImpulseResponse(1.4, 2.2, 'plate');
    this.fxReverbLayer2Gain = ctx.createGain();
    this.fxReverbLayer2Gain.gain.value = 0;
    this.fxReverbEarlyGain = ctx.createGain();
    // Default 0 prevents leaking a 34ms LFO-modulated copy of raw dry vocal back into Master (comb-filtering)
    this.fxReverbEarlyGain.gain.value = 0;
    this.fxReverbModDelay = ctx.createDelay(0.06);
    this.fxReverbModDelay.delayTime.value = 0.002;
    this.fxReverbModLfo = ctx.createOscillator();
    this.fxReverbModLfo.type = 'sine';
    this.fxReverbModLfo.frequency.value = 0.65;
    this.fxReverbModDepth = ctx.createGain();
    this.fxReverbModDepth.gain.value = 0;
    this.fxReverbModLfo.connect(this.fxReverbModDepth);
    this.fxReverbModDepth.connect(this.fxReverbModDelay.delayTime);
    this.fxReverbModLfo.start();
    this.fxReverbLpf = ctx.createBiquadFilter();
    this.fxReverbLpf.type = 'lowpass';
    this.fxReverbLpf.frequency.value = 11500;
    this.fxReverbSat = ctx.createWaveShaper();
    // Bypass curve (null) avoids unnecessary waveshaping on the reverb tail when drive is 0
    this.fxReverbSat.curve = null;
    this.fxReverbComp = ctx.createDynamicsCompressor();
    this.fxReverbComp.threshold.value = -6;
    this.fxReverbComp.ratio.value = 1.5;
    this.fxReverbComp.attack.value = 0.015;
    this.fxReverbComp.release.value = 0.18;
    this.fxReverbGateGain = ctx.createGain();
    this.fxReverbGateGain.gain.value = 1.0;
    this.fxReverbWetGain = ctx.createGain();
    this.fxReverbWetGain.gain.value = 0.62;
    this.fxReverbAnalyser = ctx.createAnalyser();
    this.fxReverbAnalyser.fftSize = 256;
    this.fxReverbAnalyser.smoothingTimeConstant = 0.72;
    this.fxReverbFftBuf = new Uint8Array(new ArrayBuffer(this.fxReverbAnalyser.frequencyBinCount));

    this.fxReverbLowShelf = ctx.createBiquadFilter();
    this.fxReverbLowShelf.type = 'lowshelf';
    this.fxReverbLowShelf.frequency.value = 280;
    this.fxReverbLowShelf.gain.value = 0;
    this.fxReverbMidPeak = ctx.createBiquadFilter();
    this.fxReverbMidPeak.type = 'peaking';
    this.fxReverbMidPeak.frequency.value = 2200;
    this.fxReverbMidPeak.Q.value = 0.9;
    this.fxReverbMidPeak.gain.value = 0;
    this.fxReverbHighShelf = ctx.createBiquadFilter();
    this.fxReverbHighShelf.type = 'highshelf';
    this.fxReverbHighShelf.frequency.value = 6000;
    this.fxReverbHighShelf.gain.value = 0;
    this.fxReverbDuckGain = ctx.createGain();
    this.fxReverbDuckGain.gain.value = 1.0;
    this.fxReverbPanner = ctx.createStereoPanner();
    this.fxReverbPanner.pan.value = 0;

    // True Mid/Side stereo width stage (0% mono .. 100% normal .. 200% wide)
    this.fxReverbMsSplitter = ctx.createChannelSplitter(2);
    const msMidSumL = ctx.createGain();
    const msMidSumR = ctx.createGain();
    msMidSumL.gain.value = 0.5;
    msMidSumR.gain.value = 0.5;
    const msSideL = ctx.createGain();
    const msSideR = ctx.createGain();
    msSideL.gain.value = 0.5;
    msSideR.gain.value = -0.5;
    this.fxReverbMsSideGain = ctx.createGain();
    this.fxReverbMsSideGain.gain.value = 1.0;
    const msSideInv = ctx.createGain();
    msSideInv.gain.value = -1.0;
    this.fxReverbMsMerger = ctx.createChannelMerger(2);

    this.fxReverbMsSplitter.connect(msMidSumL, 0);
    this.fxReverbMsSplitter.connect(msMidSumR, 1);
    this.fxReverbMsSplitter.connect(msSideL, 0);
    this.fxReverbMsSplitter.connect(msSideR, 1);
    msSideL.connect(this.fxReverbMsSideGain);
    msSideR.connect(this.fxReverbMsSideGain);
    this.fxReverbMsSideGain.connect(msSideInv);
    msMidSumL.connect(this.fxReverbMsMerger, 0, 0);
    msMidSumR.connect(this.fxReverbMsMerger, 0, 0);
    this.fxReverbMsSideGain.connect(this.fxReverbMsMerger, 0, 0);
    msMidSumL.connect(this.fxReverbMsMerger, 0, 1);
    msMidSumR.connect(this.fxReverbMsMerger, 0, 1);
    msSideInv.connect(this.fxReverbMsMerger, 0, 1);

    this.fxReverbInAnalyser = ctx.createAnalyser();
    this.fxReverbInAnalyser.fftSize = 256;
    this.fxReverbInBuf = new Float32Array(new ArrayBuffer(this.fxReverbInAnalyser.fftSize * 4));
    this.fxDelayDuckGain = ctx.createGain();
    this.fxDelayDuckGain.gain.value = 1.0;
    this.fxDelayToReverbGain = ctx.createGain();
    this.fxDelayToReverbGain.gain.value = 0;

    this.fxReverbPreDelay.connect(this.fxReverbInGain);
    this.fxReverbInGain.connect(this.fxReverbInAnalyser);
    this.fxReverbInGain.connect(this.fxReverbHpf);
    this.fxReverbHpf.connect(this.fxReverbConvolver);
    // Layer 2 convolver is lazily connected in setReverbStudioParams when layer2MixPct > 0
    this.fxReverbLayer2Connected = false;
    this.fxReverbHpf.connect(this.fxReverbEarlyGain);
    this.fxReverbConvolver.connect(this.fxReverbModDelay);
    this.fxReverbLayer2Convolver.connect(this.fxReverbLayer2Gain);
    this.fxReverbLayer2Gain.connect(this.fxReverbModDelay);
    this.fxReverbEarlyGain.connect(this.fxReverbModDelay);
    this.fxReverbModDelay.connect(this.fxReverbLpf);
    this.fxReverbLpf.connect(this.fxReverbLowShelf);
    this.fxReverbLowShelf.connect(this.fxReverbMidPeak);
    this.fxReverbMidPeak.connect(this.fxReverbHighShelf);
    this.fxReverbHighShelf.connect(this.fxReverbSat);
    this.fxReverbSat.connect(this.fxReverbComp);
    this.fxReverbComp.connect(this.fxReverbGateGain);
    this.fxReverbGateGain.connect(this.fxReverbDuckGain);
    this.fxReverbDuckGain.connect(this.fxReverbPanner);
    this.fxReverbPanner.connect(this.fxReverbMsSplitter);
    this.fxReverbMsMerger.connect(this.fxReverbWetGain);
    this.fxReverbWetGain.connect(this.fxReverbAnalyser);
    this.fxDelayToReverbGain.connect(this.fxReverbPreDelay);

    // Engine C: True Stereo Delay + Cross-Feedback
    this.fxEchoPreDelay = ctx.createDelay(0.25);
    this.fxEchoPreDelay.delayTime.value = 0.01;
    this.fxEchoHpf = ctx.createBiquadFilter();
    this.fxEchoHpf.type = 'highpass';
    this.fxEchoHpf.frequency.value = 80;
    this.fxEchoLpf = ctx.createBiquadFilter();
    this.fxEchoLpf.type = 'lowpass';
    this.fxEchoLpf.frequency.value = 12000;

    this.fxDelayNode = ctx.createDelay(2.0);
    this.fxDelayNode.delayTime.value = 0.23;
    this.fxDelayRNode = ctx.createDelay(2.0);
    this.fxDelayRNode.delayTime.value = 0.253;
    this.fxDelayFeedback = ctx.createGain();
    this.fxDelayFeedback.gain.value = 0.55;
    this.fxDelayRFeedback = ctx.createGain();
    this.fxDelayRFeedback.gain.value = 0.55;
    this.fxDelayCrossLtoR = ctx.createGain();
    this.fxDelayCrossLtoR.gain.value = 0.14;
    this.fxDelayCrossRtoL = ctx.createGain();
    this.fxDelayCrossRtoL.gain.value = 0.14;
    this.fxEchoWetGain = ctx.createGain();
    this.fxEchoWetGain.gain.value = 1.0;
    this.fxEchoDirectGain = ctx.createGain();
    // Keep 0 on init so Send/Return FX2 can never leak a delayed dry copy onto Master (comb-filtering / hollow barrel sound)
    this.fxEchoDirectGain.gain.value = 0;
    this.fxEchoMerger = ctx.createChannelMerger(2);

    this.fxEchoPreDelay.connect(this.fxEchoHpf);
    this.fxEchoHpf.connect(this.fxEchoLpf);
    this.fxEchoLpf.connect(this.fxDelayNode);
    this.fxEchoLpf.connect(this.fxDelayRNode);
    this.fxDelayNode.connect(this.fxDelayFeedback);
    this.fxDelayFeedback.connect(this.fxDelayNode);
    this.fxDelayRNode.connect(this.fxDelayRFeedback);
    this.fxDelayRFeedback.connect(this.fxDelayRNode);
    // Stereo Cross-Feedback L <-> R
    this.fxDelayNode.connect(this.fxDelayCrossLtoR);
    this.fxDelayCrossLtoR.connect(this.fxDelayRNode);
    this.fxDelayRNode.connect(this.fxDelayCrossRtoL);
    this.fxDelayCrossRtoL.connect(this.fxDelayNode);
    this.fxDelayNode.connect(this.fxEchoMerger, 0, 0);
    this.fxDelayRNode.connect(this.fxEchoMerger, 0, 1);
    this.fxEchoMerger.connect(this.fxEchoWetGain);
    this.fxEchoPreDelay.connect(this.fxEchoDirectGain);

    // Engine D: True Stereo Modulation (Chorus / Flanger / Phaser / Dual Pitch)
    this.fxModInput = ctx.createGain();
    this.fxModInput.gain.value = 1.0;
    this.fxModHpf = ctx.createBiquadFilter();
    this.fxModHpf.type = 'highpass';
    this.fxModHpf.frequency.value = 95;
    this.fxChorusDelay = ctx.createDelay(0.08);
    this.fxChorusDelay.delayTime.value = 0.014;
    this.fxModDelayR = ctx.createDelay(0.08);
    this.fxModDelayR.delayTime.value = 0.014;
    this.fxChorusLfo = ctx.createOscillator();
    this.fxChorusLfo.type = 'sine';
    this.fxChorusLfo.frequency.value = 0.85;
    this.fxChorusDepth = ctx.createGain();
    this.fxChorusDepth.gain.value = 0.0035;
    this.fxModLfoInvertGain = ctx.createGain();
    this.fxModLfoInvertGain.gain.value = -0.5;
    this.fxModFeedbackL = ctx.createGain();
    this.fxModFeedbackL.gain.value = 0;
    this.fxModFeedbackR = ctx.createGain();
    this.fxModFeedbackR.gain.value = 0;
    this.fxModMerger = ctx.createChannelMerger(2);
    this.fxModWetGain = ctx.createGain();
    this.fxModWetGain.gain.value = 0.72;
    this.fxModDryGain = ctx.createGain();
    this.fxModDryGain.gain.value = 0;
    this.fxModOutBus = ctx.createGain();
    this.fxModOutBus.gain.value = 1.0;

    this.fxModInput.connect(this.fxModHpf);
    this.fxModHpf.connect(this.fxChorusDelay);
    this.fxModHpf.connect(this.fxModDelayR);
    this.fxChorusLfo.connect(this.fxChorusDepth);
    this.fxChorusDepth.connect(this.fxChorusDelay.delayTime);
    this.fxChorusDepth.connect(this.fxModLfoInvertGain);
    this.fxModLfoInvertGain.connect(this.fxModDelayR.delayTime);
    this.fxChorusDelay.connect(this.fxModFeedbackL);
    this.fxModFeedbackL.connect(this.fxChorusDelay);
    this.fxModDelayR.connect(this.fxModFeedbackR);
    this.fxModFeedbackR.connect(this.fxModDelayR);
    this.fxChorusDelay.connect(this.fxModMerger, 0, 0);
    this.fxModDelayR.connect(this.fxModMerger, 0, 1);
    this.fxModMerger.connect(this.fxModWetGain);
    this.fxModWetGain.connect(this.fxModOutBus);
    this.fxModInput.connect(this.fxModDryGain);
    this.fxModDryGain.connect(this.fxModOutBus);
    this.fxChorusLfo.start();

    // Engine B: Secondary Reverb (Hall / Plate / Room)
    this.fxPlatePreDelay = ctx.createDelay(0.2);
    this.fxPlatePreDelay.delayTime.value = 0.014;
    this.fxPlateHpf = ctx.createBiquadFilter();
    this.fxPlateHpf.type = 'highpass';
    this.fxPlateHpf.frequency.value = 90;
    this.fxPlateConvolver = ctx.createConvolver();
    this.fxPlateConvolver.buffer = this.createImpulseResponse(1.5, 3.1);
    this.fxPlateIrKey = '1.50_3.10';
    this.fxPlateLpf = ctx.createBiquadFilter();
    this.fxPlateLpf.type = 'lowpass';
    this.fxPlateLpf.frequency.value = 11000;
    this.fxPlateWetGain = ctx.createGain();
    this.fxPlateWetGain.gain.value = 1.0;
    this.fxPlatePreDelay.connect(this.fxPlateHpf);
    this.fxPlateHpf.connect(this.fxPlateConvolver);
    this.fxPlateConvolver.connect(this.fxPlateLpf);
    this.fxPlateLpf.connect(this.fxPlateWetGain);

    channels
      .filter((c) => c.kind === 'input' || c.kind === 'fx')
      .forEach((ch) => {
        const inputGain = ctx.createGain();
        const gateGain = ctx.createGain();
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';

        const eqLow = ctx.createBiquadFilter();
        eqLow.type = ch.kind === 'fx' ? 'peaking' : 'lowshelf';
        if (ch.kind === 'fx') eqLow.Q.value = 1.0;
        const eqLoMid = ctx.createBiquadFilter();
        eqLoMid.type = 'peaking';
        eqLoMid.Q.value = 1.4;
        const eqHiMid = ctx.createBiquadFilter();
        eqHiMid.type = 'peaking';
        eqHiMid.Q.value = 1.4;
        const eqHigh = ctx.createBiquadFilter();
        eqHigh.type = 'highshelf';

        const eq15Filters = CH_15_EQ_FREQS.map((freq) => {
          const f = ctx.createBiquadFilter();
          f.type = 'peaking';
          f.frequency.value = freq;
          f.Q.value = 2.0;
          f.gain.value = 0;
          return f;
        });

        const fbeNotches = Array.from({ length: 8 }, () => {
          const nf = ctx.createBiquadFilter();
          nf.type = 'peaking';
          nf.frequency.value = 1000;
          nf.Q.value = 12;
          nf.gain.value = 0;
          return nf;
        });

        const dynEq = ctx.createBiquadFilter();
        dynEq.type = 'peaking';
        dynEq.frequency.value = 2800;
        dynEq.Q.value = 2.2;
        dynEq.gain.value = 0;

        const deEsser = ctx.createBiquadFilter();
        deEsser.type = 'peaking';
        deEsser.frequency.value = 6500;
        deEsser.Q.value = 2.4;
        deEsser.gain.value = 0;

        const xtecLowBoost = ctx.createBiquadFilter();
        xtecLowBoost.type = 'lowshelf';
        const xtecLowAtt = ctx.createBiquadFilter();
        xtecLowAtt.type = 'peaking';
        xtecLowAtt.Q.value = 1.4;
        const xtecHigh = ctx.createBiquadFilter();
        xtecHigh.type = 'highshelf';

        const shaper = ctx.createWaveShaper();
        shaper.oversample = 'none';
        const trimGain = ctx.createGain();

        const comp = ctx.createDynamicsCompressor();
        comp.ratio.value = 4;
        comp.attack.value = 0.008;
        comp.release.value = 0.14;

        const panner = ctx.createStereoPanner();
        const duckGain = ctx.createGain();
        duckGain.gain.value = 1.0;
        const faderGain = ctx.createGain();
        const preAnalyser = ctx.createAnalyser();
        preAnalyser.fftSize = 1024;
        preAnalyser.smoothingTimeConstant = 0.7;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.72;

        const fx1SendGain = ctx.createGain();
        const fx2SendGain = ctx.createGain();
        const fx3SendGain = ctx.createGain();
        const fx4SendGain = ctx.createGain();
        const mon1SendGain = ctx.createGain();
        const mon2SendGain = ctx.createGain();
        const iem1SendGain = ctx.createGain();

        // Fixed pre-tap & post-trim tail synced with Sơ đồ liên kết Mixer:
        // INPUT/PREAMP(inputGain) -> [dynamic active chain] -> trimGain -> duckGain -> FADER CH -> PAN -> MAIN L/R
        inputGain.connect(preAnalyser);
        gateGain.gain.value = 1;
        inputGain.connect(gateGain);
        gateGain.connect(trimGain);

        trimGain.connect(duckGain);
        duckGain.connect(faderGain);
        faderGain.connect(panner);
        panner.connect(analyser);
        analyser.connect(this.masterBusGain!);

        if (ch.kind === 'input') {
          // Branch 2: FX SEND (POST-FADER)
          faderGain.connect(fx1SendGain);
          fx1SendGain.connect(this.fxSlotInputGains[1]!);
          faderGain.connect(fx2SendGain);
          fx2SendGain.connect(this.fxSlotInputGains[2]!);
          faderGain.connect(fx3SendGain);
          fx3SendGain.connect(this.fxSlotInputGains[3]!);
          faderGain.connect(fx4SendGain);
          fx4SendGain.connect(this.fxSlotInputGains[4]!);

          // Branch 3: AUX / MON SEND (PRE or POST switchable)
          const tapNode = this.auxMonTapMode === 'POST' ? faderGain : trimGain;
          tapNode.connect(mon1SendGain);
          mon1SendGain.connect(this.mon1BusGain!);
          tapNode.connect(mon2SendGain);
          mon2SendGain.connect(this.mon2BusGain!);
          tapNode.connect(iem1SendGain);
          iem1SendGain.connect(this.iem1BusGain!);
        } else if (ch.kind === 'fx') {
          // Optional FX -> AUX/MON Return (default OFF: single return path to MAIN L/R only)
          const fxAuxG = ctx.createGain();
          fxAuxG.gain.value = this.fxReturnToAuxEnabled ? 0.35 : 0;
          faderGain.connect(fxAuxG);
          fxAuxG.connect(this.mon1BusGain!);
          fxAuxG.connect(this.mon2BusGain!);
          fxAuxG.connect(this.iem1BusGain!);
          this.fxReturnToAuxGains.push(fxAuxG);
        }

        this.chains.set(ch.id, {
          inputGain,
          gateGain,
          hpf,
          lpf,
          eqLow,
          eqLoMid,
          eqHiMid,
          eqHigh,
          eq15Filters,
          fbeNotches,
          dynEq,
          deEsser,
          xtecLowBoost,
          xtecLowAtt,
          xtecHigh,
          shaper,
          trimGain,
          comp,
          panner,
          duckGain,
          faderGain,
          preAnalyser,
          analyser,
          fx1SendGain,
          fx2SendGain,
          fx3SendGain,
          fx4SendGain,
          mon1SendGain,
          mon2SendGain,
          iem1SendGain,
          satKey: '',
          fftData: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
          postFloatFft: new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4)),
          preFftData: new Float32Array(new ArrayBuffer(preAnalyser.frequencyBinCount * 4)),
          preTimeData: new Float32Array(new ArrayBuffer(preAnalyser.fftSize * 4)),
          gateClosed: false,
          gateHoldUntilMs: 0,
          lastDuckTarget: 1.0,
          compBypassed: true,
          shaperBypassed: true,
          rawBypassed: true,
          chainSig: 'raw',
          activeMidNodes: [gateGain],
          lastChainCfg: {
            hpf: false,
            lpf: false,
            comp: false,
            deEsser: false,
            eqActive: false,
            isFx: ch.kind === 'fx',
            fbeCount: 0,
            dynEq: false,
            xtec: false,
            shaper: false,
          },
        });
      });

    this.syncDynamicFxRouting(ctxParams.fxRack);
    this.updateAllChannels(channels, ctxParams);
    if (ctxParams.matrixMr32) {
      this.updateMatrixMr32(ctxParams.matrixMr32, channels, ctxParams.licenseActivated);
    }
    return ctx;
  }

  private syncDynamicFxRouting(fxRack: FxRackState) {
    if (!this.ctx) return;
    const desired: Record<1 | 2 | 3 | 4, 'REVERB_A' | 'REVERB_B' | 'DELAY' | 'MOD' | 'BYPASS'> = {
      1: 'BYPASS',
      2: 'BYPASS',
      3: 'BYPASS',
      4: 'BYPASS',
    };
    const used = new Set<string>();
    const slotsToBind: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

    for (const sid of slotsToBind) {
      const slot = fxRack.slots[sid];
      if (!slot || slot.routeMode === 'INSERT_CH') continue;
      const cat = resolveFxSlotCategory(X32_PLUGIN_CATALOG, slot.engine || '');
      if (cat === 'REVERB') {
        if (!used.has('REVERB_A')) {
          desired[sid] = 'REVERB_A';
          used.add('REVERB_A');
        } else if (!used.has('REVERB_B')) {
          desired[sid] = 'REVERB_B';
          used.add('REVERB_B');
        }
      } else if (cat === 'DELAY') {
        if (!used.has('DELAY')) {
          desired[sid] = 'DELAY';
          used.add('DELAY');
        }
      } else if (cat === 'MODULATION') {
        if (!used.has('MOD')) {
          desired[sid] = 'MOD';
          used.add('MOD');
        }
      }
    }

    const sig = slotsToBind.map((sid) => `${sid}:${desired[sid]}`).join('|');
    if (this.fxRouteSignature === sig) return;
    this.fxRouteSignature = sig;
    this.fxEngineAssignments = desired;

    // Safely disconnect FX slot input bridges (preserving dedicated Send IN analysers) before rewiring
    for (const sid of slotsToBind) {
      const inBus = this.fxSlotInputGains[sid];
      if (!inBus) continue;
      try {
        inBus.disconnect();
      } catch {
        // ignore
      }
      if (this.fxSlotInputAnalysers[sid]) {
        try {
          inBus.connect(this.fxSlotInputAnalysers[sid]!);
        } catch {
          // ignore
        }
      }
    }
    const engineOuts: (AudioNode | null)[] = [
      this.fxReverbWetGain,
      this.fxPlateWetGain,
      this.fxEchoWetGain,
      this.fxEchoDirectGain,
      this.fxModOutBus,
      this.fxDelayDuckGain,
    ];
    for (const outNode of engineOuts) {
      try {
        outNode?.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.fxReverbWetGain && this.fxReverbAnalyser) {
      this.fxReverbWetGain.connect(this.fxReverbAnalyser);
    }
    if (this.fxEchoWetGain && this.fxDelayToReverbGain) {
      this.fxEchoWetGain.connect(this.fxDelayToReverbGain);
    }

    const retMap: Record<1 | 2 | 3 | 4, ChannelDspChain | undefined> = {
      1: this.chains.get(FX1_CH_ID),
      2: this.chains.get(FX2_CH_ID),
      3: this.chains.get(FX3_CH_ID),
      4: this.chains.get(FX4_CH_ID),
    };

    for (const sid of slotsToBind) {
      const inBus = this.fxSlotInputGains[sid];
      const retChain = retMap[sid];
      if (!inBus || !retChain) continue;
      const eng = desired[sid];
      if (eng === 'REVERB_A' && this.fxReverbPreDelay && this.fxReverbWetGain) {
        inBus.connect(this.fxReverbPreDelay);
        this.fxReverbWetGain.connect(retChain.inputGain);
      } else if (eng === 'REVERB_B' && this.fxPlatePreDelay && this.fxPlateWetGain) {
        inBus.connect(this.fxPlatePreDelay);
        this.fxPlateWetGain.connect(retChain.inputGain);
      } else if (eng === 'DELAY' && this.fxEchoPreDelay && this.fxEchoWetGain && this.fxEchoDirectGain) {
        inBus.connect(this.fxEchoPreDelay);
        if (this.fxDelayDuckGain) {
          this.fxEchoWetGain.connect(this.fxDelayDuckGain);
          this.fxDelayDuckGain.connect(retChain.inputGain);
        } else {
          this.fxEchoWetGain.connect(retChain.inputGain);
        }
        this.fxEchoDirectGain.connect(retChain.inputGain);
      } else if (eng === 'MOD' && this.fxModInput && this.fxModOutBus) {
        inBus.connect(this.fxModInput);
        this.fxModOutBus.connect(retChain.inputGain);
      } else {
        inBus.connect(retChain.inputGain);
      }
    }
  }

  private makeSoftClipCurve(drive01: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buf = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buf);
    const k = 1 + Math.max(0, Math.min(1, drive01)) * 18;
    const norm = Math.tanh(k);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * k) / norm;
    }
    return curve;
  }

  createImpulseResponse(
    seconds = 2.2,
    decay = 2.5,
    shape: 'normal' | 'plate' | 'gated' | 'reverse' | 'spring' = 'normal',
  ): AudioBuffer | null {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const clampedSec = Math.max(0.25, Math.min(3.8, Number.isFinite(seconds) ? seconds : 2.2));
    const len = Math.max(128, Math.floor(rate * clampedSec));
    const impulse = this.ctx.createBuffer(2, len, rate);
    const attackSamples = Math.max(1, Math.floor(rate * (shape === 'plate' ? 0.004 : 0.012)));
    const earlyTaps = [0.007, 0.013, 0.021, 0.031];
    const effDecay =
      shape === 'plate'
        ? Math.max(1.4, decay * 0.85)
        : shape === 'spring'
          ? Math.max(1.2, decay * 0.72)
          : Math.max(0.8, decay);
    // Fast exponential recurrence avoids ~500k Math.pow calls on the main thread when opening AudioContext
    const expStep = Math.exp(-Math.max(1.6, effDecay * 2.15) / len);
    const damp = shape === 'plate' ? 0.1 : shape === 'spring' ? 0.38 : 0.22;
    const oneMinusDamp = 1 - damp;
    const invLen = 1 / len;
    const twoPi22 = Math.PI * 22;
    const gateStart = Math.floor(len * 0.5);
    const gateStep = Math.exp(-26 / len);
    const revTailStart = Math.floor(len * 0.94);
    const revTailSpan = Math.max(1, len - revTailStart);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      let env = 1;
      let gateEnv = 1;
      const springPhaseOffset = ch === 1 ? 0.9 : 0;
      for (let i = 0; i < len; i++) {
        let sampleEnv: number;
        if (shape === 'reverse') {
          const progress = i * invLen;
          const p2 = progress * progress;
          sampleEnv = i > revTailStart ? p2 * ((len - i) / revTailSpan) : p2;
        } else if (shape === 'gated') {
          if (i < gateStart) {
            sampleEnv = 1 - i * invLen * 0.25;
          } else {
            gateEnv *= gateStep;
            sampleEnv = gateEnv * 0.875;
          }
        } else if (shape === 'spring') {
          env *= expStep;
          const progress = i * invLen;
          sampleEnv = env * (0.65 + 0.35 * Math.sin(progress * twoPi22 + springPhaseOffset));
        } else {
          env *= expStep;
          sampleEnv = env;
        }
        const attack = shape !== 'reverse' && i < attackSamples ? i / attackSamples : 1;
        const white = Math.random() * 2 - 1;
        prev = prev * damp + white * oneMinusDamp;
        data[i] = prev * sampleEnv * attack;
      }
      if (shape === 'normal' || shape === 'plate') {
        // Gentle diffuse early reflections (avoid loud discrete comb-filtering spikes that sound hollow/tubby)
        earlyTaps.forEach((sec, tIdx) => {
          const offsetSec = sec + (ch === 1 ? 0.0023 * (tIdx + 1) : 0);
          const idx = Math.floor(offsetSec * rate);
          if (idx > 0 && idx < len) {
            data[idx] += (tIdx % 2 === 0 ? 1 : -1) * ((shape === 'plate' ? 0.06 : 0.045) / (tIdx + 1));
          }
        });
      } else if (shape === 'spring') {
        // Metallic dispersive tank bounces
        [0.032, 0.068, 0.112, 0.165, 0.228].forEach((sec, tIdx) => {
          const idx = Math.floor((sec + (ch === 1 ? 0.004 : 0)) * rate);
          if (idx > 0 && idx < len) {
            data[idx] += (tIdx % 2 === 0 ? 1 : -1) * (0.42 * Math.pow(0.72, tIdx));
          }
        });
      }
    }
    return impulse;
  }

  setReverbStudioParams(params: {
    inGainDb?: number;
    earlyMixPct?: number;
    modRatePct?: number;
    modDepthPct?: number;
    satDrivePct?: number;
    compThrPct?: number;
    gateThrPct?: number;
    layer2MixPct?: number;
    lowShelfDb?: number;
    midPeakDb?: number;
    midPeakFreqHz?: number;
    highShelfDb?: number;
    duckAmountPct?: number;
    duckAttackMs?: number;
    duckReleaseMs?: number;
    posX?: number;
    posY?: number;
    stereoWidthPct?: number;
    delayToReverbPct?: number;
    shape?: 'normal' | 'plate' | 'gated' | 'reverse' | 'spring';
    decaySec?: number;
  }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (typeof params.inGainDb === 'number' && this.fxReverbInGain) {
      const lin = params.inGainDb <= -24 ? 0 : Math.pow(10, Math.max(-24, Math.min(12, params.inGainDb)) / 20);
      this.fxReverbInGain.gain.setTargetAtTime(lin, now, 0.02);
    }
    if (typeof params.earlyMixPct === 'number' && this.fxReverbEarlyGain) {
      this.fxReverbEarlyGain.gain.setTargetAtTime(Math.max(0, Math.min(1, params.earlyMixPct / 100)) * 0.65, now, 0.02);
    }
    if (typeof params.modRatePct === 'number' && this.fxReverbModLfo) {
      const hz = 0.1 + (Math.max(0, Math.min(100, params.modRatePct)) / 100) * 4.5;
      this.fxReverbModLfo.frequency.setTargetAtTime(hz, now, 0.03);
    }
    if (typeof params.modDepthPct === 'number' && this.fxReverbModDepth) {
      const depth = (Math.max(0, Math.min(100, params.modDepthPct)) / 100) * 0.0055;
      this.fxReverbModDepth.gain.setTargetAtTime(depth, now, 0.03);
    }
    if (typeof params.satDrivePct === 'number' && this.fxReverbSat) {
      const drv = Math.max(0, Math.min(100, params.satDrivePct)) / 100;
      this.fxReverbSat.curve = drv > 0 ? this.makeSoftClipCurve(drv) : null;
    }
    if (typeof params.compThrPct === 'number' && this.fxReverbComp) {
      const thr = -42 + (Math.max(0, Math.min(100, params.compThrPct)) / 100) * 40;
      const ratio = 1 + (1 - Math.max(0, Math.min(100, params.compThrPct)) / 100) * 8;
      this.fxReverbComp.threshold.setTargetAtTime(thr, now, 0.02);
      this.fxReverbComp.ratio.setTargetAtTime(ratio, now, 0.02);
    }
    if (typeof params.gateThrPct === 'number') {
      this.fxReverbGatePct = Math.max(0, Math.min(100, params.gateThrPct));
    }
    if (typeof params.layer2MixPct === 'number' && this.fxReverbLayer2Gain) {
      const mix = Math.max(0, Math.min(100, params.layer2MixPct)) / 100;
      this.fxReverbLayer2Gain.gain.setTargetAtTime(mix, now, 0.02);
      if (this.fxReverbHpf && this.fxReverbLayer2Convolver) {
        if (mix > 0.005 && !this.fxReverbLayer2Connected) {
          try {
            this.fxReverbHpf.connect(this.fxReverbLayer2Convolver);
            this.fxReverbLayer2Connected = true;
          } catch {
            // ignore
          }
        } else if (mix <= 0.005 && this.fxReverbLayer2Connected) {
          try {
            this.fxReverbHpf.disconnect(this.fxReverbLayer2Convolver);
          } catch {
            // ignore
          }
          this.fxReverbLayer2Connected = false;
        }
      }
    }
    if (typeof params.lowShelfDb === 'number' && this.fxReverbLowShelf) {
      this.fxReverbLowShelf.gain.setTargetAtTime(Math.max(-15, Math.min(12, params.lowShelfDb)), now, 0.025);
    }
    if (typeof params.midPeakDb === 'number' && this.fxReverbMidPeak) {
      this.fxReverbMidPeak.gain.setTargetAtTime(Math.max(-15, Math.min(12, params.midPeakDb)), now, 0.025);
    }
    if (typeof params.midPeakFreqHz === 'number' && this.fxReverbMidPeak) {
      this.fxReverbMidPeak.frequency.setTargetAtTime(Math.max(300, Math.min(8000, params.midPeakFreqHz)), now, 0.025);
    }
    if (typeof params.highShelfDb === 'number' && this.fxReverbHighShelf) {
      this.fxReverbHighShelf.gain.setTargetAtTime(Math.max(-15, Math.min(12, params.highShelfDb)), now, 0.025);
    }
    if (typeof params.duckAmountPct === 'number') {
      this.fxDuckAmountPct = Math.max(0, Math.min(100, params.duckAmountPct));
    }
    if (typeof params.duckAttackMs === 'number') {
      this.fxDuckAttackMs = Math.max(5, Math.min(150, params.duckAttackMs));
    }
    if (typeof params.duckReleaseMs === 'number') {
      this.fxDuckReleaseMs = Math.max(60, Math.min(1200, params.duckReleaseMs));
    }
    if (typeof params.posX === 'number' && this.fxReverbPanner) {
      this.fxReverbPanner.pan.setTargetAtTime(Math.max(-1, Math.min(1, params.posX)), now, 0.02);
    }
    if (typeof params.stereoWidthPct === 'number' && this.fxReverbMsSideGain) {
      const sideScale = Math.max(0, Math.min(2, params.stereoWidthPct / 100));
      this.fxReverbMsSideGain.gain.setTargetAtTime(sideScale, now, 0.025);
    }
    if (typeof params.delayToReverbPct === 'number' && this.fxDelayToReverbGain) {
      const sendGain = (Math.max(0, Math.min(100, params.delayToReverbPct)) / 100) * 0.72;
      this.fxDelayToReverbGain.gain.setTargetAtTime(sendGain, now, 0.025);
    }
    if (params.shape && this.fxReverbConvolver && !this.customReverbIrActive) {
      const shapeChanged = this.fxReverbShape !== params.shape;
      this.fxReverbShape = params.shape;
      const sec = Math.max(0.2, Math.min(6, params.decaySec ?? 2.2));
      const key = `${sec.toFixed(1)}_2.4_${params.shape}`;
      if (shapeChanged || this.fxReverbIrKey !== key) {
        this.fxReverbIrKey = key;
        const ir = this.createImpulseResponse(sec, 2.4, params.shape);
        if (ir) this.fxReverbConvolver.buffer = ir;
      }
    }
  }

  getReverbTelemetry(count = 24): { bins: number[]; duckReductionDb: number; dryInputPct: number } {
    const out = new Array<number>(count).fill(0);
    if (!this.fxReverbAnalyser || !this.ctx) {
      return { bins: out, duckReductionDb: 0, dryInputPct: 0 };
    }
    this.fxReverbAnalyser.getByteFrequencyData(this.fxReverbFftBuf);
    const len = this.fxReverbFftBuf.length;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const start = Math.floor((i / count) * len * 0.72);
      const end = Math.max(start + 1, Math.floor(((i + 1) / count) * len * 0.72));
      let sum = 0;
      for (let j = start; j < end; j++) sum += this.fxReverbFftBuf[j];
      const norm = sum / Math.max(1, end - start) / 255;
      total += norm;
      out[i] = norm;
    }

    // Measure dry FX input for real Sidechain Ducking (Reverb + Delay)
    let dryRms = 0;
    if (this.fxReverbInAnalyser) {
      this.fxReverbInAnalyser.getFloatTimeDomainData(this.fxReverbInBuf);
      let sq = 0;
      for (let i = 0; i < this.fxReverbInBuf.length; i++) sq += this.fxReverbInBuf[i] * this.fxReverbInBuf[i];
      dryRms = Math.sqrt(sq / this.fxReverbInBuf.length);
    }
    const dryPct = Math.min(100, Math.round(dryRms * 260));
    this.fxLastDryPct = dryPct;

    const now = this.ctx.currentTime;
    let targetGain = 1.0;
    let duckDb = 0;
    if (this.fxDuckAmountPct > 2 && dryRms > 0.025) {
      const strength = Math.min(1, (dryRms - 0.025) / 0.25) * (this.fxDuckAmountPct / 100);
      targetGain = Math.max(0.16, 1 - strength * 0.84);
      duckDb = -Math.round(Math.abs(20 * Math.log10(targetGain)) * 10) / 10;
    }
    const curDuckGain = this.fxReverbDuckGain ? this.fxReverbDuckGain.gain.value : 1.0;
    const tc = targetGain < curDuckGain ? this.fxDuckAttackMs / 1000 : this.fxDuckReleaseMs / 1000;
    if (this.fxReverbDuckGain) {
      this.fxReverbDuckGain.gain.setTargetAtTime(targetGain, now, Math.max(0.008, tc * 0.45));
    }
    if (this.fxDelayDuckGain) {
      this.fxDelayDuckGain.gain.setTargetAtTime(targetGain, now, Math.max(0.008, tc * 0.45));
    }
    this.fxLastDuckDb = duckDb;

    // Lightweight soft Reverb Gate envelope when tail falls below gate threshold
    if (this.fxReverbGateGain && this.fxReverbGatePct > 18) {
      const thr = ((this.fxReverbGatePct - 18) / 82) * 0.35;
      const avg = total / count;
      this.fxReverbGateGain.gain.setTargetAtTime(avg < thr ? 0.08 : 1.0, now, 0.04);
    } else if (this.fxReverbGateGain) {
      this.fxReverbGateGain.gain.setTargetAtTime(1.0, now, 0.03);
    }
    return { bins: out, duckReductionDb: this.fxLastDuckDb, dryInputPct: this.fxLastDryPct };
  }

  getReverbSpectrumBins(count = 24): number[] {
    return this.getReverbTelemetry(count).bins;
  }

  async captureRoomImpulseSweep(): Promise<{
    name: string;
    lengthSec: number;
    sampleRate: number;
    envelope: number[];
  } | { error: string }> {
    if (!this.ctx || !this.fxReverbConvolver) {
      return { error: 'Chưa bật bộ máy âm thanh Web Audio.' };
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return { error: 'Trình duyệt không hỗ trợ thu micro để đo IR.' };
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const ctx = this.ctx;
      const sr = ctx.sampleRate;
      const sweepDur = 1.1;
      const tailDur = 1.6;
      const totalSamples = Math.floor((sweepDur + tailDur) * sr);

      // Build logarithmic sine sweep (120 Hz -> 8 kHz) with smooth fades
      const sweepBuf = ctx.createBuffer(1, Math.floor(sweepDur * sr), sr);
      const sd = sweepBuf.getChannelData(0);
      const f0 = 120;
      const f1 = 8000;
      const k = Math.log(f1 / f0);
      for (let i = 0; i < sd.length; i++) {
        const t = i / sr;
        const phase = (2 * Math.PI * f0 * sweepDur) / k * (Math.exp((k * t) / sweepDur) - 1);
        const fade = Math.min(1, i / (sr * 0.02), (sd.length - 1 - i) / (sr * 0.03));
        sd[i] = Math.sin(phase) * fade * 0.35;
      }

      // Record mic using ScriptProcessorNode (safe across Chrome/Safari/Electron)
      const micSrc = ctx.createMediaStreamSource(stream);
      const recBuf = new Float32Array(totalSamples);
      let writePos = 0;
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const sink = ctx.createGain();
      sink.gain.value = 0;
      proc.onaudioprocess = (ev) => {
        const inp = ev.inputBuffer.getChannelData(0);
        const rem = totalSamples - writePos;
        if (rem <= 0) return;
        const n = Math.min(inp.length, rem);
        for (let i = 0; i < n; i++) recBuf[writePos + i] = inp[i];
        writePos += n;
      };
      micSrc.connect(proc);
      proc.connect(sink);
      sink.connect(ctx.destination);

      const src = ctx.createBufferSource();
      src.buffer = sweepBuf;
      src.connect(ctx.destination);
      src.start(ctx.currentTime + 0.05);

      await new Promise((resolve) => setTimeout(resolve, (sweepDur + tailDur + 0.15) * 1000));

      micSrc.disconnect();
      proc.disconnect();
      sink.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      stream = null;

      // Fast onset-aligned room IR extraction from sweep tail energy
      let peakIdx = 0;
      let peakVal = 0.0001;
      for (let i = 0; i < recBuf.length; i++) {
        const a = Math.abs(recBuf[i]);
        if (a > peakVal) {
          peakVal = a;
          peakIdx = i;
        }
      }
      if (peakVal < 0.003) {
        return { error: 'Tín hiệu micro quá nhỏ — tăng gain mic hoặc âm lượng loa rồi đo lại.' };
      }

      // Extract tail decay starting shortly after sweep peak & normalize to stereo IR
      const irLen = Math.min(Math.floor(sr * 1.8), Math.max(Math.floor(sr * 0.35), recBuf.length - peakIdx));
      const irBuf = ctx.createBuffer(2, irLen, sr);
      const irL = irBuf.getChannelData(0);
      const irR = irBuf.getChannelData(1);
      for (let i = 0; i < irLen; i++) {
        const idx = peakIdx + i;
        const v = (idx < recBuf.length ? recBuf[idx] : 0) / peakVal;
        const win = Math.min(1, i / (sr * 0.004)) * Math.exp((-i / irLen) * 2.2);
        irL[i] = v * win;
        irR[i] = (idx + 17 < recBuf.length ? recBuf[idx + 17] : v) / peakVal * win;
      }

      this.fxReverbConvolver.buffer = irBuf;
      this.customReverbIrActive = true;

      const bins = 48;
      const step = Math.max(1, Math.floor(irLen / bins));
      const env: number[] = [];
      let maxEnv = 0.0001;
      for (let i = 0; i < bins; i++) {
        let sumSq = 0;
        const s0 = i * step;
        const s1 = Math.min(irLen, s0 + step);
        for (let j = s0; j < s1; j++) sumSq += irL[j] * irL[j];
        const rms = Math.sqrt(sumSq / Math.max(1, s1 - s0));
        if (rms > maxEnv) maxEnv = rms;
        env.push(rms);
      }

      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      return {
        name: `Phòng đo ${stamp}`,
        lengthSec: Number((irLen / sr).toFixed(2)),
        sampleRate: sr,
        envelope: env.map((v) => Math.max(0.02, v / maxEnv)),
      };
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      return { error: 'Không thể truy cập micro — vui lòng cấp quyền thu âm.' };
    }
  }

  updateChannel(
    ch: MixerChannel,
    channels: MixerChannel[],
    opts: {
      xtec: XtecState;
      fxRack: FxRackState;
      monoSum: boolean;
      licenseActivated: boolean;
      anySolo?: boolean;
      chMap?: Map<number, MixerChannel>;
    },
  ) {
    if (!this.ctx) return;
    const d = this.chains.get(ch.id);
    if (!d) return;

    const now = this.ctx.currentTime;
    const hd = ch.heater;
    const amtScale = (hd.amountPct ?? 100) / 100;
    const clampDb = (v: number, min: number, max: number) =>
      Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : 0;
    const safeFreq = (v: number, min: number, max: number, fallback: number) =>
      Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    const preampRaw = computeChannelPreampLinearGain(ch);
    const preampLin = Number.isFinite(preampRaw) ? Math.max(-16, Math.min(16, preampRaw)) : 1;
    d.inputGain.gain.setTargetAtTime(preampLin, now, 0.015);

    d.hpf.frequency.setTargetAtTime(ch.hpfOn ? safeFreq(ch.hpfFreq, 20, 800, 80) : 15, now, 0.015);
    d.lpf.frequency.setTargetAtTime(ch.lpfOn ? safeFreq(ch.lpfFreq, 1000, 20000, 18000) : 20000, now, 0.015);

    const eqActive = ch.eqOn && (ch.kind === 'fx' || !hd.stages || hd.stages.eq !== false);
    const usePeq = this.channelEqMode === 'PEQ' || ch.kind === 'fx';
    const peqMult = eqActive && usePeq ? amtScale : 0;
    const eq15Mult = eqActive && !usePeq ? amtScale : 0;
    const toneScale = hd.stages?.tone ? amtScale : 0;
    const qVal = ch.eqModel === 'WING' ? 1.65 : 1.1;
    d.eqLoMid.Q.setTargetAtTime(qVal, now, 0.02);
    d.eqHiMid.Q.setTargetAtTime(qVal, now, 0.02);
    d.eqLow.frequency.setTargetAtTime(safeFreq(ch.eqBands.low.freq, 20, 1200, 120), now, 0.015);
    d.eqLow.gain.setTargetAtTime(clampDb(ch.eqBands.low.gain * peqMult + hd.toneLow * toneScale, -18, 15), now, 0.015);
    d.eqLoMid.frequency.setTargetAtTime(safeFreq(ch.eqBands.lomid.freq, 60, 4000, 450), now, 0.015);
    d.eqLoMid.gain.setTargetAtTime(clampDb(ch.eqBands.lomid.gain * peqMult + hd.toneMid * toneScale, -18, 15), now, 0.015);
    d.eqHiMid.frequency.setTargetAtTime(safeFreq(ch.eqBands.himid.freq, 250, 12000, 2400), now, 0.015);
    d.eqHiMid.gain.setTargetAtTime(clampDb(ch.eqBands.himid.gain * peqMult, -18, 15), now, 0.015);
    d.eqHigh.frequency.setTargetAtTime(safeFreq(ch.eqBands.high.freq, 1200, 20000, 10000), now, 0.015);
    d.eqHigh.gain.setTargetAtTime(clampDb(ch.eqBands.high.gain * peqMult + hd.toneHi * toneScale, -18, 15), now, 0.015);
    if (Array.isArray(ch.eq15Gains)) {
      d.eq15Filters.forEach((f15, idx) => {
        const g15 = clampDb((ch.eq15Gains[idx] ?? 0) * eq15Mult, -15, 15);
        f15.gain.setTargetAtTime(g15, now, 0.015);
      });
    }

    const notches =
      opts.licenseActivated && Array.isArray(ch.fbeNotches)
        ? ch.fbeNotches.filter((n) => n.active)
        : [];
    d.fbeNotches.forEach((nf, idx) => {
      const n = notches[idx];
      if (n) {
        nf.frequency.setTargetAtTime(Math.max(40, Math.min(18000, n.freq)), now, 0.015);
        nf.Q.setTargetAtTime(n.q || 12, now, 0.015);
        nf.gain.setTargetAtTime(n.gain || -8.5, now, 0.015);
      } else {
        nf.gain.setTargetAtTime(0, now, 0.015);
      }
    });

    // Resolve any FX5-FX8 (or FX1-FX4) INSERT_CH slots targeting this specific channel
    const chInserts =
      opts.licenseActivated && ch.kind === 'input'
        ? resolveInsertSlotsForTarget(opts.fxRack, ch.id, X32_PLUGIN_CATALOG)
        : [];

    let insDeEssCut = 0;
    let insDeEssFreq = 6500;
    let insDeEssQ = (hd.cleanQ || 0.68) * 3.2;
    let insLoDb = 0;
    let insLoHz = 85;
    let insMidDb = 0;
    let insMidHz = 700;
    let insHiDb = 0;
    let insHiHz = 6500;
    let insCompActive = false;
    let insCompThr = ch.compThr;
    let insCompRatio = 4.0;
    let insCompAtkSec = (hd.compAtk || 13) / 1000;
    let insCompRelSec = (hd.compRel || 150) / 1000;
    let insOutGainDb = 0;

    for (const { slot, pluginDef } of chInserts) {
      const p = slot.pluginParams || {};
      const eng = pluginDef.name.toLowerCase();
      if (eng.includes('deesser')) {
        const cutA = p.cutA ?? 6.5;
        const cutB = p.cutB ?? 4.5;
        if (cutB > cutA) {
          insDeEssFreq = p.freqB ?? 8600;
          insDeEssCut += cutB * 0.75;
        } else {
          insDeEssFreq = p.freqA ?? 5800;
          insDeEssCut += cutA * 0.75;
        }
        insDeEssQ = Math.max(0.5, Math.min(4.0, p.qFactor ?? 2.2));
      } else if (eng.includes('ultimo comp')) {
        const uMix = p.mix ?? 0;
        const uIn = p.input ?? 0;
        if (uMix > 1 || Math.abs(uIn) > 0.25) {
          insCompActive = true;
          const inPush = (uIn - 10) * 0.45;
          insCompThr = Math.max(-34, Math.min(-2, -16 - inPush));
          insCompRatio = slot.ratio === 'ALL' ? 16 : Number.parseFloat(slot.ratio) || 4.5;
          insCompAtkSec = Math.max(0.0005, 0.012 - ((p.attack ?? 4.5) / 7) * 0.01);
          insCompRelSec = Math.max(0.03, 0.32 - ((p.release ?? 5) / 7) * 0.25);
          insOutGainDb += p.output ?? 0;
        }
      } else if (eng.includes('fair comp')) {
        const fMix = p.mix ?? 0;
        const fThr = p.threshold ?? 0;
        if (fMix > 1 && fThr < -0.1) {
          insCompActive = true;
          insCompThr = Math.max(-30, Math.min(0, fThr));
          insCompRatio = 1.6 + ((p.bias ?? 0) / 100) * 4.5;
          insOutGainDb += p.outGain ?? 0;
        }
      } else if (eng.includes('leisure comp')) {
        const lMix = p.mix ?? 100;
        const lPr = p.peakRed ?? 0;
        if (lMix > 1 && lPr > 1) {
          insCompActive = true;
          insCompThr = Math.max(-30, Math.min(0, -(lPr / 100) * 26));
          insCompRatio = (p.limitMode ?? 35) > 65 ? 8.0 : 3.2;
          insCompAtkSec = 0.01;
          insCompRelSec = 0.22;
          insOutGainDb += p.outGain ?? 0;
        }
      } else if (eng.includes('combinator')) {
        insCompActive = true;
        insCompThr = Math.max(-30, Math.min(0, p.threshold ?? -12));
        insCompRatio = Math.max(1.2, Math.min(12, p.ratio ?? 3.2));
        insOutGainDb += p.gain ?? 2.0;
      } else if (eng.includes('exciter')) {
        insHiHz = Math.max(1500, Math.min(12000, p.hiTune ?? 4800));
        insHiDb += ((p.harmonics ?? 56) / 100) * ((p.zeroFill ?? 48) / 100) * 4.5;
        insLoHz = Math.max(45, Math.min(180, p.bassTune ?? 85));
        insLoDb += ((p.bigBottom ?? 52) / 100) * 3.8;
      } else if (eng.includes('sub octaver')) {
        insLoHz = Math.max(45, Math.min(160, p.xover ?? 95));
        insLoDb += (((p.sub1 ?? 58) * 0.65 + (p.sub2 ?? 32) * 0.45) / 100) * 5.0;
      } else if (eng.includes('xtec eq5')) {
        insLoHz = Math.max(200, Math.min(1000, p.loPeakHz ?? 300));
        insLoDb += (p.loPeakGain ?? 3.5) * 0.4;
        insMidHz = Math.max(200, Math.min(7000, p.midDipHz ?? 700));
        insMidDb -= (p.midDipAtt ?? 3.0) * 0.5;
        insHiHz = Math.max(1500, Math.min(8000, p.hiPeakHz ?? 3000));
        insHiDb += (p.hiPeakGain ?? 4.5) * 0.45;
      } else if (eng.includes('dual xtec eq1')) {
        insLoHz = 60;
        insLoDb += (p.loBoost ?? 4.5) * 0.45;
        insMidHz = 115;
        insMidDb -= (p.loAtt ?? 3.0) * 0.4;
        insHiHz = 10000;
        insHiDb += ((p.hiBoost ?? 5.0) - (p.hiAtt ?? 1.5)) * 0.45;
        insOutGainDb += p.gain ?? 0;
      } else if (eng.includes('trueq')) {
        insLoDb += (p.tiltLow ?? 0) * 0.45;
        insMidDb += (p.lowMid ?? 0) * 0.45;
        insHiDb += ((p.presence ?? 0) + (p.air ?? 0)) * 0.35;
        insOutGainDb += p.outTrim ?? 0;
      }
    }

    const isFxReturn = ch.kind === 'fx';
    const cleanOn = !isFxReturn && opts.licenseActivated && hd.stages?.cleaner && ch.deEsserOn;
    const totalDeEssCut = (cleanOn ? Math.min(10, (hd.deEss || 0) * 1.4) : 0) + insDeEssCut;
    if (!ch.deEsserOn) {
      d.deEsser.frequency.setTargetAtTime(insDeEssCut > 0 ? insDeEssFreq : 6500, now, 0.02);
      d.deEsser.Q.setTargetAtTime(Math.max(0.4, Math.min(4.0, insDeEssQ)), now, 0.02);
      d.deEsser.gain.setTargetAtTime(totalDeEssCut > 0 ? -Math.min(14, totalDeEssCut) : 0, now, 0.02);
    }
    if (!ch.dynEqOn) {
      d.dynEq.gain.setTargetAtTime(0, now, 0.03);
    } else {
      d.dynEq.frequency.setTargetAtTime(Math.max(120, Math.min(12000, ch.dynEqFreq ?? 2800)), now, 0.02);
      d.dynEq.Q.setTargetAtTime(Math.max(0.5, Math.min(8, ch.dynEqQ ?? 2.2)), now, 0.02);
    }

    const xSide = ch.id === 5 ? opts.xtec.B : opts.xtec.A;
    const xtecMixGain = opts.xtec.transformer ? 1.1 : 0.9;
    if (ch.xtecInsert && opts.xtec.active && opts.licenseActivated) {
      const loHz = LO_FREQS[Math.round(xSide.loFreqIdx)] || 30;
      const hiHz = HI_FREQS[Math.round(xSide.hiFreqIdx)] || 8000;
      d.xtecLowBoost.frequency.setTargetAtTime(loHz, now, 0.015);
      d.xtecLowBoost.gain.setTargetAtTime((xSide.loBoost + (xSide.gain || 0) * 0.25) * xtecMixGain + insLoDb, now, 0.015);
      d.xtecLowAtt.frequency.setTargetAtTime(loHz * 1.85, now, 0.015);
      d.xtecLowAtt.gain.setTargetAtTime(-xSide.loAtt * 1.25 + insMidDb, now, 0.015);
      d.xtecHigh.frequency.setTargetAtTime(hiHz, now, 0.015);
      d.xtecHigh.gain.setTargetAtTime((xSide.hiBoost - xSide.hiAtt) * 1.4 + insHiDb, now, 0.015);
    } else if (Math.abs(insLoDb) > 0.05 || Math.abs(insMidDb) > 0.05 || Math.abs(insHiDb) > 0.05) {
      d.xtecLowBoost.frequency.setTargetAtTime(insLoHz, now, 0.015);
      d.xtecLowBoost.gain.setTargetAtTime(Math.max(-9, Math.min(9, insLoDb)), now, 0.015);
      d.xtecLowAtt.frequency.setTargetAtTime(insMidHz, now, 0.015);
      d.xtecLowAtt.gain.setTargetAtTime(Math.max(-9, Math.min(9, insMidDb)), now, 0.015);
      d.xtecHigh.frequency.setTargetAtTime(insHiHz, now, 0.015);
      d.xtecHigh.gain.setTargetAtTime(Math.max(-9, Math.min(9, insHiDb)), now, 0.015);
    } else {
      d.xtecLowBoost.gain.setTargetAtTime(0, now, 0.015);
      d.xtecLowAtt.gain.setTargetAtTime(0, now, 0.015);
      d.xtecHigh.gain.setTargetAtTime(0, now, 0.015);
    }

    const satOn = !isFxReturn && opts.licenseActivated && hd.stages?.sat;
    const clipOn = !isFxReturn && opts.licenseActivated && hd.stages?.clipper;
    const satKey = `${satOn ? 1 : 0}_${clipOn ? 1 : 0}_${Math.round((hd.satDrive || 0) * 2)}_${Math.round(hd.satMix || 0)}_${Math.round(hd.clipThr || 0)}`;
    if (d.satKey !== satKey) {
      d.satKey = satKey;
      d.shaper.curve =
        satOn || clipOn
          ? (makeSaturationCurve(hd.satDrive || 0, hd.satMix || 60, hd.clipThr || 0, satOn, clipOn) as Float32Array<ArrayBuffer>)
          : null;
    }

    const shaperActive = Boolean(satOn || clipOn);
    const compActive = !isFxReturn && ((ch.compOn && opts.licenseActivated && (!hd.stages || hd.stages.comp !== false)) || insCompActive);
    const deEsserActive = !isFxReturn && (Boolean(ch.deEsserOn) || totalDeEssCut > 0.05);
    const xtecActive =
      (ch.xtecInsert && opts.xtec.active && opts.licenseActivated) ||
      Math.abs(insLoDb) > 0.05 ||
      Math.abs(insMidDb) > 0.05 ||
      Math.abs(insHiDb) > 0.05;
    const hpfActive = Boolean(ch.hpfOn);
    const lpfActive = Boolean(ch.lpfOn);
    const dynEqActive = Boolean(ch.dynEqOn);
    const fbeCount = Math.min(d.fbeNotches.length, notches.length);
    const wantsRawBypass =
      !isFxReturn &&
      !hpfActive &&
      !lpfActive &&
      !eqActive &&
      !dynEqActive &&
      !deEsserActive &&
      !xtecActive &&
      fbeCount === 0 &&
      !shaperActive &&
      !compActive;

    const nextCfg = {
      hpf: hpfActive,
      lpf: lpfActive,
      comp: compActive,
      deEsser: deEsserActive,
      eqActive,
      isFx: isFxReturn,
      fbeCount,
      dynEq: dynEqActive,
      xtec: xtecActive,
      shaper: shaperActive,
    };
    this.wireProcessingChain(d, nextCfg);
    d.rawBypassed = wantsRawBypass;
    d.compBypassed = !compActive;
    d.shaperBypassed = !shaperActive;

    const modelRatioMap: Record<string, number> = {
      'Diode Bridge': 3.5,
      'VCA Punch': 5.0,
      'Opto 2A': 2.6,
      'FET 76': 8.0,
    };
    const modelKneeMap: Record<string, number> = {
      'Diode Bridge': 20,
      'VCA Punch': 12,
      'Opto 2A': 26,
      'FET 76': 12,
    };
    let targetRatio = compActive ? (insCompActive ? insCompRatio : modelRatioMap[hd.compModel] || 4.0) : 1;
    if (compActive && hd.limiter) targetRatio = Math.max(targetRatio, 16);
    if (compActive && ch.id === FX1_CH_ID && opts.fxRack.slots[1]) {
      const r = opts.fxRack.slots[1].ratio;
      targetRatio = r === 'ALL' ? 18 : parseFloat(r) || targetRatio;
    }
    const finalCompThr = insCompActive
      ? ch.compOn
        ? Math.max(ch.compThr, insCompThr)
        : insCompThr
      : compActive
        ? ch.compThr
        : 0;
    d.comp.threshold.setTargetAtTime(finalCompThr, now, 0.015);
    d.comp.ratio.setTargetAtTime(targetRatio, now, 0.02);
    d.comp.knee.setTargetAtTime(modelKneeMap[hd.compModel] || 16, now, 0.02);
    // Slightly open minimum attack (6ms) preserves vocal consonants and avoids muffled/choked pumping
    d.comp.attack.setTargetAtTime(Math.max(0.006, insCompActive ? insCompAtkSec : (hd.compAtk || 16) / 1000), now, 0.02);
    d.comp.release.setTargetAtTime(Math.max(0.05, insCompActive ? insCompRelSec : (hd.compRel || 160) / 1000), now, 0.02);

    const trBoostDb = hd.stages?.transients && opts.licenseActivated ? ((hd.trIntensity || 0) / 100) * 1.6 * amtScale : 0;
    const compOutDb = compActive ? (hd.compOut || 0) * ((hd.compMix ?? 100) / 100) * 0.25 : 0;
    const rawTrimDb =
      (hd.masterOut || 0) +
      (hd.trOutDb || 0) * 0.25 +
      trBoostDb +
      compOutDb +
      Math.max(-12, Math.min(12, insOutGainDb * 0.75));
    const safeTrimDb = Number.isFinite(rawTrimDb) ? Math.max(-24, Math.min(12, rawTrimDb)) : 0;
    const outTrimLin = Math.pow(10, safeTrimDb / 20);
    d.trimGain.gain.setTargetAtTime(outTrimLin, now, 0.02);

    const widthScale = hd.monoizer ? 0 : (hd.masterWidth ?? 100) / 100;
    let effectivePan = opts.monoSum || hd.monoizer ? 0 : (ch.pan / 100) * widthScale;
    if (hd.masterChan === 'L') effectivePan = -1;
    else if (hd.masterChan === 'R') effectivePan = 1;
    d.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, effectivePan)), now, 0.015);

    const anyInputSolo = channels.some((c) => c.kind === 'input' && c.solo);
    const anyFxSolo = channels.some((c) => c.kind === 'fx' && c.solo);
    const anySolo =
      opts.anySolo !== undefined
        ? opts.anySolo
        : anyInputSolo || anyFxSolo;
    const isInput = ch.kind === 'input';
    const dcaCh =
      isInput && ch.dcaIdx !== undefined && ch.dcaIdx >= 0 && ch.dcaIdx <= 7
        ? opts.chMap
          ? opts.chMap.get(51 + ch.dcaIdx)
          : channels.find((c) => c.id === 51 + ch.dcaIdx)
        : null;
    const dcaMult = dcaCh ? (dcaCh.mute ? 0 : faderPctToLinearGain(dcaCh.fader)) : 1;
    const grpCh =
      isInput && ch.grpIdx !== undefined && ch.grpIdx >= 0 && ch.grpIdx <= 7
        ? opts.chMap
          ? opts.chMap.get(37 + ch.grpIdx)
          : channels.find((c) => c.id === 37 + ch.grpIdx)
        : null;
    const grpMult = grpCh ? (grpCh.mute ? 0 : faderPctToLinearGain(grpCh.fader)) : 1;
    // Solo-safe FX returns: when soloing input channel(s) without soloing an FX return directly,
    // keep unmuted FX returns open so reverb/delay tails remain audible.
    const soloSafeFx = ch.kind === 'fx' && anyInputSolo && !anyFxSolo;
    const isAudible = !ch.mute && (!anySolo || ch.solo || soloSafeFx);
    const faderLin = isAudible ? faderPctToLinearGain(ch.fader) * dcaMult * grpMult : 0;
    d.faderGain.gain.setTargetAtTime(faderLin, now, 0.015);

    if (ch.kind === 'input') {
      const fx1Pct = Array.isArray(ch.sends) && ch.sends.length > 0 ? ch.sends[0] : ch.fxSend;
      const fx2Pct = Array.isArray(ch.sends) && ch.sends.length > 1 ? ch.sends[1] : Math.round(ch.fxSend * 0.7);
      const fx3Pct = Array.isArray(ch.sends) && ch.sends.length > 2 ? ch.sends[2] : 0;
      const fx4Pct = Array.isArray(ch.sends) && ch.sends.length > 3 ? ch.sends[3] : 0;
      d.fx1SendGain.gain.setTargetAtTime(computeChannelFxSendGain(fx1Pct, opts.fxRack.slots[1]), now, 0.015);
      d.fx2SendGain.gain.setTargetAtTime(computeChannelFxSendGain(fx2Pct, opts.fxRack.slots[2]), now, 0.015);
      d.fx3SendGain.gain.setTargetAtTime(computeChannelFxSendGain(fx3Pct, opts.fxRack.slots[3]), now, 0.015);
      d.fx4SendGain.gain.setTargetAtTime(computeChannelFxSendGain(fx4Pct, opts.fxRack.slots[4]), now, 0.015);

      const mon1Pct = ch.sends?.[4] ?? 45;
      const mon2Pct = ch.sends?.[5] ?? 45;
      const iem1Pct = ch.sends?.[6] ?? 50;
      const sendAudible = ch.mute ? 0 : 1;
      d.mon1SendGain.gain.setTargetAtTime((mon1Pct / 100) * sendAudible, now, 0.015);
      d.mon2SendGain.gain.setTargetAtTime((mon2Pct / 100) * sendAudible, now, 0.015);
      d.iem1SendGain.gain.setTargetAtTime((iem1Pct / 100) * sendAudible, now, 0.015);
    }
  }

  /**
   * Re-wires a channel's active DSP segment between inputGain (PREAMP) and trimGain
   * strictly following the Sơ đồ liên kết Mixer signal flow:
   * PREAMP (+HPF) -> GATE -> COMP -> DE-ESSER -> EQUALIZER (PEQ | 15B) -> [LPF/FBE/DYN/XTEC/SAT] -> FADER CH -> PAN.
   * Every inactive filter bank is physically bypassed out of the graph to eliminate phase smear & muffled sound.
   */
  private wireProcessingChain(
    d: ChannelDspChain,
    cfg: ChannelDspChain['lastChainCfg'],
  ) {
    d.lastChainCfg = cfg;
    const usePeq = cfg.eqActive && (this.channelEqMode === 'PEQ' || cfg.isFx);
    const useEq15 = cfg.eqActive && !usePeq;
    const sig = `${cfg.hpf ? 1 : 0}${cfg.lpf ? 1 : 0}${cfg.comp ? 1 : 0}${cfg.deEsser ? 1 : 0}${usePeq ? 'P' : useEq15 ? 'G' : '0'}${cfg.fbeCount}${cfg.dynEq ? 1 : 0}${cfg.xtec ? 1 : 0}${cfg.shaper ? 1 : 0}`;
    if (sig === d.chainSig) return;
    d.chainSig = sig;

    let prev: AudioNode = d.inputGain;
    for (let i = 0; i < d.activeMidNodes.length; i++) {
      const n = d.activeMidNodes[i];
      try { prev.disconnect(n); } catch { /* ignore */ }
      prev = n;
    }
    try { prev.disconnect(d.trimGain); } catch { /* ignore */ }

    const nextNodes: AudioNode[] = [];
    if (cfg.hpf) nextNodes.push(d.hpf);
    nextNodes.push(d.gateGain);
    if (cfg.comp) nextNodes.push(d.comp);
    if (cfg.deEsser) nextNodes.push(d.deEsser);
    if (usePeq) {
      nextNodes.push(d.eqLow, d.eqLoMid, d.eqHiMid, d.eqHigh);
    } else if (useEq15) {
      for (let i = 0; i < d.eq15Filters.length; i++) nextNodes.push(d.eq15Filters[i]);
    }
    if (cfg.lpf) nextNodes.push(d.lpf);
    for (let i = 0; i < Math.min(cfg.fbeCount, d.fbeNotches.length); i++) {
      nextNodes.push(d.fbeNotches[i]);
    }
    if (cfg.dynEq) nextNodes.push(d.dynEq);
    if (cfg.xtec) {
      nextNodes.push(d.xtecLowBoost, d.xtecLowAtt, d.xtecHigh);
    }
    if (cfg.shaper) nextNodes.push(d.shaper);

    let cur: AudioNode = d.inputGain;
    for (let i = 0; i < nextNodes.length; i++) {
      const n = nextNodes[i];
      cur.connect(n);
      cur = n;
    }
    cur.connect(d.trimGain);
    d.activeMidNodes = nextNodes;
  }

  getSignalFlowOptions() {
    return {
      channelEqMode: this.channelEqMode,
      masterEqMode: this.masterEqMode,
      auxMonTapMode: this.auxMonTapMode,
      fxReturnToAuxEnabled: this.fxReturnToAuxEnabled,
    };
  }

  setChannelEqMode(mode: 'PEQ' | 'EQ15') {
    this.channelEqMode = mode;
    this.persistSignalFlowOptions();
    if (this.ctx) {
      this.chains.forEach((d) => {
        this.wireProcessingChain(d, d.lastChainCfg);
      });
    }
  }

  setMasterEqMode(_mode: 'GEQ31' | 'PROQ') {
    this.masterEqMode = 'PROQ';
    this.persistSignalFlowOptions();
    if (this.lastProQBands) {
      this.updateMasterRoomEq(this.lastProQBands, this.lastRoomEqActive, this.lastLicenseActivated);
    }
  }

  setAuxMonTapMode(mode: 'PRE' | 'POST') {
    if (this.auxMonTapMode === mode) return;
    this.auxMonTapMode = mode;
    this.persistSignalFlowOptions();
    if (!this.ctx) return;
    const prevTap = mode === 'POST' ? 'trimGain' : 'faderGain';
    const nextTap = mode === 'POST' ? 'faderGain' : 'trimGain';
    this.chains.forEach((d, chId) => {
      if (chId > 32) return;
      [d.mon1SendGain, d.mon2SendGain, d.iem1SendGain].forEach((sg) => {
        try {
          d[prevTap].disconnect(sg);
        } catch {
          // ignore
        }
        try {
          d[nextTap].connect(sg);
        } catch {
          // ignore
        }
      });
    });
  }

  setFxReturnToAuxEnabled(enabled: boolean) {
    this.fxReturnToAuxEnabled = enabled;
    this.persistSignalFlowOptions();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.fxReturnToAuxGains.forEach((g) => {
      g.gain.setTargetAtTime(enabled ? 0.35 : 0, now, 0.02);
    });
  }

  private persistSignalFlowOptions() {
    try {
      localStorage.setItem(
        'htnprox_signal_flow_v2',
        JSON.stringify(this.getSignalFlowOptions()),
      );
    } catch {
      // ignore
    }
  }

  updateMasterRoomEq(proQBands: ProQBand[], roomEqActive: boolean, licenseActivated = true) {
    this.lastProQBands = proQBands;
    this.lastRoomEqActive = roomEqActive;
    this.lastLicenseActivated = licenseActivated;
    if (!this.ctx || this.masterProQFilters.length === 0) return;
    const now = this.ctx.currentTime;
    // Single Master EQ path (Pro-Q / Room EQ only; GEQ31 removed)
    const allowProQ = roomEqActive && licenseActivated;
    const specs = extractMasterProQFilterSpecs(proQBands, allowProQ);
    this.masterProQFilters.forEach((bf, idx) => {
      const spec = specs[idx];
      if (!spec) return;
      if (bf.type !== spec.type) bf.type = spec.type;
      bf.frequency.setTargetAtTime(spec.frequency, now, 0.02);
      bf.Q.setTargetAtTime(spec.Q, now, 0.02);
      bf.gain.setTargetAtTime(spec.gain, now, 0.02);
    });
  }

  updateMasterGeq(geq: GeqState, licenseActivated = true) {
    this.lastGeqState = geq;
    this.lastLicenseActivated = licenseActivated;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterHpf) this.masterHpf.frequency.setTargetAtTime(geq.hpfOn ? geq.hpfFreq : 15, now, 0.02);
    if (this.masterLpf) this.masterLpf.frequency.setTargetAtTime(geq.lpfOn ? geq.lpfFreq : 20000, now, 0.02);
    if (this.masterSubDelay) {
      this.masterSubDelay.delayTime.setTargetAtTime(
        licenseActivated ? Math.max(0, Math.min(0.045, geq.subAlign.delayMs / 1000)) : 0,
        now,
        0.02,
      );
    }
    // GEQ31 completely removed; keep HPF/LPF/Sub Delay above active.
    void geq.active;
  }

  updateMaster(
    channels: MixerChannel[],
    geq: GeqState,
    global: GlobalParams,
    talkback: boolean,
    licenseActivated = true,
    proQBands?: ProQBand[],
    roomEqActive?: boolean,
  ) {
    if (!this.ctx || !this.masterBusGain) return;
    const m = channels.find((c) => c.isMaster);
    if (!m) return;
    const monScale = Math.max(0, Math.min(1.25, (global.monLevel || 80) / 80));
    const dimAtten = talkback ? Math.max(0.08, 1 - ((global.talkLevel || 55) / 100) * 0.85) : 1.0;
    const gain = m.mute ? 0 : faderPctToLinearGain(m.fader) * monScale * dimAtten;
    this.masterBusGain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.015);

    const now = this.ctx.currentTime;
    const mon1Ch = channels.find((c) => c.id === 45);
    const mon2Ch = channels.find((c) => c.id === 46);
    const iem1Ch = channels.find((c) => c.id === 47);
    if (this.mon1BusGain) {
      this.mon1BusGain.gain.setTargetAtTime(mon1Ch && !mon1Ch.mute ? faderPctToLinearGain(mon1Ch.fader) : 0, now, 0.015);
    }
    if (this.mon2BusGain) {
      this.mon2BusGain.gain.setTargetAtTime(mon2Ch && !mon2Ch.mute ? faderPctToLinearGain(mon2Ch.fader) : 0, now, 0.015);
    }
    if (this.iem1BusGain) {
      this.iem1BusGain.gain.setTargetAtTime(iem1Ch && !iem1Ch.mute ? faderPctToLinearGain(iem1Ch.fader) : 0, now, 0.015);
    }
    this.updateMasterGeq(geq, licenseActivated);
    if (proQBands) {
      this.updateMasterRoomEq(proQBands, Boolean(roomEqActive), licenseActivated);
    }
  }

  private resolveMatrixSourceNodes(
    sourceId: string,
    tap: 'PRE' | 'POST',
    channels: MixerChannel[],
  ): AudioNode[] {
    if (sourceId === 'MAIN_LR' || sourceId === 'MAIN_MONO') {
      const node = tap === 'PRE' ? this.masterBusGain : this.masterAnalyser;
      return node ? [node] : [];
    }
    if (sourceId === 'AUX1') return this.mon1BusGain ? [this.mon1BusGain] : [];
    if (sourceId === 'AUX2') return this.mon2BusGain ? [this.mon2BusGain] : [];
    if (sourceId === 'AUX3' || sourceId === 'AUX4' || sourceId === 'AUX5' || sourceId === 'AUX6') {
      return this.iem1BusGain ? [this.iem1BusGain] : [];
    }
    const fxMatch = /^FX([1-4])$/.exec(sourceId);
    if (fxMatch) {
      const chId = 32 + Number(fxMatch[1]);
      const d = this.chains.get(chId);
      return d ? [tap === 'PRE' ? d.trimGain : d.faderGain] : [];
    }
    const chMatch = /^CH(\d{2})$/.exec(sourceId);
    if (chMatch) {
      const chId = Number(chMatch[1]);
      const d = this.chains.get(chId);
      return d ? [tap === 'PRE' ? d.trimGain : d.faderGain] : [];
    }
    const busMatch = /^BUS([1-8])$/.exec(sourceId);
    if (busMatch) {
      const grpIdx = Number(busMatch[1]) - 1;
      const nodes: AudioNode[] = [];
      for (let i = 0; i < channels.length; i++) {
        const ch = channels[i];
        if (ch.kind === 'input' && ch.grpIdx === grpIdx) {
          const d = this.chains.get(ch.id);
          if (d) nodes.push(tap === 'PRE' ? d.trimGain : d.faderGain);
        }
      }
      return nodes;
    }
    return [];
  }

  updateMatrixMr32(matrixState: MatrixMr32State, channels: MixerChannel[], licenseActivated = true) {
    if (!this.ctx || this.matrixChains.size === 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const anySolo = ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).some((id) => matrixState.buses[id]?.solo);

    ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).forEach((mId) => {
      const chain = this.matrixChains.get(mId);
      const bus = matrixState.buses[mId];
      if (!chain || !bus) return;

      // 1. Update dynamic crosspoint topology only when active routes / tap modes change
      const activeEntries = Object.entries(bus.crosspoints).filter(([, xp]) => xp.on);
      const sigParts: string[] = [];
      for (const [srcId, xp] of activeEntries) {
        const srcNodes = this.resolveMatrixSourceNodes(srcId, xp.tap, channels);
        sigParts.push(`${srcId}:${xp.tap}:${srcNodes.length}`);
      }
      sigParts.sort();
      const nextSig = sigParts.join('|');

      if (chain.routeSig !== nextSig) {
        chain.routeSig = nextSig;
        chain.taps.forEach((entry) => {
          entry.gains.forEach((g, idx) => {
            const src = entry.srcNodes[idx];
            try {
              src?.disconnect(g);
            } catch {
              // ignore
            }
            try {
              g.disconnect();
            } catch {
              // ignore
            }
          });
        });
        chain.taps.clear();

        for (const [srcId, xp] of activeEntries) {
          const srcNodes = this.resolveMatrixSourceNodes(srcId, xp.tap, channels);
          if (srcNodes.length === 0) continue;
          const gains: GainNode[] = [];
          srcNodes.forEach((src) => {
            const g = ctx.createGain();
            g.gain.value = 0;
            src.connect(g);
            g.connect(chain.sumGain);
            gains.push(g);
          });
          chain.taps.set(srcId, { gains, srcNodes });
        }
      }

      // 2. Smoothly update crosspoint gains & polarities
      for (const [srcId, xp] of activeEntries) {
        const entry = chain.taps.get(srcId);
        if (!entry) continue;
        const pol = xp.polarity ? -1 : 1;
        const normScale = entry.gains.length > 1 ? 1 / Math.sqrt(entry.gains.length) : 1;
        const targetGain = faderPctToLinearGain(xp.levelPct) * pol * normScale;
        entry.gains.forEach((g) => {
          g.gain.setTargetAtTime(targetGain, now, 0.015);
        });
      }

      // 3. Update HPF / LPF (12 or 24 dB/oct Butterworth cascade)
      const hpfHz = bus.hpfOn ? Math.max(18, Math.min(500, bus.hpfFreq)) : 15;
      chain.hpf1.frequency.setTargetAtTime(hpfHz, now, 0.02);
      chain.hpf2.frequency.setTargetAtTime(bus.hpfOn && bus.hpfSlope === 24 ? hpfHz : 15, now, 0.02);

      const lpfHz = bus.lpfOn ? Math.max(60, Math.min(20000, bus.lpfFreq)) : 20000;
      chain.lpf1.frequency.setTargetAtTime(lpfHz, now, 0.02);
      chain.lpf2.frequency.setTargetAtTime(bus.lpfOn && bus.lpfSlope === 24 ? lpfHz : 20000, now, 0.02);

      // 4. Update 3-band EQ
      const eqActive = bus.eqOn && licenseActivated;
      chain.eqLow.frequency.setTargetAtTime(Math.max(25, Math.min(400, bus.eqBands.low.freq)), now, 0.02);
      chain.eqLow.gain.setTargetAtTime(eqActive ? bus.eqBands.low.gain : 0, now, 0.02);
      chain.eqMid.frequency.setTargetAtTime(Math.max(120, Math.min(6000, bus.eqBands.mid.freq)), now, 0.02);
      chain.eqMid.Q.setTargetAtTime(Math.max(0.3, Math.min(6, bus.eqBands.mid.q)), now, 0.02);
      chain.eqMid.gain.setTargetAtTime(eqActive ? bus.eqBands.mid.gain : 0, now, 0.02);
      chain.eqHigh.frequency.setTargetAtTime(Math.max(1500, Math.min(18000, bus.eqBands.high.freq)), now, 0.02);
      chain.eqHigh.gain.setTargetAtTime(eqActive ? bus.eqBands.high.gain : 0, now, 0.02);

      // 5. Update acoustic time-alignment delay (0 - 150 ms)
      const delaySec = Math.max(0, Math.min(0.24, (bus.delayMs || 0) / 1000));
      chain.delay.delayTime.setTargetAtTime(delaySec, now, 0.02);

      // 6. Update safety limiter
      chain.limiter.threshold.setTargetAtTime(bus.limiterOn ? Math.max(-24, Math.min(0, bus.limiterThrDb)) : 0, now, 0.02);
      chain.limiter.ratio.setTargetAtTime(bus.limiterOn ? 20 : 1, now, 0.02);

      // 7. Output gain (fader, mute, solo, polarity)
      const audible = !bus.mute && (!anySolo || bus.solo);
      const outLin = audible ? faderPctToLinearGain(bus.faderPct) * (bus.polarity ? -1 : 1) : 0;
      chain.outGain.gain.setTargetAtTime(outLin, now, 0.015);
    });
  }

  getMatrixTelemetry(): { levels: number[]; grs: number[] } {
    const levels: number[] = [];
    const grs: number[] = [];
    const running = this.isAudioRunning && Boolean(this.ctx);
    ([1, 2, 3, 4, 5, 6] as MatrixBusId[]).forEach((mId) => {
      const chain = this.matrixChains.get(mId);
      if (!running || !chain) {
        levels.push(0);
        grs.push(0);
        return;
      }
      chain.analyser.getByteFrequencyData(chain.fftData);
      let sum = 0;
      for (let i = 0; i < 32; i++) sum += chain.fftData[i];
      const lvl = sum > 0 ? Math.min(100, (sum / 32 / 255) * 145) : 0;
      const red = Math.abs(chain.limiter.reduction || 0);
      const gr = Math.min(100, (red / 12) * 100);
      levels.push(lvl);
      grs.push(gr);
    });
    return { levels, grs };
  }

  getFxInputLevels(): Record<1 | 2 | 3 | 4, number> {
    const out: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    if (!this.isAudioRunning || !this.ctx) return out;
    ([1, 2, 3, 4] as const).forEach((sid) => {
      const an = this.fxSlotInputAnalysers[sid];
      if (!an) return;
      const tBuf = this.fxInputTimeBufs[sid];
      an.getFloatTimeDomainData(tBuf);
      const { rmsDb } = computeWaveformPeakRms(tBuf);
      if (rmsDb > -68) {
        out[sid] = Math.min(100, Math.max(0, Math.round(((rmsDb + 68) / 68) * 100)));
      }
    });
    return out;
  }

  getAuxBusLevels(): { mon1: number; mon2: number; iem1: number } {
    const out = { mon1: 0, mon2: 0, iem1: 0 };
    if (!this.isAudioRunning || !this.ctx) return out;
    const measure = (an: AnalyserNode | null): number => {
      if (!an) return 0;
      if (this.auxTimeBuf.length !== an.fftSize) {
        this.auxTimeBuf = new Float32Array(new ArrayBuffer(an.fftSize * 4));
      }
      an.getFloatTimeDomainData(this.auxTimeBuf);
      const { rmsDb } = computeWaveformPeakRms(this.auxTimeBuf);
      return rmsDb > -68 ? Math.min(100, Math.max(0, Math.round(((rmsDb + 68) / 68) * 100))) : 0;
    };
    out.mon1 = measure(this.mon1Analyser);
    out.mon2 = measure(this.mon2Analyser);
    out.iem1 = measure(this.iem1Analyser);
    return out;
  }

  private pairToStartIndex(pair?: string): number {
    if (pair === 'OUT_1_2') return 0;
    if (pair === 'OUT_3_4') return 2;
    if (pair === 'OUT_5_6') return 4;
    if (pair === 'OUT_7_8') return 6;
    return -1;
  }

  private syncDriveDiscreteRouting(driveState: DriveRackState) {
    if (!this.ctx || !this.driveOutSum || !this.defaultOutGain) return;
    const ctx = this.ctx;
    const maxOut = this.getMaxOutputChannels();

    // Determine which ways can genuinely use discrete hardware output pairs
    let maxNeededCh = 2;
    const activePairMap: Record<DriveWayId, number> = { sub: -1, mid: -1, high: -1 };
    DRIVE_WAY_IDS.forEach((id) => {
      const start = this.pairToStartIndex(driveState[id]?.outputPair);
      if (start >= 0 && start + 2 <= maxOut) {
        activePairMap[id] = start;
        if (start + 2 > maxNeededCh) maxNeededCh = start + 2;
      }
    });

    const useDiscrete = maxNeededCh > 2 && maxOut >= 4;
    const isUnityBypass =
      !useDiscrete &&
      DRIVE_WAY_IDS.every((id) => {
        const w = driveState[id];
        if (!w) return true;
        return !w.mute && !w.solo && !w.polarity && Math.abs((w.faderPct ?? 82) - 82) < 0.25;
      });
    const targetChCount = useDiscrete ? Math.min(maxOut, maxNeededCh) : 2;
    const sig = isUnityBypass
      ? 'bypass'
      : useDiscrete
        ? `discrete:${targetChCount}:${activePairMap.sub},${activePairMap.mid},${activePairMap.high}`
        : 'stereo';

    if (this.driveRoutingSignature === sig) return;
    this.driveRoutingSignature = sig;

    // Cleanly detach only crossover/output taps from masterAnalyser (never disturb masterSplitter meters)
    if (this.masterAnalyser) {
      try {
        this.masterAnalyser.disconnect(this.defaultOutGain);
      } catch {
        // ignore
      }
      if (this.driveSubFilter) {
        try {
          this.masterAnalyser.disconnect(this.driveSubFilter);
        } catch {
          // ignore
        }
      }
      if (this.driveUpperSum) {
        try {
          this.masterAnalyser.disconnect(this.driveUpperSum);
        } catch {
          // ignore
        }
      }
    }

    // Cleanly disconnect existing routing nodes before rewiring
    try {
      this.driveOutSum.disconnect();
    } catch {
      // ignore
    }
    try {
      this.defaultOutGain.disconnect();
    } catch {
      // ignore
    }
    try {
      this.driveSumSplitter?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.driveOutMerger?.disconnect();
    } catch {
      // ignore
    }
    this.driveSumSplitter = null;
    this.driveOutMerger = null;

    if (isUnityBypass) {
      try {
        ctx.destination.channelCountMode = 'max';
        ctx.destination.channelInterpretation = 'speakers';
        ctx.destination.channelCount = Math.min(2, maxOut);
      } catch {
        // ignore on restricted browsers
      }
      if (this.masterAnalyser) {
        this.masterAnalyser.connect(this.defaultOutGain);
      } else {
        this.driveOutSum.connect(this.defaultOutGain);
      }
      this.defaultOutGain.connect(ctx.destination);
      return;
    }

    // Engage 3-way crossover tap from masterAnalyser
    if (this.masterAnalyser && this.driveSubFilter && this.driveUpperSum) {
      this.masterAnalyser.connect(this.driveSubFilter);
      this.masterAnalyser.connect(this.driveUpperSum);
    }

    DRIVE_WAY_IDS.forEach((id) => {
      const g = this.driveWayGains[id];
      const an = this.driveAnalysers[id];
      if (!g) return;
      try {
        g.disconnect();
      } catch {
        // ignore
      }
      if (an) {
        try {
          g.connect(an);
        } catch {
          // ignore
        }
      }
      try {
        this.driveWaySplitters[id]?.disconnect();
      } catch {
        // ignore
      }
      this.driveWaySplitters[id] = null;
    });

    if (!useDiscrete) {
      try {
        ctx.destination.channelCountMode = 'max';
        ctx.destination.channelInterpretation = 'speakers';
        ctx.destination.channelCount = Math.min(2, maxOut);
      } catch {
        // ignore on restricted browsers
      }
      DRIVE_WAY_IDS.forEach((id) => {
        this.driveWayGains[id]?.connect(this.driveOutSum!);
      });
      this.driveOutSum.connect(this.defaultOutGain);
      this.defaultOutGain.connect(ctx.destination);
      return;
    }

    // Explicit discrete multi-channel output graph
    try {
      ctx.destination.channelInterpretation = 'discrete';
      ctx.destination.channelCountMode = 'explicit';
      ctx.destination.channelCount = targetChCount;
    } catch {
      // Fallback to stereo if OS/driver refuses explicit channel count
      this.driveRoutingSignature = 'stereo';
      DRIVE_WAY_IDS.forEach((id) => {
        this.driveWayGains[id]?.connect(this.driveOutSum!);
      });
      this.driveOutSum.connect(this.defaultOutGain);
      this.defaultOutGain.connect(ctx.destination);
      return;
    }

    const merger = ctx.createChannelMerger(targetChCount);
    const sumSplitter = ctx.createChannelSplitter(2);
    this.driveOutMerger = merger;
    this.driveSumSplitter = sumSplitter;

    this.driveOutSum.connect(this.defaultOutGain);
    this.defaultOutGain.connect(sumSplitter);
    sumSplitter.connect(merger, 0, 0);
    sumSplitter.connect(merger, 1, 1);

    DRIVE_WAY_IDS.forEach((id) => {
      const g = this.driveWayGains[id];
      if (!g) return;
      const start = activePairMap[id];
      if (start >= 2) {
        const sp = ctx.createChannelSplitter(2);
        this.driveWaySplitters[id] = sp;
        g.connect(sp);
        sp.connect(merger, 0, start);
        sp.connect(merger, 1, start + 1);
      } else {
        g.connect(this.driveOutSum!);
      }
    });

    merger.connect(ctx.destination);
  }

  getDriveRoutingStatus(driveState?: DriveRackState): {
    mode: 'discrete' | 'stereo-sum';
    maxOutChannels: number;
    activeOutChannels: number;
    ways: Record<DriveWayId, { activePairLabel: string; isDiscrete: boolean; isFallback: boolean }>;
  } {
    const state = driveState ?? this.lastDriveRackState;
    const maxOut = this.getMaxOutputChannels();
    const ways = {
      sub: { activePairLabel: 'OUT 1–2', isDiscrete: false, isFallback: false },
      mid: { activePairLabel: 'OUT 1–2', isDiscrete: false, isFallback: false },
      high: { activePairLabel: 'OUT 1–2', isDiscrete: false, isFallback: false },
    };
    let discreteActive = false;
    let activeOutChannels = 2;
    if (state) {
      DRIVE_WAY_IDS.forEach((id) => {
        const req = state[id]?.outputPair ?? 'DEFAULT';
        const start = this.pairToStartIndex(req);
        if (start < 0) {
          ways[id] = { activePairLabel: 'OUT 1–2', isDiscrete: false, isFallback: false };
        } else if (start + 2 <= maxOut) {
          ways[id] = {
            activePairLabel: `CH ${start + 1}–${start + 2}`,
            isDiscrete: start >= 2,
            isFallback: false,
          };
          if (start >= 2) {
            discreteActive = true;
            activeOutChannels = Math.max(activeOutChannels, start + 2);
          }
        } else {
          ways[id] = { activePairLabel: 'OUT 1–2', isDiscrete: false, isFallback: true };
        }
      });
    }
    return {
      mode: discreteActive ? 'discrete' : 'stereo-sum',
      maxOutChannels: maxOut,
      activeOutChannels: discreteActive ? activeOutChannels : 2,
      ways,
    };
  }

  updateDriveRack(driveState: DriveRackState) {
    this.lastDriveRackState = driveState;
    if (!this.ctx || !this.driveOutSum) return;
    this.syncDriveDiscreteRouting(driveState);
    const now = this.ctx.currentTime;
    const anySolo = DRIVE_WAY_IDS.some((id) => driveState[id]?.solo);
    const maxOut = this.getMaxOutputChannels();
    if (this.driveSubFilter && driveState.sub?.lpfHz) {
      this.driveSubFilter.frequency.setTargetAtTime(Math.max(40, Math.min(2000, driveState.sub.lpfHz)), now, 0.02);
    }
    if (this.driveMidFilter && driveState.mid?.lpfHz) {
      this.driveMidFilter.frequency.setTargetAtTime(Math.max(150, Math.min(16000, driveState.mid.lpfHz)), now, 0.02);
    }
    DRIVE_WAY_IDS.forEach((id) => {
      const g = this.driveWayGains[id];
      const dly = this.driveWayDelays[id];
      const way = driveState[id];
      if (!g || !way) return;
      const start = this.pairToStartIndex(way.outputPair);
      const isDiscreteOut = start >= 2 && start + 2 <= maxOut;
      const masterMuteGate = isDiscreteOut && this.defaultDestinationMuted ? 0 : 1;
      const audible = !way.mute && (!anySolo || way.solo);
      const lin = audible ? faderPctToLinearGain(way.faderPct) * (way.polarity ? -1 : 1) * masterMuteGate : 0;
      g.gain.setTargetAtTime(lin, now, 0.015);
      if (dly) {
        // Apply per-way alignment delay ONLY on discrete multi-channel outputs.
        // In stereo-sum mode (OUT 1-2), delaying complementary crossover bands creates comb-filter notches.
        const effectiveDelaySec = isDiscreteOut ? Math.max(0, Math.min(0.05, (way.delayMs ?? 0) / 1000)) : 0;
        dly.delayTime.setTargetAtTime(effectiveDelaySec, now, 0.015);
      }
    });
  }

  stopTestSignal() {
    if (this.testGenSweepTimer !== null) {
      window.clearInterval(this.testGenSweepTimer);
      this.testGenSweepTimer = null;
    }
    try {
      if (this.testGenNode && 'stop' in this.testGenNode && typeof (this.testGenNode as OscillatorNode).stop === 'function') {
        (this.testGenNode as OscillatorNode).stop();
      }
      this.testGenNode?.disconnect();
      this.testGenGain?.disconnect();
    } catch {
      // ignore
    }
    this.testGenNode = null;
    this.testGenGain = null;
    this.testGenMode = 'off';
  }

  startTestSignal(
    mode: 'pink' | 'white' | 'sine' | 'sweep',
    freqHz = 1000,
    levelDb = -18,
    target: 'MAIN' | 'SUB' | 'MID' | 'HIGH' = 'MAIN',
  ) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.stopTestSignal();
    const ctx = this.ctx;
    const clampedFreq = Math.max(20, Math.min(18000, freqHz));
    const clampedDb = Math.max(-48, Math.min(0, levelDb));
    const lin = Math.pow(10, clampedDb / 20);
    const outGain = ctx.createGain();
    outGain.gain.value = lin;

    let src: AudioNode;
    if (mode === 'pink' || mode === 'white') {
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          if (mode === 'white') {
            data[i] = white * 0.45;
          } else {
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
            b6 = white * 0.115926;
          }
        }
      }
      const bSrc = ctx.createBufferSource();
      bSrc.buffer = buf;
      bSrc.loop = true;
      bSrc.start();
      src = bSrc;
    } else {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = mode === 'sweep' ? 40 : clampedFreq;
      osc.start();
      if (mode === 'sweep') {
        const startT = ctx.currentTime;
        this.testGenSweepTimer = window.setInterval(() => {
          if (!this.ctx || this.testGenMode !== 'sweep') return;
          const phase = ((this.ctx.currentTime - startT) % 4.0) / 4.0;
          const f = 35 * Math.pow(16000 / 35, phase);
          osc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.02);
        }, 45);
      }
      src = osc;
    }

    src.connect(outGain);
    const wayDest =
      target === 'SUB'
        ? this.driveWayDelays.sub
        : target === 'MID'
          ? this.driveWayDelays.mid
          : target === 'HIGH'
            ? this.driveWayDelays.high
            : this.masterBusGain;
    if (wayDest) {
      outGain.connect(wayDest);
    } else if (this.defaultOutGain) {
      outGain.connect(this.defaultOutGain);
    }

    this.testGenNode = src;
    this.testGenGain = outGain;
    this.testGenMode = mode;
    this.testGenTarget = target;
    this.testGenFreq = clampedFreq;
    this.testGenLevelDb = clampedDb;
  }

  updateTestSignalParams(freqHz?: number, levelDb?: number) {
    if (!this.ctx || this.testGenMode === 'off') return;
    if (typeof levelDb === 'number' && this.testGenGain) {
      this.testGenLevelDb = Math.max(-48, Math.min(0, levelDb));
      this.testGenGain.gain.setTargetAtTime(Math.pow(10, this.testGenLevelDb / 20), this.ctx.currentTime, 0.02);
    }
    if (typeof freqHz === 'number' && this.testGenMode === 'sine' && this.testGenNode) {
      this.testGenFreq = Math.max(20, Math.min(18000, freqHz));
      (this.testGenNode as OscillatorNode).frequency?.setTargetAtTime(this.testGenFreq, this.ctx.currentTime, 0.02);
    }
  }

  getTestSignalStatus() {
    return {
      mode: this.testGenMode,
      target: this.testGenTarget,
      freqHz: this.testGenFreq,
      levelDb: this.testGenLevelDb,
    };
  }

  triggerReverbTestImpulse(kind: 'snare' | 'click' = 'snare') {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = kind === 'click' ? 0.045 : 0.19;
    const len = Math.max(64, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      if (kind === 'click') {
        data[i] = (i < 16 ? 0.9 : 0) * Math.exp(-t * 120) + (Math.random() * 2 - 1) * Math.exp(-t * 80) * 0.25;
      } else {
        const body = Math.sin(2 * Math.PI * (190 - 95 * (t / dur)) * t) * Math.exp(-t * 28) * 0.55;
        const wire = (Math.random() * 2 - 1) * Math.exp(-t * 22) * 0.65;
        data[i] = body + wire;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.68;
    src.connect(g);
    if (this.fxReverbPreDelay) {
      g.connect(this.fxReverbPreDelay);
    }
    if (this.masterBusGain) {
      const dry = ctx.createGain();
      dry.gain.value = 0.35;
      g.connect(dry);
      dry.connect(this.masterBusGain);
    }
    src.start(now);
  }

  async loadCustomReverbIr(file: File): Promise<{
    name: string;
    lengthSec: number;
    sampleRate: number;
    envelope: number[];
  } | null> {
    if (!this.ctx || !this.fxReverbConvolver) return null;
    try {
      const arr = await file.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arr);
      this.fxReverbConvolver.buffer = decoded;
      this.customReverbIrActive = true;
      const ch0 = decoded.getChannelData(0);
      const bins = 48;
      const step = Math.max(1, Math.floor(ch0.length / bins));
      const env: number[] = [];
      let maxVal = 0.0001;
      for (let i = 0; i < bins; i++) {
        let sumSq = 0;
        const start = i * step;
        const end = Math.min(ch0.length, start + step);
        for (let j = start; j < end; j++) sumSq += ch0[j] * ch0[j];
        const rms = Math.sqrt(sumSq / Math.max(1, end - start));
        if (rms > maxVal) maxVal = rms;
        env.push(rms);
      }
      return {
        name: file.name.replace(/\.[^.]+$/, ''),
        lengthSec: Number(decoded.duration.toFixed(2)),
        sampleRate: decoded.sampleRate,
        envelope: env.map((v) => Math.max(0.02, v / maxVal)),
      };
    } catch {
      return null;
    }
  }

  clearCustomReverbIr() {
    this.customReverbIrActive = false;
    this.fxReverbIrKey = '';
  }

  getDriveWayLevels(): Record<DriveWayId, number> {
    const out: Record<DriveWayId, number> = { sub: 0, mid: 0, high: 0 };
    if (!this.isAudioRunning || !this.ctx) return out;
    DRIVE_WAY_IDS.forEach((id) => {
      const an = this.driveAnalysers[id];
      if (!an) return;
      const buf = this.driveTimeBufs[id];
      an.getFloatTimeDomainData(buf);
      const { rmsDb } = computeWaveformPeakRms(buf);
      if (rmsDb > -68) {
        out[id] = Math.min(100, Math.max(0, Math.round(((rmsDb + 68) / 68) * 100)));
      }
    });
    return out;
  }

  getMaxOutputChannels(): number {
    if (!this.ctx) return 2;
    return Math.max(2, this.ctx.destination.maxChannelCount || 2);
  }

  measureDrivePhaseAndDelay(
    refWayId: DriveWayId = 'mid',
    cmpWayId: DriveWayId = 'sub',
  ): {
    correlation: number;
    delayMs: number;
    distanceM: number;
    invertSuggested: boolean;
    hasSignal: boolean;
    sampleRate: number;
    maxOutChannels: number;
  } {
    const sampleRate = this.ctx?.sampleRate || 48000;
    const maxOutChannels = this.getMaxOutputChannels();
    const refAn = this.driveAnalysers[refWayId];
    const cmpAn = this.driveAnalysers[cmpWayId];
    if (!this.isAudioRunning || !this.ctx || !refAn || !cmpAn) {
      return {
        correlation: 1,
        delayMs: 0,
        distanceM: 0,
        invertSuggested: false,
        hasSignal: false,
        sampleRate,
        maxOutChannels,
      };
    }

    const refBuf = this.driveTimeBufs[refWayId];
    const cmpBuf = this.driveTimeBufs[cmpWayId];
    refAn.getFloatTimeDomainData(refBuf);
    cmpAn.getFloatTimeDomainData(cmpBuf);

    let refEnergy = 0;
    let cmpEnergy = 0;
    const n = Math.min(refBuf.length, cmpBuf.length, 512);
    for (let i = 0; i < n; i++) {
      refEnergy += refBuf[i] * refBuf[i];
      cmpEnergy += cmpBuf[i] * cmpBuf[i];
    }
    if (refEnergy < 1e-6 || cmpEnergy < 1e-6) {
      return {
        correlation: 0,
        delayMs: 0,
        distanceM: 0,
        invertSuggested: false,
        hasSignal: false,
        sampleRate,
        maxOutChannels,
      };
    }

    const denom = Math.sqrt(refEnergy * cmpEnergy) || 1;
    // Direct zero-lag correlation
    let dot0 = 0;
    for (let i = 0; i < n; i++) dot0 += refBuf[i] * cmpBuf[i];
    const zeroLagCorr = Math.max(-1, Math.min(1, dot0 / denom));

    // Coarse cross-correlation lag search (±12 ms window)
    const maxLag = Math.min(220, Math.floor((0.012 * sampleRate) / 2));
    let bestLag = 0;
    let bestAbs = Math.abs(zeroLagCorr);
    let bestVal = zeroLagCorr;
    for (let lag = -maxLag; lag <= maxLag; lag += 2) {
      let s = 0;
      const start = Math.max(0, -lag);
      const end = Math.min(n, n - lag);
      for (let i = start; i < end; i++) {
        s += refBuf[i] * cmpBuf[i + lag];
      }
      const c = s / denom;
      if (Math.abs(c) > bestAbs) {
        bestAbs = Math.abs(c);
        bestVal = c;
        bestLag = lag;
      }
    }

    const delayMs = Number(Math.abs((bestLag / sampleRate) * 1000).toFixed(2));
    const distanceM = Number((delayMs * 0.343).toFixed(2));
    return {
      correlation: Number(zeroLagCorr.toFixed(2)),
      delayMs,
      distanceM,
      invertSuggested: bestVal < -0.25,
      hasSignal: true,
      sampleRate,
      maxOutChannels,
    };
  }

  updateAllChannels(
    channels: MixerChannel[],
    ctxParams: {
      xtec: XtecState;
      fxRack: FxRackState;
      geq: GeqState;
      global: GlobalParams;
      talkback: boolean;
      monoSum: boolean;
      licenseActivated: boolean;
      proQBands?: ProQBand[];
      roomEqActive?: boolean;
    },
    delta?: {
      prevChannels?: MixerChannel[];
      forceAllChannels?: boolean;
      skipMaster?: boolean;
      skipWorklet?: boolean;
      skipFxRack?: boolean;
    },
  ) {
    let anyInputSolo = false;
    let anyFxSolo = false;
    const chMap = new Map<number, MixerChannel>();
    for (let i = 0; i < channels.length; i++) {
      const c = channels[i];
      chMap.set(c.id, c);
      if (c.kind === 'input' && c.solo) anyInputSolo = true;
      if (c.kind === 'fx' && c.solo) anyFxSolo = true;
    }
    const anySolo = anyInputSolo || anyFxSolo;

    const prevMap =
      delta?.prevChannels && !delta.forceAllChannels
        ? new Map<number, MixerChannel>(delta.prevChannels.map((c) => [c.id, c]))
        : null;

    // If any DCA/GRP/solo changed, force update all audio chains because they affect dependents
    let routingBusChanged = !prevMap;
    if (prevMap) {
      let prevInputSolo = false;
      let prevFxSolo = false;
      for (let i = 0; i < channels.length; i++) {
        const c = channels[i];
        const pc = prevMap.get(c.id);
        if (c.kind === 'input' && pc?.solo) prevInputSolo = true;
        if (c.kind === 'fx' && pc?.solo) prevFxSolo = true;
        if ((c.kind === 'dca' || c.kind === 'grp') && pc !== c) {
          routingBusChanged = true;
        }
      }
      if (prevInputSolo !== anyInputSolo || prevFxSolo !== anyFxSolo) routingBusChanged = true;
    }

    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (ch.kind !== 'input' && ch.kind !== 'fx') continue;
      if (!routingBusChanged && prevMap && prevMap.get(ch.id) === ch) continue;
      this.updateChannel(ch, channels, {
        xtec: ctxParams.xtec,
        fxRack: ctxParams.fxRack,
        monoSum: ctxParams.monoSum,
        licenseActivated: ctxParams.licenseActivated,
        anySolo,
        chMap,
      });
    }
    if (!delta?.skipMaster) {
      this.updateMaster(
        channels,
        ctxParams.geq,
        ctxParams.global,
        ctxParams.talkback,
        ctxParams.licenseActivated,
        ctxParams.proQBands,
        ctxParams.roomEqActive,
      );
    }
    if (!delta?.skipWorklet) {
      this.updateMasterWorklet(channels, ctxParams.monoSum, ctxParams.licenseActivated, ctxParams.fxRack);
    }
    if (!delta?.skipFxRack) {
      this.applyFxRackParams(ctxParams.fxRack, ctxParams.licenseActivated);
    }
  }

  updateMasterWorklet(
    channels: MixerChannel[],
    monoSum: boolean,
    licenseActivated: boolean,
    fxRack?: FxRackState,
  ) {
    if (!this.ctx || !this.masterWorklet) return;
    const masterCh = channels.find((c) => c.isMaster);
    if (!masterCh) return;
    const hd = masterCh.heater;
    const now = this.ctx.currentTime;
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    const params = this.masterWorklet.parameters as unknown as Map<string, AudioParam>;
    const setP = (name: string, val: number) => {
      const p = params.get(name);
      if (p) p.setTargetAtTime(val, now, 0.02);
    };

    // Apply X32 Edison EX1 stereo spread if active on Master / Bus / Parallel
    let edisonMult = 1.0;
    if (licenseActivated && fxRack) {
      const masterIns = resolveInsertSlotsForTarget(fxRack, MASTER_CH_ID, X32_PLUGIN_CATALOG);
      for (const { slot } of masterIns) {
        if (slot.engine.toLowerCase().includes('edison') && slot.pluginParams) {
          edisonMult = Math.max(0.2, Math.min(1.8, (slot.pluginParams.spread ?? 100) / 100));
          break;
        }
      }
    }

    const clipModeIdx = hd.clipMode === 'Hard' ? 1 : hd.clipMode === 'Tape' ? 2 : 0;
    setP('limiterOn', hd.limiter !== false && this.speakerLimitEnabled ? 1 : 0);
    // Respect user speaker limiter ceiling (default -0.5 dBTP) for open unchoked headroom
    const safeCeil = hd.stages?.clipper
      ? Math.min(this.speakerLimitCeilingDb, Math.max(-3.0, hd.clipThr ?? this.speakerLimitCeilingDb))
      : this.speakerLimitCeilingDb;
    setP('limiterCeilingDb', clamp(safeCeil, -12, 0));
    setP(
      'stereoWidth',
      clamp(monoSum || hd.monoizer ? 0 : ((hd.masterWidth ?? 100) / 100) * edisonMult, 0, 2),
    );
    setP('monoizer', monoSum || hd.monoizer ? 1 : 0);
    setP('trIntensity', clamp(licenseActivated && hd.stages?.transients ? hd.trIntensity || 0 : 0, 0, 100));
    setP('trAtk', clamp(hd.trAtk || 0, -100, 100));
    setP('trSustain', clamp((hd.trSustain || 0) / 4, -100, 100));
    setP('clipperOn', hd.stages?.clipper ? 1 : 0);
    setP('clipThrDb', clamp(hd.clipThr ?? -1.5, -24, 0));
    setP('clipMode', clipModeIdx);
  }

  applyFxRackParams(fxRack: FxRackState, licenseActivated = true) {
    if (!this.ctx) return;
    this.syncDynamicFxRouting(fxRack);
    const now = this.ctx.currentTime;

    const findSlotForEngine = (eng: 'REVERB_A' | 'REVERB_B' | 'DELAY' | 'MOD') => {
      for (const sid of [1, 2, 3, 4] as const) {
        if (this.fxEngineAssignments[sid] === eng) return fxRack.slots[sid];
      }
      return null;
    };

    // 1. Engine A (Main Reverb) — always active on FX1-FX4 Send/Return when powered
    const revASlot = findSlotForEngine('REVERB_A');
    if (revASlot && this.fxReverbConvolver) {
      const p = revASlot.pluginParams;
      const hiCutVal = p?.highCut ?? p?.hiCut;
      const loCutVal = p?.lowCut ?? p?.loCut;
      const preDelayVal = p?.predelay ?? p?.preDelay;
      const rev = computeReverbIrParams(
        p?.decay !== undefined ? Math.min(100, Math.max(0, (p.decay / 6) * 100)) : revASlot.p1,
        hiCutVal !== undefined ? Math.min(100, Math.max(0, ((hiCutVal - 1500) / 16500) * 100)) : revASlot.p3,
        revASlot.engine.toLowerCase().includes('plate'),
      );
      const revKey = `${rev.seconds.toFixed(1)}_${rev.decayExp.toFixed(1)}_${this.fxReverbShape}`;
      if (!this.customReverbIrActive && this.fxReverbIrKey !== revKey) {
        this.fxReverbIrKey = revKey;
        if (this.fxReverbIrTimer) clearTimeout(this.fxReverbIrTimer);
        const sec = rev.seconds;
        const exp = rev.decayExp;
        const shape = this.fxReverbShape;
        this.fxReverbIrTimer = setTimeout(() => {
          this.fxReverbIrTimer = null;
          if (!this.ctx || !this.fxReverbConvolver || this.customReverbIrActive) return;
          const nextIr = this.createImpulseResponse(sec, exp, shape);
          if (nextIr) this.fxReverbConvolver.buffer = nextIr;
        }, 120);
      }
      const preSec = preDelayVal !== undefined ? Math.max(0, Math.min(0.2, preDelayVal / 1000)) : rev.preDelaySec;
      const hpfHz = loCutVal !== undefined ? Math.max(20, Math.min(1000, loCutVal)) : 95;
      const lpfHz = hiCutVal !== undefined ? Math.max(1000, Math.min(20000, hiCutVal)) : rev.lpfHz;
      const baseMixGain = typeof p?.mix === 'number' ? Math.max(0, Math.min(1.0, p.mix / 100)) : 0.6;
      const revWet = revASlot.power ? baseMixGain : 0;
      this.fxReverbPreDelay?.delayTime.setTargetAtTime(preSec, now, 0.02);
      this.fxReverbHpf?.frequency.setTargetAtTime(hpfHz, now, 0.03);
      this.fxReverbLpf?.frequency.setTargetAtTime(lpfHz, now, 0.03);
      this.fxReverbWetGain?.gain.setTargetAtTime(revWet, now, 0.02);

      // Drive already-connected Engine A tone, ER/Tail, modulation, pan & M/S stereo width nodes
      if (this.fxReverbLowShelf && typeof p?.lowShelf === 'number') {
        this.fxReverbLowShelf.gain.setTargetAtTime(Math.max(-12, Math.min(12, p.lowShelf)), now, 0.025);
      }
      if (this.fxReverbHighShelf && typeof p?.highShelf === 'number') {
        this.fxReverbHighShelf.gain.setTargetAtTime(Math.max(-12, Math.min(12, p.highShelf)), now, 0.025);
      }
      if (this.fxReverbEarlyGain) {
        // Keep raw pre-convolver early tap muted by default — convolver IR already contains true ER taps,
        // avoiding dry comb-filtering against the direct vocal path.
        const erFromDb = typeof p?.erLevel === 'number' ? Math.pow(10, Math.max(-24, Math.min(0, p.erLevel)) / 20) : null;
        if (erFromDb !== null) {
          this.fxReverbEarlyGain.gain.setTargetAtTime(Math.max(0, Math.min(0.18, erFromDb * 0.18)), now, 0.025);
        } else {
          this.fxReverbEarlyGain.gain.setTargetAtTime(0, now, 0.025);
        }
      }
      if (this.fxReverbModLfo && typeof p?.modRate === 'number') {
        this.fxReverbModLfo.frequency.setTargetAtTime(Math.max(0.05, Math.min(5, p.modRate)), now, 0.03);
      }
      if (this.fxReverbModDepth) {
        const modVal = p?.modDepth ?? p?.chorusMod;
        if (typeof modVal === 'number') {
          this.fxReverbModDepth.gain.setTargetAtTime((Math.max(0, Math.min(100, modVal)) / 100) * 0.005, now, 0.03);
        }
      }
      if (this.fxReverbPanner && typeof p?.pan === 'number') {
        this.fxReverbPanner.pan.setTargetAtTime(Math.max(-1, Math.min(1, p.pan / 100)), now, 0.02);
      }
      if (this.fxReverbMsSideGain && typeof p?.stereoWidth === 'number') {
        this.fxReverbMsSideGain.gain.setTargetAtTime(Math.max(0, Math.min(2, p.stereoWidth / 100)), now, 0.025);
      }
    } else {
      this.fxReverbWetGain?.gain.setTargetAtTime(0, now, 0.02);
    }

    // 2. Engine B (Secondary Reverb — Hall / Plate / Room)
    const revBSlot = findSlotForEngine('REVERB_B');
    if (revBSlot && this.fxPlateConvolver) {
      const pB = revBSlot.pluginParams;
      const hiCutB = pB?.highCut ?? pB?.hiCut;
      const loCutB = pB?.lowCut ?? pB?.loCut;
      const preDelayB = pB?.predelay ?? pB?.preDelay;
      const plate = computeReverbIrParams(
        pB?.decay !== undefined ? Math.min(100, Math.max(0, (pB.decay / 6) * 100)) : revBSlot.p1,
        hiCutB !== undefined ? Math.min(100, Math.max(0, ((hiCutB - 1500) / 16500) * 100)) : revBSlot.p3,
        revBSlot.engine.toLowerCase().includes('plate'),
      );
      const plateKey = `${plate.seconds.toFixed(1)}_${plate.decayExp.toFixed(1)}`;
      if (this.fxPlateIrKey !== plateKey) {
        this.fxPlateIrKey = plateKey;
        if (this.fxPlateIrTimer) clearTimeout(this.fxPlateIrTimer);
        const sec = plate.seconds;
        const exp = plate.decayExp;
        this.fxPlateIrTimer = setTimeout(() => {
          this.fxPlateIrTimer = null;
          if (!this.ctx || !this.fxPlateConvolver) return;
          const nextIr = this.createImpulseResponse(sec, exp);
          if (nextIr) this.fxPlateConvolver.buffer = nextIr;
        }, 120);
      }
      const preSec = preDelayB !== undefined ? Math.max(0, Math.min(0.2, preDelayB / 1000)) : plate.preDelaySec;
      const hpfHz = loCutB !== undefined ? Math.max(20, Math.min(1000, loCutB)) : 90;
      const lpfHz = hiCutB !== undefined ? Math.max(1000, Math.min(20000, hiCutB)) : plate.lpfHz;
      const revBWet = revBSlot.power ? (typeof pB?.mix === 'number' ? Math.max(0, Math.min(1.25, pB.mix / 100)) : 1.0) : 0;
      this.fxPlatePreDelay?.delayTime.setTargetAtTime(preSec, now, 0.02);
      this.fxPlateHpf?.frequency.setTargetAtTime(hpfHz, now, 0.03);
      this.fxPlateLpf?.frequency.setTargetAtTime(lpfHz, now, 0.03);
      this.fxPlateWetGain?.gain.setTargetAtTime(revBWet, now, 0.02);
    } else {
      this.fxPlateWetGain?.gain.setTargetAtTime(0, now, 0.02);
    }

    // 3. Engine C (True Stereo Delay + Cross-Feedback)
    const delaySlot = findSlotForEngine('DELAY');
    if (delaySlot && this.fxDelayNode && this.fxDelayFeedback) {
      const dly = computeDelaySlotDspParams(delaySlot, this.currentBpm);
      const enabled = Boolean(delaySlot.power);
      const isSendReturn = delaySlot.routeMode !== 'INSERT_CH';
      this.fxDelayNode.delayTime.setTargetAtTime(dly.delayLSec, now, 0.03);
      this.fxDelayRNode?.delayTime.setTargetAtTime(dly.delayRSec, now, 0.03);
      this.fxDelayFeedback.gain.setTargetAtTime(enabled ? dly.feedbackL : 0, now, 0.03);
      this.fxDelayRFeedback?.gain.setTargetAtTime(enabled ? dly.feedbackR : 0, now, 0.03);
      this.fxDelayCrossLtoR?.gain.setTargetAtTime(enabled ? dly.crossFeedback : 0, now, 0.03);
      this.fxDelayCrossRtoL?.gain.setTargetAtTime(enabled ? dly.crossFeedback : 0, now, 0.03);
      this.fxEchoPreDelay?.delayTime.setTargetAtTime(dly.preDelaySec, now, 0.02);
      this.fxEchoHpf?.frequency.setTargetAtTime(dly.hpfHz, now, 0.02);
      this.fxEchoLpf?.frequency.setTargetAtTime(dly.lpfHz, now, 0.02);
      this.fxEchoWetGain?.gain.setTargetAtTime(enabled ? dly.wetGain : 0, now, 0.02);
      // On Send/Return buses, dry vocal is already routed to MAIN L/R — avoid doubling dry signal
      this.fxEchoDirectGain?.gain.setTargetAtTime(enabled && !isSendReturn ? dly.directGain : 0, now, 0.02);
    } else {
      this.fxEchoWetGain?.gain.setTargetAtTime(0, now, 0.02);
      this.fxEchoDirectGain?.gain.setTargetAtTime(0, now, 0.02);
    }

    // 4. Engine D (True Stereo Modulation Engine — Chorus / Flanger / Phaser / Dual Pitch)
    const modSlot = findSlotForEngine('MOD');
    if (modSlot && this.fxChorusLfo && this.fxChorusDepth) {
      const mod = computeModulationSlotDspParams(modSlot);
      const enabled = Boolean(modSlot.power);
      const isSendReturn = modSlot.routeMode !== 'INSERT_CH';
      this.fxChorusLfo.frequency.setTargetAtTime(mod.rateHz, now, 0.03);
      this.fxChorusDelay?.delayTime.setTargetAtTime(mod.baseDelaySec, now, 0.03);
      this.fxModDelayR?.delayTime.setTargetAtTime(mod.baseDelaySec, now, 0.03);
      this.fxChorusDepth.gain.setTargetAtTime(enabled ? mod.depthSec : 0, now, 0.03);
      this.fxModLfoInvertGain?.gain.setTargetAtTime(mod.lfoInvertGain, now, 0.03);
      this.fxModFeedbackL?.gain.setTargetAtTime(enabled ? mod.feedbackGain : 0, now, 0.03);
      this.fxModFeedbackR?.gain.setTargetAtTime(enabled ? mod.feedbackGain : 0, now, 0.03);
      this.fxModHpf?.frequency.setTargetAtTime(mod.loCutHz, now, 0.03);
      this.fxModWetGain?.gain.setTargetAtTime(enabled ? mod.wetGain : 0, now, 0.02);
      this.fxModDryGain?.gain.setTargetAtTime(enabled && !isSendReturn ? mod.dryGain : 0, now, 0.02);
    } else {
      this.fxModWetGain?.gain.setTargetAtTime(0, now, 0.02);
      this.fxModDryGain?.gain.setTargetAtTime(0, now, 0.02);
    }

    // 5. Apply FX5-FX8 Inserts targeted at MAIN L/R (63), BUS_GROUP, or PARALLEL (channel inserts run in updateChannel)
    let hiShelfDb = 0;
    let hiShelfHz = 5200;
    let subShelfDb = 0;
    let subShelfHz = 85;
    let midPeakDb = 0;
    let midPeakHz = 700;
    let masterCompThr = 0;
    let masterCompRatio = 1;

    if (licenseActivated) {
      const masterInserts = resolveInsertSlotsForTarget(fxRack, MASTER_CH_ID, X32_PLUGIN_CATALOG);
      for (const { slot: sl } of masterInserts) {
        const p = sl.pluginParams || {};
        const eng = sl.engine.toLowerCase();
        if (eng.includes('exciter')) {
          hiShelfHz = Math.max(1500, Math.min(12000, p.hiTune ?? 5200));
          hiShelfDb += ((p.harmonics ?? 44) / 100) * ((p.zeroFill ?? 36) / 100) * 4.2;
          subShelfHz = Math.max(45, Math.min(140, p.bassTune ?? 80));
          subShelfDb += ((p.bigBottom ?? 26) / 100) * 2.2;
        } else if (eng.includes('sub octaver')) {
          subShelfHz = Math.max(45, Math.min(160, p.xover ?? 95));
          subShelfDb += (((p.sub1 ?? 50) * 0.65 + (p.sub2 ?? 30) * 0.45) / 100) * 4.2;
        } else if (eng.includes('xtec eq5')) {
          midPeakHz = Math.max(200, Math.min(7000, p.midDipHz ?? 700));
          midPeakDb -= (p.midDipAtt ?? 3) * 0.5;
          hiShelfHz = Math.max(1500, Math.min(8000, p.hiPeakHz ?? 3000));
          hiShelfDb += (p.hiPeakGain ?? 4) * 0.4;
          subShelfDb += (p.loPeakGain ?? 3) * 0.3;
        } else if (eng.includes('dual xtec eq1')) {
          subShelfHz = 60;
          subShelfDb += (p.loBoost ?? 4.5) * 0.38;
          midPeakHz = 120;
          midPeakDb -= (p.loAtt ?? 3.0) * 0.35;
          hiShelfHz = 10000;
          hiShelfDb += ((p.hiBoost ?? 5.0) - (p.hiAtt ?? 1.5)) * 0.42;
        } else if (eng.includes('trueq')) {
          subShelfDb += (p.tiltLow ?? 0) * 0.45;
          midPeakDb += (p.lowMid ?? 0) * 0.45;
          hiShelfDb += ((p.air ?? 0) + (p.presence ?? 0)) * 0.35;
        } else if (eng.includes('deesser')) {
          const cutA = p.cutA ?? 6.5;
          const cutB = p.cutB ?? 4.5;
          midPeakHz = Math.max(2500, Math.min(14000, cutB > cutA ? p.freqB ?? 8600 : p.freqA ?? 5800));
          midPeakDb -= Math.max(cutA, cutB) * 0.5;
        } else if (eng.includes('combinator')) {
          masterCompThr = Math.max(-24, Math.min(0, p.threshold ?? -8));
          masterCompRatio = Math.max(1.2, Math.min(6, p.ratio ?? 2.2));
        } else if (eng.includes('fair comp')) {
          const fMix = p.mix ?? 0;
          const fThr = p.threshold ?? 0;
          if (fMix > 1 && fThr < -0.1) {
            masterCompThr = Math.max(-22, Math.min(0, fThr));
            masterCompRatio = 1.4 + ((p.bias ?? 0) / 100) * 2.4;
          }
        } else if (eng.includes('ultimo comp')) {
          const uMix = p.mix ?? 0;
          const uIn = p.input ?? 0;
          if (uMix > 1 || Math.abs(uIn) > 0.25) {
            const inPush = (uIn - 10) * 0.35;
            masterCompThr = Math.max(-26, Math.min(-2, -10 - inPush));
            masterCompRatio = sl.ratio === 'ALL' ? 12 : Math.min(8, Number.parseFloat(sl.ratio) || 3);
          }
        } else if (eng.includes('leisure comp')) {
          const lMix = p.mix ?? 100;
          const lPr = p.peakRed ?? 0;
          if (lMix > 1 && lPr > 1) {
            masterCompThr = Math.max(-22, Math.min(0, -(lPr / 100) * 18));
            masterCompRatio = (p.limitMode ?? 35) > 65 ? 5 : 2.4;
          }
        }
      }
    }

    const masterCompActive = masterCompRatio > 1.01 && masterCompThr < -0.05;
    const masterToneActive =
      Math.abs(subShelfDb) >= 0.05 || Math.abs(midPeakDb) >= 0.05 || Math.abs(hiShelfDb) >= 0.05;
    const nextTailSig = `${masterToneActive ? 1 : 0}${masterCompActive ? 1 : 0}`;
    if (
      nextTailSig !== this.masterTailSig &&
      this.masterSubDelay &&
      this.masterSubOctShelf &&
      this.masterMidSculpt &&
      this.masterExciterShelf &&
      this.masterCompressor &&
      this.masterPostCompBus
    ) {
      this.masterTailSig = nextTailSig;
      try { this.masterSubDelay.disconnect(); } catch { /* ignore */ }
      try { this.masterSubOctShelf.disconnect(); } catch { /* ignore */ }
      try { this.masterMidSculpt.disconnect(); } catch { /* ignore */ }
      try { this.masterExciterShelf.disconnect(); } catch { /* ignore */ }
      try { this.masterCompressor.disconnect(); } catch { /* ignore */ }

      let tail: AudioNode = this.masterSubDelay;
      if (masterToneActive) {
        tail.connect(this.masterSubOctShelf);
        this.masterSubOctShelf.connect(this.masterMidSculpt);
        this.masterMidSculpt.connect(this.masterExciterShelf);
        tail = this.masterExciterShelf;
      }
      if (masterCompActive) {
        tail.connect(this.masterCompressor);
        this.masterCompressor.connect(this.masterPostCompBus);
      } else {
        tail.connect(this.masterPostCompBus);
      }
    }

    this.masterCompressor?.threshold.setTargetAtTime(masterCompThr, now, 0.02);
    this.masterCompressor?.ratio.setTargetAtTime(masterCompRatio, now, 0.02);
    this.masterSubOctShelf?.frequency.setTargetAtTime(subShelfHz, now, 0.025);
    this.masterSubOctShelf?.gain.setTargetAtTime(Math.max(-8, Math.min(9, subShelfDb)), now, 0.025);
    this.masterMidSculpt?.frequency.setTargetAtTime(midPeakHz, now, 0.025);
    this.masterMidSculpt?.gain.setTargetAtTime(Math.max(-8, Math.min(8, midPeakDb)), now, 0.025);
    this.masterExciterShelf?.frequency.setTargetAtTime(hiShelfHz, now, 0.025);
    this.masterExciterShelf?.gain.setTargetAtTime(Math.max(-8, Math.min(9, hiShelfDb)), now, 0.025);
  }

  setWinAudioProfile(
    profile: WinAudioProfile,
    bufferSamples: AudioBufferSize = this.preferredBufferSamples,
    customLatencyMs: number | null = this.preferredCustomLatencyMs,
  ) {
    const normalizedCustom =
      typeof customLatencyMs === 'number' && Number.isFinite(customLatencyMs) && customLatencyMs > 0
        ? Number(Math.max(0.5, Math.min(40.0, customLatencyMs)).toFixed(1))
        : null;
    const cfg = resolveAudioLatencyConfig(profile, bufferSamples, normalizedCustom);
    this.preferredProfile = profile;
    this.preferredBufferSamples = bufferSamples;
    this.preferredCustomLatencyMs = normalizedCustom;
    this.preferredSampleRate = cfg.sampleRate;
    this.preferredLatencyHint = cfg.latencyHint;
    this.targetLatencyMs = cfg.targetMs;
  }

  setBufferSamples(bufferSamples: AudioBufferSize) {
    this.setWinAudioProfile(this.preferredProfile, bufferSamples, null);
  }

  setCustomLatencyMs(customLatencyMs: number | null) {
    this.setWinAudioProfile(this.preferredProfile, this.preferredBufferSamples, customLatencyMs);
  }

  getPendingRestart(): boolean {
    if (!this.ctx) return false;
    const srMismatch =
      this.appliedSampleRate !== null && Math.abs(this.appliedSampleRate - this.preferredSampleRate) > 200;
    const hintMismatch =
      this.appliedLatencyHint !== null &&
      String(this.appliedLatencyHint) !== String(this.preferredLatencyHint);
    const customMismatch = this.appliedCustomLatencyMs !== this.preferredCustomLatencyMs;
    return srMismatch || hintMismatch || customMismatch;
  }

  async resumeAudio(): Promise<AudioContextState | 'uninitialized'> {
    if (!this.ctx) return 'uninitialized';
    const state = this.ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      try {
        await withTimeout(this.ctx.resume(), 2000, 'AudioContext.resume');
      } catch {
        // ignore resume timeout/error
      }
    }
    return this.ctx.state;
  }

  setMuteDefaultDestination(muted: boolean) {
    this.defaultDestinationMuted = muted;
    if (this.ctx && this.defaultOutGain) {
      this.defaultOutGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.015);
    }
  }

  private async teardownContextOnly() {
    try {
      this.fxChorusLfo?.stop();
    } catch {
      // ignore
    }
    if (this.ctx) {
      try {
        this.ctx.onstatechange = null;
      } catch {
        // ignore
      }
      try {
        await withTimeout(this.ctx.close(), 2000, 'AudioContext.close');
      } catch {
        // ignore close timeout/error
      }
    }
    this.ctx = null;
    this.appliedSampleRate = null;
    this.appliedLatencyHint = null;
    this.chains.clear();
    this.matrixChains.clear();
    this.mtx1Analyser = null;
    if (this.fxReverbIrTimer) {
      clearTimeout(this.fxReverbIrTimer);
      this.fxReverbIrTimer = null;
    }
    if (this.fxPlateIrTimer) {
      clearTimeout(this.fxPlateIrTimer);
      this.fxPlateIrTimer = null;
    }
    this.masterProQFilters = [];
    this.masterSafetyLimiter = null;
    this.fxSlotInputAnalysers = { 1: null, 2: null, 3: null, 4: null };
    this.fxRouteSignature = '';
    this.masterWorklet = null;
    this.masterWorkletActive = false;
    this.masterTailSig = '00';
    this.masterLimiterGrDb = 0;
    this.defaultOutGain = null;
    this.driveOutSum = null;
    this.driveOutMerger = null;
    this.driveSumSplitter = null;
    this.driveUpperSum = null;
    this.driveWaySplitters = { sub: null, mid: null, high: null };
    this.driveRoutingSignature = '';
    this.driveWayGains = { sub: null, mid: null, high: null };
    this.driveAnalysers = { sub: null, mid: null, high: null };
    this.appliedCustomLatencyMs = null;
    this.fxReverbLayer2Connected = false;
    this.wavProcessor = null;
    this.wavSinkGain = null;
  }

  async resetContextForProfileIfIdle(
    profile: WinAudioProfile,
    bufferSamples: AudioBufferSize = this.preferredBufferSamples,
    customLatencyMs: number | null = this.preferredCustomLatencyMs,
  ): Promise<{ recreated: boolean; sampleRate: number; pendingRestart: boolean }> {
    this.setWinAudioProfile(profile, bufferSamples, customLatencyMs);
    if (!this.ctx) {
      return { recreated: false, sampleRate: this.preferredSampleRate, pendingRestart: false };
    }
    if (this.isAudioRunning || this.outputSinks.size > 0 || this.isRecordingWav) {
      return {
        recreated: false,
        sampleRate: this.ctx.sampleRate,
        pendingRestart: this.getPendingRestart(),
      };
    }
    await this.teardownContextOnly();
    return { recreated: true, sampleRate: this.preferredSampleRate, pendingRestart: false };
  }

  async resetContextKeepingExternalStream(
    profile: WinAudioProfile,
    bufferSamples: AudioBufferSize = this.preferredBufferSamples,
    customLatencyMs: number | null = this.preferredCustomLatencyMs,
    excludeStream?: MediaStream,
  ): Promise<{
    recreated: boolean;
    sampleRate: number;
    activeOutputs: { deviceId: string; bus: OutputBusTarget }[];
  }> {
    this.setWinAudioProfile(profile, bufferSamples, customLatencyMs);
    const activeOutputs = Array.from(this.outputSinks.entries()).map(([deviceId, entry]) => ({
      deviceId,
      bus: entry.bus,
    }));
    if (!this.ctx) {
      return { recreated: false, sampleRate: this.preferredSampleRate, activeOutputs: [] };
    }
    for (const [devId, route] of Array.from(this.splitInputRoutes.entries())) {
      try {
        route.gains.forEach((g) => g.disconnect());
        route.splitter?.disconnect();
        route.source.disconnect();
        if (route.stream !== excludeStream) {
          route.stream.getTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
        }
      } catch {
        // ignore
      }
      this.splitInputRoutes.delete(devId);
    }
    for (const [chId, entry] of Array.from(this.micStreams.entries())) {
      try {
        entry.node.disconnect();
        if (entry.stream !== excludeStream) {
          entry.stream.getTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
        }
      } catch {
        // ignore
      }
      this.micStreams.delete(chId);
    }
    this.usbAudioStream = null;
    this.usbAudioSourceNode = null;
    this.usbAudioSplitter = null;
    for (const out of activeOutputs) {
      this.stopOutputSink(out.deviceId);
    }
    await this.teardownContextOnly();
    return {
      recreated: true,
      sampleRate: this.preferredSampleRate,
      activeOutputs,
    };
  }

  async forceRecreateContextForLatency(
    profile: WinAudioProfile,
    bufferSamples: AudioBufferSize = this.preferredBufferSamples,
    customLatencyMs: number | null = this.preferredCustomLatencyMs,
  ): Promise<{
    recreated: boolean;
    sampleRate: number;
    activeInputs: {
      deviceId: string;
      label: string;
      targetChId: number;
      splitMode: WinSoundcardMode;
    }[];
    activeOutputs: {
      deviceId: string;
      bus: OutputBusTarget;
    }[];
  }> {
    this.setWinAudioProfile(profile, bufferSamples, customLatencyMs);
    const activeInputs = Array.from(this.splitInputRoutes.values()).map((r) => ({
      deviceId: r.deviceId,
      label: r.label,
      targetChId: r.routedChannels[0] ?? 1,
      splitMode: (
        r.splitMode ??
        (r.routedChannels.length > 2
          ? 'MULTI_CH'
          : r.routedChannels.length === 2
            ? 'STEREO_SPLIT'
            : 'MONO')
      ) as WinSoundcardMode,
    }));
    const activeOutputs = Array.from(this.outputSinks.entries()).map(([deviceId, entry]) => ({
      deviceId,
      bus: entry.bus,
    }));

    // Stop active streams & sinks cleanly so USB audio drivers release locks before reopening
    for (const inp of activeInputs) {
      this.stopInputDeviceByDeviceId(inp.deviceId);
    }
    for (const [chId] of Array.from(this.micStreams.entries())) {
      this.stopInputOnChannel(chId);
    }
    for (const out of activeOutputs) {
      this.stopOutputSink(out.deviceId);
    }

    await this.teardownContextOnly();
    return {
      recreated: true,
      sampleRate: this.preferredSampleRate,
      activeInputs,
      activeOutputs,
    };
  }

  getChannelSignalDb(chId: number): number {
    const chain = this.chains.get(chId);
    if (!chain || !this.ctx || !this.isAudioRunning) return -96;
    chain.preAnalyser.getFloatTimeDomainData(chain.preTimeData);
    return computeWaveformPeakRms(chain.preTimeData).rmsDb;
  }

  sampleChannelRoomFrame(chId: number, freqs15: readonly number[] = CH_15_EQ_FREQS): RoomCaptureFrame {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const chain = this.chains.get(chId);
    if (!chain || !this.ctx || !this.isAudioRunning) {
      return {
        timeMs: now,
        rmsDb: -96,
        peakDb: -96,
        bandDb15: new Array(15).fill(-96),
        highBandDb: -96,
        lowBandDb: -96,
      };
    }
    chain.preAnalyser.getFloatTimeDomainData(chain.preTimeData);
    const { rmsDb, peakDb } = computeWaveformPeakRms(chain.preTimeData);
    chain.preAnalyser.getFloatFrequencyData(chain.preFftData);

    const sr = this.ctx.sampleRate || 48000;
    const fftSize = chain.preAnalyser.fftSize || 2048;
    const binHz = sr / fftSize;
    const maxBin = chain.preFftData.length - 1;

    const avgBandDb = (loHz: number, hiHz: number): number => {
      const i0 = Math.max(1, Math.min(maxBin, Math.floor(loHz / binHz)));
      const i1 = Math.max(i0, Math.min(maxBin, Math.ceil(hiHz / binHz)));
      let sumLin = 0;
      let count = 0;
      for (let i = i0; i <= i1; i++) {
        const db = chain.preFftData[i];
        const clamped = Number.isFinite(db) ? Math.max(-96, Math.min(0, db)) : -96;
        sumLin += Math.pow(10, clamped / 10);
        count++;
      }
      if (count === 0 || sumLin <= 0) return -96;
      return Math.max(-96, 10 * Math.log10(sumLin / count));
    };

    const bandDb15 = freqs15.slice(0, 15).map((f) => avgBandDb(f * 0.78, f * 1.28));
    while (bandDb15.length < 15) bandDb15.push(-96);
    const lowBandDb = avgBandDb(80, 400);
    const highBandDb = avgBandDb(3000, 10000);

    return {
      timeMs: now,
      rmsDb,
      peakDb,
      bandDb15,
      highBandDb,
      lowBandDb,
    };
  }

  getAudioTelemetry(): AudioTelemetrySnapshot {
    const hasCtx = Boolean(this.ctx);
    const ctxSr = this.ctx ? this.ctx.sampleRate : this.preferredSampleRate;
    const rawBase =
      this.ctx && typeof this.ctx.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency)
        ? this.ctx.baseLatency
        : null;
    const rawOut =
      this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
        ? (this.ctx as AudioContext & { outputLatency?: number }).outputLatency || 0
        : 0;
    const latencyMeasured = Boolean(rawBase !== null && rawBase > 0);
    const ctxBaseLatencyMs = rawBase !== null ? rawBase * 1000 : this.targetLatencyMs;
    const outputLatencyMs = hasCtx ? Math.max(0, rawOut * 1000) : 0;
    const streamLatencies = Array.from(this.splitInputRoutes.values())
      .map((r) => r.latencyMs)
      .filter((v) => Number.isFinite(v) && v > 0);
    const streamLatencyMs = streamLatencies.length > 0 ? Math.max(...streamLatencies) : null;
    const bufferFrames = Math.max(
      24,
      Math.round((ctxBaseLatencyMs / 1000) * ctxSr),
    );
    const setSinkIdSupported =
      typeof document !== 'undefined' &&
      typeof (document.createElement('audio') as HTMLAudioElement & { setSinkId?: unknown }).setSinkId === 'function';
    const midiSupported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
    const splitSummary = Array.from(this.splitInputRoutes.values()).map((r) => ({
      deviceId: r.deviceId,
      label: r.label,
      channelCount: r.channelCount,
      sampleRate: r.sampleRate,
      routedChannels: r.routedChannels,
    }));
    const firstInputSr = splitSummary.length > 0 ? splitSummary[0].sampleRate : null;
    const sampleRateMismatch =
      firstInputSr !== null && Math.abs(firstInputSr - ctxSr) > 200;
    return {
      sampleRate: ctxSr,
      baseLatencyMs: Number((ctxBaseLatencyMs + outputLatencyMs).toFixed(1)),
      ctxBaseLatencyMs: Number(ctxBaseLatencyMs.toFixed(1)),
      outputLatencyMs: Number(outputLatencyMs.toFixed(1)),
      streamLatencyMs,
      bufferFrames,
      targetLatencyMs: this.targetLatencyMs,
      targetBufferSamples: this.preferredBufferSamples,
      customLatencyMs: this.preferredCustomLatencyMs,
      pendingRestart: this.getPendingRestart(),
      latencyMeasured,
      state: this.ctx ? this.ctx.state : 'uninitialized',
      activeInputCount: this.micStreams.size,
      activeOutputCount: this.outputSinks.size,
      workletActive: this.masterWorkletActive,
      setSinkIdSupported,
      midiSupported,
      defaultOutputMuted: this.defaultDestinationMuted,
      inputSampleRate: firstInputSr,
      sampleRateMismatch,
      splitSummary,
    };
  }

  routeUsbInputStream(
    stream: MediaStream,
    opts: {
      deviceId: string;
      label: string;
      targetChId: number;
      splitMode: WinSoundcardMode;
      onEnded?: (deviceId: string, label: string) => void;
    },
  ): { routedChannels: number[]; channelCount: number; sampleRate: number; latencyMs: number; sampleRateMismatch: boolean } {
    if (!this.ctx) {
      return {
        routedChannels: [],
        channelCount: 1,
        sampleRate: this.preferredSampleRate,
        latencyMs: Math.round(this.targetLatencyMs),
        sampleRateMismatch: false,
      };
    }
    // Keep iOS 17+ Safari out of narrowband headset/telephony audio routing when mic is active
    try {
      const navSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (navSession) navSession.type = 'play-and-record';
    } catch {
      // ignore on unsupported browsers
    }
    const track = stream.getAudioTracks()[0];
    const settings = track?.getSettings ? track.getSettings() : {};
    const detectedCh = Math.max(1, Math.min(32, Number(settings.channelCount) || 2));
    const sampleRate = Number(settings.sampleRate) || this.ctx.sampleRate || 48000;
    const sampleRateMismatch = Math.abs(sampleRate - this.ctx.sampleRate) > 200;
    const rawTrackLatency = (settings as MediaTrackSettings & { latency?: number }).latency;
    const fallbackCtxMs =
      typeof this.ctx.baseLatency === 'number' && this.ctx.baseLatency > 0
        ? this.ctx.baseLatency * 1000
        : this.targetLatencyMs;
    const latencyMs =
      typeof rawTrackLatency === 'number' && Number.isFinite(rawTrackLatency) && rawTrackLatency >= 0
        ? Number((rawTrackLatency * 1000).toFixed(1))
        : Number(fallbackCtxMs.toFixed(1));

    this.stopInputDeviceByDeviceId(opts.deviceId);
    const maxRouteCount =
      opts.splitMode === 'MONO'
        ? 1
        : opts.splitMode === 'STEREO_SPLIT'
          ? Math.min(2, detectedCh)
          : Math.min(detectedCh, 32 - opts.targetChId + 1);

    const routedChannels: number[] = [];
    for (let i = 0; i < maxRouteCount; i++) {
      const chId = opts.targetChId + i;
      if (chId <= 32 && this.chains.has(chId)) {
        this.stopInputOnChannel(chId);
        routedChannels.push(chId);
      }
    }
    if (routedChannels.length === 0) {
      return { routedChannels: [], channelCount: detectedCh, sampleRate, latencyMs, sampleRateMismatch };
    }

    const gains: GainNode[] = [];
    let splitter: ChannelSplitterNode | null = null;
    let source: MediaStreamAudioSourceNode;
    try {
      if (track && typeof track.applyConstraints === 'function') {
        void track
          .applyConstraints({
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          })
          .catch(() => {});
      }
      source = this.ctx.createMediaStreamSource(stream);
      // Prevent Chromium from applying speaker-matrix downmix ((L+R)*0.5) on multi-channel USB interfaces
      try {
        source.channelInterpretation = 'discrete';
      } catch {
        // ignore
      }
      if (routedChannels.length === 1) {
        const chId = routedChannels[0];
        const chain = this.chains.get(chId)!;
        const tapGain = this.ctx.createGain();
        tapGain.gain.value = 1;
        if (detectedCh >= 2) {
          // Extract discrete Input 1 (L) cleanly instead of summing an open Input 2 (R)
          splitter = this.ctx.createChannelSplitter(Math.max(2, detectedCh));
          try {
            splitter.channelInterpretation = 'discrete';
          } catch {
            // ignore
          }
          source.connect(splitter);
          splitter.connect(tapGain, 0);
          this.usbAudioSplitter = splitter;
        } else {
          source.connect(tapGain);
        }
        tapGain.connect(chain.inputGain);
        gains.push(tapGain);
        this.micStreams.set(chId, { stream, node: tapGain, deviceId: opts.deviceId });
      } else {
        const splitterCount = Math.max(2, detectedCh);
        splitter = this.ctx.createChannelSplitter(splitterCount);
        try {
          splitter.channelInterpretation = 'discrete';
        } catch {
          // ignore
        }
        source.connect(splitter);
        this.usbAudioSplitter = splitter;
        routedChannels.forEach((chId, idx) => {
          const chain = this.chains.get(chId);
          if (!chain) return;
          const outIdx = Math.min(idx, Math.max(0, splitter!.numberOfOutputs - 1));
          const tapGain = this.ctx.createGain();
          tapGain.gain.value = 1;
          splitter!.connect(tapGain, outIdx);
          tapGain.connect(chain.inputGain);
          gains.push(tapGain);
          this.micStreams.set(chId, { stream, node: tapGain, deviceId: opts.deviceId });
        });
      }
    } catch {
      gains.forEach((g) => {
        try { g.disconnect(); } catch { /* ignore */ }
      });
      try { splitter?.disconnect(); } catch { /* ignore */ }
      routedChannels.forEach((chId) => {
        if (this.micStreams.get(chId)?.deviceId === opts.deviceId) {
          this.micStreams.delete(chId);
        }
      });
      return { routedChannels: [], channelCount: detectedCh, sampleRate, latencyMs, sampleRateMismatch };
    }

    if (track) {
      track.onunmute = () => {
        if (this.ctx && this.isAudioRunning) {
          const st = this.ctx.state as string;
          if (st === 'suspended' || st === 'interrupted') {
            void this.ctx.resume().catch(() => {});
          }
        }
      };
      if (opts.onEnded) {
        const cb = opts.onEnded;
        track.onended = () => {
          this.stopInputDeviceByDeviceId(opts.deviceId);
          cb(opts.deviceId, opts.label);
        };
      }
    }

    this.usbAudioStream = stream;
    this.usbAudioSourceNode = source;
    this.splitInputRoutes.set(opts.deviceId, {
      stream,
      source,
      splitter,
      gains,
      routedChannels,
      deviceId: opts.deviceId,
      label: opts.label,
      sampleRate,
      channelCount: detectedCh,
      latencyMs,
      splitMode: opts.splitMode,
    });

    return { routedChannels, channelCount: detectedCh, sampleRate, latencyMs, sampleRateMismatch };
  }

  stopInputOnChannel(chId: number) {
    const entry = this.micStreams.get(chId);
    if (!entry) return;
    try {
      entry.node.disconnect();
    } catch {
      // ignore
    }
    this.micStreams.delete(chId);
    // Stop track only if no other channel shares this stream
    const stillUsed = Array.from(this.micStreams.values()).some((m) => m.stream === entry.stream);
    if (!stillUsed) {
      try {
        entry.stream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      } catch {
        // ignore
      }
      for (const [devId, route] of this.splitInputRoutes.entries()) {
        if (route.stream === entry.stream) {
          try {
            route.source.disconnect();
            route.splitter?.disconnect();
          } catch {
            // ignore
          }
          this.splitInputRoutes.delete(devId);
        }
      }
    }
  }

  stopInputDeviceByDeviceId(deviceId: string) {
    const splitRoute = this.splitInputRoutes.get(deviceId);
    if (splitRoute) {
      try {
        splitRoute.gains.forEach((g) => g.disconnect());
        splitRoute.splitter?.disconnect();
        splitRoute.source.disconnect();
        splitRoute.stream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      } catch {
        // ignore
      }
      splitRoute.routedChannels.forEach((chId) => {
        if (this.micStreams.get(chId)?.deviceId === deviceId) {
          this.micStreams.delete(chId);
        }
      });
      this.splitInputRoutes.delete(deviceId);
      if (this.usbAudioStream === splitRoute.stream) {
        this.usbAudioStream = null;
        this.usbAudioSourceNode = null;
        this.usbAudioSplitter = null;
      }
    }
    for (const [chId, entry] of this.micStreams.entries()) {
      if (entry.deviceId === deviceId) {
        try {
          entry.stream.getTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
          entry.node.disconnect();
        } catch {
          // ignore
        }
        this.micStreams.delete(chId);
      }
    }
  }

  getBusOutputNode(bus: OutputBusTarget): AudioNode | null {
    if (bus === 'MON1') return this.mon1Analyser || this.masterPreAnalyser || this.masterAnalyser;
    if (bus === 'MON2') return this.mon2Analyser || this.masterPreAnalyser || this.masterAnalyser;
    if (bus === 'IEM1') return this.iem1Analyser || this.masterPreAnalyser || this.masterAnalyser;
    if (bus === 'MTX1') return this.mtx1Analyser || this.masterAnalyser;
    return this.masterAnalyser;
  }

  async startOutputSink(
    deviceId: string,
    bus: OutputBusTarget,
  ): Promise<{ ok: boolean; sinkSupported: boolean; error?: string }> {
    const sourceNode = this.getBusOutputNode(bus);
    if (!this.ctx || !sourceNode) {
      return { ok: false, sinkSupported: false, error: 'AudioContext chưa khởi tạo' };
    }
    this.stopOutputSink(deviceId);
    // Avoid spawning a delayed MediaStreamDestination copy of MAIN_LR on the OS default speaker
    // (playing ctx.destination + <audio> simultaneously ~20-45ms apart creates severe hollow/barrel comb-filtering)
    if (bus === 'MAIN_LR' && (!deviceId || deviceId === 'default')) {
      return { ok: true, sinkSupported: true };
    }
    const dest = this.ctx.createMediaStreamDestination();
    const gainNode = this.ctx.createGain();
    gainNode.gain.value = bus === 'MAIN_LR' ? 1.0 : 0.92;
    sourceNode.connect(gainNode);
    gainNode.connect(dest);

    const audioEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    audioEl.srcObject = dest.stream;
    audioEl.autoplay = true;
    audioEl.defaultMuted = false;
    audioEl.muted = false;
    audioEl.volume = 1;
    let sinkSupported = false;
    let error: string | undefined;
    if (typeof audioEl.setSinkId === 'function' && deviceId && deviceId !== 'default') {
      try {
        await withTimeout(audioEl.setSinkId(deviceId), 3500, 'setSinkId');
        sinkSupported = true;
      } catch (err) {
        sinkSupported = false;
        error = err instanceof Error ? err.message : 'Trình duyệt chặn setSinkId cho thiết bị này';
      }
    } else {
      error = 'Trình duyệt hiện tại chưa hỗ trợ xuất đa cổng setSinkId';
    }
    // Never play a fallback delayed MAIN_LR copy through the OS default output device
    if (bus === 'MAIN_LR' && !sinkSupported) {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
        gainNode.disconnect();
        sourceNode.disconnect(gainNode);
        dest.stream.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      return { ok: false, sinkSupported: false, error };
    }
    try {
      await withTimeout(audioEl.play(), 2500, 'audio.play');
    } catch (err) {
      if (!error) error = err instanceof Error ? err.message : 'Autoplay bị chặn';
    }
    this.outputSinks.set(deviceId, { bus, dest, audioEl, gainNode });
    return { ok: true, sinkSupported, error };
  }

  async playOutputTestChime(deviceId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.ctx) return { ok: false, error: 'AudioContext chưa sẵn sàng' };
    await this.resumeAudio();
    const ctx = this.ctx;

    const existing = this.outputSinks.get(deviceId);
    if (existing) {
      const t0 = ctx.currentTime + 0.01;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, t0);
      osc.frequency.setValueAtTime(783.99, t0 + 0.14);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.14, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
      osc.connect(g);
      g.connect(existing.dest);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(t0);
      osc.stop(t0 + 0.38);
      return { ok: true };
    }

    const tempDest = ctx.createMediaStreamDestination();
    const audioEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    const cleanupTemp = () => {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
      } catch {
        // ignore
      }
      try {
        tempDest.stream.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
    };
    audioEl.srcObject = tempDest.stream;
    audioEl.autoplay = true;
    if (typeof audioEl.setSinkId === 'function' && deviceId && deviceId !== 'default') {
      try {
        await withTimeout(audioEl.setSinkId(deviceId), 3500, 'setSinkId');
      } catch (err) {
        cleanupTemp();
        return { ok: false, error: err instanceof Error ? err.message : 'Không thể chuyển loa đầu ra' };
      }
    }
    try {
      await withTimeout(audioEl.play(), 2500, 'audio.play');
    } catch {
      // continue playing chime
    }
    // Capture currentTime AFTER async setSinkId/play so the chime is not scheduled in the past
    const t0 = ctx.currentTime + 0.015;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, t0);
    osc.frequency.setValueAtTime(783.99, t0 + 0.14);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.14, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.36);
    osc.connect(g);
    g.connect(tempDest);
    osc.start(t0);
    osc.stop(t0 + 0.38);
    setTimeout(() => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
      cleanupTemp();
    }, 550);
    return { ok: true };
  }

  stopOutputSink(deviceId: string) {
    const existing = this.outputSinks.get(deviceId);
    if (!existing) return;
    try {
      existing.audioEl.pause();
      existing.audioEl.srcObject = null;
      existing.dest.stream.getTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      const srcNode = this.getBusOutputNode(existing.bus);
      try {
        srcNode?.disconnect(existing.gainNode);
      } catch {
        // ignore if already disconnected
      }
      existing.gainNode.disconnect();
    } catch {
      // ignore
    }
    this.outputSinks.delete(deviceId);
  }

  getMasterStereoTelemetry(): {
    leftPct: number;
    rightPct: number;
    peakDb: number;
    rmsDb: number;
    correlation: number;
  } {
    if (!this.ctx || !this.isAudioRunning || !this.masterAnalyser) {
      return { leftPct: 6, rightPct: 6, peakDb: -36, rmsDb: -38.4, correlation: 1 };
    }
    this.masterAnalyser.getFloatTimeDomainData(this.masterTimeData);
    const monoStats = computeWaveformPeakRms(this.masterTimeData);
    if (this.masterAnalyserL && this.masterAnalyserR) {
      this.masterAnalyserL.getFloatTimeDomainData(this.masterTimeL);
      this.masterAnalyserR.getFloatTimeDomainData(this.masterTimeR);
      const st = computeStereoPeakRmsAndCorrelation(this.masterTimeL, this.masterTimeR);
      return {
        leftPct: st.leftPct,
        rightPct: st.rightPct,
        peakDb: Math.max(monoStats.peakDb, st.peakLDb, st.peakRDb),
        rmsDb: monoStats.rmsDb,
        correlation: st.correlation,
      };
    }
    const pct = linearGainToMeterPct(Math.pow(10, monoStats.peakDb / 20));
    return {
      leftPct: pct,
      rightPct: pct,
      peakDb: monoStats.peakDb,
      rmsDb: monoStats.rmsDb,
      correlation: 1,
    };
  }

  setSpeakerProtection(opts: { enabled?: boolean; ceilingDb?: number }) {
    if (typeof opts.enabled === 'boolean') this.speakerLimitEnabled = opts.enabled;
    if (typeof opts.ceilingDb === 'number') {
      this.speakerLimitCeilingDb = Math.max(-12, Math.min(0, opts.ceilingDb));
    }
    if (this.masterWorklet && this.ctx) {
      const now = this.ctx.currentTime;
      const limOn = this.masterWorklet.parameters.get('limiterOn');
      const limCeil = this.masterWorklet.parameters.get('limiterCeilingDb');
      limOn?.setValueAtTime(this.speakerLimitEnabled ? 1 : 0, now);
      limCeil?.setValueAtTime(this.speakerLimitCeilingDb, now);
    }
    if (this.masterSafetyLimiter && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterSafetyLimiter.threshold.setTargetAtTime(
        this.speakerLimitEnabled ? this.speakerLimitCeilingDb : 0,
        now,
        0.02,
      );
      this.masterSafetyLimiter.ratio.setTargetAtTime(this.speakerLimitEnabled ? 20 : 1, now, 0.02);
    }
  }

  resetLoudnessStats() {
    this.lufsRingBuf.fill(0);
    this.lufsRingIdx = 0;
    this.lufsRingCount = 0;
    this.lufsIntegratedSum = 0;
    this.lufsIntegratedCount = 0;
    this.masterTruePeakDb = -70;
    this.masterTruePeakHoldDb = -70;
    this.masterShortLufs = -70;
    this.masterIntLufs = -70;
    this.masterClipEvents = 0;
  }

  getMasterLoudnessTelemetry() {
    return {
      shortTermLufs: this.masterShortLufs,
      integratedLufs: this.masterIntLufs,
      truePeakDb: this.masterTruePeakDb,
      truePeakHoldDb: this.masterTruePeakHoldDb,
      phaseCorrelation: this.masterPhaseCorr,
      limiterGrDb: this.masterLimiterGrDb,
      clipEvents: this.masterClipEvents,
      speakerLimitEnabled: this.speakerLimitEnabled,
      speakerLimitCeilingDb: this.speakerLimitCeilingDb,
    };
  }

  setDuganConfig(opts: {
    enabled?: boolean;
    strengthPct?: number;
    maxAttenDb?: number;
    channelIds?: number[];
  }) {
    if (typeof opts.enabled === 'boolean') {
      this.duganEnabled = opts.enabled;
      if (!opts.enabled && this.ctx) {
        const now = this.ctx.currentTime;
        this.duganGainMap = {};
        this.duganChannels.forEach((cid) => {
          const d = this.chains.get(cid);
          if (d) {
            d.lastDuckTarget = 1.0;
            d.duckGain.gain.setTargetAtTime(1.0, now, 0.08);
          }
        });
      }
    }
    if (typeof opts.strengthPct === 'number') {
      this.duganStrengthPct = Math.max(0, Math.min(100, opts.strengthPct));
    }
    if (typeof opts.maxAttenDb === 'number') {
      this.duganMaxAttenDb = Math.max(-24, Math.min(-3, opts.maxAttenDb));
    }
    if (Array.isArray(opts.channelIds)) {
      this.duganChannels = Array.from(new Set(opts.channelIds.filter((id) => id >= 1 && id <= 32)));
    }
  }

  getDuganTelemetry() {
    return {
      enabled: this.duganEnabled,
      strengthPct: this.duganStrengthPct,
      maxAttenDb: this.duganMaxAttenDb,
      channelIds: this.duganChannels,
      gainMap: { ...this.duganGainMap },
    };
  }

  hydratePersistedConsoleDsp() {
    try {
      const limRaw = localStorage.getItem('htnprox_speaker_lim_v1');
      if (limRaw) {
        const p = JSON.parse(limRaw);
        const safeCeil =
          typeof p.ceilingDb === 'number'
            ? p.ceilingDb < -2.0
              ? -0.5
              : p.ceilingDb
            : -0.5;
        this.setSpeakerProtection({
          enabled: typeof p.enabled === 'boolean' ? p.enabled : undefined,
          ceilingDb: safeCeil,
        });
      }
      const duganRaw = localStorage.getItem('htnprox_dugan_automix_v1');
      if (duganRaw) {
        const p = JSON.parse(duganRaw);
        this.setDuganConfig({
          enabled: typeof p.enabled === 'boolean' ? p.enabled : undefined,
          strengthPct: typeof p.strengthPct === 'number' ? p.strengthPct : undefined,
          maxAttenDb: typeof p.maxAttenDb === 'number' ? p.maxAttenDb : undefined,
          channelIds: Array.isArray(p.channelIds) ? p.channelIds : undefined,
        });
      }
      const sfRaw = localStorage.getItem('htnprox_signal_flow_v2');
      if (sfRaw) {
        const s = JSON.parse(sfRaw);
        if (s.channelEqMode === 'PEQ' || s.channelEqMode === 'EQ15') {
          this.channelEqMode = s.channelEqMode;
        }
        if (s.masterEqMode === 'GEQ31' || s.masterEqMode === 'PROQ') {
          this.masterEqMode = 'PROQ';
        }
        if (s.auxMonTapMode === 'PRE' || s.auxMonTapMode === 'POST') {
          this.setAuxMonTapMode(s.auxMonTapMode);
        }
        if (typeof s.fxReturnToAuxEnabled === 'boolean') {
          this.setFxReturnToAuxEnabled(s.fxReturnToAuxEnabled);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  getChannelDynTelemetry(chId: number): { dynEqGrDb: number; deEsserGrDb: number } {
    return this.channelDynTelemetry.get(chId) ?? { dynEqGrDb: 0, deEsserGrDb: 0 };
  }

  async measureSpeakerAlignment(opts: {
    crossFreqHz: number;
    chId?: number;
    useMic?: boolean;
  }): Promise<{
    ok: boolean;
    message: string;
    delayMs: number;
    distanceM: number;
    phaseOffsetDeg: number;
    coherencePct: number;
    invertPolarity: boolean;
    impulseTrace: number[];
  }> {
    if (!this.ctx || !this.isAudioRunning) {
      return {
        ok: false,
        message: 'Hãy bật nguồn âm thanh (START AUDIO) trước khi đo xung.',
        delayMs: 0,
        distanceM: 0,
        phaseOffsetDeg: 0,
        coherencePct: 0,
        invertPolarity: false,
        impulseTrace: [],
      };
    }

    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const chirpLen = Math.floor(sr * 0.06);
    const refBuf = ctx.createBuffer(1, chirpLen, sr);
    const refData = refBuf.getChannelData(0);
    const f0 = 120;
    const f1 = Math.min(4800, sr * 0.25);
    for (let i = 0; i < chirpLen; i++) {
      const t = i / sr;
      const win = Math.sin((Math.PI * i) / chirpLen);
      const phase = 2 * Math.PI * (f0 * t + ((f1 - f0) / (2 * 0.06)) * t * t);
      refData[i] = Math.sin(phase) * win * 0.14;
    }

    let micStream: MediaStream | null = null;
    let micAnalyser: AnalyserNode | null = null;
    let micSource: MediaStreamAudioSourceNode | null = null;

    try {
      let targetAnalyser: AnalyserNode | null = null;
      if (opts.useMic && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        micSource = ctx.createMediaStreamSource(micStream);
        micAnalyser = ctx.createAnalyser();
        micAnalyser.fftSize = 2048;
        micSource.connect(micAnalyser);
        targetAnalyser = micAnalyser;
      } else if (opts.chId && this.chains.has(opts.chId)) {
        targetAnalyser = this.chains.get(opts.chId)!.preAnalyser;
      } else {
        targetAnalyser = this.masterAnalyser;
      }

      if (!targetAnalyser) {
        return {
          ok: false,
          message: 'Không tìm thấy ngõ thu tín hiệu để đo pha.',
          delayMs: 0,
          distanceM: 0,
          phaseOffsetDeg: 0,
          coherencePct: 0,
          invertPolarity: false,
          impulseTrace: [],
        };
      }

      const captureChunks: Float32Array[] = [];
      const captureLen = 1024;
      const src = ctx.createBufferSource();
      src.buffer = refBuf;
      src.connect(ctx.destination);
      src.start();

      // Sample ~120ms window in small slices
      for (let k = 0; k < 6; k++) {
        await new Promise((r) => window.setTimeout(r, 20));
        const buf = new Float32Array(captureLen);
        targetAnalyser.getFloatTimeDomainData(buf);
        captureChunks.push(buf);
      }

      // Flatten captured samples
      const cap = new Float32Array(captureChunks.length * captureLen);
      captureChunks.forEach((c, idx) => cap.set(c, idx * captureLen));

      // Compute signal energy check
      let capEnergy = 0;
      for (let i = 0; i < cap.length; i++) capEnergy += cap[i] * cap[i];
      if (capEnergy < 1e-6) {
        return {
          ok: false,
          message: 'Chưa thu được tín hiệu phản hồi. Hãy kiểm tra micro đo hoặc kênh đầu vào.',
          delayMs: 0,
          distanceM: 0,
          phaseOffsetDeg: 0,
          coherencePct: 0,
          invertPolarity: false,
          impulseTrace: [],
        };
      }

      // Downsample cross-correlation (step 4) for fast accurate lag detection (0..45 ms)
      const step = 4;
      const maxLagSamples = Math.min(Math.floor(sr * 0.045), cap.length - chirpLen);
      let refE = 0;
      for (let j = 0; j < chirpLen; j += step) refE += refData[j] * refData[j];

      let bestLag = 0;
      let bestSigned = 0;
      let bestAbs = 0;
      const traceBins = 64;
      const impulseTrace = new Array<number>(traceBins).fill(0);

      for (let lag = 0; lag < maxLagSamples; lag += step) {
        let dot = 0;
        let segE = 0;
        for (let j = 0; j < chirpLen; j += step) {
          const s = cap[lag + j] ?? 0;
          dot += refData[j] * s;
          segE += s * s;
        }
        const denom = Math.sqrt(Math.max(1e-12, refE * segE));
        const corr = dot / denom;
        const absCorr = Math.abs(corr);
        const bin = Math.min(traceBins - 1, Math.floor((lag / Math.max(1, maxLagSamples)) * traceBins));
        if (absCorr > impulseTrace[bin]) impulseTrace[bin] = Math.min(1, absCorr);
        if (absCorr > bestAbs) {
          bestAbs = absCorr;
          bestSigned = corr;
          bestLag = lag;
        }
      }

      const delayMs = Math.round(((bestLag / sr) * 1000) * 10) / 10;
      const distanceM = Math.round(delayMs * 0.343 * 100) / 100;
      const rawPhase = ((delayMs / 1000) * opts.crossFreqHz * 360 + (bestSigned < 0 ? 180 : 0)) % 360;
      const phaseOffsetDeg = Math.round(rawPhase > 180 ? rawPhase - 360 : rawPhase);
      const coherencePct = Math.round(Math.min(100, bestAbs * 140));
      const invertPolarity = Math.abs(phaseOffsetDeg) > 90;

      return {
        ok: true,
        message: `Đo xong: lệch ${delayMs.toFixed(1)} ms (${distanceM.toFixed(2)} m) · Coherence ${coherencePct}%`,
        delayMs,
        distanceM,
        phaseOffsetDeg,
        coherencePct,
        invertPolarity,
        impulseTrace,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? `Không thể mở micro đo: ${err.message}` : 'Lỗi đo xung âm học.',
        delayMs: 0,
        distanceM: 0,
        phaseOffsetDeg: 0,
        coherencePct: 0,
        invertPolarity: false,
        impulseTrace: [],
      };
    } finally {
      try {
        micSource?.disconnect();
        micAnalyser?.disconnect();
        micStream?.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore cleanup errors
      }
    }
  }

  processRealtimeDynamics(
    channels: MixerChannel[],
    nowMs: number,
    opts?: { autoDucking?: boolean; duckDepthDb?: number; sidechainKeyChId?: number | null },
  ): {
    peakDb: number;
    rmsDb: number;
    leftPct: number;
    rightPct: number;
    correlation: number;
    gateClosedMap: Map<number, boolean>;
    duckingActive: boolean;
    masterLimiterGrDb: number;
  } {
    const gateClosedMap = this.gateClosedMapBuf;
    gateClosedMap.clear();
    let peakDb = -48;
    let rmsDb = -52;
    let leftPct = 6;
    let rightPct = 6;
    let correlation = 1;
    const autoDuckEnabled = Boolean(opts?.autoDucking);
    if (!this.ctx || !this.isAudioRunning) {
      this.masterLimiterGrDb = 0;
      if (this.ctx && !this.duckIdleResetDone) {
        this.duckIdleResetDone = true;
        const nowIdle = this.ctx.currentTime;
        this.chains.forEach((d) => {
          if (d.lastDuckTarget !== 1.0) {
            d.lastDuckTarget = 1.0;
            d.duckGain.gain.setTargetAtTime(1.0, nowIdle, 0.12);
          }
          if (Math.abs(d.dynEq.gain.value) > 0.05) {
            d.dynEq.gain.setTargetAtTime(0, nowIdle, 0.06);
          }
          if (Math.abs(d.deEsser.gain.value) > 0.05) {
            d.deEsser.gain.setTargetAtTime(0, nowIdle, 0.06);
          }
        });
        this.channelDynTelemetry.clear();
      }
      return { peakDb, rmsDb, leftPct, rightPct, correlation, gateClosedMap, duckingActive: false, masterLimiterGrDb: 0 };
    }
    this.duckIdleResetDone = false;
    const now = this.ctx.currentTime;
    const stMaster = this.getMasterStereoTelemetry();
    peakDb = stMaster.peakDb;
    rmsDb = stMaster.rmsDb;
    leftPct = stMaster.leftPct;
    rightPct = stMaster.rightPct;
    correlation = stMaster.correlation;
    this.masterPhaseCorr = correlation;

    // Report fallback safety limiter GR when AudioWorklet is inactive
    if (!this.masterWorkletActive && this.masterSafetyLimiter) {
      const fbGr = this.masterSafetyLimiter.reduction;
      this.masterLimiterGrDb = Number.isFinite(fbGr) ? Math.max(-24, Math.min(0, fbGr)) : 0;
    }

    // 4x oversampled parabolic inter-sample True Peak estimate (dBTP)
    let tpLin = Math.pow(10, peakDb / 20);
    if (this.masterAnalyserL && this.masterAnalyserR) {
      const nL = this.masterTimeL.length;
      for (let i = 1; i < nL - 1; i += 2) {
        const y0 = this.masterTimeL[i - 1];
        const y1 = this.masterTimeL[i];
        const y2 = this.masterTimeL[i + 1];
        const denom = y0 - 2 * y1 + y2;
        if (Math.abs(denom) > 1e-6) {
          const u = (y0 - y2) / (2 * denom);
          if (Math.abs(u) <= 1) {
            const p = Math.abs(y1 - 0.25 * (y0 - y2) * u);
            if (p > tpLin) tpLin = p;
          }
        }
        const r0 = this.masterTimeR[i - 1];
        const r1 = this.masterTimeR[i];
        const r2 = this.masterTimeR[i + 1];
        const denomR = r0 - 2 * r1 + r2;
        if (Math.abs(denomR) > 1e-6) {
          const ur = (r0 - r2) / (2 * denomR);
          if (Math.abs(ur) <= 1) {
            const pr = Math.abs(r1 - 0.25 * (r0 - r2) * ur);
            if (pr > tpLin) tpLin = pr;
          }
        }
      }
    }
    const tpDb = tpLin > 1e-5 ? Math.round(20 * Math.log10(tpLin) * 10) / 10 : -70;
    this.masterTruePeakDb = tpDb;
    if (tpDb > this.masterTruePeakHoldDb) this.masterTruePeakHoldDb = tpDb;
    if (tpDb >= -0.1) this.masterClipEvents += 1;

    // LUFS Short-Term (zero-GC ring buffer ~3s rolling window) & Integrated (above -70 LUFS gate)
    const meanSq = Number.isFinite(rmsDb) ? Math.pow(10, rmsDb / 10) : 0;
    this.lufsRingBuf[this.lufsRingIdx] = meanSq;
    this.lufsRingIdx = (this.lufsRingIdx + 1) % this.lufsRingBuf.length;
    if (this.lufsRingCount < this.lufsRingBuf.length) this.lufsRingCount += 1;
    let ringSum = 0;
    for (let k = 0; k < this.lufsRingCount; k++) ringSum += this.lufsRingBuf[k];
    const shortMean = ringSum / Math.max(1, this.lufsRingCount);
    const shortLufs = shortMean > 1e-8 ? Math.max(-70, Math.round((-0.691 + 10 * Math.log10(shortMean)) * 10) / 10) : -70;
    this.masterShortLufs = shortLufs;
    if (shortLufs > -70) {
      this.lufsIntegratedSum += shortMean;
      this.lufsIntegratedCount += 1;
      const intMean = this.lufsIntegratedSum / this.lufsIntegratedCount;
      this.masterIntLufs = Math.max(-70, Math.round((-0.691 + 10 * Math.log10(intMean)) * 10) / 10);
    }

    let vocalEnergyActive = false;
    const duganActiveSet = this.duganActiveSetBuf;
    duganActiveSet.clear();
    if (this.duganEnabled) {
      for (let k = 0; k < this.duganChannels.length; k++) duganActiveSet.add(this.duganChannels[k]);
    }
    const duganEnergies = this.duganEnergiesBuf;
    duganEnergies.clear();
    let duganTotalEnergy = 0;
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (ch.kind !== 'input') continue;
      const d = this.chains.get(ch.id);
      if (!d) continue;

      const isPotentialVocal =
        autoDuckEnabled &&
        isSidechainTriggerChannel(ch, opts?.sidechainKeyChId, isMusicDuckTargetChannel(ch));
      const isDuganCh = this.duganEnabled && !ch.mute && duganActiveSet.has(ch.id);

      let st: { peakDb: number; rmsDb: number } | null = null;
      if (ch.gateOn || isPotentialVocal || isDuganCh) {
        d.preAnalyser.getFloatTimeDomainData(d.preTimeData);
        st = computeWaveformPeakRms(d.preTimeData);
      }

      // Per-channel real-time Dynamic EQ & De-Esser band energy modulation
      if ((ch.dynEqOn || ch.deEsserOn) && !ch.mute && this.ctx) {
        d.preAnalyser.getFloatFrequencyData(d.preFftData);
        const nyquist = this.ctx.sampleRate * 0.5;
        const binCount = d.preFftData.length;
        const readBandDb = (hz: number) => {
          const idx = Math.max(1, Math.min(binCount - 2, Math.round((hz / nyquist) * binCount)));
          const a = d.preFftData[idx - 1];
          const b = d.preFftData[idx];
          const c = d.preFftData[idx + 1];
          const safeA = Number.isFinite(a) ? a : -96;
          const safeB = Number.isFinite(b) ? b : -96;
          const safeC = Number.isFinite(c) ? c : -96;
          return (safeA + safeB + safeC) / 3;
        };
        let dynGr = 0;
        if (ch.dynEqOn) {
          const f = Math.max(120, Math.min(12000, ch.dynEqFreq ?? 2800));
          const thr = ch.dynEqThreshDb ?? -24;
          const maxCut = Math.max(1, Math.abs(ch.dynEqMaxCutDb ?? -9));
          const bandDb = readBandDb(f);
          const over = Math.max(0, bandDb - thr);
          dynGr = -Math.min(maxCut, over * 0.55);
          d.dynEq.frequency.setTargetAtTime(f, now, 0.02);
          d.dynEq.Q.setTargetAtTime(Math.max(0.5, Math.min(8, ch.dynEqQ ?? 2.2)), now, 0.02);
          d.dynEq.gain.setTargetAtTime(dynGr, now, dynGr < d.dynEq.gain.value ? 0.015 : 0.095);
        } else if (Math.abs(d.dynEq.gain.value) > 0.05) {
          d.dynEq.gain.setTargetAtTime(0, now, 0.04);
        }
        let deEssGr = 0;
        if (ch.deEsserOn) {
          const sf = Math.max(4500, Math.min(11000, ch.deEsserFreq ?? 6800));
          const sthr = ch.deEsserThreshDb ?? -18;
          const sMaxCut = Math.max(1, Math.min(6, Math.abs(ch.deEsserMaxCutDb ?? -6)));
          const sibDb = readBandDb(sf);
          const over = Math.max(0, sibDb - sthr);
          deEssGr = -Math.min(sMaxCut, over * 0.38);
          d.deEsser.frequency.setTargetAtTime(sf, now, 0.015);
          d.deEsser.Q.setTargetAtTime(3.2, now, 0.02);
          d.deEsser.gain.setTargetAtTime(deEssGr, now, deEssGr < d.deEsser.gain.value ? 0.015 : 0.08);
        } else if (Math.abs(d.deEsser.gain.value) > 0.05) {
          d.deEsser.gain.setTargetAtTime(0, now, 0.04);
        }
        this.channelDynTelemetry.set(ch.id, { dynEqGrDb: dynGr, deEsserGrDb: deEssGr });
      } else {
        if (Math.abs(d.dynEq.gain.value) > 0.05) {
          d.dynEq.gain.setTargetAtTime(0, now, 0.04);
        }
        if ((!ch.deEsserOn || ch.mute) && Math.abs(d.deEsser.gain.value) > 0.05) {
          d.deEsser.gain.setTargetAtTime(0, now, 0.04);
        }
        if (this.channelDynTelemetry.has(ch.id)) {
          this.channelDynTelemetry.delete(ch.id);
        }
      }

      if (isDuganCh && st) {
        const linRms = Math.max(0, Math.pow(10, st.rmsDb / 20));
        const e = linRms * linRms;
        duganEnergies.set(ch.id, e);
        duganTotalEnergy += e;
      }

      if (isPotentialVocal && st && st.rmsDb > -42) {
        vocalEnergyActive = true;
      }

      if (!ch.gateOn) {
        if (d.gateClosed) {
          d.gateClosed = false;
          d.gateGain.gain.setTargetAtTime(1, now, 0.01);
        }
        gateClosedMap.set(ch.id, false);
        continue;
      }
      const holdMs = Math.max(40, Math.min(400, ch.heater?.gateHold || 140));
      const res = evaluateGateEnvelope(st!.rmsDb, ch.gateThr, d.gateClosed, d.gateHoldUntilMs, nowMs, holdMs);
      d.gateHoldUntilMs = res.nextHoldUntilMs;
      if (res.closed !== d.gateClosed) {
        d.gateClosed = res.closed;
        // Soften closed floor (-18.4 dB instead of -28 dB hard chop) and smooth release to preserve word endings
        d.gateGain.gain.setTargetAtTime(res.closed ? 0.12 : 1.0, now, res.closed ? 0.11 : 0.005);
      }
      gateClosedMap.set(ch.id, res.closed);
    }

    const duckingActive = autoDuckEnabled && vocalEnergyActive;
    const duckLinear = computeDuckTargetLinear(duckingActive, opts?.duckDepthDb ?? 10);
    const duganNoiseFloor = 0.00018;
    const duganMinGain = Math.pow(10, this.duganMaxAttenDb / 20);
    const duganBlend = this.duganStrengthPct / 100;

    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (ch.kind !== 'input') continue;
      const d = this.chains.get(ch.id);
      if (!d) continue;

      if (this.duganEnabled && duganActiveSet.has(ch.id)) {
        const chE = duganEnergies.get(ch.id) ?? 0;
        const rawShare = ch.mute ? duganMinGain : chE / (duganTotalEnergy + duganNoiseFloor);
        const clampedShare = Math.max(duganMinGain, Math.min(1.0, rawShare * 1.15));
        const target = 1.0 - duganBlend * (1.0 - clampedShare);
        this.duganGainMap[ch.id] = target <= 0.001 ? this.duganMaxAttenDb : Math.round(20 * Math.log10(target) * 10) / 10;
        if (Math.abs(d.lastDuckTarget - target) > 0.015) {
          d.lastDuckTarget = target;
          d.duckGain.gain.setTargetAtTime(target, now, target < d.duckGain.gain.value ? 0.02 : 0.075);
        }
        continue;
      }

      const isKeySelf = typeof opts?.sidechainKeyChId === 'number' && ch.id === opts.sidechainKeyChId;
      const shouldDuck = duckingActive && !isKeySelf && isMusicDuckTargetChannel(ch);
      const target = shouldDuck ? duckLinear : 1.0;
      if (d.lastDuckTarget !== target) {
        d.lastDuckTarget = target;
        d.duckGain.gain.setTargetAtTime(target, now, shouldDuck ? 0.045 : 0.25);
      }
    }

    return {
      peakDb,
      rmsDb,
      leftPct,
      rightPct,
      correlation,
      gateClosedMap,
      duckingActive,
      masterLimiterGrDb: this.masterLimiterGrDb,
    };
  }

  /**
   * Copies real Web Audio time-domain samples for a channel, monitor, IEM, matrix bus, or master L/R.
   * Returns true if a live analyser was found and written into `outBuf`.
   */
  readNodeWaveform(
    kind: 'ch_pre' | 'ch_post' | 'mon1' | 'mon2' | 'iem1' | 'master_l' | 'master_r' | 'master' | 'matrix',
    id: number,
    outBuf: Float32Array<ArrayBuffer>,
  ): boolean {
    if (!this.isAudioRunning) return false;
    let analyser: AnalyserNode | null = null;
    if (kind === 'ch_pre') analyser = this.chains.get(id)?.preAnalyser ?? null;
    else if (kind === 'ch_post') analyser = this.chains.get(id)?.analyser ?? null;
    else if (kind === 'mon1') analyser = this.mon1Analyser;
    else if (kind === 'mon2') analyser = this.mon2Analyser;
    else if (kind === 'iem1') analyser = this.iem1Analyser;
    else if (kind === 'master_l') analyser = this.masterAnalyserL ?? this.masterAnalyser;
    else if (kind === 'master_r') analyser = this.masterAnalyserR ?? this.masterAnalyser;
    else if (kind === 'master') analyser = this.masterAnalyser;
    else if (kind === 'matrix') analyser = this.matrixChains.get(id as MatrixBusId)?.analyser ?? null;

    if (!analyser) return false;
    analyser.getFloatTimeDomainData(outBuf);
    return true;
  }

  readMasterSpectrum(outBuf: Uint8Array<ArrayBuffer>): { ok: boolean; sampleRate: number } {
    if (!this.isAudioRunning || !this.masterAnalyser) {
      return { ok: false, sampleRate: this.ctx?.sampleRate || 48000 };
    }
    this.masterAnalyser.getByteFrequencyData(outBuf);
    return { ok: true, sampleRate: this.ctx?.sampleRate || 48000 };
  }

  async decodeAndPlayFile(chId: number, arrayBuf: ArrayBuffer, fileName?: string): Promise<boolean> {
    if (!this.ctx) return false;
    const chain = this.chains.get(chId);
    if (!chain) return false;
    const buf = await this.ctx.decodeAudioData(arrayBuf);
    this.stopFileOnChannel(chId);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(chain.inputGain);
    src.start();
    this.fileSources.set(chId, src);
    if (fileName) this.activeFileNames.set(chId, fileName);
    return true;
  }

  stopFileOnChannel(chId: number): boolean {
    const prev = this.fileSources.get(chId);
    if (!prev) {
      this.activeFileNames.delete(chId);
      return false;
    }
    try {
      prev.stop();
      prev.disconnect();
    } catch {
      // ignore
    }
    this.fileSources.delete(chId);
    this.activeFileNames.delete(chId);
    return true;
  }

  startWavRecording(): boolean {
    const tap = this.masterPostCompBus ?? this.masterCompressor;
    if (!this.ctx || !tap || this.isRecordingWav) return false;
    this.recordedLeft = [];
    this.recordedRight = [];
    this.wavProcessor = this.ctx.createScriptProcessor(4096, 2, 2);
    this.wavProcessor.onaudioprocess = (e) => {
      if (!this.isRecordingWav) return;
      this.recordedLeft.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      this.recordedRight.push(new Float32Array(e.inputBuffer.getChannelData(1)));
    };
    tap.connect(this.wavProcessor);
    // Keep the ScriptProcessorNode alive via a silent 0-gain sink so it never double-routes master audio
    this.wavSinkGain = this.ctx.createGain();
    this.wavSinkGain.gain.value = 0;
    this.wavProcessor.connect(this.wavSinkGain);
    this.wavSinkGain.connect(this.ctx.destination);
    this.isRecordingWav = true;
    return true;
  }

  stopAndExportWav(): Blob | null {
    if (!this.isRecordingWav) return null;
    this.isRecordingWav = false;
    const tap = this.masterPostCompBus ?? this.masterCompressor;
    try {
      if (tap && this.wavProcessor) {
        tap.disconnect(this.wavProcessor);
      }
      this.wavProcessor?.disconnect();
      this.wavSinkGain?.disconnect();
    } catch {
      // ignore
    }
    this.wavProcessor = null;
    this.wavSinkGain = null;
    const buf = encodeStereoWavBuffer(this.recordedLeft, this.recordedRight, this.sampleRate);
    return buf ? new Blob([buf], { type: 'audio/wav' }) : null;
  }

  updateDelayTime(bpm: number, mult = 0.75) {
    this.currentBpm = bpm || 124;
    if (this.fxDelayNode && this.ctx) {
      const delaySec = Math.max(0.04, Math.min(1.0, (60 / bpm) * mult));
      this.fxDelayNode.delayTime.setTargetAtTime(delaySec, this.ctx.currentTime, 0.02);
      this.fxDelayRNode?.delayTime.setTargetAtTime(delaySec, this.ctx.currentTime, 0.02);
    }
  }

  detectFeedbackPeak(
    chId: number,
    opts?: {
      sensitivity?: 'low' | 'mid' | 'high';
      vocalProtect?: boolean;
      preferPostEq?: boolean;
    },
  ): {
    freqHz: number;
    db: number;
    prominenceDb: number;
    recommendedCutDb: number;
    band15Idx: number;
  } | null {
    const d = this.chains.get(chId);
    if (!d || !this.ctx || !this.isAudioRunning) return null;

    const usePost = opts?.preferPostEq !== false && d.faderGain.gain.value > 0.04;
    const fftBuf = usePost ? d.postFloatFft : d.preFftData;
    const analyser = usePost ? d.analyser : d.preAnalyser;
    analyser.getFloatFrequencyData(fftBuf);

    const binHz = this.ctx.sampleRate / analyser.fftSize;
    const sens = opts?.sensitivity ?? 'mid';
    const minDb = sens === 'low' ? -32 : sens === 'high' ? -48 : -40;
    const minProminence = sens === 'low' ? 12.5 : sens === 'high' ? 8.5 : 10.5;
    const baseNeighborDelta = sens === 'low' ? 8.0 : sens === 'high' ? 5.0 : 6.5;

    let maxDb = -100;
    let maxIdx = -1;
    let sumDb = 0;
    let count = 0;
    const maxSearchIdx = Math.min(fftBuf.length - 5, Math.floor(fftBuf.length * 0.72));

    for (let i = 4; i < maxSearchIdx; i++) {
      const f = i * binHz;
      if (f < 120 || f > 12500) continue;
      const v = fftBuf[i];
      if (!Number.isFinite(v)) continue;
      sumDb += v;
      count++;
      if (v > maxDb) {
        maxDb = v;
        maxIdx = i;
      }
    }

    if (maxIdx <= 0) return null;
    const avgDb = count ? sumDb / count : -80;
    const prominenceDb = maxDb - avgDb;
    const freqHz = maxIdx * binHz;

    // Measure local spectral sharpness vs neighboring bins (±2..±5)
    let neighSum = 0;
    let neighCnt = 0;
    for (const off of [-5, -4, -3, -2, 2, 3, 4, 5]) {
      const j = maxIdx + off;
      if (j >= 2 && j < fftBuf.length && Number.isFinite(fftBuf[j])) {
        neighSum += fftBuf[j];
        neighCnt++;
      }
    }
    const neighborAvgDb = neighCnt > 0 ? neighSum / neighCnt : avgDb;
    const neighborDelta = maxDb - neighborAvgDb;

    // Protect normal vocal formants (220Hz-3.4kHz) unless peak is genuinely sharp/howling
    const inVocalCore = opts?.vocalProtect && freqHz >= 220 && freqHz <= 3400;
    const requiredNeighborDelta = inVocalCore ? baseNeighborDelta + 2.0 : baseNeighborDelta;

    if (
      maxDb > minDb &&
      prominenceDb > minProminence &&
      neighborDelta >= Math.min(requiredNeighborDelta, prominenceDb * 0.65)
    ) {
      const mode = opts?.vocalProtect ? 'vocal' : 'fbe';
      return {
        freqHz,
        db: maxDb,
        prominenceDb,
        recommendedCutDb: computeFeedbackCutDb(maxDb, freqHz, sens, mode),
        band15Idx: findNearest15BandIndex(freqHz, CH_15_EQ_FREQS),
      };
    }
    return null;
  }

  findStrongestRtaResonance(
    chId: number,
    opts?: { vocalProtect?: boolean },
  ): { freqHz: number; db: number; recommendedCutDb: number; band15Idx: number } | null {
    const d = this.chains.get(chId);
    if (!d || !this.ctx || !this.isAudioRunning) return null;
    const usePost = d.faderGain.gain.value > 0.04;
    const fftBuf = usePost ? d.postFloatFft : d.preFftData;
    const analyser = usePost ? d.analyser : d.preAnalyser;
    analyser.getFloatFrequencyData(fftBuf);

    const binHz = this.ctx.sampleRate / analyser.fftSize;
    let maxDb = -100;
    let maxIdx = -1;
    const maxSearchIdx = Math.min(fftBuf.length - 4, Math.floor(fftBuf.length * 0.72));
    for (let i = 4; i < maxSearchIdx; i++) {
      const f = i * binHz;
      if (f < 150 || f > 12000) continue;
      const v = fftBuf[i];
      if (Number.isFinite(v) && v > maxDb) {
        maxDb = v;
        maxIdx = i;
      }
    }
    if (maxIdx <= 0 || maxDb < -64) return null;
    const freqHz = maxIdx * binHz;
    return {
      freqHz,
      db: maxDb,
      recommendedCutDb: computeFeedbackCutDb(
        maxDb,
        freqHz,
        'mid',
        opts?.vocalProtect ? 'vocal' : 'fbe',
      ),
      band15Idx: findNearest15BandIndex(freqHz, CH_15_EQ_FREQS),
    };
  }

  detectFeedbackPeakFreq(chId: number): number | null {
    return this.detectFeedbackPeak(chId, { preferPostEq: false })?.freqHz ?? null;
  }

  isVocalEnergyPresent(chId: number): boolean {
    const d = this.chains.get(chId);
    if (!d || !this.ctx || !this.isAudioRunning) return false;
    d.preAnalyser.getFloatFrequencyData(d.preFftData);
    const binHz = this.ctx.sampleRate / d.preAnalyser.fftSize;
    let vEnergy = 0;
    const start = Math.floor(250 / binHz);
    const end = Math.floor(3200 / binHz);
    for (let i = start; i < end; i++) {
      if (d.preFftData[i] > -52) vEnergy++;
    }
    return vEnergy > 6;
  }
}

export const audioEngine = new MixerAudioEngine();
