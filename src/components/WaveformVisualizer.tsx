import { useEffect, useMemo, useRef } from 'react';
import { computeSfxWaveformPreview, getSharedAnalyser } from '../audio/synthEngine';
import { SfxParams } from '../audio/types';

interface WaveformVisualizerProps {
  params: SfxParams;
  playTriggerId: number;
}

export function WaveformVisualizer({ params, playTriggerId }: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const preview = useMemo(() => computeSfxWaveformPreview(params, 320), [params]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const playStartMs = playTriggerId > 0 ? performance.now() : 0;
    const durationMs = Math.max(120, preview.duration * 1000);

    const drawFrame = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(140, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep matte oscilloscope field
      ctx.fillStyle = '#090C11';
      ctx.fillRect(0, 0, width, height);

      // Calibrated reticle grid
      ctx.strokeStyle = '#171E2C';
      ctx.lineWidth = 1;
      const verticalDivs = 8;
      for (let i = 1; i < verticalDivs; i++) {
        const x = Math.round((width / verticalDivs) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      const horizontalDivs = 4;
      for (let j = 1; j < horizontalDivs; j++) {
        const y = Math.round((height / horizontalDivs) * j) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // 0 dB center axis
      const midY = height / 2;
      ctx.strokeStyle = '#253147';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(midY) + 0.5);
      ctx.lineTo(width, Math.round(midY) + 0.5);
      ctx.stroke();

      const ampScale = height * 0.42;

      // Envelope contour fill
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

      // Predicted procedural waveform trace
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

      // Live playback sweep + real-time AnalyserNode overlay during audition
      const elapsed = playTriggerId > 0 ? now - playStartMs : Infinity;
      const isActivePlay = elapsed >= 0 && elapsed < durationMs;

      if (isActivePlay) {
        const progress = Math.min(1, elapsed / durationMs);
        const playheadX = progress * width;

        const analyser = getSharedAnalyser();
        if (analyser) {
          const liveData = new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(liveData);
          ctx.beginPath();
          const stride = Math.max(1, Math.floor(liveData.length / 220));
          let idx = 0;
          for (let i = 0; i < liveData.length; i += stride) {
            const x = (idx / (liveData.length / stride)) * width;
            const y = midY - liveData[i] * ampScale * 1.1;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            idx++;
          }
          ctx.strokeStyle = 'rgba(254, 243, 199, 0.72)';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }

        ctx.strokeStyle = '#FEF3C7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(playheadX, 0);
        ctx.lineTo(playheadX, height);
        ctx.stroke();

        rafId = window.requestAnimationFrame(drawFrame);
      }

      // Time-axis markers along bottom edge
      ctx.fillStyle = '#64748B';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('0 ms', 8, height - 7);
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(durationMs / 2)} ms`, width / 2, height - 7);
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(durationMs)} ms`, width - 8, height - 7);
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [preview, playTriggerId]);

  return (
    <div className="border border-[#1E2738] bg-[#0F141E] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2.5 border-b border-[#1E2738] text-xs text-slate-400">
        <span className="font-medium text-slate-200">Oscilloscopio segnale</span>
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px] text-slate-400">
          <span>Durata {Math.round(preview.duration * 1000)} ms</span>
          <span aria-hidden="true">·</span>
          <span>Picco {Math.round(preview.peak * 100)}%</span>
          <span aria-hidden="true">·</span>
          <span>44.1 kHz / 16-bit PCM</span>
        </div>
      </div>
      <div className="relative h-44 w-full">
        <canvas
          ref={canvasRef}
          data-testid="sfx-oscilloscope"
          aria-label={`Forma d'onda procedurale per ${params.name}`}
          className="w-full h-full block cursor-crosshair"
        />
      </div>
    </div>
  );
}
