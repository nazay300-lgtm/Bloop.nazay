# Bloop — cinematic preview (not a public release)
The previous 1.9.1 crop-based composition is deliberately not replaced in main yet.
This branch creates two independent actual Blender/Cycles environments: an iceberg sidebar and a cave for calls. The camera is locked; no UI is baked into art. The geometry, surface and ice material are generated procedurally. Rendering is offline, not a permanent GPU burden on the user's PC.

Preview: `blender -b -P cinematic/render_scene.py -- --scene chat --out cinematic/output --frames 1`.
The GitHub preview workflow renders each scene and uploads PNG plus editable .blend, without publishing an installer.
After inspecting the actual stills, render a loop (e.g. --frames 144 --width 1280 --samples 24, estimate runner usage first); encode it with ffmpeg. Use the included integration experiment only after approved frames/video exist. Keep existing functional controls, settings, Radmin, and scene isolation. No claim of visual equivalence until render inspection.

The interface preview job uses the actual rendered PNGs in Electron and captures both UI scenes. Playback is ready for optional WebM loops; poster fallback remains visible with effects off or on playback failure. Only the visible scene plays, and the old GPU water stops when a cinematic scene is available. Generate final video with `bash cinematic/render-loop.sh chat` and `bash cinematic/render-loop.sh call` after inspecting the previews. No stable version change or public installer publication in this branch.

Refinement pass: reviewed the second call render, reduced periodic ledges and fine surface noise, added warped optical highlights on the actual water mesh, softened spot falloff, added foreground ice at the cave foot. Optical highlights are an artistic approximation, not a fluid simulation. The alternate preview branch preserves the previous run and stable app.

Animation branch: added frame-range rendering, PNG sequence verification, a short loop encoder and media lifecycle tests with synthetic footage (not production artwork). Background videos pause when hidden, in eco mode, on scene exit or with effects disabled. Final animation rendering awaits inspection of the current stills. Raw frames and Blender files are excluded from installer packaging.
