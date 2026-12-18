# Handoff: Media Studio References / Keyframe input

Implement in **NousResearch/hermes-media-studio** (edit `desktop/src/*` + `dashboard/providers.py`, then `npm run build`). Do **not** hand-edit the built `plugin.js`.

A working local copy already lives on this machine:

- `~/AppData/Local/hermes/plugins/media-studio/dashboard/providers.py`
- `~/AppData/Local/hermes/plugins/media-studio/__init__.py`
- `~/AppData/Local/hermes/desktop-plugins/media-studio/plugin.js` (built artifact only)

## Product

Create panel gains a **References | Keyframe** control when the selected model supports either.

| Mode | UI | Submit params |
|---|---|---|
| **References** | Multi-image attach (drop / picker / library → Use as input). Cap = `model.max_references`. | `image_mode: "references"`, `image_urls: string[]` |
| **Keyframe** | Two slots: **Start frame** + **End frame**. End is disabled if the model has no keyframes. | `image_mode: "keyframe"`, `image_url`, optional `end_image_url` |

Hide a mode the catalog does not advertise. Models with only a single start image keep the old attach chip.

## Catalog contract (frontend reads these; payload fields stay private)

`supports.references` / `supports.keyframes` drive the toggle. Extra keys are ignored by the UI.

```python
# Image edit (Nano Banana family)
"supports": { ..., "image_url": True, "references": True }
"max_references": 8

# Video — first/last frame
"supports": { ..., "image_url": True, "keyframes": True }
"end_image_param": "end_image_url"          # or "last_frame_url"
"keyframe_start_param": "first_frame_url"   # Veo only; else image_param
"keyframe_endpoint": "fal-ai/veo3.1/first-last-frame-to-video"  # Veo only
"keyframe_requires_end": True               # Veo only

# Video — reference-to-video
"supports": { ..., "references": True, "keyframes": True }
"reference_endpoint": "bytedance/seedance-2.5/reference-to-video"
"reference_param": "image_urls"             # H3: "reference_image_urls"
"max_references": 9
```

### Flag the catalog rows

| Model | references | keyframes | notes |
|---|---|---|---|
| `fal-ai/nano-banana-pro`, `-2`, `google/nano-banana-2-lite` | yes, max 8 | no | edit endpoint already takes `image_urls[]` |
| `google/nano-banana-pro` (Krea) | yes, max 8 | no | `body["image_urls"]` |
| `veo3.1` | no | yes | dedicated first-last endpoint; **both frames required** |
| `seedance-2.5`, `seedance-2.0` | yes, max 9 | yes | i2v `end_image_url`; r2v `image_urls` |
| `seedance-2.0-mini` | no | yes | `end_image_url` on i2v |
| `kling-v3-4k` | no | yes | `start_image_url` + `end_image_url` |
| `minimax-h3` | yes, max 9 | yes | r2v param is `reference_image_urls` |
| `kling/kling-2.5` (Krea) | no | yes | `start_image` + `end_image` |

Fal OpenAPI (verified):

- Veo: `fal-ai/veo3.1/first-last-frame-to-video` → `first_frame_url`, `last_frame_url` (required)
- Seedance 2.0/2.5 i2v → `image_url` + optional `end_image_url`
- Seedance 2.0/2.5 r2v → `image_urls`
- Kling v3 4k i2v → `start_image_url` + optional `end_image_url`
- H3 i2v → `image_url` + optional `end_image_url`; r2v → `reference_image_urls` (max 9)

Managed gateway may still drop multi-ref; keep the UI anyway. Direct `FAL_KEY` is the path that honors r2v.

---

## 1. `dashboard/providers.py`

Add next to `normalize_image_input`:

```python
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
    out: List[str] = []
    seen = set()
    for item in items:
        if not item:
            continue
        normalized = normalize_image_input(str(item))
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        out.append(normalized)
    return out
```

### Image payload — collect refs, send the full array to edit

Replace the single `image_url = normalize_image_input(...)` block with:

```python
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
```

And the edit branch:

```python
if refs and style != "clarity":
    edit = model.get("edit_endpoint")
    if edit:
        # keep the existing NBP edit_requires_key fail-fast
        endpoint = edit
        payload["image_urls"] = refs
        payload.pop("image_size", None)
```

### Video payload — three routes

Replace `_video_payload` image routing with:

```python
refs = normalize_image_list(params.get("image_urls")) if supports.get("references") else []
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
if _image_required(model) and not image_url and not refs:
    raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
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
if using_refs and not using_keyframes:
    endpoint = model.get("reference_endpoint")
    if not endpoint:
        raise MediaProviderError(f"{model['display']} does not take reference images")
    payload[model.get("reference_param", "image_urls")] = refs
elif using_keyframes:
    endpoint = model.get("keyframe_endpoint") or model.get("image_endpoint")
    if not endpoint:
        raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
    start_key = model.get("keyframe_start_param") or model.get("image_param", "image_url")
    end_key = model.get("end_image_param", "end_image_url")
    if image_url:
        payload[start_key] = image_url
    payload[end_key] = end_image_url
else:
    endpoint = model["image_endpoint"] if image_url else model.get("text_endpoint")
    if not endpoint:
        raise MediaProviderError(f"{model['display']} needs a start image — pick one from the library")
    if image_url:
        payload[model.get("image_param", "image_url")] = image_url

aspect = str(params.get("aspect_ratio") or "").strip()
allowed = model.get("aspect_ratios") or []
image_locked = bool(image_url or using_keyframes) and not using_refs
if supports.get("aspect_ratio") and aspect and (not allowed or aspect in allowed):
    if not image_locked or model.get("i2v_aspect"):
        payload["aspect_ratio"] = aspect

size_param = model.get("size_param")
if size_param and not image_url and not using_refs and not using_keyframes:
    payload.pop("aspect_ratio", None)
    if aspect:
        payload[size_param] = _FAL_IMAGE_SIZE.get(aspect, "landscape_16_9")
# duration / resolution / audio / seed / negative_prompt unchanged after this
```

Keyframe mode with **only** a start frame still uses i2v (end omitted). Veo is the exception (`keyframe_requires_end`).

### Krea `submit`

Image: send `normalize_image_list(params["image_urls"])` (fallback to `image_url`) as `body["image_urls"]`.

Video: keep `start_image`; if `supports.keyframes`, also `end_image` from `end_image_url`.

---

## 2. Desktop source (`desktop/src`)

### `attach.ts`

```ts
export function modelAcceptsImage(model) {
  return model?.supports?.image_url === true
    || model?.supports?.keyframes === true
    || model?.supports?.references === true;
}
export function modelAcceptsReferences(model) {
  return model?.supports?.references === true;
}
export function modelAcceptsKeyframes(model) {
  return model?.supports?.keyframes === true;
}
export function maxReferences(model) {
  const n = Number(model?.max_references);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8;
}

export function droppedPaths(transfer: DataTransfer, getPathForFile?: (f: File) => string | null): string[] {
  const out: string[] = [];
  try {
    const internal = transfer.getData(HERMES_PATHS_MIME);
    if (internal) {
      for (const entry of JSON.parse(internal)) {
        if (entry?.path) out.push(entry.path);
      }
    }
  } catch { /* ignore */ }
  if (out.length) return out;
  if (transfer.files && getPathForFile) {
    for (let i = 0; i < transfer.files.length; i++) {
      const path = getPathForFile(transfer.files[i]);
      if (path) out.push(path);
    }
  }
  return out;
}
export function droppedPath(transfer, getPathForFile) {
  return droppedPaths(transfer, getPathForFile)[0] ?? null;
}
```

### `i18n.ts` (en; mirror in ja/zh/zh-hant)

```ts
startFrame: "Start frame",
endFrame: "End frame",
clearStartFrame: "Clear start frame",
clearEndFrame: "Clear end frame",
references: "References",
keyframe: "Keyframe",
addReference: "Add reference",
removeReference: "Remove reference",
referencesMax: (n: number) => `Up to ${n} reference images`,
attachReferences: "Attach reference images (or drag them here)",
endFrameUnsupported: "This model does not take an end frame",
dropStartFrame: "Drop a start frame",
dropEndFrame: "Drop an end frame",
```

### `job-params.ts`

Also emit `end_image_url` as `endFrame` and `image_urls.length` as `references`. Lightbox `paramLabel` needs those keys.

### `page.tsx` — Create panel

Lift state next to `startImage`:

```ts
const [endImage, setEndImage] = useState("");
const [references, setReferences] = useState<string[]>([]);
const [imageMode, setImageMode] = useState<"references" | "keyframe">("keyframe");
```

On model change: if current mode is unsupported, snap to the other (`references` ↔ `keyframe`).

Submit:

```ts
if (showModeToggle) params.image_mode = imageMode;
if (imageMode === "references" && acceptsReferences && references.length) {
  params.image_urls = references;
} else {
  if ((supports.image_url || acceptsKeyframes) && startImage) params.image_url = startImage;
  if (acceptsKeyframes && endImage) params.end_image_url = endImage;
}
```

`showModeToggle = acceptsReferences || acceptsKeyframes`. SegmentedControl options are only the modes the model supports.

**References row:** thumbs + remove + “Add reference” (`<input type="file" multiple accept=".png,.jpg,.jpeg,.webp,.gif">`).

**Keyframe row:** 2-column dashed slots (start / end). Drop or click. End slot `disabled` when `!acceptsKeyframes`.

Library **Use as input**: if mode is references, append (cap); else fill start, then end, then replace start. Skip non-images.

Prompt dropzone: references mode → `takeReferencePaths(droppedPaths(...))`; else start frame.

Keep the old single start-image chip only when `!showModeToggle`.

---

## 3. Agent tool (`__init__.py`)

Add to `_PROVENANCE_ARG_KEYS`: `end_image_url`, `image_urls`.

Add schema + copy-through:

```python
"end_image_url": {"type": "string", "description": "End frame for models that support keyframes."},
"image_urls": {"type": "array", "items": {"type": "string"}, "description": "Reference images for models that support reference-to-video or multi-image edit."},
"image_mode": {"type": "string", "enum": ["references", "keyframe"]},
```

```python
for key in ("aspect_ratio", "resolution", "negative_prompt", "image_url", "end_image_url", "image_mode"):
    ...
refs = args.get("image_urls")
if isinstance(refs, list):
    cleaned = [str(item).strip() for item in refs if str(item).strip()]
    if cleaned:
        params["image_urls"] = cleaned
```

---

## Tests (payload routing)

HTTP URLs skip disk. Assert:

| model | params | endpoint | body keys |
|---|---|---|---|
| seedance-2.5 | start+end, `image_mode=keyframe` | `.../image-to-video` | `image_url`, `end_image_url` |
| seedance-2.5 | `image_urls=[a,b]`, `image_mode=references` | `.../reference-to-video` | `image_urls` |
| veo3.1 | start+end | `fal-ai/veo3.1/first-last-frame-to-video` | `first_frame_url`, `last_frame_url` |
| kling-v3-4k | start+end | kling i2v | `start_image_url`, `end_image_url` |
| minimax-h3 | refs | `minimax/h3/reference-to-video` | `reference_image_urls` |
| fal-ai/nano-banana-2 | `image_urls=[a,b]` | `.../edit` | `image_urls` |
| veo3.1 | prompt only | `fal-ai/veo3.1` | no image keys |

---

## 4. Duration slider

Replace the duration `SegmentedControl` with a range input. Max is per model.

Catalog: set `duration_min` / `duration_max` for contiguous APIs. Keep `durations` **only** for sparse enums (Veo `4/6/8`, Krea Kling `5/10`). Do **not** store `[min, max]` as `durations` — clamp would snap to the endpoints.

Ranges (fal):

| model | min | max |
|---|---|---|
| veo3.1 | 4 | 8 (snap 4/6/8) |
| flux-3-video | 5 | 20 |
| seedance-2.5 | 4 | 30 |
| seedance-2.0 / mini | 4 | 15 |
| kling-v3-4k | 3 | 15 |
| pixverse-v6 | 5 | 15 |
| happy-horse | 5 | 14 |
| minimax-h3 | 5 | 15 |

Helpers: `_duration_bounds`, `_clamp_duration` in `providers.py`. Payload must clamp before formatting (`4s` / `"8"` / int).

UI: native `<input type="range">` with min/max labels and live `Ns` value. Same accent as the library thumb slider (`accentColor: var(--dt-primary)`). On model change, clamp the current value into the new range — do not reset to min.

## 5. Persist create draft + Clear

`localStorage` key `hermes.plugin.media-studio.draft`. Restore on mount so leaving Media Studio / opening a new chat / coming back keeps prompt, model, params, start/end/refs, and image mode.

Save on change (CreatePanel fields + page image fields). Thumb size already has its own key.

**Clear** button (ghost, left of Generate): empties prompt, negative prompt, start frame, end frame, and references. Leaves provider/model/duration/aspect.

---

## Ship

1. Implement in source, `npm run typecheck && npm run build`.
2. Copy `dist/desktop/plugin.js` → `$HERMES_HOME/desktop-plugins/media-studio/`.
3. Copy `dashboard/*.py` + `__init__.py` into `$HERMES_HOME/plugins/media-studio/`.
4. UI: Ctrl+K → Reload desktop plugins. API: quit + relaunch Desktop.

Theme: `var(--ui-*)` only. No hardcoded colors.
