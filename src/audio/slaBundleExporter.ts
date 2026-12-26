import {
  buildGodotAudioMapping,
  buildSlaBundleManifest,
  getBgmGodotResPath,
  getBgmZipPath,
  getSfxFolder,
  getSfxGodotResPath,
  getSfxZipPath,
} from './godotMapping';
import { renderBgmSceneToWav } from './sequencerEngine';
import { renderSfxToWav } from './synthEngine';
import {
  BgmScene,
  SampleRateOption,
  SfxParams,
  SlaBundleFileEntry,
} from './types';
import { triggerFileDownload } from './wavEncoder';
import { ZipInputEntry, createZipArchive, encodeUtf8 } from './zipBuilder';

export interface BundleExportProgress {
  completed: number;
  total: number;
  currentLabel: string;
}

export async function exportSlaAudioZipBundle(
  sfxList: SfxParams[],
  bgmScenes: BgmScene[],
  sampleRate: SampleRateOption,
  onProgress?: (progress: BundleExportProgress) => void
): Promise<{ filename: string; fileCount: number; totalBytes: number }> {
  const zipEntries: ZipInputEntry[] = [];
  const manifestFiles: SlaBundleFileEntry[] = [];

  // Count total render steps accurately
  let totalSteps = 0;
  for (const sfx of sfxList) {
    totalSteps += 1 + sfx.variants.length;
  }
  for (const scene of bgmScenes) {
    const hasHype = scene.tracks.some((tr) => tr.layer === 'hype');
    totalSteps += 1 + (scene.exportSeparateStems && hasHype ? 2 : 0);
  }

  let completed = 0;
  const report = (label: string) => {
    onProgress?.({ completed, total: totalSteps, currentLabel: label });
  };

  // 1. Render all SFX + x3 variants
  for (const sfx of sfxList) {
    const folder = getSfxFolder(sfx);
    const baseZipPath = getSfxZipPath(sfx);
    report(`Rendering ${baseZipPath}`);
    const rendered = await renderSfxToWav(sfx, sampleRate);
    const bytes = new Uint8Array(rendered.wavBuffer);
    zipEntries.push({ path: baseZipPath, data: bytes });
    manifestFiles.push({
      zip_path: baseZipPath,
      godot_res_path: getSfxGodotResPath(sfx),
      category: folder,
      channels: rendered.channels,
      sample_rate: sampleRate,
      size_bytes: bytes.byteLength,
    });
    completed++;

    for (const variant of sfx.variants) {
      const varZipPath = getSfxZipPath(sfx, variant.suffix);
      report(`Rendering ${varZipPath}`);
      const varRendered = await renderSfxToWav(sfx, sampleRate, variant);
      const varBytes = new Uint8Array(varRendered.wavBuffer);
      zipEntries.push({ path: varZipPath, data: varBytes });
      manifestFiles.push({
        zip_path: varZipPath,
        godot_res_path: getSfxGodotResPath(sfx, variant.suffix),
        category: folder,
        channels: varRendered.channels,
        sample_rate: sampleRate,
        size_bytes: varBytes.byteLength,
      });
      completed++;
    }
  }

  // 2. Render all BGM seamless loops + optional stems
  for (const scene of bgmScenes) {
    const fullZipPath = getBgmZipPath(scene);
    report(`Rendering ${fullZipPath}`);
    const fullRendered = await renderBgmSceneToWav(scene, sampleRate, 'full');
    const fullBytes = new Uint8Array(fullRendered.wavBuffer);
    zipEntries.push({ path: fullZipPath, data: fullBytes });
    manifestFiles.push({
      zip_path: fullZipPath,
      godot_res_path: getBgmGodotResPath(scene),
      category: 'bgm',
      channels: 2,
      sample_rate: sampleRate,
      size_bytes: fullBytes.byteLength,
    });
    completed++;

    const hasHype = scene.tracks.some((tr) => tr.layer === 'hype');
    if (scene.exportSeparateStems && hasHype) {
      const basePath = getBgmZipPath(scene, 'base_loop');
      report(`Rendering ${basePath}`);
      const baseRendered = await renderBgmSceneToWav(scene, sampleRate, 'base_loop');
      const baseBytes = new Uint8Array(baseRendered.wavBuffer);
      zipEntries.push({ path: basePath, data: baseBytes });
      manifestFiles.push({
        zip_path: basePath,
        godot_res_path: getBgmGodotResPath(scene, 'base_loop'),
        category: 'bgm',
        channels: 2,
        sample_rate: sampleRate,
        size_bytes: baseBytes.byteLength,
      });
      completed++;

      const hypePath = getBgmZipPath(scene, 'hype_layer');
      report(`Rendering ${hypePath}`);
      const hypeRendered = await renderBgmSceneToWav(scene, sampleRate, 'hype_layer');
      const hypeBytes = new Uint8Array(hypeRendered.wavBuffer);
      zipEntries.push({ path: hypePath, data: hypeBytes });
      manifestFiles.push({
        zip_path: hypePath,
        godot_res_path: getBgmGodotResPath(scene, 'hype_layer'),
        category: 'bgm',
        channels: 2,
        sample_rate: sampleRate,
        size_bytes: hypeBytes.byteLength,
      });
      completed++;
    }
  }

  // 3. Serialize audio_mapping.json & sla_bundle_manifest.json
  const generatedAt = new Date().toISOString();
  const mappingObj = buildGodotAudioMapping(sfxList, bgmScenes, sampleRate, generatedAt);
  const mappingBytes = encodeUtf8(JSON.stringify(mappingObj, null, 2));
  zipEntries.push({ path: 'audio_mapping.json', data: mappingBytes });
  manifestFiles.push({
    zip_path: 'audio_mapping.json',
    godot_res_path: 'res://assets/audio/audio_mapping.json',
    category: 'manifest',
    size_bytes: mappingBytes.byteLength,
  });

  const manifestObj = buildSlaBundleManifest(sampleRate, manifestFiles, generatedAt);
  const manifestBytes = encodeUtf8(JSON.stringify(manifestObj, null, 2));
  zipEntries.push({ path: 'sla_bundle_manifest.json', data: manifestBytes });

  report('Compressione archivio .zip...');
  const zipBytes = createZipArchive(zipEntries);
  const blob = new Blob([zipBytes], { type: 'application/zip' });
  const filename = `sla_audio_bundle_godot48_${sampleRate}hz.zip`;
  triggerFileDownload(blob, filename);

  return {
    filename,
    fileCount: zipEntries.length,
    totalBytes: zipBytes.byteLength,
  };
}
