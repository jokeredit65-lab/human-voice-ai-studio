import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileAudio,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioExportFormat, GeneratedAudioResult } from '../shared/types.ts';
import { downloadAudioWithProgress } from '../utils/api.ts';

interface AudioStudioPlayerProps {
  audio: GeneratedAudioResult | null;
  fallbackMp3Blob?: Blob;
  customFileName: string;
  onChangeFileName: (name: string) => void;
  onRegenerate?: () => void;
  isGenerating?: boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AudioStudioPlayer: React.FC<AudioStudioPlayerProps> = ({
  audio,
  fallbackMp3Blob,
  customFileName,
  onChangeFileName,
  onRegenerate,
  isGenerating = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const [downloadFormat, setDownloadFormat] = useState<AudioExportFormat | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const objectUrl = useMemo(() => {
    if (!fallbackMp3Blob) return null;
    return URL.createObjectURL(fallbackMp3Blob);
  }, [fallbackMp3Blob]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const effectiveSrc = useMemo(() => {
    if (!audio) return '';
    return objectUrl || audio.audioUrl;
  }, [audio, objectUrl]);

  // Reset playback state when active audio track changes
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(audio?.durationSec ?? 0);
    setPlayerError(null);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
      el.playbackRate = playbackRate;
      el.volume = isMuted ? 0 : volume;
    }
  }, [audio?.id, effectiveSrc]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = isMuted ? 0 : volume;
  }, [volume, isMuted]);

  // High-DPI Waveform Canvas Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audio) return;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 88;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const peaks = audio.peaks?.length ? audio.peaks : new Array(100).fill(0.2);
    const barCount = peaks.length;
    const gap = Math.max(2, width / barCount * 0.32);
    const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
    const effectiveDur = duration > 0 ? duration : audio.durationSec || 1;
    const progressRatio = Math.max(0, Math.min(1, currentTime / effectiveDur));

    const playedGradient = ctx.createLinearGradient(0, 0, width, 0);
    playedGradient.addColorStop(0, '#6366F1');
    playedGradient.addColorStop(1, '#8B5CF6');

    for (let i = 0; i < barCount; i++) {
      const peak = Math.max(0.08, Math.min(1, peaks[i]));
      const barHeight = Math.max(6, peak * (height - 14));
      const x = i * (barWidth + gap);
      const y = (height - barHeight) / 2;
      const barCenterRatio = (x + barWidth / 2) / width;

      if (barCenterRatio <= progressRatio) {
        ctx.fillStyle = playedGradient;
      } else if (hoverRatio !== null && barCenterRatio <= hoverRatio) {
        ctx.fillStyle = 'rgba(129, 140, 248, 0.42)';
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
      }

      const r = Math.min(barWidth / 2, 3);
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, r);
      ctx.fill();
    }

    // Playhead vertical line
    const playheadX = progressRatio * width;
    ctx.strokeStyle = '#C7D2FE';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 4);
    ctx.lineTo(playheadX, height - 4);
    ctx.stroke();

    ctx.restore();
  }, [audio, currentTime, duration, hoverRatio]);

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !audio) return;
    setPlayerError(null);

    try {
      if (isPlaying) {
        el.pause();
        setIsPlaying(false);
      } else {
        await el.play();
        setIsPlaying(true);
      }
    } catch (err) {
      setPlayerError(
        err instanceof Error
          ? `Audio playback blocked or expired (${err.message}). Try regenerating audio.`
          : 'Unable to play audio.'
      );
      setIsPlaying(false);
    }
  };

  const handleStop = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(false);
  };

  const handleSeekRatio = (ratio: number) => {
    const el = audioRef.current;
    const effectiveDur = duration > 0 ? duration : audio?.durationSec ?? 0;
    if (!el || effectiveDur <= 0) return;
    const target = Math.max(0, Math.min(effectiveDur, ratio * effectiveDur));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const handleSeekRelative = (deltaSec: number) => {
    const el = audioRef.current;
    const effectiveDur = duration > 0 ? duration : audio?.durationSec ?? 0;
    if (!el || effectiveDur <= 0) return;
    const target = Math.max(0, Math.min(effectiveDur, el.currentTime + deltaSec));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const handleWaveformPointer = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    handleSeekRatio(ratio);
  };

  const handleDownload = async (format: AudioExportFormat) => {
    if (!audio || downloadFormat) return;
    setPlayerError(null);
    setDownloadFormat(format);
    setDownloadProgress(0);
    try {
      await downloadAudioWithProgress({
        audioId: audio.id,
        format,
        filename: customFileName || audio.title,
        fallbackMp3Blob,
        onProgress: setDownloadProgress,
      });
    } catch (err) {
      setPlayerError(
        err instanceof Error ? err.message : `Failed to download ${format.toUpperCase()} file.`
      );
    } finally {
      setTimeout(() => {
        setDownloadFormat(null);
        setDownloadProgress(0);
      }, 600);
    }
  };

  if (!audio) {
    return (
      <section className="rounded-2xl border border-slate-800/80 bg-[#111524] p-6">
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-800/70 border border-slate-700/60 flex items-center justify-center text-indigo-400">
            <FileAudio className="w-6 h-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-white font-display">Audio Studio Ready</h3>
          <p className="mt-1 max-w-md text-sm text-slate-400">
            Generate voiceover or merge a multi-character story to inspect its waveform, scrub the timeline, and export MP3 or genuine PCM WAV.
          </p>
        </div>
      </section>
    );
  }

  const effectiveDuration = duration > 0 ? duration : audio.durationSec;

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-[#111524] p-4 sm:p-6">
      <audio
        ref={audioRef}
        src={effectiveSrc}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
        }}
        onError={() => {
          setIsPlaying(false);
          setPlayerError('Audio stream could not be decoded. Please regenerate the audio.');
        }}
      />

      {/* Track Metadata Row (Unboxed clean metadata per design guidelines) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-800/80 pb-4">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-white font-display truncate">{audio.title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="text-indigo-300 font-medium">
              Engine: {audio.providerLabel || audio.providerId}
            </span>
            {audio.fallbackUsed && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Auto-Fallback</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{audio.voiceSummary}</span>
            <span aria-hidden="true">·</span>
            <span>{audio.detectedLanguage}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{formatTime(effectiveDuration)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{formatBytes(audio.sizeBytesMp3)} MP3</span>
            {audio.chunksProcessed > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{audio.chunksProcessed} segments</span>
              </>
            )}
          </div>
        </div>

        {onRegenerate && (
          <button
            type="button"
            onClick={onRegenerate}
            disabled={isGenerating}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/60 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            <span>{isGenerating ? 'Regenerating...' : 'Regenerate Audio'}</span>
          </button>
        )}
      </div>

      {audio.warning && (
        <p className="mt-3 text-xs text-indigo-300 bg-indigo-950/40 border border-indigo-500/20 rounded-xl px-3.5 py-2">
          {audio.warning}
        </p>
      )}

      {playerError && (
        <p className="mt-3 text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-xl px-3.5 py-2">
          {playerError}
        </p>
      )}

      {/* Waveform & Timeline Visualization */}
      <div className="mt-4">
        <div
          className="relative rounded-xl bg-[#0B0E18] border border-slate-800/80 px-3 py-2 cursor-pointer select-none touch-none"
          onClick={(e) => handleWaveformPointer(e.clientX)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))));
          }}
          onMouseLeave={() => setHoverRatio(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) handleWaveformPointer(e.touches[0].clientX);
          }}
          role="slider"
          aria-label="Audio timeline scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') handleSeekRelative(5);
            if (e.key === 'ArrowLeft') handleSeekRelative(-5);
          }}
        >
          <canvas ref={canvasRef} className="w-full h-[84px] block" />
        </div>

        {/* Scrubber Range & Time Readout */}
        <div className="mt-2 flex items-center gap-3">
          <span className="text-xs font-mono-num text-slate-300 w-10 shrink-0">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, effectiveDuration)}
            step={0.05}
            value={Math.min(currentTime, effectiveDuration || 0)}
            onChange={(e) => handleSeekRatio(Number(e.target.value) / Math.max(0.1, effectiveDuration))}
            aria-label="Audio seek slider"
            className="studio-slider flex-1"
          />
          <span className="text-xs font-mono-num text-slate-400 w-10 text-right shrink-0">
            {formatTime(effectiveDuration)}
          </span>
        </div>

        {/* Multi-Character Segment Timeline Markers */}
        {audio.segmentTimestamps && audio.segmentTimestamps.length > 0 && (
          <div className="mt-3">
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">
              Dialogue Timeline (tap a line to jump)
            </div>
            <div className="flex gap-1 overflow-x-auto pb-1">
              {audio.segmentTimestamps.map((seg, idx) => {
                const isActive = currentTime >= seg.startSec && currentTime < seg.endSec + 0.15;
                return (
                  <button
                    key={`${seg.segmentId}-${idx}`}
                    type="button"
                    onClick={() => {
                      const el = audioRef.current;
                      if (el) {
                        el.currentTime = seg.startSec;
                        setCurrentTime(seg.startSec);
                        if (!isPlaying) void el.play().then(() => setIsPlaying(true)).catch(() => undefined);
                      }
                    }}
                    className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors whitespace-nowrap shrink-0 border cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600/25 border-indigo-400/70 text-white'
                        : 'bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="font-medium">{seg.speakerLabel}</span>
                    <span className="ml-1.5 font-mono-num text-[11px] text-slate-400">
                      {formatTime(seg.startSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Transport, Speed & Volume Controls */}
      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 active:scale-[0.98] transition-all min-h-[44px] cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{isPlaying ? 'Pause' : currentTime > 0.1 ? 'Resume' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={handleStop}
            aria-label="Stop playback"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:bg-slate-800 min-h-[44px] cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Stop</span>
          </button>

          <button
            type="button"
            onClick={() => handleSeekRelative(-5)}
            aria-label="Rewind 5 seconds"
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2.5 text-xs font-mono-num text-slate-300 hover:bg-slate-800 min-h-[44px] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>5s</span>
          </button>

          <button
            type="button"
            onClick={() => handleSeekRelative(5)}
            aria-label="Forward 5 seconds"
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2.5 text-xs font-mono-num text-slate-300 hover:bg-slate-800 min-h-[44px] cursor-pointer"
          >
            <span>5s</span>
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {/* Playback Speed */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Speed</span>
            <div className="flex items-center rounded-lg bg-[#0B0E18] p-1 border border-slate-800">
              {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={`px-2 py-1 text-xs font-mono-num rounded-md transition-colors min-h-[32px] cursor-pointer ${
                    playbackRate === spd
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Volume */}
          <div className="flex items-center gap-2 min-w-[140px]">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4 text-indigo-400" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                setIsMuted(false);
                setVolume(Number(e.target.value));
              }}
              aria-label="Player volume"
              className="studio-slider w-24"
            />
          </div>
        </div>
      </div>

      {/* Export Filename & Real MP3 / Genuine WAV Export */}
      <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex-1 max-w-md">
          <label htmlFor="export-filename-input" className="block text-xs font-medium text-slate-400 mb-1.5">
            Export File Name
          </label>
          <input
            id="export-filename-input"
            type="text"
            value={customFileName}
            onChange={(e) => onChangeFileName(e.target.value)}
            placeholder="human-voice-story"
            className="w-full rounded-xl border border-slate-800 bg-[#0B0E18] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none min-h-[44px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleDownload('mp3')}
            disabled={downloadFormat !== null}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-4 py-2.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>
              {downloadFormat === 'mp3' ? `Downloading MP3 (${downloadProgress}%)` : 'Download MP3'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownload('wav')}
            disabled={downloadFormat !== null}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-600/15 px-4 py-2.5 text-xs font-semibold text-violet-200 hover:bg-violet-600/25 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>
              {downloadFormat === 'wav' ? `Converting WAV (${downloadProgress}%)` : 'Download WAV (PCM)'}
            </span>
          </button>
        </div>
      </div>

      {downloadFormat && (
        <div className="mt-3">
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-150"
              style={{ width: `${downloadProgress}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            {downloadFormat === 'wav'
              ? 'Converting to uncompressed 16-bit 44.1kHz PCM WAV via FFmpeg...'
              : 'Streaming MP3 audio file...'}
          </p>
        </div>
      )}
    </section>
  );
};
