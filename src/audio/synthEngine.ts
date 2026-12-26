import { SampleRateOption, SfxParams, SfxVariant, WaveformType } from './types';
import {
  LimiterReport,
  applyBrickwallLimiter,
  applyPs2Bitcrusher,
  createSeededRandom,
  dbToLinear,
  encodeWavFromSamples,
  extractChannelsFromAudioBuffer,
  generateImpulseResponseSamples,
  linearToDb,
} from './wavEncoder';

let sharedAudioContext: AudioContext | null = null;
let sharedAnalyser: AnalyserNode | null = null;
let sharedLimiter: DynamicsCompressorNode | null = null;

export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioContext) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume();
  }
  if (!sharedAnalyser || !sharedLimiter) {
    // Master -1.0 dBFS live brickwall safety limiter
    sharedLimiter = sharedAudioContext.createDynamicsCompressor();
    sharedLimiter.threshold.setValueAtTime(-1.0, sharedAudioContext.currentTime);
    sharedLimiter.knee.setValueAtTime(0, sharedAudioContext.currentTime);
    sharedLimiter.ratio.setValueAtTime(20, sharedAudioContext.currentTime);
    sharedLimiter.attack.setValueAtTime(0.001, sharedAudioContext.currentTime);
    sharedLimiter.release.setValueAtTime(0.05, sharedAudioContext.currentTime);

    sharedAnalyser = sharedAudioContext.createAnalyser();
    sharedAnalyser.fftSize = 1024;
    sharedAnalyser.smoothingTimeConstant = 0.78;

    sharedLimiter.connect(sharedAnalyser);
    sharedAnalyser.connect(sharedAudioContext.destination);
  }
  return sharedAudioContext;
}

export function getSharedMasterInput(): AudioNode {
  const ctx = getSharedAudioContext();
  return sharedLimiter ?? ctx.destination;
}

export function getSharedAnalyser(): AnalyserNode | null {
  return sharedAnalyser;
}

export function applyVariantToSfxParams(params: SfxParams, variant: SfxVariant): SfxParams {
  return {
    ...params,
    frequency: Math.max(25, Math.min(4000, params.frequency * variant.pitchFactor)),
    endFrequency: Math.max(20, Math.min(4000, params.endFrequency * variant.pitchFactor)),
    subFreq: Math.max(30, Math.min(260, params.subFreq * variant.pitchFactor)),
    filterCutoff: Math.max(120, Math.min(14000, params.filterCutoff * variant.cutoffFactor)),
    decay: Math.max(0.03, Math.min(2.4, params.decay * variant.decayFactor)),
  };
}

function createNoiseBuffer(
  ctx: BaseAudioContext,
  durationSeconds: number,
  seed = 4242
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = createSeededRandom(seed);
  for (let i = 0; i < length; i++) {
    data[i] = rand() * 2 - 1;
  }
  return buffer;
}

export function createImpulseResponseBuffer(
  ctx: BaseAudioContext,
  durationSeconds: number,
  decayCurve: number,
  seed = 1337
): AudioBuffer {
  const [left, right] = generateImpulseResponseSamples(
    durationSeconds,
    decayCurve,
    ctx.sampleRate,
    seed
  );
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}

function createBitcrusherWaveShaper(ctx: BaseAudioContext, bitDepth: number): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  const samples = 4096;
  const curve = new Float32Array(samples);
  const levels = Math.pow(2, Math.max(4, Math.min(16, Math.round(bitDepth))) - 1);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.round(x * levels) / levels;
  }
  shaper.curve = curve;
  shaper.oversample = 'none';
  return shaper;
}

export function computeSfxTotalDuration(params: SfxParams): number {
  const core = Math.max(0.03, params.attack + params.decay);
  const reverbTail = params.reverb > 0.01 ? params.reverbDecay * (0.45 + params.reverb * 0.55) : 0;
  const delayTail =
    params.delayTime > 0.01 && params.delayFeedback > 0.02
      ? params.delayTime * (1.8 + params.delayFeedback * 3)
      : 0;
  return Number((core + Math.max(reverbTail, delayTail) + 0.04).toFixed(3));
}

export function scheduleSfxOnContext(
  ctx: BaseAudioContext,
  destination: AudioNode,
  params: SfxParams,
  startTime: number,
  noiseSeed = 4242
): number {
  const attack = Math.max(0.001, params.attack);
  const decay = Math.max(0.025, params.decay);
  const coreEnd = startTime + attack + decay;
  const masterLevel = Math.max(0.02, dbToLinear(params.volumeDb));

  // Filter + envelope stage
  const filter = ctx.createBiquadFilter();
  filter.type = params.filterType;
  filter.frequency.setValueAtTime(Math.max(80, Math.min(18000, params.filterCutoff)), startTime);
  filter.Q.setValueAtTime(Math.max(0.5, Math.min(14, params.filterQ)), startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0.0001, startTime);
  envGain.gain.linearRampToValueAtTime(masterLevel, startTime + attack);
  envGain.gain.exponentialRampToValueAtTime(0.0001, coreEnd);

  // Layer 1: Primary Oscillator
  const toneMix = params.waveform === 'noise' ? 0 : Math.max(0, 1 - params.noiseMix * 0.55);
  if (toneMix > 0.01) {
    const osc = ctx.createOscillator();
    osc.type = params.waveform === 'noise' ? 'sine' : params.waveform;
    const startF = Math.max(20, params.frequency);
    const endF = Math.max(20, params.endFrequency);
    osc.frequency.setValueAtTime(startF, startTime);
    if (Math.abs(endF - startF) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(endF, coreEnd);
    }
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(toneMix * 0.72, startTime);
    osc.connect(oscGain);
    oscGain.connect(filter);
    osc.start(startTime);
    osc.stop(coreEnd + 0.02);
  }

  // Layer 2: Sub / Punch Body Oscillator
  if (params.subMix > 0.01) {
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    const subStart = Math.max(30, params.subFreq);
    const subEnd = Math.max(24, subStart * 0.45);
    subOsc.frequency.setValueAtTime(subStart, startTime);
    subOsc.frequency.exponentialRampToValueAtTime(subEnd, Math.min(coreEnd, startTime + 0.28));

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(params.subMix * 0.85, startTime);
    subGain.gain.exponentialRampToValueAtTime(0.001, coreEnd);

    subOsc.connect(subGain);
    subGain.connect(envGain); // Bypass highpass filter so sub-punch remains physical
    subOsc.start(startTime);
    subOsc.stop(coreEnd + 0.02);
  }

  // Layer 3: Filtered Noise Burst
  const effectiveNoiseMix = params.waveform === 'noise' ? 1 : Math.max(0, params.noiseMix);
  if (effectiveNoiseMix > 0.01) {
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createNoiseBuffer(ctx, attack + decay + 0.05, noiseSeed);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(effectiveNoiseMix * 0.78, startTime);
    noiseSrc.connect(noiseGain);
    noiseGain.connect(filter);
    noiseSrc.start(startTime);
    noiseSrc.stop(coreEnd + 0.02);
  }

  // Layer 4: Transient Shaper (sharp micro-click attack for combat impacts & mechanical clicks)
  if (params.transientPunch > 0.02) {
    const snapDur = 0.014;
    const snapNoise = ctx.createBufferSource();
    snapNoise.buffer = createNoiseBuffer(ctx, snapDur + 0.01, noiseSeed + 99);
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.setValueAtTime(Math.min(7500, Math.max(1200, params.filterCutoff * 1.4)), startTime);
    snapFilter.Q.setValueAtTime(1.2, startTime);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(params.transientPunch * masterLevel * 0.9, startTime);
    snapGain.gain.exponentialRampToValueAtTime(0.0005, startTime + snapDur);

    snapNoise.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(envGain);
    snapNoise.start(startTime);
    snapNoise.stop(startTime + snapDur + 0.005);
  }

  filter.connect(envGain);

  // Optional PS2 Grit / Bitcrusher live stage
  let postBus: AudioNode = envGain;
  if (params.ps2GritEnabled) {
    const shaper = createBitcrusherWaveShaper(ctx, params.bitDepth);
    const gritLp = ctx.createBiquadFilter();
    gritLp.type = 'lowpass';
    const reducedNyquist = Math.max(2400, (ctx.sampleRate / 2) / Math.max(1, params.sampleRateReduction * 0.7));
    gritLp.frequency.setValueAtTime(Math.min(12000, reducedNyquist), startTime);
    postBus.connect(shaper);
    shaper.connect(gritLp);
    postBus = gritLp;
  }

  // Dry bus
  const dryGain = ctx.createGain();
  dryGain.gain.setValueAtTime(1 - params.reverb * 0.35, startTime);
  postBus.connect(dryGain);
  dryGain.connect(destination);

  // Algorithmic Reverb
  if (params.reverb > 0.01) {
    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponseBuffer(
      ctx,
      Math.max(0.15, params.reverbDecay),
      1.7,
      1337 + (noiseSeed % 500)
    );
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(params.reverb * 0.78, startTime);
    postBus.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(destination);
  }

  // Slapback / Industrial Delay
  if (params.delayTime > 0.01 && params.delayFeedback > 0.02) {
    const delayNode = ctx.createDelay(0.6);
    delayNode.delayTime.setValueAtTime(Math.min(0.5, params.delayTime), startTime);
    const fbGain = ctx.createGain();
    fbGain.gain.setValueAtTime(Math.min(0.68, params.delayFeedback), startTime);
    const delayWet = ctx.createGain();
    delayWet.gain.setValueAtTime(0.38, startTime);

    postBus.connect(delayNode);
    delayNode.connect(fbGain);
    fbGain.connect(delayNode);
    delayNode.connect(delayWet);
    delayWet.connect(destination);
  }

  return computeSfxTotalDuration(params);
}

export function playSfxLive(params: SfxParams, variant?: SfxVariant): number {
  const ctx = getSharedAudioContext();
  const target = getSharedMasterInput();
  const effective = variant ? applyVariantToSfxParams(params, variant) : params;
  return scheduleSfxOnContext(
    ctx,
    target,
    effective,
    ctx.currentTime + 0.005,
    variant ? variant.noiseSeed : 4242
  );
}

export interface RenderedWavResult {
  wavBuffer: ArrayBuffer;
  blob: Blob;
  channels: 1 | 2;
  sampleRate: SampleRateOption;
  limiterReport: LimiterReport;
}

/**
 * Offline Web Audio API renderer for Godot 4.8 .WAV export:
 * - Respects selectable 44.1 kHz / 48 kHz sample rate
 * - Forces Mono when is3dSpatial === true, Stereo otherwise
 * - Applies true discrete PS2 bitcrusher + mandatory -1.0 dBFS brickwall limiter
 */
export async function renderSfxToWav(
  params: SfxParams,
  sampleRate: SampleRateOption = 48000,
  variant?: SfxVariant
): Promise<RenderedWavResult> {
  const effective = variant ? applyVariantToSfxParams(params, variant) : params;
  const totalDuration = computeSfxTotalDuration(effective);
  const frameCount = Math.ceil(totalDuration * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, frameCount, sampleRate);

  scheduleSfxOnContext(
    offlineCtx,
    offlineCtx.destination,
    effective,
    0.005,
    variant ? variant.noiseSeed : 4242
  );

  const rendered = await offlineCtx.startRendering();
  const channels = extractChannelsFromAudioBuffer(rendered, effective.is3dSpatial);

  if (effective.ps2GritEnabled) {
    applyPs2Bitcrusher(channels, effective.bitDepth, effective.sampleRateReduction);
  }

  const limiterReport = applyBrickwallLimiter(channels);
  const wavBuffer = encodeWavFromSamples(channels, sampleRate);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });

  return {
    wavBuffer,
    blob,
    channels: effective.is3dSpatial ? 1 : 2,
    sampleRate,
    limiterReport,
  };
}

function sampleOscillator(waveform: WaveformType, phase: number): number {
  const wrapped = phase - Math.floor(phase);
  switch (waveform) {
    case 'sine':
      return Math.sin(wrapped * Math.PI * 2);
    case 'square':
      return wrapped < 0.5 ? 0.85 : -0.85;
    case 'sawtooth':
      return 2 * wrapped - 1;
    case 'triangle':
      return 1 - 4 * Math.abs(Math.round(wrapped - 0.25) - (wrapped - 0.25));
    case 'noise':
      return 0;
  }
}

/**
 * Deterministic waveform + spectrum previewer for instant oscilloscope/FFT UI feedback & Node tests.
 */
export function computeSfxWaveformPreview(
  params: SfxParams,
  pointCount = 320
): {
  samples: number[];
  envelope: number[];
  spectrum: number[];
  duration: number;
  peakLinear: number;
  peakDbfs: number;
  limiterActive: boolean;
} {
  const duration = computeSfxTotalDuration(params);
  const attack = Math.max(0.001, params.attack);
  const decay = Math.max(0.025, params.decay);
  const coreDuration = attack + decay;
  const volLin = dbToLinear(params.volumeDb);
  const rand = createSeededRandom(9001);

  const samples: number[] = new Array(pointCount);
  const envelope: number[] = new Array(pointCount);

  let phase = 0;
  let subPhase = 0;
  let prevSample = 0;
  let peakLinear = 0;
  const dt = duration / pointCount;
  const rc = 1 / (2 * Math.PI * Math.max(120, Math.min(9000, params.filterCutoff)));
  const alpha = Math.min(1, (dt / (rc + dt)) * 6);
  const bitLevels = params.ps2GritEnabled ? Math.pow(2, Math.max(4, params.bitDepth - 1)) : 0;
  let held = 0;

  for (let i = 0; i < pointCount; i++) {
    const t = i * dt;
    let env = 0;
    if (t <= attack) {
      env = (t / attack) * volLin;
    } else if (t <= coreDuration) {
      const decayProgress = (t - attack) / decay;
      env = volLin * Math.pow(0.0015, decayProgress);
    } else if (params.reverb > 0.01) {
      const tailDuration = Math.max(0.05, duration - coreDuration);
      const tailProgress = Math.min(1, (t - coreDuration) / tailDuration);
      env = volLin * params.reverb * 0.28 * Math.pow(1 - tailProgress, 2.2);
    }

    const freqRatio = Math.min(1, t / coreDuration);
    const startF = Math.max(20, params.frequency);
    const endF = Math.max(20, params.endFrequency);
    const freq = startF * Math.pow(endF / startF, freqRatio);
    phase += Math.min(freq, 280) * 0.36 * dt;
    subPhase += Math.min(params.subFreq, 120) * 0.25 * dt;

    const tone =
      params.waveform === 'noise' ? 0 : sampleOscillator(params.waveform, phase);
    const sub = Math.sin(subPhase * Math.PI * 2) * params.subMix * 0.72;
    const noise = (rand() * 2 - 1) * (params.waveform === 'noise' ? 0.9 : params.noiseMix);
    const transient = t < 0.015 ? (rand() * 2 - 1) * params.transientPunch * 0.85 : 0;

    let raw = (tone * (1 - params.noiseMix * 0.5) + sub + noise + transient) * env;
    let filtered = prevSample + alpha * (raw - prevSample);
    prevSample = filtered;

    if (params.ps2GritEnabled && bitLevels > 0) {
      if (i % Math.max(1, Math.round(params.sampleRateReduction / 2)) === 0) {
        held = Math.round(filtered * bitLevels) / bitLevels;
      }
      filtered = held;
    }

    // Track pre-limiter peak then show brickwall -1.0 dBFS ceiling
    peakLinear = Math.max(peakLinear, Math.abs(filtered));
    const limited = Math.max(-0.89125, Math.min(0.89125, filtered));
    samples[i] = limited;
    envelope[i] = Math.min(0.95, env);
  }

  // Compute 48-bin synthetic DFT spectrum magnitude for static spectrum view
  const binCount = 48;
  const spectrum: number[] = new Array(binCount).fill(0);
  const windowSize = Math.min(128, pointCount);
  for (let k = 0; k < binCount; k++) {
    let re = 0;
    let im = 0;
    const freqBin = k + 1;
    for (let n = 0; n < windowSize; n++) {
      const angle = (2 * Math.PI * freqBin * n) / windowSize;
      re += samples[n] * Math.cos(angle);
      im -= samples[n] * Math.sin(angle);
    }
    const mag = Math.sqrt(re * re + im * im) / (windowSize * 0.35);
    spectrum[k] = Math.min(1, mag);
  }

  const limiterActive = peakLinear > 0.89125;
  const effectivePeak = Math.min(0.89125, peakLinear);

  return {
    samples,
    envelope,
    spectrum,
    duration,
    peakLinear: effectivePeak,
    peakDbfs: Number(linearToDb(effectivePeak).toFixed(1)),
    limiterActive,
  };
}
