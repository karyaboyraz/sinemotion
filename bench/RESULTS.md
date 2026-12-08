# Benchmark: sinemotion vs Remotion


## Update: constant quality is now the default (`--qp 23`)

The first run below used the encoders' VBR. Chrome's H.264 encoders ignored the target bitrate there
(0.5 and 20 Mbit/s gave byte-identical files) and undershot to ~3.9 Mbit/s, which cost quality on the
detailed `cards` scene. sinemotion now uses WebCodecs' quantizer mode, default qp 23. Same machine,
same composition, 2 runs each. Each MP4 is scored against its own engine's lossless PNG frames (sinemotion configs
against sinemotion's, Remotion configs against Remotion's; see [Results: quality](#results-quality)):

| config | time (median) | video bitrate | VMAF mean | VMAF min | `cards` scene |
|---|---:|---:|---:|---:|---:|
| `nm-hw-qp23` (new default) | 9.8 s | 9.59 Mbit/s | 97.2 | 89.8 | 97.2 |
| `nm-hw-qp18` | 9.9 s | 13.95 Mbit/s | 98.0 | 92.8 | 98.6 |
| `nm-sw-qp23` | 9.6 s | 9.60 Mbit/s | 97.2 | 89.6 | 97.2 |
| `nm-hw` (old VBR) | 12.2 s | 3.86 Mbit/s | 93.2 | 56.2 | 75.1 |
| `rm-c8-angle` (Remotion defaults, `--gl=angle`) | 37.5 s | 10.08 Mbit/s | 95.0 | 88.0 | 92.5 |
| `rm-c16-angle` (fastest Remotion) | 34.9 s | 10.08 Mbit/s | (same encode settings as c8) | | |

In quantizer mode the hardware and software paths produced the same bitrate and scores; Chrome may use
the same encoder for both there.
One composition, rendered by both engines from the same source file, on the same machine.
Measured on 4 Dec 2026. Every number below comes from `results/2026-12-04-rtx3090.json` (raw rows, including the commands that were run)
and `results/2026-12-04-rtx3090.log`.

## Setup

| | |
|---|---|
| machine | AMD Ryzen 7 9800X3D (8 cores / 16 threads), 31 GB RAM, NVIDIA RTX 3090 (driver 621.40) |
| OS | Windows 11 Pro 10.0.26200 |
| Node | 24.12.0 |
| ffmpeg (measurement, assets) | 9.1 full_build (gyan.dev), with libvmaf |
| sinemotion | 0.1.0, working tree as of commit `6e0092a` (synced to the PC at 15:45 local time); Chrome 158.0.8127.108 |
| Remotion | 4.0.533 (`remotion`, `@remotion/cli`), with its own Chrome Headless Shell 149.0.7790.0 |

The composition is `src/Bench.tsx`: 60 s, 1920×1080, 30 fps, 1800 frames, in six 10 s scenes. The scenes are a per-letter
spring title with blur and gradients, six image cards (3D transforms and CSS filters: saturate, contrast, hue-rotate), a 1080p H.264
clip in `<OffthreadVideo>` under a backdrop-filter lower third, an animated bar and line chart (SVG with drop-shadow), kinetic
type on a glass panel over a Ken Burns image, and 240 glowing particles with a conic gradient. Audio is a 60 s music bed with
a volume ramp, a 10 s second track and the clip's own audio. It is written against Remotion's API.
Remotion renders it through `src/index.tsx` (`registerRoot`); sinemotion renders the same file with `--remotion`.
The composition does not use `random()`, so both engines evaluate identical frames.
`gen-assets.mjs` generates every asset from ffmpeg test sources (mandelbrot, testsrc2, cellauto, life, gradients,
sine/aevalsrc), so nothing third-party is involved.

Remotion is a dev dependency of `bench/` only (its own `package.json`), never of sinemotion.

## How to reproduce

```bash
cd bench
npm install                       # Remotion 4.0.533 + React 19.1.0, for this folder only
node run.mjs                      # generates assets, 3 rounds of all configs, lossless references, VMAF/SSIM/PSNR
node run.mjs --quality none        # time and size only (no lossless references, no libvmaf needed)
```

On Windows, GPU Chrome needs an interactive session. We started `run.mjs` from a scheduled task. Over SSH, Chrome cannot create a
WebGL context.

Configs (each round runs every config once, in order, so slow drift is spread over all configs):

| config | command (paths shortened) |
|---|---|
| `nm-hw` | `node ../cli.mjs render src/Bench.tsx --remotion --public public --encoder hardware -o out.mp4` (4 tabs, NVENC through WebCodecs) |
| `nm-sw` | same with `--encoder software` (WebCodecs `prefer-software`, Chrome's built-in H.264 encoder) |
| `rm-c8` | `npx remotion render src/index.tsx Bench out.mp4 --concurrency=8` (all other options default: JPEG q80 frames, x264 CRF 18) |
| `rm-c8-angle` / `rm-c16-angle` | same with `--gl=angle` and `--concurrency=8` / `16` |
| `rm-c8-angle-br` | `--gl=angle --concurrency=8 --video-bitrate=3860k` (the bitrate `nm-hw` actually produced) |
| `rm-c8-angle-br7810` | `--gl=angle --concurrency=8 --video-bitrate=7810k` (the bitrate `nm-sw` actually produced) |

Wall time is measured from process start to exit. It includes bundling (esbuild for sinemotion, webpack for Remotion with its
default bundle cache), Chrome startup, rendering, encoding, the audio mix and the mux. The one-time Remotion browser download is excluded.

Before every run, `run.mjs` waits until no other render process is running: Chrome headless or Playwright, Chrome Headless Shell,
ffmpeg, Blender, or node running a renderer. It also requires GPU utilization ≤ 15 % and CPU load ≤ 20 %. During each run it samples the
process list every 10 s, excluding its own process tree, and logs GPU/CPU load before and after. A run during which a foreign
render process appeared is marked `loaded` and dropped from the summary. **None of the 21 runs was loaded.**

## Results: wall time and size (3 runs each, median with min to max)

| config | median wall time | min to max | fps (median) | file size | video bitrate | audio loudness |
|---|---:|---:|---:|---:|---:|---:|
| sinemotion `nm-sw` | **9.2 s** | 8.4 to 9.8 s | 196 | 60.6 MB | 7.81 Mbit/s | −15.7 LUFS |
| sinemotion `nm-hw` | 12.2 s | 11.0 to 13.0 s | 148 | 30.9 MB | 3.86 Mbit/s | −15.7 LUFS |
| Remotion `rm-c16-angle` (fastest Remotion) | **34.9 s** | 34.0 to 37.6 s | 52 | 78.1 MB | 10.08 Mbit/s | −17.3 LUFS |
| Remotion `rm-c8-angle` | 37.5 s | 37.5 to 39.6 s | 48 | 78.1 MB | 10.08 Mbit/s | −17.3 LUFS |
| Remotion `rm-c8` (default GL) | 47.3 s | 44.4 to 49.5 s | 38 | 67.9 MB | 8.73 Mbit/s | −17.3 LUFS |
| Remotion `rm-c8-angle-br` (3.86 Mbit/s target) | 42.6 s | 36.3 to 44.7 s | 42 | 28.9 MB | 3.53 Mbit/s | −17.3 LUFS |
| Remotion `rm-c8-angle-br7810` | 36.0 s | 35.6 to 39.3 s | 50 | 56.6 MB | 7.22 Mbit/s | −17.3 LUFS |

All outputs have 1800 frames of H.264 High with AAC audio. The fastest sinemotion config (9.2 s) is 3.8× faster than the fastest Remotion
config (34.9 s). sinemotion with NVENC (12.2 s) is 2.9× faster.

## Results: quality

**Reference.** Each engine also rendered all 1800 frames losslessly as PNG: `sinemotion still --frame 0,1,…` (the same
canvas the encoder receives) and `remotion render --sequence --image-format=png --concurrency=8 --gl=angle`.
Each MP4 is scored against **its own engine's** PNG frames, so the score is the loss added by the video pipeline (for Remotion
that includes its JPEG q80 frame capture) and is independent of small rendering differences between the engines. Both sides
are converted to 8-bit BT.709 limited-range 4:2:0 according to each file's own range and matrix tags.
Metrics come from ffmpeg `libvmaf` with the default model vmaf_v0.6.1, plus `psnr` and `float_ssim`.
The command is in `run.mjs` (`quality()`).

| config | video bitrate | VMAF mean | VMAF min | PSNR-Y | SSIM |
|---|---:|---:|---:|---:|---:|
| sinemotion `nm-hw` | 3.86 Mbit/s | 93.24 | 56.2 | 46.95 dB | 0.9964 |
| sinemotion `nm-sw` | 7.81 Mbit/s | 92.71 | 53.2 | 48.04 dB | 0.9956 |
| Remotion `rm-c8-angle` (CRF 18 default) | 10.08 Mbit/s | 95.01 | 88.0 | 42.26 dB | 0.9980 |
| Remotion `rm-c8-angle-br` | 3.53 Mbit/s | 90.27 | 57.9 | 40.48 dB | 0.9960 |
| Remotion `rm-c8-angle-br7810` | 7.22 Mbit/s | 93.01 | 71.8 | 41.34 dB | 0.9973 |
| Remotion `rm-c8` (default GL)¹ | 8.73 Mbit/s | 89.17 | 39.4 | 39.04 dB | 0.9876 |

¹ This config is scored against the `--gl=angle` reference, so its score also includes the rendering difference between GL backends.
It understates this config's encoder quality.

Mean VMAF per scene (each engine against its own reference):

| config | title | cards | clip | chart | kinetic | outro |
|---|---:|---:|---:|---:|---:|---:|
| `nm-hw` | 96.9 | 75.1 | 95.1 | 96.5 | 96.9 | 98.8 |
| `nm-sw` | 97.3 | 68.4 | 97.6 | 96.7 | 97.2 | 98.9 |
| `rm-c8-angle` | 94.5 | 92.5 | 95.8 | 95.0 | 95.5 | 96.7 |
| `rm-c8-angle-br` | 94.5 | 78.6 | 84.0 | 92.6 | 95.2 | 96.7 |
| `rm-c8-angle-br7810` | 95.0 | 88.1 | 89.3 | 93.4 | 95.3 | 97.0 |

**Do both engines draw the same frames?** Comparing sinemotion's PNG frames with Remotion's gives VMAF 75.9 and PSNR-Y 39.2 dB over
all frames, and VMAF 91.0 without the kinetic-type scene. In that scene the text wraps differently: Chrome 158 and
Chrome Headless Shell 149 lay out the same words with different line breaks, so those 300 frames do not match (VMAF ≈ 0). The cards
scene (filters on high-frequency images) also differs (VMAF 69). The outputs are similar but not pixel-identical. The
cross-engine scores are in the JSON (`ref` field).

## Real 27-minute video (internal)

**Not measured yet; next step.** The harness is ready in `bench/real/` (gitignored: it points at private project files).
It renders yt-studio's 27 min 1440p documentary (48,945 frames) with both engines from the same source tree. For Remotion, the `novamotion`/`sinemotion`
import is aliased to Remotion's own packages through webpack (`real/shim.ts`, `real/remotion.config.ts`).
The Remotion side of this harness has not been run yet, so the first run may need a fix.

```bash
bench/real/deploy.sh   # copies yt-studio src + harness to D:\nm-bench-real, npm install, Remotion browser
bench/real/run.sh      # sinemotion --encoder software ×2, then Remotion --concurrency=16 --gl=angle ×1; time + size only (--quality none)
```

## Limits

- One machine and one OS (Windows 11, RTX 3090, 9800X3D). Linux and macOS are not measured. On Windows, Remotion encodes on the CPU
  (x264); sinemotion encodes inside Chrome (NVENC or Chrome's software encoder).
- The two engines run different browsers: Chrome 158 for sinemotion, which needs HTML-in-Canvas, and Remotion's pinned Chrome Headless Shell 149.
- (First run only; superseded by `--qp`, see the update at the top.) In that run sinemotion's encoder was VBR with a target of
  `w·h·fps·0.26` (16.2 Mbit/s at 1080p30) and had no CLI option to change it. On this content it
  produced 3.86 Mbit/s with NVENC and 7.81 Mbit/s with the software encoder. Remotion was therefore also run at those two bitrates
  (x264 ABR reached 3.53 and 7.22 Mbit/s). The bitrates are close but not exactly equal.
- At similar bitrate, quality is mixed. sinemotion has the higher overall VMAF at about 3.9 Mbit/s (93.2 vs 90.3) and is about the same at about 7.5 Mbit/s
  (92.7 vs 93.0). It is clearly weaker on the hardest scene (cards: 75.1 / 68.4 vs 78.6 / 88.1) and has much lower minima (53 to 56 vs 58 to 72).
  The software encoder scores below NVENC on that scene despite twice the bitrate. Remotion's default (CRF 18, 10 Mbit/s) has the best quality and
  the largest file.
- Mixed loudness differs by 1.6 LU (−15.7 vs −17.3 LUFS) with the same volumes in the source. Not investigated.
- 3 runs per config. The spread is up to 8 s for Remotion and 2 s for sinemotion. Load detection uses process lists plus GPU/CPU snapshots,
  not a full system trace.
- Discarded data (not in the results): (1) a first pass during which an earlier copy of this script and another session's preview server were running
  on the PC; (2) a first VMAF pass whose frame pairing was wrong (`setpts=N/30/TB` on a 1/90000 time base paired some frames with
  their neighbour, which gave Remotion false VMAF 0 frames). It was fixed with `settb=1/30,setpts=N` and every quality number was recomputed.
  The log still shows the superseded lines after the timing section; the JSON contains only the recomputed ones.
- VMAF v0.6.1 models 1080p TV viewing. PSNR and SSIM are listed alongside it.
