import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Layers,
  Play,
  RotateCcw,
  Sliders,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  getSfxGodotResPath,
  sanitizeEventBusSignal,
} from '../audio/godotMapping';
import {
  FILTER_OPTIONS,
  SFX_CATEGORY_LABELS,
  SFX_GODOT_BUSES,
  WAVEFORM_OPTIONS,
  createThreeSfxVariants,
} from '../audio/presets';
import { playSfxLive, renderSfxToWav } from '../audio/synthEngine';
import {
  FilterMode,
  SampleRateOption,
  SfxCategory,
  SfxGodotBus,
  SfxParams,
  SfxPresetId,
  SfxVariant,
  WaveformType,
} from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';
import { WaveformVisualizer } from './WaveformVisualizer';

interface SfxSynthesizerViewProps {
  sfxList: SfxParams[];
  selectedId: SfxPresetId;
  sampleRate: SampleRateOption;
  onSelectId: (id: SfxPresetId) => void;
  onUpdateSfx: (id: SfxPresetId, patch: Partial<SfxParams>) => void;
  onResetSfx: (id: SfxPresetId) => void;
}

interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
}

function SliderControl({
  id,
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
}: SliderControlProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-slate-300">
          {label}
        </label>
        <span className="font-mono tabular-nums text-xs text-amber-400">
          {displayValue}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
}

export function SfxSynthesizerView({
  sfxList,
  selectedId,
  sampleRate,
  onSelectId,
  onUpdateSfx,
  onResetSfx,
}: SfxSynthesizerViewProps) {
  const activeSfx = useMemo(
    () => sfxList.find((item) => item.id === selectedId) ?? sfxList[0],
    [sfxList, selectedId]
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | SfxCategory>('all');
  const [playTriggerId, setPlayTriggerId] = useState(0);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [lastExportNote, setLastExportNote] = useState('');
  const [variantSeedCounter, setVariantSeedCounter] = useState(1);
  const [signalDraft, setSignalDraft] = useState(activeSfx.eventBusSignal);
  const [signalError, setSignalError] = useState('');

  useEffect(() => {
    setSignalDraft(activeSfx.eventBusSignal);
    setSignalError('');
    setLastExportNote('');
  }, [activeSfx.id, activeSfx.eventBusSignal]);

  const filteredPresets = useMemo(() => {
    if (categoryFilter === 'all') return sfxList;
    return sfxList.filter((item) => item.category === categoryFilter);
  }, [sfxList, categoryFilter]);

  const handleAudition = useCallback(
    (target: SfxParams, variant?: SfxVariant) => {
      playSfxLive(target, variant);
      if (target.id === activeSfx.id) {
        setPlayTriggerId((prev) => prev + 1);
      }
    },
    [activeSfx.id]
  );

  // Spacebar shortcut for rapid combat auditioning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleAudition(activeSfx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSfx, handleAudition]);

  const handleExportSingleWav = async (variant?: SfxVariant) => {
    setIsExportingWav(true);
    try {
      const result = await renderSfxToWav(activeSfx, sampleRate, variant);
      const filename = variant ? variant.filename : `${activeSfx.id}.wav`;
      triggerFileDownload(result.blob, filename);
      setLastExportNote(
        `Esportato ${filename} (${result.channels === 1 ? 'Mono' : 'Stereo'}, ${sampleRate / 1000} kHz, picco ${result.limiterReport.outputPeakDbfs.toFixed(1)} dBFS)`
      );
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleGenerateVariants = () => {
    const nextSeed = variantSeedCounter + 1;
    setVariantSeedCounter(nextSeed);
    const variants = createThreeSfxVariants(activeSfx.id, nextSeed);
    onUpdateSfx(activeSfx.id, { variants });
    // Audition variant 01 immediately
    handleAudition(activeSfx, variants[0]);
  };

  const handleClearVariants = () => {
    onUpdateSfx(activeSfx.id, { variants: [] });
  };

  const handleSignalInputChange = (value: string) => {
    setSignalDraft(value);
    const trimmed = value.trim();
    if (!trimmed) {
      setSignalError('Inserisci un segnale EventBus.gd valido (es. combat.hit_heavy).');
      return;
    }
    setSignalError('');
    if (!/[._-]$/.test(trimmed)) {
      onUpdateSfx(activeSfx.id, {
        eventBusSignal: sanitizeEventBusSignal(trimmed, `sfx.${activeSfx.id}`),
      });
    }
  };

  const handleSignalBlur = () => {
    const cleaned = sanitizeEventBusSignal(signalDraft, `sfx.${activeSfx.id}`);
    setSignalDraft(cleaned);
    setSignalError('');
    onUpdateSfx(activeSfx.id, { eventBusSignal: cleaned });
  };

  const resPathPreview = getSfxGodotResPath(activeSfx);

  return (
    <section
      aria-label="Combat & Terminal SFX Synthesizer"
      className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
    >
      {/* Left Rail: 19 SLA Presets grouped by Category */}
      <aside className="lg:col-span-3 dark-glass-panel rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-3.5 border-b border-[#222C3C]">
          <h2 className="text-sm font-semibold text-slate-100">Preset SLA (19)</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            The Slaughter~out!? · EventBus SFX
          </p>

          <div
            role="group"
            aria-label="Filtra preset per categoria"
            className="grid grid-cols-2 gap-1 mt-3 p-1 bg-[#080A0E] rounded-md border border-[#1E2738]"
          >
            {(
              [
                ['all', 'Tutti (19)'],
                ['combat', 'Combat (9)'],
                ['training_ui', 'UI & Drill (7)'],
                ['arena_prop', 'Arena (3)'],
              ] as const
            ).map(([key, label]) => {
              const active = categoryFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(key)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1D273A] text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <ul
          className="divide-y divide-[#1A2232] max-h-[600px] overflow-y-auto"
          role="list"
        >
          {filteredPresets.map((preset) => {
            const isSelected = preset.id === activeSfx.id;
            return (
              <li
                key={preset.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                  isSelected ? 'bg-[#1A2334]' : 'hover:bg-[#141B27]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectId(preset.id)}
                  aria-pressed={isSelected}
                  className="flex-1 text-left min-w-0 py-1 px-1 rounded focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <div
                    className={`text-xs font-semibold truncate ${
                      isSelected ? 'text-amber-400' : 'text-slate-100'
                    }`}
                  >
                    {preset.id}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    {preset.godotBus} · {preset.is3dSpatial ? 'Mono 3D' : 'Stereo'}
                    {preset.variants.length > 0 ? ' · x3' : ''}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleAudition(preset)}
                  aria-label={`Ascolta subito ${preset.id}`}
                  className="shrink-0 w-8 h-8 flex items-center justify-center rounded border border-[#283449] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Center Stage: Analyzer + Multi-Layer Synthesizer */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-400">
              {SFX_CATEGORY_LABELS[activeSfx.category]} · {activeSfx.eventBusSignal}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 mt-0.5 text-balance">
              {activeSfx.name}
            </h1>
            <p className="text-xs text-slate-400 mt-1">{activeSfx.description}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleAudition(activeSfx)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Volume2 className="w-4 h-4" />
              Ascolta SFX
            </button>
            <button
              type="button"
              onClick={() => handleExportSingleWav()}
              disabled={isExportingWav}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium rounded-md border border-[#2A364D] bg-[#131925] text-slate-100 hover:bg-[#1B2435] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {isExportingWav ? 'Export...' : 'Esporta .WAV'}
            </button>
          </div>
        </div>

        {lastExportNote && (
          <div className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-3 py-2">
            {lastExportNote}
          </div>
        )}

        <WaveformVisualizer
          params={activeSfx}
          playTriggerId={playTriggerId}
          sampleRate={sampleRate}
        />

        {/* Multi-Layer DSP Controls */}
        <div className="dark-glass-panel rounded-lg p-5 flex flex-col gap-5">
          {/* Layer 1: Primary Oscillator & Sub Punch */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-semibold text-slate-200">
                Oscillatore &amp; Sub Punch
              </span>
              <button
                type="button"
                onClick={() => onResetSfx(activeSfx.id)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-amber-400 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Ripristina preset
              </button>
            </div>
            <div
              role="group"
              aria-label="Forma d'onda"
              className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 bg-[#080A0E] rounded-md border border-[#1E2738] mb-4"
            >
              {WAVEFORM_OPTIONS.map((opt) => {
                const active = activeSfx.waveform === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onUpdateSfx(activeSfx.id, { waveform: opt.value as WaveformType })
                    }
                    className={`px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#161D2B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
              <SliderControl
                id="sfx-freq-start"
                label="Frequenza iniziale"
                value={activeSfx.frequency}
                min={40}
                max={2600}
                step={5}
                displayValue={`${Math.round(activeSfx.frequency)} Hz`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { frequency: v })}
              />
              <SliderControl
                id="sfx-freq-end"
                label="Frequenza finale"
                value={activeSfx.endFrequency}
                min={20}
                max={2600}
                step={5}
                displayValue={`${Math.round(activeSfx.endFrequency)} Hz`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { endFrequency: v })}
              />
              <SliderControl
                id="sfx-sub-mix"
                label="Sub / Punch Layer"
                value={activeSfx.subMix}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(activeSfx.subMix * 100)}%`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { subMix: v })}
              />
              <SliderControl
                id="sfx-sub-freq"
                label="Frequenza Sub Body"
                value={activeSfx.subFreq}
                min={35}
                max={220}
                step={1}
                displayValue={`${Math.round(activeSfx.subFreq)} Hz`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { subFreq: v })}
              />
            </div>
          </div>

          {/* Layer 2: Filtered Noise + Transient Shaper + Envelope */}
          <div className="pt-4 border-t border-[#202939]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-slate-200">
                Noise Filtrato, Transient Shaper &amp; Inviluppo
              </span>
              <div
                role="group"
                aria-label="Tipo filtro"
                className="inline-flex p-0.5 bg-[#080A0E] border border-[#1E2738] rounded"
              >
                {FILTER_OPTIONS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={activeSfx.filterType === f.value}
                    onClick={() =>
                      onUpdateSfx(activeSfx.id, { filterType: f.value as FilterMode })
                    }
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      activeSfx.filterType === f.value
                        ? 'bg-[#1D273A] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
              <SliderControl
                id="sfx-noise-mix"
                label="Mix Rumore"
                value={activeSfx.noiseMix}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(activeSfx.noiseMix * 100)}%`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { noiseMix: v })}
              />
              <SliderControl
                id="sfx-transient"
                label="Transient Punch"
                value={activeSfx.transientPunch}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(activeSfx.transientPunch * 100)}%`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { transientPunch: v })}
              />
              <SliderControl
                id="sfx-filter-cutoff"
                label="Cutoff Filtro"
                value={activeSfx.filterCutoff}
                min={150}
                max={12000}
                step={50}
                displayValue={`${Math.round(activeSfx.filterCutoff)} Hz`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { filterCutoff: v })}
              />
              <SliderControl
                id="sfx-decay"
                label="Decadimento"
                value={activeSfx.decay}
                min={0.03}
                max={1.8}
                step={0.01}
                displayValue={`${Math.round(activeSfx.decay * 1000)} ms`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { decay: v })}
              />
            </div>
          </div>

          {/* Layer 3: PS2 Bitcrusher + Reverb & Delay */}
          <div className="pt-4 border-t border-[#202939]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-slate-200">
                PS2 Lo-Fi Bitcrusher &amp; Spazio (Riverbero / Delay)
              </span>
              <button
                type="button"
                aria-pressed={activeSfx.ps2GritEnabled}
                onClick={() =>
                  onUpdateSfx(activeSfx.id, { ps2GritEnabled: !activeSfx.ps2GritEnabled })
                }
                className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                  activeSfx.ps2GritEnabled
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
                    : 'border-[#263248] text-slate-400 hover:text-slate-200'
                }`}
              >
                PS2 Grit: {activeSfx.ps2GritEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3.5">
              {activeSfx.ps2GritEnabled && (
                <>
                  <SliderControl
                    id="sfx-bitdepth"
                    label="Bitcrusher Depth"
                    value={activeSfx.bitDepth}
                    min={4}
                    max={16}
                    step={1}
                    displayValue={`${activeSfx.bitDepth} bit`}
                    onChange={(v) => onUpdateSfx(activeSfx.id, { bitDepth: v })}
                  />
                  <SliderControl
                    id="sfx-sr-reduce"
                    label="Decimazione SR"
                    value={activeSfx.sampleRateReduction}
                    min={1}
                    max={10}
                    step={1}
                    displayValue={`${activeSfx.sampleRateReduction}×`}
                    onChange={(v) => onUpdateSfx(activeSfx.id, { sampleRateReduction: v })}
                  />
                </>
              )}
              <SliderControl
                id="sfx-reverb"
                label="Riverbero (Wet)"
                value={activeSfx.reverb}
                min={0}
                max={1}
                step={0.01}
                displayValue={`${Math.round(activeSfx.reverb * 100)}%`}
                onChange={(v) => onUpdateSfx(activeSfx.id, { reverb: v })}
              />
              <SliderControl
                id="sfx-delay-time"
                label="Delay Slapback"
                value={activeSfx.delayTime}
                min={0}
                max={0.35}
                step={0.01}
                displayValue={
                  activeSfx.delayTime > 0
                    ? `${Math.round(activeSfx.delayTime * 1000)} ms`
                    : 'Off'
                }
                onChange={(v) =>
                  onUpdateSfx(activeSfx.id, {
                    delayTime: v,
                    delayFeedback: v > 0 && activeSfx.delayFeedback === 0 ? 0.22 : activeSfx.delayFeedback,
                  })
                }
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right Rail: Godot 4.8 Engine Configuration & x3 Anti-Machine-Gun Variants */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        {/* Godot 4.8 Per-Sound Bus & Spatialization Config */}
        <div className="dark-glass-panel rounded-lg p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-[#202939] pb-3">
            <Sliders className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Configurazione Godot 4.8
              </h2>
              <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                {resPathPreview}
              </p>
            </div>
          </div>

          {/* Godot Audio Bus */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Bus Audio Godot
            </span>
            <div
              role="group"
              aria-label="Bus Audio Godot"
              className="grid grid-cols-3 gap-1 p-1 bg-[#080A0E] border border-[#1E2738] rounded-md"
            >
              {SFX_GODOT_BUSES.map((bus) => {
                const active = activeSfx.godotBus === bus;
                return (
                  <button
                    key={bus}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onUpdateSfx(activeSfx.id, { godotBus: bus as SfxGodotBus })
                    }
                    className={`py-1.5 text-xs font-mono font-medium rounded transition-colors ${
                      active
                        ? 'bg-[#1D273A] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {bus}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Volume in dB (-24 to 0 dB) */}
          <SliderControl
            id="godot-volume-db"
            label="Volume Godot (dB)"
            value={activeSfx.volumeDb}
            min={-24}
            max={0}
            step={0.5}
            displayValue={`${activeSfx.volumeDb.toFixed(1)} dB`}
            onChange={(v) => onUpdateSfx(activeSfx.id, { volumeDb: v })}
          />

          {/* pitch_min / pitch_max */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="godot-pitch-min"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                pitch_min
              </label>
              <input
                id="godot-pitch-min"
                type="number"
                min={0.5}
                max={1.5}
                step={0.01}
                value={activeSfx.pitchMin}
                onChange={(e) => {
                  const val = Math.max(0.5, Math.min(activeSfx.pitchMax, Number(e.target.value)));
                  onUpdateSfx(activeSfx.id, { pitchMin: Number(val.toFixed(2)) });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="godot-pitch-max"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                pitch_max
              </label>
              <input
                id="godot-pitch-max"
                type="number"
                min={0.5}
                max={2.0}
                step={0.01}
                value={activeSfx.pitchMax}
                onChange={(e) => {
                  const val = Math.max(activeSfx.pitchMin, Math.min(2.0, Number(e.target.value)));
                  onUpdateSfx(activeSfx.id, { pitchMax: Number(val.toFixed(2)) });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* is_3d_spatial (Mono/Stereo) + max_polyphony */}
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <span className="block text-xs font-medium text-slate-300 mb-1">
                is_3d_spatial
              </span>
              <button
                type="button"
                aria-pressed={activeSfx.is3dSpatial}
                onClick={() =>
                  onUpdateSfx(activeSfx.id, { is3dSpatial: !activeSfx.is3dSpatial })
                }
                className={`w-full px-2.5 py-1.5 text-xs font-mono rounded border transition-colors whitespace-nowrap ${
                  activeSfx.is3dSpatial
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
                    : 'border-[#263248] bg-[#080A0E] text-slate-300'
                }`}
              >
                {activeSfx.is3dSpatial ? 'true · Mono' : 'false · Stereo'}
              </button>
            </div>
            <div>
              <label
                htmlFor="godot-polyphony"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                max_polyphony
              </label>
              <input
                id="godot-polyphony"
                type="number"
                min={1}
                max={16}
                step={1}
                value={activeSfx.maxPolyphony}
                onChange={(e) =>
                  onUpdateSfx(activeSfx.id, {
                    maxPolyphony: Math.max(1, Math.min(16, Math.round(Number(e.target.value) || 1))),
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#080A0E] border border-[#263248] rounded text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* EventBus.gd Signal */}
          <div>
            <label
              htmlFor="godot-eventbus-signal"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Segnale EventBus.gd
            </label>
            <input
              id="godot-eventbus-signal"
              type="text"
              value={signalDraft}
              onChange={(e) => handleSignalInputChange(e.target.value)}
              onBlur={handleSignalBlur}
              placeholder="es. combat.hit_heavy"
              className="w-full px-3 py-2 text-xs font-mono bg-[#080A0E] border border-[#263248] rounded text-amber-300 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            {signalError && (
              <p role="alert" className="text-xs text-rose-400 mt-1">
                {signalError}
              </p>
            )}
          </div>
        </div>

        {/* Anti-Machine-Gun Variants Generator (x3) */}
        <div className="dark-glass-panel rounded-lg p-5 flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Varianti Combat (x3)
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Micro-variazioni pitch/timbro anti-effetto mitragliatrice
                </p>
              </div>
            </div>
            {activeSfx.variants.length > 0 && (
              <button
                type="button"
                onClick={handleClearVariants}
                aria-label="Rimuovi varianti generate"
                className="p-1.5 rounded border border-[#263248] text-slate-400 hover:text-rose-400 hover:border-rose-500/50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleGenerateVariants}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md border border-amber-500/70 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Genera Varianti (x3)
          </button>

          {activeSfx.variants.length === 0 ? (
            <p className="text-xs text-slate-500 leading-relaxed">
              Nessuna variante attiva per <span className="font-mono text-slate-300">{activeSfx.id}</span>.
              Premi &ldquo;Genera Varianti (x3)&rdquo; per creare{' '}
              <span className="font-mono text-slate-400">_01.wav</span>,{' '}
              <span className="font-mono text-slate-400">_02.wav</span> e{' '}
              <span className="font-mono text-slate-400">_03.wav</span> pronti nel bundle Godot.
            </p>
          ) : (
            <ul className="divide-y divide-[#1E2738] border border-[#1E2738] rounded-md bg-[#080A0E]">
              {activeSfx.variants.map((variant) => (
                <li
                  key={variant.suffix}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-medium text-slate-100 truncate">
                      {variant.filename}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      Pitch {Math.round(variant.pitchFactor * 100)}% · Cutoff{' '}
                      {Math.round(variant.cutoffFactor * 100)}%
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAudition(activeSfx, variant)}
                      aria-label={`Ascolta variante ${variant.filename}`}
                      className="w-8 h-8 inline-flex items-center justify-center rounded border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportSingleWav(variant)}
                      aria-label={`Scarica variante ${variant.filename}`}
                      className="w-8 h-8 inline-flex items-center justify-center rounded border border-[#263248] text-slate-300 hover:text-slate-100 hover:bg-[#192233] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
