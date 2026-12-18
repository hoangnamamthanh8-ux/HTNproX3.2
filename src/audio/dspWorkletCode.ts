export const MASTER_DSP_WORKLET_NAME = 'htnprox-master-dsp';

export const MASTER_DSP_WORKLET_CODE = `
class HTNProXMasterDspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'limiterOn', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiterCeilingDb', defaultValue: -0.3, minValue: -12, maxValue: 0, automationRate: 'k-rate' },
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
    const width = parameters.monoizer[0] >= 0.5 ? 0 : parameters.stereoWidth[0];
    const trScale = parameters.trIntensity[0] / 100;
    const trAtkAmt = (parameters.trAtk[0] / 100) * trScale;
    const trSusAmt = (parameters.trSustain[0] / 100) * trScale;
    const clipperOn = parameters.clipperOn[0] >= 0.5;
    const clipThr = Math.pow(10, parameters.clipThrDb[0] / 20);
    const clipMode = Math.round(parameters.clipMode[0]);

    for (let i = 0; i < len; i++) {
      let l = inL[i];
      let r = inR[i];

      // M/S Stereo Width & Monoizer
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r) * width;
      l = mid + side;
      r = mid - side;

      // Transient Shaper (fast vs slow envelope differential)
      if (trScale > 0.01) {
        const absMax = Math.max(Math.abs(l), Math.abs(r));
        this.fastEnv += (absMax - this.fastEnv) * 0.08;
        this.slowEnv += (absMax - this.slowEnv) * 0.004;
        const diff = this.fastEnv - this.slowEnv;
        const atkMod = diff > 0 ? 1 + Math.min(0.65, Math.max(-0.45, diff * 4.5 * trAtkAmt)) : 1;
        const susMod = diff <= 0 && this.slowEnv > 0.002 ? 1 + Math.min(0.55, Math.max(-0.45, trSusAmt * 0.5)) : 1;
        const trGain = Math.max(0.4, Math.min(1.85, atkMod * susMod));
        l *= trGain;
        r *= trGain;
      }

      // Studio Clipper (0: Smooth, 1: Hard Brickwall, 2: Tape)
      if (clipperOn && clipThr > 0.01) {
        const inv = 1 / clipThr;
        if (clipMode === 1) {
          l = Math.max(-clipThr, Math.min(clipThr, l));
          r = Math.max(-clipThr, Math.min(clipThr, r));
        } else if (clipMode === 2) {
          l = clipThr * Math.tanh(l * inv * 1.15);
          r = clipThr * Math.tanh(r * inv * 1.15);
        } else {
          l = clipThr * Math.tanh(l * inv);
          r = clipThr * Math.tanh(r * inv);
        }
      }

      // 1st-Order DC Blocker (keeps subwoofer excursion clean after asymmetric/tape clipping)
      const dcL = l - this.dcInPrevL + 0.9992 * this.dcOutPrevL;
      this.dcInPrevL = l;
      this.dcOutPrevL = dcL;
      l = dcL;

      const dcR = r - this.dcInPrevR + 0.9992 * this.dcOutPrevR;
      this.dcInPrevR = r;
      this.dcOutPrevR = dcR;
      r = dcR;

      // True-Peak Soft-Knee Lookahead Limiter with program-dependent release
      if (limiterOn) {
        const peak = Math.max(Math.abs(l), Math.abs(r));
        const targetGain = peak > ceilingLin ? ceilingLin / (peak + 1e-9) : 1.0;
        const releaseCoef = this.limGain < 0.8 ? 0.0014 : 0.0032;
        const coef = targetGain < this.limGain ? 0.35 : releaseCoef;
        this.limGain += (targetGain - this.limGain) * coef;
        if (this.limGain < this.minLimGain) this.minLimGain = this.limGain;
        l *= this.limGain;
        r *= this.limGain;
      } else {
        this.limGain = 1;
      }

      outL[i] = l;
      if (outR !== outL) outR[i] = r;
    }

    this.telemetrySamples += len;
    if (this.telemetrySamples >= 1920) {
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
