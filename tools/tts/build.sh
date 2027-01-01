#!/bin/sh
set -eu
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/tools/tts/target}"
RUSTFLAGS="-C target-feature=+simd128" cargo build --manifest-path tools/tts/Cargo.toml --release --target wasm32-unknown-unknown --locked
wasm-bindgen "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/dict_voice.wasm" --remove-name-section --remove-producers-section --omit-default-module-path --target web --out-dir src/tts
mv src/tts/dict_voice_bg.wasm public/tts/voice.wasm
