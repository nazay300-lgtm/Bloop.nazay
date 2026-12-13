"""Validate frame continuity and dimensions before encoding; no third-party dependencies."""
import argparse, pathlib, struct
p=argparse.ArgumentParser()
p.add_argument('directory',type=pathlib.Path)
p.add_argument('scene',choices=['chat','call'])
p.add_argument('frames',type=int)
a=p.parse_args()
if a.frames<2:raise SystemExit('Animation requires at least two frames')
size=None
for i in range(a.frames):
    path=a.directory/f'{a.scene}-{i:03d}.png'
    with path.open('rb') as f:
        header=f.read(24)
    if len(header)!=24 or header[:8]!=b'\x89PNG\r\n\x1a\n' or header[12:16]!=b'IHDR':
        raise SystemExit(f'Invalid PNG: {path}')
    dims=struct.unpack('>II',header[16:24])
    if size is None:size=dims
    if dims!=size or min(dims)<16:raise SystemExit(f'Invalid frame dimensions: {path}')
print(f'{a.scene}: {a.frames} consecutive frames, {size[0]}x{size[1]}')
