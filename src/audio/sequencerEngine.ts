import { DRUM_HIT_CHOICES, MELODIC_NOTE_CHOICES, midiToFreq } from './presets';
import { MusicTheme, SequencerTrack } from './types';
import {
  createImpulseResponseBuffer,
  getSharedAudioContext,
} from './synthEngine';
import { audioBufferToWavBlob, createSeededRandom } from './wavEncoder';

export function getStepDurationSeconds(bpm: number): number {
  const safeBpm = Math.max(40, Math.min(240, bpm));
  return 60 / safeBpm / 4; // 16th-note resolution
}

export function isTrackAudible(track: SequencerTrack, allTracks: SequencerTrack[]): boolean {
  const anySolo = allTracks.some((t) => t.solo);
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
    const fallback =
      defaultNote ??
      (track.instrument === 'drums'
        ? 36
        : track.instrument === 'bass'
          ? 36
          : track.instrument === 'pad'
            ? 48
            : 60);
    nextSteps[stepIndex] = fallback;
  }
  return { ...track, steps: nextSteps };
}

export function setSequencerStepNote(
  track: SequencerTrack,
  stepIndex: number,
  note: number | null
): SequencerTrack {
  const nextSteps = [...track.steps];
  nextSteps[stepIndex] = note;
  return { ...track, steps: nextSteps };
}

export function cycleStepNote(track: SequencerTrack, stepIndex: number): SequencerTrack {
  const current = track.steps[stepIndex];
  const choices =
    track.instrument === 'drums'
      ? DRUM_HIT_CHOICES.map((d) => d.midi)
      : MELODIC_NOTE_CHOICES.filter((n) =>
          track.instrument === 'bass' ? n.midi <= 53 : n.midi >= 48
        ).map((n) => n.midi);

  if (current === null) {
    return setSequencerStepNote(track, stepIndex, choices[0]);
  }
  const idx = choices.indexOf(current);
  const next = choices[(idx + 1) % choices.length];
  return setSequencerStepNote(track, stepIndex, next);
}

function createDrumNoiseBuffer(ctx: BaseAudioContext, duration = 0.25): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = createSeededRandom(7788);
  for (let i = 0; i < length; i++) {
    data[i] = rand() * 2 - 1;
  }
  return buffer;
}

export function triggerTrackStep(
  ctx: BaseAudioContext,
  destination: AudioNode,
  reverbSend: AudioNode | null,
  track: SequencerTrack,
  note: number,
  time: number,
  stepDuration: number
): void {
  const trackVol = Math.max(0.01, track.volume);

  if (track.instrument === 'drums') {
    if (note === 36) {
      // Punchy procedural kick
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(trackVol * 0.9, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

      osc.connect(gain);
      gain.connect(destination);
      osc.start(time);
      osc.stop(time + 0.2);
      return;
    }

    if (note === 38) {
      // Snare: crisp bandpass noise + body tone
      const noise = ctx.createBufferSource();
      noise.buffer = createDrumNoiseBuffer(ctx, 0.2);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1100, time);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(trackVol * 0.65, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(destination);
      if (reverbSend) nGain.connect(reverbSend);
      noise.start(time);
      noise.stop(time + 0.18);

      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(200, time);
      body.frequency.exponentialRampToValueAtTime(110, time + 0.08);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(trackVol * 0.45, time);
      bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      body.connect(bGain);
      bGain.connect(destination);
      body.start(time);
      body.stop(time + 0.1);
      return;
    }

    // Hi-hat closed (42) or open (46)
    const isOpen = note === 46;
    const hatDur = isOpen ? 0.24 : 0.06;
    const noise = ctx.createBufferSource();
    noise.buffer = createDrumNoiseBuffer(ctx, hatDur + 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6200, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(trackVol * (isOpen ? 0.36 : 0.28), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + hatDur);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(destination);
    if (reverbSend && isOpen) gain.connect(reverbSend);
    noise.start(time);
    noise.stop(time + hatDur + 0.01);
    return;
  }

  // Melodic instruments (lead, bass, pad)
  const freq = midiToFreq(note);
  const osc = ctx.createOscillator();
  osc.type = track.waveform === 'noise' ? 'triangle' : track.waveform;
  osc.frequency.setValueAtTime(freq, time);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const baseCutoff =
    track.instrument === 'bass'
      ? 920
      : track.instrument === 'pad'
        ? 1900
        : 3600;
  filter.frequency.setValueAtTime(baseCutoff, time);

  const attack = track.instrument === 'pad' ? 0.035 : 0.008;
  const noteLength =
    track.instrument === 'pad'
      ? stepDuration * 2.2
      : track.instrument === 'bass'
        ? stepDuration * 0.92
        : stepDuration * 1.15;

  const gain = ctx.createGain();
  const level =
    trackVol *
    (track.instrument === 'bass' ? 0.42 : track.instrument === 'pad' ? 0.24 : 0.3);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + noteLength);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  if (reverbSend && track.instrument !== 'bass') {
    gain.connect(reverbSend);
  }

  osc.start(time);
  osc.stop(time + noteLength + 0.02);
}

/**
 * Lookahead Web Audio API sequencer supporting real-time adaptive theme changes,
 * live BPM edits, and per-track mute/solo.
 */
export class DynamicSequencerController {
  private timerId: number | null = null;
  private isPlaying = false;
  private currentStep = 0;
  private nextStepTime = 0;
  private getTheme: () => MusicTheme;
  private onStepChange: (step: number) => void;
  private onStopped: () => void;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  constructor(
    getTheme: () => MusicTheme,
    onStepChange: (step: number) => void,
    onStopped: () => void
  ) {
    this.getTheme = getTheme;
    this.onStepChange = onStepChange;
    this.onStopped = onStopped;
  }

  public start(): void {
    if (this.isPlaying) return;
    const ctx = getSharedAudioContext();

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.88, ctx.currentTime);
    this.masterGain.connect(ctx.destination);

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = createImpulseResponseBuffer(ctx, 1.4, 2.0, 4040);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.setValueAtTime(this.getTheme().reverb * 0.55, ctx.currentTime);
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
        // Ignore disconnect errors if already disconnected
      }
      this.masterGain = null;
    }
    this.reverbNode = null;
    this.reverbGain = null;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private scheduler(): void {
    if (!this.isPlaying || !this.masterGain) return;
    const ctx = getSharedAudioContext();
    const theme = this.getTheme();

    if (this.reverbGain) {
      this.reverbGain.gain.setTargetAtTime(theme.reverb * 0.55, ctx.currentTime, 0.04);
    }

    const lookaheadSec = 0.1;
    while (this.nextStepTime < ctx.currentTime + lookaheadSec) {
      const stepToPlay = this.currentStep;
      const stepDur = getStepDurationSeconds(theme.bpm);

      for (const track of theme.tracks) {
        if (!isTrackAudible(track, theme.tracks)) continue;
        const note = track.steps[stepToPlay];
        if (note !== null) {
          triggerTrackStep(
            ctx,
            this.masterGain,
            this.reverbNode,
            track,
            note,
            this.nextStepTime,
            stepDur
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
      this.currentStep += 1;

      if (this.currentStep >= 16) {
        if (theme.loop) {
          this.currentStep = 0;
        } else {
          // One-shot theme (e.g. Game Over) stops cleanly after its tail
          const stopDelayMs = Math.max(150, (this.nextStepTime - ctx.currentTime + 0.9) * 1000);
          if (this.timerId !== null) {
            window.clearInterval(this.timerId);
            this.timerId = null;
          }
          window.setTimeout(() => {
            if (this.isPlaying) {
              this.stop();
              this.onStopped();
            }
          }, stopDelayMs);
          return;
        }
      }
    }
  }
}

/**
 * Renders a full adaptive music theme offline via OfflineAudioContext into a downloadable .WAV Blob.
 */
export async function renderMusicThemeToWavBlob(
  theme: MusicTheme,
  loopCount = 2,
  sampleRate = 44100
): Promise<Blob> {
  const stepDur = getStepDurationSeconds(theme.bpm);
  const cycles = theme.loop ? Math.max(1, loopCount) : 1;
  const totalSteps = 16 * cycles;
  const tailSeconds = theme.loop ? 0.05 : 1.4;
  const totalDuration = totalSteps * stepDur + tailSeconds;
  const frameCount = Math.ceil(totalDuration * sampleRate);

  const offlineCtx = new OfflineAudioContext(2, frameCount, sampleRate);
  const masterGain = offlineCtx.createGain();
  masterGain.gain.setValueAtTime(0.88, 0);
  masterGain.connect(offlineCtx.destination);

  let reverbNode: ConvolverNode | null = null;
  if (theme.reverb > 0.01) {
    reverbNode = offlineCtx.createConvolver();
    reverbNode.buffer = createImpulseResponseBuffer(offlineCtx, 1.35, 2.0, 4040);
    const reverbGain = offlineCtx.createGain();
    reverbGain.gain.setValueAtTime(theme.reverb * 0.55, 0);
    reverbNode.connect(reverbGain);
    reverbGain.connect(masterGain);
  }

  for (let step = 0; step < totalSteps; step++) {
    const patternStep = step % 16;
    const stepTime = 0.01 + step * stepDur;
    for (const track of theme.tracks) {
      if (!isTrackAudible(track, theme.tracks)) continue;
      const note = track.steps[patternStep];
      if (note !== null) {
        triggerTrackStep(
          offlineCtx,
          masterGain,
          reverbNode,
          track,
          note,
          stepTime,
          stepDur
        );
      }
    }
  }

  const rendered = await offlineCtx.startRendering();
  return audioBufferToWavBlob(rendered);
}
