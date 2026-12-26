import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  Flame,
  Layers,
  Music2,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import { computeBgmLoopMetadata } from '../audio/godotMapping';
import {
  DRUM_HIT_CHOICES,
  MELODIC_NOTE_CHOICES,
  WAVEFORM_OPTIONS,
  midiToNoteName,
} from '../audio/presets';
import {
  AdaptiveBgmController,
  BgmStemMode,
  cycleStepNote,
  getStepDurationSeconds,
  isTrackAudible,
  renderBgmSceneToWav,
  toggleSequencerStep,
  triggerBgmTrackStep,
} from '../audio/sequencerEngine';
import { getSharedAudioContext, getSharedMasterInput } from '../audio/synthEngine';
import {
  BgmScene,
  BgmSceneId,
  SampleRateOption,
  SequencerTrack,
  WaveformType,
} from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';
import { WaveformVisualizer } from './WaveformVisualizer';

interface DynamicMusicComposerViewProps {
  scenes: BgmScene[];
  selectedSceneId: BgmSceneId;
  sampleRate: SampleRateOption;
  onSelectSceneId: (id: BgmSceneId) => void;
  onUpdateScene: (id: BgmSceneId, updater: (prev: BgmScene) => BgmScene) => void;
  onResetScene: (id: BgmSceneId) => void;
}

const MELODIC_WAVEFORMS = WAVEFORM_OPTIONS.filter((w) => w.value !== 'noise');

export function DynamicMusicComposerView({
  scenes,
  selectedSceneId,
  sampleRate,
  onSelectSceneId,
  onUpdateScene,
  onResetScene,
}: DynamicMusicComposerViewProps) {
  const activeScene = useMemo(
    () => scenes.find((s) => s.id === selectedSceneId) ?? scenes[0],
    [scenes, selectedSceneId]
  );

  const activeSceneRef = useRef<BgmScene>(activeScene);
  activeSceneRef.current = activeScene;

  const controllerRef = useRef<AdaptiveBgmController | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [exportStatus, setExportStatus] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [editMode, setEditMode] = useState<'toggle' | 'pitch'>('toggle');
  const [brushMelodicNote, setBrushMelodicNote] = useState<number>(60);
  const [brushDrumNote, setBrushDrumNote] = useState<number>(36);

  useEffect(() => {
    const controller = new AdaptiveBgmController(
      () => activeSceneRef.current,
      (step) => setCurrentStep(step)
    );
    controllerRef.current = controller;
    return () => {
      controller.stop();
    };
  }, []);

  const loopMeta = useMemo(() => computeBgmLoopMetadata(activeScene), [activeScene]);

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

  const auditionSingleNote = (track: SequencerTrack, note: number) => {
    try {
      const ctx = getSharedAudioContext();
      triggerBgmTrackStep(
        ctx,
        getSharedMasterInput(),
        null,
        track,
        note,
        ctx.currentTime + 0.005,
        getStepDurationSeconds(activeScene.bpm),
        activeScene.ps2Grit
      );
    } catch {
      // Ignore if audio context cannot start without gesture
    }
  };

  const handleStepClick = (track: SequencerTrack, stepIndex: number) => {
    const isDrum =
      track.instrument === 'industrial_drums' || track.instrument === 'hype_perc';
    onUpdateScene(activeScene.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== track.id) return tr;
        if (editMode === 'pitch') {
          const updated = cycleStepNote(tr, stepIndex);
          const note = updated.steps[stepIndex];
          if (note !== null) auditionSingleNote(updated, note);
          return updated;
        }
        const preferred = isDrum
          ? brushDrumNote
          : tr.instrument === 'analog_bass'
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
    onUpdateScene(activeScene.id, (prev) => ({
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

  const handleTrackPatch = (trackId: string, patch: Partial<SequencerTrack>) => {
    onUpdateScene(activeScene.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => (tr.id === trackId ? { ...tr, ...patch } : tr)),
    }));
  };

  const handleClearPattern = () => {
    onUpdateScene(activeScene.id, (prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => ({ ...tr, steps: tr.steps.map(() => null) })),
    }));
  };

  const handleExportWav = async (stemMode: BgmStemMode) => {
    setIsExporting(true);
    setExportStatus('');
    try {
      const result = await renderBgmSceneToWav(activeScene, sampleRate, stemMode);
      const suffix =
        stemMode === 'full'
          ? ''
          : stemMode === 'base_loop'
            ? '_base_loop'
            : '_hype_layer';
      const filename = `${activeScene.id}${suffix}.wav`;
      triggerFileDownload(result.blob, filename);
      setExportStatus(
        `Esportato ${filename} · Stereo ${sampleRate / 1000} kHz · Seamless 0.000s → ${loopMeta.loop_end_sec.toFixed(3)}s · Picco ${result.limiterReport.outputPeakDbfs.toFixed(1)} dBFS`
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportBothStems = async () => {
    setIsExporting(true);
    setExportStatus('');
    try {
      const base = await renderBgmSceneToWav(activeScene, sampleRate, 'base_loop');
      triggerFileDownload(base.blob, `${activeScene.id}_base_loop.wav`);
      const hype = await renderBgmSceneToWav(activeScene, sampleRate, 'hype_layer');
      triggerFileDownload(hype.blob, `${activeScene.id}_hype_layer.wav`);
      setExportStatus(
        `Esportati stem separati: ${activeScene.id}_base_loop.wav + ${activeScene.id}_hype_layer.wav (Zero-crossing seamless, -1.0 dBFS)`
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5" aria-label="Adaptive BGM Loop Sequencer">
      {/* Top Scene Contexts & Transport */}
      <section className="dark-glass-panel rounded-lg p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Music2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{activeScene.id}</span>
              <span aria-hidden="true">·</span>
              <span>EventBus: {activeScene.eventBusSignal}</span>
              <span aria-hidden="true">·</span>
              <span>Bus Godot: BGM (Stereo)</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 mt-1 text-balance">
              {activeScene.name}
            </h1>
            <p className="text-xs text-slate-400 mt-1">{activeScene.description}</p>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs font-mono tabular-nums text-slate-400">
              <span>{loopMeta.bpm} BPM</span>
              <span aria-hidden="true">·</span>
              <span>{activeScene.scaleName}</span>
              <span aria-hidden="true">·</span>
              <span>
                Seamless Loop {loopMeta.loop_start_sec.toFixed(2)}s → {loopMeta.loop_end_sec.toFixed(3)}s ({activeScene.bars} battute)
              </span>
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
                  Ferma Loop
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Riproduci Loop
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleExportWav('full')}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium rounded-md border border-[#2A364D] bg-[#131925] text-slate-100 hover:bg-[#1B2435] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {isExporting ? 'Rendering...' : 'Esporta Loop .WAV'}
            </button>

            <button
              type="button"
              onClick={handleExportBothStems}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border border-[#2A364D] bg-[#0F141F] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Esporta Stem (Base + Hype)
            </button>
          </div>
        </div>

        {exportStatus && (
          <div className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-3 py-2">
            {exportStatus}
          </div>
        )}

        {/* All 5 Real SLA Scene Presets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5 pt-3 border-t border-[#202939]">
          {scenes.map((scene) => {
            const isSelected = scene.id === activeScene.id;
            return (
              <button
                key={scene.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectSceneId(scene.id)}
                className={`text-left px-3.5 py-3 rounded-md border transition-colors ${
                  isSelected
                    ? 'bg-[#192233] border-amber-500/80 text-slate-100'
                    : 'bg-[#0A0D13] border-[#1E2738] text-slate-300 hover:bg-[#131A27]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold truncate ${
                      isSelected ? 'text-amber-400' : 'text-slate-100'
                    }`}
                  >
                    {scene.name}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {scene.bpm} BPM
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1 truncate">
                  {scene.contextLabel}
                </div>
                <div className="text-[10px] font-mono text-slate-500 mt-1 truncate">
                  {scene.id}
                </div>
              </button>
            );
          })}
        </div>

        {/* Global Sequencer Parameters + Hype Layer & Separate Stems Toggle */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end pt-2">
          <div className="lg:col-span-3 flex flex-col gap-1">
            <div className="flex items-baseline justify-between">
              <label htmlFor="bgm-bpm" className="text-xs font-medium text-slate-300">
                Tempo (BPM)
              </label>
              <span className="font-mono tabular-nums text-xs text-amber-400">
                {activeScene.bpm} BPM
              </span>
            </div>
            <input
              id="bgm-bpm"
              type="range"
              min={68}
              max={185}
              step={1}
              value={activeScene.bpm}
              onChange={(e) =>
                onUpdateScene(activeScene.id, (prev) => ({
                  ...prev,
                  bpm: Number(e.target.value),
                }))
              }
              className="studio-slider w-full"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col gap-1">
            <div className="flex items-baseline justify-between">
              <label htmlFor="bgm-ps2-grit" className="text-xs font-medium text-slate-300">
                Filtro PS2 Grit
              </label>
              <span className="font-mono tabular-nums text-xs text-amber-400">
                {Math.round(activeScene.ps2Grit * 100)}%
              </span>
            </div>
            <input
              id="bgm-ps2-grit"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={activeScene.ps2Grit}
              onChange={(e) =>
                onUpdateScene(activeScene.id, (prev) => ({
                  ...prev,
                  ps2Grit: Number(e.target.value),
                }))
              }
              className="studio-slider w-full"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col gap-1">
            <div className="flex items-baseline justify-between">
              <label htmlFor="bgm-reverb" className="text-xs font-medium text-slate-300">
                Riverbero Bunker
              </label>
              <span className="font-mono tabular-nums text-xs text-amber-400">
                {Math.round(activeScene.reverb * 100)}%
              </span>
            </div>
            <input
              id="bgm-reverb"
              type="range"
              min={0}
              max={0.9}
              step={0.02}
              value={activeScene.reverb}
              onChange={(e) =>
                onUpdateScene(activeScene.id, (prev) => ({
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
              aria-pressed={activeScene.hypeActive}
              onClick={() =>
                onUpdateScene(activeScene.id, (prev) => ({
                  ...prev,
                  hypeActive: !prev.hypeActive,
                }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                activeScene.hypeActive
                  ? 'border-rose-500/80 bg-rose-500/15 text-rose-300'
                  : 'border-[#263248] bg-[#0B0E14] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              Hype Layer (HP&lt;25% / JP=100): {activeScene.hypeActive ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              aria-pressed={activeScene.exportSeparateStems}
              onClick={() =>
                onUpdateScene(activeScene.id, (prev) => ({
                  ...prev,
                  exportSeparateStems: !prev.exportSeparateStems,
                }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                activeScene.exportSeparateStems
                  ? 'border-amber-500/70 bg-amber-500/10 text-amber-300'
                  : 'border-[#263248] text-slate-400 hover:text-slate-200'
              }`}
            >
              Stem nel .ZIP: {activeScene.exportSeparateStems ? 'Sì' : 'No'}
            </button>

            <button
              type="button"
              onClick={() => onResetScene(activeScene.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-300 hover:bg-[#192233] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={handleClearPattern}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-300 hover:bg-[#192233] transition-colors whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              Pulisci
            </button>
          </div>
        </div>
      </section>

      {/* Live Master Analyzer for BGM Monitoring */}
      <WaveformVisualizer
        isLiveStream={isPlaying}
        sampleRate={sampleRate}
        title="Master Bus BGM · Spettro / Oscilloscopio Live & Limiter -1.0 dBFS"
      />

      {/* Multi-Track FM / Industrial Sequencer Grid */}
      <section
        aria-label="Sequencer Industriale a 16 Step"
        className="dark-glass-panel rounded-lg overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[#202939] bg-[#0B0E15] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-slate-300">Modalità clic:</span>
            <div className="inline-flex p-0.5 bg-[#080A0E] border border-[#1E2738] rounded-md">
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

            <label className="flex items-center gap-2 text-xs text-slate-400">
              <span>Battute loop</span>
              <select
                aria-label="Numero di battute del loop seamless"
                value={activeScene.bars}
                onChange={(e) =>
                  onUpdateScene(activeScene.id, (prev) => ({
                    ...prev,
                    bars: Number(e.target.value),
                  }))
                }
                className="px-2 py-1 font-mono text-xs bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                <option value={1}>1 battuta</option>
                <option value={2}>2 battute</option>
                <option value={4}>4 battute</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Nota FM/Synth</span>
              <select
                aria-label="Nota melodica pennello"
                value={brushMelodicNote}
                onChange={(e) => setBrushMelodicNote(Number(e.target.value))}
                className="px-2 py-1 font-mono text-xs bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                {MELODIC_NOTE_CHOICES.map((n) => (
                  <option key={n.midi} value={n.midi}>
                    {n.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-slate-400">
              <span>Kit Industriale</span>
              <select
                aria-label="Colpo batteria industriale pennello"
                value={brushDrumNote}
                onChange={(e) => setBrushDrumNote(Number(e.target.value))}
                className="px-2 py-1 font-mono text-xs bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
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

        <div className="overflow-x-auto">
          <div className="min-w-[900px] p-4 flex flex-col gap-2">
            {/* Step Ruler */}
            <div className="grid grid-cols-[224px_1fr] gap-3 items-center">
              <div className="text-xs font-medium text-slate-400 pl-1 whitespace-nowrap">
                Tracce ({activeScene.tracks.length}) · Clic dx: nota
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

            {activeScene.tracks.map((track) => {
              const audible = isTrackAudible(
                track,
                activeScene.tracks,
                activeScene.hypeActive
              );
              const isDrum =
                track.instrument === 'industrial_drums' ||
                track.instrument === 'hype_perc';
              const isHypeTrack = track.layer === 'hype';

              return (
                <div
                  key={track.id}
                  className={`grid grid-cols-[224px_1fr] gap-3 items-center py-2 px-2.5 rounded-md border transition-opacity ${
                    isHypeTrack
                      ? activeScene.hypeActive
                        ? 'border-rose-500/40 bg-rose-950/15'
                        : 'border-[#1A2232] bg-[#0B0E14] opacity-40'
                      : 'border-[#1B2434] bg-[#0C1018]'
                  } ${!audible && (!isHypeTrack || activeScene.hypeActive) ? 'opacity-45' : ''}`}
                >
                  <div className="flex flex-col gap-1.5 pr-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`text-xs font-semibold truncate ${
                          isHypeTrack ? 'text-rose-300' : 'text-slate-100'
                        }`}
                      >
                        {track.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Mute ${track.name}`}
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
                          aria-label={`Solo ${track.name}`}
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
                          aria-label={`Forma d'onda ${track.name}`}
                          value={track.waveform}
                          onChange={(e) =>
                            handleTrackPatch(track.id, {
                              waveform: e.target.value as WaveformType,
                            })
                          }
                          className="w-24 px-1.5 py-1 text-[11px] bg-[#080A0E] border border-[#263248] rounded text-slate-300 focus:border-amber-500 focus:outline-none"
                        >
                          {MELODIC_WAVEFORMS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="w-24 text-[11px] font-mono text-slate-500">
                          {isHypeTrack ? 'Hype Kit' : 'Ind. Kit'}
                        </span>
                      )}

                      <input
                        type="range"
                        aria-label={`Volume ${track.name}`}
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

                  <div className="grid grid-cols-16 gap-1">
                    {track.steps.map((note, stepIdx) => {
                      const isActive = note !== null;
                      const isPlayhead = currentStep === stepIdx;
                      const isBarStart = stepIdx % 4 === 0;
                      const noteLabel = isActive ? midiToNoteName(note, isDrum) : '';

                      const activeStyle = isHypeTrack
                        ? isPlayhead
                          ? 'bg-rose-400 border-rose-100 text-slate-950 font-semibold scale-[1.03]'
                          : 'bg-rose-500/85 border-rose-400/80 text-white hover:bg-rose-400'
                        : isPlayhead
                          ? 'bg-amber-300 border-amber-100 text-slate-950 font-semibold scale-[1.03]'
                          : 'bg-amber-500/90 border-amber-400/80 text-slate-950 hover:bg-amber-400';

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
                          className={`h-10 rounded text-[11px] font-mono tabular-nums font-medium border transition-all focus-visible:outline-2 focus-visible:outline-amber-400 ${
                            isActive
                              ? activeStyle
                              : isPlayhead
                                ? 'bg-[#1D273B] border-amber-500/60 text-slate-400'
                                : isBarStart
                                  ? 'bg-[#141B29] border-[#263248] text-slate-500 hover:border-slate-500'
                                  : 'bg-[#0E131D] border-[#1A2232] text-slate-600 hover:border-slate-600'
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
    </div>
  );
}
