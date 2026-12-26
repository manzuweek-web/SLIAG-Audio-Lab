import { SfxParams, WaveformType } from './types';
import {
  audioBufferToWavBlob,
  createSeededRandom,
  generateImpulseResponseSamples,
} from './wavEncoder';

let sharedAudioContext: AudioContext | null = null;
let sharedAnalyser: AnalyserNode | null = null;

export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioContext) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume();
  }
  if (!sharedAnalyser) {
    sharedAnalyser = sharedAudioContext.createAnalyser();
    sharedAnalyser.fftSize = 1024;
    sharedAnalyser.smoothingTimeConstant = 0.8;
    sharedAnalyser.connect(sharedAudioContext.destination);
  }
  return sharedAudioContext;
}

export function getSharedAnalyser(): AnalyserNode | null {
  return sharedAnalyser;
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

export function computeSfxTotalDuration(params: SfxParams): number {
  const core = Math.max(0.03, params.attack + params.decay);
  const reverbTail = params.reverb > 0.01 ? params.reverbDecay * (0.45 + params.reverb * 0.55) : 0;
  return Number((core + reverbTail + 0.04).toFixed(3));
}

export function scheduleSfxOnContext(
  ctx: BaseAudioContext,
  destination: AudioNode,
  params: SfxParams,
  startTime: number
): number {
  const attack = Math.max(0.001, params.attack);
  const decay = Math.max(0.02, params.decay);
  const coreEnd = startTime + attack + decay;

  // Master filter & envelope bus
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.max(80, Math.min(20000, params.filterCutoff)), startTime);
  filter.Q.setValueAtTime(1.1, startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0.0001, startTime);
  envGain.gain.linearRampToValueAtTime(Math.max(0.01, params.volume), startTime + attack);
  envGain.gain.exponentialRampToValueAtTime(0.0001, coreEnd);

  const toneMix = params.waveform === 'noise' ? 0 : Math.max(0, 1 - params.noiseMix * 0.65);
  const effectiveNoiseMix = params.waveform === 'noise' ? 1 : Math.max(0, params.noiseMix);

  if (toneMix > 0.01) {
    const osc = ctx.createOscillator();
    osc.type = params.waveform === 'noise' ? 'sine' : params.waveform;
    const startFreq = Math.max(20, params.frequency);
    const endFreq = Math.max(20, params.endFrequency);
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (Math.abs(endFreq - startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, coreEnd);
    }

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(toneMix, startTime);
    osc.connect(oscGain);
    oscGain.connect(filter);

    osc.start(startTime);
    osc.stop(coreEnd + 0.02);
  }

  if (effectiveNoiseMix > 0.01) {
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createNoiseBuffer(ctx, attack + decay + 0.05);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(effectiveNoiseMix, startTime);
    noiseSrc.connect(noiseGain);
    noiseGain.connect(filter);

    noiseSrc.start(startTime);
    noiseSrc.stop(coreEnd + 0.02);
  }

  // Optional low-end punch oscillator when waveform is noise (makes explosions/impacts hit hard)
  if (params.waveform === 'noise' && params.frequency > 20) {
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(Math.max(25, params.frequency), startTime);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(20, params.endFrequency), coreEnd);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.45, startTime);
    subOsc.connect(subGain);
    subGain.connect(filter);
    subOsc.start(startTime);
    subOsc.stop(coreEnd + 0.02);
  }

  filter.connect(envGain);

  // Dry / Wet Algorithmic Reverb Routing
  const dryGain = ctx.createGain();
  dryGain.gain.setValueAtTime(1 - params.reverb * 0.4, startTime);
  envGain.connect(dryGain);
  dryGain.connect(destination);

  if (params.reverb > 0.01) {
    const convolver = ctx.createConvolver();
    convolver.buffer = createImpulseResponseBuffer(
      ctx,
      Math.max(0.15, params.reverbDecay),
      1.6
    );
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(params.reverb * 0.85, startTime);
    envGain.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(destination);
  }

  return computeSfxTotalDuration(params);
}

export function playSfxLive(params: SfxParams): number {
  const ctx = getSharedAudioContext();
  const target = sharedAnalyser ?? ctx.destination;
  return scheduleSfxOnContext(ctx, target, params, ctx.currentTime + 0.005);
}

export async function renderSfxToWavBlob(
  params: SfxParams,
  sampleRate = 44100
): Promise<Blob> {
  const totalDuration = computeSfxTotalDuration(params);
  const frameCount = Math.ceil(totalDuration * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, frameCount, sampleRate);
  scheduleSfxOnContext(offlineCtx, offlineCtx.destination, params, 0.005);
  const renderedBuffer = await offlineCtx.startRendering();
  return audioBufferToWavBlob(renderedBuffer);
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
 * Pure deterministic waveform preview generator (runs synchronously in Browser & Node tests).
 * Generates normalized amplitude samples and envelope profile for the oscilloscope canvas.
 */
export function computeSfxWaveformPreview(
  params: SfxParams,
  pointCount = 320
): {
  samples: number[];
  envelope: number[];
  duration: number;
  peak: number;
} {
  const duration = computeSfxTotalDuration(params);
  const attack = Math.max(0.001, params.attack);
  const decay = Math.max(0.02, params.decay);
  const coreDuration = attack + decay;
  const rand = createSeededRandom(9001);

  const samples: number[] = new Array(pointCount);
  const envelope: number[] = new Array(pointCount);

  let phase = 0;
  let peak = 0;
  let prevSample = 0;
  const dt = duration / pointCount;
  // Simple single-pole lowpass smoothing coefficient for preview accuracy
  const rc = 1 / (2 * Math.PI * Math.max(120, Math.min(8000, params.filterCutoff)));
  const alpha = Math.min(1, dt / (rc + dt) * 6);

  for (let i = 0; i < pointCount; i++) {
    const t = i * dt;
    let env = 0;
    if (t <= attack) {
      env = (t / attack) * params.volume;
    } else if (t <= coreDuration) {
      const decayProgress = (t - attack) / decay;
      env = params.volume * Math.pow(0.002, decayProgress);
    } else if (params.reverb > 0.01) {
      const tailDuration = Math.max(0.05, duration - coreDuration);
      const tailProgress = Math.min(1, (t - coreDuration) / tailDuration);
      env = params.volume * params.reverb * 0.28 * Math.pow(1 - tailProgress, 2.2);
    }

    const freqRatio = Math.min(1, t / coreDuration);
    const startF = Math.max(20, params.frequency);
    const endF = Math.max(20, params.endFrequency);
    // Compress visual frequency slightly so high frequencies remain readable as clean waves
    const freq = startF * Math.pow(endF / startF, freqRatio);
    const visualFreq = Math.min(freq, 260) * 0.38;
    phase += visualFreq * dt;

    const tone = params.waveform === 'noise'
      ? Math.sin(phase * Math.PI * 2) * 0.4
      : sampleOscillator(params.waveform, phase);
    const noise = rand() * 2 - 1;
    const effectiveNoise = params.waveform === 'noise' ? 0.85 : params.noiseMix;
    const raw = (tone * (1 - effectiveNoise * 0.6) + noise * effectiveNoise) * env;
    const filtered = prevSample + alpha * (raw - prevSample);
    prevSample = filtered;

    const clamped = Math.max(-1, Math.min(1, filtered));
    samples[i] = clamped;
    envelope[i] = Math.min(1, env);
    peak = Math.max(peak, Math.abs(clamped));
  }

  return { samples, envelope, duration, peak };
}
