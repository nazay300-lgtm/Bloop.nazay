# Bloop — cinematic preview (not a public release)
The previous 1.9.1 crop-based composition is deliberately not replaced in main yet.
This branch creates two independent actual Blender/Cycles environments: an iceberg sidebar and a cave for calls. The camera is locked; no UI is baked into art. The geometry, surface and ice material are generated procedurally. Rendering is offline, not a permanent GPU burden on the user's PC.

Preview: `blender -b -P cinematic/render_scene.py -- --scene chat --out cinematic/output --frames 1`.
The GitHub preview workflow renders each scene and uploads PNG plus editable .blend, without publishing an installer.
After inspecting the actual stills, render a loop (e.g. --frames 144 --width 1280 --samples 24, estimate runner usage first); encode it with ffmpeg. Use the included integration experiment only after approved frames/video exist. Keep existing functional controls, settings, Radmin, and scene isolation. No claim of visual equivalence until render inspection.
