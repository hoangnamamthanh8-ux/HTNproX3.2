import {
  CH_15_EQ_FREQS,
  FX1_CH_ID,
  FX2_CH_ID,
  FX3_CH_ID,
  FX4_CH_ID,
  GEQ_31_FREQS,
  HI_FREQS,
  LO_FREQS,
  MASTER_CH_ID,
  X32_PLUGIN_CATALOG,
} from '../data/consolePresets';
import {
  FxRackState,
  FxSlotId,
  GeqState,
  GlobalParams,
  MatrixBusId,
  MatrixMr32State,
  MixerChannel,
  OutputBusTarget,
  ProQBand,
  WinAudioProfile,
  WinSoundcardMode,
  XtecState,
} from '../types/mixer';
import {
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
  fxPreTaps: Record<1 | 2 | 3 | 4, GainNode>;
  fxPostTaps: Record<1 | 2 | 3 | 4, GainNode>;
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
  masterWorklet: AudioWorkletNode | null = null;
  masterWorkletActive = false;
  masterLimiterGrDb = 0;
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
  mtx1Analyser: AnalyserNode | null = null;
  matrixChains = new Map<MatrixBusId, MatrixDspChain>();

  fxSlotInputGains: Record<1 | 2 | 3 | 4, GainNode | null> = { 1: null, 2: null, 3: null, 4: null };
  fxSlotBypassGains: Record<1 | 2 | 3 | 4, GainNode | null> = { 1: null, 2: null, 3: null, 4: null };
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
  fxReverbPreDelay: DelayNode | null = null;
  fxReverbHpf: BiquadFilterNode | null = null;
  fxReverbMidDip: BiquadFilterNode | null = null;
  fxReverbAirShelf: BiquadFilterNode | null = null;
  fxReverbLpf: BiquadFilterNode | null = null;
  fxReverbModDelay: DelayNode | null = null;
  fxReverbModDelayR: DelayNode | null = null;
  fxReverbModLfo: OscillatorNode | null = null;
  fxReverbModDepth: GainNode | null = null;
  fxReverbModInvert: GainNode | null = null;
  fxReverbModMerger: ChannelMergerNode | null = null;
  fxReverbModWet: GainNode | null = null;
  fxReverbWetGain: GainNode | null = null;
  private fxReverbIrKey = '';
  fxDelayNode: DelayNode | null = null;
  fxDelayRNode: DelayNode | null = null;
  fxDelayDampL: BiquadFilterNode | null = null;
  fxDelayDampR: BiquadFilterNode | null = null;
  fxDelayFeedback: GainNode | null = null;
  fxDelayRFeedback: GainNode | null = null;
  fxDelayCrossLtoR: GainNode | null = null;
  fxDelayCrossRtoL: GainNode | null = null;
  fxEchoPreDelay: DelayNode | null = null;
  fxEchoHpf: BiquadFilterNode | null = null;
  fxEchoLpf: BiquadFilterNode | null = null;
  fxEchoModLfo: OscillatorNode | null = null;
  fxEchoModDepth: GainNode | null = null;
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
  fxPlateMidDip: BiquadFilterNode | null = null;
  fxPlateAirShelf: BiquadFilterNode | null = null;
  fxPlateLpf: BiquadFilterNode | null = null;
  fxPlateModDelay: DelayNode | null = null;
  fxPlateModDelayR: DelayNode | null = null;
  fxPlateModLfo: OscillatorNode | null = null;
  fxPlateModDepth: GainNode | null = null;
  fxPlateModInvert: GainNode | null = null;
  fxPlateModMerger: ChannelMergerNode | null = null;
  fxPlateModWet: GainNode | null = null;
  fxPlateWetGain: GainNode | null = null;
  private fxPlateIrKey = '';
  private fxTestPingUntilMs = 0;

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
  defaultOutGain: GainNode | null = null;
  defaultDestinationMuted = false;
  private duckIdleResetDone = true;

  isRecordingWav = false;
  private wavProcessor: ScriptProcessorNode | null = null;
  private recordedLeft: Float32Array[] = [];
  private recordedRight: Float32Array[] = [];

  get isAudioRunning(): boolean {
    return Boolean(
      this.micStreams.size > 0 ||
        this.fileSources.size > 0 ||
        this.loopbackStream ||
        this.usbAudioStream ||
        Date.now() < this.fxTestPingUntilMs,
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
    try {
      this.ctx = new AC({
        latencyHint: this.preferredLatencyHint,
        sampleRate: this.preferredSampleRate,
      });
    } catch {
      try {
        this.ctx = new AC({ latencyHint: this.preferredLatencyHint });
      } catch {
        this.ctx = new AC();
      }
    }

    const ctx = this.ctx;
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

    // True 31-Band 1/3-octave ISO Graphic EQ filters (20Hz..20kHz)
    this.masterGeqFilters = GEQ_31_FREQS.map((f) => {
      const bf = ctx.createBiquadFilter();
      bf.type = 'peaking';
      bf.frequency.value = f;
      bf.Q.value = 4.32;
      bf.gain.value = 0;
      return bf;
    });

    this.masterSubDelay = ctx.createDelay(0.05);
    this.masterSubDelay.delayTime.value = 0.0012;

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
    this.masterCompressor.threshold.value = -2;
    this.masterCompressor.knee.value = 12;
    this.masterCompressor.ratio.value = 1.8;
    this.masterCompressor.attack.value = 0.025;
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
    this.masterSubDelay.connect(this.masterSubOctShelf);
    this.masterSubOctShelf.connect(this.masterMidSculpt);
    this.masterMidSculpt.connect(this.masterExciterShelf);
    this.masterExciterShelf.connect(this.masterCompressor);
    this.masterCompressor.connect(this.masterAnalyser);
    this.defaultOutGain = ctx.createGain();
    this.defaultOutGain.gain.value = this.defaultDestinationMuted ? 0 : 1;
    this.masterAnalyser.connect(this.defaultOutGain);
    this.defaultOutGain.connect(ctx.destination);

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
          if (!this.ctx || !this.masterCompressor || !this.masterAnalyser) return;
          const node = new AudioWorkletNode(this.ctx, MASTER_DSP_WORKLET_NAME, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          try {
            this.masterCompressor.disconnect(this.masterAnalyser);
          } catch {
            // ignore
          }
          this.masterCompressor.connect(node);
          node.connect(this.masterAnalyser);
          node.port.onmessage = (ev: MessageEvent) => {
            const data = ev.data as { type?: string; limGrDb?: number } | null;
            if (data?.type === 'telemetry' && typeof data.limGrDb === 'number' && Number.isFinite(data.limGrDb)) {
              this.masterLimiterGrDb = Math.max(-24, Math.min(0, data.limGrDb));
            }
          };
          this.masterWorklet = node;
          this.masterWorkletActive = true;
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
    this.fxSlotBypassGains = {
      1: ctx.createGain(),
      2: ctx.createGain(),
      3: ctx.createGain(),
      4: ctx.createGain(),
    };
    ([1, 2, 3, 4] as const).forEach((sid) => {
      this.fxSlotBypassGains[sid]!.gain.value = 0;
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.68;
      this.fxSlotInputGains[sid]!.connect(an);
      this.fxSlotInputAnalysers[sid] = an;
      this.fxInputFfts[sid] = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
      this.fxInputTimeBufs[sid] = new Float32Array(new ArrayBuffer(an.fftSize * 4));
    });
    this.fxRouteSignature = '';

    // Engine A: Main Reverb (Vintage / Hall / Room — HPF + Diffused Stereo IR + Anti-Mud EQ + Air Shelf + Stereo Shimmer)
    this.fxReverbPreDelay = ctx.createDelay(0.25);
    this.fxReverbPreDelay.delayTime.value = 0.026;
    this.fxReverbHpf = ctx.createBiquadFilter();
    this.fxReverbHpf.type = 'highpass';
    this.fxReverbHpf.frequency.value = 105;
    this.fxReverbConvolver = ctx.createConvolver();
    this.fxReverbConvolver.normalize = true;
    this.fxReverbConvolver.buffer = this.createImpulseResponse(2.6, 2.35, {
      earlyLate: 60,
      diffusion: 84,
      isPlate: false,
    });
    this.fxReverbIrKey = '2.6_2.4_60_84_0';
    this.fxReverbMidDip = ctx.createBiquadFilter();
    this.fxReverbMidDip.type = 'peaking';
    this.fxReverbMidDip.frequency.value = 320;
    this.fxReverbMidDip.Q.value = 1.15;
    this.fxReverbMidDip.gain.value = -2.8;
    this.fxReverbAirShelf = ctx.createBiquadFilter();
    this.fxReverbAirShelf.type = 'highshelf';
    this.fxReverbAirShelf.frequency.value = 5200;
    this.fxReverbAirShelf.gain.value = 3.6;
    this.fxReverbLpf = ctx.createBiquadFilter();
    this.fxReverbLpf.type = 'lowpass';
    this.fxReverbLpf.frequency.value = 11500;
    this.fxReverbModDelay = ctx.createDelay(0.06);
    this.fxReverbModDelay.delayTime.value = 0.013;
    this.fxReverbModDelayR = ctx.createDelay(0.06);
    this.fxReverbModDelayR.delayTime.value = 0.017;
    this.fxReverbModLfo = ctx.createOscillator();
    this.fxReverbModLfo.type = 'sine';
    this.fxReverbModLfo.frequency.value = 0.52;
    this.fxReverbModDepth = ctx.createGain();
    this.fxReverbModDepth.gain.value = 0.0022;
    this.fxReverbModInvert = ctx.createGain();
    this.fxReverbModInvert.gain.value = -1.0;
    this.fxReverbModMerger = ctx.createChannelMerger(2);
    this.fxReverbModWet = ctx.createGain();
    this.fxReverbModWet.gain.value = 0.38;
    this.fxReverbWetGain = ctx.createGain();
    this.fxReverbWetGain.gain.value = 1.95;
    this.fxReverbPreDelay.connect(this.fxReverbHpf);
    this.fxReverbHpf.connect(this.fxReverbConvolver);
    this.fxReverbConvolver.connect(this.fxReverbMidDip);
    this.fxReverbMidDip.connect(this.fxReverbAirShelf);
    this.fxReverbAirShelf.connect(this.fxReverbLpf);
    // True opposite-phase stereo shimmer modulation tail
    this.fxReverbConvolver.connect(this.fxReverbModDelay);
    this.fxReverbConvolver.connect(this.fxReverbModDelayR);
    this.fxReverbModLfo.connect(this.fxReverbModDepth);
    this.fxReverbModDepth.connect(this.fxReverbModDelay.delayTime);
    this.fxReverbModDepth.connect(this.fxReverbModInvert);
    this.fxReverbModInvert.connect(this.fxReverbModDelayR.delayTime);
    this.fxReverbModDelay.connect(this.fxReverbModMerger, 0, 0);
    this.fxReverbModDelayR.connect(this.fxReverbModMerger, 0, 1);
    this.fxReverbModMerger.connect(this.fxReverbModWet);
    this.fxReverbModWet.connect(this.fxReverbMidDip);
    this.fxReverbLpf.connect(this.fxReverbWetGain);
    this.fxReverbModLfo.start();

    // Engine C: True Stereo Tape Delay + Damped Cross-Feedback + Flutter Modulation
    this.fxEchoPreDelay = ctx.createDelay(0.25);
    this.fxEchoPreDelay.delayTime.value = 0.01;
    this.fxEchoHpf = ctx.createBiquadFilter();
    this.fxEchoHpf.type = 'highpass';
    this.fxEchoHpf.frequency.value = 85;
    this.fxEchoLpf = ctx.createBiquadFilter();
    this.fxEchoLpf.type = 'lowpass';
    this.fxEchoLpf.frequency.value = 11500;

    this.fxDelayNode = ctx.createDelay(2.0);
    this.fxDelayNode.delayTime.value = 0.23;
    this.fxDelayRNode = ctx.createDelay(2.0);
    this.fxDelayRNode.delayTime.value = 0.253;
    this.fxDelayDampL = ctx.createBiquadFilter();
    this.fxDelayDampL.type = 'lowpass';
    this.fxDelayDampL.frequency.value = 7200;
    this.fxDelayDampR = ctx.createBiquadFilter();
    this.fxDelayDampR.type = 'lowpass';
    this.fxDelayDampR.frequency.value = 7200;
    this.fxDelayFeedback = ctx.createGain();
    this.fxDelayFeedback.gain.value = 0.58;
    this.fxDelayRFeedback = ctx.createGain();
    this.fxDelayRFeedback.gain.value = 0.58;
    this.fxDelayCrossLtoR = ctx.createGain();
    this.fxDelayCrossLtoR.gain.value = 0.16;
    this.fxDelayCrossRtoL = ctx.createGain();
    this.fxDelayCrossRtoL.gain.value = 0.16;
    this.fxEchoModLfo = ctx.createOscillator();
    this.fxEchoModLfo.type = 'sine';
    this.fxEchoModLfo.frequency.value = 0.65;
    this.fxEchoModDepth = ctx.createGain();
    this.fxEchoModDepth.gain.value = 0.0005;
    this.fxEchoWetGain = ctx.createGain();
    this.fxEchoWetGain.gain.value = 1.15;
    this.fxEchoDirectGain = ctx.createGain();
    this.fxEchoDirectGain.gain.value = 0.45;
    this.fxEchoMerger = ctx.createChannelMerger(2);

    this.fxEchoPreDelay.connect(this.fxEchoHpf);
    this.fxEchoHpf.connect(this.fxEchoLpf);
    this.fxEchoLpf.connect(this.fxDelayNode);
    this.fxEchoLpf.connect(this.fxDelayRNode);
    this.fxEchoModLfo.connect(this.fxEchoModDepth);
    this.fxEchoModDepth.connect(this.fxDelayNode.delayTime);
    this.fxEchoModDepth.connect(this.fxDelayRNode.delayTime);
    // Warm analog tape damping inside feedback loops
    this.fxDelayNode.connect(this.fxDelayDampL);
    this.fxDelayDampL.connect(this.fxDelayFeedback);
    this.fxDelayFeedback.connect(this.fxDelayNode);
    this.fxDelayRNode.connect(this.fxDelayDampR);
    this.fxDelayDampR.connect(this.fxDelayRFeedback);
    this.fxDelayRFeedback.connect(this.fxDelayRNode);
    // Stereo Cross-Feedback L <-> R
    this.fxDelayDampL.connect(this.fxDelayCrossLtoR);
    this.fxDelayCrossLtoR.connect(this.fxDelayRNode);
    this.fxDelayDampR.connect(this.fxDelayCrossRtoL);
    this.fxDelayCrossRtoL.connect(this.fxDelayNode);
    this.fxDelayNode.connect(this.fxEchoMerger, 0, 0);
    this.fxDelayRNode.connect(this.fxEchoMerger, 0, 1);
    this.fxEchoMerger.connect(this.fxEchoWetGain);
    this.fxEchoPreDelay.connect(this.fxEchoDirectGain);
    this.fxEchoModLfo.start();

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
    this.fxModWetGain.gain.value = 0.85;
    this.fxModDryGain = ctx.createGain();
    this.fxModDryGain.gain.value = 0.4;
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

    // Engine B: Secondary Reverb (Hall / Plate / Room — HPF + Diffused Stereo IR + Anti-Mud EQ + Air Shelf + Stereo Shimmer)
    this.fxPlatePreDelay = ctx.createDelay(0.25);
    this.fxPlatePreDelay.delayTime.value = 0.028;
    this.fxPlateHpf = ctx.createBiquadFilter();
    this.fxPlateHpf.type = 'highpass';
    this.fxPlateHpf.frequency.value = 110;
    this.fxPlateConvolver = ctx.createConvolver();
    this.fxPlateConvolver.normalize = true;
    this.fxPlateConvolver.buffer = this.createImpulseResponse(3.1, 2.2, {
      earlyLate: 68,
      diffusion: 88,
      isPlate: false,
    });
    this.fxPlateIrKey = '3.1_2.2_70_90_0';
    this.fxPlateMidDip = ctx.createBiquadFilter();
    this.fxPlateMidDip.type = 'peaking';
    this.fxPlateMidDip.frequency.value = 350;
    this.fxPlateMidDip.Q.value = 1.2;
    this.fxPlateMidDip.gain.value = -2.4;
    this.fxPlateAirShelf = ctx.createBiquadFilter();
    this.fxPlateAirShelf.type = 'highshelf';
    this.fxPlateAirShelf.frequency.value = 5800;
    this.fxPlateAirShelf.gain.value = 3.2;
    this.fxPlateLpf = ctx.createBiquadFilter();
    this.fxPlateLpf.type = 'lowpass';
    this.fxPlateLpf.frequency.value = 12800;
    this.fxPlateModDelay = ctx.createDelay(0.06);
    this.fxPlateModDelay.delayTime.value = 0.015;
    this.fxPlateModDelayR = ctx.createDelay(0.06);
    this.fxPlateModDelayR.delayTime.value = 0.02;
    this.fxPlateModLfo = ctx.createOscillator();
    this.fxPlateModLfo.type = 'sine';
    this.fxPlateModLfo.frequency.value = 0.39;
    this.fxPlateModDepth = ctx.createGain();
    this.fxPlateModDepth.gain.value = 0.0021;
    this.fxPlateModInvert = ctx.createGain();
    this.fxPlateModInvert.gain.value = -1.0;
    this.fxPlateModMerger = ctx.createChannelMerger(2);
    this.fxPlateModWet = ctx.createGain();
    this.fxPlateModWet.gain.value = 0.36;
    this.fxPlateWetGain = ctx.createGain();
    this.fxPlateWetGain.gain.value = 1.85;
    this.fxPlatePreDelay.connect(this.fxPlateHpf);
    this.fxPlateHpf.connect(this.fxPlateConvolver);
    this.fxPlateConvolver.connect(this.fxPlateMidDip);
    this.fxPlateMidDip.connect(this.fxPlateAirShelf);
    this.fxPlateAirShelf.connect(this.fxPlateLpf);
    // True opposite-phase stereo shimmer modulation tail
    this.fxPlateConvolver.connect(this.fxPlateModDelay);
    this.fxPlateConvolver.connect(this.fxPlateModDelayR);
    this.fxPlateModLfo.connect(this.fxPlateModDepth);
    this.fxPlateModDepth.connect(this.fxPlateModDelay.delayTime);
    this.fxPlateModDepth.connect(this.fxPlateModInvert);
    this.fxPlateModInvert.connect(this.fxPlateModDelayR.delayTime);
    this.fxPlateModDelay.connect(this.fxPlateModMerger, 0, 0);
    this.fxPlateModDelayR.connect(this.fxPlateModMerger, 0, 1);
    this.fxPlateModMerger.connect(this.fxPlateModWet);
    this.fxPlateModWet.connect(this.fxPlateMidDip);
    this.fxPlateLpf.connect(this.fxPlateWetGain);
    this.fxPlateModLfo.start();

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
        eqLow.type = 'lowshelf';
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
        const fxPreTaps: Record<1 | 2 | 3 | 4, GainNode> = {
          1: ctx.createGain(),
          2: ctx.createGain(),
          3: ctx.createGain(),
          4: ctx.createGain(),
        };
        const fxPostTaps: Record<1 | 2 | 3 | 4, GainNode> = {
          1: ctx.createGain(),
          2: ctx.createGain(),
          3: ctx.createGain(),
          4: ctx.createGain(),
        };
        ([1, 2, 3, 4] as const).forEach((sid) => {
          fxPreTaps[sid].gain.value = 0;
          fxPostTaps[sid].gain.value = 1;
        });
        const mon1SendGain = ctx.createGain();
        const mon2SendGain = ctx.createGain();
        const iem1SendGain = ctx.createGain();

        inputGain.connect(preAnalyser);
        inputGain.connect(gateGain);
        gateGain.connect(hpf);
        hpf.connect(lpf);
        lpf.connect(eqLow);
        eqLow.connect(eqLoMid);
        eqLoMid.connect(eqHiMid);
        eqHiMid.connect(eqHigh);

        let tail: AudioNode = eqHigh;
        eq15Filters.forEach((f15) => {
          tail.connect(f15);
          tail = f15;
        });
        fbeNotches.forEach((nf) => {
          tail.connect(nf);
          tail = nf;
        });
        tail.connect(deEsser);
        deEsser.connect(xtecLowBoost);
        xtecLowBoost.connect(xtecLowAtt);
        xtecLowAtt.connect(xtecHigh);
        xtecHigh.connect(shaper);
        shaper.connect(comp);
        comp.connect(trimGain);
        trimGain.connect(panner);
        panner.connect(duckGain);
        duckGain.connect(faderGain);
        faderGain.connect(analyser);
        analyser.connect(this.masterBusGain!);

        if (ch.kind === 'input') {
          const fxSendNodeMap: Record<1 | 2 | 3 | 4, GainNode> = {
            1: fx1SendGain,
            2: fx2SendGain,
            3: fx3SendGain,
            4: fx4SendGain,
          };
          ([1, 2, 3, 4] as const).forEach((sid) => {
            trimGain.connect(fxPreTaps[sid]);
            faderGain.connect(fxPostTaps[sid]);
            fxPreTaps[sid].connect(fxSendNodeMap[sid]);
            fxPostTaps[sid].connect(fxSendNodeMap[sid]);
            fxSendNodeMap[sid].connect(this.fxSlotInputGains[sid]!);
          });

          // Pre-fader processed tap for stage Monitor & IEM buses
          trimGain.connect(mon1SendGain);
          mon1SendGain.connect(this.mon1BusGain!);
          trimGain.connect(mon2SendGain);
          mon2SendGain.connect(this.mon2BusGain!);
          trimGain.connect(iem1SendGain);
          iem1SendGain.connect(this.iem1BusGain!);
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
          fxPreTaps,
          fxPostTaps,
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
      const cat = resolveFxSlotCategory(X32_PLUGIN_CATALOG, fxRack.slots[sid]?.engine || '');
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
      this.fxSlotBypassGains[1],
      this.fxSlotBypassGains[2],
      this.fxSlotBypassGains[3],
      this.fxSlotBypassGains[4],
    ];
    for (const outNode of engineOuts) {
      try {
        outNode?.disconnect();
      } catch {
        // ignore
      }
    }

    const retMap: Record<1 | 2 | 3 | 4, ChannelDspChain | undefined> = {
      1: this.chains.get(FX1_CH_ID),
      2: this.chains.get(FX2_CH_ID),
      3: this.chains.get(FX3_CH_ID),
      4: this.chains.get(FX4_CH_ID),
    };

    for (const sid of slotsToBind) {
      const inBus = this.fxSlotInputGains[sid];
      const bypGain = this.fxSlotBypassGains[sid];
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
        this.fxEchoWetGain.connect(retChain.inputGain);
        this.fxEchoDirectGain.connect(retChain.inputGain);
      } else if (eng === 'MOD' && this.fxModInput && this.fxModOutBus) {
        inBus.connect(this.fxModInput);
        this.fxModOutBus.connect(retChain.inputGain);
      } else if (bypGain) {
        inBus.connect(bypGain);
        bypGain.connect(retChain.inputGain);
      }
    }
  }

  createImpulseResponse(
    seconds = 2.4,
    decay = 2.4,
    opts?: { earlyLate?: number; diffusion?: number; isPlate?: boolean },
  ): AudioBuffer | null {
    if (!this.ctx) return null;
    const rate = this.ctx.sampleRate;
    const len = Math.max(256, Math.floor(rate * Math.max(0.25, Math.min(8.5, seconds))));
    const impulse = this.ctx.createBuffer(2, len, rate);
    const earlyLateNorm = Math.max(0, Math.min(1, (opts?.earlyLate ?? 55) / 100));
    const diffNorm = Math.max(0.15, Math.min(1, (opts?.diffusion ?? 78) / 100));
    const isPlate = Boolean(opts?.isPlate);
    const attackSec = isPlate ? 0.004 : 0.012 + (1 - diffNorm) * 0.02;
    const attackSamples = Math.max(1, Math.floor(rate * attackSec));
    // Multi-tap diffused early reflections (soft bursts instead of harsh spikes)
    const earlyClusterMs = isPlate
      ? [6, 11, 17, 23, 31, 43]
      : [9, 16, 25, 37, 49, 64, 81];

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp1 = 0;
      let lp2 = 0;
      for (let i = 0; i < len; i++) {
        const progress = i / len;
        // Exponential decay with lush audible mid-tail sustain
        const tailEnv = Math.pow(1 - progress, decay * 0.92) * (0.5 + earlyLateNorm * 0.85);
        const attack = i < attackSamples ? Math.sin((i / attackSamples) * (Math.PI / 2)) : 1;
        // High-density pseudo-Gaussian diffusion (softer, smoother, zero metallic flutter)
        const white = (Math.random() + Math.random() + Math.random()) * (2 / 3) - 1;
        // Time-varying 2-pole damping: tail stays airy early, warms smoothly over time
        const dampCoeff = isPlate ? 0.08 + progress * 0.28 : 0.12 + progress * 0.48;
        lp1 = lp1 * dampCoeff + white * (1 - dampCoeff);
        lp2 = lp2 * (dampCoeff * 0.45) + lp1 * (1 - dampCoeff * 0.45);
        data[i] = lp2 * tailEnv * attack;
      }

      // Soft stereo early-reflection bursts (decorrelated L vs R for spacious width)
      const erAmp = 0.24 * (1.15 - earlyLateNorm * 0.5);
      const burstLen = Math.max(8, Math.floor(rate * 0.004));
      earlyClusterMs.forEach((ms, tIdx) => {
        const offsetSec = (ms + (ch === 1 ? 3.8 + tIdx * 1.6 : 0)) / 1000;
        const startIdx = Math.floor(offsetSec * rate);
        const sign = (tIdx + ch) % 2 === 0 ? 1 : -1;
        const tapGain = erAmp / Math.sqrt(tIdx + 1);
        for (let b = 0; b < burstLen; b++) {
          const idx = startIdx + b;
          if (idx > 0 && idx < len) {
            const win = Math.sin((b / burstLen) * Math.PI);
            data[idx] += sign * win * tapGain * (Math.random() * 0.5 + 0.5);
          }
        }
      });
    }
    return impulse;
  }

  /**
   * Injects a short vocal-like harmonic pluck/puff directly into FX1-FX4 Send bus
   * so users can immediately hear & meter Reverb tail, Echo repeats, or Chorus shimmer.
   */
  async playFxTestPing(slotId: 1 | 2 | 3 | 4): Promise<boolean> {
    if (!this.ctx) return false;
    await this.resumeAudio();
    const inBus = this.fxSlotInputGains[slotId];
    if (!inBus) return false;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.fxTestPingUntilMs = Date.now() + 3800;

    // Warm harmonic vocal-range pluck (A4 + E5 + slight breath puff)
    const freqs = slotId === 3 ? [523.25, 659.25] : [440, 659.25, 880];
    const pingBus = ctx.createGain();
    pingBus.gain.setValueAtTime(0.0001, now);
    pingBus.gain.linearRampToValueAtTime(0.62, now + 0.012);
    pingBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    pingBus.connect(inBus);
    // Subtle dry monitor tap straight to master so user hears dry vs wet tail clearly
    const dryRef = ctx.createGain();
    dryRef.gain.value = 0.22;
    pingBus.connect(dryRef);
    if (this.masterBusGain) dryRef.connect(this.masterBusGain);

    freqs.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, now);
      osc.frequency.exponentialRampToValueAtTime(hz * 0.992, now + 0.22);
      g.gain.value = idx === 0 ? 0.55 : idx === 1 ? 0.28 : 0.16;
      osc.connect(g);
      g.connect(pingBus);
      osc.start(now);
      osc.stop(now + 0.28);
    });

    // Brief filtered breath burst so reverb density blooms unmistakably
    const noiseLen = Math.floor(ctx.sampleRate * 0.06);
    const nBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      nData[i] = (Math.random() * 2 - 1) * (1 - i / noiseLen);
    }
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = nBuf;
    const nBp = ctx.createBiquadFilter();
    nBp.type = 'bandpass';
    nBp.frequency.value = 2200;
    nBp.Q.value = 1.2;
    const nG = ctx.createGain();
    nG.gain.value = 0.28;
    nSrc.connect(nBp);
    nBp.connect(nG);
    nG.connect(pingBus);
    nSrc.start(now);

    setTimeout(() => {
      try {
        pingBus.disconnect();
        dryRef.disconnect();
      } catch {
        // ignore
      }
    }, 650);

    return true;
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
    const preampLin = computeChannelPreampLinearGain(ch);
    d.inputGain.gain.setTargetAtTime(preampLin, now, 0.015);

    d.hpf.frequency.setTargetAtTime(ch.hpfOn ? ch.hpfFreq : 15, now, 0.015);
    d.lpf.frequency.setTargetAtTime(ch.lpfOn ? ch.lpfFreq : 20000, now, 0.015);

    const eqActive = ch.eqOn && (!hd.stages || hd.stages.eq !== false);
    const eqMult = eqActive ? amtScale : 0;
    const toneScale = hd.stages?.tone ? amtScale : 0;
    const qVal = ch.eqModel === 'WING' ? 1.65 : 1.1;
    d.eqLoMid.Q.setTargetAtTime(qVal, now, 0.02);
    d.eqHiMid.Q.setTargetAtTime(qVal, now, 0.02);
    d.eqLow.frequency.setTargetAtTime(ch.eqBands.low.freq, now, 0.015);
    d.eqLow.gain.setTargetAtTime(ch.eqBands.low.gain * eqMult + hd.toneLow * toneScale, now, 0.015);
    d.eqLoMid.frequency.setTargetAtTime(ch.eqBands.lomid.freq, now, 0.015);
    d.eqLoMid.gain.setTargetAtTime(ch.eqBands.lomid.gain * eqMult + hd.toneMid * toneScale, now, 0.015);
    d.eqHiMid.frequency.setTargetAtTime(ch.eqBands.himid.freq, now, 0.015);
    d.eqHiMid.gain.setTargetAtTime(ch.eqBands.himid.gain * eqMult, now, 0.015);
    d.eqHigh.frequency.setTargetAtTime(ch.eqBands.high.freq, now, 0.015);
    d.eqHigh.gain.setTargetAtTime(ch.eqBands.high.gain * eqMult + hd.toneHi * toneScale, now, 0.015);
    if (Array.isArray(ch.eq15Gains)) {
      d.eq15Filters.forEach((f15, idx) => {
        const g15 = (ch.eq15Gains[idx] ?? 0) * eqMult;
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
        insCompActive = true;
        const inPush = ((p.input ?? 14) - 14) * 0.55;
        insCompThr = Math.max(-34, Math.min(-2, -16 - inPush));
        insCompRatio = slot.ratio === 'ALL' ? 16 : Number.parseFloat(slot.ratio) || 4.5;
        insCompAtkSec = Math.max(0.0005, 0.012 - ((p.attack ?? 4.5) / 7) * 0.01);
        insCompRelSec = Math.max(0.03, 0.32 - ((p.release ?? 5) / 7) * 0.25);
        insOutGainDb += p.output ?? 0;
      } else if (eng.includes('fair comp')) {
        insCompActive = true;
        insCompThr = Math.max(-30, Math.min(0, p.threshold ?? -14));
        insCompRatio = 2.0 + ((p.bias ?? 62) / 100) * 4.5;
        insOutGainDb += p.outGain ?? 1.5;
      } else if (eng.includes('leisure comp')) {
        insCompActive = true;
        insCompThr = Math.max(-30, Math.min(0, -((p.peakRed ?? 54) / 100) * 26));
        insCompRatio = (p.limitMode ?? 35) > 65 ? 8.0 : 3.2;
        insCompAtkSec = 0.01;
        insCompRelSec = 0.22;
        insOutGainDb += p.outGain ?? 2.0;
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

    const cleanOn = opts.licenseActivated && hd.stages?.cleaner;
    const totalDeEssCut = (cleanOn ? Math.min(12, (hd.deEss || 0) * 1.7) : 0) + insDeEssCut;
    d.deEsser.frequency.setTargetAtTime(insDeEssCut > 0 ? insDeEssFreq : 6500, now, 0.02);
    d.deEsser.Q.setTargetAtTime(Math.max(0.4, Math.min(4.0, insDeEssQ)), now, 0.02);
    d.deEsser.gain.setTargetAtTime(totalDeEssCut > 0 ? -Math.min(16, totalDeEssCut) : 0, now, 0.02);

    const xSide = ch.id === 5 ? opts.xtec.B : opts.xtec.A;
    const xtecMixGain = opts.xtec.transformer ? 1.5 : 1.15;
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

    const satOn = opts.licenseActivated && hd.stages?.sat;
    const clipOn = opts.licenseActivated && hd.stages?.clipper;
    const satKey = `${satOn ? 1 : 0}_${clipOn ? 1 : 0}_${Math.round((hd.satDrive || 0) * 2)}_${Math.round(hd.satMix || 0)}_${Math.round(hd.clipThr || 0)}`;
    if (d.satKey !== satKey) {
      d.satKey = satKey;
      d.shaper.curve = makeSaturationCurve(hd.satDrive || 0, hd.satMix || 60, hd.clipThr || 0, satOn, clipOn) as Float32Array<ArrayBuffer>;
    }

    const compActive = (ch.compOn && opts.licenseActivated && (!hd.stages || hd.stages.comp !== false)) || insCompActive;
    const modelRatioMap: Record<string, number> = {
      'Diode Bridge': 4.0,
      'VCA Punch': 6.0,
      'Opto 2A': 2.8,
      'FET 76': 10.0,
    };
    const modelKneeMap: Record<string, number> = {
      'Diode Bridge': 16,
      'VCA Punch': 6,
      'Opto 2A': 24,
      'FET 76': 8,
    };
    let targetRatio = compActive ? (insCompActive ? insCompRatio : modelRatioMap[hd.compModel] || 4.5) : 1;
    if (compActive && hd.limiter) targetRatio = Math.max(targetRatio, 16);
    if (compActive && ch.id === FX1_CH_ID && opts.fxRack.slots[1]) {
      const r = opts.fxRack.slots[1].ratio;
      targetRatio = r === 'ALL' ? 18 : parseFloat(r) || targetRatio;
    }
    const finalCompThr = insCompActive
      ? Math.min(ch.compOn ? ch.compThr : 0, insCompThr)
      : compActive
        ? ch.compThr
        : 0;
    d.comp.threshold.setTargetAtTime(finalCompThr, now, 0.015);
    d.comp.ratio.setTargetAtTime(targetRatio, now, 0.02);
    d.comp.knee.setTargetAtTime(modelKneeMap[hd.compModel] || 12, now, 0.02);
    d.comp.attack.setTargetAtTime(Math.max(0.0005, insCompActive ? insCompAtkSec : (hd.compAtk || 13) / 1000), now, 0.02);
    d.comp.release.setTargetAtTime(Math.max(0.02, insCompActive ? insCompRelSec : (hd.compRel || 150) / 1000), now, 0.02);

    const trBoostDb = hd.stages?.transients && opts.licenseActivated ? ((hd.trIntensity || 0) / 100) * 1.6 * amtScale : 0;
    const compOutDb = compActive ? (hd.compOut || 0) * ((hd.compMix ?? 100) / 100) * 0.25 : 0;
    const outTrimLin = Math.pow(
      10,
      ((hd.masterOut || 0) + (hd.trOutDb || 0) * 0.25 + trBoostDb + compOutDb + Math.max(-12, Math.min(12, insOutGainDb * 0.5))) / 20,
    );
    d.trimGain.gain.setTargetAtTime(outTrimLin, now, 0.02);

    const widthScale = hd.monoizer ? 0 : (hd.masterWidth ?? 100) / 100;
    let effectivePan = opts.monoSum || hd.monoizer ? 0 : (ch.pan / 100) * widthScale;
    if (hd.masterChan === 'L') effectivePan = -1;
    else if (hd.masterChan === 'R') effectivePan = 1;
    d.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, effectivePan)), now, 0.015);

    const anySolo =
      opts.anySolo !== undefined
        ? opts.anySolo
        : channels.some((c) => (c.kind === 'input' || c.kind === 'fx') && c.solo);
    const dcaCh =
      ch.dcaIdx !== undefined && ch.dcaIdx >= 0 && ch.dcaIdx <= 7
        ? opts.chMap
          ? opts.chMap.get(51 + ch.dcaIdx)
          : channels.find((c) => c.id === 51 + ch.dcaIdx)
        : null;
    const dcaMult = dcaCh ? (dcaCh.mute ? 0 : faderPctToLinearGain(dcaCh.fader)) : 1;
    const grpCh =
      ch.grpIdx !== undefined && ch.grpIdx >= 0 && ch.grpIdx <= 7
        ? opts.chMap
          ? opts.chMap.get(37 + ch.grpIdx)
          : channels.find((c) => c.id === 37 + ch.grpIdx)
        : null;
    const grpMult = grpCh ? (grpCh.mute ? 0 : faderPctToLinearGain(grpCh.fader)) : 1;
    const isAudible = !ch.mute && (!anySolo || ch.solo || ch.kind === 'fx');
    const faderLin = isAudible ? faderPctToLinearGain(ch.fader) * dcaMult * grpMult : 0;
    d.faderGain.gain.setTargetAtTime(faderLin, now, 0.015);

    if (ch.kind === 'input') {
      const sendsPct: Record<1 | 2 | 3 | 4, number> = {
        1: ch.sends ? ch.sends[0] ?? ch.fxSend : ch.fxSend,
        2: ch.sends ? ch.sends[1] ?? Math.round(ch.fxSend * 0.7) : Math.round(ch.fxSend * 0.7),
        3: ch.sends ? ch.sends[2] ?? Math.round(ch.fxSend * 0.55) : Math.round(ch.fxSend * 0.55),
        4: ch.sends ? ch.sends[3] ?? Math.round(ch.fxSend * 0.35) : Math.round(ch.fxSend * 0.35),
      };
      const sendGains: Record<1 | 2 | 3 | 4, GainNode> = {
        1: d.fx1SendGain,
        2: d.fx2SendGain,
        3: d.fx3SendGain,
        4: d.fx4SendGain,
      };
      const sendAudible = ch.mute ? 0 : 1;

      // Always route FX1-FX4 Send/Return live (matching the console FX banner & Send IN meter)
      ([1, 2, 3, 4] as const).forEach((sid) => {
        const slot = opts.fxRack.slots[sid];
        const isPre = slot?.sendTap === 'PRE';
        const pct = Math.max(0, Math.min(100, Number(sendsPct[sid]) || 0));
        d.fxPreTaps[sid].gain.setTargetAtTime(isPre ? sendAudible : 0, now, 0.012);
        d.fxPostTaps[sid].gain.setTargetAtTime(isPre ? 0 : 1, now, 0.012);
        sendGains[sid].gain.setTargetAtTime((pct / 100) * 0.85, now, 0.015);
      });

      const mon1Pct = ch.sends?.[4] ?? 45;
      const mon2Pct = ch.sends?.[5] ?? 45;
      const iem1Pct = ch.sends?.[6] ?? 50;
      d.mon1SendGain.gain.setTargetAtTime((mon1Pct / 100) * sendAudible, now, 0.015);
      d.mon2SendGain.gain.setTargetAtTime((mon2Pct / 100) * sendAudible, now, 0.015);
      d.iem1SendGain.gain.setTargetAtTime((iem1Pct / 100) * sendAudible, now, 0.015);
    }
  }

  updateMasterRoomEq(proQBands: ProQBand[], roomEqActive: boolean, licenseActivated = true) {
    if (!this.ctx || this.masterProQFilters.length === 0) return;
    const now = this.ctx.currentTime;
    const specs = extractMasterProQFilterSpecs(proQBands, roomEqActive && licenseActivated);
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
    const bands = geq.abSlot === 'B' ? geq.bandsB : geq.bandsA;
    this.masterGeqFilters.forEach((gf, i) => {
      const gVal = geq.active && licenseActivated ? bands[i] || 0 : 0;
      gf.gain.setTargetAtTime(gVal, now, 0.02);
    });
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
        levels.push(4);
        grs.push(0);
        return;
      }
      chain.analyser.getByteFrequencyData(chain.fftData);
      let sum = 0;
      for (let i = 0; i < 32; i++) sum += chain.fftData[i];
      const lvl = Math.min(100, Math.max(4, (sum / 32 / 255) * 145));
      const red = Math.abs(chain.limiter.reduction || 0);
      const gr = Math.min(100, (red / 12) * 100);
      levels.push(lvl);
      grs.push(gr);
    });
    return { levels, grs };
  }

  getFxInputLevels(): Record<1 | 2 | 3 | 4, number> {
    const out: Record<1 | 2 | 3 | 4, number> = { 1: 6, 2: 6, 3: 6, 4: 6 };
    if (!this.isAudioRunning || !this.ctx) return out;
    ([1, 2, 3, 4] as const).forEach((sid) => {
      const an = this.fxSlotInputAnalysers[sid];
      if (!an) return;
      const timeBuf = this.fxInputTimeBufs[sid];
      an.getFloatTimeDomainData(timeBuf);
      const { peakDb, rmsDb } = computeWaveformPeakRms(timeBuf);
      const timePct = linearGainToMeterPct(Math.pow(10, Math.max(peakDb * 0.65 + rmsDb * 0.35, -60) / 20));
      const buf = this.fxInputFfts[sid];
      an.getByteFrequencyData(buf);
      let maxBin = 0;
      const bins = Math.min(buf.length, 192);
      for (let i = 0; i < bins; i++) {
        if (buf[i] > maxBin) maxBin = buf[i];
      }
      const fftPct = Math.round((maxBin / 255) * 95);
      out[sid] = Math.min(100, Math.max(6, Math.max(Math.round(timePct), fftPct)));
    });
    return out;
  }

  getChainMeterPct(chId: number): number {
    if (!this.isAudioRunning || !this.ctx) return 6;
    const chain = this.chains.get(chId);
    if (!chain) return 6;
    chain.analyser.getByteFrequencyData(chain.fftData);
    let sum = 0;
    let maxBin = 0;
    const bins = Math.min(chain.fftData.length, 192);
    for (let i = 0; i < bins; i++) {
      const v = chain.fftData[i];
      if (i < 48) sum += v;
      if (v > maxBin) maxBin = v;
    }
    const fftAvgPct = (sum / 48 / 255) * 145;
    const fftPeakPct = (maxBin / 255) * 95;
    return Math.min(100, Math.max(6, Math.max(fftAvgPct, fftPeakPct)));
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
    let anySolo = false;
    const chMap = new Map<number, MixerChannel>();
    for (let i = 0; i < channels.length; i++) {
      const c = channels[i];
      chMap.set(c.id, c);
      if ((c.kind === 'input' || c.kind === 'fx') && c.solo) anySolo = true;
    }

    const prevMap =
      delta?.prevChannels && !delta.forceAllChannels
        ? new Map<number, MixerChannel>(delta.prevChannels.map((c) => [c.id, c]))
        : null;

    // If any DCA/GRP/solo changed, force update all audio chains because they affect dependents
    let routingBusChanged = !prevMap;
    if (prevMap) {
      let prevSolo = false;
      for (let i = 0; i < channels.length; i++) {
        const c = channels[i];
        const pc = prevMap.get(c.id);
        if ((c.kind === 'input' || c.kind === 'fx') && pc?.solo) prevSolo = true;
        if ((c.kind === 'dca' || c.kind === 'grp') && pc !== c) {
          routingBusChanged = true;
        }
      }
      if (prevSolo !== anySolo) routingBusChanged = true;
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
    setP('limiterOn', hd.limiter !== false ? 1 : 0);
    setP('limiterCeilingDb', clamp(hd.stages?.clipper ? Math.min(-0.3, hd.clipThr ?? -1.5) : -0.3, -12, 0));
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

    const procScale = (slot?: { procMode?: string }) =>
      slot?.procMode === 'PARALLEL' ? 1.2 : slot?.procMode === 'DUAL_MONO' ? 0.9 : 1.0;

    // 1. Engine A (Main Reverb — live on FX1-FX4 Send/Return with HPF, Diffused Stereo IR & Shimmer)
    const revASlot = findSlotForEngine('REVERB_A');
    if (revASlot && this.fxReverbConvolver) {
      const p = revASlot.pluginParams;
      const isPlate = revASlot.engine.toLowerCase().includes('plate');
      const rev = computeReverbIrParams(
        p?.decay !== undefined ? Math.min(100, Math.max(0, (p.decay / 6) * 100)) : revASlot.p1,
        p?.hiCut !== undefined ? Math.min(100, Math.max(0, ((p.hiCut - 1500) / 16500) * 100)) : revASlot.p3,
        isPlate,
      );
      const decaySec = p?.decay !== undefined ? Math.max(0.4, Math.min(8.0, p.decay)) : rev.seconds;
      const erVal = Math.round((p?.earlyLate ?? p?.size ?? 55) / 10) * 10;
      const diffVal = Math.round((p?.diffusion ?? 80) / 10) * 10;
      const revKey = `${decaySec.toFixed(1)}_${rev.decayExp.toFixed(1)}_${erVal}_${diffVal}_${isPlate ? 1 : 0}`;
      if (this.fxReverbIrKey !== revKey) {
        this.fxReverbIrKey = revKey;
        const nextIr = this.createImpulseResponse(decaySec, rev.decayExp, {
          earlyLate: erVal,
          diffusion: diffVal,
          isPlate,
        });
        if (nextIr) this.fxReverbConvolver.buffer = nextIr;
      }
      const preSec = p?.preDelay !== undefined ? Math.max(0, Math.min(0.18, p.preDelay / 1000)) : rev.preDelaySec;
      const hpfHz = p?.loCut !== undefined ? Math.max(20, Math.min(600, p.loCut)) : 95;
      const lpfHz = p?.hiCut !== undefined ? Math.max(1500, Math.min(20000, p.hiCut)) : rev.lpfHz;
      const modPct = p?.modDepth ?? p?.spin ?? 36;
      const wetNorm = Math.max(0, Math.min(1, (revASlot.p2 ?? 70) / 100));
      this.fxReverbPreDelay?.delayTime.setTargetAtTime(preSec, now, 0.02);
      this.fxReverbHpf?.frequency.setTargetAtTime(hpfHz, now, 0.02);
      this.fxReverbLpf?.frequency.setTargetAtTime(lpfHz, now, 0.03);
      const airGainA = lpfHz >= 9000 ? 3.8 : lpfHz >= 5500 ? 1.8 : 0;
      this.fxReverbAirShelf?.gain.setTargetAtTime(airGainA, now, 0.03);
      this.fxReverbModDepth?.gain.setTargetAtTime((modPct / 100) * 0.0044, now, 0.03);
      this.fxReverbModWet?.gain.setTargetAtTime(modPct > 2 ? 0.16 + (modPct / 100) * 0.44 : 0, now, 0.03);
      this.fxReverbWetGain?.gain.setTargetAtTime(
        revASlot.power && wetNorm > 0.005 ? (0.45 + wetNorm * 2.15) * procScale(revASlot) : 0,
        now,
        0.02,
      );
    } else if (this.fxReverbWetGain) {
      this.fxReverbWetGain.gain.setTargetAtTime(0, now, 0.02);
    }

    // 2. Engine B (Secondary Reverb — Hall / Plate / Room with HPF, Diffused Stereo IR & Shimmer)
    const revBSlot = findSlotForEngine('REVERB_B');
    if (revBSlot && this.fxPlateConvolver) {
      const pB = revBSlot.pluginParams;
      const isPlate = revBSlot.engine.toLowerCase().includes('plate');
      const plate = computeReverbIrParams(
        pB?.decay !== undefined ? Math.min(100, Math.max(0, (pB.decay / 6) * 100)) : revBSlot.p1,
        pB?.hiCut !== undefined ? Math.min(100, Math.max(0, ((pB.hiCut - 1500) / 16500) * 100)) : revBSlot.p3,
        isPlate,
      );
      const decaySecB = pB?.decay !== undefined ? Math.max(0.4, Math.min(8.0, pB.decay)) : plate.seconds;
      const erValB = Math.round((pB?.earlyLate ?? pB?.size ?? 60) / 10) * 10;
      const diffValB = Math.round((pB?.diffusion ?? 82) / 10) * 10;
      const plateKey = `${decaySecB.toFixed(1)}_${plate.decayExp.toFixed(1)}_${erValB}_${diffValB}_${isPlate ? 1 : 0}`;
      if (this.fxPlateIrKey !== plateKey) {
        this.fxPlateIrKey = plateKey;
        const nextIr = this.createImpulseResponse(decaySecB, plate.decayExp, {
          earlyLate: erValB,
          diffusion: diffValB,
          isPlate,
        });
        if (nextIr) this.fxPlateConvolver.buffer = nextIr;
      }
      const preSec = pB?.preDelay !== undefined ? Math.max(0, Math.min(0.18, pB.preDelay / 1000)) : plate.preDelaySec;
      const hpfHzB = pB?.loCut !== undefined ? Math.max(20, Math.min(600, pB.loCut)) : 100;
      const lpfHz = pB?.hiCut !== undefined ? Math.max(1500, Math.min(20000, pB.hiCut)) : plate.lpfHz;
      const modPctB = pB?.modDepth ?? pB?.spin ?? 32;
      const wetNormB = Math.max(0, Math.min(1, (revBSlot.p2 ?? 68) / 100));
      this.fxPlatePreDelay?.delayTime.setTargetAtTime(preSec, now, 0.02);
      this.fxPlateHpf?.frequency.setTargetAtTime(hpfHzB, now, 0.02);
      this.fxPlateLpf?.frequency.setTargetAtTime(lpfHz, now, 0.03);
      const airGainB = lpfHz >= 9000 ? 3.4 : lpfHz >= 5500 ? 1.5 : 0;
      this.fxPlateAirShelf?.gain.setTargetAtTime(airGainB, now, 0.03);
      this.fxPlateModDepth?.gain.setTargetAtTime((modPctB / 100) * 0.0042, now, 0.03);
      this.fxPlateModWet?.gain.setTargetAtTime(modPctB > 2 ? 0.16 + (modPctB / 100) * 0.42 : 0, now, 0.03);
      this.fxPlateWetGain?.gain.setTargetAtTime(
        revBSlot.power && wetNormB > 0.005 ? (0.42 + wetNormB * 2.02) * procScale(revBSlot) : 0,
        now,
        0.02,
      );
    } else if (this.fxPlateWetGain) {
      this.fxPlateWetGain.gain.setTargetAtTime(0, now, 0.02);
    }

    // 3. Engine C (True Stereo Tape Delay + Damped Cross-Feedback + Flutter Modulation)
    const delaySlot = findSlotForEngine('DELAY');
    if (delaySlot && this.fxDelayNode && this.fxDelayFeedback) {
      const dly = computeDelaySlotDspParams(delaySlot, this.currentBpm);
      const enabled = Boolean(delaySlot.power);
      const modeMult = procScale(delaySlot);
      const dampHz = Math.max(1800, Math.min(14000, dly.lpfHz * 0.72));
      const flutterPct = delaySlot.echo?.modDepthPct ?? 18;
      this.fxDelayNode.delayTime.setTargetAtTime(dly.delayLSec, now, 0.03);
      this.fxDelayRNode?.delayTime.setTargetAtTime(dly.delayRSec, now, 0.03);
      this.fxDelayDampL?.frequency.setTargetAtTime(dampHz, now, 0.03);
      this.fxDelayDampR?.frequency.setTargetAtTime(dampHz, now, 0.03);
      this.fxEchoModDepth?.gain.setTargetAtTime(enabled ? (flutterPct / 100) * 0.0022 : 0, now, 0.03);
      this.fxDelayFeedback.gain.setTargetAtTime(enabled ? dly.feedbackL : 0, now, 0.03);
      this.fxDelayRFeedback?.gain.setTargetAtTime(enabled ? dly.feedbackR : 0, now, 0.03);
      this.fxDelayCrossLtoR?.gain.setTargetAtTime(enabled ? dly.crossFeedback : 0, now, 0.03);
      this.fxDelayCrossRtoL?.gain.setTargetAtTime(enabled ? dly.crossFeedback : 0, now, 0.03);
      this.fxEchoPreDelay?.delayTime.setTargetAtTime(dly.preDelaySec, now, 0.02);
      this.fxEchoHpf?.frequency.setTargetAtTime(dly.hpfHz, now, 0.02);
      this.fxEchoLpf?.frequency.setTargetAtTime(dly.lpfHz, now, 0.02);
      this.fxEchoWetGain?.gain.setTargetAtTime(enabled ? dly.wetGain * 1.18 * modeMult : 0, now, 0.02);
      this.fxEchoDirectGain?.gain.setTargetAtTime(enabled ? dly.directGain * 0.35 : 0, now, 0.02);
    } else if (this.fxEchoWetGain && this.fxEchoDirectGain) {
      this.fxEchoWetGain.gain.setTargetAtTime(0, now, 0.02);
      this.fxEchoDirectGain.gain.setTargetAtTime(0, now, 0.02);
    }

    // 4. Engine D (True Stereo Modulation Engine — Chorus / Flanger / Phaser / Dual Pitch — live on FX1-FX4)
    const modSlot = findSlotForEngine('MOD');
    if (modSlot && this.fxChorusLfo && this.fxChorusDepth) {
      const mod = computeModulationSlotDspParams(modSlot);
      const enabled = Boolean(modSlot.power);
      const modeMult = procScale(modSlot);
      this.fxChorusLfo.frequency.setTargetAtTime(mod.rateHz, now, 0.03);
      this.fxChorusDelay?.delayTime.setTargetAtTime(mod.baseDelaySec, now, 0.03);
      this.fxModDelayR?.delayTime.setTargetAtTime(mod.baseDelaySec, now, 0.03);
      this.fxChorusDepth.gain.setTargetAtTime(enabled ? mod.depthSec : 0, now, 0.03);
      this.fxModLfoInvertGain?.gain.setTargetAtTime(mod.lfoInvertGain, now, 0.03);
      this.fxModFeedbackL?.gain.setTargetAtTime(enabled ? mod.feedbackGain : 0, now, 0.03);
      this.fxModFeedbackR?.gain.setTargetAtTime(enabled ? mod.feedbackGain : 0, now, 0.03);
      this.fxModHpf?.frequency.setTargetAtTime(mod.loCutHz, now, 0.03);
      this.fxModWetGain?.gain.setTargetAtTime(enabled ? mod.wetGain * modeMult : 0, now, 0.02);
      this.fxModDryGain?.gain.setTargetAtTime(enabled ? mod.dryGain * modeMult : 0, now, 0.02);
    } else if (this.fxModWetGain && this.fxModDryGain) {
      this.fxModWetGain.gain.setTargetAtTime(0, now, 0.02);
      this.fxModDryGain.gain.setTargetAtTime(0, now, 0.02);
    }

    // Gate any BYPASS fallback slot so powered-off slots don't bleed dry audio to Master
    ([1, 2, 3, 4] as const).forEach((sid) => {
      const byp = this.fxSlotBypassGains[sid];
      if (!byp) return;
      const slot = fxRack.slots[sid];
      const isBypassBridge = this.fxEngineAssignments[sid] === 'BYPASS';
      const allowWet = Boolean(isBypassBridge && slot?.power && licenseActivated);
      byp.gain.setTargetAtTime(allowWet ? 0.65 : 0, now, 0.02);
    });

    // 5. Apply FX5-FX8 Inserts targeted at MAIN L/R (63), BUS_GROUP, or PARALLEL (channel inserts run in updateChannel)
    let hiShelfDb = 0;
    let hiShelfHz = 5200;
    let subShelfDb = 0;
    let subShelfHz = 85;
    let midPeakDb = 0;
    let midPeakHz = 700;
    let masterCompThr = -6;
    let masterCompRatio = 3.0;

    if (licenseActivated) {
      const masterInserts = resolveInsertSlotsForTarget(fxRack, MASTER_CH_ID, X32_PLUGIN_CATALOG);
      for (const { slot: sl } of masterInserts) {
        const p = sl.pluginParams || {};
        const eng = sl.engine.toLowerCase();
        if (eng.includes('exciter')) {
          hiShelfHz = Math.max(1500, Math.min(12000, p.hiTune ?? 4800));
          hiShelfDb += ((p.harmonics ?? 50) / 100) * ((p.zeroFill ?? 45) / 100) * 5.2;
          subShelfHz = Math.max(45, Math.min(180, p.bassTune ?? 85));
          subShelfDb += ((p.bigBottom ?? 50) / 100) * 4.2;
        } else if (eng.includes('sub octaver')) {
          subShelfHz = Math.max(45, Math.min(160, p.xover ?? 95));
          subShelfDb += (((p.sub1 ?? 50) * 0.65 + (p.sub2 ?? 30) * 0.45) / 100) * 5.5;
        } else if (eng.includes('xtec eq5')) {
          midPeakHz = Math.max(200, Math.min(7000, p.midDipHz ?? 700));
          midPeakDb -= (p.midDipAtt ?? 3) * 0.55;
          hiShelfHz = Math.max(1500, Math.min(8000, p.hiPeakHz ?? 3000));
          hiShelfDb += (p.hiPeakGain ?? 4) * 0.45;
          subShelfDb += (p.loPeakGain ?? 3) * 0.35;
        } else if (eng.includes('dual xtec eq1')) {
          subShelfHz = 60;
          subShelfDb += (p.loBoost ?? 4.5) * 0.42;
          midPeakHz = 120;
          midPeakDb -= (p.loAtt ?? 3.0) * 0.38;
          hiShelfHz = 10000;
          hiShelfDb += ((p.hiBoost ?? 5.0) - (p.hiAtt ?? 1.5)) * 0.45;
        } else if (eng.includes('trueq')) {
          subShelfDb += (p.tiltLow ?? 0) * 0.5;
          midPeakDb += (p.lowMid ?? 0) * 0.5;
          hiShelfDb += ((p.air ?? 0) + (p.presence ?? 0)) * 0.35;
        } else if (eng.includes('deesser')) {
          const cutA = p.cutA ?? 6.5;
          const cutB = p.cutB ?? 4.5;
          midPeakHz = Math.max(2500, Math.min(14000, cutB > cutA ? p.freqB ?? 8600 : p.freqA ?? 5800));
          midPeakDb -= Math.max(cutA, cutB) * 0.55;
        } else if (eng.includes('combinator')) {
          masterCompThr = Math.max(-30, Math.min(0, p.threshold ?? -12));
          masterCompRatio = Math.max(1.2, Math.min(12, p.ratio ?? 3.2));
        } else if (eng.includes('fair comp')) {
          masterCompThr = Math.max(-28, Math.min(0, p.threshold ?? -10));
          masterCompRatio = 2.0 + ((p.bias ?? 50) / 100) * 4.5;
        } else if (eng.includes('ultimo comp')) {
          const inPush = ((p.input ?? 14) - 14) * 0.45;
          masterCompThr = Math.max(-32, Math.min(-2, -14 - inPush));
          masterCompRatio = sl.ratio === 'ALL' ? 16 : Number.parseFloat(sl.ratio) || 4;
        } else if (eng.includes('leisure comp')) {
          masterCompThr = Math.max(-28, Math.min(0, -((p.peakRed ?? 42) / 100) * 26));
          masterCompRatio = (p.limitMode ?? 35) > 65 ? 8 : 3.2;
        }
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

  setWinAudioProfile(profile: WinAudioProfile) {
    if (profile === 'WASAPI_44K') {
      this.preferredSampleRate = 44100;
      this.preferredLatencyHint = 'interactive';
    } else if (profile === 'LOW_LATENCY') {
      this.preferredSampleRate = 48000;
      this.preferredLatencyHint = 0.002;
    } else {
      this.preferredSampleRate = 48000;
      this.preferredLatencyHint = 'balanced';
    }
  }

  async resumeAudio(): Promise<AudioContextState | 'uninitialized'> {
    if (!this.ctx) return 'uninitialized';
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // ignore resume error
      }
    }
    return this.ctx.state;
  }

  private hasExternalMainSink(): boolean {
    for (const [devId, sink] of this.outputSinks.entries()) {
      if (sink.bus === 'MAIN_LR' && devId && devId !== 'default') {
        return true;
      }
    }
    return false;
  }

  private syncDefaultOutGain() {
    if (!this.ctx || !this.defaultOutGain) return;
    // Prevent double-output comb filtering ("tiếng nghẹt") when an external MAIN_LR setSinkId output is active
    const shouldMute = this.defaultDestinationMuted || this.hasExternalMainSink();
    this.defaultOutGain.gain.setTargetAtTime(shouldMute ? 0 : 1, this.ctx.currentTime, 0.015);
  }

  setMuteDefaultDestination(muted: boolean) {
    this.defaultDestinationMuted = muted;
    this.syncDefaultOutGain();
  }

  async resetContextForProfileIfIdle(profile: WinAudioProfile): Promise<{ recreated: boolean; sampleRate: number }> {
    this.setWinAudioProfile(profile);
    if (!this.ctx) {
      return { recreated: false, sampleRate: this.preferredSampleRate };
    }
    if (this.isAudioRunning || this.outputSinks.size > 0 || this.isRecordingWav) {
      return { recreated: false, sampleRate: this.ctx.sampleRate };
    }
    try {
      this.fxChorusLfo?.stop();
      this.fxReverbModLfo?.stop();
      this.fxPlateModLfo?.stop();
      this.fxEchoModLfo?.stop();
    } catch {
      // ignore
    }
    try {
      await this.ctx.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.chains.clear();
    this.matrixChains.clear();
    this.mtx1Analyser = null;
    this.masterProQFilters = [];
    this.fxSlotInputGains = { 1: null, 2: null, 3: null, 4: null };
    this.fxSlotBypassGains = { 1: null, 2: null, 3: null, 4: null };
    this.fxSlotInputAnalysers = { 1: null, 2: null, 3: null, 4: null };
    this.fxRouteSignature = '';
    this.masterWorklet = null;
    this.masterWorkletActive = false;
    this.masterLimiterGrDb = 0;
    this.defaultOutGain = null;
    return { recreated: true, sampleRate: this.preferredSampleRate };
  }

  getChannelSignalDb(chId: number): number {
    const chain = this.chains.get(chId);
    if (!chain || !this.ctx || !this.isAudioRunning) return -96;
    chain.preAnalyser.getFloatTimeDomainData(chain.preTimeData);
    return computeWaveformPeakRms(chain.preTimeData).rmsDb;
  }

  getAudioTelemetry() {
    const baseMs = this.ctx && typeof this.ctx.baseLatency === 'number' ? this.ctx.baseLatency * 1000 : 10.6;
    const outMs =
      this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
        ? ((this.ctx as AudioContext & { outputLatency?: number }).outputLatency || 0) * 1000
        : 0;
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
    return {
      sampleRate: this.ctx ? this.ctx.sampleRate : this.preferredSampleRate,
      baseLatencyMs: Number((baseMs + outMs).toFixed(1)),
      state: this.ctx ? this.ctx.state : 'uninitialized',
      activeInputCount: this.micStreams.size,
      activeOutputCount: this.outputSinks.size,
      workletActive: this.masterWorkletActive,
      setSinkIdSupported,
      midiSupported,
      defaultOutputMuted: this.defaultDestinationMuted,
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
  ): { routedChannels: number[]; channelCount: number; sampleRate: number; latencyMs: number } {
    if (!this.ctx) {
      return { routedChannels: [], channelCount: 1, sampleRate: this.preferredSampleRate, latencyMs: 10 };
    }
    const track = stream.getAudioTracks()[0];
    const settings = track?.getSettings ? track.getSettings() : {};
    const detectedCh = Math.max(1, Math.min(32, Number(settings.channelCount) || 2));
    const sampleRate = Number(settings.sampleRate) || this.ctx.sampleRate || 48000;
    const latencyMs =
      typeof (settings as MediaTrackSettings & { latency?: number }).latency === 'number'
        ? Math.round(((settings as MediaTrackSettings & { latency?: number }).latency || 0.01) * 1000)
        : 10;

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
      return { routedChannels: [], channelCount: detectedCh, sampleRate, latencyMs };
    }

    const source = this.ctx.createMediaStreamSource(stream);
    const gains: GainNode[] = [];
    let splitter: ChannelSplitterNode | null = null;

    if (routedChannels.length === 1) {
      const chId = routedChannels[0];
      const chain = this.chains.get(chId)!;
      const tapGain = this.ctx.createGain();
      tapGain.gain.value = 1;
      source.connect(tapGain);
      tapGain.connect(chain.inputGain);
      gains.push(tapGain);
      this.micStreams.set(chId, { stream, node: tapGain, deviceId: opts.deviceId });
    } else {
      const splitterCount = Math.max(2, detectedCh);
      splitter = this.ctx.createChannelSplitter(splitterCount);
      source.connect(splitter);
      this.usbAudioSplitter = splitter;
      routedChannels.forEach((chId, idx) => {
        const chain = this.chains.get(chId);
        if (!chain) return;
        const tapGain = this.ctx.createGain();
        tapGain.gain.value = 1;
        splitter!.connect(tapGain, idx);
        tapGain.connect(chain.inputGain);
        gains.push(tapGain);
        this.micStreams.set(chId, { stream, node: tapGain, deviceId: opts.deviceId });
      });
    }

    if (track && opts.onEnded) {
      const cb = opts.onEnded;
      track.onended = () => {
        this.stopInputDeviceByDeviceId(opts.deviceId);
        cb(opts.deviceId, opts.label);
      };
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
    });

    return { routedChannels, channelCount: detectedCh, sampleRate, latencyMs };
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

    // Default MAIN_LR already plays cleanly through ctx.destination without extra MediaStream latency or comb filtering
    if (bus === 'MAIN_LR' && (!deviceId || deviceId === 'default')) {
      this.syncDefaultOutGain();
      return { ok: true, sinkSupported: true };
    }

    const dest = this.ctx.createMediaStreamDestination();
    const gainNode = this.ctx.createGain();
    gainNode.gain.value = bus === 'MAIN_LR' ? 1.0 : 0.92;
    sourceNode.connect(gainNode);
    gainNode.connect(dest);

    const audioEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
      preservesPitch?: boolean;
    };
    audioEl.srcObject = dest.stream;
    audioEl.autoplay = true;
    audioEl.volume = 1.0;
    try {
      audioEl.preservesPitch = false;
    } catch {
      // ignore
    }
    let sinkSupported = false;
    let error: string | undefined;
    if (typeof audioEl.setSinkId === 'function' && deviceId && deviceId !== 'default') {
      try {
        await audioEl.setSinkId(deviceId);
        sinkSupported = true;
      } catch (err) {
        sinkSupported = false;
        error = err instanceof Error ? err.message : 'Trình duyệt chặn setSinkId cho thiết bị này';
      }
    } else if (deviceId === 'default' || !deviceId) {
      sinkSupported = true;
    } else {
      error = 'Trình duyệt hiện tại chưa hỗ trợ xuất đa cổng setSinkId';
    }

    // CRITICAL: Never play a duplicate delayed <audio> MAIN_LR stream on top of ctx.destination if setSinkId failed
    if (bus === 'MAIN_LR' && !sinkSupported) {
      try {
        sourceNode.disconnect(gainNode);
        gainNode.disconnect();
        audioEl.srcObject = null;
      } catch {
        // ignore
      }
      this.syncDefaultOutGain();
      return { ok: true, sinkSupported: false, error };
    }

    try {
      await audioEl.play();
    } catch (err) {
      if (!error) error = err instanceof Error ? err.message : 'Autoplay bị chặn';
    }
    this.outputSinks.set(deviceId, { bus, dest, audioEl, gainNode });
    this.syncDefaultOutGain();
    return { ok: true, sinkSupported, error };
  }

  async playOutputTestChime(deviceId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.ctx) return { ok: false, error: 'AudioContext chưa sẵn sàng' };
    await this.resumeAudio();
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const existing = this.outputSinks.get(deviceId);
    if (existing) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(783.99, now + 0.14);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
      osc.connect(g);
      g.connect(existing.dest);
      osc.start(now);
      osc.stop(now + 0.38);
      return { ok: true };
    }

    const tempDest = ctx.createMediaStreamDestination();
    const audioEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    audioEl.srcObject = tempDest.stream;
    audioEl.autoplay = true;
    if (typeof audioEl.setSinkId === 'function' && deviceId && deviceId !== 'default') {
      try {
        await audioEl.setSinkId(deviceId);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Không thể chuyển loa đầu ra' };
      }
    }
    try {
      await audioEl.play();
    } catch {
      // continue playing chime
    }
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(783.99, now + 0.14);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    osc.connect(g);
    g.connect(tempDest);
    osc.start(now);
    osc.stop(now + 0.38);
    setTimeout(() => {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
      } catch {
        // ignore
      }
    }, 550);
    return { ok: true };
  }

  stopOutputSink(deviceId: string) {
    const existing = this.outputSinks.get(deviceId);
    if (!existing) return;
    try {
      existing.audioEl.pause();
      existing.audioEl.srcObject = null;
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
    this.syncDefaultOutGain();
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

  processRealtimeDynamics(
    channels: MixerChannel[],
    nowMs: number,
    opts?: { autoDucking?: boolean; duckDepthDb?: number },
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
    const gateClosedMap = new Map<number, boolean>();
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
        });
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

    let vocalEnergyActive = false;
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (ch.kind !== 'input') continue;
      const d = this.chains.get(ch.id);
      if (!d) continue;

      const isPotentialVocal =
        autoDuckEnabled &&
        !ch.mute &&
        !isMusicDuckTargetChannel(ch) &&
        (ch.id <= 10 || ch.id === 13 || ch.inputSource === 'MIC' || /VOX|MIC|MC|LEAD|BGV/i.test(ch.name));

      let st: { peakDb: number; rmsDb: number } | null = null;
      if (ch.gateOn || isPotentialVocal) {
        d.preAnalyser.getFloatTimeDomainData(d.preTimeData);
        st = computeWaveformPeakRms(d.preTimeData);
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
        d.gateGain.gain.setTargetAtTime(res.closed ? 0.025 : 1.0, now, res.closed ? 0.045 : 0.005);
      }
      gateClosedMap.set(ch.id, res.closed);
    }

    const duckingActive = autoDuckEnabled && vocalEnergyActive;
    const duckLinear = duckingActive ? Math.pow(10, -(opts?.duckDepthDb ?? 10) / 20) : 1.0;
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (ch.kind !== 'input') continue;
      const d = this.chains.get(ch.id);
      if (!d) continue;
      const shouldDuck = duckingActive && isMusicDuckTargetChannel(ch);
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
    if (!this.ctx || !this.masterCompressor || this.isRecordingWav) return false;
    this.recordedLeft = [];
    this.recordedRight = [];
    this.wavProcessor = this.ctx.createScriptProcessor(4096, 2, 2);
    this.wavProcessor.onaudioprocess = (e) => {
      if (!this.isRecordingWav) return;
      this.recordedLeft.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      this.recordedRight.push(new Float32Array(e.inputBuffer.getChannelData(1)));
    };
    this.masterCompressor.connect(this.wavProcessor);
    this.wavProcessor.connect(this.ctx.destination);
    this.isRecordingWav = true;
    return true;
  }

  stopAndExportWav(): Blob | null {
    if (!this.isRecordingWav) return null;
    this.isRecordingWav = false;
    try {
      if (this.masterCompressor && this.wavProcessor) {
        this.masterCompressor.disconnect(this.wavProcessor);
      }
      this.wavProcessor?.disconnect();
    } catch {
      // ignore
    }
    this.wavProcessor = null;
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
