# HUMAN VOICE AI STUDIO

A full-stack AI Text-to-Speech and Multi-Character Voice Studio built with React, TypeScript, Tailwind CSS, Express, FFmpeg, and Microsoft Edge Neural TTS.

## Features

- **Single-Voice Text-to-Speech Studio**: Supports Hindi (`hi-IN`), Bengali India (`bn-IN`), Bengali Bangladesh (`bn-BD`), Hinglish (`en-IN`), and English (`en-*`) with automatic script detection, multilingual phrase-level voice switching, natural breathing pauses, long-text chunking preserving sentence order and paragraph breaks, sentence-level overrides, and Browser SpeechSynthesis offline fallback.
- **Multi-Character Voice Studio**: Cast up to 10 characters with distinct voices, languages (`hi-IN`, `bn-IN`, `bn-BD`, `en-IN`, `en-US`, `en-GB`), speeds, pitches, and styles. Parse `[CHARACTER]: dialogue` scripts automatically, set per-line language/voice overrides, edit/reorder lines, preview individual lines, adjust inter-line pauses, and merge with consistent FFmpeg loudness normalization.
- **Audio Studio**: Interactive Canvas waveform visualization, clickable segment timeline markers, play/pause/resume/stop, playback speed (`0.75x`–`2x`), volume control, custom export filenames, MP3 export, and genuine server-side FFmpeg 16-bit 44.1kHz PCM WAV conversion.
- **Voice Library & Session History**: Browse 300+ discovered neural voices (including dynamic Bengali India & Bangladesh Male/Female voices) and replay/rename/download/delete generated audio stored in browser IndexedDB.
- **Installable PWA**: Configured with `vite-plugin-pwa`, Web App Manifest, Service Worker, and Android/iOS install prompt.

## Prerequisites

- **Node.js** `>= 20` (tested on Node `v22.23`)
- **FFmpeg** installed on system `PATH` (used for audio concatenation, silence insertion, waveform peak extraction, and genuine MP3-to-WAV conversion)
- **Internet connection** on the server for Microsoft Edge Neural TTS (`msedge-tts`)

## Installation & Running

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

For production build & run:

```bash
npm run build
NODE_ENV=production npm start
```

## Installing on Android (PWA)

1. Open the hosted HTTPS URL in **Chrome for Android**.
2. Tap **Install App** in the studio header (or open Chrome's **⋮** menu → **Install app**).
3. Launch **VoiceStudio** from your Android home screen.

## Limitations & Dependencies

- **Edge TTS Internet Requirement**: Microsoft Edge Read Aloud is a free external service that requires internet connectivity and may apply rate limits during heavy automated bursts.
- **Prosody Approximations**: Edge Read Aloud does not support native emotional acting tags (`mstts:express-as`). Delivery moods and voice styles use clearly labeled speaking rate, pitch, volume, and pause approximations.
- **Browser Fallback**: Offline Browser SpeechSynthesis preview only plays audio through your device speakers and cannot export MP3/WAV files.
- **Session Storage**: Generated server audio caches expire after 30 minutes; local browser history is stored in IndexedDB.
