import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BGM_SCENES,
  DEFAULT_SFX_PRESETS,
  GODOT_AUDIO_BUSES,
  createThreeSfxVariants,
  midiToFreq,
  midiToNoteName,
} from './presets';
import {
  LIMITER_CEILING_LINEAR,
  applyBrickwallLimiter,
  applyPs2Bitcrusher,
  applySeamlessLoopZeroCrossing,
  encodeWavFromSamples,
} from './wavEncoder';
import {
  applyVariantToSfxParams,
  computeSfxTotalDuration,
  computeSfxWaveformPreview,
} from './synthEngine';
import {
  buildGodotAudioMapping,
  buildSlaBundleManifest,
  computeBgmLoopMetadata,
  sanitizeEventBusSignal,
} from './godotMapping';
import {
  cycleStepNote,
  getStepDurationSeconds,
  isTrackAudible,
  toggleSequencerStep,
} from './sequencerEngine';
import { computeCrc32, createZipArchive, encodeUtf8 } from './zipBuilder';

test('brickwall limiter enforces strict -1.0 dBFS ceiling and WAV encoder supports 44.1/48kHz mono/stereo', () => {
  const hot = new Float32Array(new ArrayBuffer(6 * 4));
  hot.set([0, 0.5, 1.45, -1.8, 0.92, -0.3]);

  const report = applyBrickwallLimiter([hot]);
  assert.equal(report.wasLimited, true);
  assert.ok(report.outputPeakLinear <= LIMITER_CEILING_LINEAR + 0.0001);
  assert.ok(report.outputPeakDbfs <= -0.99);

  // Mono 48 kHz WAV check
  const monoWav = encodeWavFromSamples([hot], 48000);
  const view = new DataView(monoWav);
  const readAscii = (offset: number, len: number) =>
    Array.from({ length: len }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('');

  assert.equal(readAscii(0, 4), 'RIFF');
  assert.equal(readAscii(8, 4), 'WAVE');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(monoWav.byteLength, 44 + 6 * 2);

  // Stereo 44.1 kHz WAV check
  const stereoWav = encodeWavFromSamples([hot, hot], 44100);
  const sView = new DataView(stereoWav);
  assert.equal(sView.getUint16(22, true), 2);
  assert.equal(sView.getUint32(24, true), 44100);
  assert.equal(stereoWav.byteLength, 44 + 6 * 4);
});

test('PS2 bitcrusher quantizes signal and seamless zero-crossing loop enforces 0.0 seam', () => {
  const buf = new Float32Array(new ArrayBuffer(64 * 4));
  for (let i = 0; i < 64; i++) {
    buf[i] = Math.sin((i / 64) * Math.PI * 4) * 0.7;
  }
  applyPs2Bitcrusher([buf], 6, 4);
  // Sample-and-hold factor 4 means consecutive samples 0..3 are identical
  assert.equal(buf[0], buf[1]);
  assert.equal(buf[1], buf[2]);
  assert.equal(buf[2], buf[3]);

  const loopSrc = new Float32Array(new ArrayBuffer(1200 * 4));
  loopSrc.fill(0.65);
  const [spliced] = applySeamlessLoopZeroCrossing([loopSrc], 48000, 1000);
  assert.equal(spliced.length, 1000);
  assert.equal(spliced[0], 0);
  assert.equal(spliced[999], 0);
});

test('all 19 Slaughter~out!? SFX presets exist, render valid previews, and generate x3 distinct variants', () => {
  assert.equal(DEFAULT_SFX_PRESETS.length, 19);

  const expectedIds = [
    'hit_light',
    'hit_heavy',
    'block_impact',
    'guard_break_shatter',
    'special_sp_cast',
    'jankie_link_trigger',
    'substitution_l1_snap',
    'knockdown_thud',
    'ko_slowmo_drop',
    'combo_drill_step',
    'combo_drill_complete',
    'ui_hover_glass',
    'ui_confirm_industrial',
    'ui_back_clack',
    'idme_terminal_boot',
    'bunker_file_stamp',
    'prop_metal_clank',
    'prop_concrete_scrape',
    'footstep_asphalt',
  ];
  assert.deepEqual(
    DEFAULT_SFX_PRESETS.map((p) => p.id),
    expectedIds
  );

  for (const preset of DEFAULT_SFX_PRESETS) {
    assert.ok(computeSfxTotalDuration(preset) > 0.04);
    const preview = computeSfxWaveformPreview(preset, 160);
    assert.equal(preview.samples.length, 160);
    assert.equal(preview.spectrum.length, 48);
    assert.ok(preview.peakLinear > 0.01);
    assert.ok(preview.peakLinear <= LIMITER_CEILING_LINEAR + 0.001);
  }

  const hitHeavy = DEFAULT_SFX_PRESETS.find((p) => p.id === 'hit_heavy')!;
  const variants = createThreeSfxVariants('hit_heavy', 1);
  assert.equal(variants.length, 3);
  assert.deepEqual(
    variants.map((v) => v.filename),
    ['hit_heavy_01.wav', 'hit_heavy_02.wav', 'hit_heavy_03.wav']
  );

  const v1 = applyVariantToSfxParams(hitHeavy, variants[0]);
  const v3 = applyVariantToSfxParams(hitHeavy, variants[2]);
  assert.ok(v1.frequency < v3.frequency);
});

test('all 5 SLA Adaptive BGM scenes exist with Hype Layer and exact loop metadata', () => {
  assert.equal(DEFAULT_BGM_SCENES.length, 5);
  assert.deepEqual(
    DEFAULT_BGM_SCENES.map((s) => s.id),
    [
      'hub_3d_bunker',
      'top_secret_bunker_file',
      'training_room_04',
      'direct_match_arena',
      'tournament_finals',
    ]
  );

  const arena = DEFAULT_BGM_SCENES.find((s) => s.id === 'direct_match_arena')!;
  const meta = computeBgmLoopMetadata(arena);
  assert.equal(meta.bpm, 146);
  assert.equal(meta.loop_start_sec, 0);
  // 2 bars at 146 BPM = 8 beats * (60/146) ≈ 3.2877 s
  assert.ok(Math.abs(meta.loop_end_sec - (8 * 60) / 146) < 0.001);

  const hypeTrack = arena.tracks.find((tr) => tr.layer === 'hype')!;
  assert.equal(isTrackAudible(hypeTrack, arena.tracks, false), false);
  assert.equal(isTrackAudible(hypeTrack, arena.tracks, true), true);

  assert.ok(Math.abs(midiToFreq(69) - 440) < 0.001);
  assert.equal(midiToNoteName(46, true), 'CLG');
  assert.equal(getStepDurationSeconds(120), 0.125);

  const lead = arena.tracks[0];
  const toggled = toggleSequencerStep(lead, 1, 60);
  assert.equal(toggled.steps[1], 60);
  const cycled = cycleStepNote(toggled, 1);
  assert.notEqual(cycled.steps[1], 60);
});

test('Godot 4.8 audio_mapping.json, sla_bundle_manifest.json, and PKZIP archive structure match contract', () => {
  const sfxWithVariants = DEFAULT_SFX_PRESETS.map((p) =>
    p.id === 'hit_heavy' ? { ...p, variants: createThreeSfxVariants('hit_heavy') } : p
  );
  const fixedDate = '2026-12-26T13:00:00.000Z';
  const mapping = buildGodotAudioMapping(sfxWithVariants, DEFAULT_BGM_SCENES, 48000, fixedDate);

  assert.equal(mapping.project, 'The Slaughter~out!?');
  assert.equal(mapping.target_engine, 'Godot 4.8');
  assert.equal(mapping.source_app, 'SLIAG-Audio-Lab');
  assert.equal(mapping.sample_rate, 48000);
  assert.equal(mapping.bit_depth, 16);
  assert.equal(mapping.limiter_ceiling_dbfs, -1.0);
  assert.deepEqual(mapping.godot_buses, GODOT_AUDIO_BUSES);
  assert.equal(Object.keys(mapping.events).length, 24); // 19 SFX + 5 BGM

  const heavy = mapping.events['combat.hit_heavy'];
  assert.equal(heavy.resource_path, 'res://assets/audio/sfx/hit_heavy.wav');
  assert.equal(heavy.bus, 'SFX');
  assert.equal(heavy.is_3d_spatial, true);
  assert.equal(heavy.channels, 1);
  assert.equal(heavy.variants.length, 3);
  assert.equal(heavy.variants[0], 'res://assets/audio/sfx/hit_heavy_01.wav');

  const uiConfirm = mapping.events['ui.terminal_click'];
  assert.equal(uiConfirm.resource_path, 'res://assets/audio/ui/ui_confirm_industrial.wav');
  assert.equal(uiConfirm.bus, 'UI');
  assert.equal(uiConfirm.channels, 2);

  const arenaBgm = mapping.events['bgm.match_loop'];
  assert.equal(arenaBgm.resource_path, 'res://assets/audio/bgm/direct_match_arena.wav');
  assert.equal(arenaBgm.bus, 'BGM');
  assert.equal(arenaBgm.loop_metadata?.stems?.base_loop, 'res://assets/audio/bgm/direct_match_arena_base_loop.wav');
  assert.equal(arenaBgm.loop_metadata?.stems?.hype_layer, 'res://assets/audio/bgm/direct_match_arena_hype_layer.wav');

  const manifest = buildSlaBundleManifest(
    48000,
    [
      {
        zip_path: 'sfx/hit_heavy.wav',
        godot_res_path: 'res://assets/audio/sfx/hit_heavy.wav',
        category: 'sfx',
        channels: 1,
        sample_rate: 48000,
        size_bytes: 1024,
      },
    ],
    fixedDate
  );
  assert.equal(manifest.source_app, 'SLIAG-Audio-Lab');
  assert.equal(manifest.project, 'The Slaughter~out!?');
  assert.equal(manifest.target_engine, 'Godot 4.8');
  assert.equal(sanitizeEventBusSignal('  Combat.Hit Heavy! ', 'fallback'), 'combat.hit_heavy');

  // Verify PKZIP archive signatures & CRC-32
  const payload = encodeUtf8(JSON.stringify(manifest));
  assert.equal(computeCrc32(encodeUtf8('123456789')), 0xcbf43926);

  const zipBytes = createZipArchive([
    { path: 'sfx/hit_heavy.wav', data: new Uint8Array([1, 2, 3, 4]) },
    { path: 'audio_mapping.json', data: encodeUtf8(JSON.stringify(mapping)) },
    { path: 'sla_bundle_manifest.json', data: payload },
  ]);
  const zView = new DataView(zipBytes.buffer);
  assert.equal(zView.getUint32(0, true), 0x04034b50); // PK\x03\x04 local header
  assert.equal(zView.getUint32(zipBytes.byteLength - 22, true), 0x06054b50); // EOCD
  assert.equal(zView.getUint16(zipBytes.byteLength - 12, true), 3); // 3 entries
});
