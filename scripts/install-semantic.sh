#!/usr/bin/env bash
set -euo pipefail
umask 077
dir="$HOME/.cache/rdif/minilm-v1"
mkdir -p "$dir"
cd "$dir"
"${PYTHON:-python3.12}" -m venv venv
venv/bin/python -m pip install --disable-pip-version-check --only-binary=:all: onnxruntime==1.23.2 tokenizers==0.22.1 numpy==2.3.4
base=https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900
download_verified() {
  local dest="${1##*/}"
  if printf '%s  %s\n' "$2" "$dest" | sha256sum -c --status 2>/dev/null; then return; fi
  curl -fsSL --proto '=https' --retry 2 --max-time 180 "$base/$1" -o "$dest.part"
  printf '%s  %s\n' "$2" "$dest.part" | sha256sum -c -
  mv "$dest.part" "$dest"
}
download_verified tokenizer.json b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441
download_verified onnx/model_quantized.onnx 66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc
