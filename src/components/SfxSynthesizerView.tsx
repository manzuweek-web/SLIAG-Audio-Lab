import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Play,
  RotateCcw,
  Shuffle,
  Volume2,
} from 'lucide-react';
import {
  generateCSharpSfxCode,
  generateJsSfxCode,
  sanitizeEventKey,
} from '../audio/codeGenerator';
import { DEFAULT_SFX_BY_ID, WAVEFORM_OPTIONS } from '../audio/presets';
import { playSfxLive, renderSfxToWavBlob } from '../audio/synthEngine';
import { SfxParams, SfxPresetId, WaveformType } from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';
import { WaveformVisualizer } from './WaveformVisualizer';

interface SfxSynthesizerViewProps {
  sfxList: SfxParams[];
  selectedId: SfxPresetId;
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
    <div className="flex flex-col gap-1.5">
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
  onSelectId,
  onUpdateSfx,
  onResetSfx,
}: SfxSynthesizerViewProps) {
  const activeSfx = useMemo(
    () => sfxList.find((item) => item.id === selectedId) ?? sfxList[0],
    [sfxList, selectedId]
  );

  const [codeLang, setCodeLang] = useState<'js' | 'csharp'>('js');
  const [playTriggerId, setPlayTriggerId] = useState(0);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [eventDraft, setEventDraft] = useState(activeSfx.gameEvent);
  const [eventError, setEventError] = useState('');

  useEffect(() => {
    setEventDraft(activeSfx.gameEvent);
    setEventError('');
  }, [activeSfx.id, activeSfx.gameEvent]);

  const handleAudition = useCallback(
    (target: SfxParams) => {
      playSfxLive(target);
      if (target.id === activeSfx.id) {
        setPlayTriggerId((prev) => prev + 1);
      }
    },
    [activeSfx.id]
  );

  // Spacebar shortcut to audition current SFX when not typing in an input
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

  const generatedCode = useMemo(() => {
    return codeLang === 'js'
      ? generateJsSfxCode(activeSfx)
      : generateCSharpSfxCode(activeSfx);
  }, [activeSfx, codeLang]);

  const handleExportWav = async () => {
    setIsExportingWav(true);
    try {
      const blob = await renderSfxToWavBlob(activeSfx);
      triggerFileDownload(blob, `${activeSfx.id}.wav`);
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(generatedCode);
    } catch {
      // Fallback for restricted clipboard environments
      const textarea = document.createElement('textarea');
      textarea.value = generatedCode;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleDownloadCode = () => {
    const ext = codeLang === 'js' ? 'js' : 'cs';
    const mime = codeLang === 'js' ? 'text/javascript' : 'text/plain';
    const blob = new Blob([generatedCode], { type: `${mime};charset=utf-8` });
    triggerFileDownload(blob, `sliag_${activeSfx.id}.${ext}`);
  };

  const handleRandomizeVariation = () => {
    const base = DEFAULT_SFX_BY_ID[activeSfx.id];
    const jitter = (val: number, ratio: number, min: number, max: number) => {
      const delta = (Math.random() * 2 - 1) * ratio;
      return Math.max(min, Math.min(max, val * (1 + delta)));
    };
    const nextPatch: Partial<SfxParams> = {
      frequency: Math.round(jitter(base.frequency, 0.3, 40, 2200)),
      endFrequency: Math.round(jitter(base.endFrequency, 0.3, 25, 2200)),
      decay: Number(jitter(base.decay, 0.35, 0.04, 1.6).toFixed(3)),
      reverb: Number(jitter(Math.max(0.1, base.reverb), 0.4, 0, 0.85).toFixed(2)),
      filterCutoff: Math.round(jitter(base.filterCutoff, 0.25, 300, 11000)),
    };
    onUpdateSfx(activeSfx.id, nextPatch);
    playSfxLive({ ...activeSfx, ...nextPatch });
    setPlayTriggerId((prev) => prev + 1);
  };

  const handleEventInputChange = (value: string) => {
    setEventDraft(value);
    if (!value.trim()) {
      setEventError("Inserisci un identificativo evento (es. player.jump).");
      return;
    }
    setEventError('');
    onUpdateSfx(activeSfx.id, {
      gameEvent: sanitizeEventKey(value, `sfx.${activeSfx.id}`),
    });
  };

  return (
    <section
      aria-label="SFX Synthesizer"
      className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
    >
      {/* Left Rail: 6 Game SFX Presets */}
      <aside className="lg:col-span-3 border border-[#1E2738] bg-[#111620] rounded-lg overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#1E2738]">
          <h2 className="text-sm font-semibold text-slate-100">Libreria Effetti SFX</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            6 generatori procedurali royalty-free
          </p>
        </div>

        <ul className="divide-y divide-[#1A2232]" role="list">
          {sfxList.map((preset) => {
            const isSelected = preset.id === activeSfx.id;
            return (
              <li
                key={preset.id}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                  isSelected ? 'bg-[#192233]' : 'hover:bg-[#151C29]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectId(preset.id)}
                  aria-pressed={isSelected}
                  className="flex-1 text-left min-w-0 py-1 px-1 rounded focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <div
                    className={`text-sm font-medium truncate ${
                      isSelected ? 'text-amber-400' : 'text-slate-100'
                    }`}
                  >
                    {preset.name}
                  </div>
                  <div className="text-xs font-mono text-slate-400 truncate mt-0.5">
                    {preset.gameEvent} · {Math.round(preset.frequency)} Hz
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleAudition(preset)}
                  aria-label={`Ascolta subito ${preset.name}`}
                  className="shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/50 transition-colors focus-visible:outline-2 focus-visible:outline-amber-500"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="p-3 border-t border-[#1E2738] flex items-center gap-2">
          <button
            type="button"
            onClick={handleRandomizeVariation}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-200 hover:bg-[#192233] transition-colors whitespace-nowrap"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Variazione
          </button>
          <button
            type="button"
            onClick={() => onResetSfx(activeSfx.id)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-300 hover:bg-[#192233] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Ripristina
          </button>
        </div>
      </aside>

      {/* Center Stage: Oscilloscope + Parametric Controls */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 text-balance">
              {activeSfx.name}
            </h1>
            <p className="text-sm text-slate-400 mt-1">{activeSfx.description}</p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleAudition(activeSfx)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Volume2 className="w-4 h-4" />
              Ascolta SFX
            </button>
            <button
              type="button"
              onClick={handleExportWav}
              disabled={isExportingWav}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md border border-[#2A364D] bg-[#141B27] text-slate-100 hover:bg-[#1B2435] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {isExportingWav ? 'Rendering...' : 'Esporta .WAV'}
            </button>
          </div>
        </div>

        <WaveformVisualizer params={activeSfx} playTriggerId={playTriggerId} />

        {/* Synthesis Parameters Panel */}
        <div className="border border-[#1E2738] bg-[#111620] rounded-lg p-5 flex flex-col gap-5">
          {/* Waveform Selector */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Forma d&apos;onda oscillatore
            </span>
            <div
              role="group"
              aria-label="Forma d'onda"
              className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-[#0B0E14] rounded-md border border-[#1E2738]"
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
                    className={`px-2 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap truncate ${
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
          </div>

          {/* Primary Required Controls: Frequency, Decay, Reverb */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <SliderControl
              id="sfx-freq-start"
              label="Frequenza iniziale"
              value={activeSfx.frequency}
              min={40}
              max={2400}
              step={5}
              displayValue={`${Math.round(activeSfx.frequency)} Hz`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { frequency: v })}
            />
            <SliderControl
              id="sfx-freq-end"
              label="Frequenza finale (sweep)"
              value={activeSfx.endFrequency}
              min={20}
              max={2400}
              step={5}
              displayValue={`${Math.round(activeSfx.endFrequency)} Hz`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { endFrequency: v })}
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
          </div>

          {/* Shaping Controls */}
          <div className="pt-4 border-t border-[#1E2738] grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <SliderControl
              id="sfx-reverb-decay"
              label="Coda riverbero"
              value={activeSfx.reverbDecay}
              min={0.15}
              max={2.2}
              step={0.05}
              displayValue={`${activeSfx.reverbDecay.toFixed(2)} s`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { reverbDecay: v })}
            />
            <SliderControl
              id="sfx-filter"
              label="Filtro passa-basso"
              value={activeSfx.filterCutoff}
              min={200}
              max={12000}
              step={50}
              displayValue={`${Math.round(activeSfx.filterCutoff)} Hz`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { filterCutoff: v })}
            />
            <SliderControl
              id="sfx-noise-mix"
              label="Mix rumore"
              value={activeSfx.noiseMix}
              min={0}
              max={1}
              step={0.01}
              displayValue={`${Math.round(activeSfx.noiseMix * 100)}%`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { noiseMix: v })}
            />
            <SliderControl
              id="sfx-volume"
              label="Volume uscita"
              value={activeSfx.volume}
              min={0.1}
              max={1}
              step={0.01}
              displayValue={`${Math.round(activeSfx.volume * 100)}%`}
              onChange={(v) => onUpdateSfx(activeSfx.id, { volume: v })}
            />
          </div>

          {/* Game Event Mapping Field */}
          <div className="pt-4 border-t border-[#1E2738]">
            <label
              htmlFor="sfx-game-event"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Evento di gioco associato (per audio_mapping.json)
            </label>
            <input
              id="sfx-game-event"
              type="text"
              value={eventDraft}
              onChange={(e) => handleEventInputChange(e.target.value)}
              placeholder="es. player.jump"
              className="w-full px-3 py-2 text-sm font-mono bg-[#0B0E14] border border-[#263248] rounded-md text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
            {eventError && (
              <p role="alert" className="text-xs text-rose-400 mt-1.5">
                {eventError}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Live Code Function Export (JavaScript / C#) */}
      <div className="lg:col-span-4 border border-[#1E2738] bg-[#111620] rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-3.5 border-b border-[#1E2738] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Esporta Codice Funzione</h2>
          </div>

          <div
            role="tablist"
            aria-label="Linguaggio codice esportazione"
            className="flex items-center gap-1 p-0.5 bg-[#0B0E14] border border-[#1E2738] rounded-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={codeLang === 'js'}
              onClick={() => setCodeLang('js')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                codeLang === 'js'
                  ? 'bg-[#1D273A] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              JavaScript
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={codeLang === 'csharp'}
              onClick={() => setCodeLang('csharp')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                codeLang === 'csharp'
                  ? 'bg-[#1D273A] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              C# (Unity)
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-[#1A2232] bg-[#0D1119] flex items-center justify-between gap-2 text-xs text-slate-400">
          <span className="truncate font-mono text-slate-300">
            {codeLang === 'js'
              ? `sliag_${activeSfx.id}.js`
              : `sliag_${activeSfx.id}.cs`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#263248] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copiato
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copia codice
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadCode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#263248] text-slate-200 hover:bg-[#192233] transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Scarica
            </button>
          </div>
        </div>

        <div className="p-4 bg-[#090C11] overflow-auto max-h-[540px]">
          <pre
            data-testid="sfx-code-preview"
            className="font-mono text-[11.5px] leading-relaxed text-slate-200 whitespace-pre"
          >
            <code>{generatedCode}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
