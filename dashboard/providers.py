"""Media Studio provider adapters.

Each adapter implements the narrow contract the engine consumes:

    name / display_name / is_available()
    catalog()                       -> [ModelInfo dict]
    submit(model, modality, params) -> ProviderJobRef
    status(ref)                     -> JobStatus
    result(ref)                     -> [url]
    cancel(ref)                     -> bool

Adapters normalize the CORE param set (prompt, image_url, aspect_ratio,
resolution, duration, seed, negative_prompt, audio) and translate it into
each endpoint's real schema. Payload shapes were harvested from fal's
per-endpoint OpenAPI (https://fal.ai/api/openapi/queue/openapi.json), not
invented — see /tmp/fal_schemas or the repo docs for the raw dumps.

Catalog dicts carry UI-facing capability data (supports/aspect_ratios/
resolutions/durations/requires) plus private payload-translation fields
(payload_style, *_param, *_endpoint) the frontend ignores.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .engine import JobStatus, MediaProviderError, ProviderJobRef
else:
    try:
        from .engine import JobStatus, MediaProviderError, ProviderJobRef
    except ImportError:  # loaded standalone by the dashboard mounter (no package)
        import sys as _sys

        _engine = _sys.modules["hermes_media_studio_engine"]
        JobStatus = _engine.JobStatus
        MediaProviderError = _engine.MediaProviderError
        ProviderJobRef = _engine.ProviderJobRef

logger = logging.getLogger(__name__)


_DATA_URI_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
_MAX_INPUT_IMAGE_BYTES = 12 * 1024 * 1024
# fal rejects the whole arguments JSON with FUNCTION_PAYLOAD_TOO_LARGE /
# HTTP 413 well below the 12MB-per-file cap. Data URIs also expand ~4/3.
# Keep the combined encoded payload under this.
_MAX_DATA_URI_TOTAL = 3_500_000
_MAX_IMAGE_EDGE = 1280

_VIDEO_URI_MIME = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
}
_AUDIO_URI_MIME = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
}
_MAX_VIDEO_REF_BYTES = 8_000_000
_MAX_AUDIO_REF_BYTES = 12_000_000


def _local_media_to_data_uri(path_str: str, mimes: Dict[str, str], max_bytes: int, what: str) -> str:
    from pathlib import Path as _Path

    path = _Path(path_str)
    mime = mimes.get(path.suffix.lower())
    if mime is None:
        raise MediaProviderError(f"Unsupported {what} reference type: {path.suffix}")
    if not path.is_file():
        raise MediaProviderError(f"{what} reference not found: {path.name}")
    raw = path.read_bytes()
    if len(raw) > max_bytes:
        raise MediaProviderError(f"{what} reference too large ({len(raw) // 1_000_000} MB > {max_bytes // 1_000_000} MB) — keep references small")
    return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"


def normalize_media_list(value: Any, kind: str) -> List[str]:
    """Like normalize_image_list but for video/audio refs (no downsampling)."""
    if not value:
        return []
    items = [value] if isinstance(value, str) else list(value) if isinstance(value, (list, tuple)) else []
    mimes = _VIDEO_URI_MIME if kind == "video" else _AUDIO_URI_MIME
    budget = _MAX_VIDEO_REF_BYTES if kind == "video" else _MAX_AUDIO_REF_BYTES
    out: List[str] = []
    seen = set()
    for item in items:
        if isinstance(item, dict):
            item = item.get("url")
        if not item:
            continue
        text = str(item).strip()
        if text.startswith(("http://", "https://", "data:")):
            norm = text
        else:
            norm = _local_media_to_data_uri(text, mimes, budget, kind)
        if norm not in seen:
            seen.add(norm)
            out.append(norm)
    return out



def _fit_local_image(path, max_bytes: int) -> tuple:
    """Downscale/re-encode a local still so its raw bytes fit max_bytes."""
    import io
    from pathlib import Path as _Path

    path = _Path(path)
    try:
        from PIL import Image
    except ImportError:
        data = path.read_bytes()
        mime = _DATA_URI_MIME.get(path.suffix.lower())
        if mime is None:
            raise MediaProviderError(f"Unsupported input image type: {path.suffix}")
        if len(data) > max_bytes:
            raise MediaProviderError(
                f"{path.name} is {len(data) / 1024 / 1024:.1f}MB — too large for the fal payload. "
                "Install Pillow so Media Studio can resize it, or use a smaller image."
            )
        return mime, data

    image = Image.open(path)
    image.load()
    has_alpha = image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info)
    work = image.convert("RGBA") if has_alpha else image.convert("RGB")
    edge = _MAX_IMAGE_EDGE
    quality = 85
    payload = b""
    mime = "image/png" if has_alpha else "image/jpeg"
    for _ in range(12):
        frame = work.copy()
        frame.thumbnail((edge, edge), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        if has_alpha:
            frame.save(buf, format="PNG", optimize=True)
            mime = "image/png"
        else:
            frame.save(buf, format="JPEG", quality=quality, optimize=True, subsampling=2)
            mime = "image/jpeg"
        payload = buf.getvalue()
        if len(payload) <= max_bytes:
            return mime, payload
        if has_alpha or quality <= 55:
            next_edge = max(512, int(edge * 0.75))
            if next_edge == edge:
                break
            edge = next_edge
        else:
            quality = max(50, quality - 10)
    raise MediaProviderError(
        f"Could not shrink {path.name} under {max_bytes // 1024}KB for the fal payload. Use a smaller image."
    )


def _local_image_to_data_uri(path, max_bytes: int) -> str:
    import base64
    from pathlib import Path as _Path

    path = _Path(str(path).removeprefix("file://"))
    if not path.is_file():
        raise MediaProviderError(f"Input image not found: {path}")
    mime = _DATA_URI_MIME.get(path.suffix.lower())
    if mime is None:
        raise MediaProviderError(f"Unsupported input image type: {path.suffix}")
    raw = path.read_bytes()
    if len(raw) > _MAX_INPUT_IMAGE_BYTES:
        raise MediaProviderError(f"{path.name} exceeds 12MB — downscale it first")
    # Already small enough to inline as-is.
    encoded_len = 4 * ((len(raw) + 2) // 3)
    if encoded_len <= max_bytes:
        return f"data:{mime};base64,{base64.b64encode(raw).decode()}"
    mime, data = _fit_local_image(path, max_bytes=int(max_bytes * 3 / 4))
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def normalize_image_input(value: Optional[str], *, max_encoded_bytes: Optional[int] = None) -> Optional[str]:
    """Accept http(s)/data URLs as-is; convert a LOCAL FILE PATH (the library
    chaining case) to a base64 data URI both fal and Krea accept.

    Local files that would blow the fal function payload are downscaled first.
    """
    if not value:
        return None
    value = str(value).strip()
    if value.startswith(("http://", "https://", "data:")):
        return value
    budget = max_encoded_bytes if max_encoded_bytes is not None else _MAX_DATA_URI_TOTAL
    return _local_image_to_data_uri(value, max_bytes=budget)


def _clamp_ref_strength(value: Any) -> Optional[float]:
    """Krea style-reference strength: 0..1 (0 = no influence, 1 = max, ~0.6 a sensible start).

    Verified against the live API 2026-10-13: -1.0 and 1.5 both 422 (">=0" / "<=1").
    The -2..2 range in Krea's style-transfer GUIDE applies to LoRA ``styles``, not
    ``image_style_references``.
    """
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number:  # NaN
        return None
    return max(0.0, min(1.0, number))


def _krea_style_reference_objects(
    raw_value: Any, normalized_refs: List[str], strengths: Any, max_refs: int
) -> List[Dict[str, Any]]:
    """Pair normalized ref URLs with per-reference strengths (default 0.6).

    The UI sends strengths in ``reference_strengths`` keyed by the RAW value it
    submitted (local path or URL); ``raw_value`` keeps that key aligned with the
    normalized URL positionally (the UI blocks duplicates, and dedupe is the only
    way ``normalize_image_list`` drops an entry). ``{"url", "strength"}`` dict
    entries are also accepted for direct API callers.
    """
    if isinstance(raw_value, str):
        raw_items: List[Any] = [raw_value]
    elif isinstance(raw_value, (list, tuple)):
        raw_items = list(raw_value)
    else:
        raw_items = []
    strength_map = strengths if isinstance(strengths, dict) else {}
    objects: List[Dict[str, Any]] = []
    for index, url in enumerate(normalized_refs[:max_refs]):
        raw = raw_items[index] if index < len(raw_items) else None
        strength: Optional[float] = None
        if isinstance(raw, dict):
            strength = _clamp_ref_strength(raw.get("strength"))
            raw = raw.get("url")
        if strength is None and isinstance(raw, str):
            strength = _clamp_ref_strength(strength_map.get(raw.strip()))
        if strength is None:
            strength = _clamp_ref_strength(strength_map.get(url))
        objects.append({"url": url, "strength": strength if strength is not None else 0.6})
    return objects


def normalize_image_list(value: Any) -> List[str]:
    """Normalize a single path/URL or a list of them into data/http URLs."""
    if not value:
        return []
    if isinstance(value, str):
        items = [value]
    elif isinstance(value, (list, tuple)):
        items = list(value)
    else:
        return []
    locals_n = 0
    for item in items:
        if isinstance(item, dict):
            item = item.get("url")
        if not item:
            continue
        text = str(item).strip()
        if not text.startswith(("http://", "https://", "data:")):
            locals_n += 1
    per = _MAX_DATA_URI_TOTAL // max(locals_n, 1)
    out: List[str] = []
    seen = set()
    for item in items:
        if isinstance(item, dict):
            item = item.get("url")
        if not item:
            continue
        text = str(item).strip()
        normalized = (
            normalize_image_input(text)
            if text.startswith(("http://", "https://", "data:"))
            else normalize_image_input(text, max_encoded_bytes=per)
        )
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        out.append(normalized)
    return out


# ---------------------------------------------------------------------------
# FAL — through the Nous managed fal-queue gateway (no key needed for
# subscribers) or direct FAL_KEY. Reuses the exact client plumbing the
# in-tree image/video tools use.
#
# Catalog mirrors the Tool Gateway's enabled pricing rules (2026-08-12):
# every live image/video endpoint is represented except
#   - openai/gpt-image-2 (billing alias of fal-ai/gpt-image-2)
#   - fal-ai/seedvr/upscale/video (needs video-upload plumbing; later)
# Edit endpoints fold into their base model via `edit_endpoint` — chaining a
# start image routes there automatically.
# ---------------------------------------------------------------------------

_PRESET_ASPECTS = ["1:1", "16:9", "9:16", "4:3", "3:4"]
_NANO_ASPECTS = ["21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16"]

FAL_IMAGE_MODELS: List[Dict[str, Any]] = [
    {
        "id": "fal-ai/nano-banana-pro",
        "display": "Nano Banana Pro",
        "modality": "image",
        "tier": "quality",
        "payload_style": "aspect",
        "edit_endpoint": "fal-ai/nano-banana-pro/edit",
        "edit_requires_key": True,
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "seed": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 8,
        "aspect_ratios": _NANO_ASPECTS,
        "resolutions": ["1K", "2K", "4K"],
        "note": (
            "Gemini 3 Pro Image — best-in-class typography. 4K costs ~2x. Edits aren't "
            "priced on the portal gateway yet (needs FAL_KEY, or Krea's NBP)."
        ),
    },
    {
        "id": "fal-ai/nano-banana-2",
        "display": "Nano Banana 2",
        "modality": "image",
        "tier": "quality",
        "payload_style": "aspect",
        "edit_endpoint": "fal-ai/nano-banana-2/edit",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "seed": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 8,
        "aspect_ratios": ["auto"] + _NANO_ASPECTS,
        "resolutions": ["0.5K", "1K", "2K", "4K"],
        "note": "Gemini 3 image. Start image routes to the edit endpoint.",
    },
    {
        "id": "google/nano-banana-2-lite",
        "display": "Nano Banana 2 Lite",
        "modality": "image",
        "tier": "fast",
        "payload_style": "aspect",
        "edit_endpoint": "google/nano-banana-2-lite/edit",
        "supports": {"aspect_ratio": True, "seed": True, "image_url": True, "references": True},
        "max_references": 8,
        "aspect_ratios": ["auto"] + _NANO_ASPECTS,
        "note": "Cheapest Gemini-family image; edits too.",
    },
    {
        "id": "fal-ai/nano-banana",
        "display": "Nano Banana",
        "modality": "image",
        "tier": "fast",
        "payload_style": "aspect",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _NANO_ASPECTS,
        "note": "First-gen Gemini image — cheap and quick.",
    },
    {
        "id": "fal-ai/flux-2/klein/9b",
        "display": "FLUX 2 Klein 9B",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Default Hermes image model. Fast, strong aesthetics.",
    },
    {
        "id": "fal-ai/flux-2-pro",
        "display": "FLUX 2 Pro",
        "modality": "image",
        "tier": "quality",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Higher fidelity, slower.",
    },
    {
        "id": "fal-ai/gpt-image-2",
        "display": "GPT Image 2",
        "modality": "image",
        "tier": "quality",
        "resolution_param": "quality",
        "supports": {"aspect_ratio": True, "resolution": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "resolutions": ["auto", "low", "medium", "high"],
        "note": "OpenAI's latest image model. The quality knob is the cost knob.",
    },
    {
        "id": "openai/gpt-image-2.5/flare/text-to-image",
        "display": "GPT Image 2.5 Flare",
        "modality": "image",
        "tier": "fast",
        "payload_style": "gpt25",
        "resolution_param": "quality",
        "edit_endpoint": "openai/gpt-image-2.5/flare/edit",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 16,
        "aspect_ratios": ["1:1", "4:3", "16:9", "3:4", "9:16"],
        "resolutions": ["medium", "low", "high"],
        "note": "Everyday GPT Image 2.5. Attach stills to edit (up to 16). Quality defaults to medium.",
    },
    {
        "id": "openai/gpt-image-2.5/sunburst/text-to-image",
        "display": "GPT Image 2.5 Sunburst",
        "modality": "image",
        "tier": "quality",
        "payload_style": "gpt25",
        "resolution_param": "quality",
        "edit_endpoint": "openai/gpt-image-2.5/sunburst/edit",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 16,
        "aspect_ratios": ["1:1", "4:3", "16:9", "3:4", "9:16"],
        "resolutions": ["medium", "low", "high"],
        "note": "Precision GPT Image 2.5. Attach stills to edit (up to 16). Quality defaults to medium.",
    },
    {
        "id": "openai/gpt-image-2.6/flare/text-to-image",
        "display": "GPT Image 2.6 Flare",
        "modality": "image",
        "tier": "fast",
        "payload_style": "gpt25",
        "resolution_param": "quality",
        "edit_endpoint": "openai/gpt-image-2.6/flare/edit",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 16,
        "aspect_ratios": ["1:1", "4:3", "16:9", "3:4", "9:16"],
        "resolutions": ["medium", "low", "high"],
        "note": "Everyday GPT Image 2.6. Attach stills to edit (up to 16). Verified on the managed gateway 2026-11-21.",
    },
    {
        "id": "openai/gpt-image-2.6/sunburst/text-to-image",
        "display": "GPT Image 2.6 Sunburst",
        "modality": "image",
        "tier": "quality",
        "payload_style": "gpt25",
        "resolution_param": "quality",
        "edit_endpoint": "openai/gpt-image-2.6/sunburst/edit",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "image_url": True,
            "references": True,
        },
        "max_references": 16,
        "aspect_ratios": ["1:1", "4:3", "16:9", "3:4", "9:16"],
        "resolutions": ["medium", "low", "high"],
        "note": "Precision GPT Image 2.6. Attach stills to edit (up to 16). Verified on the managed gateway 2026-11-21.",
    },
    {
        "id": "fal-ai/gpt-image-1.5",
        "display": "GPT Image 1.5",
        "modality": "image",
        "tier": "fast",
        "payload_style": "pixels",
        "resolution_param": "quality",
        "supports": {"aspect_ratio": True, "resolution": True},
        "aspect_ratios": ["1:1", "3:2", "2:3"],
        "resolutions": ["low", "medium", "high"],
        "note": "Previous OpenAI image gen; cheaper.",
    },
    {
        "id": "fal-ai/ideogram/v3",
        "display": "Ideogram v3",
        "modality": "image",
        "tier": "quality",
        "supports": {"aspect_ratio": True, "seed": True, "negative_prompt": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Typography and design strength.",
    },
    {
        "id": "ideogram/v4/fast",
        "display": "Ideogram v4 Fast",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "New Ideogram generation, speed tier.",
    },
    {
        "id": "ideogram/v4/instant",
        "display": "Ideogram v4 Instant",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Fastest Ideogram; near-realtime.",
    },
    {
        "id": "bytedance/seedream/v5/pro/text-to-image",
        "display": "Seedream v5 Pro",
        "modality": "image",
        "tier": "quality",
        "payload_style": "seedream",
        "edit_endpoint": "bytedance/seedream/v5/pro/edit",
        "supports": {"aspect_ratio": True, "resolution": True, "image_url": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "resolutions": ["1K", "2K"],
        "note": "ByteDance flagship; strong realism. Start image = edit mode.",
    },
    {
        "id": "bytedance/seedream/v5/lite/text-to-image",
        "display": "Seedream v5 Lite",
        "modality": "image",
        "tier": "fast",
        "payload_style": "seedream",
        "supports": {"aspect_ratio": True, "resolution": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "resolutions": ["2K", "3K", "4K"],
        "note": "Cheap Seedream; up to 4K.",
    },
    {
        "id": "alibaba/qwen-image-3/text-to-image",
        "display": "Qwen Image 3",
        "modality": "image",
        "tier": "quality",
        "edit_endpoint": "alibaba/qwen-image-3/edit",
        "supports": {"aspect_ratio": True, "seed": True, "negative_prompt": True, "image_url": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Strong text rendering; edits with a start image.",
    },
    {
        "id": "fal-ai/qwen-image",
        "display": "Qwen Image",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "seed": True, "negative_prompt": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Previous Qwen generation.",
    },
    {
        "id": "fal-ai/recraft/v4/pro/text-to-image",
        "display": "Recraft v4 Pro",
        "modality": "image",
        "tier": "quality",
        "supports": {"aspect_ratio": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Design/brand-asset strength (vector-style, layouts).",
    },
    {
        "id": "fal-ai/recraft/v4.1/text-to-image",
        "display": "Recraft v4.1",
        "modality": "image",
        "tier": "quality",
        "supports": {"aspect_ratio": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Latest Recraft tuning.",
    },
    {
        "id": "fal-ai/z-image/turbo",
        "display": "Z-Image Turbo",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "8-step turbo model — very cheap drafts.",
    },
    {
        "id": "microsoft/mai-image-2.5-pro",
        "display": "MAI Image 2.5 Pro",
        "modality": "image",
        "tier": "quality",
        "payload_style": "aspect",
        "supports": {"aspect_ratio": True},
        "aspect_ratios": ["auto", "1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
        "note": "Microsoft's image model.",
    },
    {
        "id": "fal-ai/krea/v2/large/text-to-image",
        "display": "Krea 2 Large (via fal)",
        "modality": "image",
        "tier": "quality",
        "payload_style": "aspect",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "note": "Krea's flagship, billed through portal credits here.",
    },
    {
        "id": "fal-ai/krea/v2/medium/text-to-image",
        "display": "Krea 2 Medium (via fal)",
        "modality": "image",
        "tier": "fast",
        "payload_style": "aspect",
        "supports": {"aspect_ratio": True, "seed": True},
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "note": "Krea 2 mid-size, portal credits.",
    },
    {
        "id": "fal-ai/kling-image/v3/text-to-image",
        "display": "Kling Image v3",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "resolution": True, "negative_prompt": True},
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
        "resolutions": ["1K", "2K"],
        "note": "Kling stills. $0.028/image, portal credits. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "meta/muse-image/text-to-image",
        "display": "Meta Muse Image",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True},
        "aspect_ratios": ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"],
        "note": "Cheapest tier, $0.01/image, portal credits. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "xai/grok-imagine-image/v2.0/text-to-image",
        "display": "Grok Imagine Image 2.0",
        "modality": "image",
        "tier": "fast",
        "supports": {"aspect_ratio": True, "resolution": True},
        "aspect_ratios": ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"],
        "resolutions": ["1k", "1.5k", "2k"],
        "note": "xAI Grok stills. $0.06/image, portal credits. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "fal-ai/clarity-upscaler",
        "display": "Clarity Upscaler",
        "modality": "image",
        "tier": "fast",
        "payload_style": "clarity",
        "resolution_param": "upscale_factor",
        "requires": {"prompt": False, "image_url": True},
        "supports": {"resolution": True, "seed": True, "image_url": True},
        "resolutions": ["2x", "4x"],
        "note": "Upscale/enhance an existing image — chain from the library. Prompt optional.",
    },
]

FAL_VIDEO_MODELS: List[Dict[str, Any]] = [
    {
        "id": "veo3.1",
        "display": "Veo 3.1",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/veo3.1",
        "image_endpoint": "fal-ai/veo3.1/image-to-video",
        "keyframe_endpoint": "fal-ai/veo3.1/first-last-frame-to-video",
        "keyframe_start_param": "first_frame_url",
        "end_image_param": "last_frame_url",
        "keyframe_requires_end": True,
        "duration_format": "suffix",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "negative_prompt": True,
            "seed": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["16:9", "9:16"],
        "resolutions": ["720p", "1080p", "4k"],
        "duration_min": 4,
        "duration_max": 8,
        "durations": [4, 6, 8],
        "note": "Best overall quality; native audio; up to 4K.",
    },
    {
        "id": "flux-3-video",
        "display": "FLUX 3 Video",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "blackforestlabs/flux-3/text-to-video",
        "image_endpoint": "blackforestlabs/flux-3/image-to-video",
        "duration_format": "int",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
        },
        "aspect_ratios": ["auto", "21:9", "2:1", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["720p", "1080p"],
        "duration_min": 5,
        "duration_max": 20,
        "note": "Black Forest Labs video with audio; up to 20s.",
    },
    {
        "id": "seedance-2.5",
        "display": "Seedance 2.5",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "bytedance/seedance-2.5/text-to-video",
        "image_endpoint": "bytedance/seedance-2.5/image-to-video",
        "reference_endpoint": "bytedance/seedance-2.5/reference-to-video",
        "reference_param": "image_urls",
        "video_reference_param": "video_urls",
        "audio_reference_param": "audio_urls",
        "end_image_param": "end_image_url",
        "duration_format": "str",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
            "keyframes": True,
            "references": True,
            "video_references": True,
            "audio_references": True,
        },
        "max_references": 9,
        "aspect_ratios": ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p"],
        "duration_min": 4,
        "duration_max": 30,
        "note": "Latest Seedance; excellent motion. References (images / videos / audio) verified on the managed route 2026-12-16.",
    },
    {
        "id": "seedance-2.0",
        "display": "Seedance 2.0",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "bytedance/seedance-2.0/text-to-video",
        "image_endpoint": "bytedance/seedance-2.0/image-to-video",
        "reference_endpoint": "bytedance/seedance-2.0/reference-to-video",
        "reference_param": "image_urls",
        "end_image_param": "end_image_url",
        "duration_format": "str",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
            "keyframes": True,
            "references": True,
        },
        "max_references": 9,
        "aspect_ratios": ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p", "4k"],
        "duration_min": 4,
        "duration_max": 15,
        "note": "Full-size Seedance; up to 4K.",
    },
    {
        "id": "seedance-2.0-mini",
        "display": "Seedance 2.0 Mini",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "bytedance/seedance-2.0/mini/text-to-video",
        "image_endpoint": "bytedance/seedance-2.0/mini/image-to-video",
        "end_image_param": "end_image_url",
        "duration_format": "str",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p"],
        "duration_min": 4,
        "duration_max": 15,
        "note": "Cheap Seedance for iteration.",
    },
    {
        "id": "kling-v3-4k",
        "display": "Kling v3 4K",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/kling-video/v3/4k/text-to-video",
        "image_endpoint": "fal-ai/kling-video/v3/4k/image-to-video",
        "duration_format": "str",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "requires": {"prompt": False},
        "supports": {
            "aspect_ratio": True,
            "duration": True,
            "audio": True,
            "negative_prompt": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "duration_min": 3,
        "duration_max": 15,
        "note": "Kling's 4K tier; strong cinematography. Prompt optional with a start image.",
    },
    {
        "id": "kling-v4.5-preview",
        "display": "Kling 4.5 Preview",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "kling/v4.5-preview/text-to-video",
        "image_endpoint": "kling/v4.5-preview/image-to-video",
        "duration_format": "str",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "requires": {"prompt": False},
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "resolutions": ["480p", "1080p"],
        "duration_min": 3,
        "duration_max": 45,
        "note": "Latest Kling preview. 3-45s clips, native audio, 480p draft or 1080p; optional end frame. Verified on the managed gateway 2026-12-15.",
    },
    {
        "id": "ltx-2.3-22b",
        "display": "LTX 2.3 22B",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/ltx-2.3-22b/text-to-video",
        "image_endpoint": "fal-ai/ltx-2.3-22b/image-to-video",
        "size_param": "video_size",
        "supports": {
            "aspect_ratio": True,
            "audio": True,
            "negative_prompt": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": _PRESET_ASPECTS,
        "note": "Open-source 22B; fast with native audio.",
    },
    {
        "id": "pixverse-v6",
        "display": "Pixverse v6",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/pixverse/v6/text-to-video",
        "image_endpoint": "fal-ai/pixverse/v6/image-to-video",
        "duration_format": "int",
        "audio_param": "generate_audio_switch",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "negative_prompt": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"],
        "resolutions": ["360p", "540p", "720p", "1080p"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Cheap and quick.",
    },
    {
        "id": "happy-horse",
        "display": "Happy Horse",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "alibaba/happy-horse/text-to-video",
        "image_endpoint": "alibaba/happy-horse/image-to-video",
        "duration_format": "int",
        "requires": {"prompt": False},
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4"],
        "resolutions": ["720p", "1080p"],
        "duration_min": 5,
        "duration_max": 14,
        "note": "Alibaba's latest (Wan family); up to 14s. Prompt optional with a start image.",
    },
    {
        "id": "wan-3.0",
        "display": "Wan 3.0",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "alibaba/wan-3.0/text-to-video",
        "image_endpoint": "alibaba/wan-3.0/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "audio_param": "audio",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 30,
        "note": "Alibaba's latest. 2-30s clips, native audio, up to 1080p. Verified on the managed gateway 2026-11-21.",
    },
    {
        "id": "wan-3.0-prime",
        "display": "Wan 3.0 Prime",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "alibaba/wan-3.0-prime/text-to-video",
        "image_endpoint": "alibaba/wan-3.0-prime/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "audio_param": "audio",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 30,
        "note": "Alibaba premium tier. Faster iteration, higher fidelity, 2-30s. Verified on the managed gateway 2026-11-21.",
    },
    {
        "id": "happy-wan",
        "display": "HappyWan",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "alibaba/happy-wan/text-to-video",
        "image_endpoint": "alibaba/happy-wan/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "audio_param": "audio",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 45,
        "note": "Alibaba. Long single-pass clips (2-45s), native audio, up to 1080p, optional end frame. Verified 2026-12-15.",
    },
    {
        "id": "happy-wan-prime",
        "display": "HappyWan Prime",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "alibaba/happy-wan/prime/text-to-video",
        "image_endpoint": "alibaba/happy-wan/prime/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "audio_param": "audio",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "audio": True,
            "image_url": True,
            "keyframes": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 45,
        "note": "HappyWan top tier. Higher fidelity, 2-45s, native audio, up to 1080p. Verified 2026-12-15.",
    },
    {
        "id": "kling-v2.5-turbo-pro",
        "display": "Kling 2.5 Turbo Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/kling-video/v2.5-turbo/pro/text-to-video",
        "image_endpoint": "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
        "duration_format": "str",
        "supports": {
            "aspect_ratio": True,
            "duration": True,
            "negative_prompt": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "durations": [5, 10],
        "duration_min": 5,
        "duration_max": 10,
        "note": "Fast silent Kling, 5 or 10s, negative prompts. Verified 2026-12-15.",
    },
    {
        "id": "wan-2.2-5b",
        "display": "Wan 2.2 5B",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/wan/v2.2-5b/text-to-video",
        "image_endpoint": "fal-ai/wan/v2.2-5b/image-to-video",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "negative_prompt": True,
            "seed": True,
            "image_url": True,
        },
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "resolutions": ["580p", "720p"],
        "note": "Alibaba's small open model; flat price per clip. Verified 2026-12-15.",
    },
    {
        "id": "hailuo-2.3",
        "display": "Hailuo 2.3",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/minimax/hailuo-2.3/standard/text-to-video",
        "image_endpoint": "fal-ai/minimax/hailuo-2.3/standard/image-to-video",
        "supports": {"duration": True, "image_url": True},
        "durations": [6, 10],
        "duration_min": 6,
        "duration_max": 10,
        "note": "MiniMax. Expressive motion, 6 or 10s. Verified 2026-12-15.",
    },
    {
        "id": "hailuo-2.3-pro",
        "display": "Hailuo 2.3 Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/minimax/hailuo-2.3/pro/text-to-video",
        "image_endpoint": "fal-ai/minimax/hailuo-2.3/pro/image-to-video",
        "supports": {"image_url": True},
        "note": "MiniMax 1080p top tier; fixed-length clips. Verified 2026-12-15.",
    },
    {
        "id": "hailuo-02",
        "display": "Hailuo 02",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/minimax/hailuo-02/standard/text-to-video",
        "supports": {"duration": True},
        "durations": [6, 10],
        "duration_min": 6,
        "duration_max": 10,
        "note": "MiniMax cheap 768p tier, 6 or 10s. Text-to-video only on the managed route (i2v refused). Verified 2026-12-15.",
    },
    {
        "id": "gemini-omni-flash",
        "display": "Gemini Omni Flash",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": None,
        "image_endpoint": "google/gemini-omni-flash/image-to-video",
        "duration_format": "int",
        "i2v_aspect": True,
        "requires": {"image_url": True},
        "supports": {"aspect_ratio": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16"],
        "duration_min": 8,
        "duration_max": 8,
        "durations": [8],
        "note": "Image-to-video only — animate a start image.",
    },
    {
        "id": "minimax-h3",
        "display": "MiniMax H3",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "minimax/h3/text-to-video",
        "image_endpoint": "minimax/h3/image-to-video",
        "reference_endpoint": "minimax/h3/reference-to-video",
        "reference_param": "reference_image_urls",
        "end_image_param": "end_image_url",
        "supports": {
            "aspect_ratio": True,
            "resolution": True,
            "duration": True,
            "image_url": True,
            "keyframes": True,
            "references": True,
        },
        "max_references": 9,
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["768P", "2K", "4K"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Hailuo successor; up to 4K.",
    },
    {
        "id": "grok-imagine-v1.5",
        "display": "Grok Imagine v1.5",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "xai/grok-imagine-video/v1.5/text-to-video",
        "image_endpoint": "xai/grok-imagine-video/v1.5/image-to-video",
        "supports": {"aspect_ratio": True, "resolution": True, "image_url": True},
        "aspect_ratios": ["16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "note": "xAI's video model; quick 6s clips.",
    },
    {
        "id": "kling-v3-turbo",
        "display": "Kling v3 Turbo",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/kling-video/v3/turbo/standard/text-to-video",
        "image_endpoint": "fal-ai/kling-video/v3/turbo/standard/image-to-video",
        "duration_format": "str",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "duration_min": 3,
        "duration_max": 15,
        "note": "Cheaper/faster Kling v3 tier. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "kling-v3-turbo-pro",
        "display": "Kling v3 Turbo Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/kling-video/v3/turbo/pro/text-to-video",
        "image_endpoint": "fal-ai/kling-video/v3/turbo/pro/image-to-video",
        "duration_format": "str",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "duration_min": 3,
        "duration_max": 15,
        "note": "Higher-quality Kling v3 turbo tier. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "grok-imagine-v1.5-lite",
        "display": "Grok Imagine v1.5 Lite",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "xai/grok-imagine-video/v1.5/lite/text-to-video",
        "image_endpoint": "xai/grok-imagine-video/v1.5/lite/image-to-video",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 1,
        "duration_max": 15,
        "note": "Cheaper Grok tier; default 6s. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "minimax-h3-max-style-vhs",
        "display": "H3 Max Style: VHS",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "minimax/h3-max/styles/vhs",
        "supports": {"aspect_ratio": True, "duration": True, "seed": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Prompt-only H3 Max VHS preset. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "minimax-h3-max-style-hand-drawn",
        "display": "H3 Max Style: Hand-Drawn",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "minimax/h3-max/styles/hand-drawn",
        "supports": {"aspect_ratio": True, "duration": True, "seed": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Prompt-only H3 Max Hand-Drawn preset. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "minimax-h3-max-style-16bit-pixel",
        "display": "H3 Max Style: 16-Bit Pixel",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "minimax/h3-max/styles/16bit-pixel",
        "supports": {"aspect_ratio": True, "duration": True, "seed": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Prompt-only H3 Max 16-Bit Pixel preset. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "minimax-h3-max-style-retro-toon-70s",
        "display": "H3 Max Style: Retro Toon 70s",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "minimax/h3-max/styles/retro-toon-70s",
        "supports": {"aspect_ratio": True, "duration": True, "seed": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Prompt-only H3 Max Retro Toon 70s preset. Verified on the managed gateway 2026-11-04.",
    },
    {
        "id": "minimax-h3-max-style-low-poly",
        "display": "H3 Max Style: Low-Poly",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "minimax/h3-max/styles/low-poly",
        "supports": {"aspect_ratio": True, "duration": True, "seed": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "duration_min": 5,
        "duration_max": 15,
        "note": "Prompt-only H3 Max Low-Poly preset. Verified on the managed gateway 2026-11-04.",
    },
    # ─── 2026-12-16 sixth pass: main's ship-list now also routed by the managed
    # gateway. Every row verified today by managed submit->cancel probes on BOTH
    # endpoints through FalAdapter (portal pricing 2xx accepted, jobs cancelled).
    {
        "id": "seedance-1.0-pro",
        "display": "Seedance 1.0 Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/bytedance/seedance/v1/pro/text-to-video",
        "image_endpoint": "fal-ai/bytedance/seedance/v1/pro/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True, "keyframes": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 12,
        "note": "ByteDance. Silent clips, 2-12s, up to 1080p. Verified 2026-12-16.",
    },
    {
        "id": "seedance-1.0-pro-fast",
        "display": "Seedance 1.0 Pro Fast",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/bytedance/seedance/v1/pro/fast/text-to-video",
        "image_endpoint": "fal-ai/bytedance/seedance/v1/pro/fast/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 12,
        "note": "ByteDance. Fast silent clips, 2-12s, up to 1080p. Verified 2026-12-16.",
    },
    {
        "id": "seedance-2.0-fast",
        "display": "Seedance 2.0 Fast",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "bytedance/seedance-2.0/fast/text-to-video",
        "image_endpoint": "bytedance/seedance-2.0/fast/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "audio_param": "generate_audio",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True, "keyframes": True, "audio": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["480p", "720p"],
        "duration_min": 4,
        "duration_max": 15,
        "note": "ByteDance. Faster Seedance 2.0 tier, audio + lip-sync, 4-15s, 480p/720p. Verified 2026-12-16.",
    },
    {
        "id": "kling-v2.6-pro",
        "display": "Kling 2.6 Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/kling-video/v2.6/pro/text-to-video",
        "image_endpoint": "fal-ai/kling-video/v2.6/pro/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "duration": True, "negative_prompt": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "durations": [5, 10],
        "note": "Kuaishou. Native audio, 5 or 10s, negative prompts. Verified 2026-12-16.",
    },
    {
        "id": "kling-o3",
        "display": "Kling O3 (Standard)",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/kling-video/o3/standard/text-to-video",
        "image_endpoint": "fal-ai/kling-video/o3/standard/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "audio_param": "generate_audio",
        "supports": {"aspect_ratio": True, "duration": True, "image_url": True, "keyframes": True, "audio": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "duration_min": 3,
        "duration_max": 15,
        "note": "Kuaishou frontier. Multi-shot native storytelling, optional audio, 3-15s. Verified 2026-12-16.",
    },
    {
        "id": "hailuo-02-pro",
        "display": "Hailuo 02 Pro",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/minimax/hailuo-02/pro/text-to-video",
        "image_endpoint": "fal-ai/minimax/hailuo-02/pro/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "supports": {"image_url": True, "keyframes": True},
        "note": "MiniMax. 1080p, fixed length. Verified 2026-12-16.",
    },
    {
        "id": "wan-2.5-preview",
        "display": "Wan 2.5 Preview",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/wan-25-preview/text-to-video",
        "image_endpoint": "fal-ai/wan-25-preview/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "resolutions": ["480p", "720p", "1080p"],
        "durations": [5, 10],
        "note": "Alibaba. 5 or 10s, 480p-1080p. Verified 2026-12-16.",
    },
    {
        "id": "wan-2.7",
        "display": "Wan 2.7",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "fal-ai/wan/v2.7/text-to-video",
        "image_endpoint": "fal-ai/wan/v2.7/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "audio_param": "generate_audio",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True, "audio": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "resolutions": ["480p", "720p", "1080p"],
        "duration_min": 2,
        "duration_max": 15,
        "note": "Alibaba. 1080p, auto audio, multi-shot prompts, 2-15s. Verified 2026-12-16.",
    },
    {
        "id": "wan-2.2-a14b",
        "display": "Wan 2.2 A14B",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "fal-ai/wan/v2.2-a14b/text-to-video",
        "image_endpoint": "fal-ai/wan/v2.2-a14b/image-to-video",
        "duration_format": "int",
        "image_param": "start_image_url",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True},
        "aspect_ratios": ["16:9", "9:16", "1:1"],
        "resolutions": ["480p", "580p", "720p"],
        "duration_min": 5,
        "duration_max": 5,
        "durations": [5],
        "note": "Alibaba open weights. Short clips at 480p-720p. Verified 2026-12-16.",
    },
    {
        "id": "luma-ray-3.2",
        "display": "Luma Ray 3.2",
        "modality": "video",
        "tier": "fast",
        "text_endpoint": "luma/agent/ray/v3.2/text-to-video",
        "image_endpoint": "luma/agent/ray/v3.2/image-to-video",
        "duration_format": "suffix",
        "image_param": "start_image_url",
        "end_image_param": "end_image_url",
        "supports": {"aspect_ratio": True, "resolution": True, "duration": True, "image_url": True, "keyframes": True},
        "aspect_ratios": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
        "resolutions": ["540p", "720p", "1080p"],
        "durations": [5, 10],
        "note": "Luma. Cinematic silent clips, 5 or 10s, 540p-1080p, six aspects. Verified 2026-12-16.",
    },
    {
        "id": "muse-video-2",
        "display": "Muse Video 2",
        "modality": "video",
        "tier": "quality",
        "text_endpoint": "meta/muse-video-2/text-to-video",
        "image_endpoint": "meta/muse-video-2/image-to-video",
        "duration_format": "int",
        "image_param": "image_url",
        "supports": {"duration": True, "image_url": True},
        "durations": [5, 10],
        "duration_min": 5,
        "duration_max": 10,
        "note": "Meta Muse Video 2. t2v + i2v at 5-10s verified; further knobs unprobed. Verified 2026-12-16.",
    },
]

# FLUX-style image_size presets keyed by the UI's aspect value.
_FAL_IMAGE_SIZE = {
    "1:1": "square_hd",
    "16:9": "landscape_16_9",
    "9:16": "portrait_16_9",
    "4:3": "landscape_4_3",
    "3:4": "portrait_4_3",
}
# GPT Image 2.5: FAL min-pixel rule — landscape/portrait are 4:3 presets.
_GPT25_IMAGE_SIZE = {
    "1:1": "square_hd",
    "16:9": "landscape_4_3",
    "4:3": "landscape_4_3",
    "9:16": "portrait_4_3",
    "3:4": "portrait_4_3",
}

# gpt-image-1.5 takes literal pixel dimensions.
_GPT15_PIXELS = {"1:1": "1024x1024", "3:2": "1536x1024", "2:3": "1024x1536"}


def _prompt_required(model: Dict[str, Any]) -> bool:
    return bool(model.get("requires", {}).get("prompt", True))


def _image_required(model: Dict[str, Any]) -> bool:
    return bool(model.get("requires", {}).get("image_url", False))


def _duration_allowed(model: Dict[str, Any]) -> List[int]:
    raw = model.get("durations") or []
    out: List[int] = []
    for item in raw:
        try:
            out.append(int(item))
        except (TypeError, ValueError):
            continue
    return out


def _duration_bounds(model: Dict[str, Any]) -> tuple:
    allowed = _duration_allowed(model)
    lo = model.get("duration_min")
    hi = model.get("duration_max")
    if lo is None and allowed:
        lo = min(allowed)
    if hi is None and allowed:
        hi = max(allowed)
    if lo is None or hi is None:
        return None, None, allowed
    return int(lo), int(hi), allowed


def _clamp_duration(model: Dict[str, Any], value: int) -> int:
    lo, hi, allowed = _duration_bounds(model)
    if lo is not None and hi is not None:
        value = max(lo, min(hi, value))
    if not allowed:
        return value
    # Dummy [min, max] lists are range markers, not enums.
    if model.get("duration_min") is not None and set(allowed) <= {lo, hi}:
        return value
    span = max(allowed) - min(allowed)
    contiguous = span + 1 == len(set(allowed)) and set(allowed) == set(range(min(allowed), max(allowed) + 1))
    if not contiguous:
        return min(allowed, key=lambda d: abs(d - value))
    return value


def _public_model(entry: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(entry)
    lo, hi, _allowed = _duration_bounds(out)
    if lo is not None and hi is not None:
        out["duration_min"] = lo
        out["duration_max"] = hi
    return out


class FalAdapter:
    name = "fal"
    display_name = "fal.ai"
    deadline_s = 30 * 60

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._managed = None
        self._managed_config = None

    # -- availability ------------------------------------------------------

    def _direct_key(self) -> Optional[str]:
        return os.environ.get("FAL_KEY") or None

    def _managed_gateway(self):
        try:
            from tools.managed_tool_gateway import resolve_managed_tool_gateway

            return resolve_managed_tool_gateway("fal-queue")
        except Exception:  # noqa: BLE001 — gateway resolution is optional
            return None

    def is_available(self) -> bool:
        return bool(self._direct_key() or self._managed_gateway())

    def availability_hint(self) -> str:
        return (
            "Needs a Nous subscription (managed gateway) or FAL_KEY in ~/.hermes/.env."
        )

    # -- catalog -----------------------------------------------------------

    def catalog(self) -> List[Dict[str, Any]]:
        return [_public_model(m) for m in FAL_IMAGE_MODELS + FAL_VIDEO_MODELS if not m.get("hidden")]

    def _model(self, model_id: str) -> Dict[str, Any]:
        for entry in FAL_IMAGE_MODELS + FAL_VIDEO_MODELS:
            if entry["id"] == model_id:
                return entry
        raise MediaProviderError(f"Unknown fal model '{model_id}'")

    # -- client ------------------------------------------------------------

    def _client(self):
        """Return an object with submit(endpoint, arguments) -> handle."""
        from tools.fal_common import _ManagedFalSyncClient, import_fal_client

        fal_client = import_fal_client()
        gateway = self._managed_gateway()
        key = self._direct_key()
        if gateway is not None and not key:
            config = (gateway.gateway_origin.rstrip("/"), gateway.nous_user_token)
            with self._lock:
                if self._managed is None or self._managed_config != config:
                    self._managed = _ManagedFalSyncClient(
                        fal_client,
                        key=gateway.nous_user_token,
                        queue_run_origin=gateway.gateway_origin,
                    )
                    self._managed_config = config
                return self._managed
        if not key:
            raise MediaProviderError(self.availability_hint())
        return fal_client.SyncClient(key=key)

    # -- payload builders ----------------------------------------------------

    def _image_payload(self, model: Dict[str, Any], params: Dict[str, Any]) -> tuple:
        supports = model.get("supports", {})
        prompt = str(params.get("prompt") or "").strip()
        if not prompt and _prompt_required(model):
            raise MediaProviderError("Prompt is required")
        refs: List[str] = []
        if supports.get("image_url") or supports.get("references"):
            refs = normalize_image_list(params.get("image_urls"))
            if not refs:
                single = normalize_image_input(params.get("image_url"))
                if single:
                    refs = [single]
        image_url = refs[0] if refs else None
        if _image_required(model) and not image_url:
            raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
        max_refs = int(model.get("max_references") or 8)
        if len(refs) > max_refs:
            raise MediaProviderError(f"{model['display']} takes at most {max_refs} reference images")

        payload: Dict[str, Any] = {}
        if prompt:
            payload["prompt"] = prompt

        style = model.get("payload_style", "presets")
        aspect = str(params.get("aspect_ratio") or "").strip()
        allowed = model.get("aspect_ratios") or []
        if aspect and allowed and aspect not in allowed:
            aspect = ""

        resolution = str(params.get("resolution") or "").strip()
        allowed_res = model.get("resolutions") or []
        if resolution and allowed_res and resolution not in allowed_res:
            resolution = ""
        res_param = model.get("resolution_param", "resolution")

        endpoint = model["id"]

        if style == "clarity":
            # Enhancement endpoint: single image_url + numeric upscale_factor.
            payload["image_url"] = image_url
            if resolution:
                payload["upscale_factor"] = float(resolution.rstrip("x"))
        elif style == "aspect":
            if supports.get("aspect_ratio"):
                payload["aspect_ratio"] = aspect or (allowed[0] if allowed else "1:1")
            if supports.get("resolution") and resolution:
                payload[res_param] = resolution
        elif style == "pixels":
            payload["image_size"] = _GPT15_PIXELS.get(aspect, "1024x1024")
            if supports.get("resolution") and resolution:
                payload[res_param] = resolution
        elif style == "gpt25":
            payload["image_size"] = _GPT25_IMAGE_SIZE.get(aspect, "square_hd")
            payload["quality"] = resolution or "medium"
        elif style == "seedream":
            # Seedream: image_size is either an auto_NK resolution or a preset.
            if resolution:
                payload["image_size"] = f"auto_{resolution}"
            elif aspect:
                payload["image_size"] = _FAL_IMAGE_SIZE.get(aspect, "auto_2K")
        else:  # presets
            payload["image_size"] = _FAL_IMAGE_SIZE.get(aspect, "landscape_16_9")
            if supports.get("resolution") and resolution:
                payload[res_param] = resolution

        if supports.get("negative_prompt") and str(params.get("negative_prompt") or "").strip():
            payload["negative_prompt"] = str(params["negative_prompt"]).strip()
        if supports.get("seed") and params.get("seed") is not None:
            payload["seed"] = int(params["seed"])

        # A start image / references on an editing-capable model routes to
        # the edit endpoint, which takes image_urls (array).
        if refs and style != "clarity":
            edit = model.get("edit_endpoint")
            if edit:
                # NBP's edit endpoint exists on fal but has no gateway pricing
                # rule yet — a managed submit dies in billing. Fail fast with
                # the real alternatives instead.
                if model.get("edit_requires_key") and not self._direct_key():
                    raise MediaProviderError(
                        f"{model['display']} edits aren't priced on the portal gateway yet. "
                        "Use Nano Banana 2 for edits, add FAL_KEY for direct fal billing, "
                        "or use Nano Banana Pro (Krea) with a Krea API key."
                    )
                endpoint = edit
                payload["image_urls"] = refs
                # Most edit endpoints reject text-to-image sizing params.
                # GPT Image 2.5 edit still takes image_size + quality.
                if style != "gpt25":
                    payload.pop("image_size", None)

        return endpoint, payload

    def _video_payload(self, model: Dict[str, Any], params: Dict[str, Any]) -> tuple:
        supports = model.get("supports", {})
        prompt = str(params.get("prompt") or "").strip()
        refs = normalize_image_list(params.get("image_urls")) if supports.get("references") else []
        video_refs = normalize_media_list(params.get("video_urls"), "video") if supports.get("video_references") else []
        audio_refs = normalize_media_list(params.get("audio_urls"), "audio") if supports.get("audio_references") else []
        image_url = None
        if supports.get("image_url") or supports.get("keyframes"):
            image_url = normalize_image_input(params.get("image_url"))
            if not image_url and refs:
                image_url = refs[0]
        end_image_url = None
        if supports.get("keyframes"):
            end_image_url = normalize_image_input(params.get("end_image_url"))
        max_refs = int(model.get("max_references") or 9)
        if len(refs) > max_refs:
            raise MediaProviderError(f"{model['display']} takes at most {max_refs} reference images")
        if len(video_refs) > max_refs or len(audio_refs) > max_refs or (len(refs) + len(video_refs) + len(audio_refs)) > max_refs:
            raise MediaProviderError(f"{model['display']} takes at most {max_refs} references in total")
        if _image_required(model) and not image_url and not refs and not video_refs and not audio_refs:
            raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
        # Nous Portal's fal-queue allowlist is family t2v / i2v with a single
        # start image. Extra keys (end_image_url) 422 as unsupportedKeys;
        # reference-to-video / first-last-frame 422 as FAL_VIDEO_FAMILY_REQUIRED.
        portal = not self._direct_key()
        if not portal:
            if model.get("keyframe_requires_end") and end_image_url and not image_url:
                raise MediaProviderError(f"{model['display']} keyframes need a start frame and an end frame")
            if model.get("keyframe_requires_end") and image_url and not end_image_url and str(params.get("image_mode") or "") == "keyframe":
                raise MediaProviderError(f"{model['display']} keyframes need a start frame and an end frame")
        if not prompt and not ((image_url or refs) and not _prompt_required(model)):
            raise MediaProviderError("Prompt is required")

        payload: Dict[str, Any] = {}
        if prompt:
            payload["prompt"] = prompt

        using_refs = bool(supports.get("references") and refs and str(params.get("image_mode") or "references") != "keyframe")
        using_keyframes = bool(end_image_url and supports.get("keyframes"))
        wants_r2v = (using_refs or bool(video_refs) or bool(audio_refs)) and str(params.get("image_mode") or "references") != "keyframe"
        start_key = model.get("image_param", "image_url")
        if portal:
            if wants_r2v and model.get("reference_endpoint"):
                # Managed route accepts refs endpoints now (verified 2026-12-16):
                # single still image -> i2v start frame; any refs (images,
                # videos, audio) -> the family's reference-to-video endpoint
                # with reference_param / video_reference_param /
                # audio_reference_param arrays.
                endpoint = model.get("reference_endpoint")
                if refs:
                    payload[model.get("reference_param", "image_urls")] = refs
                if video_refs:
                    payload[model.get("video_reference_param", "video_urls")] = video_refs
                if audio_refs:
                    payload[model.get("audio_reference_param", "audio_urls")] = audio_refs
                using_refs = False
                using_keyframes = False
            else:
                still = image_url or (refs[0] if refs else None)
                endpoint = model.get("image_endpoint") if still else model.get("text_endpoint")
                if not endpoint:
                    raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
                if still:
                    payload[start_key] = still
                    image_url = still
                using_refs = False
                using_keyframes = False
        elif wants_r2v and not using_keyframes:
            endpoint = model.get("reference_endpoint")
            if not endpoint:
                raise MediaProviderError(f"{model['display']} does not take reference inputs")
            if refs:
                payload[model.get("reference_param", "image_urls")] = refs
            if video_refs:
                payload[model.get("video_reference_param", "video_urls")] = video_refs
            if audio_refs:
                payload[model.get("audio_reference_param", "audio_urls")] = audio_refs
        elif using_keyframes:
            endpoint = model.get("keyframe_endpoint") or model.get("image_endpoint")
            start_key = model.get("keyframe_start_param") or start_key
            if not endpoint:
                raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
            if image_url:
                payload[start_key] = image_url
            end_key = model.get("end_image_param", "end_image_url")
            if end_image_url and end_key:
                payload[end_key] = end_image_url
        else:
            endpoint = model["image_endpoint"] if image_url else model.get("text_endpoint")
            if not endpoint:
                raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
            if image_url:
                payload[start_key] = image_url

        # Aspect belongs to text-to-video (the start image fixes framing),
        # except models that explicitly take it on i2v. Reference-to-video
        # usually takes aspect; first-last-frame follows the frames.
        aspect = str(params.get("aspect_ratio") or "").strip()
        allowed = model.get("aspect_ratios") or []
        image_locked = bool(image_url or using_keyframes) and not using_refs
        if supports.get("aspect_ratio") and aspect and (not allowed or aspect in allowed):
            if not image_locked or model.get("i2v_aspect"):
                payload["aspect_ratio"] = aspect

        size_param = model.get("size_param")
        if size_param and not image_url and not using_refs and not using_keyframes:
            # LTX-style: video_size presets instead of aspect_ratio.
            payload.pop("aspect_ratio", None)
            if aspect:
                payload[size_param] = _FAL_IMAGE_SIZE.get(aspect, "landscape_16_9")

        resolution = str(params.get("resolution") or "").strip()
        allowed_res = model.get("resolutions") or []
        if supports.get("resolution") and resolution and (not allowed_res or resolution in allowed_res):
            payload["resolution"] = resolution

        if supports.get("duration") and params.get("duration"):
            value = _clamp_duration(model, int(params["duration"]))
            fmt = model.get("duration_format", "int")
            payload["duration"] = (
                f"{value}s" if fmt == "suffix" else str(value) if fmt == "str" else value
            )

        if supports.get("negative_prompt") and str(params.get("negative_prompt") or "").strip():
            payload["negative_prompt"] = str(params["negative_prompt"]).strip()
        if supports.get("audio") and params.get("audio") is not None:
            payload[model.get("audio_param", "generate_audio")] = bool(params["audio"])
        if supports.get("seed") and params.get("seed") is not None:
            payload["seed"] = int(params["seed"])

        return endpoint, payload

    def _payload(self, model: Dict[str, Any], modality: str, params: Dict[str, Any]) -> tuple:
        if modality == "image":
            return self._image_payload(model, params)
        return self._video_payload(model, params)

    # -- job loop ----------------------------------------------------------

    def submit(self, model_id: str, modality: str, params: Dict[str, Any]) -> ProviderJobRef:
        model = self._model(model_id)
        endpoint, payload = self._payload(model, modality, params)
        client = self._client()
        try:
            handle = client.submit(endpoint, arguments=payload)
        except Exception as exc:  # noqa: BLE001 — normalize to a user-facing error
            raise MediaProviderError(_fal_error_message(exc, endpoint)) from exc
        return ProviderJobRef(
            ref=json.dumps(
                {
                    "request_id": handle.request_id,
                    "response_url": handle.response_url,
                    "status_url": handle.status_url,
                    "cancel_url": handle.cancel_url,
                }
            )
        )

    def _handle(self, ref: ProviderJobRef):
        from tools.fal_common import import_fal_client

        fal_client = import_fal_client()
        data = json.loads(ref.ref)
        client = self._client()
        http_client = getattr(client, "_http_client", None) or getattr(
            getattr(client, "_sync_client", None), "_client", None
        )
        if http_client is None:
            # Direct SyncClient path — its own attribute.
            http_client = getattr(client, "_client", None)
        if http_client is None:
            raise MediaProviderError("fal client is missing its HTTP transport")
        from fal_client.client import SyncRequestHandle

        return SyncRequestHandle(
            request_id=data["request_id"],
            response_url=data["response_url"],
            status_url=data["status_url"],
            cancel_url=data["cancel_url"],
            client=http_client,
        )

    def status(self, ref: ProviderJobRef) -> JobStatus:
        import fal_client as fal_module

        handle = self._handle(ref)
        try:
            status = handle.status(with_logs=False)
        except Exception as exc:  # noqa: BLE001
            raise MediaProviderError(_fal_error_message(exc, "status")) from exc
        if isinstance(status, fal_module.Completed):
            return JobStatus(state="done")
        if isinstance(status, fal_module.Queued):
            return JobStatus(state="queued", progress=f"queue position {status.position}")
        return JobStatus(state="running")

    def result(self, ref: ProviderJobRef) -> List[str]:
        handle = self._handle(ref)
        try:
            data = handle.get()
        except Exception as exc:  # noqa: BLE001
            raise MediaProviderError(_fal_error_message(exc, "result")) from exc
        urls: List[str] = []
        for key in ("images", "videos"):
            for item in data.get(key) or []:
                url = item.get("url") if isinstance(item, dict) else None
                if url:
                    urls.append(url)
        for key in ("image", "video"):
            item = data.get(key)
            if isinstance(item, dict) and item.get("url"):
                urls.append(item["url"])
        return urls

    def cancel(self, ref: ProviderJobRef) -> bool:
        try:
            self._handle(ref).cancel()
            return True
        except Exception:  # noqa: BLE001 — best-effort
            return False


def _fal_error_message(exc: BaseException, context: str) -> str:
    from tools.fal_common import _extract_http_status

    status = _extract_http_status(exc)
    if status == 402:
        return "fal: insufficient credits (HTTP 402)."
    if status == 403:
        return f"fal: access denied for {context} (HTTP 403) — model may not be enabled on the gateway."
    if status == 422:
        return f"fal: invalid request for {context} (HTTP 422): {exc}"
    if status == 429:
        return "fal: rate limited (HTTP 429), try again shortly."
    return f"fal: {context} failed: {exc}"


# ---------------------------------------------------------------------------
# Krea — two routes into the same REST contract:
#
#   MANAGED (Nous subscribers, portal credits): the krea-gateway passthrough
#   at {scheme}://krea-gateway.{domain}, bearer = Nous access token. Serves
#   the krea-2 image models (base tier). Verified live 2026-08-12: same
#   /generate/... POST -> {job_id}, /jobs/{id} GET shapes as the direct API.
#
#   DIRECT (BYOK, Krea's separate API wallet): api.krea.ai with KREA_API_KEY.
#   Unlocks the direct-only models (Nano Banana Pro via Krea, Kling, Hailuo).
#
# Jobs remember which route issued them (ref JSON carries "via"), so status/
# result/cancel always poll the same billing surface. Legacy plain-string
# refs from pre-managed builds resolve as direct.
# ---------------------------------------------------------------------------

KREA_MODELS: List[Dict[str, Any]] = [
    {
        "id": "krea/krea-3",
        "display": "Krea 3",
        "modality": "image",
        "tier": "quality",
        "path": "/generate/image/krea/krea-3",
        "managed": True,
        "edit": True,
        "supports": {
            "aspect_ratio": True,
            "seed": True,
            "image_url": True,
            "references": True,
            "resolution": True,
            "thinking": True,
        },
        "max_references": 4,
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "resolutions": ["1K", "2K"],
        "note": "Generates and edits (refs are edited sources, not style refs). 1K $0.03 / 2K $0.06, refs +$0.02/$0.07, high thinking +$0.02. Edits keep source framing.",
    },
    {
        "id": "krea/krea-2/medium-turbo",
        "display": "Krea 2 Medium Turbo",
        "modality": "image",
        "tier": "fast",
        "path": "/generate/image/krea/krea-2/medium-turbo",
        "managed": True,
        "supports": {
            "aspect_ratio": True,
            "seed": True,
            "image_url": True,
            "references": True,
            "enhance": True,
            "creativity": True,
            "k2_sliders": True,
        },
        "max_references": 10,
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "note": "Fastest Krea 2. Portal credits. Up to 10 style refs; optional Enhance.",
    },
    {
        "id": "krea/krea-2/medium",
        "display": "Krea 2 Medium",
        "modality": "image",
        "tier": "fast",
        "path": "/generate/image/krea/krea-2/medium",
        "managed": True,
        "supports": {
            "aspect_ratio": True,
            "seed": True,
            "image_url": True,
            "references": True,
            "enhance": True,
            "creativity": True,
            "k2_sliders": True,
        },
        "max_references": 10,
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "note": "Krea 2 mid-size. Portal credits. Up to 10 style refs; optional Enhance.",
    },
    {
        "id": "krea/krea-2/large",
        "display": "Krea 2 Large",
        "modality": "image",
        "tier": "quality",
        "path": "/generate/image/krea/krea-2/large",
        "managed": True,
        "supports": {
            "aspect_ratio": True,
            "seed": True,
            "image_url": True,
            "references": True,
            "enhance": True,
            "creativity": True,
            "k2_sliders": True,
        },
        "max_references": 10,
        "aspect_ratios": ["1:1", "4:3", "3:2", "16:9", "2.35:1", "4:5", "3:4", "2:3", "9:16"],
        "note": "Krea flagship photorealism. Portal credits. Up to 10 style refs; optional Enhance.",
    },
    {
        "id": "google/nano-banana-pro",
        "display": "Nano Banana Pro (Krea)",
        "modality": "image",
        "tier": "quality",
        "path": "/generate/image/google/nano-banana-pro",
        "supports": {"aspect_ratio": True, "resolution": True, "image_url": True, "references": True},
        "max_references": 8,
        "aspect_ratios": ["21:9", "1:1", "4:3", "3:2", "2:3", "5:4", "4:5", "3:4", "16:9", "9:16"],
        "resolutions": ["1K", "2K", "4K"],
        "note": "Needs a Krea API key (separate wallet). Takes an input image here — also on fal via portal credits (text-only).",
    },
    {
        "id": "kling/kling-2.5",
        "display": "Kling 2.5",
        "modality": "video",
        "tier": "quality",
        "path": "/generate/video/kling/kling-2.5",
        "supports": {"aspect_ratio": True, "duration": True, "image_url": True, "keyframes": True},
        "durations": [5, 10],
        "note": "Needs a Krea API key. Strong motion; accepts a start image.",
    },
    {
        "id": "minimax/hailuo-2.3",
        "display": "Hailuo 2.3",
        "modality": "video",
        "tier": "fast",
        "path": "/generate/video/minimax/hailuo-2.3",
        "supports": {"duration": True, "image_url": True},
        "durations": [6, 10],
        "note": "Needs a Krea API key. Fast iteration video.",
    },
]

_KREA_BASE = "https://api.krea.ai"


class KreaAdapter:
    name = "krea"
    display_name = "Krea"
    deadline_s = 30 * 60

    def _token(self) -> Optional[str]:
        return os.environ.get("KREA_API_KEY") or None

    def _managed_gateway(self):
        try:
            from tools.managed_tool_gateway import resolve_managed_tool_gateway

            return resolve_managed_tool_gateway("krea")
        except Exception:  # noqa: BLE001 — gateway resolution is optional
            return None

    def is_available(self) -> bool:
        return bool(self._token() or self._managed_gateway())

    def availability_hint(self) -> str:
        return (
            "Nous subscribers get the Krea 2 models via portal credits. Add a "
            "KREA_API_KEY (krea.ai/settings/api-tokens) to unlock Nano Banana "
            "Pro, Kling and Hailuo through Krea's own API wallet."
        )

    def catalog(self) -> List[Dict[str, Any]]:
        has_key = bool(self._token())
        has_managed = self._managed_gateway() is not None
        out = []
        for entry in KREA_MODELS:
            if not entry.get("managed") and not has_key and has_managed:
                # Subscriber without a BYOK key: only the managed models are
                # callable — hide the wallet-only rows instead of 401-baiting.
                continue
            out.append(_public_model(entry))
        return out

    def _model(self, model_id: str) -> Dict[str, Any]:
        for entry in KREA_MODELS:
            if entry["id"] == model_id:
                return entry
        raise MediaProviderError(f"Unknown Krea model '{model_id}'")

    def _route(self, model: Dict[str, Any]) -> tuple:
        """Pick (base_url, bearer, via) for a model. Managed-capable models
        prefer the gateway (portal credits, no wallet involved) whenever it
        resolves; the BYOK key serves the wallet-only models. A key holder
        without a subscription still gets everything direct."""
        if model.get("managed"):
            gateway = self._managed_gateway()
            if gateway is not None:
                return gateway.gateway_origin.rstrip("/"), gateway.nous_user_token, "managed"
        key = self._token()
        if key:
            return _KREA_BASE, key, "direct"
        raise MediaProviderError(self.availability_hint())

    def _route_for_via(self, via: str) -> tuple:
        if via == "managed":
            gateway = self._managed_gateway()
            if gateway is None:
                raise MediaProviderError("Krea: managed gateway unavailable (sign in to Nous)")
            return gateway.gateway_origin.rstrip("/"), gateway.nous_user_token
        key = self._token()
        if not key:
            raise MediaProviderError("Krea: KREA_API_KEY missing for a direct-API job")
        return _KREA_BASE, key

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        base: str = _KREA_BASE,
        bearer: Optional[str] = None,
    ) -> Dict[str, Any]:
        token = bearer or self._token()
        if not token:
            raise MediaProviderError(self.availability_hint())
        request = urllib.request.Request(
            f"{base}{path}",
            method=method,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            data=json.dumps(body).encode() if body is not None else None,
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read().decode() or "{}")
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                raw = json.loads(exc.read().decode())
                detail = raw.get("message", "") or (raw.get("error") or {}).get("message", "")
            except Exception:  # noqa: BLE001
                pass
            if exc.code == 402:
                raise MediaProviderError(
                    "Krea: API balance is empty (HTTP 402). Top up the API wallet at "
                    "krea.ai/settings/api-tokens — it is separate from the app's compute balance."
                ) from exc
            if exc.code in (401, 403):
                raise MediaProviderError(f"Krea: auth failed (HTTP {exc.code}). Check KREA_API_KEY.") from exc
            raise MediaProviderError(f"Krea: HTTP {exc.code} {detail or exc.reason}") from exc
        except OSError as exc:
            raise MediaProviderError(f"Krea: network error: {exc}") from exc

    def submit(self, model_id: str, modality: str, params: Dict[str, Any]) -> ProviderJobRef:
        model = self._model(model_id)
        prompt = str(params.get("prompt") or "").strip()
        if not prompt:
            raise MediaProviderError("Prompt is required")
        supports = model.get("supports", {})
        body: Dict[str, Any] = {"prompt": prompt}
        if modality == "image":
            aspect = params.get("aspect_ratio") or "16:9"
            allowed = model.get("aspect_ratios")
            if allowed and aspect not in allowed:
                aspect = allowed[0]
            if supports.get("aspect_ratio"):
                body["aspect_ratio"] = aspect
            if supports.get("resolution") and params.get("resolution"):
                allowed_res = model.get("resolutions")
                if not allowed_res or params["resolution"] in allowed_res:
                    body["resolution"] = params["resolution"]
            if model.get("edit") and model["id"].startswith("krea/"):
                # Krea 3: resolution and thinking mode are priced controls; no creativity/sliders.
                res = str(params.get("resolution") or "1K").upper()
                body["resolution"] = res if res in ("1K", "2K") else "1K"
                body["thinking_mode"] = "high" if str(params.get("thinking") or "").strip().lower() == "high" else "fast"
            elif model["id"].startswith("krea/"):
                # krea-2's schema requires resolution and only accepts 1K.
                body["resolution"] = "1K"
                creativity = str(params.get("creativity") or "").strip().lower()
                if creativity in ("raw", "low", "medium", "high"):
                    body["creativity"] = creativity
                for slider in ("intensity", "complexity", "movement"):
                    raw = params.get(slider)
                    if raw is None or raw == "":
                        continue
                    try:
                        value = int(raw)
                    except (TypeError, ValueError):
                        continue
                    if value != 0 and -100 <= value <= 100:
                        body[slider] = value
            refs = []
            if supports.get("image_url") or supports.get("references"):
                refs = normalize_image_list(params.get("image_urls"))
                if not refs:
                    single = normalize_image_input(params.get("image_url"))
                    if single:
                        refs = [single]
            if refs:
                if model.get("edit") and model["id"].startswith("krea/"):
                    # Krea 3 edits the source images; drop aspect_ratio so Krea keeps the framing.
                    body.pop("aspect_ratio", None)
                    body["image_urls"] = refs[: int(model.get("max_references") or 4)]
                elif model["id"].startswith("krea/"):
                    # Style transfer objects — bare strings 422 on Krea 2.
                    body["image_style_references"] = _krea_style_reference_objects(
                        params.get("image_urls") or params.get("image_url"),
                        refs,
                        params.get("reference_strengths"),
                        int(model.get("max_references") or 10),
                    )
                else:
                    body["image_urls"] = refs
        else:
            if supports.get("duration") and params.get("duration"):
                body["duration"] = _clamp_duration(model, int(params["duration"]))
            if supports.get("aspect_ratio") and params.get("aspect_ratio"):
                body["aspect_ratio"] = params["aspect_ratio"]
            start_image = normalize_image_input(params.get("image_url")) if supports.get("image_url") else None
            if start_image:
                body["start_image"] = start_image
            if supports.get("keyframes"):
                end_image = normalize_image_input(params.get("end_image_url"))
                if end_image:
                    body["end_image"] = end_image
        if supports.get("seed") and params.get("seed") is not None:
            body["seed"] = int(params["seed"])
        base, bearer, via = self._route(model)
        data = self._request("POST", model["path"], body, base=base, bearer=bearer)
        job_id = data.get("job_id")
        if not job_id:
            raise MediaProviderError(f"Krea: submit returned no job_id: {data}")
        return ProviderJobRef(
            ref=json.dumps(
                {
                    "id": str(job_id),
                    "via": via,
                    "enhance": bool(params.get("enhance")) and bool(supports.get("enhance")),
                    "prompt": prompt,
                }
            )
        )

    def _poll_job(self, job_id: str, base: str, bearer: str, timeout_s: float = 180.0) -> Dict[str, Any]:
        deadline = time.time() + timeout_s
        last: Dict[str, Any] = {}
        while time.time() < deadline:
            last = self._request("GET", f"/jobs/{job_id}", base=base, bearer=bearer)
            state = str(last.get("status") or "")
            if state in ("completed", "failed", "cancelled"):
                return last
            time.sleep(2.5)
        return last

    def _enhance_url(self, image_url: str, prompt: str, base: str, bearer: str) -> Optional[str]:
        try:
            data = self._request(
                "POST",
                "/generate/enhance/krea/enhance",
                {
                    "image_url": image_url,
                    "image_scaling_factor": 2,
                    "prompt": prompt,
                },
                base=base,
                bearer=bearer,
            )
        except MediaProviderError:
            return None
        job_id = data.get("job_id")
        if not job_id:
            return None
        job = self._poll_job(str(job_id), base, bearer)
        if str(job.get("status") or "") != "completed":
            return None
        result = job.get("result") or {}
        urls = result.get("urls") or []
        for url in urls:
            if isinstance(url, str) and url.strip():
                return url.strip()
        url = result.get("url")
        return url.strip() if isinstance(url, str) and url.strip() else None

    def _parse_ref(self, ref: ProviderJobRef) -> tuple:
        """Return (job_id, base, bearer). Legacy refs are plain job-id strings
        from pre-managed builds — those were all direct-API jobs."""
        try:
            data = json.loads(ref.ref)
        except (TypeError, ValueError):
            data = None
        if isinstance(data, dict) and data.get("id"):
            base, bearer = self._route_for_via(str(data.get("via") or "direct"))
            return str(data["id"]), base, bearer
        base, bearer = self._route_for_via("direct")
        return str(ref.ref), base, bearer

    def status(self, ref: ProviderJobRef) -> JobStatus:
        job_id, base, bearer = self._parse_ref(ref)
        data = self._request("GET", f"/jobs/{job_id}", base=base, bearer=bearer)
        state = str(data.get("status") or "")
        if state == "completed":
            return JobStatus(state="done")
        if state == "failed":
            error = data.get("error") or {}
            code = error.get("code", "unknown") if isinstance(error, dict) else str(error)
            return JobStatus(state="failed", error=f"Krea job failed ({code})")
        if state in ("pending", "queued"):
            return JobStatus(state="queued")
        return JobStatus(state="running")

    def result(self, ref: ProviderJobRef) -> List[str]:
        job_id, base, bearer = self._parse_ref(ref)
        data = self._request("GET", f"/jobs/{job_id}", base=base, bearer=bearer)
        result = data.get("result") or {}
        urls = [u for u in (result.get("urls") or []) if isinstance(u, str)]
        meta = None
        try:
            parsed = json.loads(ref.ref)
            meta = parsed if isinstance(parsed, dict) else None
        except (TypeError, ValueError):
            meta = None
        if meta and meta.get("enhance") and urls:
            prompt = str(meta.get("prompt") or "")
            enhanced = []
            for url in urls:
                upgraded = self._enhance_url(url, prompt, base, bearer)
                enhanced.append(upgraded or url)
            return enhanced
        return urls

    def cancel(self, ref: ProviderJobRef) -> bool:
        try:
            job_id, base, bearer = self._parse_ref(ref)
            self._request("DELETE", f"/jobs/{job_id}", base=base, bearer=bearer)
            return True
        except MediaProviderError:
            return False


def build_providers() -> Dict[str, Any]:
    return {adapter.name: adapter for adapter in (FalAdapter(), KreaAdapter())}
