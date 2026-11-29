#!/usr/bin/env python3
"""
Local / Self-Hosted HTTP + CLI Inference Bridge for Oomni/mithi-v2-flash & Oomni/mithi-v1-flash.

Usage (CLI):
  python3 server/python/mithi_server.py --cli --model-dir ./models/mithi-v2-flash --lang hi --voice satvik --text "नमस्ते" --out out.wav

Usage (HTTP Server):
  python3 server/python/mithi_server.py --serve --model-dir ./models/mithi-v2-flash --host 127.0.0.1 --port 8081
"""

import argparse
import io
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer


def load_mithi_engine(model_dir: str):
    if model_dir not in sys.path:
        sys.path.insert(0, model_dir)
    from mithi_tts import Mithi  # type: ignore
    return Mithi(model_dir)


def synthesize_wav_bytes(engine, text: str, lang: str, voice: str) -> bytes:
    import soundfile as sf  # type: ignore

    audio = engine.synthesize(text, lang=lang, voice=voice)
    buf = io.BytesIO()
    sf.write(buf, audio, 24000, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def main():
    parser = argparse.ArgumentParser(description="Mithi v1/v2 Flash Local TTS Bridge")
    parser.add_argument("--cli", action="store_true", help="Run single synthesis and exit")
    parser.add_argument("--serve", action="store_true", help="Run local HTTP server")
    parser.add_argument("--model-dir", default=os.environ.get("MITHI_MODEL_DIR", "./models/mithi-v2-flash"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8081)
    parser.add_argument("--lang", default="hi")
    parser.add_argument("--voice", default="satvik")
    parser.add_argument("--text", default="")
    parser.add_argument("--out", default="output.wav")
    args = parser.parse_args()

    engine = load_mithi_engine(args.model_dir)

    if args.cli:
        if not args.text.strip():
            raise ValueError("Text is required in --cli mode")
        wav_bytes = synthesize_wav_bytes(engine, args.text.strip(), args.lang, args.voice)
        with open(args.out, "wb") as f:
            f.write(wav_bytes)
        print(f"Wrote {len(wav_bytes)} bytes to {args.out}")
        return

    class MithiHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/health":
                body = json.dumps({"status": "ok", "model_dir": args.model_dir}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            if self.path != "/v1/audio/speech":
                self.send_response(404)
                self.end_headers()
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"))
                text = str(payload.get("input", "")).strip()
                lang = str(payload.get("language", "hi")).strip() or "hi"
                voice = str(payload.get("voice", "satvik")).strip().lower() or "satvik"
                if not text:
                    raise ValueError("Empty input text")
                wav_bytes = synthesize_wav_bytes(engine, text, lang, voice)
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self.end_headers()
                self.wfile.write(wav_bytes)
            except Exception as exc:
                err = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)

    server = HTTPServer((args.host, args.port), MithiHandler)
    print(f"Mithi local TTS server listening on http://{args.host}:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
