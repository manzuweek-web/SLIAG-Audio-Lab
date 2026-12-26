export type SampleRateOption = 44100 | 48000;

export type GodotAudioBus = 'Master' | 'SFX' | 'BGM' | 'UI' | 'Ambient';
export type SfxGodotBus = 'SFX' | 'UI' | 'Ambient';

export type WaveformType = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';
export type FilterMode = 'lowpass' | 'bandpass' | 'highpass';

export type SfxCategory = 'combat' | 'training_ui' | 'arena_prop';

export type SfxPresetId =
  // Combat (9)
  | 'hit_light'
  | 'hit_heavy'
  | 'block_impact'
  | 'guard_break_shatter'
  | 'special_sp_cast'
  | 'jankie_link_trigger'
  | 'substitution_l1_snap'
  | 'knockdown_thud'
  | 'ko_slowmo_drop'
  // Training & UI (7)
  | 'combo_drill_step'
  | 'combo_drill_complete'
  | 'ui_hover_glass'
  | 'ui_confirm_industrial'
  | 'ui_back_clack'
  | 'idme_terminal_boot'
  | 'bunker_file_stamp'
  // Arena / Prop (3)
  | 'prop_metal_clank'
  | 'prop_concrete_scrape'
  | 'footstep_asphalt';

export interface SfxVariant {
  suffix: '01' | '02' | '03';
  filename: string;
  pitchFactor: number;
  cutoffFactor: number;
  decayFactor: number;
  noiseSeed: number;
}

export interface SfxParams {
  id: SfxPresetId;
  name: string;
  category: SfxCategory;
  description: string;
  eventBusSignal: string;
  // Godot 4.8 integration metadata
  godotBus: SfxGodotBus;
  volumeDb: number; // -24 to 0 dB
  pitchMin: number; // e.g. 0.92
  pitchMax: number; // e.g. 1.08
  is3dSpatial: boolean; // true => Mono WAV, false => Stereo WAV
  maxPolyphony: number; // 1 to 16
  // Multi-layer synthesis parameters
  waveform: WaveformType;
  frequency: number; // Primary oscillator start Hz
  endFrequency: number; // Primary oscillator sweep end Hz
  subMix: number; // 0..1 sub/punch oscillator layer
  subFreq: number; // 30..240 Hz punch sub body
  noiseMix: number; // 0..1 filtered noise layer
  filterType: FilterMode;
  filterCutoff: number; // 120..14000 Hz
  filterQ: number; // 0.5..12
  transientPunch: number; // 0..1 sharp transient shaper burst
  attack: number; // 0.001..0.15 s
  decay: number; // 0.03..2.4 s
  // Optional PS2 Lo-Fi / Bitcrusher
  ps2GritEnabled: boolean;
  bitDepth: number; // 4..16 bits
  sampleRateReduction: number; // 1..12 factor
  // Space (Reverb & Delay)
  reverb: number; // 0..1 wet
  reverbDecay: number; // 0.15..2.5 s
  delayTime: number; // 0..0.45 s
  delayFeedback: number; // 0..0.65
  // Generated x3 micro-variations
  variants: SfxVariant[];
}

export type BgmSceneId =
  | 'hub_3d_bunker'
  | 'top_secret_bunker_file'
  | 'training_room_04'
  | 'direct_match_arena'
  | 'tournament_finals';

export type TrackInstrument = 'fm_lead' | 'analog_bass' | 'dark_pad' | 'industrial_drums' | 'hype_lead' | 'hype_perc';
export type TrackLayer = 'base' | 'hype';

export interface SequencerTrack {
  id: string;
  name: string;
  instrument: TrackInstrument;
  layer: TrackLayer;
  waveform: WaveformType;
  fmIndex: number; // FM modulation depth for industrial metallic timbres
  fmRatio: number; // FM harmonic ratio
  volume: number; // 0..1
  muted: boolean;
  solo: boolean;
  /**
   * 16-step pattern: null = off, number = MIDI note or industrial drum code
   * Drum codes: 36 = Kick, 38 = Snare, 42 = Closed Hat, 46 = Metal Clang / Open Hat
   */
  steps: (number | null)[];
}

export interface BgmScene {
  id: BgmSceneId;
  name: string;
  contextLabel: string;
  description: string;
  eventBusSignal: string;
  godotBus: 'BGM';
  volumeDb: number; // -24 to 0 dB
  bpm: number;
  bars: number; // Loop length in bars (1 bar = 16 steps = 4 beats)
  scaleName: string;
  reverb: number;
  ps2Grit: number; // 0..1 industrial PS2 crunch filter
  hypeActive: boolean; // Toggleable Low HP < 25% or JP=100 intensity layer
  exportSeparateStems: boolean; // Export base_loop.wav + hype_layer.wav
  tracks: SequencerTrack[];
}

export interface GodotAudioMappingEntry {
  id: string;
  name: string;
  category: 'sfx' | 'ui' | 'bgm';
  event_bus_signal: string;
  resource_path: string;
  bus: GodotAudioBus;
  volume_db: number;
  pitch_scale_range: [number, number];
  is_3d_spatial: boolean;
  channels: 1 | 2;
  max_polyphony: number;
  variants: string[];
  loop_metadata?: {
    bpm: number;
    loop_start_sec: number;
    loop_end_sec: number;
    has_hype_layer: boolean;
    stems?: {
      base_loop: string;
      hype_layer: string;
    };
  };
}

export interface GodotAudioMappingFile {
  project: 'The Slaughter~out!?';
  target_engine: 'Godot 4.8';
  source_app: 'SLIAG-Audio-Lab';
  sample_rate: SampleRateOption;
  bit_depth: 16;
  limiter_ceiling_dbfs: -1.0;
  godot_buses: GodotAudioBus[];
  generated_at: string;
  events: Record<string, GodotAudioMappingEntry>;
}

export interface SlaBundleFileEntry {
  zip_path: string;
  godot_res_path: string;
  category: 'sfx' | 'ui' | 'bgm' | 'manifest';
  channels?: 1 | 2;
  sample_rate?: SampleRateOption;
  size_bytes: number;
}

export interface SlaBundleManifest {
  source_app: 'SLIAG-Audio-Lab';
  project: 'The Slaughter~out!?';
  target_engine: 'Godot 4.8';
  sample_rate: SampleRateOption;
  bit_depth: 16;
  limiter_ceiling_dbfs: -1.0;
  godot_buses: GodotAudioBus[];
  generated_at: string;
  files: SlaBundleFileEntry[];
}
