# ReelForge

**Declarative SaaS & GitHub-Repo Launch Video + 4-Ratio Ad Engine**

Turn any live web app URL into a **16:9 Launch Hero video**, **9:16 Reels / Shorts / TikTok cut** (with strict platform HUD safe zones), **1:1 / 4:5 social feed cuts**, and a lightweight **GitHub README GIF** — driven by a single `reelforge.spec.json`, **Playwright real-UI capture**, **FFmpeg smooth-zoom compositing**, and **free Google Colab GPU (`h264_nvenc`)**.

[![Live Workbench](https://img.shields.io/badge/Live_Workbench-sunxiuguo.github.io%2Freelforge-F05A28?style=flat-square)](https://sunxiuguo.github.io/reelforge/)
[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/sunxiuguo/reelforge/blob/main/colab/reelforge_gpu_render.ipynb)
[![CI](https://github.com/sunxiuguo/reelforge/actions/workflows/ci.yml/badge.svg)](https://github.com/sunxiuguo/reelforge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg?style=flat-square)](LICENSE)

---

## Live Dogfood Output (Rendered Directly by ReelForge)

Both teasers below were captured directly from live production web apps via `reelforge capture` (Playwright 2x DPI) and composited via `reelforge render` (smooth eased zoom, studio framing, Frame-0 hook, safe-zone captions, and palette-optimized README GIF):

| FlowStage (`sunxiuguo.github.io/flowstage`) | KeyDock (`sunxiuguo.github.io/keydock`) |
| :---: | :---: |
| ![FlowStage ReelForge README GIF](public/demos/flowstage-readme.gif) | ![KeyDock ReelForge README GIF](public/demos/keydock-readme.gif) |
| [Watch 16:9 MP4](public/demos/flowstage-16x9.mp4) · [Storyboard Spec](examples/flowstage-launch.reelforge.json) | [Watch 16:9 MP4](public/demos/keydock-16x9.mp4) · [Storyboard Spec](examples/keydock-launch.reelforge.json) |

---

## Why ReelForge

Most indie SaaS and DevTool launches either spend **$2,000–$5,000** on a motion agency or lose a weekend fighting screen recorders every time the UI changes.

ReelForge treats your launch video like code:

1. **Interactive Browser Storyboard Workbench** ([sunxiuguo.github.io/reelforge](https://sunxiuguo.github.io/reelforge/)): edit scenes, camera focus points, zoom curves, Playwright actions, and inspect real-time **16:9 / 9:16 / 1:1 / 4:5 platform safe-zone overlays** on an animated HTML5 Canvas monitor.
2. **Real UI Capture (`reelforge capture`)**: drives Playwright against your live HTTPS app at `2x` DPR, clicks tabs/modals deterministically, records interaction events, and guards every request against SSRF/private-network targets.
3. **FFmpeg Smooth-Zoom & Safe-Zone Compositor (`reelforge render`)**: compiles declarative specs into injection-proof FFmpeg argv arrays (`expansion=none` drawtext escaping, zero shell concatenation), renders `h264_nvenc` (GPU) or `libx264` (CPU), mixes `-14 LUFS` audio, exports lightweight README GIFs, and verifies Frame 0 is never black.
4. **1-Click Google Colab GPU Execution**: export a self-contained `.ipynb` or run `colab/reelforge_gpu_render.py` on NVIDIA T4/L4/A100 GPUs with `h264_nvenc` (verified on Colab Tesla T4: 4s 1080p30 H.264 + AAC encoded in **1.36s**).

---

## Quickstart

### 1. Design in the Browser (Zero Install)
Open **[https://sunxiuguo.github.io/reelforge/](https://sunxiuguo.github.io/reelforge/)**, load a preset (`FlowStage`, `KeyDock`, or `Custom SaaS URL`), preview all 4 aspect ratios with safe-zone overlays, and click **Colab GPU `.ipynb`** or **Spec `.json`**.

### 2. Run Locally via CLI (Node 20+ & FFmpeg)

```bash
git clone https://github.com/sunxiuguo/reelforge.git
cd reelforge
npm install
npm run build

# 1. Validate spec & 4 launch-video invariants
node scripts/reelforge.mjs validate examples/flowstage-launch.reelforge.json

# 2. Capture real 2x DPI UI scenes via Playwright
node scripts/reelforge.mjs capture examples/flowstage-launch.reelforge.json \
  --out .reelforge-work/flowstage/assets

# 3. Render 16:9 + 9:16 MP4s, README GIF, and 2x2 QA contact sheet
node scripts/reelforge.mjs render examples/flowstage-launch.reelforge.json \
  --assets .reelforge-work/flowstage/assets \
  --out .reelforge-work/flowstage/out \
  --ratios 16:9,9:16 --gif --contact-sheet
```

### 3. Render on Free Google Colab GPU (`h264_nvenc`)

Click **Open in Colab** above, or run headlessly with Google Colab CLI (`colab`):

```bash
# Quick NVIDIA NVENC GPU verification (auto-stops VM on exit)
colab --auth adc run --gpu T4 --timeout 180 colab/reelforge_gpu_render.py -- --smoke-test

# Full Playwright capture + NVENC multi-ratio render + README GIF
python3 colab/reelforge_gpu_render.py \
  --spec examples/flowstage-launch.reelforge.json \
  --out out_videos --capture-playwright --gif
```

---

## 4 Built-In Launch Video Invariants

Every storyboard is audited in real time in both the browser Workbench and `reelforge validate`:

| Invariant | Rule Enforced |
| :--- | :--- |
| **`INV-PROMO-01`** | **Frame-0 High-Contrast Hook**: Scene 1 renders immediately at full opacity with a concise headline (`<= 8 words`, `>= 2.0s`) — no blank fade-in or logo intro. |
| **`INV-PROMO-02`** | **100% Real Public UI Capture**: All scene URLs must pass strict HTTPS + SSRF validation (blocks `file://`, `javascript:`, RFC1918, loopback, link-local, IPv6 private, and cloud metadata IPs unless `--allow-localhost` is explicitly opted in locally). |
| **`INV-PROMO-03`** | **4-Ratio Safe-Zone Compliance**: Captions stay inside platform HUD bounds (`9:16` reserves top `108px`, bottom `320px`, right `120px` for Reels/Shorts/TikTok overlays) with a `>= 24px` legibility floor. |
| **`INV-PROMO-04`** | **Trackable CTA Loop**: Closing CTA requires a verified URL with UTM attribution so launch traffic converts measurably. |

---

## 48h Done-For-You Launch Video Sprint

Want a commercial launch film + multi-ratio ad pack without spending 15 hours recording, writing hooks, and tuning subtitles? Send only your live URL — we handle scripting, real UI capture, voiceover, GPU rendering, and frame QA in 48 hours.

| Tier | USD | CNY (爱发电直付) | Deliverables | Turnaround |
| :--- | :---: | :---: | :--- | :---: |
| **Launch Hero Pack** | **$299** | **¥1,999** | 1× 45–60s 1080p60 16:9 Launch Hero video + studio voiceover + `-14 LUFS` mix + 15s README GIF + 1 edit round | **48h** |
| **4-Ratio Full Launch Pack** *(Recommended)* | **$599** | **¥3,999** | Hero Pack + 3× 9:16 vertical hook variants + 1:1 X/LinkedIn cut + 4:5 portrait cut + 3 thumbnails + source spec | **48h** |
| **Global 3-Language Pack** | **$999** | **¥5,999** | Complete 4-Ratio Pack localized into 3 target languages with native-accent voiceovers & localized UI captions | **72h** |

- **International Booking (USD)**: [Email sunxg5512@gmail.com](mailto:sunxg5512@gmail.com?subject=ReelForge%2048h%20Launch%20Video%20Sprint) with your product URL and launch date.
- **国内人民币直付 (CNY · 微信/支付宝)**: [爱发电 https://afdian.com/a/neatjar](https://afdian.com/a/neatjar)

---

## Security Model

- **Zero shell concatenation**: FFmpeg and FFprobe always execute via explicit `argv` arrays (`execFileSync` / `subprocess.run`), local inputs are pinned with `-protocol_whitelist file -f image2`, PNG headers are verified, and drawtext filters use `expansion=none`.
- **Safe Notebook export**: Storyboard JSON is Base64-encoded inside generated `.ipynb` notebooks (preventing Python string breakout) and fetches a pinned release script (`v0.1.0`).
- **SSRF & Sandbox defense**: Playwright capture runs with Chromium OS sandboxing enabled on non-root hosts, `serviceWorkers: 'block'`, context-level route DNS filtering, and post-redirect URL verification. *Note for multi-tenant hosted deployments*: Playwright's Chromium Fetch layer auto-follows HTTP 30x redirects internally before returning to JS route callbacks, so hosted/untrusted-input deployments should pair ReelForge with a network-level egress proxy (e.g. Smokescreen or VPC egress firewall).

---

## Development & Verification

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Vitest unit & security test suite
npm run build       # Production Vite workbench + Node engine bundle
```

## License

MIT © 2026 [sunxiuguo](https://github.com/sunxiuguo)
