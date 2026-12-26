import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileJson, Play } from 'lucide-react';
import { generateAudioMappingJson, sanitizeEventKey } from '../audio/codeGenerator';
import { playSfxLive } from '../audio/synthEngine';
import { MusicTheme, MusicThemeId, SfxParams, SfxPresetId } from '../audio/types';
import { triggerFileDownload } from '../audio/wavEncoder';

interface AudioMappingPanelProps {
  sfxList: SfxParams[];
  themes: MusicTheme[];
  onUpdateSfxEvent: (id: SfxPresetId, gameEvent: string) => void;
  onUpdateThemeEvent: (id: MusicThemeId, gameEvent: string) => void;
  onSelectThemeAndPlay: (id: MusicThemeId) => void;
}

export function AudioMappingPanel({
  sfxList,
  themes,
  onUpdateSfxEvent,
  onUpdateThemeEvent,
  onSelectThemeAndPlay,
}: AudioMappingPanelProps) {
  const [copiedJson, setCopiedJson] = useState(false);
  const [draftEvents, setDraftEvents] = useState<Record<string, string>>({});

  const manifestJson = useMemo(() => {
    const manifest = generateAudioMappingJson(sfxList, themes);
    return JSON.stringify(manifest, null, 2);
  }, [sfxList, themes]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(manifestJson);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = manifestJson;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedJson(true);
    window.setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([manifestJson], { type: 'application/json;charset=utf-8' });
    triggerFileDownload(blob, 'audio_mapping.json');
  };

  const handleDraftChange = (key: string, value: string) => {
    setDraftEvents((prev) => ({ ...prev, [key]: value }));
  };

  const handleSfxBlur = (sfx: SfxParams) => {
    const raw = draftEvents[`sfx:${sfx.id}`];
    if (raw === undefined) return;
    const cleaned = sanitizeEventKey(raw, `sfx.${sfx.id}`);
    onUpdateSfxEvent(sfx.id, cleaned);
    setDraftEvents((prev) => {
      const next = { ...prev };
      delete next[`sfx:${sfx.id}`];
      return next;
    });
  };

  const handleThemeBlur = (theme: MusicTheme) => {
    const raw = draftEvents[`music:${theme.id}`];
    if (raw === undefined) return;
    const cleaned = sanitizeEventKey(raw, `music.${theme.id}`);
    onUpdateThemeEvent(theme.id, cleaned);
    setDraftEvents((prev) => {
      const next = { ...prev };
      delete next[`music:${theme.id}`];
      return next;
    });
  };

  return (
    <section
      aria-label="Configurazione audio_mapping.json"
      className="border border-[#1E2738] bg-[#111620] rounded-lg overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#1E2738] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <FileJson className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Mappatura Eventi di Gioco (audio_mapping.json)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Associa ogni effetto SFX e tema musicale al relativo evento del motore di gioco
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#263248] text-slate-200 hover:border-amber-500/60 hover:text-amber-300 transition-colors whitespace-nowrap"
          >
            {copiedJson ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                JSON copiato
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copia JSON
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-100 text-slate-950 hover:bg-white transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Scarica audio_mapping.json
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#1E2738]">
        {/* Left: Editable Event Mapping Table */}
        <div className="xl:col-span-7 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2738] bg-[#0D1119] text-xs font-medium text-slate-400">
                <th className="py-2.5 px-4">Sorgente audio</th>
                <th className="py-2.5 px-4">Evento di gioco</th>
                <th className="py-2.5 px-4">File esportato</th>
                <th className="py-2.5 px-4 text-right">Ascolta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182030] text-sm">
              {sfxList.map((sfx) => {
                const draftKey = `sfx:${sfx.id}`;
                const value = draftEvents[draftKey] ?? sfx.gameEvent;
                return (
                  <tr key={sfx.id} className="hover:bg-[#151C29] transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-100">{sfx.name}</div>
                      <div className="text-xs text-slate-400">SFX · One-shot</div>
                    </td>
                    <td className="py-2.5 px-4 min-w-[180px]">
                      <input
                        type="text"
                        aria-label={`Evento di gioco per ${sfx.name}`}
                        value={value}
                        onChange={(e) => {
                          handleDraftChange(draftKey, e.target.value);
                          const trimmed = e.target.value.trim();
                          if (trimmed && !/[._-]$/.test(trimmed)) {
                            onUpdateSfxEvent(sfx.id, sanitizeEventKey(trimmed, `sfx.${sfx.id}`));
                          }
                        }}
                        onBlur={() => handleSfxBlur(sfx)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0B0E14] border border-[#263248] rounded text-amber-300 focus:border-amber-500 focus:outline-none"
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                      audio/sfx/{sfx.id}.wav
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => playSfxLive(sfx)}
                        aria-label={`Ascolta anteprima ${sfx.name}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {themes.map((theme) => {
                const draftKey = `music:${theme.id}`;
                const value = draftEvents[draftKey] ?? theme.gameEvent;
                return (
                  <tr key={theme.id} className="hover:bg-[#151C29] transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-100">{theme.name}</div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        Musica · {theme.bpm} BPM · {theme.loop ? 'Loop' : 'One-shot'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 min-w-[180px]">
                      <input
                        type="text"
                        aria-label={`Evento di gioco per ${theme.name}`}
                        value={value}
                        onChange={(e) => {
                          handleDraftChange(draftKey, e.target.value);
                          const trimmed = e.target.value.trim();
                          if (trimmed && !/[._-]$/.test(trimmed)) {
                            onUpdateThemeEvent(
                              theme.id,
                              sanitizeEventKey(trimmed, `music.${theme.id}`)
                            );
                          }
                        }}
                        onBlur={() => handleThemeBlur(theme)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0B0E14] border border-[#263248] rounded text-amber-300 focus:border-amber-500 focus:outline-none"
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">
                      audio/music/{theme.id}.wav
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectThemeAndPlay(theme.id)}
                        aria-label={`Ascolta tema ${theme.name}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded border border-[#263248] text-slate-300 hover:text-amber-400 hover:border-amber-500/60 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Right: Live JSON Preview */}
        <div className="xl:col-span-5 bg-[#090C11] p-4 overflow-auto max-h-[460px]">
          <pre
            data-testid="audio-mapping-preview"
            className="font-mono text-[11.5px] leading-relaxed text-slate-200 whitespace-pre"
          >
            <code>{manifestJson}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
