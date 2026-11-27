import type { GeneratedAudioResult } from '../shared/types.ts';

export interface HistoryAudioEntry {
  result: GeneratedAudioResult;
  customFileName: string;
  mp3Blob?: Blob;
}

const DB_NAME = 'human_voice_studio_session_db';
const DB_VERSION = 1;
const STORE_NAME = 'audio_history';

function openHistoryDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local history store'));
  });
}

export async function saveHistoryEntryToIndexedDB(entry: HistoryAudioEntry): Promise<void> {
  try {
    const db = await openHistoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({
        id: entry.result.id,
        result: entry.result,
        customFileName: entry.customFileName,
        mp3Blob: entry.mp3Blob,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful degradation if private browsing disables IndexedDB
  }
}

export async function loadHistoryFromIndexedDB(): Promise<HistoryAudioEntry[]> {
  try {
    const db = await openHistoryDB();
    const items = await new Promise<HistoryAudioEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as Array<{ id: string; result: GeneratedAudioResult; customFileName: string; mp3Blob?: Blob }>) ?? [];
        rows.sort((a, b) => b.result.createdAt.localeCompare(a.result.createdAt));
        resolve(rows.map((r) => ({
          result: r.result,
          customFileName: r.customFileName,
          mp3Blob: r.mp3Blob,
        })));
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items;
  } catch {
    return [];
  }
}

export async function deleteHistoryEntryFromIndexedDB(id: string): Promise<void> {
  try {
    const db = await openHistoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function clearHistoryIndexedDB(): Promise<void> {
  try {
    const db = await openHistoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

/**
 * Browser SpeechSynthesis fallback when offline or when neural TTS is unreachable.
 * Honest note: Web Speech API only streams to speakers and cannot produce downloadable MP3/WAV files.
 */
export function speakWithBrowserFallback(
  text: string,
  options: { lang?: string; rate?: number; pitch?: number; volume?: number; onEnd?: () => void; onError?: (msg: string) => void }
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options.onError?.('Browser Speech Synthesis is not supported in this browser.');
    return () => undefined;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = options.lang ?? 'en-IN';
  utterance.rate = Math.max(0.5, Math.min(2, options.rate ?? 1));
  utterance.pitch = Math.max(0.5, Math.min(2, options.pitch ?? 1));
  utterance.volume = Math.max(0, Math.min(1, options.volume ?? 1));

  const voices = window.speechSynthesis.getVoices();
  const preferred =
    voices.find((v) => v.lang.toLowerCase() === utterance.lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(utterance.lang.slice(0, 2).toLowerCase()));
  if (preferred) {
    utterance.voice = preferred;
  }

  utterance.onend = () => options.onEnd?.();
  utterance.onerror = (ev) => {
    if (ev.error !== 'interrupted' && ev.error !== 'canceled') {
      options.onError?.(`Browser speech error: ${ev.error}`);
    }
    options.onEnd?.();
  };

  window.speechSynthesis.speak(utterance);
  return () => {
    window.speechSynthesis.cancel();
  };
}
