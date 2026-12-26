import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { generateAudioMappingJson } from './audio/codeGenerator';
import {
  DEFAULT_MUSIC_THEMES,
  DEFAULT_SFX_PRESETS,
  cloneMusicThemes,
  cloneSfxPresets,
} from './audio/presets';
import { MusicTheme, MusicThemeId, SfxParams, SfxPresetId } from './audio/types';
import { triggerFileDownload } from './audio/wavEncoder';
import { DynamicMusicComposerView } from './components/DynamicMusicComposerView';
import { SfxSynthesizerView } from './components/SfxSynthesizerView';

const STORAGE_KEY_SFX = 'sliag_audio_lab_sfx_v1';
const STORAGE_KEY_THEMES = 'sliag_audio_lab_themes_v1';

type LabSection = 'sfx' | 'music';

function loadStoredSfx(): SfxParams[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SFX);
    if (!raw) return cloneSfxPresets();
    const parsed = JSON.parse(raw) as SfxParams[];
    if (Array.isArray(parsed) && parsed.length === DEFAULT_SFX_PRESETS.length) {
      return parsed;
    }
  } catch {
    // Fall back to clean defaults
  }
  return cloneSfxPresets();
}

function loadStoredThemes(): MusicTheme[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_THEMES);
    if (!raw) return cloneMusicThemes();
    const parsed = JSON.parse(raw) as MusicTheme[];
    if (Array.isArray(parsed) && parsed.length === DEFAULT_MUSIC_THEMES.length) {
      return parsed;
    }
  } catch {
    // Fall back to clean defaults
  }
  return cloneMusicThemes();
}

export default function App() {
  const [activeSection, setActiveSection] = useState<LabSection>('sfx');
  const [sfxList, setSfxList] = useState<SfxParams[]>(() => loadStoredSfx());
  const [selectedSfxId, setSelectedSfxId] = useState<SfxPresetId>('jump');
  const [themes, setThemes] = useState<MusicTheme[]>(() => loadStoredThemes());
  const [selectedThemeId, setSelectedThemeId] = useState<MusicThemeId>('exploration');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SFX, JSON.stringify(sfxList));
    } catch {
      // Ignore storage quota issues
    }
  }, [sfxList]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_THEMES, JSON.stringify(themes));
    } catch {
      // Ignore storage quota issues
    }
  }, [themes]);

  const handleUpdateSfx = (id: SfxPresetId, patch: Partial<SfxParams>) => {
    setSfxList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleResetSfx = (id: SfxPresetId) => {
    const original = DEFAULT_SFX_PRESETS.find((p) => p.id === id);
    if (!original) return;
    setSfxList((prev) => prev.map((item) => (item.id === id ? { ...original } : item)));
  };

  const handleUpdateTheme = (
    id: MusicThemeId,
    updater: (prev: MusicTheme) => MusicTheme
  ) => {
    setThemes((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
  };

  const handleResetTheme = (id: MusicThemeId) => {
    const original = DEFAULT_MUSIC_THEMES.find((t) => t.id === id);
    if (!original) return;
    setThemes((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...original,
              tracks: original.tracks.map((tr) => ({ ...tr, steps: [...tr.steps] })),
            }
          : t
      )
    );
  };

  const handleExportMappingJson = () => {
    const manifest = generateAudioMappingJson(sfxList, themes);
    const blob = new Blob([JSON.stringify(manifest, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerFileDownload(blob, 'audio_mapping.json');
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#F1F5F9] flex flex-col">
      {/* Strictly 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#0B0E14]/95 backdrop-blur-sm border-b border-[#1E2738]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <span className="text-sm sm:text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            SLIAG Audio Lab
          </span>

          {/* Zone 2: Clean Single-Line Section Navigation */}
          <nav
            aria-label="Sezioni laboratorio audio"
            className="flex items-center gap-3.5 sm:gap-7 h-full shrink-0"
          >
            <button
              type="button"
              onClick={() => setActiveSection('sfx')}
              aria-current={activeSection === 'sfx' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                activeSection === 'sfx'
                  ? 'border-amber-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="sm:hidden">SFX Synth</span>
              <span className="hidden sm:inline">SFX Synthesizer</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('music')}
              aria-current={activeSection === 'music' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                activeSection === 'music'
                  ? 'border-amber-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="sm:hidden">Music Lab</span>
              <span className="hidden sm:inline">Dynamic Music Composer</span>
            </button>
          </nav>

          {/* Zone 3: 1 Primary Global Export Action */}
          <div className="hidden sm:flex items-center shrink-0">
            <button
              type="button"
              onClick={handleExportMappingJson}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-100 text-slate-950 hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <Download className="w-3.5 h-3.5" />
              audio_mapping.json
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {activeSection === 'sfx' ? (
          <SfxSynthesizerView
            sfxList={sfxList}
            selectedId={selectedSfxId}
            onSelectId={setSelectedSfxId}
            onUpdateSfx={handleUpdateSfx}
            onResetSfx={handleResetSfx}
          />
        ) : (
          <DynamicMusicComposerView
            themes={themes}
            sfxList={sfxList}
            selectedThemeId={selectedThemeId}
            onSelectThemeId={setSelectedThemeId}
            onUpdateTheme={handleUpdateTheme}
            onResetTheme={handleResetTheme}
            onUpdateSfxEvent={(id, gameEvent) => handleUpdateSfx(id, { gameEvent })}
          />
        )}
      </main>

      {/* Quiet Studio Footer */}
      <footer className="border-t border-[#1A2232] py-4 px-4 sm:px-6">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>SLIAG Procedural Game Audio Lab · Sintesi Web Audio API senza file esterni</span>
          <span className="font-mono">Barra spaziatrice: ascolta SFX attivo</span>
        </div>
      </footer>
    </div>
  );
}
