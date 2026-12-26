import { useEffect, useState } from 'react';
import { FileArchive } from 'lucide-react';
import {
  DEFAULT_BGM_SCENES,
  DEFAULT_SFX_PRESETS,
  cloneBgmScenes,
  cloneSfxPresets,
} from './audio/presets';
import {
  BundleExportProgress,
  exportSlaAudioZipBundle,
} from './audio/slaBundleExporter';
import {
  BgmScene,
  BgmSceneId,
  SampleRateOption,
  SfxParams,
  SfxPresetId,
} from './audio/types';
import { DynamicMusicComposerView } from './components/DynamicMusicComposerView';
import { EventBusMapperView } from './components/EventBusMapperView';
import { SfxSynthesizerView } from './components/SfxSynthesizerView';

const STORAGE_KEY_SFX = 'sliag_sla_godot48_sfx_v2';
const STORAGE_KEY_BGM = 'sliag_sla_godot48_bgm_v2';
const STORAGE_KEY_SR = 'sliag_sla_godot48_sr_v2';

type LabSection = 'sfx' | 'bgm' | 'mapper';

function loadStoredSfx(): SfxParams[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SFX);
    if (!raw) return cloneSfxPresets();
    const parsed = JSON.parse(raw) as SfxParams[];
    if (Array.isArray(parsed) && parsed.length === DEFAULT_SFX_PRESETS.length) {
      return parsed;
    }
  } catch {
    // Fall back to defaults
  }
  return cloneSfxPresets();
}

function loadStoredBgm(): BgmScene[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_BGM);
    if (!raw) return cloneBgmScenes();
    const parsed = JSON.parse(raw) as BgmScene[];
    if (Array.isArray(parsed) && parsed.length === DEFAULT_BGM_SCENES.length) {
      return parsed;
    }
  } catch {
    // Fall back to defaults
  }
  return cloneBgmScenes();
}

function loadStoredSampleRate(): SampleRateOption {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SR);
    if (raw === '44100') return 44100;
  } catch {
    // Default to 48 kHz standard for Godot 3D games
  }
  return 48000;
}

export default function App() {
  const [activeSection, setActiveSection] = useState<LabSection>('sfx');
  const [sampleRate, setSampleRate] = useState<SampleRateOption>(() => loadStoredSampleRate());
  const [sfxList, setSfxList] = useState<SfxParams[]>(() => loadStoredSfx());
  const [selectedSfxId, setSelectedSfxId] = useState<SfxPresetId>('hit_heavy');
  const [bgmScenes, setBgmScenes] = useState<BgmScene[]>(() => loadStoredBgm());
  const [selectedBgmId, setSelectedBgmId] = useState<BgmSceneId>('direct_match_arena');

  const [isExportingBundle, setIsExportingBundle] = useState(false);
  const [exportProgress, setExportProgress] = useState<BundleExportProgress | null>(null);
  const [lastBundleSummary, setLastBundleSummary] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SFX, JSON.stringify(sfxList));
    } catch {
      // Ignore quota errors
    }
  }, [sfxList]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_BGM, JSON.stringify(bgmScenes));
    } catch {
      // Ignore quota errors
    }
  }, [bgmScenes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_SR, String(sampleRate));
    } catch {
      // Ignore quota errors
    }
  }, [sampleRate]);

  const handleUpdateSfx = (id: SfxPresetId, patch: Partial<SfxParams>) => {
    setSfxList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleResetSfx = (id: SfxPresetId) => {
    const original = DEFAULT_SFX_PRESETS.find((p) => p.id === id);
    if (!original) return;
    setSfxList((prev) =>
      prev.map((item) =>
        item.id === id ? { ...original, variants: [] } : item
      )
    );
  };

  const handleUpdateBgm = (
    id: BgmSceneId,
    updater: (prev: BgmScene) => BgmScene
  ) => {
    setBgmScenes((prev) => prev.map((s) => (s.id === id ? updater(s) : s)));
  };

  const handleResetBgm = (id: BgmSceneId) => {
    const original = DEFAULT_BGM_SCENES.find((s) => s.id === id);
    if (!original) return;
    setBgmScenes((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...original,
              tracks: original.tracks.map((tr) => ({ ...tr, steps: [...tr.steps] })),
            }
          : s
      )
    );
  };

  const handleExportBundleZip = async () => {
    if (isExportingBundle) return;
    setIsExportingBundle(true);
    setLastBundleSummary('');
    try {
      const result = await exportSlaAudioZipBundle(
        sfxList,
        bgmScenes,
        sampleRate,
        (prog) => setExportProgress(prog)
      );
      const kb = (result.totalBytes / 1024).toFixed(1);
      setLastBundleSummary(
        `Pacchetto esportato: ${result.filename} · ${result.fileCount} file inclusi (${kb} KB) · Limiter -1.0 dBFS applicato.`
      );
    } finally {
      setIsExportingBundle(false);
      setExportProgress(null);
    }
  };

  return (
    <div className="min-h-screen text-[#EEF2F7] flex flex-col">
      {/* Strictly 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#080A0E]/90 backdrop-blur-md border-b border-[#222C3C]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <span className="text-sm sm:text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            SLIAG Audio Lab
          </span>

          {/* Zone 2: Clean Single-Line Navigation */}
          <nav
            aria-label="Sezioni workstation SLA"
            className="flex items-center gap-3 sm:gap-7 h-full shrink-0"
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
              <span className="sm:hidden">SFX</span>
              <span className="hidden sm:inline">Combat &amp; Terminal SFX</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('bgm')}
              aria-current={activeSection === 'bgm' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                activeSection === 'bgm'
                  ? 'border-amber-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="sm:hidden">BGM</span>
              <span className="hidden sm:inline">Adaptive BGM Sequencer</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('mapper')}
              aria-current={activeSection === 'mapper' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                activeSection === 'mapper'
                  ? 'border-amber-500 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="sm:hidden">Export</span>
              <span className="hidden sm:inline">EventBus &amp; Export</span>
            </button>
          </nav>

          {/* Zone 3: 1 Primary Global Export Action */}
          <div className="hidden md:flex items-center shrink-0">
            <button
              type="button"
              onClick={handleExportBundleZip}
              disabled={isExportingBundle}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-100 text-slate-950 hover:bg-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
            >
              <FileArchive className="w-3.5 h-3.5" />
              {isExportingBundle ? 'Rendering .zip...' : 'Esporta Pacchetto SLA (.zip)'}
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Format Strip (Sample Rate 44.1 / 48 kHz + Target Spec) */}
      <div className="border-b border-[#1A2232] bg-[#0B0E15]/80">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-400">
            <span className="font-semibold text-slate-200">The Slaughter~out!?</span>
            <span aria-hidden="true">·</span>
            <span>Godot 4.8 Audio Workstation</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">PCM 16-bit · Limiter -1.0 dBFS</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-slate-400">Sample Rate Export:</span>
            <div
              role="group"
              aria-label="Frequenza di campionamento WAV"
              className="inline-flex p-0.5 bg-[#080A0E] border border-[#222C3C] rounded"
            >
              <button
                type="button"
                aria-pressed={sampleRate === 44100}
                onClick={() => setSampleRate(44100)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                  sampleRate === 44100
                    ? 'bg-[#1D273A] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                44.1 kHz
              </button>
              <button
                type="button"
                aria-pressed={sampleRate === 48000}
                onClick={() => setSampleRate(48000)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                  sampleRate === 48000
                    ? 'bg-[#1D273A] text-amber-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                48 kHz
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {activeSection === 'sfx' && (
          <SfxSynthesizerView
            sfxList={sfxList}
            selectedId={selectedSfxId}
            sampleRate={sampleRate}
            onSelectId={setSelectedSfxId}
            onUpdateSfx={handleUpdateSfx}
            onResetSfx={handleResetSfx}
          />
        )}

        {activeSection === 'bgm' && (
          <DynamicMusicComposerView
            scenes={bgmScenes}
            selectedSceneId={selectedBgmId}
            sampleRate={sampleRate}
            onSelectSceneId={setSelectedBgmId}
            onUpdateScene={handleUpdateBgm}
            onResetScene={handleResetBgm}
          />
        )}

        {activeSection === 'mapper' && (
          <EventBusMapperView
            sfxList={sfxList}
            bgmScenes={bgmScenes}
            sampleRate={sampleRate}
            isExportingBundle={isExportingBundle}
            exportProgress={exportProgress}
            lastBundleSummary={lastBundleSummary}
            onExportBundleZip={handleExportBundleZip}
            onUpdateSfx={handleUpdateSfx}
            onUpdateBgm={handleUpdateBgm}
            onJumpToBgmScene={(id) => {
              setSelectedBgmId(id);
              setActiveSection('bgm');
            }}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1A2232] py-3.5 px-4 sm:px-6">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            SLIAG Audio Lab · The Slaughter~out!? · Export nativo .WAV + EventBus.gd per Godot 4.8
          </span>
          <span className="font-mono">Barra spaziatrice: ascolta SFX selezionato</span>
        </div>
      </footer>
    </div>
  );
}
