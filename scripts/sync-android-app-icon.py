#!/usr/bin/env python3
"""
Fetch the live Admin-uploaded App Icon from the backend (/api/app/icon with
/api/content/settings fallback supporting base64 data URIs and external/CDN URLs)
and overwrite all 5 Android launcher mipmap densities (mdpi..xxxhdpi) for
ic_launcher.png and ic_launcher_round.png right before Gradle compiles the APK.
"""

import base64
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

MIPMAP_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

DATA_URI_RE = re.compile(r"^data:(image/[a-z0-9+.-]+);base64,([\s\S]+)$", re.IGNORECASE)


def resolve_base_urls() -> list[str]:
    custom = (os.environ.get("APP_BACKEND_URL") or "").strip().rstrip("/")
    bases = []
    if custom:
        bases.append(custom)
    for base in ("https://flop-show-29a2.onrender.com", "https://mystakeindia.com"):
        if base not in bases:
            bases.append(base)
    return bases


def center_crop_square(img):
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return img.crop((left, top, left + side, top + side))


def make_round_icon(square_img, Image, ImageDraw):
    size = square_img.size[0]
    mask = Image.new("L", (size * 2, size * 2), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size * 2 - 1, size * 2 - 1), fill=255)
    mask = mask.resize((size, size), Image.Resampling.LANCZOS)
    round_img = square_img.copy()
    round_img.putalpha(mask)
    return round_img


def is_svg_payload(raw_bytes: bytes, content_type: str = "") -> bool:
    if "svg" in (content_type or "").lower():
        return True
    stripped = raw_bytes.lstrip()[:64].lower()
    return stripped.startswith(b"<svg") or stripped.startswith(b"<?xml") and b"<svg" in raw_bytes[:512].lower()


def decode_data_uri_bytes(value: str) -> tuple[bytes | None, str]:
    match = DATA_URI_RE.match((value or "").strip())
    if not match:
        return None, ""
    mime = match.group(1).lower()
    b64_clean = re.sub(r"\s+", "", match.group(2))
    try:
        return base64.b64decode(b64_clean), mime
    except Exception as exc:
        print(f"[sync-android-app-icon] Base64 decode failed: {exc}")
        return None, ""


def fetch_url_bytes(url: str, accept: str = "image/*,*/*") -> tuple[bytes | None, str]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "FlopShow-APK-Builder/1.1",
            "Accept": accept,
            "Cache-Control": "no-cache",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        ct = (resp.headers.get("Content-Type") or "").lower()
        data = resp.read()
        if resp.status == 200 and data:
            return data, ct
    return None, ""


def resolve_live_icon_bytes() -> tuple[bytes | None, str, str]:
    ts = int(time.time())
    bases = resolve_base_urls()

    # Pass 1: Direct binary / redirect fetch from /api/app/icon
    for base in bases:
        url = f"{base}/api/app/icon?t={ts}"
        try:
            data, ct = fetch_url_bytes(url, accept="image/*,*/*")
            if data:
                # Handle case where upstream unexpectedly returns a data URI string
                text_probe = data.lstrip()[:40].decode("utf-8", errors="ignore")
                if text_probe.lower().startswith("data:image/"):
                    decoded, mime = decode_data_uri_bytes(data.decode("utf-8", errors="ignore"))
                    if decoded and not is_svg_payload(decoded, mime):
                        return decoded, mime, f"{url} (data-uri)"
                if not is_svg_payload(data, ct):
                    return data, ct, url
                print(f"[sync-android-app-icon] {url} returned SVG placeholder; checking settings fallback.")
        except (urllib.error.URLError, TimeoutError, Exception) as exc:
            print(f"[sync-android-app-icon] Failed to fetch {url}: {exc}")

    # Pass 2: Fallback to /api/content/settings appBrandingIconUrl (supports base64 data URI & external URLs)
    for base in bases:
        settings_url = f"{base}/api/content/settings?t={ts}"
        try:
            raw_json, _ = fetch_url_bytes(settings_url, accept="application/json")
            if not raw_json:
                continue
            payload = json.loads(raw_json.decode("utf-8", errors="replace"))
            icon_val = str(payload.get("appBrandingIconUrl") or "").strip()
            if not icon_val:
                continue
            if icon_val.lower().startswith("data:image/"):
                decoded, mime = decode_data_uri_bytes(icon_val)
                if decoded and not is_svg_payload(decoded, mime):
                    return decoded, mime, f"{settings_url}#appBrandingIconUrl"
            elif re.match(r"^https?://", icon_val, re.IGNORECASE):
                ext_bytes, ext_ct = fetch_url_bytes(icon_val, accept="image/*,*/*")
                if ext_bytes and not is_svg_payload(ext_bytes, ext_ct):
                    return ext_bytes, ext_ct, icon_val
        except Exception as exc:
            print(f"[sync-android-app-icon] Settings fallback failed for {settings_url}: {exc}")

    return None, "", ""


def main() -> int:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print("[sync-android-app-icon] ERROR: Pillow is not installed; cannot generate mipmap PNGs.", file=sys.stderr)
        return 1

    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    res_dir = os.path.join(repo_root, "android-app", "app", "src", "main", "res")

    raw_bytes, content_type, source_url = resolve_live_icon_bytes()
    if not raw_bytes:
        print("[sync-android-app-icon] No custom raster icon returned from backend; keeping existing mipmap icons.")
        return 0

    try:
        img = Image.open(io.BytesIO(raw_bytes)).convert("RGBA")
        orig_size = img.size
        square = center_crop_square(img)
    except Exception as exc:
        print(f"[sync-android-app-icon] Failed to decode raster icon ({content_type} from {source_url}): {exc}", file=sys.stderr)
        return 1

    for folder, px in MIPMAP_SIZES.items():
        out_dir = os.path.join(res_dir, folder)
        os.makedirs(out_dir, exist_ok=True)
        resized = square.resize((px, px), Image.Resampling.LANCZOS)
        out_square = os.path.join(out_dir, "ic_launcher.png")
        out_round = os.path.join(out_dir, "ic_launcher_round.png")
        resized.save(out_square, format="PNG", optimize=True)
        round_img = make_round_icon(resized, Image, ImageDraw)
        round_img.save(out_round, format="PNG", optimize=True)

    print(
        f"[sync-android-app-icon] Synced {source_url} ({content_type or 'image'}, {orig_size[0]}x{orig_size[1]}, {len(raw_bytes)} bytes) into {len(MIPMAP_SIZES)} mipmap densities."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
