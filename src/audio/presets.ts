import { MusicTheme, SfxParams, SfxPresetId, WaveformType } from './types';

export const WAVEFORM_OPTIONS: { value: WaveformType; label: string }[] = [
  { value: 'sine', label: 'Sinusoide' },
  { value: 'square', label: 'Quadra' },
  { value: 'sawtooth', label: 'Dente di sega' },
  { value: 'triangle', label: 'Triangolare' },
  { value: 'noise', label: 'Rumore' },
];

export const DEFAULT_SFX_PRESETS: SfxParams[] = [
  {
    id: 'jump',
    name: 'Salto',
    description: 'Salto elastico con sweep di frequenza ascendente e attacco immediato.',
    gameEvent: 'player.jump',
    waveform: 'square',
    frequency: 230,
    endFrequency: 690,
    attack: 0.006,
    decay: 0.22,
    reverb: 0.14,
    reverbDecay: 0.45,
    filterCutoff: 3400,
    noiseMix: 0.04,
    volume: 0.72,
  },
  {
    id: 'shoot',
    name: 'Sparo',
    description: 'Impulso energetico con transiente rumoroso e rapido calo di intonazione.',
    gameEvent: 'weapon.shoot',
    waveform: 'sawtooth',
    frequency: 1120,
    endFrequency: 115,
    attack: 0.002,
    decay: 0.17,
    reverb: 0.18,
    reverbDecay: 0.55,
    filterCutoff: 4200,
    noiseMix: 0.36,
    volume: 0.78,
  },
  {
    id: 'damage',
    name: 'Danno subito',
    description: 'Impatto ruvido a bassa frequenza con saturazione di rumore.',
    gameEvent: 'player.damage',
    waveform: 'sawtooth',
    frequency: 250,
    endFrequency: 58,
    attack: 0.003,
    decay: 0.28,
    reverb: 0.22,
    reverbDecay: 0.6,
    filterCutoff: 1550,
    noiseMix: 0.42,
    volume: 0.82,
  },
  {
    id: 'pickup',
    name: 'Raccolta oggetto',
    description: 'Segnale cristallino brillante con salto di ottava positivo.',
    gameEvent: 'item.pickup',
    waveform: 'triangle',
    frequency: 587,
    endFrequency: 1175,
    attack: 0.005,
    decay: 0.32,
    reverb: 0.32,
    reverbDecay: 0.85,
    filterCutoff: 6800,
    noiseMix: 0.0,
    volume: 0.75,
  },
  {
    id: 'explosion',
    name: 'Esplosione',
    description: 'Deflagrazione profonda a spettro filtrato con coda riverberata estesa.',
    gameEvent: 'world.explosion',
    waveform: 'noise',
    frequency: 135,
    endFrequency: 28,
    attack: 0.004,
    decay: 0.95,
    reverb: 0.46,
    reverbDecay: 1.5,
    filterCutoff: 980,
    noiseMix: 0.85,
    volume: 0.88,
  },
  {
    id: 'footstep',
    name: 'Passi',
    description: 'Contatto breve e percussivo su superficie compatta con leggera ambienza.',
    gameEvent: 'player.footstep',
    waveform: 'triangle',
    frequency: 165,
    endFrequency: 68,
    attack: 0.002,
    decay: 0.085,
    reverb: 0.16,
    reverbDecay: 0.32,
    filterCutoff: 1250,
    noiseMix: 0.52,
    volume: 0.65,
  },
];

export const DEFAULT_SFX_BY_ID: Record<SfxPresetId, SfxParams> =
  DEFAULT_SFX_PRESETS.reduce((acc, preset) => {
    acc[preset.id] = preset;
    return acc;
  }, {} as Record<SfxPresetId, SfxParams>);

export const MELODIC_NOTE_CHOICES: { midi: number; label: string }[] = [
  { midi: 36, label: 'C2' },
  { midi: 38, label: 'D2' },
  { midi: 39, label: 'D#2' },
  { midi: 41, label: 'F2' },
  { midi: 43, label: 'G2' },
  { midi: 45, label: 'A2' },
  { midi: 46, label: 'A#2' },
  { midi: 48, label: 'C3' },
  { midi: 50, label: 'D3' },
  { midi: 51, label: 'D#3' },
  { midi: 53, label: 'F3' },
  { midi: 55, label: 'G3' },
  { midi: 57, label: 'A3' },
  { midi: 58, label: 'A#3' },
  { midi: 60, label: 'C4' },
  { midi: 62, label: 'D4' },
  { midi: 63, label: 'D#4' },
  { midi: 65, label: 'F4' },
  { midi: 67, label: 'G4' },
  { midi: 69, label: 'A4' },
  { midi: 70, label: 'A#4' },
  { midi: 72, label: 'C5' },
  { midi: 74, label: 'D5' },
  { midi: 75, label: 'D#5' },
];

export const DRUM_HIT_CHOICES: { midi: number; label: string; shortLabel: string }[] = [
  { midi: 36, label: 'Cassa (Kick)', shortLabel: 'KCK' },
  { midi: 38, label: 'Rullante (Snare)', shortLabel: 'SNR' },
  { midi: 42, label: 'Hi-Hat chiuso', shortLabel: 'HHC' },
  { midi: 46, label: 'Hi-Hat aperto', shortLabel: 'HHO' },
];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number, isDrum = false): string {
  if (isDrum) {
    const found = DRUM_HIT_CHOICES.find((d) => d.midi === midi);
    return found ? found.shortLabel : 'DRM';
  }
  const octave = Math.floor(midi / 12) - 1;
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${note}${octave}`;
}

export const DEFAULT_MUSIC_THEMES: MusicTheme[] = [
  {
    id: 'exploration',
    name: 'Tema Esplorazione',
    description: 'Loop atmosferico in Do Minore con arpeggi spaziali e pulsazione leggera.',
    gameEvent: 'state.exploration',
    loop: true,
    bpm: 104,
    scaleName: 'Do Minore',
    reverb: 0.34,
    tracks: [
      {
        id: 'exp-lead',
        name: 'Lead Synth',
        instrument: 'lead',
        waveform: 'triangle',
        volume: 0.68,
        muted: false,
        solo: false,
        steps: [60, null, 63, null, 67, null, 65, null, 63, null, 60, null, 62, null, 58, null],
      },
      {
        id: 'exp-bass',
        name: 'Basso',
        instrument: 'bass',
        waveform: 'sine',
        volume: 0.78,
        muted: false,
        solo: false,
        steps: [36, null, null, null, 36, null, null, null, 41, null, null, null, 43, null, null, null],
      },
      {
        id: 'exp-pad',
        name: 'Arpeggio / Pad',
        instrument: 'pad',
        waveform: 'sine',
        volume: 0.48,
        muted: false,
        solo: false,
        steps: [48, null, 55, null, 51, null, 55, null, 53, null, 60, null, 55, null, 58, null],
      },
      {
        id: 'exp-drums',
        name: 'Percussioni',
        instrument: 'drums',
        waveform: 'noise',
        volume: 0.56,
        muted: false,
        solo: false,
        steps: [36, null, 42, null, null, null, 42, null, 36, null, 42, null, 38, null, 46, null],
      },
    ],
  },
  {
    id: 'combat',
    name: 'Tema Combattimento',
    description: 'Sequenza ad alta tensione a 144 BPM con basso incalzante e ritmica serrata.',
    gameEvent: 'state.combat',
    loop: true,
    bpm: 144,
    scaleName: 'Do Minore Armonica',
    reverb: 0.22,
    tracks: [
      {
        id: 'cmb-lead',
        name: 'Lead Synth',
        instrument: 'lead',
        waveform: 'square',
        volume: 0.66,
        muted: false,
        solo: false,
        steps: [60, null, 63, 65, 67, null, 65, 63, 60, 63, 67, null, 70, 67, 65, 62],
      },
      {
        id: 'cmb-bass',
        name: 'Basso',
        instrument: 'bass',
        waveform: 'sawtooth',
        volume: 0.8,
        muted: false,
        solo: false,
        steps: [36, 36, 48, 36, 39, 39, 43, 39, 41, 41, 48, 41, 43, 43, 46, 43],
      },
      {
        id: 'cmb-pad',
        name: 'Arpeggio / Pad',
        instrument: 'pad',
        waveform: 'sawtooth',
        volume: 0.42,
        muted: false,
        solo: false,
        steps: [48, null, 51, null, 55, null, 51, null, 53, null, 56, null, 55, null, 58, null],
      },
      {
        id: 'cmb-drums',
        name: 'Percussioni',
        instrument: 'drums',
        waveform: 'noise',
        volume: 0.78,
        muted: false,
        solo: false,
        steps: [36, 42, 42, 42, 38, 42, 36, 42, 36, 42, 36, 42, 38, 42, 46, 38],
      },
    ],
  },
  {
    id: 'game_over',
    name: 'Game Over',
    description: 'Cadenza discendente drammatica one-shot con lunga coda di riverbero.',
    gameEvent: 'state.game_over',
    loop: false,
    bpm: 82,
    scaleName: 'Do Minore',
    reverb: 0.52,
    tracks: [
      {
        id: 'go-lead',
        name: 'Lead Synth',
        instrument: 'lead',
        waveform: 'triangle',
        volume: 0.72,
        muted: false,
        solo: false,
        steps: [63, null, null, 62, null, null, 60, null, null, 58, null, null, 55, null, null, null],
      },
      {
        id: 'go-bass',
        name: 'Basso',
        instrument: 'bass',
        waveform: 'sine',
        volume: 0.76,
        muted: false,
        solo: false,
        steps: [48, null, null, 46, null, null, 43, null, null, 41, null, null, 36, null, null, null],
      },
      {
        id: 'go-pad',
        name: 'Arpeggio / Pad',
        instrument: 'pad',
        waveform: 'sine',
        volume: 0.45,
        muted: false,
        solo: false,
        steps: [55, null, null, null, 53, null, null, null, 51, null, null, null, 48, null, null, null],
      },
      {
        id: 'go-drums',
        name: 'Percussioni',
        instrument: 'drums',
        waveform: 'noise',
        volume: 0.5,
        muted: false,
        solo: false,
        steps: [36, null, null, null, null, null, 36, null, null, null, null, null, 36, null, null, null],
      },
    ],
  },
];

export function cloneSfxPresets(): SfxParams[] {
  return DEFAULT_SFX_PRESETS.map((p) => ({ ...p }));
}

export function cloneMusicThemes(): MusicTheme[] {
  return DEFAULT_MUSIC_THEMES.map((t) => ({
    ...t,
    tracks: t.tracks.map((tr) => ({
      ...tr,
      steps: [...tr.steps],
    })),
  }));
}
