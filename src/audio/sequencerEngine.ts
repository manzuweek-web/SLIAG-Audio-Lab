import { DRUM_HIT_CHOICES, MELODIC_NOTE_CHOICES, midiToFreq } from './presets';
import { BgmScene, SampleRateOption, SequencerTrack } from './types';
import {
  RenderedWavResult,
  createImpulseResponseBuffer,
  getSharedAudioContext,
  getSharedMasterInput,
} from './synthEngine';
import {
  applyBrickwallLimiter,
  applyPs2Bitcrusher,
  applySeamlessLoopZeroCrossing,
  createSeededRandom,
  dbToLinear,
  encodeWavFromSamples,
  extractChannelsFromAudioBuffer,
} from './wavEncoder';

export function getStepDurationSeconds(bpm: number): number {
  const safeBpm = Math.max(40, Math.min(240, bpm));
  return 60 / safeBpm / 4; // 16th note
}

export function isTrackAudible(
  track: SequencerTrack,
  allTracks: SequencerTrack[],
  hypeActive: boolean
): boolean {
  if (track.layer === 'hype' && !hypeActive) {
    return false;
  }
  const activePool = allTracks.filter((t) => t.layer === 'base' || hypeActive);
  const anySolo = activePool.some((t) => t.solo);
  if (anySolo) {
    return track.solo && !track.muted;
  }
  return !track.muted;
}

export function toggleSequencerStep(
  track: SequencerTrack,
  stepIndex: number,
  defaultNote?: number
): SequencerTrack {
  const nextSteps = [...track.steps];
  if (nextSteps[stepIndex] !== null) {
    nextSteps[stepIndex] = null;
  } else {
    const isDrum =
      track.instrument === 'industrial_drums' || track.instrument === 'hype_perc';
    const fallback =
      defaultNote ??
      (isDrum
        ? 36
        : track.instrument === 'analog_bass'
          ? 36
          : track.instrument === 'dark_pad'
            ? 48
            : 60);
    nextSteps[stepIndex] = fallback;
  }
  return { ...track, steps: nextSteps };
}

export function cycleStepNote(track: SequencerTrack, stepIndex: number): SequencerTrack {
  const current = track.steps[stepIndex];
  const isDrum =
    track.instrument === 'industrial_drums' || track.instrument === 'hype_perc';
  const choices = isDrum
    ? DRUM_HIT_CHOICES.map((d) => d.midi)
    : MELODIC_NOTE_CHOICES.filter((n) =>
        track.instrument === 'analog_bass' ? n.midi <= 53 : n.midi >= 45
      ).map((n) => n.midi);

  const nextSteps = [...track.steps];
  if (current === null) {
    nextSteps[stepIndex] = choices[0];
  } else {
    const idx = choices.indexOf(current);
    nextSteps[stepIndex] = choices[(idx + 1) % choices.length];
  }
  return { ...track, steps: nextSteps };
}

function createIndustrialNoiseBuffer(ctx: BaseAudioContext, duration = 0.25): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = createSeededRandom(7788);
  for (let i = 0; i < length; i++) {
    data[i] = rand() * 2 - 1;
  }
  return buffer;
}

export function triggerBgmTrackStep(
  ctx: BaseAudioContext,
  destination: AudioNode,
  reverbSend: AudioNode | null,
  track: SequencerTrack,
  note: number,
  time: number,
  stepDuration: number,
  ps2Grit: number
): void {
  const trackVol = Math.max(0.01, track.volume);
  const isDrum =
    track.instrument === 'industrial_drums' || track.instrument === 'hype_perc';

  if (isDrum) {
    if (note === 36) {
      // Heavy industrial kick with punchy transient
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, time);
      osc.frequency.exponentialRampToValueAtTime(40, time + 0.13);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(trackVol * 0.92, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.19);

      osc.connect(gain);
      gain.connect(destination);
      osc.start(time);
      osc.stop(time + 0.21);
      return;
    }

    if (note === 38) {
      // Metallic industrial snare
      const noise = ctx.createBufferSource();
      noise.buffer = createIndustrialNoiseBuffer(ctx, 0.22);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850, time);
      bp.Q.setValueAtTime(1.4, time);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(trackVol * 0.68, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.17);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(destination);
      if (reverbSend) nGain.connect(reverbSend);
      noise.start(time);
      noise.stop(time + 0.19);

      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(220, time);
      body.frequency.exponentialRampToValueAtTime(105, time + 0.08);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(trackVol * 0.48, time);
      bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      body.connect(bGain);
      bGain.connect(destination);
      body.start(time);
      body.stop(time + 0.1);
      return;
    }

    if (note === 46) {
      // Industrial metallic pipe clang (FM inharmonic bell + highpass noise)
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      carrier.type = 'square';
      mod.type = 'sawtooth';
      carrier.frequency.setValueAtTime(640, time);
      mod.frequency.setValueAtTime(912, time);
      modGain.gain.setValueAtTime(380, time);

      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2400, time);
      hp.Q.setValueAtTime(3.2, time);

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(trackVol * 0.42, time);
      cGain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(hp);
      hp.connect(cGain);
      cGain.connect(destination);
      if (reverbSend) cGain.connect(reverbSend);

      mod.start(time);
      carrier.start(time);
      mod.stop(time + 0.26);
      carrier.stop(time + 0.26);
      return;
    }

    // Tight closed hi-hat (42)
    const hatDur = 0.055;
    const noise = ctx.createBufferSource();
    noise.buffer = createIndustrialNoiseBuffer(ctx, hatDur + 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6500, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(trackVol * 0.3, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + hatDur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(destination);
    noise.start(time);
    noise.stop(time + hatDur + 0.01);
    return;
  }

  // Melodic FM / Analog Synthesizer
  const freq = midiToFreq(note);
  const carrier = ctx.createOscillator();
  carrier.type = track.waveform === 'noise' ? 'sawtooth' : track.waveform;
  carrier.frequency.setValueAtTime(freq, time);

  let modulator: OscillatorNode | null = null;
  if (track.fmIndex > 1) {
    modulator = ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(freq * Math.max(0.5, track.fmRatio), time);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(track.fmIndex * (1 + ps2Grit * 0.5), time);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(1, track.fmIndex * 0.2),
      time + stepDuration * 1.1
    );
    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const gritFactor = 1 - ps2Grit * 0.32;
  const baseCutoff =
    track.instrument === 'analog_bass'
      ? 880 * gritFactor
      : track.instrument === 'dark_pad'
        ? 1650 * gritFactor
        : track.instrument === 'hype_lead'
          ? 4400 * gritFactor
          : 3100 * gritFactor;
  filter.frequency.setValueAtTime(Math.max(260, baseCutoff), time);
  filter.Q.setValueAtTime(track.instrument === 'analog_bass' ? 2.4 : 1.5, time);

  const attack = track.instrument === 'dark_pad' ? 0.04 : 0.006;
  const noteLength =
    track.instrument === 'dark_pad'
      ? stepDuration * 2.6
      : track.instrument === 'analog_bass'
        ? stepDuration * 0.92
        : stepDuration * 1.15;

  const gain = ctx.createGain();
  const baseLevel =
    trackVol *
    (track.instrument === 'analog_bass'
      ? 0.42
      : track.instrument === 'dark_pad'
        ? 0.22
        : track.instrument === 'hype_lead'
          ? 0.28
          : 0.3);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(baseLevel, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + noteLength);

  carrier.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  if (reverbSend && track.instrument !== 'analog_bass') {
    gain.connect(reverbSend);
  }

  carrier.start(time);
  carrier.stop(time + noteLength + 0.02);
  if (modulator) {
    modulator.start(time);
    modulator.stop(time + noteLength + 0.02);
  }
}

export class AdaptiveBgmController {
  private timerId: number | null = null;
  private isPlaying = false;
  private currentStep = 0;
  private nextStepTime = 0;
  private getScene: () => BgmScene;
  private onStepChange: (step: number) => void;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  constructor(getScene: () => BgmScene, onStepChange: (step: number) => void) {
    this.getScene = getScene;
    this.onStepChange = onStepChange;
  }

  public start(): void {
    if (this.isPlaying) return;
    const ctx = getSharedAudioContext();
    const masterDest = getSharedMasterInput();
    const scene = this.getScene();

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(dbToLinear(scene.volumeDb), ctx.currentTime);
    this.masterGain.connect(masterDest);

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = createImpulseResponseBuffer(ctx, 1.35, 2.0, 4040);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.setValueAtTime(scene.reverb * 0.55, ctx.currentTime);
    this.reverbNode.connect(this.reverbGain);
    this.reverbGain.connect(this.masterGain);

    this.isPlaying = true;
    this.currentStep = 0;
    this.nextStepTime = ctx.currentTime + 0.03;

    this.scheduler();
    this.timerId = window.setInterval(() => this.scheduler(), 25);
  }

  public stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.isPlaying = false;
    this.currentStep = 0;
    this.onStepChange(-1);
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore already-disconnected
      }
      this.masterGain = null;
    }
    this.reverbNode = null;
    this.reverbGain = null;
  }

  private scheduler(): void {
    if (!this.isPlaying || !this.masterGain) return;
    const ctx = getSharedAudioContext();
    const scene = this.getScene();

    this.masterGain.gain.setTargetAtTime(dbToLinear(scene.volumeDb), ctx.currentTime, 0.04);
    if (this.reverbGain) {
      this.reverbGain.gain.setTargetAtTime(scene.reverb * 0.55, ctx.currentTime, 0.04);
    }

    const lookaheadSec = 0.1;
    while (this.nextStepTime < ctx.currentTime + lookaheadSec) {
      const stepToPlay = this.currentStep;
      const stepDur = getStepDurationSeconds(scene.bpm);

      for (const track of scene.tracks) {
        if (!isTrackAudible(track, scene.tracks, scene.hypeActive)) continue;
        const note = track.steps[stepToPlay];
        if (note !== null) {
          triggerBgmTrackStep(
            ctx,
            this.masterGain,
            this.reverbNode,
            track,
            note,
            this.nextStepTime,
            stepDur,
            scene.ps2Grit
          );
        }
      }

      const delayMs = Math.max(0, (this.nextStepTime - ctx.currentTime) * 1000);
      window.setTimeout(() => {
        if (this.isPlaying) {
          this.onStepChange(stepToPlay);
        }
      }, delayMs);

      this.nextStepTime += stepDur;
      this.currentStep = (this.currentStep + 1) % 16;
    }
  }
}

export type BgmStemMode = 'full' | 'base_loop' | 'hype_layer';

/**
 * Renders a seamless zero-crossing Stereo WAV loop for Godot 4.8 BGM:
 * - Exact bar duration (loop_start_sec = 0, loop_end_sec = bars * 16 * stepDuration)
 * - Overhang wrap + zero-crossing splice
 * - Optional PS2 grit bitcrushing
 * - Mandatory -1.0 dBFS brickwall limiter
 */
export async function renderBgmSceneToWav(
  scene: BgmScene,
  sampleRate: SampleRateOption = 48000,
  stemMode: BgmStemMode = 'full'
): Promise<RenderedWavResult> {
  const stepDur = getStepDurationSeconds(scene.bpm);
  const bars = Math.max(1, Math.round(scene.bars));
  const totalSteps = bars * 16;
  const exactLoopDuration = totalSteps * stepDur;
  const exactLoopFrames = Math.round(exactLoopDuration * sampleRate);
  const renderTailFrames = Math.round(Math.min(1.2, exactLoopDuration) * sampleRate);

  const offlineCtx = new OfflineAudioContext(2, exactLoopFrames + renderTailFrames, sampleRate);
  const masterGain = offlineCtx.createGain();
  masterGain.gain.setValueAtTime(dbToLinear(scene.volumeDb), 0);
  masterGain.connect(offlineCtx.destination);

  let reverbNode: ConvolverNode | null = null;
  if (scene.reverb > 0.01) {
    reverbNode = offlineCtx.createConvolver();
    reverbNode.buffer = createImpulseResponseBuffer(offlineCtx, 1.2, 2.0, 4040);
    const reverbGain = offlineCtx.createGain();
    reverbGain.gain.setValueAtTime(scene.reverb * 0.55, 0);
    reverbNode.connect(reverbGain);
    reverbGain.connect(masterGain);
  }

  const tracksToRender = scene.tracks.filter((track) => {
    if (stemMode === 'base_loop') {
      return track.layer === 'base' && !track.muted;
    }
    if (stemMode === 'hype_layer') {
      return track.layer === 'hype' && !track.muted;
    }
    return isTrackAudible(track, scene.tracks, scene.hypeActive);
  });

  for (let step = 0; step < totalSteps; step++) {
    const patternStep = step % 16;
    const stepTime = step * stepDur;
    for (const track of tracksToRender) {
      const note = track.steps[patternStep];
      if (note !== null) {
        triggerBgmTrackStep(
          offlineCtx,
          masterGain,
          reverbNode,
          track,
          note,
          stepTime,
          stepDur,
          scene.ps2Grit
        );
      }
    }
  }

  const rendered = await offlineCtx.startRendering();
  const rawChannels = extractChannelsFromAudioBuffer(rendered, false);
  const seamlessChannels = applySeamlessLoopZeroCrossing(
    rawChannels,
    sampleRate,
    exactLoopFrames
  );

  if (scene.ps2Grit > 0.05) {
    const bitDepth = Math.round(16 - scene.ps2Grit * 6); // 16 -> 10 bit
    const srReduction = scene.ps2Grit > 0.35 ? 2 : 1;
    applyPs2Bitcrusher(seamlessChannels, bitDepth, srReduction);
  }

  const limiterReport = applyBrickwallLimiter(seamlessChannels);
  const wavBuffer = encodeWavFromSamples(seamlessChannels, sampleRate);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });

  return {
    wavBuffer,
    blob,
    channels: 2,
    sampleRate,
    limiterReport,
  };
}
