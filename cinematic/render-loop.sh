#!/usr/bin/env bash
set -euo pipefail
scene="${1:-chat}"
case "$scene" in chat|call) ;; *) exit 2;; esac
frames="${FRAMES:-48}"
width="${WIDTH:-960}"
samples="${SAMPLES:-24}"
mkdir -p cinematic/media cinematic/frames
for old in cinematic/frames/"$scene"-*.png; do [ ! -f "$old" ] || rm -- "$old"; done
blender -b -t 4 --python-exit-code 1 -P cinematic/render_scene.py -- --scene "$scene" --out cinematic/frames --width "$width" --samples "$samples" --frames "$frames"
python3 cinematic/check_frames.py cinematic/frames "$scene" "$frames"
cp "cinematic/frames/$scene-000.png" "cinematic/media/$scene.png"
# Low-resolution optical test loop. The final version will use approved quality settings.
ffmpeg -y -framerate 12 -start_number 0 -i "cinematic/frames/$scene-%03d.png" -frames:v "$((frames * 2))" -an -vf "fps=24,format=yuv420p" -c:v libvpx-vp9 -crf 30 -b:v 0 -g 48 "cinematic/media/$scene.webm"
ffprobe -v error -show_streams -show_format -of json "cinematic/media/$scene.webm" > "cinematic/media/$scene.json"
