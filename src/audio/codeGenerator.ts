import { AudioMappingManifest, MusicTheme, SfxParams } from './types';

function toPascalCaseIdentifier(input: string): string {
  const cleaned = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return 'CustomSfx';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('');
}

export function sanitizeEventKey(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  return cleaned || fallback;
}

/**
 * Generates a standalone, copy-paste-ready Web Audio API JavaScript function
 * that reproduces the configured SFX without external audio files.
 */
export function generateJsSfxCode(params: SfxParams): string {
  const fnName = `play${toPascalCaseIdentifier(params.id)}`;
  const attack = Number(params.attack.toFixed(4));
  const decay = Number(params.decay.toFixed(3));
  const reverb = Number(params.reverb.toFixed(2));
  const reverbDecay = Number(params.reverbDecay.toFixed(2));
  const noiseMix = Number(params.noiseMix.toFixed(2));
  const volume = Number(params.volume.toFixed(2));
  const startFreq = Math.round(params.frequency);
  const endFreq = Math.round(params.endFrequency);
  const cutoff = Math.round(params.filterCutoff);

  return `// SLIAG Procedural Game Audio Lab — ${params.name} (${params.gameEvent})
// Zero dipendenze esterne: richiede solo Web Audio API nativa del browser.
export function ${fnName}(audioCtx) {
  const now = audioCtx.currentTime;
  const attack = ${attack};
  const decay = ${decay};
  const endTime = now + attack + decay;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(${cutoff}, now);

  const envGain = audioCtx.createGain();
  envGain.gain.setValueAtTime(0.0001, now);
  envGain.gain.linearRampToValueAtTime(${volume}, now + attack);
  envGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  ${
    params.waveform !== 'noise'
      ? `const osc = audioCtx.createOscillator();
  osc.type = '${params.waveform}';
  osc.frequency.setValueAtTime(${startFreq}, now);
  osc.frequency.exponentialRampToValueAtTime(${Math.max(20, endFreq)}, endTime);
  const toneGain = audioCtx.createGain();
  toneGain.gain.setValueAtTime(${Number((1 - noiseMix * 0.65).toFixed(2))}, now);
  osc.connect(toneGain);
  toneGain.connect(filter);
  osc.start(now);
  osc.stop(endTime + 0.02);`
      : `const subOsc = audioCtx.createOscillator();
  subOsc.type = 'sine';
  subOsc.frequency.setValueAtTime(${startFreq}, now);
  subOsc.frequency.exponentialRampToValueAtTime(${Math.max(20, endFreq)}, endTime);
  const subGain = audioCtx.createGain();
  subGain.gain.setValueAtTime(0.45, now);
  subOsc.connect(subGain);
  subGain.connect(filter);
  subOsc.start(now);
  subOsc.stop(endTime + 0.02);`
  }

  ${
    params.waveform === 'noise' || noiseMix > 0.01
      ? `// Generatore procedurale di rumore bianco
  const noiseLength = Math.ceil(audioCtx.sampleRate * (attack + decay + 0.05));
  const noiseBuffer = audioCtx.createBuffer(1, noiseLength, audioCtx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseLength; i++) {
    noiseData[i] = Math.random() * 2 - 1;
  }
  const noiseSrc = audioCtx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;
  const noiseGain = audioCtx.createGain();
  noiseGain.gain.setValueAtTime(${params.waveform === 'noise' ? 1 : noiseMix}, now);
  noiseSrc.connect(noiseGain);
  noiseGain.connect(filter);
  noiseSrc.start(now);
  noiseSrc.stop(endTime + 0.02);`
      : `// Mix rumore disattivato (0.00)`
  }

  filter.connect(envGain);

  const dryGain = audioCtx.createGain();
  dryGain.gain.setValueAtTime(${Number((1 - reverb * 0.4).toFixed(2))}, now);
  envGain.connect(dryGain);
  dryGain.connect(audioCtx.destination);
  ${
    reverb > 0.01
      ? `
  // Riverbero algoritmico tramite risposta all'impulso sintetica
  const irLength = Math.ceil(audioCtx.sampleRate * ${reverbDecay});
  const irBuffer = audioCtx.createBuffer(2, irLength, audioCtx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channel = irBuffer.getChannelData(ch);
    for (let i = 0; i < irLength; i++) {
      channel[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLength, 2.4);
    }
  }
  const convolver = audioCtx.createConvolver();
  convolver.buffer = irBuffer;
  const wetGain = audioCtx.createGain();
  wetGain.gain.setValueAtTime(${Number((reverb * 0.85).toFixed(2))}, now);
  envGain.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(audioCtx.destination);`
      : ''
  }
}`;
}

/**
 * Generates a standalone, copy-paste-ready Unity C# procedural AudioClip builder
 * requiring zero external audio files.
 */
export function generateCSharpSfxCode(params: SfxParams): string {
  const methodName = `Create${toPascalCaseIdentifier(params.id)}Clip`;
  const attack = `${params.attack.toFixed(4)}f`;
  const decay = `${params.decay.toFixed(3)}f`;
  const reverb = `${params.reverb.toFixed(2)}f`;
  const reverbDecay = `${params.reverbDecay.toFixed(2)}f`;
  const noiseMix = `${(params.waveform === 'noise' ? 1 : params.noiseMix).toFixed(2)}f`;
  const volume = `${params.volume.toFixed(2)}f`;
  const startFreq = `${Math.round(params.frequency)}.0f`;
  const endFreq = `${Math.max(20, Math.round(params.endFrequency))}.0f`;
  const cutoff = `${Math.round(params.filterCutoff)}.0f`;

  let oscExpression: string;
  switch (params.waveform) {
    case 'sine':
      oscExpression = 'Mathf.Sin(2f * Mathf.PI * phase)';
      break;
    case 'square':
      oscExpression = 'phase < 0.5f ? 0.85f : -0.85f';
      break;
    case 'sawtooth':
      oscExpression = '2f * phase - 1f';
      break;
    case 'triangle':
      oscExpression = '1f - 4f * Mathf.Abs(Mathf.Round(phase - 0.25f) - (phase - 0.25f))';
      break;
    case 'noise':
      oscExpression = 'Mathf.Sin(2f * Mathf.PI * phase) * 0.45f';
      break;
  }

  return `// SLIAG Procedural Game Audio Lab — ${params.name} (${params.gameEvent})
// Script Unity C# procedurale: genera un AudioClip in memoria senza file esterni.
using UnityEngine;

public static class SliagProceduralSfx
{
    public static AudioClip ${methodName}(int sampleRate = 44100)
    {
        float attack = ${attack};
        float decay = ${decay};
        float coreDuration = attack + decay;
        float reverbMix = ${reverb};
        float reverbTail = reverbMix > 0.01f ? ${reverbDecay} : 0f;
        float totalDuration = coreDuration + reverbTail;

        int sampleCount = Mathf.CeilToInt(totalDuration * sampleRate);
        float[] samples = new float[sampleCount];

        float startFreq = ${startFreq};
        float endFreq = ${endFreq};
        float noiseMix = ${noiseMix};
        float volume = ${volume};
        float cutoffHz = ${cutoff};

        // Coefficiente filtro passa-basso singolo polo
        float dt = 1f / sampleRate;
        float rc = 1f / (2f * Mathf.PI * Mathf.Max(80f, cutoffHz));
        float lpAlpha = dt / (rc + dt);

        var rng = new System.Random(1337);
        float phase = 0f;
        float filtered = 0f;
        int delaySamples = Mathf.Max(1, Mathf.RoundToInt(sampleRate * 0.037f));

        for (int i = 0; i < sampleCount; i++)
        {
            float t = i * dt;
            float env = 0f;
            if (t <= attack)
            {
                env = (t / Mathf.Max(0.0001f, attack)) * volume;
            }
            else if (t <= coreDuration)
            {
                float progress = (t - attack) / Mathf.Max(0.001f, decay);
                env = volume * Mathf.Pow(0.0005f, progress);
            }

            float sweepT = Mathf.Clamp01(t / Mathf.Max(0.001f, coreDuration));
            float freq = startFreq * Mathf.Pow(endFreq / Mathf.Max(1f, startFreq), sweepT);
            phase = (phase + freq * dt) % 1f;

            float tone = ${oscExpression};
            float noise = (float)(rng.NextDouble() * 2.0 - 1.0);
            float dry = (tone * (1f - noiseMix * 0.65f) + noise * noiseMix) * env;

            filtered += lpAlpha * (dry - filtered);

            // Linea di ritardo comb per riverbero procedurale leggero
            float wet = i >= delaySamples ? samples[i - delaySamples] * (0.42f * reverbMix) : 0f;
            samples[i] = Mathf.Clamp(filtered * (1f - reverbMix * 0.35f) + wet, -1f, 1f);
        }

        AudioClip clip = AudioClip.Create("${params.id}_procedural", sampleCount, 1, sampleRate, false);
        clip.SetData(samples, 0);
        return clip;
    }
}`;
}

export function generateAudioMappingJson(
  sfxList: SfxParams[],
  themes: MusicTheme[],
  generatedAt = new Date().toISOString()
): AudioMappingManifest {
  const events: AudioMappingManifest['events'] = {};

  for (const sfx of sfxList) {
    const eventKey = sanitizeEventKey(sfx.gameEvent, `sfx.${sfx.id}`);
    events[eventKey] = {
      id: sfx.id,
      name: sfx.name,
      type: 'sfx',
      file: `audio/sfx/${sfx.id}.wav`,
      loop: false,
      volume: Number(sfx.volume.toFixed(2)),
      synthesis: {
        waveform: sfx.waveform,
        frequencyHz: Math.round(sfx.frequency),
        endFrequencyHz: Math.round(sfx.endFrequency),
        attackSec: Number(sfx.attack.toFixed(4)),
        decaySec: Number(sfx.decay.toFixed(3)),
        reverbMix: Number(sfx.reverb.toFixed(2)),
        reverbDecaySec: Number(sfx.reverbDecay.toFixed(2)),
        filterCutoffHz: Math.round(sfx.filterCutoff),
        noiseMix: Number(sfx.noiseMix.toFixed(2)),
      },
    };
  }

  for (const theme of themes) {
    const eventKey = sanitizeEventKey(theme.gameEvent, `music.${theme.id}`);
    events[eventKey] = {
      id: theme.id,
      name: theme.name,
      type: 'music',
      file: `audio/music/${theme.id}.wav`,
      loop: theme.loop,
      bpm: Math.round(theme.bpm),
      reverbMix: Number(theme.reverb.toFixed(2)),
      tracks: theme.tracks.length,
    };
  }

  return {
    project: 'SLIAG Procedural Game Audio Lab',
    format: {
      sampleRate: 44100,
      bitDepth: 16,
      channels: 2,
      codec: 'PCM_WAV',
    },
    generatedAt,
    events,
  };
}
