#!/usr/bin/env python3
"""
Fetch the live Admin-uploaded App Icon from the backend (/api/app/icon) and
generate all Android launcher mipmap sizes (mdpi..xxxhdpi) for ic_launcher.png
and ic_launcher_round.png right before Gradle compiles the APK.

Falls back cleanly (exit 0) to existing local res/mipmap-* icons if unreachable
or if only the default SVG placeholder is active.
"""

import io
import os
import sys
import urllib.error
import urllib.request

MIPMAP_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def resolve_candidate_urls() -> list[str]:
    custom = (os.environ.get("APP_BACKEND_URL") or "").strip().rstrip("/")
    urls = []
    if custom:
        urls.append(f"{custom}/api/app/icon")
    for base in ("https://flop-show-1.onrender.com", "https://mystakeindia.com"):
        cand = f"{base}/api/app/icon"
        if cand not in urls:
            urls.append(cand)
    return urls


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


def main() -> int:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print("[sync-android-app-icon] Pillow not installed; keeping existing mipmap icons.")
        return 0

    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    res_dir = os.path.join(repo_root, "android-app", "app", "src", "main", "res")

    raw_bytes = None
    content_type = ""
    source_url = ""

    for url in resolve_candidate_urls():
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "FlopShow-APK-Builder/1.0", "Accept": "image/*"},
            )
            with urllib.request.urlopen(req, timeout=12) as resp:
                ct = (resp.headers.get("Content-Type") or "").lower()
                data = resp.read()
                if resp.status == 200 and data:
                    raw_bytes = data
                    content_type = ct
                    source_url = url
                    break
        except (urllib.error.URLError, TimeoutError, Exception) as exc:
            print(f"[sync-android-app-icon] Could not fetch {url}: {exc}")

    if not raw_bytes:
        print("[sync-android-app-icon] Backend icon unreachable; using existing fallback mipmap icons.")
        return 0

    if "svg" in content_type or raw_bytes.lstrip()[:5].lower().startswith(b"<svg"):
        print(f"[sync-android-app-icon] {source_url} returned default SVG; keeping fallback mipmap icons.")
        return 0

    try:
        img = Image.open(io.BytesIO(raw_bytes)).convert("RGBA")
        square = center_crop_square(img)
    except Exception as exc:
        print(f"[sync-android-app-icon] Failed to decode raster icon ({content_type}): {exc}")
        return 0

    for folder, px in MIPMAP_SIZES.items():
        out_dir = os.path.join(res_dir, folder)
        os.makedirs(out_dir, exist_ok=True)
        resized = square.resize((px, px), Image.Resampling.LANCZOS)
        resized.save(os.path.join(out_dir, "ic_launcher.png"), format="PNG", optimize=True)
        round_img = make_round_icon(resized, Image, ImageDraw)
        round_img.save(os.path.join(out_dir, "ic_launcher_round.png"), format="PNG", optimize=True)

    print(f"[sync-android-app-icon] Synced {source_url} into {len(MIPMAP_SIZES)} mipmap densities.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
