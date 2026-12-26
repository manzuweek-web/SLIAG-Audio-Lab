import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MUSIC_THEMES,
  DEFAULT_SFX_PRESETS,
  midiToFreq,
  midiToNoteName,
} from './presets';
import { encodeWavFromSamples, generateImpulseResponseSamples } from './wavEncoder';
import { computeSfxTotalDuration, computeSfxWaveformPreview } from './synthEngine';
import {
  generateAudioMappingJson,
  generateCSharpSfxCode,
  generateJsSfxCode,
  sanitizeEventKey,
} from './codeGenerator';
import {
  cycleStepNote,
  getStepDurationSeconds,
  isTrackAudible,
  toggleSequencerStep,
} from './sequencerEngine';

test('encodeWavFromSamples writes valid 16-bit PCM RIFF/WAVE header and clamps samples', () => {
  const sampleRate = 44100;
  const left = new Float32Array([0, 0.5, -0.5, 2.5, -2.5]);
  const right = new Float32Array([0, -0.5, 0.5, -1.0, 1.0]);
  const wav = encodeWavFromSamples([left, right], sampleRate);
  const view = new DataView(wav);

  const readAscii = (offset: number, len: number) =>
    Array.from({ length: len }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('');

  assert.equal(readAscii(0, 4), 'RIFF');
  assert.equal(readAscii(8, 4), 'WAVE');
  assert.equal(readAscii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 2); // Stereo
  assert.equal(view.getUint32(24, true), sampleRate);
  assert.equal(view.getUint16(34, true), 16); // 16-bit
  assert.equal(readAscii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), left.length * 2 * 2);
  assert.equal(wav.byteLength, 44 + left.length * 4);

  // Check clamping of +2.5 and -2.5 on frame index 3 & 4 (left channel)
  assert.equal(view.getInt16(44 + 3 * 4, true), 32767);
  assert.equal(view.getInt16(44 + 4 * 4, true), -32768);
});

test('generateImpulseResponseSamples is deterministic and decays toward zero', () => {
  const [l1, r1] = generateImpulseResponseSamples(0.5, 1.8, 8000, 1337);
  const [l2, r2] = generateImpulseResponseSamples(0.5, 1.8, 8000, 1337);
  assert.equal(l1.length, 4000);
  assert.equal(r1.length, 4000);
  assert.equal(l1[100], l2[100]);
  assert.equal(r1[100], r2[100]);
  assert.ok(Math.abs(l1[l1.length - 1]) < 0.01);
});

test('all 6 default SFX presets render non-empty waveform previews and valid durations', () => {
  assert.equal(DEFAULT_SFX_PRESETS.length, 6);
  const ids = DEFAULT_SFX_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['jump', 'shoot', 'damage', 'pickup', 'explosion', 'footstep']);

  for (const preset of DEFAULT_SFX_PRESETS) {
    const duration = computeSfxTotalDuration(preset);
    assert.ok(duration > preset.decay, `Duration for ${preset.id} should exceed decay`);
    const preview = computeSfxWaveformPreview(preset, 160);
    assert.equal(preview.samples.length, 160);
    assert.ok(preview.peak > 0.05, `Peak for ${preset.id} should be audible`);
    assert.ok(preview.peak <= 1.0, `Peak for ${preset.id} should stay normalized`);
  }
});

test('code generators emit valid JS and C# functions reflecting updated SFX parameters', () => {
  const customShoot = {
    ...DEFAULT_SFX_PRESETS[1],
    waveform: 'square' as const,
    frequency: 880,
    endFrequency: 140,
    decay: 0.35,
    reverb: 0.4,
  };

  const jsCode = generateJsSfxCode(customShoot);
  assert.match(jsCode, /export function playShoot\(audioCtx\)/);
  assert.match(jsCode, /osc\.type = 'square'/);
  assert.match(jsCode, /880/);
  assert.match(jsCode, /0\.35/);
  assert.match(jsCode, /createConvolver/);

  const csCode = generateCSharpSfxCode(customShoot);
  assert.match(csCode, /public static AudioClip CreateShootClip/);
  assert.match(csCode, /float startFreq = 880\.0f/);
  assert.match(csCode, /float decay = 0\.350f/);
  assert.match(csCode, /AudioClip\.Create\("shoot_procedural"/);
});

test('generateAudioMappingJson includes all 6 SFX and 3 adaptive music themes with accurate loop flags', () => {
  const fixedDate = '2026-12-26T12:00:00.000Z';
  const manifest = generateAudioMappingJson(DEFAULT_SFX_PRESETS, DEFAULT_MUSIC_THEMES, fixedDate);

  assert.equal(manifest.project, 'SLIAG Procedural Game Audio Lab');
  assert.equal(manifest.generatedAt, fixedDate);
  assert.equal(Object.keys(manifest.events).length, 9);

  assert.equal(manifest.events['player.jump'].type, 'sfx');
  assert.equal(manifest.events['player.jump'].loop, false);
  assert.equal(manifest.events['state.exploration'].type, 'music');
  assert.equal(manifest.events['state.exploration'].loop, true);
  assert.equal(manifest.events['state.combat'].loop, true);
  assert.equal(manifest.events['state.game_over'].loop, false);

  assert.equal(sanitizeEventKey('  Boss Battle!! ', 'fallback'), 'boss_battle');
  assert.equal(sanitizeEventKey('   ', 'fallback'), 'fallback');
});

test('sequencer step helpers, MIDI conversion, and solo/mute rules behave deterministically', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 0.001);
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(36, true), 'KCK');
  assert.equal(getStepDurationSeconds(120), 0.125);

  const theme = DEFAULT_MUSIC_THEMES[0];
  const leadTrack = theme.tracks[0];
  assert.equal(leadTrack.steps[1], null);

  const toggledOn = toggleSequencerStep(leadTrack, 1, 64);
  assert.equal(toggledOn.steps[1], 64);
  const toggledOff = toggleSequencerStep(toggledOn, 1);
  assert.equal(toggledOff.steps[1], null);

  const cycled = cycleStepNote(leadTrack, 0);
  assert.notEqual(cycled.steps[0], leadTrack.steps[0]);

  const soloedTracks = theme.tracks.map((t, i) => ({ ...t, solo: i === 1 }));
  assert.equal(isTrackAudible(soloedTracks[0], soloedTracks), false);
  assert.equal(isTrackAudible(soloedTracks[1], soloedTracks), true);
});
