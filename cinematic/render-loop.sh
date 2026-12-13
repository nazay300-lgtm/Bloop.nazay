#!/usr/bin/env bash
set -euo pipefail
scene="${1:-chat}"
case "$scene" in chat|call) ;; *) exit 2;; esac
mkdir -p cinematic/media cinematic/frames
# A true periodic animation, with one independently rendered image per frame.
# Run only after the scene's still is visually approved.
blender -b -t 4 -P cinematic/render_scene.py -- --scene "$scene" --out cinematic/frames --width 1280 --samples 24 --frames 144
cp "cinematic/frames/$scene-000.png" "cinematic/media/$scene.png"
ffmpeg -y -framerate 24 -i "cinematic/frames/$scene-%03d.png" -an -c:v libvpx-vp9 -crf 31 -b:v 0 -pix_fmt yuv420p "cinematic/media/$scene.webm"
