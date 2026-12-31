#!/usr/bin/env python3
"""
ReelForge Google Colab GPU Renderer (NVENC + edge-tts + Playwright real UI capture).

Run directly on Google Colab Free/Pro GPU via Colab CLI:
  colab --auth adc run --gpu T4 --timeout 180 colab/reelforge_gpu_render.py -- --smoke-test

Or render a full storyboard spec with Playwright + NVENC GPU:
  python3 colab/reelforge_gpu_render.py --spec reelforge.spec.json --out out_videos --capture-playwright --gif
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlparse


RATIO_PROFILES = {
    "16:9": {
        "w": 1920,
        "h": 1080,
        "safe": {"top": 48, "bottom": 72, "left": 64, "right": 64},
        "stage": {"x": 80, "y": 56, "w": 1760, "h": 968},
        "min_px": 28,
        "head_px": 48,
        "sub_px": 26,
    },
    "9:16": {
        "w": 1080,
        "h": 1920,
        "safe": {"top": 108, "bottom": 320, "left": 48, "right": 120},
        "stage": {"x": 48, "y": 470, "w": 912, "h": 590},
        "min_px": 26,
        "head_px": 46,
        "sub_px": 26,
    },
    "1:1": {
        "w": 1080,
        "h": 1080,
        "safe": {"top": 56, "bottom": 84, "left": 56, "right": 56},
        "stage": {"x": 56, "y": 200, "w": 968, "h": 560},
        "min_px": 26,
        "head_px": 44,
        "sub_px": 25,
    },
    "4:5": {
        "w": 1080,
        "h": 1350,
        "safe": {"top": 64, "bottom": 112, "left": 56, "right": 56},
        "stage": {"x": 56, "y": 290, "w": 968, "h": 580},
        "min_px": 26,
        "head_px": 46,
        "sub_px": 26,
    },
}

THEME_COLORS = {
    "cinema-dark": {"bg": "0x0B0C0E", "fg": "0xF3F1EC", "muted": "0xA3A8B2"},
    "studio-slate": {"bg": "0x0F131A", "fg": "0xF4F6FA", "muted": "0xA3AEBF"},
    "warm-editorial": {"bg": "0x141210", "fg": "0xF5F0E8", "muted": "0xB8ADA0"},
}

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/opentype/cantarell/Cantarell-ExtraBold.otf",
]

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
SAFE_SLUG_RE = re.compile(r"\A[a-z0-9][a-z0-9-]{0,47}\Z")
SAFE_SCENE_ID_RE = re.compile(r"\A[a-z0-9][a-z0-9_-]{0,39}\Z")
SAFE_HEX_RE = re.compile(r"\A#[0-9a-fA-F]{6}\Z")
SAFE_VOICE_RE = re.compile(r"\A[A-Za-z0-9_-]{2,48}\Z")


def ensure_inside_dir(base_dir: Path, child_name: str, must_exist: bool = False) -> Path:
    base_real = Path(os.path.realpath(str(base_dir)))
    candidate = base_real / child_name
    if must_exist:
        if candidate.is_symlink() or not candidate.is_file():
            raise ValueError(f"Asset is missing, symlinked, or not a regular file: {child_name}")
        target_real = Path(os.path.realpath(str(candidate)))
    else:
        target_real = Path(os.path.abspath(str(candidate)))
    try:
        target_real.relative_to(base_real)
    except ValueError as exc:
        raise ValueError(f"Path traversal blocked outside {base_real}: {child_name}") from exc
    return target_real


def assert_valid_png(path: Path) -> None:
    if path.is_symlink() or not path.is_file() or path.stat().st_size < 32:
        raise ValueError(f"Invalid PNG asset: {path}")
    with path.open("rb") as fh:
        if fh.read(8) != PNG_MAGIC:
            raise ValueError(f"File is not a valid PNG: {path}")


def detect_gpu() -> dict:
    info = {"gpu_available": False, "gpu_name": None, "vram": None, "nvenc_available": False}
    if shutil.which("nvidia-smi"):
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            parts = [p.strip() for p in proc.stdout.strip().splitlines()[0].split(",")]
            info["gpu_available"] = True
            info["gpu_name"] = parts[0]
            info["vram"] = parts[1] if len(parts) > 1 else "unknown"

    if shutil.which("ffmpeg") and info["gpu_available"]:
        # Verify NVENC actually encodes a live frame (not just listed in -encoders)
        probe = subprocess.run(
            [
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1",
                "-frames:v", "1", "-c:v", "h264_nvenc", "-f", "null", "-",
            ],
            capture_output=True,
            check=False,
        )
        if probe.returncode == 0:
            info["nvenc_available"] = True
    return info


def detect_font() -> str:
    for candidate in FONT_CANDIDATES:
        if os.path.exists(candidate):
            return candidate
    raise FileNotFoundError("No bold system font found for FFmpeg drawtext")


def escape_drawtext(text: str) -> str:
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", " ", text).strip()
    return (
        cleaned.replace("\\", "\\\\")
        .replace(":", "\\:")
        .replace("'", "\u2019")
        .replace("[", "\\[")
        .replace("]", "\\]")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def estimate_text_width_px(text: str, font_px: int) -> int:
    units = 0.0
    for ch in text:
        code = ord(ch)
        if (0x4E00 <= code <= 0x9FFF) or (0x3000 <= code <= 0x30FF) or (0xFF00 <= code <= 0xFFEF):
            units += 1.12
        elif ch in "MW@#%&":
            units += 1.02
        elif ch in "ilI1.,|:;'! ":
            units += 0.42
        elif "A" <= ch <= "Z":
            units += 0.84
        else:
            units += 0.74
    return math.ceil(units * font_px)


def wrap_text_to_width(text: str, font_px: int, max_width_px: int) -> list[str]:
    words = [w for w in text.strip().split() if w]
    if not words:
        return []
    lines: list[str] = []
    current = ""

    def split_long_token(token: str) -> list[str]:
        if estimate_text_width_px(token, font_px) <= max_width_px:
            return [token]
        chunks: list[str] = []
        buf = ""
        for ch in token:
            if buf and estimate_text_width_px(buf + ch, font_px) > max_width_px:
                chunks.append(buf)
                buf = ch
            else:
                buf += ch
        if buf:
            chunks.append(buf)
        return chunks

    for raw_word in words:
        for word in split_long_token(raw_word):
            cand = f"{current} {word}" if current else word
            if not current or estimate_text_width_px(cand, font_px) <= max_width_px:
                current = cand
            else:
                lines.append(current)
                current = word
    if current:
        lines.append(current)
    return lines


def compute_safe_caption_layout(ratio: str, position: str, headline: str, subline: str = "") -> dict:
    prof = RATIO_PROFILES[ratio]
    safe = prof["safe"]
    usable_w = prof["w"] - safe["left"] - safe["right"]
    inner_max_w = max(160, usable_w - 36)

    min_head = max(24, prof["min_px"])
    head_font = prof["head_px"]
    head_lines = wrap_text_to_width(headline, head_font, inner_max_w)
    while head_font > min_head and (
        len(head_lines) > 3 or any(estimate_text_width_px(l, head_font) > inner_max_w for l in head_lines)
    ):
        head_font = max(min_head, head_font - 2)
        head_lines = wrap_text_to_width(headline, head_font, inner_max_w)

    sub_font = prof["sub_px"]
    trimmed_sub = subline.strip()
    sub_lines = wrap_text_to_width(trimmed_sub, sub_font, inner_max_w) if trimmed_sub else []
    while trimmed_sub and sub_font > 24 and (
        len(sub_lines) > 2 or any(estimate_text_width_px(l, sub_font) > inner_max_w for l in sub_lines)
    ):
        sub_font = max(24, sub_font - 2)
        sub_lines = wrap_text_to_width(trimmed_sub, sub_font, inner_max_w)

    head_step = round(head_font * 1.24)
    sub_step = round(sub_font * 1.32)
    sub_block_h = len(sub_lines) * sub_step + 14 if sub_lines else 0
    block_h = len(head_lines) * head_step + sub_block_h + 32

    if position == "top":
        y = safe["top"] + 20
    elif position == "center":
        mid = safe["top"] + (prof["h"] - safe["top"] - safe["bottom"]) / 2
        y = round(mid - block_h / 2)
    else:
        y = prof["h"] - safe["bottom"] - block_h - 16

    clamped_y = max(safe["top"] + 12, min(prof["h"] - safe["bottom"] - block_h - 8, y))
    return {
        "x": safe["left"],
        "y": clamped_y,
        "head_font": head_font,
        "sub_font": sub_font,
        "head_step": head_step,
        "sub_step": sub_step,
        "head_lines": head_lines,
        "sub_lines": sub_lines,
    }


def validate_public_url(url: str) -> str:
    if not isinstance(url, str) or not url.strip() or len(url) > 2048:
        raise ValueError("URL must be a non-empty string <= 2048 chars")
    if re.search(r"[\x00-\x1f\x7f]", url):
        raise ValueError("URL contains control characters")
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError(f"Only public https:// URLs are allowed in cloud mode: {url}")
    if parsed.username or parsed.password:
        raise ValueError("Embedded URL credentials are forbidden")
    host = parsed.hostname.lower().rstrip(".")
    if host in ("localhost", "metadata.google.internal", "metadata.goog") or host.endswith(
        (".local", ".internal", ".localhost", ".arpa")
    ) or "." not in host:
        raise ValueError(f"Blocked internal hostname: {host}")
    try:
        records = socket.getaddrinfo(host, None)
        if not records:
            raise ValueError(f"No DNS records for {host}")
        for res in records:
            ip = ipaddress.ip_address(res[4][0])
            if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
                ip = ip.ipv4_mapped
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_multicast
                or ip.is_reserved
                or ip.is_unspecified
            ):
                raise ValueError(f"Resolved IP {ip} is non-public (SSRF blocked)")
    except socket.gaierror as exc:
        raise ValueError(f"DNS resolution failed for {host}: {exc}") from exc
    return url.strip()


def validate_spec(spec: dict, check_dns: bool = False) -> dict:
    if not isinstance(spec, dict) or spec.get("schemaVersion") != "1.0":
        raise ValueError("Spec must be a JSON object with schemaVersion '1.0'")
    project = spec.get("project")
    if not isinstance(project, dict):
        raise ValueError("Missing project metadata object")
    slug = project.get("slug")
    if not isinstance(slug, str) or not SAFE_SLUG_RE.match(slug):
        raise ValueError(f"Invalid project.slug: {slug!r}")
    name = project.get("name")
    if not isinstance(name, str) or not (1 <= len(name.strip()) <= 80):
        raise ValueError("Invalid project.name")
    accent = project.get("accentColor")
    if not isinstance(accent, str) or not SAFE_HEX_RE.match(accent):
        raise ValueError(f"Invalid project.accentColor: {accent!r}")
    if project.get("theme") not in THEME_COLORS:
        raise ValueError(f"Invalid project.theme: {project.get('theme')!r}")

    cta = spec.get("cta")
    if not isinstance(cta, dict):
        raise ValueError("cta object is required")
    cta_label = cta.get("label")
    if not isinstance(cta_label, str) or not (1 <= len(cta_label.strip()) <= 64):
        raise ValueError("cta.label must be a string 1..64 chars")
    cta_url = cta.get("url")
    if not isinstance(cta_url, str):
        raise ValueError("cta.url must be a valid https:// URL")
    cta_parsed = urlparse(cta_url.strip())
    if cta_parsed.scheme != "https" or not cta_parsed.hostname or "." not in cta_parsed.hostname:
        raise ValueError("cta.url must be a valid public https:// URL")

    fps = spec.get("fps")
    if fps not in (30, 60):
        raise ValueError(f"fps must be 30 or 60 (got {fps!r})")

    ratios = spec.get("ratios")
    if not isinstance(ratios, list) or not ratios:
        raise ValueError("ratios must be a non-empty list")
    for r in ratios:
        if r not in RATIO_PROFILES:
            raise ValueError(f"Unsupported ratio: {r!r}")

    audio = spec.get("audio")
    if not isinstance(audio, dict):
        raise ValueError("audio config object is required")
    target_lufs = audio.get("targetLufs", -14)
    if not isinstance(target_lufs, (int, float)) or not (-24 <= target_lufs <= -8):
        raise ValueError("audio.targetLufs must be between -24 and -8")
    if audio.get("bgmMood", "none") not in ("none", "pulse-minimal", "cinema-sub"):
        raise ValueError("Invalid audio.bgmMood")
    voice = audio.get("voice", "en-US-AndrewNeural")
    if not isinstance(voice, str) or not SAFE_VOICE_RE.match(voice):
        raise ValueError("Invalid audio.voice")

    scenes = spec.get("scenes")
    if not isinstance(scenes, list) or not (1 <= len(scenes) <= 12):
        raise ValueError("scenes must contain 1..12 scenes")

    seen_ids: set[str] = set()
    for idx, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            raise ValueError(f"scenes[{idx}] must be an object")
        sid = scene.get("id")
        if not isinstance(sid, str) or not SAFE_SCENE_ID_RE.match(sid) or sid in seen_ids:
            raise ValueError(f"Invalid or duplicate scene id at scenes[{idx}]: {sid!r}")
        seen_ids.add(sid)

        dur = scene.get("durationSec")
        if not isinstance(dur, (int, float)) or not (1.5 <= dur <= 20):
            raise ValueError(f"scenes[{idx}].durationSec must be 1.5..20")

        vp = scene.get("viewport")
        if (
            not isinstance(vp, dict)
            or not isinstance(vp.get("width"), int)
            or not isinstance(vp.get("height"), int)
            or not (320 <= vp["width"] <= 3840)
            or not (320 <= vp["height"] <= 2160)
        ):
            raise ValueError(f"scenes[{idx}].viewport dimensions out of range")

        actions = scene.get("actions")
        if not isinstance(actions, list) or len(actions) > 16:
            raise ValueError(f"scenes[{idx}].actions must be a list of <= 16 actions")
        for a_idx, act in enumerate(actions):
            if not isinstance(act, dict):
                raise ValueError(f"scenes[{idx}].actions[{a_idx}] must be an object")
            atype = act.get("type")
            if atype == "wait":
                ms = act.get("ms")
                if isinstance(ms, bool) or not isinstance(ms, (int, float)) or not (0 <= ms <= 10000):
                    raise ValueError(f"scenes[{idx}].actions[{a_idx}].ms must be 0..10000")
            elif atype in ("click", "hover"):
                sel = act.get("selector")
                if not isinstance(sel, str) or not (1 <= len(sel.strip()) <= 200):
                    raise ValueError(f"scenes[{idx}].actions[{a_idx}].selector required")
                if "text" in act and act["text"] is not None:
                    if not isinstance(act["text"], str) or len(act["text"]) > 80:
                        raise ValueError(f"scenes[{idx}].actions[{a_idx}].text invalid")
            elif atype == "scroll":
                y_val = act.get("y")
                if isinstance(y_val, bool) or not isinstance(y_val, (int, float)) or not (-5000 <= y_val <= 20000):
                    raise ValueError(f"scenes[{idx}].actions[{a_idx}].y must be -5000..20000")
                if "selector" in act and act["selector"] is not None:
                    if not isinstance(act["selector"], str) or not (1 <= len(act["selector"].strip()) <= 200):
                        raise ValueError(f"scenes[{idx}].actions[{a_idx}].selector invalid")
            elif atype == "type":
                sel = act.get("selector")
                val = act.get("value")
                if not isinstance(sel, str) or not (1 <= len(sel.strip()) <= 200):
                    raise ValueError(f"scenes[{idx}].actions[{a_idx}].selector required")
                if not isinstance(val, str) or len(val) > 200:
                    raise ValueError(f"scenes[{idx}].actions[{a_idx}].value required (str <= 200)")
            else:
                raise ValueError(f"Unsupported action in scenes[{idx}]: {act!r}")

        cam = scene.get("camera")
        if not isinstance(cam, dict):
            raise ValueError(f"scenes[{idx}].camera required")
        if not (1.0 <= float(cam.get("fromScale", 0)) <= 2.2) or not (1.0 <= float(cam.get("toScale", 0)) <= 2.2):
            raise ValueError(f"scenes[{idx}].camera scale must be 1.0..2.2")
        if not (0.0 <= float(cam.get("focusX", -1)) <= 1.0) or not (0.0 <= float(cam.get("focusY", -1)) <= 1.0):
            raise ValueError(f"scenes[{idx}].camera focus must be 0.0..1.0")
        if cam.get("easing") not in ("ease-in-out", "ease-out", "linear"):
            raise ValueError(f"scenes[{idx}].camera.easing invalid")

        cap = scene.get("caption")
        if not isinstance(cap, dict) or not isinstance(cap.get("headline"), str) or not (1 <= len(cap["headline"].strip()) <= 90):
            raise ValueError(f"scenes[{idx}].caption.headline invalid")
        if "subline" in cap:
            if not isinstance(cap["subline"], str) or len(cap["subline"]) > 110:
                raise ValueError(f"scenes[{idx}].caption.subline must be str <= 110")
        if "accentBadge" in cap:
            if not isinstance(cap["accentBadge"], str) or len(cap["accentBadge"]) > 24:
                raise ValueError(f"scenes[{idx}].caption.accentBadge must be str <= 24")
        if cap.get("position") not in ("top", "bottom", "center"):
            raise ValueError(f"scenes[{idx}].caption.position invalid")
        if "voiceover" in scene:
            if not isinstance(scene["voiceover"], str) or len(scene["voiceover"]) > 320:
                raise ValueError(f"scenes[{idx}].voiceover must be str <= 320")

        url = scene.get("url")
        if check_dns:
            validate_public_url(url)
        else:
            parsed = urlparse(str(url))
            if parsed.scheme != "https" or not parsed.hostname:
                raise ValueError(f"scenes[{idx}].url must be public https://")
    return spec


def run_smoke_test() -> dict:
    t0 = time.time()
    gpu = detect_gpu()
    encoder = "h264_nvenc" if gpu["nvenc_available"] else "libx264"
    font = detect_font()

    with tempfile.TemporaryDirectory(prefix="reelforge_smoke_") as tmp:
        out_mp4 = os.path.join(tmp, "reelforge_nvenc_smoke.mp4")
        label = escape_drawtext(f"ReelForge GPU Verified | {gpu['gpu_name'] or 'CPU'} | {encoder}")
        v_args = (
            ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "22"]
            if encoder == "h264_nvenc"
            else ["-c:v", "libx264", "-preset", "fast", "-crf", "23"]
        )
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=4",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
            "-vf", (
                f"drawbox=x=0:y=0:w=iw:h=8:color=0xF05A28:t=fill,"
                f"drawtext=fontfile='{font}':expansion=none:text='{label}':fontsize=44:"
                f"fontcolor=0xF3F1EC:x=(w-text_w)/2:y=(h-text_h)/2:"
                f"box=1:boxcolor=0x0B0C0E@0.88:boxborderw=20"
            ),
            *v_args, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart", out_mp4,
        ]
        t_enc = time.time()
        subprocess.run(cmd, check=True)
        enc_sec = round(time.time() - t_enc, 3)

        probe = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration,size:stream=codec_name,width,height",
                "-of", "json", out_mp4,
            ],
            capture_output=True, text=True, check=True,
        )
        probe_data = json.loads(probe.stdout)
        result = {
            "ok": True,
            "mode": "smoke-test",
            "gpu": gpu,
            "encoder_used": encoder,
            "encode_seconds_4s_1080p": enc_sec,
            "total_seconds": round(time.time() - t0, 3),
            "output_bytes": os.path.getsize(out_mp4),
            "streams": probe_data.get("streams", []),
        }
        print(json.dumps(result, indent=2))
        return result


def capture_with_playwright(spec: dict, assets_dir: Path) -> list[Path]:
    from playwright.sync_api import sync_playwright

    assets_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []
    # Colab runs inside an unprivileged container as root where Chromium requires disabling OS sandbox
    enable_sandbox = os.geteuid() != 0 and os.environ.get("REELFORGE_NO_SANDBOX") != "1"

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=True,
            chromium_sandbox=enable_sandbox,
            args=["--disable-dev-shm-usage"],
        )
        try:
            for idx, scene in enumerate(spec["scenes"]):
                url = validate_public_url(scene["url"])
                vp = scene["viewport"]
                ctx = browser.new_context(
                    viewport={"width": int(vp["width"]), "height": int(vp["height"])},
                    device_scale_factor=2,
                    service_workers="block",
                )
                try:
                    def route_guard(route):
                        r_url = route.request.url
                        if r_url.startswith(("data:", "blob:")):
                            route.continue_()
                            return
                        try:
                            validate_public_url(r_url)
                            route.continue_()
                        except ValueError:
                            route.abort("blockedbyclient")

                    ctx.route("**/*", route_guard)
                    page = ctx.new_page()
                    page.goto(url, wait_until="networkidle", timeout=30000)
                    # Verify final post-redirect URL is still public
                    validate_public_url(page.url)

                    for action in scene.get("actions", []):
                        atype = action.get("type")
                        if atype == "wait":
                            page.wait_for_timeout(int(action.get("ms", 500)))
                        elif atype == "scroll":
                            y_val = int(action.get("y", 0))
                            if action.get("selector"):
                                page.locator(action["selector"]).first.evaluate(
                                    "(el, y) => el.scrollTo({top: y, behavior: 'instant'})", y_val
                                )
                            else:
                                page.evaluate(
                                    "(y) => window.scrollTo({top: y, behavior: 'instant'})", y_val
                                )
                        elif atype in ("click", "hover", "type"):
                            loc = page.locator(action["selector"])
                            if action.get("text"):
                                loc = loc.filter(has_text=action["text"])
                            target = loc.first
                            target.wait_for(state="visible", timeout=10000)
                            if atype == "click":
                                target.click()
                            elif atype == "hover":
                                target.hover()
                            elif atype == "type":
                                target.fill(str(action.get("value", "")))

                    out_png = ensure_inside_dir(assets_dir, f"scene-{idx + 1}-{scene['id']}.png")
                    page.screenshot(path=str(out_png), type="png")
                    assert_valid_png(out_png)
                    outputs.append(out_png)
                finally:
                    ctx.close()
        finally:
            browser.close()
    return outputs


def maybe_generate_tts(spec: dict, work_dir: Path) -> tuple[Path | None, str]:
    audio_cfg = spec.get("audio", {})
    engine = audio_cfg.get("ttsEngine", "none")
    if engine == "none":
        return None, "disabled"
    lines = [s.get("voiceover", "").strip() for s in spec["scenes"] if s.get("voiceover")]
    if not lines:
        return None, "no_voiceover_lines"
    narration = " ".join(lines)
    voice = audio_cfg.get("voice", "en-US-AndrewNeural")
    out_audio = work_dir / "narration.mp3"
    if engine == "edge-tts" and shutil.which("edge-tts"):
        proc = subprocess.run(
            ["edge-tts", "--voice", voice, "--text", narration, "--write-media", str(out_audio)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and out_audio.exists() and out_audio.stat().st_size > 1024:
            return out_audio, "edge-tts"
        return None, f"edge-tts-failed({proc.returncode})"
    return None, f"engine-unavailable({engine})"


def build_zoom_expr(cam: dict, frames: int) -> str:
    from_s = float(cam["fromScale"])
    delta_s = float(cam["toScale"]) - from_s
    denom = max(1, frames - 1)
    if abs(delta_s) < 0.001:
        return f"{from_s:.4f}"
    easing = cam.get("easing", "ease-in-out")
    if easing == "linear":
        return f"{from_s:.4f}+({delta_s:.4f})*(on/{denom})"
    if easing == "ease-out":
        return f"{from_s:.4f}+({delta_s:.4f})*(1-(1-on/{denom})*(1-on/{denom}))"
    return f"{from_s:.4f}+({delta_s:.4f})*(0.5-0.5*cos(PI*on/{denom}))"


def render_storyboard(
    spec_path: Path,
    out_dir: Path,
    assets_dir: Path | None,
    capture_playwright: bool,
    export_gif: bool,
    force_cpu: bool,
) -> dict:
    raw_spec = json.loads(spec_path.read_text(encoding="utf-8"))
    spec = validate_spec(raw_spec, check_dns=capture_playwright)

    slug = spec["project"]["slug"]
    accent_ff = "0x" + spec["project"]["accentColor"][1:]
    theme = THEME_COLORS[spec["project"].get("theme", "cinema-dark")]

    out_dir.mkdir(parents=True, exist_ok=True)
    gpu = detect_gpu()
    encoder = "libx264" if force_cpu or not gpu["nvenc_available"] else "h264_nvenc"
    font = detect_font()

    with tempfile.TemporaryDirectory(prefix="reelforge_gpu_") as tmp:
        tmp_path = Path(tmp)
        if capture_playwright:
            scene_imgs = capture_with_playwright(spec, tmp_path / "assets")
        elif assets_dir:
            scene_imgs = []
            for i, s in enumerate(spec["scenes"]):
                p = ensure_inside_dir(assets_dir, f"scene-{i + 1}-{s['id']}.png", must_exist=True)
                assert_valid_png(p)
                scene_imgs.append(p)
        else:
            raise ValueError("Provide --assets <dir> or pass --capture-playwright")

        tts_path, tts_status = maybe_generate_tts(spec, tmp_path)
        fps = int(spec["fps"])
        total_dur = sum(float(s["durationSec"]) for s in spec["scenes"])
        target_lufs = float(spec["audio"].get("targetLufs", -14))
        bgm_mood = spec["audio"].get("bgmMood", "none")
        cta_label = str(spec.get("cta", {}).get("label", "")).strip()
        rendered = []

        for ratio in spec["ratios"]:
            prof = RATIO_PROFILES[ratio]
            out_mp4 = ensure_inside_dir(out_dir, f"{slug}-{ratio.replace(':', 'x')}.mp4")
            args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
            for img in scene_imgs:
                args.extend(["-protocol_whitelist", "file", "-f", "image2", "-i", str(img)])
            if tts_path:
                args.extend(["-protocol_whitelist", "file", "-i", str(tts_path)])

            chains = []
            concat_nodes = []
            for idx, scene in enumerate(spec["scenes"]):
                dur = float(scene["durationSec"])
                frames = max(1, round(dur * fps))
                cam = scene["camera"]
                fx = float(cam["focusX"])
                fy = float(cam["focusY"])
                z_expr = build_zoom_expr(cam, frames)
                st = prof["stage"]
                pre_w, pre_h = st["w"] * 2, st["h"] * 2
                chains.append(
                    f"[{idx}:v]scale={pre_w}:{pre_h}:force_original_aspect_ratio=decrease:flags=lanczos,"
                    f"pad={pre_w}:{pre_h}:(ow-iw)/2:(oh-ih)/2:color={theme['bg']},"
                    f"zoompan=z='{z_expr}':x='max(0,min(iw-iw/zoom,(iw*{fx:.4f})-(iw/zoom/2)))':"
                    f"y='max(0,min(ih-ih/zoom,(ih*{fy:.4f})-(ih/zoom/2)))':d={frames}:s={st['w']}x{st['h']}:fps={fps}[z{idx}]"
                )
                chains.append(
                    f"color=c={theme['bg']}:s={prof['w']}x{prof['h']}:r={fps}:d={dur:.3f},"
                    f"drawbox=x={st['x']-2}:y={st['y']-2}:w={st['w']+4}:h={st['h']+4}:color=0xFFFFFF@0.14:t=2[bg{idx}]"
                )

                cap = scene["caption"]
                layout = compute_safe_caption_layout(
                    ratio, cap["position"], cap["headline"], cap.get("subline", "")
                )
                draw_parts = []
                prog_w = max(24, int(prof["w"] * (idx + 1) / len(spec["scenes"])))
                draw_parts.append(f"drawbox=x=0:y=0:w={prog_w}:h=6:color={accent_ff}:t=fill")

                x_expr = "(w-text_w)/2" if ratio == "16:9" else str(layout["x"])
                for l_idx, line in enumerate(layout["head_lines"]):
                    esc = escape_drawtext(line)
                    y_pos = layout["y"] + l_idx * layout["head_step"]
                    draw_parts.append(
                        f"drawtext=fontfile='{font}':expansion=none:text='{esc}':fontsize={layout['head_font']}:"
                        f"fontcolor={theme['fg']}:x={x_expr}:y={y_pos}:box=1:boxcolor={theme['bg']}@0.86:boxborderw=12"
                    )

                sub_base_y = layout["y"] + len(layout["head_lines"]) * layout["head_step"] + 10
                for s_idx, sline in enumerate(layout["sub_lines"]):
                    esc_s = escape_drawtext(sline)
                    s_y = sub_base_y + s_idx * layout["sub_step"]
                    draw_parts.append(
                        f"drawtext=fontfile='{font}':expansion=none:text='{esc_s}':fontsize={layout['sub_font']}:"
                        f"fontcolor={theme['muted']}:x={x_expr}:y={s_y}:box=1:boxcolor={theme['bg']}@0.82:boxborderw=9"
                    )

                if idx == len(spec["scenes"]) - 1 and cta_label:
                    cta_raw = f"{spec['project']['name']} | {cta_label}"
                    usable_w = prof["w"] - prof["safe"]["left"] - prof["safe"]["right"] - 36
                    cta_font = 24 if estimate_text_width_px(cta_raw, 24) <= usable_w else 20
                    cta_x = "(w-text_w)/2" if ratio == "16:9" else str(prof["safe"]["left"])
                    cta_y = prof["safe"]["top"] + 14
                    draw_parts.append(
                        f"drawtext=fontfile='{font}':expansion=none:text='{escape_drawtext(cta_raw)}':"
                        f"fontsize={cta_font}:fontcolor=0xFFFFFF:x={cta_x}:y={cta_y}:box=1:boxcolor={accent_ff}:boxborderw=12"
                    )

                chains.append(
                    f"[bg{idx}][z{idx}]overlay=x={st['x']}:y={st['y']}:shortest=1,"
                    f"{','.join(draw_parts)},format=yuv420p,setsar=1[v{idx}]"
                )
                concat_nodes.append(f"[v{idx}]")

            chains.append(f"{''.join(concat_nodes)}concat=n={len(spec['scenes'])}:v=1:a=0[vout]")
            if tts_path:
                a_idx = len(scene_imgs)
                chains.append(
                    f"[{a_idx}:a]aresample=48000,apad=whole_dur={total_dur:.3f},"
                    f"atrim=0:{total_dur:.3f},loudnorm=I={target_lufs}:TP=-1.5:LRA=11[aout]"
                )
            elif bgm_mood != "none":
                freq = 110.0 if bgm_mood == "cinema-sub" else 146.83
                fade_out = max(0.0, total_dur - 0.6)
                chains.append(
                    f"aevalsrc='0.035*sin(2*PI*{freq}*t)*(0.7+0.3*sin(2*PI*0.5*t))+0.015*sin(2*PI*{freq*1.5:.2f}*t)':"
                    f"s=48000:c=stereo:d={total_dur:.3f},afade=t=in:st=0:d=0.15,afade=t=out:st={fade_out:.3f}:d=0.6[aout]"
                )
            else:
                chains.append(
                    f"anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:{total_dur:.3f}[aout]"
                )

            args.extend(["-filter_complex", ";".join(chains), "-map", "[vout]", "-map", "[aout]"])
            if encoder == "h264_nvenc":
                args.extend(["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "22", "-b:v", "0"])
            else:
                args.extend(["-c:v", "libx264", "-preset", "medium", "-crf", "25"])
            args.extend(["-pix_fmt", "yuv420p", "-r", str(fps), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest", str(out_mp4)])

            t_start = time.time()
            subprocess.run(args, check=True)
            rendered.append(
                {
                    "ratio": ratio,
                    "path": str(out_mp4),
                    "bytes": out_mp4.stat().st_size,
                    "render_seconds": round(time.time() - t_start, 2),
                }
            )

            if export_gif and ratio == "16:9":
                gif_path = ensure_inside_dir(out_dir, f"{slug}-readme.gif")
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                        "-protocol_whitelist", "file", "-i", str(out_mp4),
                        "-filter_complex",
                        "[0:v]fps=8,scale=640:-1:flags=lanczos,split[s0][s1];"
                        "[s0]palettegen=max_colors=64:stats_mode=diff[p];"
                        "[s1][p]paletteuse=dither=bayer:bayer_scale=3",
                        "-loop", "0", str(gif_path),
                    ],
                    check=True,
                )
                rendered.append({"ratio": "gif", "path": str(gif_path), "bytes": gif_path.stat().st_size})

    if not rendered:
        raise RuntimeError("No videos were rendered — check spec.ratios")
    result = {
        "ok": True,
        "gpu": gpu,
        "encoder_used": encoder,
        "tts_status": tts_status,
        "outputs": rendered,
    }
    print(json.dumps(result, indent=2))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="ReelForge Colab GPU Launch Video Renderer")
    parser.add_argument("--smoke-test", action="store_true", help="Run fast NVENC GPU verification smoke test")
    parser.add_argument("--spec", type=Path, help="Path to reelforge.spec.json")
    parser.add_argument("--assets", type=Path, help="Directory with pre-captured scene PNGs")
    parser.add_argument("--out", type=Path, default=Path("out_videos"), help="Output directory")
    parser.add_argument("--capture-playwright", action="store_true", help="Capture live scenes via Playwright")
    parser.add_argument("--gif", action="store_true", help="Also generate README GIF from 16:9 output")
    parser.add_argument("--cpu", action="store_true", help="Force libx264 CPU encoding")
    args = parser.parse_args()

    if args.smoke_test:
        run_smoke_test()
        return 0
    if not args.spec:
        parser.error("Either --smoke-test or --spec <file> is required")
    render_storyboard(
        spec_path=args.spec,
        out_dir=args.out,
        assets_dir=args.assets,
        capture_playwright=args.capture_playwright,
        export_gif=args.gif,
        force_cpu=args.cpu,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
