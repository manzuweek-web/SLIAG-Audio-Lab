export type WaveformType = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';

export type SfxPresetId =
  | 'jump'
  | 'shoot'
  | 'damage'
  | 'pickup'
  | 'explosion'
  | 'footstep';

export interface SfxParams {
  id: SfxPresetId;
  name: string;
  description: string;
  gameEvent: string;
  waveform: WaveformType;
  frequency: number;
  endFrequency: number;
  attack: number;
  decay: number;
  reverb: number;
  reverbDecay: number;
  filterCutoff: number;
  noiseMix: number;
  volume: number;
}

export type MusicThemeId = 'exploration' | 'combat' | 'game_over';

export type TrackInstrument = 'lead' | 'bass' | 'pad' | 'drums';

export interface SequencerTrack {
  id: string;
  name: string;
  instrument: TrackInstrument;
  waveform: WaveformType;
  volume: number;
  muted: boolean;
  solo: boolean;
  /**
   * 16-step pattern: null = silent, number = MIDI note (melodic tracks)
   * or drum code (36 = Kick, 38 = Snare, 42 = Hi-Hat chiuso, 46 = Hi-Hat aperto)
   */
  steps: (number | null)[];
}

export interface MusicTheme {
  id: MusicThemeId;
  name: string;
  description: string;
  gameEvent: string;
  loop: boolean;
  bpm: number;
  scaleName: string;
  reverb: number;
  tracks: SequencerTrack[];
}

export interface AudioMappingSfxEntry {
  id: SfxPresetId;
  name: string;
  type: 'sfx';
  file: string;
  loop: false;
  volume: number;
  synthesis: {
    waveform: WaveformType;
    frequencyHz: number;
    endFrequencyHz: number;
    attackSec: number;
    decaySec: number;
    reverbMix: number;
    reverbDecaySec: number;
    filterCutoffHz: number;
    noiseMix: number;
  };
}

export interface AudioMappingMusicEntry {
  id: MusicThemeId;
  name: string;
  type: 'music';
  file: string;
  loop: boolean;
  bpm: number;
  reverbMix: number;
  tracks: number;
}

export interface AudioMappingManifest {
  project: string;
  format: {
    sampleRate: number;
    bitDepth: number;
    channels: number;
    codec: 'PCM_WAV';
  };
  generatedAt: string;
  events: Record<string, AudioMappingSfxEntry | AudioMappingMusicEntry>;
}
