import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  Music2,
  Play,
  Repeat,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  DRUM_HIT_CHOICES,
  MELODIC_NOTE_CHOICES,
  WAVEFORM_OPTIONS,
  midiToNoteName,
} from '../audio/presets';
import {
  DynamicSequencerController,
  cycleStepNote,
  getStepDurationSeconds,
  isTrackAudible,
  renderMusicThemeToWavBlob,
  setSequencerStepNote,
  toggleSequencerStep,
  triggerTrackStep,
} from '../audio/sequencerEngine';
import { getSharedAudioContext } from '../audio/synthEngine';
import {
  MusicTheme,
  MusicThemeId,
  SequencerTrack,
  SfxParams,
  SfxPresetId,
  WaveformType,
} from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';
import { AudioMappingPanel } from './AudioMappingPanel';

interface DynamicMusicComposerViewProps {
  themes: MusicTheme[];
  sfxList: SfxParams[];
  selectedThemeId: MusicThemeId;
  onSelectThemeId: (id: MusicThemeId) => void;
  onUpdateTheme: (id: MusicThemeId, updater: (prev: MusicTheme) => MusicTheme) => void;
  onResetTheme: (id: MusicThemeId) => void;
  onUpdateSfxEvent: (id: SfxPresetId, gameEvent: string) => void;
}

const MELODIC_WAVEFORMS = WAVEFORM_OPTIONS.filter((w) => w.value !== 'noise');

export function DynamicMusicComposerView({
  themes,
  sfxList,
  selectedThemeId,
  onSelectThemeId,
  onUpdateTheme,
  onResetTheme,
  onUpdateSfxEvent,
}: DynamicMusicComposerViewProps) {
  const activeTheme = useMemo(
    () => themes.find((t) => t.id === selectedThemeId) ?? themes[0],
    [themes, selectedThemeId]
  );

  const activeThemeRef = useRef<MusicTheme>(activeTheme);
  activeThemeRef.current = activeTheme;

  const controllerRef = useRef<DynamicSequencerController | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [exportCycles, setExportCycles] = useState<number>(2);
  const [editMode, setEditMode] = useState<'toggle' | 'pitch'>('toggle');
  const [brushMelodicNote, setBrushMelodicNote] = useState<number>(60);
  const [brushDrumNote, setBrushDrumNote] = useState<number>(36);

  useEffect(() => {
    const controller = new DynamicSequencerController(
      () => activeThemeRef.current,
      (step) => setCurrentStep(step),
      () => {
        setIsPlaying(false);
        setCurrentStep(-1);
      }
    );
    controllerRef.current = controller;
    return () => {
      controller.stop();
    };
  }, []);

  const handleTogglePlay = () => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (isPlaying) {
      controller.stop();
      setIsPlaying(false);
      setCurrentStep(-1);
    } else {
      controller.start();
      setIsPlaying(true);
    }
  };

  const handleSelectThemeAndPlay = (id: MusicThemeId) => {
    onSelectThemeId(id);
    const controller = controllerRef.current;
    if (controller && !isPlaying) {
      window.setTimeout(() => {
        controller.start();
        setIsPlaying(true);
      }, 20);
    }
  };

  const auditionSingleNote = (track: SequencerTrack, note: number) => {
    try {
      const ctx = getSharedAudioContext();
      triggerTrackStep(
        ctx,
        ctx.destination,
        null,
        track,
        note,
        ctx.currentTime + 0.005,
        getStepDurationSeconds(activeTheme.bpm)
      );
    } catch {
      // Audio context may be unavailable in non-interactive headless states
    }
  };

  const handleStepClick = (track: SequencerTrack, stepIndex: number) => {
    onUpdateTheme(activeTheme.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== track.id) return tr;
        if (editMode === 'pitch') {
          const updated = cycleStepNote(tr, stepIndex);
          const note = updated.steps[stepIndex];
          if (note !== null) auditionSingleNote(updated, note);
          return updated;
        }
        const preferred =
          tr.instrument === 'drums'
            ? brushDrumNote
            : tr.instrument === 'bass'
              ? Math.min(brushMelodicNote, 48)
              : brushMelodicNote;
        const updated = toggleSequencerStep(tr, stepIndex, preferred);
        const note = updated.steps[stepIndex];
        if (note !== null) auditionSingleNote(updated, note);
        return updated;
      }),
    }));
  };

  const handleStepRightClick = (
    e: React.MouseEvent,
    track: SequencerTrack,
    stepIndex: number
  ) => {
    e.preventDefault();
    onUpdateTheme(activeTheme.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== track.id) return tr;
        const updated = cycleStepNote(tr, stepIndex);
        const note = updated.steps[stepIndex];
        if (note !== null) auditionSingleNote(updated, note);
        return updated;
      }),
    }));
  };

  const handleClearPattern = () => {
    onUpdateTheme(activeTheme.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => ({
        ...tr,
        steps: tr.steps.map(() => null),
      })),
    }));
  };

  const handleTrackPatch = (trackId: string, patch: Partial<SequencerTrack>) => {
    onUpdateTheme(activeTheme.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => (tr.id === trackId ? { ...tr, ...patch } : tr)),
    }));
  };

  const handleExportThemeWav = async () => {
    setIsExportingWav(true);
    try {
      const blob = await renderMusicThemeToWavBlob(activeTheme, exportCycles);
      triggerFileDownload(blob, `${activeTheme.id}.wav`);
    } finally {
      setIsExportingWav(false);
    }
  };

  const loopDurationSec = (16 * getStepDurationSeconds(activeTheme.bpm)).toFixed(2);

  return (
    <div className="flex flex-col gap-6" aria-label="Dynamic Music Composer">
      {/* Top Adaptive Theme Bar + Transport Controls */}
      <section className="border border-[#1E2738] bg-[#111620] rounded-lg p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Music2 className="w-4 h-4 text-amber-400 shrink-0" />
              <h1 className="text-2xl font-semibold tracking-tight text-slate-50 text-balance">
                {activeTheme.name}
              </h1>
            </div>
            <p className="text-sm text-slate-400 mt-1">{activeTheme.description}</p>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs font-mono tabular-nums text-slate-400">
              <span>{activeTheme.bpm} BPM</span>
              <span aria-hidden="true">·</span>
              <span>{activeTheme.scaleName}</span>
              <span aria-hidden="true">·</span>
              <span>Ciclo {loopDurationSec} s</span>
              <span aria-hidden="true">·</span>
              <span>Evento {activeTheme.gameEvent}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                isPlaying
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  Ferma
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Riproduci
                </>
              )}
            </button>

            <div className="flex items-center rounded-md border border-[#2A364D] bg-[#141B27] overflow-hidden">
              {activeTheme.loop && (
                <select
                  aria-label="Numero di cicli loop per esportazione WAV"
                  value={exportCycles}
                  onChange={(e) => setExportCycles(Number(e.target.value))}
                  className="px-2.5 py-2.5 text-xs font-mono bg-[#0D1119] text-slate-300 border-r border-[#2A364D] focus:outline-none"
                >
                  <option value={1}>1× ciclo</option>
                  <option value={2}>2× cicli</option>
                  <option value={4}>4× cicli</option>
                </select>
              )}
              <button
                type="button"
                onClick={handleExportThemeWav}
                disabled={isExportingWav}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-[#1B2435] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                {isExportingWav ? 'Rendering...' : 'Esporta .WAV'}
              </button>
            </div>
          </div>
        </div>

        {/* Adaptive Theme Selector Row (live switchable during playback) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-[#1E2738]">
          {themes.map((theme) => {
            const isSelected = theme.id === activeTheme.id;
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectThemeId(theme.id)}
                className={`text-left px-4 py-3 rounded-md border transition-colors ${
                  isSelected
                    ? 'bg-[#192233] border-amber-500/80 text-slate-100'
                    : 'bg-[#0D1119] border-[#1E2738] text-slate-300 hover:bg-[#141B28]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      isSelected ? 'text-amber-400' : 'text-slate-100'
                    }`}
                  >
                    {theme.name}
                  </span>
                  <span className="font-mono tabular-nums text-xs text-slate-400">
                    {theme.bpm} BPM
                  </span>
                </div>
                <div className="text-xs font-mono text-slate-400 mt-1 truncate">
                  {theme.gameEvent} · {theme.loop ? 'Loop adattivo' : 'One-shot'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Global Sequencer Controls: BPM, Reverb, Loop, Reset, Clear */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end pt-2">
          <div className="lg:col-span-4 flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="seq-bpm" className="text-xs font-medium text-slate-300">
                Tempo (BPM)
              </label>
              <span className="font-mono tabular-nums text-xs text-amber-400">
                {activeTheme.bpm} BPM
              </span>
            </div>
            <input
              id="seq-bpm"
              type="range"
              min={60}
              max={190}
              step={1}
              value={activeTheme.bpm}
              onChange={(e) =>
                onUpdateTheme(activeTheme.id, (prev) => ({
                  ...prev,
                  bpm: Number(e.target.value),
                }))
              }
              className="studio-slider w-full"
            />
          </div>

          <div className="lg:col-span-3 flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="seq-reverb" className="text-xs font-medium text-slate-300">
                Riverbero Master
              </label>
              <span className="font-mono tabular-nums text-xs text-amber-400">
                {Math.round(activeTheme.reverb * 100)}%
              </span>
            </div>
            <input
              id="seq-reverb"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={activeTheme.reverb}
              onChange={(e) =>
                onUpdateTheme(activeTheme.id, (prev) => ({
                  ...prev,
                  reverb: Number(e.target.value),
                }))
              }
              className="studio-slider w-full"
            />
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              aria-pressed={activeTheme.loop}
              onClick={() =>
                onUpdateTheme(activeTheme.id, (prev) => ({ ...prev, loop: !prev.loop }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                activeTheme.loop
                  ? 'border-amber-500/70 bg-amber-500/10 text-amber-300'
                  : 'border-[#263248] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              {activeTheme.loop ? 'Loop attivo' : 'One-shot'}
            </button>
            <button
              type="button"
              onClick={() => onResetTheme(activeTheme.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-300 hover:bg-[#192233] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Ripristina tema
            </button>
            <button
              type="button"
              onClick={handleClearPattern}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-300 hover:bg-[#192233] transition-colors whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              Pulisci
            </button>
          </div>
        </div>
      </section>

      {/* Center Multi-Track 16-Step Sequencer */}
      <section
        aria-label="Griglia Sequencer a 16 Step"
        className="border border-[#1E2738] bg-[#111620] rounded-lg overflow-hidden"
      >
        {/* Brush / Click Mode Toolbar */}
        <div className="px-4 py-3 border-b border-[#1E2738] bg-[#0D1119] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-slate-300">Modalità clic:</span>
            <div className="inline-flex p-0.5 bg-[#0B0E14] border border-[#1E2738] rounded-md">
              <button
                type="button"
                aria-pressed={editMode === 'toggle'}
                onClick={() => setEditMode('toggle')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  editMode === 'toggle'
                    ? 'bg-[#1D273A] text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Attiva / Disattiva
              </button>
              <button
                type="button"
                aria-pressed={editMode === 'pitch'}
                onClick={() => setEditMode('pitch')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  editMode === 'pitch'
                    ? 'bg-[#1D273A] text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Cambia nota
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Nota pennello</span>
              <select
                aria-label="Nota melodica da inserire negli step"
                value={brushMelodicNote}
                onChange={(e) => setBrushMelodicNote(Number(e.target.value))}
                className="px-2 py-1 font-mono text-xs bg-[#0B0E14] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                {MELODIC_NOTE_CHOICES.map((n) => (
                  <option key={n.midi} value={n.midi}>
                    {n.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-slate-400">
              <span>Colpo batteria</span>
              <select
                aria-label="Suono percussivo da inserire negli step"
                value={brushDrumNote}
                onChange={(e) => setBrushDrumNote(Number(e.target.value))}
                className="px-2 py-1 font-mono text-xs bg-[#0B0E14] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                {DRUM_HIT_CHOICES.map((d) => (
                  <option key={d.midi} value={d.midi}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Scrollable Grid Container (prevents horizontal page overflow on mobile) */}
        <div className="overflow-x-auto">
          <div className="min-w-[880px] p-4 flex flex-col gap-2.5">
            {/* Step Ruler */}
            <div className="grid grid-cols-[210px_1fr] gap-3 items-center">
              <div className="text-xs font-medium text-slate-400 pl-1 whitespace-nowrap">
                Tracce ({activeTheme.tracks.length}) · Clic dx: nota
              </div>
              <div className="grid grid-cols-16 gap-1">
                {Array.from({ length: 16 }, (_, idx) => {
                  const isDownbeat = idx % 4 === 0;
                  const isPlayhead = currentStep === idx;
                  return (
                    <div
                      key={idx}
                      className={`text-center font-mono tabular-nums text-[11px] py-1 rounded ${
                        isPlayhead
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : isDownbeat
                            ? 'text-slate-200 font-medium'
                            : 'text-slate-500'
                      }`}
                    >
                      {idx + 1}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Track Rows */}
            {activeTheme.tracks.map((track) => {
              const audible = isTrackAudible(track, activeTheme.tracks);
              const isDrum = track.instrument === 'drums';
              return (
                <div
                  key={track.id}
                  className={`grid grid-cols-[210px_1fr] gap-3 items-center py-2 px-2 rounded-md border border-[#1A2232] bg-[#0D1119] transition-opacity ${
                    audible ? 'opacity-100' : 'opacity-50'
                  }`}
                >
                  {/* Track Header & Mixer Controls */}
                  <div className="flex flex-col gap-2 pr-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {track.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Mute traccia ${track.name}`}
                          aria-pressed={track.muted}
                          onClick={() => handleTrackPatch(track.id, { muted: !track.muted })}
                          className={`w-6 h-6 text-[11px] font-mono font-semibold rounded border transition-colors ${
                            track.muted
                              ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                              : 'border-[#263248] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          aria-label={`Solo traccia ${track.name}`}
                          aria-pressed={track.solo}
                          onClick={() => handleTrackPatch(track.id, { solo: !track.solo })}
                          className={`w-6 h-6 text-[11px] font-mono font-semibold rounded border transition-colors ${
                            track.solo
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'border-[#263248] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          S
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {!isDrum ? (
                        <select
                          aria-label={`Forma d'onda traccia ${track.name}`}
                          value={track.waveform}
                          onChange={(e) =>
                            handleTrackPatch(track.id, {
                              waveform: e.target.value as WaveformType,
                            })
                          }
                          className="w-24 px-1.5 py-1 text-[11px] bg-[#0B0E14] border border-[#263248] rounded text-slate-300 focus:border-amber-500 focus:outline-none"
                        >
                          {MELODIC_WAVEFORMS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="w-24 text-[11px] font-mono text-slate-500">
                          Synth Kit
                        </span>
                      )}

                      <input
                        type="range"
                        aria-label={`Volume traccia ${track.name}`}
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={track.volume}
                        onChange={(e) =>
                          handleTrackPatch(track.id, { volume: Number(e.target.value) })
                        }
                        className="studio-slider flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  {/* 16 Step Buttons */}
                  <div className="grid grid-cols-16 gap-1">
                    {track.steps.map((note, stepIdx) => {
                      const isActive = note !== null;
                      const isPlayhead = currentStep === stepIdx;
                      const isBarStart = stepIdx % 4 === 0;
                      const noteLabel = isActive ? midiToNoteName(note, isDrum) : '';

                      return (
                        <button
                          key={stepIdx}
                          type="button"
                          aria-label={`${track.name} step ${stepIdx + 1}${
                            isActive ? ` attivo ${noteLabel}` : ' spento'
                          }`}
                          aria-pressed={isActive}
                          onClick={() => handleStepClick(track, stepIdx)}
                          onContextMenu={(e) => handleStepRightClick(e, track, stepIdx)}
                          className={`h-11 rounded text-[11px] font-mono tabular-nums font-medium border transition-all focus-visible:outline-2 focus-visible:outline-amber-400 ${
                            isActive
                              ? isPlayhead
                                ? 'bg-amber-300 border-amber-100 text-slate-950 font-semibold scale-[1.03]'
                                : 'bg-amber-500/90 border-amber-400/80 text-slate-950 hover:bg-amber-400'
                              : isPlayhead
                                ? 'bg-[#1D273B] border-amber-500/60 text-slate-400'
                                : isBarStart
                                  ? 'bg-[#141B29] border-[#263248] text-slate-500 hover:border-slate-500'
                                  : 'bg-[#0F141E] border-[#1B2434] text-slate-600 hover:border-slate-600'
                          }`}
                        >
                          {noteLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Integrated audio_mapping.json Studio Section */}
      <AudioMappingPanel
        sfxList={sfxList}
        themes={themes}
        onUpdateSfxEvent={onUpdateSfxEvent}
        onUpdateThemeEvent={(id, gameEvent) =>
          onUpdateTheme(id, (prev) => ({ ...prev, gameEvent }))
        }
        onSelectThemeAndPlay={handleSelectThemeAndPlay}
      />
    </div>
  );
}
