export const MASTER_DSP_WORKLET_NAME = 'htnprox-master-dsp';

export const MASTER_DSP_WORKLET_CODE = `
class HTNProXMasterDspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'limiterOn', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiterCeilingDb', defaultValue: -0.5, minValue: -12, maxValue: 0, automationRate: 'k-rate' },
      { name: 'stereoWidth', defaultValue: 1, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'monoizer', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'trIntensity', defaultValue: 0, minValue: 0, maxValue: 100, automationRate: 'k-rate' },
      { name: 'trAtk', defaultValue: 0, minValue: -100, maxValue: 100, automationRate: 'k-rate' },
      { name: 'trSustain', defaultValue: 0, minValue: -100, maxValue: 100, automationRate: 'k-rate' },
      { name: 'clipperOn', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'clipThrDb', defaultValue: -1.5, minValue: -24, maxValue: 0, automationRate: 'k-rate' },
      { name: 'clipMode', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.fastEnv = 0;
    this.slowEnv = 0;
    this.limGain = 1;
    this.minLimGain = 1;
    this.dcInPrevL = 0;
    this.dcInPrevR = 0;
    this.dcOutPrevL = 0;
    this.dcOutPrevR = 0;
    this.telemetrySamples = 0;
    this.lastSentGrDb = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    if (!input || input.length === 0) {
      for (let ch = 0; ch < output.length; ch++) output[ch].fill(0);
      return true;
    }

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : input[0];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : output[0];
    const len = outL.length;

    const limiterOn = parameters.limiterOn[0] >= 0.5;
    const ceilingLin = Math.pow(10, parameters.limiterCeilingDb[0] / 20);
    const monoizer = parameters.monoizer[0] >= 0.5;
    const width = monoizer ? 0 : parameters.stereoWidth[0];
    const hasWidth = monoizer || Math.abs(width - 1) > 0.001;
    const trScale = parameters.trIntensity[0] / 100;
    const hasTr = trScale > 0.01;
    const trAtkAmt = (parameters.trAtk[0] / 100) * trScale;
    const trSusAmt = (parameters.trSustain[0] / 100) * trScale;
    const clipperOn = parameters.clipperOn[0] >= 0.5;
    const clipThr = Math.pow(10, parameters.clipThrDb[0] / 20);
    const hasClip = clipperOn && clipThr > 0.01;
    const clipMode = Math.round(parameters.clipMode[0]);

    const fastTanh = (x) => {
      if (x >= 3) return 1;
      if (x <= -3) return -1;
      const x2 = x * x;
      return (x * (27 + x2)) / (27 + 9 * x2);
    };

    const sr = typeof sampleRate === 'number' && sampleRate > 8000 ? sampleRate : 44100;
    const fastAtkCoef = hasTr ? 1 - Math.exp(-1 / (0.0025 * sr)) : 0;
    const slowRelCoef = hasTr ? 1 - Math.exp(-1 / (0.045 * sr)) : 0;
    const limFastAtkCoef = limiterOn ? 1 - Math.exp(-1 / (0.0002 * sr)) : 0;
    const limSoftAtkCoef = limiterOn ? 1 - Math.exp(-1 / (0.0008 * sr)) : 0;
    const limNormRelCoef = limiterOn ? 1 - Math.exp(-1 / (0.055 * sr)) : 0;
    const limDeepRelCoef = limiterOn ? 1 - Math.exp(-1 / (0.14 * sr)) : 0;
    // Sample-rate-scaled DC blocker pole (~6 Hz cutoff at both 44.1 kHz and 48 kHz)
    const dcR = Math.exp((-2 * Math.PI * 6.0) / sr);
    const invClipThr = hasClip ? 1 / clipThr : 1;
    const telemetryInterval = Math.max(1024, Math.round(sr * 0.04));

    let dcInL = this.dcInPrevL;
    let dcInR = this.dcInPrevR;
    let dcOutL = this.dcOutPrevL;
    let dcOutR = this.dcOutPrevR;
    let fastEnv = this.fastEnv;
    let slowEnv = this.slowEnv;
    let limGain = this.limGain;
    let minLimGain = this.minLimGain;

    for (let i = 0; i < len; i++) {
      let l = inL[i];
      let r = inR[i];
      if (!Number.isFinite(l)) l = 0;
      if (!Number.isFinite(r)) r = 0;

      // M/S Stereo Width & Monoizer (skipped in unity stereo mode to reduce CPU load)
      if (hasWidth) {
        const mid = 0.5 * (l + r);
        const side = 0.5 * (l - r) * width;
        l = mid + side;
        r = mid - side;
      }

      // Transient Shaper (sample-rate-aware fast vs slow envelope differential)
      if (hasTr) {
        const absMax = Math.max(Math.abs(l), Math.abs(r));
        fastEnv += (absMax - fastEnv) * fastAtkCoef;
        slowEnv += (absMax - slowEnv) * slowRelCoef;
        const diff = fastEnv - slowEnv;
        const atkMod = diff > 0 ? 1 + Math.min(0.45, Math.max(-0.35, diff * 3.5 * trAtkAmt)) : 1;
        const susMod = diff <= 0 && slowEnv > 0.004 ? 1 + Math.min(0.35, Math.max(-0.35, trSusAmt * 0.35)) : 1;
        const trGain = Math.max(0.55, Math.min(1.55, atkMod * susMod));
        l *= trGain;
        r *= trGain;
      }

      // Studio Clipper (0: Smooth, 1: Hard Brickwall, 2: Tape) using fast continuous Padé tanh
      if (hasClip) {
        if (clipMode === 1) {
          l = l > clipThr ? clipThr : l < -clipThr ? -clipThr : l;
          r = r > clipThr ? clipThr : r < -clipThr ? -clipThr : r;
        } else if (clipMode === 2) {
          l = clipThr * fastTanh(l * invClipThr * 1.12);
          r = clipThr * fastTanh(r * invClipThr * 1.12);
        } else {
          l = clipThr * fastTanh(l * invClipThr);
          r = clipThr * fastTanh(r * invClipThr);
        }
      }

      // 1st-Order DC Blocker (removes USB interface DC offset & asymmetric clip bias)
      const nextDcL = l - dcInL + dcR * dcOutL;
      dcInL = l;
      dcOutL = Math.abs(nextDcL) < 1e-18 ? 0 : nextDcL;
      l = dcOutL;

      const nextDcR = r - dcInR + dcR * dcOutR;
      dcInR = r;
      dcOutR = Math.abs(nextDcR) < 1e-18 ? 0 : nextDcR;
      r = dcOutR;

      // Safety pre-clamp protects speakers/limiter from rare USB hot-plug spikes
      if (l > 4) l = 4;
      else if (l < -4) l = -4;
      if (r > 4) r = 4;
      else if (r < -4) r = -4;

      // True-Peak Zero-Clip Limiter: smooth envelope + instantaneous ceiling catch (prevents vỡ tiếng & nghẹt tiếng)
      if (limiterOn) {
        const peak = Math.max(Math.abs(l), Math.abs(r));
        const targetGain = peak > ceilingLin ? ceilingLin / (peak + 1e-9) : 1.0;
        const attackCoef = peak > ceilingLin * 1.08 ? limFastAtkCoef : limSoftAtkCoef;
        const releaseCoef = limGain < 0.8 ? limDeepRelCoef : limNormRelCoef;
        const coef = targetGain < limGain ? attackCoef : releaseCoef;
        limGain += (targetGain - limGain) * coef;
        // Instantaneous safety catch guarantees sudden plosives/spikes never overshoot ceilingLin
        if (peak * limGain > ceilingLin) {
          limGain = ceilingLin / (peak + 1e-9);
        }
        if (limGain > 0.9999 && targetGain >= 1.0) limGain = 1.0;
        if (limGain < minLimGain) minLimGain = limGain;
        l *= limGain;
        r *= limGain;
      } else {
        limGain = 1.0;
      }

      // Final hard brickwall clamp guards DAC against any floating-point rounding overshoot
      if (l > 0.999) l = 0.999;
      else if (l < -0.999) l = -0.999;
      if (r > 0.999) r = 0.999;
      else if (r < -0.999) r = -0.999;

      outL[i] = Number.isFinite(l) ? l : 0;
      if (outR !== outL) outR[i] = Number.isFinite(r) ? r : 0;
    }

    // Flush tiny denormals to 0 so 44.1 kHz audio thread never stalls on subnormals
    this.dcInPrevL = Math.abs(dcInL) < 1e-18 ? 0 : dcInL;
    this.dcInPrevR = Math.abs(dcInR) < 1e-18 ? 0 : dcInR;
    this.dcOutPrevL = Math.abs(dcOutL) < 1e-18 ? 0 : dcOutL;
    this.dcOutPrevR = Math.abs(dcOutR) < 1e-18 ? 0 : dcOutR;
    this.fastEnv = fastEnv < 1e-18 ? 0 : fastEnv;
    this.slowEnv = slowEnv < 1e-18 ? 0 : slowEnv;
    this.limGain = Number.isFinite(limGain) ? limGain : 1;
    this.minLimGain = Number.isFinite(minLimGain) ? minLimGain : 1;

    this.telemetrySamples += len;
    if (this.telemetrySamples >= telemetryInterval) {
      const grDb =
        limiterOn && this.minLimGain < 0.9999
          ? Math.max(-24, 20 * Math.log10(Math.max(1e-4, this.minLimGain)))
          : 0;
      if (Math.abs(grDb - this.lastSentGrDb) > 0.08 || (grDb === 0 && this.lastSentGrDb !== 0)) {
        this.lastSentGrDb = grDb;
        this.port.postMessage({ type: 'telemetry', limGrDb: Number(grDb.toFixed(2)) });
      }
      this.telemetrySamples = 0;
      this.minLimGain = 1;
    }

    return true;
  }
}
registerProcessor('${MASTER_DSP_WORKLET_NAME}', HTNProXMasterDspProcessor);
`;
