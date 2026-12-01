#!/usr/bin/env python3
"""Decode a real render and create evidence for human/model visual review. No quality auto-pass."""
import argparse
import hashlib
import html
import json
from pathlib import Path
import shutil
import stat
import subprocess


def run(argv):
    result = subprocess.run(argv, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(f'{Path(argv[0]).name} failed ({result.returncode}): {result.stderr[-6000:]}')
    return result


def source_identity(path):
    info = path.stat()
    if not stat.S_ISREG(info.st_mode):
        raise RuntimeError('Source must be a regular movie file')
    return {'device': info.st_dev, 'inode': info.st_ino, 'size': info.st_size,
            'mtime_ns': info.st_mtime_ns, 'ctime_ns': info.st_ctime_ns}


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('video', type=Path)
    parser.add_argument('evidence_dir', type=Path)
    args = parser.parse_args()
    video = args.video.resolve(strict=True)
    destination = args.evidence_dir.resolve()
    # A fresh evidence directory prevents mixing old frames with a new render.
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    ffmpeg = shutil.which('ffmpeg')
    ffprobe = shutil.which('ffprobe')
    if not ffmpeg or not ffprobe:
        raise RuntimeError('Existing ffmpeg and ffprobe are required; do not install silently')
    initial_identity = source_identity(video)
    initial_sha256 = sha256_file(video)
    if source_identity(video) != initial_identity:
        raise RuntimeError('Source changed while computing its initial fingerprint; wait for rendering to finish')
    probe = json.loads(run([ffprobe, '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', str(video)]).stdout)
    stream = next((s for s in probe['streams'] if s['codec_type'] == 'video'), None)
    if stream is None:
        raise RuntimeError('No video stream')
    decoded = run([ffmpeg, '-hide_banner', '-v', 'error', '-i', str(video), '-map', '0:v:0', '-f', 'null', '-'])
    (destination / 'decode.log').write_text(decoded.stderr)
    # Every decoded frame is available, in display order. No sparse-only QA.
    frames = destination / 'frames'
    frames.mkdir(mode=0o700)
    run([ffmpeg, '-hide_banner', '-v', 'error', '-n', '-i', str(video), '-map', '0:v:0', '-vf', 'scale=960:-2', '-fps_mode', 'passthrough', '-q:v', '2', str(frames / 'frame-%06d.jpg')])
    files = sorted(frames.glob('frame-*.jpg'))
    if not files:
        raise RuntimeError('No frames were extracted; the evidence cannot be accepted')
    run([ffmpeg, '-hide_banner', '-v', 'error', '-n', '-i', str(video), '-vf', 'fps=4,scale=320:-2,tile=6x4', '-frames:v', '1', str(destination / 'contact-sheet.jpg')])
    diagnostics = run([ffmpeg, '-hide_banner', '-i', str(video), '-vf', 'blackdetect=d=0.2:pix_th=0.05,freezedetect=n=-50dB:d=0.5', '-an', '-f', 'null', '-'])
    (destination / 'diagnostics.log').write_text(diagnostics.stderr)
    final_sha256 = sha256_file(video)
    final_identity = source_identity(video)
    if final_identity != initial_identity or final_sha256 != initial_sha256:
        rejected = {'source': str(video), 'evidence_status': 'SOURCE_CHANGED_REJECTED',
                    'visual_status': 'NOT_REVIEWED', 'initial_identity': initial_identity,
                    'final_identity': final_identity, 'initial_sha256': initial_sha256,
                    'final_sha256': final_sha256,
                    'notes': 'Source changed during inspection. Extracted frames are untrusted; wait for rendering to finish and use a fresh evidence directory.'}
        (destination / 'inspection.json').write_text(json.dumps(rejected, ensure_ascii=False, indent=2))
        raise RuntimeError('Source changed during inspection; all extracted evidence has been rejected')
    report = {'source': str(video), 'sha256': final_sha256, 'source_identity': final_identity,
              'source_stability': 'unchanged across initial/final stat and SHA-256 checks',
              'stream': stream, 'format': probe['format'], 'decoded_frames': len(files),
              'decoder_errors': decoded.stderr, 'visual_status': 'NOT_REVIEWED',
              'contact_sheet': {'file': 'contact-sheet.jpg', 'start_seconds': 0,
                                'maximum_coverage_seconds': 6, 'sampling_fps': 4,
                                'note': 'Only the first six seconds (or the shorter source duration); all extracted frames are in frames.html.'},
              'notes': 'Black/freeze detections may be intentional. Inspect consecutive frames, timing, typography, edges, motion, clipping and color; record evidence before any revision.'}
    (destination / 'inspection.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    items = ''.join(f'<figure><img loading="lazy" src="frames/{p.name}" alt="Frame {i}"><figcaption>Frame {i}</figcaption></figure>' for i, p in enumerate(files, 1))
    (destination / 'frames.html').write_text('<!doctype html><html lang="zh"><meta charset="utf-8"><title>Actual render frames</title><style>body{background:#111;color:#ddd;font:14px system-ui}main{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}figure{margin:0}img{width:100%}figcaption{padding:6px}</style><h1>实际渲染连续帧</h1><p>'+html.escape(video.name)+'</p><main>'+items+'</main></html>')
    print(json.dumps({'evidence_dir': str(destination), 'frames': len(files), 'visual_status': 'NOT_REVIEWED'}, ensure_ascii=False))


if __name__ == '__main__':
    main()
