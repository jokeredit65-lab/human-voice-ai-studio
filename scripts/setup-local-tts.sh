#!/usr/bin/env bash
set -euo pipefail

# Self-Hosted Local Open-Source TTS Setup Helper
# Installs Oomni/mithi-v2-flash (CPU/GPU, ~199 MB, 10 voices) on a local PC/server.

MODEL_DIR="${1:-./models/mithi-v2-flash}"

echo "==> Installing Hugging Face Hub & downloading Oomni/mithi-v2-flash to $MODEL_DIR"
python3 -m pip install -U huggingface_hub
huggingface-cli download Oomni/mithi-v2-flash --local-dir "$MODEL_DIR"

echo "==> Installing Mithi Python dependencies (PyTorch CPU/GPU + Indic text tools)"
python3 -m pip install "torch>=2.4" "transformers>=5.0" "safetensors>=0.4" "sentencepiece>=0.2" \
  "numpy>=1.26" "soundfile>=0.12" "misaki[en]>=0.9.4" "espeakng-loader>=0.2.4" \
  "phonemizer-fork>=3.3.2" "spacy>=3.8" "num2words>=0.5"
python3 -m spacy download en_core_web_sm

echo ""
echo "Done! Start your local Mithi server on port 8081 with:"
echo "  python3 server/python/mithi_server.py --serve --model-dir \"$MODEL_DIR\" --host 127.0.0.1 --port 8081"
echo "Then set MITHI_SERVER_URL=\"http://127.0.0.1:8081\" in your backend environment."
