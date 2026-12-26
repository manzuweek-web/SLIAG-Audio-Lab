import { GODOT_AUDIO_BUSES } from './presets';
import {
  BgmScene,
  GodotAudioMappingEntry,
  GodotAudioMappingFile,
  SampleRateOption,
  SfxParams,
  SlaBundleFileEntry,
  SlaBundleManifest,
} from './types';

export function sanitizeEventBusSignal(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  return cleaned || fallback;
}

export function getSfxFolder(sfx: SfxParams): 'ui' | 'sfx' {
  return sfx.godotBus === 'UI' ? 'ui' : 'sfx';
}

export function getSfxZipPath(sfx: SfxParams, variantSuffix?: string): string {
  const folder = getSfxFolder(sfx);
  const name = variantSuffix ? `${sfx.id}_${variantSuffix}.wav` : `${sfx.id}.wav`;
  return `${folder}/${name}`;
}

export function getSfxGodotResPath(sfx: SfxParams, variantSuffix?: string): string {
  return `res://assets/audio/${getSfxZipPath(sfx, variantSuffix)}`;
}

export function getBgmZipPath(scene: BgmScene, stem?: 'base_loop' | 'hype_layer'): string {
  const name = stem ? `${scene.id}_${stem}.wav` : `${scene.id}.wav`;
  return `bgm/${name}`;
}

export function getBgmGodotResPath(scene: BgmScene, stem?: 'base_loop' | 'hype_layer'): string {
  return `res://assets/audio/${getBgmZipPath(scene, stem)}`;
}

export function computeBgmLoopMetadata(scene: BgmScene): {
  bpm: number;
  loop_start_sec: number;
  loop_end_sec: number;
} {
  const safeBpm = Math.max(40, Math.min(240, scene.bpm));
  const bars = Math.max(1, Math.round(scene.bars));
  const secondsPerBar = (60 / safeBpm) * 4;
  return {
    bpm: Math.round(safeBpm),
    loop_start_sec: 0,
    loop_end_sec: Number((secondsPerBar * bars).toFixed(4)),
  };
}

export function buildGodotAudioMapping(
  sfxList: SfxParams[],
  bgmScenes: BgmScene[],
  sampleRate: SampleRateOption,
  generatedAt = new Date().toISOString()
): GodotAudioMappingFile {
  const events: Record<string, GodotAudioMappingEntry> = {};

  for (const sfx of sfxList) {
    const signal = sanitizeEventBusSignal(sfx.eventBusSignal, `sfx.${sfx.id}`);
    const folder = getSfxFolder(sfx);
    events[signal] = {
      id: sfx.id,
      name: sfx.name,
      category: folder,
      event_bus_signal: signal,
      resource_path: getSfxGodotResPath(sfx),
      bus: sfx.godotBus,
      volume_db: Number(sfx.volumeDb.toFixed(1)),
      pitch_scale_range: [
        Number(sfx.pitchMin.toFixed(2)),
        Number(Math.max(sfx.pitchMin, sfx.pitchMax).toFixed(2)),
      ],
      is_3d_spatial: sfx.is3dSpatial,
      channels: sfx.is3dSpatial ? 1 : 2,
      max_polyphony: Math.max(1, Math.round(sfx.maxPolyphony)),
      variants: sfx.variants.map((v) => getSfxGodotResPath(sfx, v.suffix)),
    };
  }

  for (const scene of bgmScenes) {
    const signal = sanitizeEventBusSignal(scene.eventBusSignal, `bgm.${scene.id}`);
    const loopInfo = computeBgmLoopMetadata(scene);
    const hasHype = scene.tracks.some((tr) => tr.layer === 'hype');

    events[signal] = {
      id: scene.id,
      name: scene.name,
      category: 'bgm',
      event_bus_signal: signal,
      resource_path: getBgmGodotResPath(scene),
      bus: 'BGM',
      volume_db: Number(scene.volumeDb.toFixed(1)),
      pitch_scale_range: [1.0, 1.0],
      is_3d_spatial: false,
      channels: 2,
      max_polyphony: 1,
      variants: [],
      loop_metadata: {
        ...loopInfo,
        has_hype_layer: hasHype,
        ...(scene.exportSeparateStems && hasHype
          ? {
              stems: {
                base_loop: getBgmGodotResPath(scene, 'base_loop'),
                hype_layer: getBgmGodotResPath(scene, 'hype_layer'),
              },
            }
          : {}),
      },
    };
  }

  return {
    project: 'The Slaughter~out!?',
    target_engine: 'Godot 4.8',
    source_app: 'SLIAG-Audio-Lab',
    sample_rate: sampleRate,
    bit_depth: 16,
    limiter_ceiling_dbfs: -1.0,
    godot_buses: [...GODOT_AUDIO_BUSES],
    generated_at: generatedAt,
    events,
  };
}

export function buildSlaBundleManifest(
  sampleRate: SampleRateOption,
  files: SlaBundleFileEntry[],
  generatedAt = new Date().toISOString()
): SlaBundleManifest {
  return {
    source_app: 'SLIAG-Audio-Lab',
    project: 'The Slaughter~out!?',
    target_engine: 'Godot 4.8',
    sample_rate: sampleRate,
    bit_depth: 16,
    limiter_ceiling_dbfs: -1.0,
    godot_buses: [...GODOT_AUDIO_BUSES],
    generated_at: generatedAt,
    files,
  };
}
