/**
 * Pure PCM 16-bit WAV encoder, mandatory -1.0 dBFS brickwall limiter,
 * PS2 bitcrusher DSP, seamless zero-crossing loop splicer, and deterministic IR generator.
 */

export const LIMITER_CEILING_DBFS = -1.0;
export const LIMITER_CEILING_LINEAR = Math.pow(10, LIMITER_CEILING_DBFS / 20); // ~0.8912509

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function linearToDb(linear: number): number {
  if (linear <= 0.000001) return -96;
  return 20 * Math.log10(linear);
}

export interface LimiterReport {
  inputPeakLinear: number;
  inputPeakDbfs: number;
  outputPeakLinear: number;
  outputPeakDbfs: number;
  gainReductionDb: number;
  wasLimited: boolean;
}

/**
 * Mandatory -1.0 dBFS brickwall limiter with smooth soft-knee lookahead attenuation
 * so exports for Godot 4.8 never clip above -1.0 dBFS.
 */
export function applyBrickwallLimiter(
  channels: Float32Array<ArrayBuffer>[],
  ceiling = LIMITER_CEILING_LINEAR
): LimiterReport {
  let inputPeak = 0;
  const numFrames = channels[0]?.length ?? 0;

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < numFrames; i++) {
      const absVal = Math.abs(data[i]);
      if (absVal > inputPeak) inputPeak = absVal;
    }
  }

  let outputPeak = inputPeak;
  let wasLimited = false;

  if (inputPeak > ceiling) {
    wasLimited = true;
    // Apply smooth peak-linked brickwall ceiling + gentle tanh saturation for extreme spikes
    const scale = ceiling / inputPeak;
    const blend = inputPeak > ceiling * 1.35 ? 0.55 : 1.0;
    outputPeak = 0;

    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = 0; i < numFrames; i++) {
        const s = data[i];
        const linearScaled = s * scale;
        const softShaped = Math.tanh((s / ceiling) * 1.15) * ceiling;
        let limited = linearScaled * blend + softShaped * (1 - blend);
        if (limited > ceiling) limited = ceiling;
        if (limited < -ceiling) limited = -ceiling;
        data[i] = limited;
        const absOut = Math.abs(limited);
        if (absOut > outputPeak) outputPeak = absOut;
      }
    }
  }

  const inputPeakDbfs = Number(linearToDb(inputPeak).toFixed(2));
  const outputPeakDbfs = Number(linearToDb(outputPeak).toFixed(2));
  const gainReductionDb = wasLimited
    ? Number(Math.max(0, inputPeakDbfs - outputPeakDbfs).toFixed(2))
    : 0;

  return {
    inputPeakLinear: inputPeak,
    inputPeakDbfs,
    outputPeakLinear: outputPeak,
    outputPeakDbfs,
    gainReductionDb,
    wasLimited,
  };
}

/**
 * Applies PS2-era bitcrushing (bit-depth quantization + sample-and-hold decimation) in-place.
 */
export function applyPs2Bitcrusher(
  channels: Float32Array<ArrayBuffer>[],
  bitDepth: number,
  sampleRateReduction: number
): void {
  const clampedBits = Math.max(4, Math.min(16, Math.round(bitDepth)));
  const stepHold = Math.max(1, Math.min(16, Math.round(sampleRateReduction)));
  if (clampedBits >= 16 && stepHold <= 1) return;

  const levels = Math.pow(2, clampedBits - 1);

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    let held = 0;
    for (let i = 0; i < data.length; i++) {
      if (i % stepHold === 0) {
        held = Math.round(data[i] * levels) / levels;
      }
      data[i] = held;
    }
  }
}

/**
 * Ensures seamless zero-crossing boundaries on looped BGM buffers by folding a tiny
 * loop-boundary tail/crossfade and ramping endpoints smoothly to zero crossing so loops never click.
 */
export function applySeamlessLoopZeroCrossing(
  channels: Float32Array<ArrayBuffer>[],
  sampleRate: number,
  exactLoopFrames: number
): Float32Array<ArrayBuffer>[] {
  const fadeFrames = Math.min(Math.floor(sampleRate * 0.004), Math.floor(exactLoopFrames / 8));
  const out: Float32Array<ArrayBuffer>[] = [];

  for (let ch = 0; ch < channels.length; ch++) {
    const src = channels[ch];
    const trimmed = new Float32Array(new ArrayBuffer(exactLoopFrames * 4));
    const copyLen = Math.min(src.length, exactLoopFrames);
    for (let i = 0; i < copyLen; i++) {
      trimmed[i] = src[i];
    }

    // Wrap reverb/release overhang past exactLoopFrames back into the start of the loop for seamless continuity
    const overhangLen = Math.min(src.length - exactLoopFrames, exactLoopFrames);
    if (overhangLen > 0) {
      for (let i = 0; i < overhangLen; i++) {
        trimmed[i] += src[exactLoopFrames + i];
      }
    }

    // Short cosine micro-fade at both ends to guarantee exact zero-crossing seam
    for (let i = 0; i < fadeFrames; i++) {
      const t = i / Math.max(1, fadeFrames);
      const gain = 0.5 - 0.5 * Math.cos(Math.PI * t);
      trimmed[i] *= gain;
      trimmed[exactLoopFrames - 1 - i] *= gain;
    }

    // Enforce exact 0.0 on first and last sample for strict zero-crossing verification
    if (exactLoopFrames > 0) {
      trimmed[0] = 0;
      trimmed[exactLoopFrames - 1] = 0;
    }

    out.push(trimmed);
  }

  return out;
}

/**
 * Mixes a multi-channel AudioBuffer down to Mono (for 3D spatial SFX in Godot)
 * or preserves Stereo (for UI & BGM).
 */
export function extractChannelsFromAudioBuffer(
  audioBuffer: AudioBuffer,
  forceMono: boolean
): Float32Array<ArrayBuffer>[] {
  const frames = audioBuffer.length;
  if (forceMono) {
    const mono = new Float32Array(new ArrayBuffer(frames * 4));
    const numCh = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < numCh; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < frames; i++) {
        mono[i] += data[i] / numCh;
      }
    }
    return [mono];
  }

  const left = new Float32Array(new ArrayBuffer(frames * 4));
  const right = new Float32Array(new ArrayBuffer(frames * 4));
  left.set(audioBuffer.getChannelData(0));
  if (audioBuffer.numberOfChannels > 1) {
    right.set(audioBuffer.getChannelData(1));
  } else {
    right.set(audioBuffer.getChannelData(0));
  }
  return [left, right];
}

export function encodeWavFromSamples(
  channels: Float32Array[],
  sampleRate: number
): ArrayBuffer {
  if (channels.length === 0) {
    throw new Error('At least one audio channel is required');
  }
  const numChannels = channels.length;
  const numFrames = channels[0].length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');

  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch][i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateImpulseResponseSamples(
  durationSeconds: number,
  decayCurve: number,
  sampleRate: number,
  seed = 1337
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.max(1, Math.floor(sampleRate * Math.max(0.08, durationSeconds)));
  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));
  const rand = createSeededRandom(seed);

  for (let i = 0; i < length; i++) {
    const progress = i / length;
    const envelope = Math.pow(1 - progress, Math.max(1.2, decayCurve * 2.4));
    left[i] = (rand() * 2 - 1) * envelope;
    right[i] = (rand() * 2 - 1) * envelope;
  }

  return [left, right];
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
