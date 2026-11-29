import React, { useState } from 'react';
import { Download, History, Play, Trash2 } from 'lucide-react';
import type { AudioExportFormat } from '../shared/types.ts';
import { downloadAudioWithProgress } from '../utils/api.ts';
import type { HistoryAudioEntry } from '../utils/audioStorage.ts';

interface AudioHistoryViewProps {
  entries: HistoryAudioEntry[];
  activeAudioId: string | null;
  onSelectForPlayback: (entry: HistoryAudioEntry) => void;
  onRenameEntry: (id: string, newName: string) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const AudioHistoryView: React.FC<AudioHistoryViewProps> = ({
  entries,
  activeAudioId,
  onSelectForPlayback,
  onRenameEntry,
  onDeleteEntry,
  onClearAll,
}) => {
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDownload = async (entry: HistoryAudioEntry, format: AudioExportFormat) => {
    const key = `${entry.result.id}-${format}`;
    setDownloadingKey(key);
    setErrorMsg(null);
    try {
      await downloadAudioWithProgress({
        audioId: entry.result.id,
        format,
        filename: entry.customFileName || entry.result.title,
        fallbackMp3Blob: entry.mp3Blob,
        onProgress: () => undefined,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Failed to export ${format.toUpperCase()}.`
      );
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white font-display">Session Audio History</h1>
          <p className="mt-1 text-sm text-slate-400">
            Audio generated in this session is cached in your browser&apos;s local IndexedDB storage. Server-side WAV conversion cache expires after 30 minutes of inactivity.
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/60 min-h-[42px] self-start sm:self-auto cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Session History</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-slate-800/80 bg-[#111524] p-10 text-center">
          <div className="mx-auto w-12 h-12 rounded-xl bg-slate-800/70 flex items-center justify-center text-indigo-400">
            <History className="w-6 h-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-white font-display">No generated audio yet</h2>
          <p className="mt-1 text-sm text-slate-400">
            Generate speech in Text to Speech or Multi Voice Studio to see your recordings here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => {
            const isSelected = activeAudioId === entry.result.id;
            return (
              <div
                key={entry.result.id}
                className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                  isSelected
                    ? 'border-indigo-500/60 bg-[#14192C]'
                    : 'border-slate-800/80 bg-[#111524]'
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex-1 min-w-0 space-y-2">
                    <input
                      type="text"
                      value={entry.customFileName}
                      onChange={(e) => onRenameEntry(entry.result.id, e.target.value)}
                      aria-label="Audio file name"
                      className="w-full max-w-md rounded-lg border border-slate-800 bg-[#0B0E18] px-3 py-1.5 text-sm font-medium text-white focus:border-indigo-500 focus:outline-none min-h-[38px]"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>{entry.result.mode === 'multi' ? 'Multi-Character Story' : 'Single Voice'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-300 font-medium">
                        {entry.result.providerLabel || entry.result.providerId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.result.voiceSummary}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{formatDuration(entry.result.durationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(entry.result.createdAt).toLocaleTimeString()}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectForPlayback(entry)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 min-h-[40px] cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Load in Studio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDownload(entry, 'mp3')}
                      disabled={downloadingKey !== null}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/25 min-h-[40px] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingKey === `${entry.result.id}-mp3` ? 'Saving...' : 'MP3'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDownload(entry, 'wav')}
                      disabled={downloadingKey !== null}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-600/15 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-600/25 min-h-[40px] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingKey === `${entry.result.id}-wav` ? 'Converting...' : 'WAV'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.result.id)}
                      aria-label="Delete history entry"
                      className="inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-400 hover:border-rose-500/40 hover:text-rose-300 min-h-[40px] min-w-[40px] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
