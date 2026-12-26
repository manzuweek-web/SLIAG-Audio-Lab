import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileArchive, FileJson, Play } from 'lucide-react';
import {
  buildGodotAudioMapping,
  buildSlaBundleManifest,
  getBgmGodotResPath,
  getBgmZipPath,
  getSfxFolder,
  getSfxGodotResPath,
  getSfxZipPath,
  sanitizeEventBusSignal,
} from '../audio/godotMapping';
import { SFX_GODOT_BUSES } from '../audio/presets';
import { BundleExportProgress } from '../audio/slaBundleExporter';
import { playSfxLive } from '../audio/synthEngine';
import {
  BgmScene,
  BgmSceneId,
  SampleRateOption,
  SfxGodotBus,
  SfxParams,
  SfxPresetId,
  SlaBundleFileEntry,
} from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';

interface EventBusMapperViewProps {
  sfxList: SfxParams[];
  bgmScenes: BgmScene[];
  sampleRate: SampleRateOption;
  isExportingBundle: boolean;
  exportProgress: BundleExportProgress | null;
  lastBundleSummary: string;
  onExportBundleZip: () => void;
  onUpdateSfx: (id: SfxPresetId, patch: Partial<SfxParams>) => void;
  onUpdateBgm: (id: BgmSceneId, updater: (prev: BgmScene) => BgmScene) => void;
  onJumpToBgmScene: (id: BgmSceneId) => void;
}

export function EventBusMapperView({
  sfxList,
  bgmScenes,
  sampleRate,
  isExportingBundle,
  exportProgress,
  lastBundleSummary,
  onExportBundleZip,
  onUpdateSfx,
  onUpdateBgm,
  onJumpToBgmScene,
}: EventBusMapperViewProps) {
  const [previewTab, setPreviewTab] = useState<'mapping' | 'manifest'>('mapping');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [draftSignals, setDraftSignals] = useState<Record<string, string>>({});

  const mappingObj = useMemo(
    () => buildGodotAudioMapping(sfxList, bgmScenes, sampleRate),
    [sfxList, bgmScenes, sampleRate]
  );

  const previewManifestObj = useMemo(() => {
    const entries: SlaBundleFileEntry[] = [];
    for (const sfx of sfxList) {
      const folder = getSfxFolder(sfx);
      entries.push({
        zip_path: getSfxZipPath(sfx),
        godot_res_path: getSfxGodotResPath(sfx),
        category: folder,
        channels: sfx.is3dSpatial ? 1 : 2,
        sample_rate: sampleRate,
        size_bytes: 0,
      });
      for (const variant of sfx.variants) {
        entries.push({
          zip_path: getSfxZipPath(sfx, variant.suffix),
          godot_res_path: getSfxGodotResPath(sfx, variant.suffix),
          category: folder,
          channels: sfx.is3dSpatial ? 1 : 2,
          sample_rate: sampleRate,
          size_bytes: 0,
        });
      }
    }
    for (const scene of bgmScenes) {
      entries.push({
        zip_path: getBgmZipPath(scene),
        godot_res_path: getBgmGodotResPath(scene),
        category: 'bgm',
        channels: 2,
        sample_rate: sampleRate,
        size_bytes: 0,
      });
      const hasHype = scene.tracks.some((tr) => tr.layer === 'hype');
      if (scene.exportSeparateStems && hasHype) {
        entries.push({
          zip_path: getBgmZipPath(scene, 'base_loop'),
          godot_res_path: getBgmGodotResPath(scene, 'base_loop'),
          category: 'bgm',
          channels: 2,
          sample_rate: sampleRate,
          size_bytes: 0,
        });
        entries.push({
          zip_path: getBgmZipPath(scene, 'hype_layer'),
          godot_res_path: getBgmGodotResPath(scene, 'hype_layer'),
          category: 'bgm',
          channels: 2,
          sample_rate: sampleRate,
          size_bytes: 0,
        });
      }
    }
    entries.push({
      zip_path: 'audio_mapping.json',
      godot_res_path: 'res://assets/audio/audio_mapping.json',
      category: 'manifest',
      size_bytes: 0,
    });
    return buildSlaBundleManifest(sampleRate, entries);
  }, [sfxList, bgmScenes, sampleRate]);

  const activeJsonText = useMemo(() => {
    return JSON.stringify(
      previewTab === 'mapping' ? mappingObj : previewManifestObj,
      null,
      2
    );
  }, [previewTab, mappingObj, previewManifestObj]);

  const totalWavFiles = useMemo(
    () => previewManifestObj.files.filter((f) => f.category !== 'manifest').length,
    [previewManifestObj]
  );

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(activeJsonText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeJsonText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(previewTab);
    window.setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleDownloadJson = () => {
    const filename =
      previewTab === 'mapping' ? 'audio_mapping.json' : 'sla_bundle_manifest.json';
    const blob = new Blob([activeJsonText], { type: 'application/json;charset=utf-8' });
    triggerFileDownload(blob, filename);
  };

  return (
    <div className="flex flex-col gap-5" aria-label="EventBus Audio Mapper ed Export SLA">
      {/* Hero Export Console */}
      <section className="dark-glass-panel rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-400">
              Godot 4.8 · res://assets/audio/ · PCM 16-bit · Limiter -1.0 dBFS
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50 mt-1 text-balance">
              EventBus.gd Audio Mapper &amp; Pacchetto SLA
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Mappa ogni file .wav sui segnali canonici di EventBus.gd e sui Bus Godot (Master, SFX, BGM, UI, Ambient).
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs font-mono tabular-nums text-slate-300">
              <span>{totalWavFiles} file .WAV pronti</span>
              <span aria-hidden="true">·</span>
              <span>{sampleRate / 1000} kHz</span>
              <span aria-hidden="true">·</span>
              <span>/sfx + /ui + /bgm + JSON</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onExportBundleZip}
              disabled={isExportingBundle}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <FileArchive className="w-4 h-4" />
              {isExportingBundle
                ? 'Rendering Pacchetto...'
                : 'Esporta Pacchetto SLA Audio (.zip)'}
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium rounded-md border border-[#2A364D] bg-[#131925] text-slate-100 hover:bg-[#1B2435] transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Scarica {previewTab === 'mapping' ? 'audio_mapping.json' : 'manifest.json'}
            </button>
          </div>
        </div>

        {exportProgress && (
          <div className="bg-[#090C11] border border-[#243043] rounded-md p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-amber-300 truncate">{exportProgress.currentLabel}</span>
              <span className="tabular-nums text-slate-300 shrink-0">
                {exportProgress.completed} / {exportProgress.total}
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#192233] rounded overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{
                  width: `${Math.round(
                    (exportProgress.completed / Math.max(1, exportProgress.total)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {lastBundleSummary && !isExportingBundle && (
          <div className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-3 py-2">
            {lastBundleSummary}
          </div>
        )}
      </section>

      {/* Mapper Table + JSON / Manifest Inspector */}
      <section className="dark-glass-panel rounded-lg overflow-hidden">
        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#202939]">
          {/* Left: EventBus Mapping Table */}
          <div className="xl:col-span-7 overflow-x-auto max-h-[640px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#0B0E15] border-b border-[#202939]">
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 px-3.5">Risorsa Godot</th>
                  <th className="py-2.5 px-3.5">Segnale EventBus.gd</th>
                  <th className="py-2.5 px-3">Bus</th>
                  <th className="py-2.5 px-3">Canali</th>
                  <th className="py-2.5 px-3 text-right">Test</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#182030] text-xs">
                {sfxList.map((sfx) => {
                  const key = `sfx:${sfx.id}`;
                  const value = draftSignals[key] ?? sfx.eventBusSignal;
                  return (
                    <tr key={sfx.id} className="hover:bg-[#141B27] transition-colors">
                      <td className="py-2 px-3.5">
                        <div className="font-semibold text-slate-100">{sfx.id}</div>
                        <div className="text-[10.5px] font-mono text-slate-400 truncate max-w-[230px]">
                          {getSfxGodotResPath(sfx)}
                          {sfx.variants.length > 0 ? ' (+3 var)' : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3.5 min-w-[175px]">
                        <input
                          type="text"
                          aria-label={`Segnale EventBus per ${sfx.id}`}
                          value={value}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDraftSignals((prev) => ({ ...prev, [key]: raw }));
                            const trimmed = raw.trim();
                            if (trimmed && !/[._-]$/.test(trimmed)) {
                              onUpdateSfx(sfx.id, {
                                eventBusSignal: sanitizeEventBusSignal(trimmed, `sfx.${sfx.id}`),
                              });
                            }
                          }}
                          onBlur={() => {
                            const raw = draftSignals[key];
                            if (raw === undefined) return;
                            onUpdateSfx(sfx.id, {
                              eventBusSignal: sanitizeEventBusSignal(raw, `sfx.${sfx.id}`),
                            });
                            setDraftSignals((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                          }}
                          className="w-full px-2 py-1 text-xs font-mono bg-[#080A0E] border border-[#263248] rounded text-amber-300 focus:border-amber-500 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`Bus Godot per ${sfx.id}`}
                          value={sfx.godotBus}
                          onChange={(e) =>
                            onUpdateSfx(sfx.id, { godotBus: e.target.value as SfxGodotBus })
                          }
                          className="px-2 py-1 font-mono text-[11px] bg-[#080A0E] border border-[#263248] rounded text-slate-200 focus:border-amber-500 focus:outline-none"
                        >
                          {SFX_GODOT_BUSES.map((bus) => (
                            <option key={bus} value={bus}>
                              {bus}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                        {sfx.is3dSpatial ? 'Mono 3D' : 'Stereo'} · {sfx.volumeDb} dB
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => playSfxLive(sfx)}
                          aria-label={`Ascolta ${sfx.id}`}
                          className="inline-flex items-center justify-center w-7 h-7 rounded border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {bgmScenes.map((scene) => {
                  const key = `bgm:${scene.id}`;
                  const value = draftSignals[key] ?? scene.eventBusSignal;
                  return (
                    <tr key={scene.id} className="hover:bg-[#141B27] transition-colors">
                      <td className="py-2 px-3.5">
                        <div className="font-semibold text-amber-300">{scene.id}</div>
                        <div className="text-[10.5px] font-mono text-slate-400 truncate max-w-[230px]">
                          {getBgmGodotResPath(scene)}
                          {scene.exportSeparateStems ? ' (+stems)' : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3.5 min-w-[175px]">
                        <input
                          type="text"
                          aria-label={`Segnale EventBus per ${scene.id}`}
                          value={value}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDraftSignals((prev) => ({ ...prev, [key]: raw }));
                            const trimmed = raw.trim();
                            if (trimmed && !/[._-]$/.test(trimmed)) {
                              onUpdateBgm(scene.id, (prev) => ({
                                ...prev,
                                eventBusSignal: sanitizeEventBusSignal(trimmed, `bgm.${scene.id}`),
                              }));
                            }
                          }}
                          onBlur={() => {
                            const raw = draftSignals[key];
                            if (raw === undefined) return;
                            onUpdateBgm(scene.id, (prev) => ({
                              ...prev,
                              eventBusSignal: sanitizeEventBusSignal(raw, `bgm.${scene.id}`),
                            }));
                            setDraftSignals((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                          }}
                          className="w-full px-2 py-1 text-xs font-mono bg-[#080A0E] border border-[#263248] rounded text-amber-300 focus:border-amber-500 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-300">
                        BGM
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                        Stereo · {scene.bpm} BPM
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onJumpToBgmScene(scene.id)}
                          aria-label={`Apri scena BGM ${scene.name}`}
                          className="inline-flex items-center justify-center w-7 h-7 rounded border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right: Live JSON Inspector (audio_mapping.json / sla_bundle_manifest.json) */}
          <div className="xl:col-span-5 flex flex-col bg-[#080A0E]">
            <div className="px-4 py-2.5 border-b border-[#202939] bg-[#0B0E15] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileJson className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <div
                  role="tablist"
                  aria-label="Anteprima file JSON del pacchetto"
                  className="inline-flex p-0.5 bg-[#080A0E] border border-[#1E2738] rounded"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'mapping'}
                    onClick={() => setPreviewTab('mapping')}
                    className={`px-2 py-1 text-[11px] font-mono rounded transition-colors whitespace-nowrap ${
                      previewTab === 'mapping'
                        ? 'bg-[#1D273A] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    audio_mapping.json
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'manifest'}
                    onClick={() => setPreviewTab('manifest')}
                    className={`px-2 py-1 text-[11px] font-mono rounded transition-colors whitespace-nowrap ${
                      previewTab === 'manifest'
                        ? 'bg-[#1D273A] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    sla_bundle_manifest.json
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-[#263248] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 transition-colors whitespace-nowrap"
              >
                {copiedKey === previewTab ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    Copiato
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copia JSON
                  </>
                )}
              </button>
            </div>

            <div className="p-4 overflow-auto max-h-[590px]">
              <pre
                data-testid="godot-json-preview"
                className="font-mono text-[11px] leading-relaxed text-slate-200 whitespace-pre"
              >
                <code>{activeJsonText}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
