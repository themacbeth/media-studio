# Media Studio for Hermes Desktop

A generative media workspace for Hermes Desktop: a Krea-style bottom composer,
a durable job queue, and an in-app library for image and video generation,
billed through your Nous subscription (managed fal + Krea gateways).
Direct `FAL_KEY` / `KREA_API_KEY` also work for the models Nous doesn't route.

## Surfaces

- `dashboard/` - FastAPI routes under `/api/plugins/media-studio` (queue, jobs
  persisted to `media_studio.db`, model catalogs, submit/cancel through
  adapters that resolve the managed gateway or a direct vendor key)
- `desktop/plugin.js` - the renderer plugin (create panel, queue, library)
- `plugin.yaml` - manifest so `hermes plugins enable media-studio` resolves
- `docs/HANDOFF-references-keyframes.md` - internals note

## Capabilities

Verifiably live on the managed route (submit -> immediate cancel billing
probes, each row's note carries the verification date):

- Image: Krea 3 (edit semantics, thinking fast/high, 1K/2K) and the Krea 2
  family (per-reference strength sliders, color/motion/style sliders),
  GPT Image 2.5 + 2.6 (Flare/Sunburst), Nano Banana 2/Pro, Seedream v5,
  Ideogram, Recraft, Kling Image, Muse, Grok, MAI, FLUX, Z-Image, Qwen.
- Video: Seedance (1.5 -> 2.5), Kling (2.5 Turbo Pro, v3 Turbo/Pro/4K,
  4.5 Preview with end frames), Wan 3.0 + Prime, HappyWan + Prime,
  Happy Horse, Hailuo (02, 2.3, 2.3 Pro, H3 + style presets), Veo 3.1, Grok,
  Omni Flash i2v, Wan 2.2 5B, LTX 2.3, FLUX 3, Pixverse v6.
- Style references, start/end keyframes, negative prompts, count up to 8,
  audio toggles, cancel-on-gateway, reuse-settings.

## Install

Desktop -> Plugins -> Install -> `themacbeth/media-studio`, or
`hermes plugins install media-studio` (catalog entry on
`NousResearch/hermes-agent`). Backend queue API mounts at next backend start.
