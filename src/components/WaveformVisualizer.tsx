import { useEffect, useMemo, useRef, useState } from 'react';
import { computeSfxWaveformPreview, getSharedAnalyser } from '../audio/synthEngine';
import { SampleRateOption, SfxParams } from '../audio/types';
import { LIMITER_CEILING_LINEAR, linearToDb } from '../audio/wavEncoder';

interface WaveformVisualizerProps {
  params?: SfxParams;
  playTriggerId?: number;
  isLiveStream?: boolean;
  sampleRate: SampleRateOption;
  title?: string;
}

export function WaveformVisualizer({
  params,
  playTriggerId = 0,
  isLiveStream = false,
  sampleRate,
  title = 'Analizzatore Segnale & Limiter -1.0 dBFS',
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<'waveform' | 'spectrum'>('waveform');
  const [livePeakDbfs, setLivePeakDbfs] = useState<number>(-96);

  const preview = useMemo(
    () => (params ? computeSfxWaveformPreview(params, 320) : null),
    [params]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const playStartMs = playTriggerId > 0 ? performance.now() : 0;
    const durationMs = preview ? Math.max(120, preview.duration * 1000) : 1000;
    let lastMeterUpdate = 0;

    const drawFrame = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(136, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep industrial dark glass canvas
      ctx.fillStyle = '#07090D';
      ctx.fillRect(0, 0, width, height);

      // Subtle technical grid
      ctx.strokeStyle = '#151C28';
      ctx.lineWidth = 1;
      for (let i = 1; i < 8; i++) {
        const x = Math.round((width / 8) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const y = Math.round((height / 4) * j) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      const elapsed = playTriggerId > 0 ? now - playStartMs : Infinity;
      const isAnimating = isLiveStream || (elapsed >= 0 && elapsed < durationMs);
      const analyser = getSharedAnalyser();

      if (viewMode === 'waveform') {
        const midY = height / 2;
        const ampScale = height * 0.43;

        // 0 dB centerline
        ctx.strokeStyle = '#253147';
        ctx.beginPath();
        ctx.moveTo(0, Math.round(midY) + 0.5);
        ctx.lineTo(width, Math.round(midY) + 0.5);
        ctx.stroke();

        // Mandatory -1.0 dBFS limiter ceiling rails
        const railOffset = LIMITER_CEILING_LINEAR * ampScale;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.48)';
        ctx.beginPath();
        ctx.moveTo(0, midY - railOffset);
        ctx.lineTo(width, midY - railOffset);
        ctx.moveTo(0, midY + railOffset);
        ctx.lineTo(width, midY + railOffset);
        ctx.stroke();
        ctx.restore();

        // Static predicted waveform when inspecting SFX
        if (preview) {
          ctx.beginPath();
          for (let i = 0; i < preview.envelope.length; i++) {
            const x = (i / (preview.envelope.length - 1)) * width;
            const y = midY - preview.envelope[i] * ampScale;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          for (let i = preview.envelope.length - 1; i >= 0; i--) {
            const x = (i / (preview.envelope.length - 1)) * width;
            const y = midY + preview.envelope[i] * ampScale;
            ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
          ctx.fill();

          ctx.beginPath();
          for (let i = 0; i < preview.samples.length; i++) {
            const x = (i / (preview.samples.length - 1)) * width;
            const y = midY - preview.samples[i] * ampScale;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.75;
          ctx.stroke();
        }

        // Real-time AnalyserNode trace during playback
        if (isAnimating && analyser) {
          const liveData = new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(liveData);
          let framePeak = 0;
          ctx.beginPath();
          const stride = Math.max(1, Math.floor(liveData.length / 220));
          let idx = 0;
          const totalPts = Math.ceil(liveData.length / stride);
          for (let i = 0; i < liveData.length; i += stride) {
            const sample = liveData[i];
            if (Math.abs(sample) > framePeak) framePeak = Math.abs(sample);
            const x = (idx / Math.max(1, totalPts - 1)) * width;
            const y = midY - sample * ampScale * 1.05;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            idx++;
          }
          ctx.strokeStyle = isLiveStream ? '#F59E0B' : 'rgba(254, 243, 199, 0.8)';
          ctx.lineWidth = isLiveStream ? 1.8 : 1.25;
          ctx.stroke();

          if (now - lastMeterUpdate > 90) {
            lastMeterUpdate = now;
            setLivePeakDbfs(Number(linearToDb(Math.min(LIMITER_CEILING_LINEAR, framePeak)).toFixed(1)));
          }
        }

        if (!isLiveStream && preview && elapsed >= 0 && elapsed < durationMs) {
          const progress = Math.min(1, elapsed / durationMs);
          const playheadX = progress * width;
          ctx.strokeStyle = '#FEF3C7';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(playheadX, 0);
          ctx.lineTo(playheadX, height);
          ctx.stroke();
        }

        ctx.fillStyle = '#64748B';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('-1.0 dBFS LIMITER', 8, 13);
        if (preview) {
          ctx.fillText('0 ms', 8, height - 7);
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(durationMs / 2)} ms`, width / 2, height - 7);
          ctx.textAlign = 'right';
          ctx.fillText(`${Math.round(durationMs)} ms`, width - 8, height - 7);
        }
      } else {
        // Real-time FFT Spectrum / Static DFT Spectrum View
        let bars: number[];
        if (isAnimating && analyser) {
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteFrequencyData(freqData);
          const binCount = 48;
          bars = new Array(binCount);
          const step = Math.max(1, Math.floor((freqData.length * 0.65) / binCount));
          for (let b = 0; b < binCount; b++) {
            bars[b] = freqData[b * step] / 255;
          }
        } else if (preview) {
          bars = preview.spectrum;
        } else {
          bars = new Array(48).fill(0.03);
        }

        const padX = 10;
        const usableW = width - padX * 2;
        const gap = 2;
        const barW = Math.max(2, usableW / bars.length - gap);
        const maxBarH = height - 28;

        for (let i = 0; i < bars.length; i++) {
          const val = Math.max(0.02, Math.min(1, bars[i]));
          const barH = val * maxBarH;
          const x = padX + i * (barW + gap);
          const y = height - 18 - barH;
          ctx.fillStyle = val > 0.85 ? '#EF4444' : '#F59E0B';
          ctx.fillRect(x, y, barW, barH);
        }

        ctx.fillStyle = '#64748B';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('60 Hz', 8, height - 5);
        ctx.textAlign = 'center';
        ctx.fillText('1.5 kHz', width / 2, height - 5);
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(sampleRate / 2000)} kHz`, width - 8, height - 5);
      }

      if (isAnimating) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [preview, playTriggerId, isLiveStream, viewMode, sampleRate]);

  const displayedPeakDb = isLiveStream
    ? livePeakDbfs
    : preview
      ? preview.peakDbfs
      : -96;
  const isLimiterEngaged = preview ? preview.limiterActive : displayedPeakDb >= -1.2;

  return (
    <div className="dark-glass-panel rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 border-b border-[#222C3C] text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-semibold text-slate-200 truncate">{title}</span>
          <div
            role="group"
            aria-label="Modalità analizzatore"
            className="inline-flex p-0.5 bg-[#080A0E] border border-[#222C3C] rounded"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'waveform'}
              onClick={() => setViewMode('waveform')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                viewMode === 'waveform'
                  ? 'bg-[#1D273A] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Forma d&apos;onda
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'spectrum'}
              onClick={() => setViewMode('spectrum')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                viewMode === 'spectrum'
                  ? 'bg-[#1D273A] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Spettro FFT
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px] text-slate-400">
          {preview && (
            <>
              <span>{Math.round(preview.duration * 1000)} ms</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span
            className={
              isLimiterEngaged
                ? 'text-amber-400 font-medium'
                : 'text-emerald-400 font-medium'
            }
          >
            Picco {displayedPeakDb <= -90 ? '-∞' : `${displayedPeakDb.toFixed(1)}`} dBFS
          </span>
          <span aria-hidden="true">·</span>
          <span className={isLimiterEngaged ? 'text-rose-400' : 'text-slate-400'}>
            {isLimiterEngaged ? 'Limiter -1.0 dBFS attivo' : 'Headroom OK (<= -1.0 dBFS)'}
          </span>
        </div>
      </div>

      <div className="relative h-40 w-full">
        <canvas
          ref={canvasRef}
          data-testid="audio-analyzer-canvas"
          aria-label={
            params
              ? `Analizzatore ${viewMode === 'waveform' ? "forma d'onda" : 'spettro'} per ${params.name}`
              : 'Analizzatore segnale master BGM'
          }
          className="w-full h-full block cursor-crosshair"
        />
      </div>
    </div>
  );
}
