// hermes-media-studio — built artifact; edit desktop/src/*, not this file.

// desktop/src/plugin.tsx
import {
  Codicon as Codicon2,
  COMPOSER_AREAS,
  host as host2,
  KEYBINDS_AREA,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  STATUSBAR_AREAS,
  Tip as Tip2,
  useQuery as useQuery2
} from "@hermes/plugin-sdk";

// desktop/src/api.ts
import { queryClient } from "@hermes/plugin-sdk";
var rest = null;
var terminalListeners = /* @__PURE__ */ new Set();
function onJobTerminal(listener) {
  terminalListeners.add(listener);
  return () => terminalListeners.delete(listener);
}
var PROVIDERS_KEY = ["media-studio", "providers"];
var JOBS_KEY = ["media-studio", "jobs"];
var TERMINAL_STATES = ["done", "failed", "cancelled", "expired"];
function isTerminal(state) {
  return TERMINAL_STATES.includes(state);
}
function canAttachToComposer(hostLike) {
  return typeof hostLike?.attachFileToComposer === "function";
}
function bindApi(r, socket) {
  rest = r;
  const close = socket("/events", (data) => {
    const events = data?.events;
    if (!events?.length) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
    for (const event of events) {
      const state = event.payload?.state;
      if (event.job_id && (state === "done" || state === "failed")) {
        for (const listener of terminalListeners) {
          listener(event.job_id, state);
        }
      }
    }
  });
  return () => {
    close();
    rest = null;
  };
}
function call(path, opts) {
  return rest ? rest(path, opts) : Promise.reject(new Error("media-studio api not ready"));
}
function fetchProviders() {
  return call("/providers");
}
function setProviderKey(provider, key) {
  return call(`/providers/${encodeURIComponent(provider)}/key`, { body: { key }, method: "PUT" });
}
function clearProviderKey(provider) {
  return call(`/providers/${encodeURIComponent(provider)}/key`, { method: "DELETE" });
}
function fetchJobs() {
  return call("/jobs?limit=400");
}
function fetchJob(id) {
  return call(`/jobs/${encodeURIComponent(id)}`);
}
async function latestResult(modality) {
  const { jobs } = await fetchJobs();
  return jobs.filter((job) => job.state === "done" && job.result_paths.length > 0).filter((job) => !modality || job.modality === modality).sort((a, b) => b.created_at - a.created_at)[0] ?? null;
}
function submitJob(body) {
  return call("/jobs", { body, method: "POST" });
}
function cancelJob(id) {
  return call(`/jobs/${id}/cancel`, { method: "POST" });
}
function deleteJob(id) {
  return call(`/jobs/${id}`, { method: "DELETE" });
}
function invalidateJobs() {
  void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
}
var dataUrlCache = /* @__PURE__ */ new Map();
function mediaDataUrl(path) {
  const bridge = window.hermesDesktop;
  if (!bridge?.readFileDataUrl) {
    return Promise.reject(new Error("desktop bridge unavailable"));
  }
  let cached = dataUrlCache.get(path);
  if (!cached) {
    cached = bridge.readFileDataUrl(path).then((result) => {
      if (typeof result !== "string" || !result.startsWith("data:")) {
        const message = result && typeof result === "object" && result.message ? result.message : "File is not on disk";
        throw new Error(message);
      }
      return result;
    }).catch((error) => {
      dataUrlCache.delete(path);
      throw error;
    });
    dataUrlCache.set(path, cached);
  }
  return cached;
}
function mediaVideoUrl(path) {
  return `hermes-media://stream/${encodeURIComponent(path)}`;
}

// desktop/src/i18n.ts
import { usePluginI18n } from "@hermes/plugin-sdk";
import { useMemo } from "react";
var en = {
  nav: "Media",
  title: "Media Studio",
  create: "Create",
  queue: "Queue",
  library: "Library",
  prompt: "Prompt",
  promptPlaceholder: "Describe what to generate\u2026",
  negativePrompt: "Negative prompt",
  provider: "Provider",
  model: "Model",
  aspectRatio: "Aspect ratio",
  resolution: "Resolution",
  duration: "Duration",
  seconds: (n) => `${n}s`,
  seed: "Seed",
  seedPlaceholder: "Random",
  audio: "Audio",
  enhance: "Enhance",
  creativity: "Creativity",
  lighting: "Lighting",
  lightingNone: "None",
  thinking: "Thinking",
  presetFastDraft: "Fast draft",
  settingsToggle: "Settings",
  presetStyleTransfer: "Style transfer",
  presetKrea3: "Krea 3",
  presetHighThinking: "High thinking",
  presetHighQuality: "High quality",
  presetStylePreset: "Style preset",
  viewAllModels: "All models",
  intensity: "Intensity",
  complexity: "Complexity",
  movement: "Movement",
  startImage: "Start image",
  startFrame: "Start frame",
  endFrame: "End frame",
  clearStartImage: "Clear start image",
  clearStartFrame: "Clear start frame",
  clearEndFrame: "Clear end frame",
  references: "References",
  keyframe: "Keyframe",
  addReference: "Add reference",
  removeReference: "Remove reference",
  referenceStrength: "Style strength",
  imageTag: (n) => `@Image${n}`,
  referencesMax: (n) => `Up to ${n} reference images`,
  generate: "Generate",
  generating: "Generating…",
  clear: "Clear",
  image: "Image",
  video: "Video",
  all: "All",
  cancel: "Cancel",
  retry: "Retry",
  remove: "Remove",
  sendToChat: "Send to chat",
  useAsInput: "Use as input",
  revealFile: "Reveal in Finder",
  copyPath: "Copy path",
  copiedPath: "Path copied",
  stateQueued: "Queued",
  stateRunning: "Running",
  stateDone: "Done",
  stateFailed: "Failed",
  stateCancelled: "Cancelled",
  stateExpired: "Expired",
  emptyQueue: "Nothing generating right now.",
  emptyLibrary: "No media yet.",
  emptyLibraryHint: 'Generate something above \u2014 try "a matte ceramic sphere on concrete, soft studio light".',
  noProviders: "No providers are configured.",
  notConfigured: "Not configured",
  agentSource: "Agent",
  jobCount: (n) => n === 1 ? "1 job" : `${n} jobs`,
  errorSubmit: "Generation failed to submit",
  paletteOpen: "Media Studio: Open",
  paletteAttachLatest: "Media Studio: Attach latest generation to chat",
  attachMenuLatest: "Latest generation",
  attachLatestEmpty: "No finished generation yet.",
  notifDone: "Generation complete",
  notifFailed: "Generation failed",
  notifView: "View",
  count: "Generations",
  countCustom: "Custom",
  parameters: "Parameters",
  copyPrompt: "Copy prompt",
  copiedPrompt: "Prompt copied",
  lightboxPrev: "Previous (←)",
  lightboxNext: "Next (→)",
  lightboxClose: "Close (Esc)",
  originalMissing: "Full-size file was moved or deleted \u2014 showing thumbnail",
  reuseParameters: "Reuse parameters",
  moreLikeThis: "More like this (4 variations)",
  openOriginChat: "Open originating chat",
  attachImage: "Attach start image (or drag one here)",
  attachReferences: "Attach reference images (or drag them here)",
  attachUnsupported: "This model does not take an input image",
  endFrameUnsupported: "This model does not take an end frame",
  dropStartFrame: "Drop a start frame",
  dropEndFrame: "Drop an end frame",
  attachNotSupported: (model) => `${model || "This model"} does not take an input image`,
  attachBadType: (name) => `${name}: not a supported image (png, jpg, webp, gif)`,
  thumbSize: "Thumbnail size",
  keyLabel: "API key",
  keyPlaceholder: "Paste API key\u2026",
  keySave: "Save key",
  keySaved: "Key saved \u2014 provider is live",
  keyRemove: "Remove key",
  keyGetAt: (host3) => `Create one at ${host3}`
};
var ja = {
  nav: "\u30E1\u30C7\u30A3\u30A2",
  title: "\u30E1\u30C7\u30A3\u30A2\u30B9\u30BF\u30B8\u30AA",
  create: "\u4F5C\u6210",
  queue: "\u30AD\u30E5\u30FC",
  library: "\u30E9\u30A4\u30D6\u30E9\u30EA",
  prompt: "\u30D7\u30ED\u30F3\u30D7\u30C8",
  promptPlaceholder: "\u751F\u6210\u3059\u308B\u5185\u5BB9\u3092\u8A18\u8FF0\u2026",
  negativePrompt: "\u30CD\u30AC\u30C6\u30A3\u30D6\u30D7\u30ED\u30F3\u30D7\u30C8",
  provider: "\u30D7\u30ED\u30D0\u30A4\u30C0\u30FC",
  model: "\u30E2\u30C7\u30EB",
  aspectRatio: "\u30A2\u30B9\u30DA\u30AF\u30C8\u6BD4",
  resolution: "\u89E3\u50CF\u5EA6",
  duration: "\u9577\u3055",
  seconds: (n) => `${n}\u79D2`,
  seed: "\u30B7\u30FC\u30C9",
  seedPlaceholder: "\u30E9\u30F3\u30C0\u30E0",
  audio: "\u97F3\u58F0",
  startImage: "\u958B\u59CB\u753B\u50CF",
  clearStartImage: "\u958B\u59CB\u753B\u50CF\u3092\u30AF\u30EA\u30A2",
  generate: "\u751F\u6210",
  generating: "\u751F\u6210\u4E2D\u2026",
  image: "\u753B\u50CF",
  video: "\u52D5\u753B",
  all: "\u3059\u3079\u3066",
  cancel: "\u30AD\u30E3\u30F3\u30BB\u30EB",
  retry: "\u518D\u8A66\u884C",
  remove: "\u524A\u9664",
  sendToChat: "\u30C1\u30E3\u30C3\u30C8\u306B\u9001\u308B",
  useAsInput: "\u5165\u529B\u3068\u3057\u3066\u4F7F\u7528",
  revealFile: "Finder\u3067\u8868\u793A",
  copyPath: "\u30D1\u30B9\u3092\u30B3\u30D4\u30FC",
  copiedPath: "\u30D1\u30B9\u3092\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F",
  stateQueued: "\u5F85\u6A5F\u4E2D",
  stateRunning: "\u5B9F\u884C\u4E2D",
  stateDone: "\u5B8C\u4E86",
  stateFailed: "\u5931\u6557",
  stateCancelled: "\u30AD\u30E3\u30F3\u30BB\u30EB\u6E08\u307F",
  stateExpired: "\u671F\u9650\u5207\u308C",
  emptyQueue: "\u73FE\u5728\u751F\u6210\u4E2D\u306E\u3082\u306E\u306F\u3042\u308A\u307E\u305B\u3093\u3002",
  emptyLibrary: "\u30E1\u30C7\u30A3\u30A2\u306F\u307E\u3060\u3042\u308A\u307E\u305B\u3093\u3002",
  emptyLibraryHint: "\u4E0A\u3067\u751F\u6210\u3057\u3066\u307F\u3066\u304F\u3060\u3055\u3044\u3002\u4F8B:\u300C\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u306E\u4E0A\u306E\u30DE\u30C3\u30C8\u306A\u30BB\u30E9\u30DF\u30C3\u30AF\u7403\u3001\u67D4\u3089\u304B\u3044\u30B9\u30BF\u30B8\u30AA\u7167\u660E\u300D",
  noProviders: "\u30D7\u30ED\u30D0\u30A4\u30C0\u30FC\u304C\u8A2D\u5B9A\u3055\u308C\u3066\u3044\u307E\u305B\u3093\u3002",
  notConfigured: "\u672A\u8A2D\u5B9A",
  agentSource: "\u30A8\u30FC\u30B8\u30A7\u30F3\u30C8",
  jobCount: (n) => `${n}\u4EF6\u306E\u30B8\u30E7\u30D6`,
  errorSubmit: "\u751F\u6210\u306E\u9001\u4FE1\u306B\u5931\u6557\u3057\u307E\u3057\u305F",
  paletteOpen: "\u30E1\u30C7\u30A3\u30A2\u30B9\u30BF\u30B8\u30AA: \u958B\u304F",
  paletteAttachLatest: "\u30E1\u30C7\u30A3\u30A2\u30B9\u30BF\u30B8\u30AA: \u6700\u65B0\u306E\u751F\u6210\u3092\u30C1\u30E3\u30C3\u30C8\u306B\u6DFB\u4ED8",
  attachMenuLatest: "\u6700\u65B0\u306E\u751F\u6210",
  attachLatestEmpty: "\u5B8C\u4E86\u3057\u305F\u751F\u6210\u306F\u307E\u3060\u3042\u308A\u307E\u305B\u3093\u3002",
  notifDone: "\u751F\u6210\u304C\u5B8C\u4E86\u3057\u307E\u3057\u305F",
  notifFailed: "\u751F\u6210\u306B\u5931\u6557\u3057\u307E\u3057\u305F",
  notifView: "\u8868\u793A",
  count: "\u751F\u6210\u6570",
  countCustom: "\u30AB\u30B9\u30BF\u30E0",
  parameters: "\u30D1\u30E9\u30E1\u30FC\u30BF",
  copyPrompt: "\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u30B3\u30D4\u30FC",
  copiedPrompt: "\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F",
  lightboxPrev: "\u524D\u3078 (\u2190)",
  lightboxNext: "\u6B21\u3078 (\u2192)",
  moreLikeThis: "\u4F3C\u305F\u753B\u50CF\u3092\u751F\u6210 (4\u679A)",
  openOriginChat: "\u5143\u306E\u30C1\u30E3\u30C3\u30C8\u3092\u958B\u304F",
  attachImage: "\u958B\u59CB\u753B\u50CF\u3092\u6DFB\u4ED8\uFF08\u3053\u3053\u306B\u30C9\u30E9\u30C3\u30B0\u3082\u53EF\uFF09",
  attachUnsupported: "\u3053\u306E\u30E2\u30C7\u30EB\u306F\u5165\u529B\u753B\u50CF\u306B\u5BFE\u5FDC\u3057\u3066\u3044\u307E\u305B\u3093",
  attachNotSupported: (model) => `${model || "\u3053\u306E\u30E2\u30C7\u30EB"}\u306F\u5165\u529B\u753B\u50CF\u306B\u5BFE\u5FDC\u3057\u3066\u3044\u307E\u305B\u3093`,
  attachBadType: (name) => `${name}: \u5BFE\u5FDC\u3057\u3066\u3044\u306A\u3044\u753B\u50CF\u5F62\u5F0F\u3067\u3059 (png, jpg, webp, gif)`,
  thumbSize: "\u30B5\u30E0\u30CD\u30A4\u30EB\u30B5\u30A4\u30BA",
  keyLabel: "API\u30AD\u30FC",
  keyPlaceholder: "API\u30AD\u30FC\u3092\u8CBC\u308A\u4ED8\u3051\u2026",
  keySave: "\u30AD\u30FC\u3092\u4FDD\u5B58",
  keySaved: "\u30AD\u30FC\u3092\u4FDD\u5B58\u3057\u307E\u3057\u305F \u2014 \u30D7\u30ED\u30D0\u30A4\u30C0\u30FC\u304C\u5229\u7528\u53EF\u80FD\u306B\u306A\u308A\u307E\u3057\u305F",
  keyRemove: "\u30AD\u30FC\u3092\u524A\u9664",
  keyGetAt: (host3) => `${host3} \u3067\u4F5C\u6210\u3067\u304D\u307E\u3059`
};
var zh = {
  nav: "\u5A92\u4F53",
  title: "\u5A92\u4F53\u5DE5\u4F5C\u5BA4",
  create: "\u521B\u5EFA",
  queue: "\u961F\u5217",
  library: "\u5A92\u4F53\u5E93",
  prompt: "\u63D0\u793A\u8BCD",
  promptPlaceholder: "\u63CF\u8FF0\u8981\u751F\u6210\u7684\u5185\u5BB9\u2026",
  negativePrompt: "\u8D1F\u9762\u63D0\u793A\u8BCD",
  provider: "\u63D0\u4F9B\u5546",
  model: "\u6A21\u578B",
  aspectRatio: "\u5BBD\u9AD8\u6BD4",
  resolution: "\u5206\u8FA8\u7387",
  duration: "\u65F6\u957F",
  seconds: (n) => `${n}\u79D2`,
  seed: "\u79CD\u5B50",
  seedPlaceholder: "\u968F\u673A",
  audio: "\u97F3\u9891",
  startImage: "\u8D77\u59CB\u56FE\u50CF",
  clearStartImage: "\u6E05\u9664\u8D77\u59CB\u56FE\u50CF",
  generate: "\u751F\u6210",
  generating: "\u751F\u6210\u4E2D\u2026",
  image: "\u56FE\u50CF",
  video: "\u89C6\u9891",
  all: "\u5168\u90E8",
  cancel: "\u53D6\u6D88",
  retry: "\u91CD\u8BD5",
  remove: "\u5220\u9664",
  sendToChat: "\u53D1\u9001\u5230\u804A\u5929",
  useAsInput: "\u7528\u4F5C\u8F93\u5165",
  revealFile: "\u5728 Finder \u4E2D\u663E\u793A",
  copyPath: "\u590D\u5236\u8DEF\u5F84",
  copiedPath: "\u5DF2\u590D\u5236\u8DEF\u5F84",
  stateQueued: "\u6392\u961F\u4E2D",
  stateRunning: "\u8FD0\u884C\u4E2D",
  stateDone: "\u5B8C\u6210",
  stateFailed: "\u5931\u8D25",
  stateCancelled: "\u5DF2\u53D6\u6D88",
  stateExpired: "\u5DF2\u8FC7\u671F",
  emptyQueue: "\u5F53\u524D\u6CA1\u6709\u6B63\u5728\u751F\u6210\u7684\u4EFB\u52A1\u3002",
  emptyLibrary: "\u8FD8\u6CA1\u6709\u5A92\u4F53\u3002",
  emptyLibraryHint: '\u5728\u4E0A\u65B9\u751F\u6210\u4E00\u4E9B\u5185\u5BB9\u3002\u4F8B\u5982:"\u6DF7\u51DD\u571F\u4E0A\u7684\u54D1\u5149\u9676\u74F7\u7403,\u67D4\u548C\u7684\u6444\u5F71\u68DA\u5149\u7EBF"',
  noProviders: "\u672A\u914D\u7F6E\u4EFB\u4F55\u63D0\u4F9B\u5546\u3002",
  notConfigured: "\u672A\u914D\u7F6E",
  agentSource: "\u667A\u80FD\u4F53",
  jobCount: (n) => `${n} \u4E2A\u4EFB\u52A1`,
  errorSubmit: "\u751F\u6210\u63D0\u4EA4\u5931\u8D25",
  paletteOpen: "\u5A92\u4F53\u5DE5\u4F5C\u5BA4: \u6253\u5F00",
  paletteAttachLatest: "\u5A92\u4F53\u5DE5\u4F5C\u5BA4: \u5C06\u6700\u65B0\u751F\u6210\u9644\u52A0\u5230\u804A\u5929",
  attachMenuLatest: "\u6700\u65B0\u751F\u6210",
  attachLatestEmpty: "\u8FD8\u6CA1\u6709\u5B8C\u6210\u7684\u751F\u6210\u3002",
  notifDone: "\u751F\u6210\u5B8C\u6210",
  notifFailed: "\u751F\u6210\u5931\u8D25",
  notifView: "\u67E5\u770B",
  count: "\u751F\u6210\u6570\u91CF",
  countCustom: "\u81EA\u5B9A\u4E49",
  parameters: "\u53C2\u6570",
  copyPrompt: "\u590D\u5236\u63D0\u793A\u8BCD",
  copiedPrompt: "\u5DF2\u590D\u5236\u63D0\u793A\u8BCD",
  lightboxPrev: "\u4E0A\u4E00\u4E2A (\u2190)",
  lightboxNext: "\u4E0B\u4E00\u4E2A (\u2192)",
  moreLikeThis: "\u751F\u6210\u76F8\u4F3C\u56FE (4\u5F20)",
  openOriginChat: "\u6253\u5F00\u6765\u6E90\u5BF9\u8BDD",
  attachImage: "\u6DFB\u52A0\u8D77\u59CB\u56FE\uFF08\u4E5F\u53EF\u62D6\u62FD\u5230\u6B64\u5904\uFF09",
  attachUnsupported: "\u8BE5\u6A21\u578B\u4E0D\u652F\u6301\u8F93\u5165\u56FE\u50CF",
  attachNotSupported: (model) => `${model || "\u8BE5\u6A21\u578B"}\u4E0D\u652F\u6301\u8F93\u5165\u56FE\u50CF`,
  attachBadType: (name) => `${name}\uFF1A\u4E0D\u652F\u6301\u7684\u56FE\u50CF\u683C\u5F0F (png, jpg, webp, gif)`,
  thumbSize: "\u7F29\u7565\u56FE\u5927\u5C0F",
  keyLabel: "API \u5BC6\u94A5",
  keyPlaceholder: "\u7C98\u8D34 API \u5BC6\u94A5\u2026",
  keySave: "\u4FDD\u5B58\u5BC6\u94A5",
  keySaved: "\u5BC6\u94A5\u5DF2\u4FDD\u5B58 \u2014 \u63D0\u4F9B\u5546\u5DF2\u53EF\u7528",
  keyRemove: "\u5220\u9664\u5BC6\u94A5",
  keyGetAt: (host3) => `\u5728 ${host3} \u521B\u5EFA`
};
var zhHant = {
  nav: "\u5A92\u9AD4",
  title: "\u5A92\u9AD4\u5DE5\u4F5C\u5BA4",
  create: "\u5EFA\u7ACB",
  queue: "\u4F47\u5217",
  library: "\u5A92\u9AD4\u5EAB",
  prompt: "\u63D0\u793A\u8A5E",
  promptPlaceholder: "\u63CF\u8FF0\u8981\u751F\u6210\u7684\u5167\u5BB9\u2026",
  negativePrompt: "\u8CA0\u9762\u63D0\u793A\u8A5E",
  provider: "\u4F9B\u61C9\u5546",
  model: "\u6A21\u578B",
  aspectRatio: "\u5BEC\u9AD8\u6BD4",
  resolution: "\u89E3\u6790\u5EA6",
  duration: "\u6642\u9577",
  seconds: (n) => `${n}\u79D2`,
  seed: "\u7A2E\u5B50",
  seedPlaceholder: "\u96A8\u6A5F",
  audio: "\u97F3\u8A0A",
  startImage: "\u8D77\u59CB\u5F71\u50CF",
  clearStartImage: "\u6E05\u9664\u8D77\u59CB\u5F71\u50CF",
  generate: "\u751F\u6210",
  generating: "\u751F\u6210\u4E2D\u2026",
  image: "\u5F71\u50CF",
  video: "\u5F71\u7247",
  all: "\u5168\u90E8",
  cancel: "\u53D6\u6D88",
  retry: "\u91CD\u8A66",
  remove: "\u522A\u9664",
  sendToChat: "\u50B3\u9001\u5230\u804A\u5929",
  useAsInput: "\u7528\u4F5C\u8F38\u5165",
  revealFile: "\u5728 Finder \u4E2D\u986F\u793A",
  copyPath: "\u8907\u88FD\u8DEF\u5F91",
  copiedPath: "\u5DF2\u8907\u88FD\u8DEF\u5F91",
  stateQueued: "\u6392\u968A\u4E2D",
  stateRunning: "\u57F7\u884C\u4E2D",
  stateDone: "\u5B8C\u6210",
  stateFailed: "\u5931\u6557",
  stateCancelled: "\u5DF2\u53D6\u6D88",
  stateExpired: "\u5DF2\u904E\u671F",
  emptyQueue: "\u76EE\u524D\u6C92\u6709\u6B63\u5728\u751F\u6210\u7684\u4EFB\u52D9\u3002",
  emptyLibrary: "\u9084\u6C92\u6709\u5A92\u9AD4\u3002",
  emptyLibraryHint: "\u5728\u4E0A\u65B9\u751F\u6210\u4E00\u4E9B\u5167\u5BB9\u3002\u4F8B\u5982:\u300C\u6DF7\u51DD\u571F\u4E0A\u7684\u9727\u9762\u9676\u74F7\u7403,\u67D4\u548C\u7684\u651D\u5F71\u68DA\u5149\u7DDA\u300D",
  noProviders: "\u672A\u8A2D\u5B9A\u4EFB\u4F55\u4F9B\u61C9\u5546\u3002",
  notConfigured: "\u672A\u8A2D\u5B9A",
  agentSource: "\u667A\u6167\u4EE3\u7406",
  jobCount: (n) => `${n} \u500B\u4EFB\u52D9`,
  errorSubmit: "\u751F\u6210\u63D0\u4EA4\u5931\u6557",
  paletteOpen: "\u5A92\u9AD4\u5DE5\u4F5C\u5BA4: \u958B\u555F",
  paletteAttachLatest: "\u5A92\u9AD4\u5DE5\u4F5C\u5BA4: \u5C07\u6700\u65B0\u751F\u6210\u9644\u52A0\u5230\u804A\u5929",
  attachMenuLatest: "\u6700\u65B0\u751F\u6210",
  attachLatestEmpty: "\u9084\u6C92\u6709\u5B8C\u6210\u7684\u751F\u6210\u3002",
  notifDone: "\u751F\u6210\u5B8C\u6210",
  notifFailed: "\u751F\u6210\u5931\u6557",
  notifView: "\u6AA2\u8996",
  count: "\u751F\u6210\u6578\u91CF",
  countCustom: "\u81EA\u8A02",
  parameters: "\u53C3\u6578",
  copyPrompt: "\u8907\u88FD\u63D0\u793A\u8A5E",
  copiedPrompt: "\u5DF2\u8907\u88FD\u63D0\u793A\u8A5E",
  lightboxPrev: "\u4E0A\u4E00\u500B (\u2190)",
  lightboxNext: "\u4E0B\u4E00\u500B (\u2192)",
  moreLikeThis: "\u751F\u6210\u76F8\u4F3C\u5716 (4\u5F35)",
  openOriginChat: "\u958B\u555F\u4F86\u6E90\u5C0D\u8A71",
  attachImage: "\u52A0\u5165\u8D77\u59CB\u5716\uFF08\u4E5F\u53EF\u62D6\u66F3\u5230\u6B64\u8655\uFF09",
  attachUnsupported: "\u6B64\u6A21\u578B\u4E0D\u652F\u63F4\u8F38\u5165\u5716\u50CF",
  attachNotSupported: (model) => `${model || "\u6B64\u6A21\u578B"}\u4E0D\u652F\u63F4\u8F38\u5165\u5716\u50CF`,
  attachBadType: (name) => `${name}\uFF1A\u4E0D\u652F\u63F4\u7684\u5716\u50CF\u683C\u5F0F (png, jpg, webp, gif)`,
  thumbSize: "\u7E2E\u5716\u5927\u5C0F",
  keyLabel: "API \u91D1\u9470",
  keyPlaceholder: "\u8CBC\u4E0A API \u91D1\u9470\u2026",
  keySave: "\u5132\u5B58\u91D1\u9470",
  keySaved: "\u91D1\u9470\u5DF2\u5132\u5B58 \u2014 \u4F9B\u61C9\u5546\u5DF2\u53EF\u7528",
  keyRemove: "\u522A\u9664\u91D1\u9470",
  keyGetAt: (host3) => `\u5728 ${host3} \u5EFA\u7ACB`
};
var STUDIO_LOCALES = { en, ja, zh, "zh-hant": zhHant };
function bind(t) {
  const messages = {};
  for (const key of Object.keys(en)) {
    const value = en[key];
    messages[key] = typeof value === "function" ? (...args) => t(key, ...args) : t(key);
  }
  return messages;
}
function useStudio() {
  const t = usePluginI18n("media-studio");
  return useMemo(() => bind(t), [t]);
}

// desktop/src/page.tsx
import {
  Button,
  cn,
  Codicon,
  EmptyState,
  GlyphSpinner,
  host,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  Tip,
  useMutation,
  useQuery,
  useQueryClient
} from "@hermes/plugin-sdk";
import { useCallback, useEffect, useMemo as useMemo2, useRef, useState } from "react";

// desktop/src/attach.ts
var IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "gif"];
var VIDEO_REF_EXTS = ["mp4", "webm", "mov"];
var AUDIO_REF_EXTS = ["mp3", "wav", "m4a", "aac", "ogg"];
var ACCEPT_ATTR = IMAGE_EXTS.map((ext) => `.${ext}`).join(",");
function pathExt(path) {
  return String(path).split("?")[0].split(".").pop()?.toLowerCase() ?? "";
}
function isVideoRefPath(path) {
  return VIDEO_REF_EXTS.includes(pathExt(path));
}
function isAudioRefPath(path) {
  return AUDIO_REF_EXTS.includes(pathExt(path));
}
function modelAcceptsVideoRefs(model) {
  return model?.supports?.video_references === true;
}
function modelAcceptsAudioRefs(model) {
  return model?.supports?.audio_references === true;
}
function isAcceptedRefPath(model, path) {
  if (isAcceptedImagePath(path)) {
    return true;
  }
  if (isVideoRefPath(path)) {
    return modelAcceptsVideoRefs(model);
  }
  if (isAudioRefPath(path)) {
    return modelAcceptsAudioRefs(model);
  }
  return false;
}
var HERMES_PATHS_MIME = "application/x-hermes-paths";
function isAcceptedImagePath(path) {
  const ext = path.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTS.includes(ext);
}
function modelAcceptsImage(model) {
  return model?.supports?.image_url === true || model?.supports?.keyframes === true || model?.supports?.references === true;
}
function modelAcceptsReferences(model) {
  return model?.supports?.references === true;
}
function modelAcceptsKeyframes(model) {
  return model?.supports?.keyframes === true;
}
function maxReferences(model) {
  const n = Number(model?.max_references);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8;
}
function defaultImageMode(model) {
  if (modelAcceptsKeyframes(model)) {
    return "keyframe";
  }
  if (modelAcceptsReferences(model)) {
    return "references";
  }
  return "keyframe";
}
function startImageIssue(model, path) {
  if (!modelAcceptsImage(model)) {
    return "model";
  }
  if (!isAcceptedImagePath(path)) {
    return "type";
  }
  return null;
}
function droppedPaths(transfer, getPathForFile) {
  const out = [];
  try {
    const internal = transfer.getData(HERMES_PATHS_MIME);
    if (internal) {
      const parsed = JSON.parse(internal);
      for (const entry of parsed) {
        if (entry && typeof entry.path === "string" && entry.path) {
          out.push(entry.path);
        }
      }
    }
  } catch {
  }
  if (out.length) {
    return out;
  }
  const files = transfer.files;
  if (files && files.length > 0 && getPathForFile) {
    for (let index = 0; index < files.length; index++) {
      const path = getPathForFile(files[index]);
      if (path) {
        out.push(path);
      }
    }
  }
  return out;
}
function droppedPath(transfer, getPathForFile) {
  return droppedPaths(transfer, getPathForFile)[0] ?? null;
}
var REF_INDEX_MIME = "application/x-hermes-ref-index";
function moveItem(list, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) {
    return list;
  }
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list;
  }
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
function cardDragPayload(path) {
  return [
    [HERMES_PATHS_MIME, JSON.stringify([{ path }])],
    ["text/plain", path]
  ];
}
var THUMB_MIN = 96;
var THUMB_MAX = 360;
var THUMB_DEFAULT = 176;
var THUMB_KEY = "hermes.plugin.media-studio.thumbSize";
function clampThumb(value) {
  if (!Number.isFinite(value)) {
    return THUMB_DEFAULT;
  }
  return Math.min(THUMB_MAX, Math.max(THUMB_MIN, Math.round(value)));
}
function loadThumbSize() {
  try {
    return clampThumb(Number(window.localStorage.getItem(THUMB_KEY) ?? THUMB_DEFAULT));
  } catch {
    return THUMB_DEFAULT;
  }
}
function saveThumbSize(value) {
  try {
    window.localStorage.setItem(THUMB_KEY, String(clampThumb(value)));
  } catch {
  }
}
var DRAFT_KEY = "hermes.plugin.media-studio.draft";
function loadDraft() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || "null");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function saveDraft(patch) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...loadDraft(), ...patch }));
  } catch {
  }
}
function durationBounds(model) {
  if (!model?.supports?.duration) {
    return null;
  }
  const allowed = (model.durations ?? []).map(Number).filter((n) => Number.isFinite(n));
  const min = Number.isFinite(Number(model.duration_min)) ? Number(model.duration_min) : allowed.length ? Math.min(...allowed) : null;
  const max = Number.isFinite(Number(model.duration_max)) ? Number(model.duration_max) : allowed.length ? Math.max(...allowed) : null;
  if (min == null || max == null) {
    return null;
  }
  let sparse = false;
  if (allowed.length) {
    const unique = [...new Set(allowed)];
    const dummyRange = unique.length <= 2 && unique.every((n) => n === min || n === max);
    const contiguous = Math.max(...unique) - Math.min(...unique) + 1 === unique.length;
    sparse = !dummyRange && !contiguous;
  }
  return { min, max, allowed: sparse ? allowed : null };
}
function clampDuration(value, bounds) {
  if (!bounds) {
    return value;
  }
  let n = Number(value);
  if (!Number.isFinite(n)) {
    n = bounds.min;
  }
  n = Math.min(bounds.max, Math.max(bounds.min, Math.round(n)));
  if (bounds.allowed?.length) {
    return bounds.allowed.reduce((best, d) => Math.abs(d - n) < Math.abs(best - n) ? d : best);
  }
  return n;
}

// desktop/src/job-params.ts
var MAX_NEGATIVE_PROMPT = 80;
function basename(value) {
  return value.split("/").pop() ?? value;
}
function jobParamEntries(job) {
  const params = job.params;
  const out = [];
  const aspect = params.aspect_ratio;
  if (typeof aspect === "string" && aspect) {
    out.push({ key: "aspectRatio", value: aspect });
  }
  const resolution = params.resolution;
  if (typeof resolution === "string" && resolution) {
    out.push({ key: "resolution", value: resolution });
  }
  const duration = params.duration;
  if (typeof duration === "number" && Number.isFinite(duration)) {
    out.push({ key: "duration", seconds: duration, value: `${duration}s` });
  }
  const seed = params.seed;
  if (typeof seed === "number" || typeof seed === "string" && seed !== "") {
    out.push({ key: "seed", value: String(seed) });
  }
  if (params.audio === false) {
    out.push({ key: "audio", value: "off" });
  }
  const negative = params.negative_prompt;
  if (typeof negative === "string" && negative.trim()) {
    const trimmed = negative.trim();
    out.push({
      key: "negativePrompt",
      value: trimmed.length > MAX_NEGATIVE_PROMPT ? `${trimmed.slice(0, MAX_NEGATIVE_PROMPT)}\u2026` : trimmed
    });
  }
  const image = params.image_url;
  if (typeof image === "string" && image) {
    out.push({ key: "startImage", value: image.startsWith("data:") ? "image" : basename(image) });
  }
  const endImage = params.end_image_url;
  if (typeof endImage === "string" && endImage) {
    out.push({ key: "endFrame", value: endImage.startsWith("data:") ? "image" : basename(endImage) });
  }
  const refs = params.image_urls;
  if (Array.isArray(refs) && refs.length) {
    out.push({ key: "references", value: String(refs.length) });
  }
  return out;
}
function jobPrompt(job) {
  const prompt = job.params.prompt;
  return typeof prompt === "string" ? prompt : "";
}
function clampCount(raw, max = 50) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }
  return Math.min(parsed, max);
}

// desktop/src/model-choices.ts
function visibleModels(models, filter) {
  if (filter === "all") {
    return models;
  }
  return models.filter((model) => model.modality === filter);
}
function reconcileSelection(providers, filter, current) {
  if (providers.length === 0) {
    return null;
  }
  const currentProvider = providers.find((p) => p.name === current.provider);
  const offered = currentProvider ? visibleModels(currentProvider.models, filter) : [];
  if (offered.some((model) => model.id === current.modelId)) {
    return null;
  }
  if (offered.length > 0) {
    return { modelId: offered[0].id, provider: current.provider };
  }
  const ranked = [...providers.filter((p) => p.available), ...providers.filter((p) => !p.available)];
  for (const candidate of ranked) {
    const models = visibleModels(candidate.models, filter);
    if (models.length > 0) {
      return { modelId: models[0].id, provider: candidate.name };
    }
  }
  return null;
}

// desktop/src/page.tsx
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
var ASPECT_DEFAULTS = ["1:1", "16:9", "9:16", "4:3", "3:4"];

// lighting presets (34 cinematic styles) — appended to the prompt on image jobs
var LIGHTING_PRESETS = [
  { id: "high-key", label: "High key", phrase: "high-key lighting, bright and evenly lit, minimal shadows, low contrast, clean airy exposure" },
  { id: "low-key", label: "Low key", phrase: "low-key lighting, mostly dark frame, deep shadows, high contrast, a single controlled pool of light" },
  { id: "rembrandt", label: "Rembrandt", phrase: "Rembrandt lighting, single key light 45 degrees to the side and above, shadow side broken by a small triangular patch of light, rich contrast" },
  { id: "butterfly", label: "Butterfly", phrase: "butterfly lighting, key light high and directly in front, symmetrical illumination, small soft shadows falling straight down beneath forms" },
  { id: "split", label: "Split light", phrase: "split lighting, key light at 90 degrees to the side, exactly one half of the subject lit and the other half in shadow" },
  { id: "loop", label: "Loop light", phrase: "loop lighting, key light slightly above and 30 degrees off-axis, short soft shadows falling diagonally down and away" },
  { id: "broad", label: "Broad light", phrase: "broad lighting, the camera-facing side of the subject lit, open and wide illumination" },
  { id: "short", label: "Short light", phrase: "short lighting, the side of the subject turned away from camera is lit, the near side falls into shadow, dramatic sculpted contrast" },
  { id: "chiaroscuro", label: "Chiaroscuro", phrase: "chiaroscuro lighting, painterly extreme contrast between light and dark, forms emerging from deep blackness" },
  { id: "silhouette", label: "Silhouette", phrase: "silhouette lighting, the subject fully backlit and underexposed to a dark shape against a bright background" },
  { id: "rim", label: "Rim light", phrase: "rim lighting, bright edge light tracing the outer contours of the subject, separated from a dark background" },
  { id: "hard", label: "Hard light", phrase: "hard lighting, small direct unsoftened source, crisp sharp-edged shadows, punchy contrast" },
  { id: "soft", label: "Soft light", phrase: "soft lighting, large diffused source, gentle gradual shadow falloff, smooth tonal transitions" },
  { id: "bounce", label: "Bounce light", phrase: "bounce lighting, light reflected off nearby surfaces, soft indirect wraparound fill" },
  { id: "top", label: "Top light", phrase: "top lighting, hard light from directly overhead, deep shadows pooled directly beneath every form" },
  { id: "under", label: "Underlight", phrase: "underlighting, light coming from below, shadows cast upward, eerie unsettling mood" },
  { id: "golden-hour", label: "Golden hour", phrase: "golden hour lighting, low warm sun, long soft shadows, glowing amber haze and backlit flare" },
  { id: "blue-hour", label: "Blue hour", phrase: "blue hour lighting, deep cool twilight ambience after sunset, soft even blue tones" },
  { id: "day-for-night", label: "Day for night", phrase: "day-for-night look, underexposed cool desaturated blue grade, hard sun reading as moonlight" },
  { id: "moonlight", label: "Moonlight", phrase: "moonlight, cold silvery-blue light from a single high source, dark night ambience, faint mist" },
  { id: "practical", label: "Practical light", phrase: "practical lighting, isolated warm tungsten-colored pools of glow, low ambient level, the rest of the scene falling off into darkness" },
  { id: "firelight", label: "Firelight", phrase: "firelight color temperature, warm orange-amber light raking low across surfaces, uneven flickering shadows, dark night surroundings" },
  { id: "dappled", label: "Dappled light", phrase: "dappled lighting, sunlight filtered through leaves, broken patches of light and shadow" },
  { id: "volumetric", label: "Volumetric light", phrase: "volumetric lighting, visible light shafts cutting through haze and atmosphere, god rays" },
  { id: "flat", label: "Flat light", phrase: "flat lighting, frontal shadowless even illumination, low contrast, minimal depth" },
  { id: "neon", label: "Neon light", phrase: "neon lighting, saturated electric magenta and cyan colored light, vivid colored spill across surfaces, dark surroundings" },
  { id: "teal-orange", label: "Teal and orange", phrase: "teal and orange lighting, cool teal shadows with warm orange highlights, blockbuster color grade" },
  { id: "mono-red", label: "Monochrome red", phrase: "monochrome red lighting, the entire scene bathed in deep red light, no other colors" },
  { id: "screen-glow", label: "Screen glow", phrase: "screen glow lighting, soft cool electronic glow as the only light source in an otherwise dark scene" },
  { id: "passing", label: "Passing light", phrase: "passing light, streaks of moving light sweeping across the scene, motion in the illumination" },
  { id: "strobe", label: "Strobe light", phrase: "strobe lighting, intense flashing beams of light from behind, hard bursts of illumination, extreme contrast" }
];
function lightingPreset(id) {
  return LIGHTING_PRESETS.find((p) => p.id === id) ?? null;
}
function lightingSuffix(id) {
  const preset = lightingPreset(id);
  return preset ? `Lighting: ${preset.phrase}.` : "";
}
function withLighting(prompt, id) {
  const suffix = lightingSuffix(id);
  if (!suffix) {
    return prompt;
  }
  return prompt ? `${prompt.replace(/\s+$/, "")}${/[.!?]$/.test(prompt.trim()) ? "" : "."} ${suffix}` : suffix;
}
function stripLighting(prompt, id) {
  const suffix = lightingSuffix(id);
  if (!suffix || typeof prompt !== "string" || !prompt.endsWith(suffix)) {
    return prompt;
  }
  return prompt.slice(0, -suffix.length).replace(/\s+$/, "");
}
function stateTone(state) {
  if (state === "done") {
    return "text-(--ui-text-secondary)";
  }
  if (state === "failed" || state === "expired") {
    return "text-(--ui-danger, #e5484d)";
  }
  return "text-(--ui-accent)";
}
var Thumb = ({ alt, className, path }) => {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setSrc("");
    setFailed(false);
    mediaDataUrl(path).then((url) => !cancelled && setSrc(url)).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (failed) {
    return /* @__PURE__ */ jsx("div", { className: cn("flex items-center justify-center bg-(--ui-bg-tertiary)", className), children: /* @__PURE__ */ jsx(Codicon, { className: "text-(--ui-text-quaternary)", name: "file-media" }) });
  }
  if (!src) {
    return /* @__PURE__ */ jsx("div", { className: cn("animate-pulse bg-(--ui-bg-tertiary)", className) });
  }
  return /* @__PURE__ */ jsx("img", { alt, className, draggable: false, src });
};
var PathPeek = ({ index, labels, onClose, onIndex, paths }) => {
  const k = useStudio();
  const path = paths[index];
  const [src, setSrc] = useState("");
  const overlayRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    setSrc("");
    if (!path) {
      return;
    }
    mediaDataUrl(path).then((url) => !cancelled && setSrc(url)).catch(() => !cancelled && setSrc("__missing__"));
    return () => {
      cancelled = true;
    };
  }, [path]);
  useEffect(() => {
    overlayRef.current?.focus();
    const step = (delta) => {
      if (paths.length < 2) {
        return;
      }
      onIndex((index + delta + paths.length) % paths.length);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        step(-1);
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        step(1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, onClose, onIndex, paths.length]);
  if (!path) {
    return null;
  }
  const label = labels?.[index] || path.split(/[\\/]/).pop() || path;
  const hasNav = paths.length > 1;
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: "fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8 outline-none",
      onClick: onClose,
      onKeyDown: (event) => event.stopPropagation(),
      ref: overlayRef,
      role: "dialog",
      tabIndex: 0,
      children: [
        hasNav && /* @__PURE__ */ jsx(Tip, { label: k.lightboxPrev, children: /* @__PURE__ */ jsx(
          Button,
          {
            className: "absolute left-3 top-1/2 z-10 -translate-y-1/2 bg-black/50 text-white hover:bg-black/70",
            onClick: (event) => {
              event.stopPropagation();
              onIndex((index - 1 + paths.length) % paths.length);
            },
            size: "icon",
            variant: "ghost",
            children: /* @__PURE__ */ jsx(Codicon, { name: "chevron-left", size: "1.25rem" })
          }
        ) }),
        hasNav && /* @__PURE__ */ jsx(Tip, { label: k.lightboxNext, children: /* @__PURE__ */ jsx(
          Button,
          {
            className: "absolute right-3 top-1/2 z-10 -translate-y-1/2 bg-black/50 text-white hover:bg-black/70",
            onClick: (event) => {
              event.stopPropagation();
              onIndex((index + 1) % paths.length);
            },
            size: "icon",
            variant: "ghost",
            children: /* @__PURE__ */ jsx(Codicon, { name: "chevron-right", size: "1.25rem" })
          }
        ) }),
        /* @__PURE__ */ jsxs(
          "div",
          {
            className: "flex max-h-full max-w-full flex-col items-center gap-3",
            onClick: (event) => event.stopPropagation(),
            role: "presentation",
            children: [
              src === "__missing__" ? /* @__PURE__ */ jsxs("div", { className: "rounded-lg bg-black/70 p-4 text-center text-[0.75rem] text-white/80", children: [k.originalMissing.split(" —")[0], /* @__PURE__ */ jsx("br", {}), path] }) : src ? /* @__PURE__ */ jsx("img", { alt: label, className: "max-h-[80vh] max-w-full rounded-lg object-contain", src }, path) : /* @__PURE__ */ jsx(GlyphSpinner, { className: "text-[1.5rem]" }),
              /* @__PURE__ */ jsxs("div", { className: "rounded-lg bg-black/70 px-3 py-1.5 text-[0.75rem] text-white", children: [
                label,
                hasNav ? `  ${index + 1}/${paths.length}` : ""
              ] })
            ]
          }
        )
      ]
    }
  );
};
var COUNT_PRESETS = [1, 2, 4];
var COUNT_CUSTOM = "custom";
var MAX_COUNT = 50;
var ProviderKeyForm = ({ provider }) => {
  const k = useStudio();
  const queryClient2 = useQueryClient();
  const [key, setKey] = useState("");
  const save = useMutation({
    mutationFn: () => setProviderKey(provider.name, key.trim()),
    onError: (error) => {
      host.notify({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    },
    onSuccess: (result) => {
      setKey("");
      host.notify({ kind: result.available ? "success" : "warning", message: k.keySaved });
      void queryClient2.invalidateQueries({ queryKey: PROVIDERS_KEY });
    }
  });
  return /* @__PURE__ */ jsxs("div", { className: "flex flex-col gap-1.5 rounded-md bg-(--ui-bg-tertiary) px-3 py-2", children: [
    /* @__PURE__ */ jsx("span", { className: "text-[0.6875rem] text-(--ui-text-secondary)", children: provider.hint }),
    /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2", children: [
      /* @__PURE__ */ jsx(
        Input,
        {
          className: "h-8 flex-1",
          onChange: (event) => setKey(event.target.value),
          onKeyDown: (event) => {
            if (event.key === "Enter" && key.trim()) {
              event.preventDefault();
              save.mutate();
            }
          },
          placeholder: k.keyPlaceholder,
          type: "password",
          value: key
        }
      ),
      /* @__PURE__ */ jsx(Button, { disabled: !key.trim() || save.isPending, onClick: () => save.mutate(), size: "sm", variant: "outline", children: save.isPending ? /* @__PURE__ */ jsx(GlyphSpinner, { className: "text-[0.75rem]" }) : k.keySave })
    ] })
  ] });
};
var ProviderKeyStatus = ({ provider }) => {
  const k = useStudio();
  const queryClient2 = useQueryClient();
  const remove = useMutation({
    mutationFn: () => clearProviderKey(provider.name),
    onSuccess: () => void queryClient2.invalidateQueries({ queryKey: PROVIDERS_KEY })
  });
  return /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2 text-[0.6875rem] text-(--ui-text-quaternary)", children: [
    /* @__PURE__ */ jsx(Codicon, { name: "key", size: "0.75rem" }),
    /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate", children: provider.key_var }),
    /* @__PURE__ */ jsx(
      Button,
      {
        className: "h-6 px-2 text-[0.625rem]",
        disabled: remove.isPending,
        onClick: () => remove.mutate(),
        size: "sm",
        variant: "ghost",
        children: k.keyRemove
      }
    )
  ] });
};
// Krea-style one-tap model presets: each chip resolves to a provider+model pick
// plus control overrides. Rendered only when the target model exists in the
// live catalog, so a removed tier simply hides its chip.
var MODE_PRESETS = {
  image: [
    { id: "fast", label: "presetFastDraft", modelId: "seedream-5-lite", provider: "fal" }
  ],
  video: [
    { id: "fast", label: "presetFastDraft", modelId: "kling-v3-turbo", provider: "fal" },
    { id: "quality", label: "presetHighQuality", modelId: "kling-v3-4k", provider: "fal" },
    { id: "stylized", label: "presetStylePreset", modelId: "minimax-h3-max-style-hand-drawn", provider: "fal" }
  ]
};

// Krea-style model browser: a trigger showing the active model that opens a
// card grid (icon, name, tier badge, note) opening upward — the create panel
// sits at the bottom of the page.
var ModelCardPicker = ({ choices, k, model, onSelect, triggerSize = "min-w-56" }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const card = (m) => /* @__PURE__ */ jsxs(
    "button",
    {
      className: cn(
        "flex min-w-0 items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left",
        m.id === model?.id ? "bg-(--ui-bg-tertiary)" : "hover:bg-(--ui-bg-tertiary)"
      ),
      onClick: () => {
        onSelect(m.id);
        setOpen(false);
      },
      title: m.note ?? "",
      type: "button",
      children: [
        /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate text-[0.8125rem]", children: m.display }),
        m.tier && /* @__PURE__ */ jsx("span", { className: "shrink-0 rounded-full border border-(--ui-stroke-tertiary) px-1.5 text-[0.5625rem] text-(--ui-text-quaternary)", children: m.tier })
      ]
    },
    m.id
  );
  return /* @__PURE__ */ jsxs("div", { className: "relative", ref: rootRef, children: [
    /* @__PURE__ */ jsxs(
      "button",
      {
        className: cn("flex h-8 items-center gap-2 rounded-md border border-(--ui-stroke-tertiary) bg-(--ui-bg-secondary) px-2 text-left text-[0.8125rem] hover:bg-(--ui-bg-tertiary)", triggerSize),
        title: model?.note ?? "",
        onClick: () => setOpen(!open),
        type: "button",
        children: [
          /* @__PURE__ */ jsx(
            Codicon,
            {
              className: "shrink-0 text-(--ui-text-quaternary)",
              name: model?.modality === "video" ? "device-camera-video" : "file-media",
              size: "0.85rem"
            }
          ),
          /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate", children: model?.display ?? k.model }),
          /* @__PURE__ */ jsx(Codicon, { className: "shrink-0 text-(--ui-text-quaternary)", name: "chevron-down", size: "0.7rem" })
        ]
      }
    ),
    open && /* @__PURE__ */ jsxs("div", { className: "absolute bottom-full left-0 z-30 mb-1 max-h-72 w-104 overflow-y-auto rounded-lg border border-(--ui-stroke-tertiary) bg-(--ui-bg-primary) p-1.5 shadow-xl", style: { backgroundColor: "#1c1c22", backgroundImage: "linear-gradient(#1c1c22, #1c1c22)" }, children: [
      /* @__PURE__ */ jsx("div", { className: "px-1 pb-1 pt-0.5 text-[0.625rem] uppercase tracking-wide text-(--ui-text-quaternary)", children: k.viewAllModels }),
      /* @__PURE__ */ jsx("div", { className: "flex flex-col gap-0.5", children: choices.map(card) })
    ] })
  ] });
};

var CreatePanel = ({
  endImage,
  imageMode,
  modalityFilter,
  onFilter,
  onClearEndImage,
  onClearStartImage,
  onEndImage,
  onImageMode,
  onProviderCatalog,
  onReferences,
  onReferenceStrengths,
  onStartImage,
  references = [],
  referenceStrengths = {},
  reuseRequest,
  startImage
}) => {
  const k = useStudio();
  const { data } = useQuery({ queryFn: fetchProviders, queryKey: PROVIDERS_KEY, staleTime: 6e4 });
  const providers = useMemo2(() => data?.providers ?? [], [data]);
  useEffect(() => onProviderCatalog(providers), [onProviderCatalog, providers]);
  const draft = useMemo2(() => loadDraft(), []);
  const [state, setState] = useState({
    provider: typeof draft.provider === "string" ? draft.provider : "",
    modelId: typeof draft.modelId === "string" ? draft.modelId : "",
    prompt: typeof draft.prompt === "string" ? draft.prompt : "",
    negativePrompt: typeof draft.negativePrompt === "string" ? draft.negativePrompt : "",
    aspectRatio: typeof draft.aspectRatio === "string" && draft.aspectRatio ? draft.aspectRatio : "1:1",
    resolution: typeof draft.resolution === "string" ? draft.resolution : "",
    duration: typeof draft.duration === "string" || typeof draft.duration === "number" ? String(draft.duration) : "",
    seed: typeof draft.seed === "string" ? draft.seed : "",
    audio: draft.audio !== false,
    enhance: draft.enhance === true,
    creativity: typeof draft.creativity === "string" && draft.creativity ? draft.creativity : "medium",
    thinking: draft.thinking === "high" ? "high" : "fast",
    intensity: Number.isFinite(Number(draft.intensity)) ? Number(draft.intensity) : 0,
    complexity: Number.isFinite(Number(draft.complexity)) ? Number(draft.complexity) : 0,
    movement: Number.isFinite(Number(draft.movement)) ? Number(draft.movement) : 0,
    lighting: typeof draft.lighting === "string" && lightingPreset(draft.lighting) ? draft.lighting : ""
  });
  const [countChoice, setCountChoice] = useState(typeof draft.countChoice === "string" ? draft.countChoice : "1");
  const [customCount, setCustomCount] = useState(typeof draft.customCount === "string" ? draft.customCount : "8");
  const [dragOver, setDragOver] = useState(false);
  const [peek, setPeek] = useState(null);
  const fileInputRef = useRef(null);
  const pickTarget = useRef("start");
  const refDragIndex = useRef(-1);
  const peekOk = useRef(true);
  const patch = useCallback((update) => setState((prev) => ({ ...prev, ...update })), []);
  useEffect(() => {
    if (providers.length === 0) {
      return;
    }
    if (!state.provider) {
      const first = providers.find((p) => p.available) ?? providers[0];
      const models = visibleModels(first.models, modalityFilter);
      patch({ modelId: (models[0] ?? first.models[0])?.id ?? "", provider: first.name });
      return;
    }
    const moved = reconcileSelection(providers, modalityFilter, {
      modelId: state.modelId,
      provider: state.provider
    });
    if (moved) {
      patch(moved);
    }
  }, [modalityFilter, patch, providers, state.modelId, state.provider]);
  const provider = providers.find((p) => p.name === state.provider);
  const modelChoices = useMemo2(
    () => visibleModels(provider?.models ?? [], modalityFilter),
    [modalityFilter, provider]
  );
  const model = provider?.models.find((m) => m.id === state.modelId);
  const supports = useMemo2(() => model?.supports ?? {}, [model]);
  const aspectChoices = model?.aspect_ratios ?? ASPECT_DEFAULTS;
  const durationRange = durationBounds(model);
  const modality = model?.modality ?? "image";
  // One-tap Krea-style presets: a chip exists only while its target model is
  // in the live catalog (a delisted tier just hides the chip).
  const presetChips = (MODE_PRESETS[modality] ?? []).filter((preset) => providers.some(
    (candidate) => candidate.name === preset.provider && (candidate.models ?? []).some((m) => m.id === preset.modelId)
  ));
  const presetIsActive = (preset) => state.provider === preset.provider && state.modelId === preset.modelId && (!preset.thinking || state.thinking === preset.thinking);
  const applyPreset = (preset) => patch({ modelId: preset.modelId, provider: preset.provider, thinking: preset.thinking ?? "fast" });
  // Krea-style condensed panel: secondary controls hide behind the settings pill.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const acceptsImage = modelAcceptsImage(model);
  const acceptsReferences = modelAcceptsReferences(model);
  const acceptsKeyframes = modelAcceptsKeyframes(model);
  const showModeToggle = acceptsReferences && acceptsKeyframes;
  const refLimit = maxReferences(model);
  const isKreaModel = typeof model?.id === "string" && model.id.startsWith("krea/krea-2");
  useEffect(() => {
    if (!model) {
      return;
    }
    if (imageMode === "references" && !acceptsReferences && acceptsKeyframes) {
      if (!startImage && references[0]) {
        onStartImage(references[0]);
      }
      if (!endImage && references[1]) {
        onEndImage(references[1]);
      }
      onImageMode("keyframe");
      return;
    }
    if (imageMode === "keyframe" && !acceptsKeyframes && acceptsReferences) {
      onImageMode("references");
    }
  }, [acceptsKeyframes, acceptsReferences, imageMode, model, onImageMode]);
  const takeValidated = useCallback(
    (path, kind) => {
      if (!path) {
        return null;
      }
      const issue = startImageIssue(model, path);
      if (issue === "model") {
        host.notify({ kind: "warning", message: k.attachNotSupported(model?.display ?? "") });
        return null;
      }
      if (kind === "references") {
        if (!isAcceptedRefPath(model, path)) {
          host.notify({ kind: "warning", message: k.attachBadType(path.split("/").pop() ?? path) });
          return null;
        }
        return path;
      }
      if (issue === "type") {
        host.notify({ kind: "warning", message: k.attachBadType(path.split("/").pop() ?? path) });
        return null;
      }
      return path;
    },
    [k, model]
  );
  const takeStartImage = useCallback(
    (path) => {
      const valid = takeValidated(path);
      if (valid) {
        onStartImage(valid);
      }
    },
    [onStartImage, takeValidated]
  );
  const takeEndImage = useCallback(
    (path) => {
      const valid = takeValidated(path);
      if (valid) {
        onEndImage(valid);
      }
    },
    [onEndImage, takeValidated]
  );
  const takeReferencePaths = useCallback(
    (paths) => {
      const next = [...references];
      for (const path of paths) {
        const valid = takeValidated(path, "references");
        if (!valid || next.includes(valid)) {
          continue;
        }
        if (next.length >= refLimit) {
          host.notify({ kind: "warning", message: k.referencesMax(refLimit) });
          break;
        }
        next.push(valid);
      }
      onReferences(next);
    },
    [k, onReferences, refLimit, references, takeValidated]
  );
  useEffect(() => {
    if (!model) {
      return;
    }
    const nextAspects = model.aspect_ratios ?? ASPECT_DEFAULTS;
    const bounds = durationBounds(model);
    setState((prev) => ({
      ...prev,
      aspectRatio: nextAspects.includes(prev.aspectRatio) ? prev.aspectRatio : nextAspects[0],
      duration: bounds ? String(clampDuration(prev.duration, bounds)) : "",
      resolution: model.resolutions?.includes(prev.resolution) ? prev.resolution : model.resolutions?.[0] ?? ""
    }));
  }, [model]);
  useEffect(() => {
    const reuseJob = reuseRequest?.job;
    if (!reuseJob) {
      return;
    }
    const p = reuseJob.params || {};
    const reuseLighting = typeof p.lighting === "string" && lightingPreset(p.lighting) ? p.lighting : "";
    const update = {
      prompt: typeof p.prompt === "string" ? stripLighting(p.prompt, reuseLighting) : "",
      lighting: reuseLighting,
      negativePrompt: typeof p.negative_prompt === "string" ? p.negative_prompt : "",
      aspectRatio: typeof p.aspect_ratio === "string" && p.aspect_ratio ? p.aspect_ratio : "1:1",
      resolution: typeof p.resolution === "string" ? p.resolution : "",
      duration: p.duration === void 0 || p.duration === null ? "" : String(p.duration),
      seed: p.seed === void 0 || p.seed === null ? "" : String(p.seed),
      audio: p.audio !== false,
      enhance: p.enhance === true,
      creativity: ["raw", "low", "medium", "high"].includes(p.creativity) ? p.creativity : "medium",
      thinking: p.thinking === "high" ? "high" : "fast",
      intensity: Number.isFinite(Number(p.intensity)) ? Number(p.intensity) : 0,
      complexity: Number.isFinite(Number(p.complexity)) ? Number(p.complexity) : 0,
      movement: Number.isFinite(Number(p.movement)) ? Number(p.movement) : 0
    };
    const provider = providers.find((pr) => pr.name === reuseJob.provider);
    if (provider) {
      update.provider = provider.name;
      if ((provider.models ?? []).some((m) => m.id === reuseJob.model)) {
        update.modelId = reuseJob.model;
      }
    }
    patch(update);
  }, [reuseRequest]);
  useEffect(() => {
    saveDraft({
      provider: state.provider,
      modelId: state.modelId,
      prompt: state.prompt,
      negativePrompt: state.negativePrompt,
      aspectRatio: state.aspectRatio,
      resolution: state.resolution,
      duration: state.duration,
      seed: state.seed,
      audio: state.audio,
      enhance: state.enhance,
      creativity: state.creativity,
      thinking: state.thinking,
      intensity: state.intensity,
      complexity: state.complexity,
      movement: state.movement,
      lighting: state.lighting,
      countChoice,
      customCount
    });
  }, [countChoice, customCount, state]);
  const submit = useMutation({
    mutationFn: (body) => submitJob(body),
    onError: (error) => {
      host.notify({ kind: "error", message: error instanceof Error ? error.message : k.errorSubmit });
    },
    onSuccess: () => invalidateJobs()
  });
  const promptRequired = model?.requires?.prompt !== false;
  const imageRequired = model?.requires?.image_url === true;
  const hasInputImage = Boolean(startImage) || references.length > 0;
  const inputsSatisfied = (Boolean(state.prompt.trim()) || !promptRequired && hasInputImage) && (!imageRequired || hasInputImage);
  const canSubmit = Boolean(inputsSatisfied && provider?.available && model) && !submit.isPending;
  const count = countChoice === COUNT_CUSTOM ? clampCount(customCount, MAX_COUNT) : Number(countChoice);
  const onGenerate = () => {
    if (!canSubmit || !model || !provider) {
      return;
    }
    const params = { prompt: state.prompt.trim() };
    if (model.modality === "image" && state.lighting && lightingPreset(state.lighting)) {
      params.prompt = withLighting(params.prompt, state.lighting);
      params.lighting = state.lighting;
    }
    if (supports.aspect_ratio) {
      params.aspect_ratio = state.aspectRatio;
    }
    if (supports.resolution && state.resolution) {
      params.resolution = state.resolution;
    }
    if (supports.duration && state.duration) {
      params.duration = Number(state.duration);
    }
    if (supports.negative_prompt && state.negativePrompt.trim()) {
      params.negative_prompt = state.negativePrompt.trim();
    }
    if (supports.audio) {
      params.audio = state.audio;
    }
    if (supports.enhance) {
      params.enhance = Boolean(state.enhance);
    }
    if (supports.creativity && state.creativity) {
      params.creativity = state.creativity;
    }
    if (supports.thinking && state.thinking === "high") {
      params.thinking = "high";
    }
    if (supports.k2_sliders) {
      for (const key of ["intensity", "complexity", "movement"]) {
        const value = Number(state[key]);
        if (Number.isFinite(value) && value !== 0) {
          params[key] = value;
        }
      }
    }
    if (supports.seed && state.seed.trim()) {
      params.seed = Number(state.seed);
    }
    if (showModeToggle) {
      params.image_mode = imageMode;
    }
    if (imageMode === "references" && acceptsReferences && references.length) {
      const imageRefs = [], videoRefs = [], audioRefs = [];
      for (const item of references) {
        if (isVideoRefPath(item)) videoRefs.push(item);
        else if (isAudioRefPath(item)) audioRefs.push(item);
        else imageRefs.push(item);
      }
      if (imageRefs.length) {
        params.image_urls = imageRefs;
      } else {
        delete params.image_urls;
      }
      if (videoRefs.length) {
        params.video_urls = videoRefs;
      }
      if (audioRefs.length) {
        params.audio_urls = audioRefs;
      }
      if (isKreaModel) {
        const strengths = {};
        for (const ref of references) {
          const value = Number(referenceStrengths[ref]);
          if (Number.isFinite(value) && value !== 0.6) {
            strengths[ref] = Math.max(0, Math.min(1, value));
          }
        }
        if (Object.keys(strengths).length) {
          params.reference_strengths = strengths;
        }
      }
    } else {
      if ((supports.image_url || acceptsKeyframes) && startImage) {
        params.image_url = startImage;
      }
      if (acceptsKeyframes && endImage) {
        params.end_image_url = endImage;
      }
    }
    submit.mutate({ count, modality: model.modality, model: model.id, params, provider: provider.name });
  };
  const canClear = Boolean(state.prompt.trim() || state.negativePrompt.trim() || startImage || endImage || references.length);
  const onClearDraft = () => {
    patch({ prompt: "", negativePrompt: "" });
    onClearStartImage();
    onClearEndImage();
    onReferences([]);
    onReferenceStrengths?.({});
  };
  if (providers.length === 0) {
    return null;
  }
  return /* @__PURE__ */ jsxs("section", { className: "flex flex-col gap-2", children: [
    presetChips.length > 0 && /* @__PURE__ */ jsx("div", { className: "flex flex-wrap items-center gap-1.5", children: presetChips.map((preset) => /* @__PURE__ */ jsx(
      Button,
      {
        onClick: () => applyPreset(preset),
        size: "sm",
        variant: presetIsActive(preset) ? "secondary" : "outline",
        children: k[preset.label]
      },
      preset.id
    )) }),
    showAdvanced && provider && !provider.available && (provider.key_var ? /* @__PURE__ */ jsx(ProviderKeyForm, { provider }) : /* @__PURE__ */ jsx("p", { className: "rounded-md bg-(--ui-bg-tertiary) px-3 py-2 text-[0.75rem] text-(--ui-text-secondary)", children: provider.hint })),
    showAdvanced && provider?.available && provider.key_var && (provider.key_on_file ? /* @__PURE__ */ jsx(ProviderKeyStatus, { provider }) : /* @__PURE__ */ jsx(ProviderKeyForm, { provider })),
    /* @__PURE__ */ jsx(
      "input",
      {
        accept: pickTarget.current === "references" && model
          ? [
              ...IMAGE_EXTS,
              ...(modelAcceptsVideoRefs(model) ? VIDEO_REF_EXTS : []),
              ...(modelAcceptsAudioRefs(model) ? AUDIO_REF_EXTS : [])
            ].map((ext) => `.${ext}`).join(",")
          : ACCEPT_ATTR,
        className: "hidden",
        multiple: true,
        onChange: (event) => {
          const files = event.target.files;
          const getPath = window.hermesDesktop?.getPathForFile;
          const paths = [];
          if (files && getPath) {
            for (let index = 0; index < files.length; index++) {
              const path = getPath(files[index]);
              if (path) {
                paths.push(path);
              }
            }
          }
          const target = pickTarget.current;
          if (target === "references") {
            takeReferencePaths(paths);
          } else if (target === "end") {
            takeEndImage(paths[0] ?? null);
          } else {
            takeStartImage(paths[0] ?? null);
          }
          event.target.value = "";
        },
        ref: fileInputRef,
        type: "file"
      }
    ),
    showModeToggle && /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap items-end gap-3", children: [
      /* @__PURE__ */ jsx(
        SegmentedControl,
        {
          onChange: (id) => onImageMode(id),
          options: [
            acceptsReferences && { id: "references", label: k.references },
            acceptsKeyframes && { id: "keyframe", label: k.keyframe }
          ].filter(Boolean),
          value: imageMode
        }
      )
    ] }),
    imageMode === "references" && acceptsReferences && /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap items-start gap-2", children: [
      references.map((path, index) => {
        const tag = typeof k.imageTag === "function" ? k.imageTag(index + 1) : `@Image${index + 1}`;
        return /* @__PURE__ */ jsxs(
          "div",
          {
            className: "flex w-16 shrink-0 flex-col gap-1",
            children: [
              /* @__PURE__ */ jsxs(
          "div",
          {
            className: "group relative size-16 shrink-0 cursor-zoom-in rounded-md bg-(--ui-bg-tertiary) active:cursor-grabbing",
            draggable: true,
            onClick: () => {
              if (peekOk.current) {
                setPeek({ index, kind: "refs" });
              }
            },
            onDragStart: (event) => {
              peekOk.current = false;
              refDragIndex.current = index;
              event.dataTransfer.setData(REF_INDEX_MIME, String(index));
              event.dataTransfer.effectAllowed = "move";
            },
            onDragOver: (event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            },
            onDrop: (event) => {
              event.preventDefault();
              event.stopPropagation();
              const raw = event.dataTransfer.getData(REF_INDEX_MIME);
              const from = raw !== "" ? Number.parseInt(raw, 10) : refDragIndex.current;
              if (Number.isInteger(from) && from >= 0) {
                onReferences(moveItem(references, from, index));
                refDragIndex.current = -1;
                return;
              }
              takeReferencePaths(droppedPaths(event.dataTransfer, window.hermesDesktop?.getPathForFile));
            },
            onDragEnd: () => {
              refDragIndex.current = -1;
              window.setTimeout(() => {
                peekOk.current = true;
              }, 0);
            },
            children: [
              /* @__PURE__ */ jsx(Tip, { label: tag, children: /* @__PURE__ */ jsx("div", { className: "size-16 overflow-hidden rounded-md", children: isAcceptedImagePath(path) ? /* @__PURE__ */ jsx(Thumb, { alt: tag, className: "size-16 rounded-md object-cover", path }) : /* @__PURE__ */ jsx("div", { className: "grid size-16 place-items-center rounded-md bg-(--ui-bg-tertiary) text-[0.6875rem] font-semibold uppercase tracking-wide text-(--ui-text-secondary)", children: pathExt(path) }) }) }),
              /* @__PURE__ */ jsx("span", { className: "pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-center text-[0.5625rem] text-white opacity-0 group-hover:opacity-100", children: tag }),
              /* @__PURE__ */ jsx("div", { className: "absolute right-0 top-0 opacity-0 group-hover:opacity-100", children: /* @__PURE__ */ jsx(Tip, { label: k.removeReference, children: /* @__PURE__ */ jsx(Button, { onClick: (event) => {
                event.stopPropagation();
                onReferences(references.filter((item) => item !== path));
              }, size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "close" }) }) }) })
            ]
          },
          `${path}:${index}-thumb`
        ),
              isKreaModel && /* @__PURE__ */ jsxs("label", { className: "flex flex-col gap-0.5", title: k.referenceStrength, children: [
                /* @__PURE__ */ jsx(
                  "input",
                  {
                    className: "w-16 accent-(--dt-primary)",
                    max: 1,
                    min: 0,
                    onChange: (event) => onReferenceStrengths?.({ ...referenceStrengths, [path]: Number(event.target.value) }),
                    onClick: (event) => event.stopPropagation(),
                    step: 0.05,
                    type: "range",
                    value: referenceStrengths[path] ?? 0.6
                  }
                ),
                /* @__PURE__ */ jsx("span", { className: "text-center text-[0.5625rem] text-(--ui-text-quaternary)", children: (referenceStrengths[path] ?? 0.6).toFixed(2) })
              ] })
            ]
          },
          `${path}:${index}`
        );
      }),
      references.length < refLimit && /* @__PURE__ */ jsx(Tip, { label: k.addReference, children: /* @__PURE__ */ jsx(
        "button",
        {
          className: "flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed border-(--ui-stroke-secondary) text-(--ui-text-quaternary)",
          onClick: () => {
            pickTarget.current = "references";
            if (fileInputRef.current) {
              fileInputRef.current.multiple = true;
            }
            fileInputRef.current?.click();
          },
          type: "button",
          children: /* @__PURE__ */ jsx(Codicon, { name: "add" })
        }
      ) })
    ] }),
    imageMode === "keyframe" && acceptsKeyframes && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-2 gap-2", children: [
      /* @__PURE__ */ jsxs(
        "div",
        {
          className: cn("flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary) px-2 py-3", dragOver && "ring-2 ring-(--dt-primary)"),
          onDragLeave: () => setDragOver(false),
          onDragOver: (event) => {
            event.preventDefault();
            setDragOver(true);
          },
          onDrop: (event) => {
            event.preventDefault();
            setDragOver(false);
            takeStartImage(droppedPath(event.dataTransfer, window.hermesDesktop?.getPathForFile));
          },
          children: [
            startImage ? /* @__PURE__ */ jsxs("div", { className: "flex w-full items-center gap-2 px-1", children: [
              /* @__PURE__ */ jsx("button", { className: "cursor-zoom-in", onClick: () => setPeek({ index: 0, kind: "frames" }), type: "button", children: /* @__PURE__ */ jsx(Thumb, { alt: k.startFrame, className: "size-16 rounded object-cover", path: startImage }) }),
              /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate text-[0.6875rem] text-(--ui-text-tertiary)", children: startImage.split("/").pop() }),
              /* @__PURE__ */ jsx(Tip, { label: k.clearStartFrame, children: /* @__PURE__ */ jsx(Button, { onClick: onClearStartImage, size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "close" }) }) })
            ] }) : /* @__PURE__ */ jsx(Codicon, { className: "text-(--ui-text-quaternary)", name: "add" }),
            /* @__PURE__ */ jsx("span", { className: "text-[0.6875rem] text-(--ui-text-tertiary)", children: k.startFrame }),
            /* @__PURE__ */ jsx(Button, { onClick: () => {
              pickTarget.current = "start";
              fileInputRef.current && (fileInputRef.current.multiple = false);
              fileInputRef.current?.click();
            }, size: "sm", variant: "ghost", children: startImage ? k.startFrame : k.dropStartFrame })
          ]
        }
      ),
      /* @__PURE__ */ jsxs(
        "div",
        {
          className: cn(
            "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary) px-2 py-3",
            !acceptsKeyframes && "opacity-50"
          ),
          onDragOver: (event) => {
            event.preventDefault();
          },
          onDrop: (event) => {
            event.preventDefault();
            if (!acceptsKeyframes) {
              host.notify({ kind: "warning", message: k.endFrameUnsupported });
              return;
            }
            takeEndImage(droppedPath(event.dataTransfer, window.hermesDesktop?.getPathForFile));
          },
          children: [
            endImage ? /* @__PURE__ */ jsxs("div", { className: "flex w-full items-center gap-2 px-1", children: [
              /* @__PURE__ */ jsx("button", { className: "cursor-zoom-in", onClick: () => setPeek({ index: startImage ? 1 : 0, kind: "frames" }), type: "button", children: /* @__PURE__ */ jsx(Thumb, { alt: k.endFrame, className: "size-16 rounded object-cover", path: endImage }) }),
              /* @__PURE__ */ jsx("span", { className: "min-w-0 flex-1 truncate text-[0.6875rem] text-(--ui-text-tertiary)", children: endImage.split("/").pop() }),
              /* @__PURE__ */ jsx(Tip, { label: k.clearEndFrame, children: /* @__PURE__ */ jsx(Button, { onClick: onClearEndImage, size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "close" }) }) })
            ] }) : /* @__PURE__ */ jsx(Codicon, { className: "text-(--ui-text-quaternary)", name: "add" }),
            /* @__PURE__ */ jsx("span", { className: "text-[0.6875rem] text-(--ui-text-tertiary)", children: k.endFrame }),
            /* @__PURE__ */ jsx(Button, { disabled: !acceptsKeyframes, onClick: () => {
              if (!acceptsKeyframes) {
                return;
              }
              pickTarget.current = "end";
              fileInputRef.current && (fileInputRef.current.multiple = false);
              fileInputRef.current?.click();
            }, size: "sm", variant: "ghost", children: acceptsKeyframes ? endImage ? k.endFrame : k.dropEndFrame : k.endFrameUnsupported })
          ]
        }
      )
    ] }),
    !showModeToggle && startImage && /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2 rounded-md bg-(--ui-bg-tertiary) px-2 py-1.5", children: [
      /* @__PURE__ */ jsx("button", { className: "cursor-zoom-in", onClick: () => setPeek({ index: 0, kind: "frames" }), type: "button", children: /* @__PURE__ */ jsx(Thumb, { alt: k.startImage, className: "size-10 rounded object-cover", path: startImage }) }),
      /* @__PURE__ */ jsxs("span", { className: "min-w-0 flex-1 truncate text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        k.startImage,
        ": ",
        startImage.split("/").pop()
      ] }),
      /* @__PURE__ */ jsx(Tip, { label: k.clearStartImage, children: /* @__PURE__ */ jsx(Button, { onClick: onClearStartImage, size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "close" }) }) })
    ] }),
    /* @__PURE__ */ jsxs(
      "div",
      {
        className: cn(
          "relative rounded-md transition-shadow",
          dragOver && acceptsImage && "ring-2 ring-(--dt-primary)"
        ),
        onDragLeave: () => setDragOver(false),
        onDragOver: (event) => {
          event.preventDefault();
          setDragOver(true);
        },
        onDrop: (event) => {
          event.preventDefault();
          setDragOver(false);
          const paths = droppedPaths(event.dataTransfer, window.hermesDesktop?.getPathForFile);
          if (imageMode === "references" && acceptsReferences) {
            takeReferencePaths(paths);
            return;
          }
          takeStartImage(paths[0] ?? null);
        },
        children: [
          /* @__PURE__ */ jsx(
            Textarea,
            {
              className: "min-h-12 pr-2",
              onChange: (event) => patch({ prompt: event.target.value }),
              onKeyDown: (event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  onGenerate();
                }
              },
              placeholder: k.promptPlaceholder,
              value: state.prompt
            }
          )
        ]
      }
    ),
    showAdvanced && supports.negative_prompt && /* @__PURE__ */ jsx(
      Input,
      {
        className: "h-8",
        onChange: (event) => patch({ negativePrompt: event.target.value }),
        placeholder: k.negativePrompt,
        value: state.negativePrompt
      }
    ),
    /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap items-end gap-2", children: [
      /* @__PURE__ */ jsx(Tip, { label: k.settingsToggle, children: /* @__PURE__ */ jsx(
        Button,
        {
          "aria-expanded": showAdvanced,
          onClick: () => setShowAdvanced((prev) => !prev),
          size: "icon-sm",
          variant: showAdvanced ? "secondary" : "ghost",
          children: /* @__PURE__ */ jsx(Codicon, { name: "settings-gear" })
        }
      ) }),
      onFilter && /* @__PURE__ */ jsx(
        SegmentedControl,
        {
          onChange: onFilter,
          options: [
            { id: "image", label: k.image },
            { id: "video", label: k.video },
            { id: "all", label: k.all }
          ],
          value: modalityFilter
        }
      ),
      showAdvanced && modality === "image" && /* @__PURE__ */ jsxs("label", { className: "flex min-w-44 flex-col gap-1 text-[0.6875rem] text-(--ui-text-tertiary)", title: lightingPreset(state.lighting)?.phrase ?? "", children: [
        k.lighting ?? "Lighting",
        /* @__PURE__ */ jsxs(Select, { onValueChange: (value) => patch({ lighting: value === "__none" ? "" : value }), value: state.lighting || "__none", children: [
          /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
          /* @__PURE__ */ jsxs(SelectContent, { className: "max-h-80", children: [
            /* @__PURE__ */ jsx(SelectItem, { value: "__none", children: k.lightingNone ?? "None" }, "__none"),
            ...LIGHTING_PRESETS.map((preset, index) => /* @__PURE__ */ jsx(SelectItem, { value: preset.id, children: /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
              /* @__PURE__ */ jsx("span", { className: "w-4 text-right tabular-nums text-(--ui-text-quaternary)", children: index + 1 }),
              preset.label
            ] }) }, preset.id))
          ] })
        ] })
      ] }),
      showAdvanced && supports.resolution && (model?.resolutions?.length ?? 0) > 0 && /* @__PURE__ */ jsx("div", { className: "flex flex-col", title: k.resolution, children: /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: (value) => patch({ resolution: value }),
          value: state.resolution,
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-[6.25rem]", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: (model?.resolutions ?? []).map((r) => /* @__PURE__ */ jsx(SelectItem, { value: r, children: r }, r)) })
          ]
        }
      ) }),
      showAdvanced && supports.duration && durationRange && /* @__PURE__ */ jsxs("label", { className: "flex min-w-52 flex-col gap-1 text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        /* @__PURE__ */ jsxs("span", { className: "flex items-center justify-between gap-3", children: [
          k.duration,
          /* @__PURE__ */ jsx("span", { className: "tabular-nums text-(--ui-text-secondary)", children: k.seconds(Number(state.duration) || durationRange.min) })
        ] }),
        /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
          /* @__PURE__ */ jsx("span", { className: "w-8 tabular-nums text-(--ui-text-quaternary)", children: k.seconds(durationRange.min) }),
          /* @__PURE__ */ jsx(
            "input",
            {
              "aria-label": k.duration,
              className: "h-1 w-36 cursor-pointer appearance-none rounded-full bg-(--ui-stroke-tertiary)",
              disabled: durationRange.min === durationRange.max,
              max: durationRange.max,
              min: durationRange.min,
              onChange: (event) => patch({ duration: String(clampDuration(event.target.value, durationRange)) }),
              step: 1,
              style: { accentColor: "var(--dt-primary)" },
              type: "range",
              value: Number(state.duration) || durationRange.min
            }
          ),
          /* @__PURE__ */ jsx("span", { className: "w-8 text-right tabular-nums text-(--ui-text-quaternary)", children: k.seconds(durationRange.max) })
        ] })
      ] }),
      showAdvanced && supports.seed && /* @__PURE__ */ jsxs("label", { className: "flex w-28 flex-col gap-1 text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        k.seed,
        /* @__PURE__ */ jsx(
          Input,
          {
            className: "h-8",
            inputMode: "numeric",
            onChange: (event) => patch({ seed: event.target.value.replace(/[^0-9]/g, "") }),
            placeholder: k.seedPlaceholder,
            value: state.seed
          }
        )
      ] }),
      showAdvanced && supports.audio && /* @__PURE__ */ jsxs("label", { className: "flex items-center gap-2 pb-1.5 text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        /* @__PURE__ */ jsx(Switch, { checked: state.audio, onCheckedChange: (checked) => patch({ audio: checked }) }),
        k.audio
      ] }),
      showAdvanced && supports.enhance && /* @__PURE__ */ jsxs("label", { className: "flex items-center gap-2 pb-1.5 text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        /* @__PURE__ */ jsx(Switch, { checked: Boolean(state.enhance), onCheckedChange: (checked) => patch({ enhance: checked }) }),
        k.enhance
      ] }),
      showAdvanced && supports.creativity && /* @__PURE__ */ jsx("div", { className: "flex flex-col", title: k.creativity, children: /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: (value) => patch({ creativity: value }),
          value: state.creativity || "medium",
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-24", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: ["raw", "low", "medium", "high"].map((id) => /* @__PURE__ */ jsx(SelectItem, { value: id, children: id }, id)) })
          ]
        }
      ) }),
      showAdvanced && supports.thinking && /* @__PURE__ */ jsx("div", { className: "flex flex-col", title: k.thinking, children: /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: (value) => patch({ thinking: value }),
          value: state.thinking || "fast",
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-20", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: ["fast", "high"].map((id) => /* @__PURE__ */ jsx(SelectItem, { value: id, children: id }, id)) })
          ]
        }
      ) }),
      showAdvanced && supports.k2_sliders && /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-3 gap-2 pb-1.5", children: [
        ["intensity", k.intensity],
        ["complexity", k.complexity],
        ["movement", k.movement]
      ].map(([key, label]) => /* @__PURE__ */ jsxs("label", { className: "flex flex-col gap-1 text-[0.6875rem] text-(--ui-text-tertiary)", children: [
        /* @__PURE__ */ jsxs("span", { className: "flex items-center justify-between", children: [
          label,
          /* @__PURE__ */ jsx("span", { className: "text-(--ui-text-quaternary)", children: state[key] || 0 })
        ] }),
        /* @__PURE__ */ jsx(
          "input",
          {
            className: "w-full accent-(--dt-primary)",
            max: 100,
            min: -100,
            onChange: (event) => patch({ [key]: Number(event.target.value) }),
            type: "range",
            value: state[key] || 0
          }
        )
      ] }, key)) }),
      /* @__PURE__ */ jsxs("div", { className: "ml-auto flex items-center gap-2", children: [
      supports.aspect_ratio && /* @__PURE__ */ jsx("div", { className: "flex flex-col", title: k.aspectRatio, children: /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: (value) => patch({ aspectRatio: value }),
          value: state.aspectRatio,
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-[6.25rem]", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: aspectChoices.map((ratio) => /* @__PURE__ */ jsx(SelectItem, { value: ratio, children: ratio }, ratio)) })
          ]
        }
      ) }),
      /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: (value) => {
            const next = providers.find((p) => p.name === value);
            const nextModels = visibleModels(next?.models ?? [], modalityFilter);
            patch({ modelId: (nextModels[0] ?? next?.models[0])?.id ?? "", provider: value });
          },
          value: state.provider,
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-28", title: k.provider, children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: providers.map((p) => /* @__PURE__ */ jsx(SelectItem, { value: p.name, children: /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
              p.display,
              !p.available && /* @__PURE__ */ jsx("span", { className: "text-[0.625rem] text-(--ui-text-quaternary)", children: k.notConfigured })
            ] }) }, p.name)) })
          ]
        }
      ),
      /* @__PURE__ */ jsx(
        ModelCardPicker,
        {
          choices: modelChoices,
          k,
          model,
          onSelect: (value) => patch({ modelId: value }),
          triggerSize: "min-w-48"
        }
      ),
      /* @__PURE__ */ jsx("div", { className: "flex flex-col", title: k.count, children: /* @__PURE__ */ jsxs(
        Select,
        {
          onValueChange: setCountChoice,
          value: countChoice === COUNT_CUSTOM ? String(clampCount(customCount, MAX_COUNT)) : countChoice,
          children: [
            /* @__PURE__ */ jsx(SelectTrigger, { className: "h-8 w-[4.5rem]", children: /* @__PURE__ */ jsx(SelectValue, {}) }),
            /* @__PURE__ */ jsx(SelectContent, { children: ["1", "2", "4", "8"].map((n) => /* @__PURE__ */ jsx(SelectItem, { value: n, children: `\u00d7${n}` }, n)) })
          ]
        }
      ) }),
      /* @__PURE__ */ jsx(Button, { disabled: !canClear, onClick: onClearDraft, variant: "ghost", children: k.clear }),
      /* @__PURE__ */ jsx(Button, { disabled: !canSubmit, onClick: onGenerate, children: submit.isPending ? /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsx(GlyphSpinner, { className: "text-[0.875rem]" }),
        k.generating
      ] }) : /* @__PURE__ */ jsxs("span", { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsx(Codicon, { name: "sparkle" }),
        count > 1 ? `${k.generate} \xD7${count}` : k.generate,
        /* @__PURE__ */ jsx("kbd", { className: "text-[0.625rem] text-(--ui-text-quaternary)", children: "\u2318\u23CE" })
      ] }) })
      ] })
    ] }),
    peek && /* @__PURE__ */ jsx(
      PathPeek,
      {
        index: peek.index,
        labels: peek.kind === "refs" ? references.map((_, i) => typeof k.imageTag === "function" ? k.imageTag(i + 1) : `@Image${i + 1}`) : [startImage && k.startFrame, endImage && k.endFrame].filter(Boolean),
        onClose: () => setPeek(null),
        onIndex: (next) => setPeek((prev) => prev ? { ...prev, index: next } : prev),
        paths: peek.kind === "refs" ? references : [startImage, endImage].filter(Boolean)
      }
    )
  ] });
};
var QueueRow = ({ job, label, onCancel }) => {
  const k = useStudio();
  return /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-3 rounded-md border border-(--ui-stroke-secondary) px-3 py-2", children: [
    /* @__PURE__ */ jsx(GlyphSpinner, { className: "text-[0.875rem]" }),
    /* @__PURE__ */ jsxs("div", { className: "min-w-0 flex-1", children: [
      /* @__PURE__ */ jsx("p", { className: "truncate text-[0.75rem]", children: String(job.params.prompt ?? "") }),
      /* @__PURE__ */ jsxs("p", { className: "text-[0.6875rem] text-(--ui-text-quaternary)", children: [
        job.provider,
        " \xB7 ",
        job.model.split("/").pop(),
        job.progress ? ` \xB7 ${job.progress}` : ""
      ] })
    ] }),
    /* @__PURE__ */ jsx("span", { className: cn("text-[0.6875rem]", stateTone(job.state)), children: label }),
    /* @__PURE__ */ jsx(Tip, { label: k.cancel, children: /* @__PURE__ */ jsx(Button, { onClick: () => onCancel(job.id), size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "stop-circle" }) }) })
  ] });
};
var Lightbox = ({ job, onClose, onMoreLikeThis, onNext, onPrev, onReuseParameters }) => {
  const k = useStudio();
  const [src, setSrc] = useState("");
  const [missing, setMissing] = useState(false);
  const [copied, setCopied] = useState(false);
  const path = job.result_paths[0];
  const thumbPath = job.thumb_paths?.[0] ?? null;
  const isVideo = job.modality === "video";
  const prompt = jobPrompt(job);
  const entries = jobParamEntries(job);
  const originSession = job.session_id ?? null;
  const paramLabel = {
    aspectRatio: k.aspectRatio,
    audio: k.audio,
    duration: k.duration,
    negativePrompt: k.negativePrompt,
    resolution: k.resolution,
    seed: k.seed,
    startImage: k.startImage,
    endFrame: k.endFrame,
    references: k.references
  };
  const copyPrompt = () => {
    void navigator.clipboard.writeText(prompt).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  useEffect(() => {
    setSrc("");
    setMissing(false);
    if (isVideo || !path) {
      return;
    }
    let cancelled = false;
    mediaDataUrl(path).then((url) => !cancelled && setSrc(url)).catch(() => {
      if (cancelled) {
        return;
      }
      setMissing(true);
      if (thumbPath) {
        mediaDataUrl(thumbPath).then((url) => !cancelled && setSrc(url)).catch(() => void 0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isVideo, path, thumbPath]);
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      const target = event.target;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) {
        return;
      }
      if (event.key === "ArrowLeft" && onPrev) {
        event.preventDefault();
        event.stopPropagation();
        onPrev();
      }
      if (event.key === "ArrowRight" && onNext) {
        event.preventDefault();
        event.stopPropagation();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, onNext, onPrev]);
  if (!path) {
    return null;
  }
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: "fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8",
      onClick: onClose,
      role: "presentation",
      children: [
        /* @__PURE__ */ jsx(Tip, { label: k.lightboxClose, children: /* @__PURE__ */ jsx(
          Button,
          {
            className: "absolute right-3 top-3 z-10 bg-black/50 text-white hover:bg-black/70",
            onClick: (event) => {
              event.stopPropagation();
              onClose();
            },
            size: "icon",
            variant: "ghost",
            children: /* @__PURE__ */ jsx(Codicon, { name: "close", size: "1.25rem" })
          }
        ) }),
        onPrev && /* @__PURE__ */ jsx(Tip, { label: k.lightboxPrev, children: /* @__PURE__ */ jsx(
          Button,
          {
            className: "absolute left-3 top-1/2 z-10 -translate-y-1/2 bg-black/50 text-white hover:bg-black/70",
            onClick: (event) => {
              event.stopPropagation();
              onPrev();
            },
            size: "icon",
            variant: "ghost",
            children: /* @__PURE__ */ jsx(Codicon, { name: "chevron-left", size: "1.25rem" })
          }
        ) }),
        onNext && /* @__PURE__ */ jsx(Tip, { label: k.lightboxNext, children: /* @__PURE__ */ jsx(
          Button,
          {
            className: "absolute right-3 top-1/2 z-10 -translate-y-1/2 bg-black/50 text-white hover:bg-black/70",
            onClick: (event) => {
              event.stopPropagation();
              onNext();
            },
            size: "icon",
            variant: "ghost",
            children: /* @__PURE__ */ jsx(Codicon, { name: "chevron-right", size: "1.25rem" })
          }
        ) }),
        /* @__PURE__ */ jsxs(
          "div",
          {
            className: "flex h-full max-h-full w-full max-w-full flex-col items-center gap-3",
            onClick: onClose,
            role: "presentation",
            children: [
              /* @__PURE__ */ jsx("div", { className: "flex min-h-0 w-full flex-1 items-center justify-center", onClick: onClose, children: isVideo ? /* @__PURE__ */ jsx("video", { autoPlay: true, className: "rounded-lg", controls: true, onClick: (event) => event.stopPropagation(), src: mediaVideoUrl(path), style: { maxHeight: "100%", maxWidth: "100%" } }, job.id) : src ? /* @__PURE__ */ jsxs("div", { className: "relative flex max-h-full max-w-full flex-col items-center gap-2", onClick: (event) => event.stopPropagation(), children: [
                /* @__PURE__ */ jsx("img", { alt: prompt, className: "rounded-lg object-contain", src, style: missing ? { maxHeight: "70vh", maxWidth: "100%", minWidth: "min(60vw, 960px)", imageRendering: "auto" } : { maxHeight: "100%", maxWidth: "100%" } }, job.id),
                missing && /* @__PURE__ */ jsxs("span", { className: "rounded bg-black/70 px-2 py-1 text-[0.6875rem] text-white/80", children: [k.originalMissing, " \xB7 ", path] })
              ] }) : missing ? /* @__PURE__ */ jsxs("div", { className: "rounded-lg bg-black/70 p-4 text-center text-[0.75rem] text-white/80", onClick: (event) => event.stopPropagation(), children: [k.originalMissing, /* @__PURE__ */ jsx("br", {}), path] }) : /* @__PURE__ */ jsx(GlyphSpinner, { className: "text-[1.5rem]" }) }),
              /* @__PURE__ */ jsxs("div", { className: "w-full max-w-2xl shrink-0 rounded-lg bg-black/70 p-3 text-white backdrop-blur", onClick: (event) => event.stopPropagation(), children: [
                prompt && /* @__PURE__ */ jsxs("div", { className: "flex items-start gap-2", children: [
                  /* @__PURE__ */ jsx("p", { className: "min-w-0 flex-1 whitespace-pre-wrap text-[0.75rem] leading-relaxed", style: { maxHeight: "7.35rem", overflowY: "auto", scrollbarWidth: "thin" }, children: prompt }, job.id),
                  onReuseParameters && /* @__PURE__ */ jsx(Tip, { label: k.reuseParameters, children: /* @__PURE__ */ jsx(
                    Button,
                    {
                      className: "shrink-0 text-white",
                      onClick: () => onReuseParameters(job),
                      size: "icon-sm",
                      variant: "ghost",
                      children: /* @__PURE__ */ jsx(Codicon, { name: "history" })
                    }
                  ) }),
                  onMoreLikeThis && prompt && /* @__PURE__ */ jsx(Tip, { label: k.moreLikeThis, children: /* @__PURE__ */ jsx(
                    Button,
                    {
                      className: "shrink-0 text-white",
                      onClick: () => onMoreLikeThis(job),
                      size: "icon-sm",
                      variant: "ghost",
                      children: /* @__PURE__ */ jsx(Codicon, { name: "sparkle" })
                    }
                  ) }),
                  /* @__PURE__ */ jsx(Tip, { label: copied ? k.copiedPrompt : k.copyPrompt, children: /* @__PURE__ */ jsx(Button, { className: "shrink-0 text-white", onClick: copyPrompt, size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: copied ? "check" : "copy" }) }) })
                ] }),
                /* @__PURE__ */ jsxs("div", { className: "mt-2 flex flex-wrap items-center gap-1.5 text-[0.625rem] text-white/70", children: [
                  /* @__PURE__ */ jsxs("span", { className: "rounded bg-white/10 px-1.5 py-0.5", children: [
                    job.provider,
                    " \xB7 ",
                    job.model.split("/").pop()
                  ] }),
                  entries.map((entry) => /* @__PURE__ */ jsxs("span", { className: "rounded bg-white/10 px-1.5 py-0.5", children: [
                    paramLabel[entry.key],
                    ": ",
                    entry.seconds !== void 0 ? k.seconds(entry.seconds) : entry.value
                  ] }, entry.key)),
                  originSession && /* @__PURE__ */ jsx(
                    "button",
                    {
                      className: "cursor-pointer rounded bg-white/10 px-1.5 py-0.5 hover:bg-white/20",
                      onClick: () => host.navigate(`/${encodeURIComponent(originSession)}`),
                      type: "button",
                      children: k.openOriginChat
                    }
                  ),
                  /* @__PURE__ */ jsx("span", { className: "ml-auto text-white/50", children: new Date(job.created_at * 1e3).toLocaleString() })
                ] })
              ] })
            ]
          }
        )
      ]
    }
  );
};
var LibraryCard = ({ job, onOpen, onRemove, onRetry, onSendToChat, onUseAsInput }) => {
  const k = useStudio();
  const failed = job.state === "failed" || job.state === "expired";
  const thumb = job.thumb_paths[0] ?? job.result_paths[0];
  const prompt = jobPrompt(job);
  const stateLabel = {
    cancelled: k.stateCancelled,
    done: k.stateDone,
    expired: k.stateExpired,
    failed: k.stateFailed,
    queued: k.stateQueued,
    running: k.stateRunning
  };
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: "group relative overflow-hidden rounded-lg border border-(--ui-stroke-secondary)",
      draggable: !failed && Boolean(job.result_paths[0]),
      onDragStart: (event) => {
        const path = job.result_paths[0];
        if (!path) {
          return;
        }
        for (const [type, value] of cardDragPayload(path)) {
          event.dataTransfer.setData(type, value);
        }
        event.dataTransfer.effectAllowed = "copy";
      },
      children: [
        failed ? /* @__PURE__ */ jsxs("div", { className: "flex aspect-square flex-col items-center justify-center gap-2 p-3 text-center", children: [
          /* @__PURE__ */ jsx(Codicon, { className: "text-(--ui-text-quaternary)", name: "warning", size: "1.25rem" }),
          /* @__PURE__ */ jsx("p", { className: "line-clamp-3 text-[0.6875rem] text-(--ui-text-tertiary)", children: job.error }),
          /* @__PURE__ */ jsx(Button, { onClick: () => onRetry(job), size: "sm", variant: "outline", children: k.retry })
        ] }) : /* @__PURE__ */ jsx("button", { className: "block w-full cursor-zoom-in", onClick: () => onOpen(job), type: "button", children: thumb ? /* @__PURE__ */ jsx(Thumb, { alt: String(job.params.prompt ?? ""), className: "aspect-square w-full object-cover", path: thumb }) : /* @__PURE__ */ jsx("div", { className: "flex aspect-square items-center justify-center bg-(--ui-bg-tertiary)", children: /* @__PURE__ */ jsx(Codicon, { className: "text-(--ui-text-quaternary)", name: "file-media" }) }) }),
        job.modality === "video" && !failed && /* @__PURE__ */ jsx("span", { className: "pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[0.625rem] text-white", children: /* @__PURE__ */ jsx(Codicon, { name: "play", size: "0.625rem" }) }),
        job.source === "agent" && /* @__PURE__ */ jsx("span", { className: "pointer-events-none absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[0.625rem] text-white", children: k.agentSource }),
        prompt && !failed && /* @__PURE__ */ jsx("div", { className: "pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent p-2 pb-6 opacity-0 transition-opacity group-hover:opacity-100", children: /* @__PURE__ */ jsx("p", { className: "line-clamp-2 text-[0.6875rem] leading-snug text-white/90", children: prompt }) }),
        /* @__PURE__ */ jsxs("div", { className: "pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-end gap-0.5 bg-gradient-to-t from-black/70 to-transparent p-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100", children: [
          !failed && job.result_paths[0] && /* @__PURE__ */ jsxs(Fragment, { children: [
            onSendToChat && /* @__PURE__ */ jsx(Tip, { label: k.sendToChat, children: /* @__PURE__ */ jsx(Button, { className: "text-white", onClick: () => onSendToChat(job), size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "comment" }) }) }),
            job.modality === "image" && /* @__PURE__ */ jsx(Tip, { label: k.useAsInput, children: /* @__PURE__ */ jsx(Button, { className: "text-white", onClick: () => onUseAsInput(job), size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "arrow-right" }) }) }),
            /* @__PURE__ */ jsx(Tip, { label: k.revealFile, children: /* @__PURE__ */ jsx(
              Button,
              {
                className: "text-white",
                onClick: () => void window.hermesDesktop?.revealPath?.(job.result_paths[0]),
                size: "icon-sm",
                variant: "ghost",
                children: /* @__PURE__ */ jsx(Codicon, { name: "folder-opened" })
              }
            ) })
          ] }),
          /* @__PURE__ */ jsx(Tip, { label: k.remove, children: /* @__PURE__ */ jsx(Button, { className: "text-white", onClick: () => onRemove(job.id), size: "icon-sm", variant: "ghost", children: /* @__PURE__ */ jsx(Codicon, { name: "trash" }) }) })
        ] }),
        /* @__PURE__ */ jsx("span", { className: "sr-only", children: stateLabel[job.state] })
      ]
    }
  );
};
var MediaStudioPage = () => {
  const k = useStudio();
  const draft = useMemo2(() => loadDraft(), []);
  const [filter, setFilter] = useState(draft.filter === "image" || draft.filter === "video" ? draft.filter : "all");
  const [lightbox, setLightbox] = useState(null);
  const [startImage, setStartImage] = useState(typeof draft.startImage === "string" ? draft.startImage : "");
  const [endImage, setEndImage] = useState(typeof draft.endImage === "string" ? draft.endImage : "");
  const [references, setReferences] = useState(Array.isArray(draft.references) ? draft.references.filter((item) => typeof item === "string") : []);
  const [referenceStrengths, setReferenceStrengths] = useState(
    draft.referenceStrengths && typeof draft.referenceStrengths === "object" && !Array.isArray(draft.referenceStrengths) ? draft.referenceStrengths : {}
  );
  const [reuseRequest, setReuseRequest] = useState(null);
  const [imageMode, setImageMode] = useState(draft.imageMode === "references" ? "references" : "keyframe");
  const [thumbSize, setThumbSizeState] = useState(loadThumbSize);
  const providersRef = useRef([]);
  const setThumbSize = useCallback((value) => {
    setThumbSizeState(value);
    saveThumbSize(value);
  }, []);
  useEffect(() => {
    saveDraft({ startImage, endImage, references, referenceStrengths, imageMode, filter });
  }, [endImage, filter, imageMode, references, referenceStrengths, startImage]);
  const { data } = useQuery({
    queryFn: fetchJobs,
    queryKey: JOBS_KEY,
    // The events socket invalidates on every transition; this interval is the
    // socketless fallback (OAuth remotes).
    refetchInterval: 5e3
  });
  const jobs = useMemo2(() => data?.jobs ?? [], [data]);
  useEffect(() => {
    const hash = window.location.hash;
    const queryAt = hash.indexOf("?");
    if (queryAt < 0) {
      return;
    }
    const wanted = new URLSearchParams(hash.slice(queryAt + 1)).get("job");
    if (!wanted) {
      return;
    }
    const job = jobs.find((j) => j.id === wanted);
    if (job) {
      setLightbox(job);
      window.history.replaceState(null, "", hash.slice(0, queryAt));
    }
  }, [jobs]);
  const active = jobs.filter((job) => !isTerminal(job.state));
  const library = jobs.filter((job) => isTerminal(job.state) && job.state !== "cancelled");
  const filtered = filter === "all" ? library : library.filter((job) => job.modality === filter);
  const viewable = filtered.filter((job) => job.result_paths.length > 0);
  const lightboxIndex = lightbox ? viewable.findIndex((job) => job.id === lightbox.id) : -1;
  const lightboxJob = lightboxIndex >= 0 ? viewable[lightboxIndex] : null;
  const lightboxWrap = viewable.length > 1 && lightboxIndex >= 0;
  const lightboxPrev = lightboxWrap ? viewable[(lightboxIndex - 1 + viewable.length) % viewable.length] : null;
  const lightboxNext = lightboxWrap ? viewable[(lightboxIndex + 1) % viewable.length] : null;
  const onCancel = useCallback((id) => {
    void cancelJob(id).then(invalidateJobs);
  }, []);
  const onRemove = useCallback((id) => {
    void deleteJob(id).then(invalidateJobs);
  }, []);
  const onRetry = useCallback((job) => {
    void submitJob({
      modality: job.modality,
      model: job.model,
      params: job.params,
      provider: job.provider
    }).then(invalidateJobs);
  }, []);
  const onMoreLikeThis = useCallback((job) => {
    const { seed: _seed, ...params } = job.params;
    void submitJob({
      count: 4,
      modality: job.modality,
      model: job.model,
      params,
      provider: job.provider
    }).then(invalidateJobs);
  }, []);
  const onReuseParameters = useCallback((job) => {
    const p = job.params || {};
    setStartImage(typeof p.image_url === "string" && !p.image_url.startsWith("data:") ? p.image_url : "");
    setEndImage(typeof p.end_image_url === "string" && !p.end_image_url.startsWith("data:") ? p.end_image_url : "");
    const refs = Array.isArray(p.image_urls) ? p.image_urls.filter((u) => typeof u === "string" && u && !u.startsWith("data:")) : [];
    setReferences(refs);
    setReferenceStrengths(p.reference_strengths && typeof p.reference_strengths === "object" && !Array.isArray(p.reference_strengths) ? p.reference_strengths : {});
    setImageMode(p.image_mode === "references" || !p.image_mode && refs.length ? "references" : "keyframe");
    setReuseRequest({ job, nonce: Date.now() });
    setLightbox(null);
    window.scrollTo({ behavior: "smooth", top: 0 });
  }, []);
  const sendToChat = useCallback((job) => {
    const path = job.result_paths[0];
    if (!path) {
      return;
    }
    void host.attachFileToComposer(path).then((attached) => {
      if (attached) {
        host.navigate("/");
      }
    });
  }, []);
  const onSendToChat = canAttachToComposer(host) ? sendToChat : null;
  const onUseAsInput = useCallback((job) => {
    const path = job.result_paths[0];
    if (!path) {
      return;
    }
    if (imageMode === "references" && !isAcceptedRefPath(model, path)) {
      return;
    }
    if (imageMode !== "references" && !isAcceptedImagePath(path)) {
      return;
    }
    if (imageMode === "references") {
      setReferences((prev) => prev.includes(path) ? prev : [...prev, path]);
    } else if (!startImage) {
      setStartImage(path);
    } else if (!endImage) {
      setEndImage(path);
    } else {
      setStartImage(path);
    }
    window.scrollTo({ behavior: "smooth", top: 0 });
  }, [endImage, imageMode, model, startImage]);
  return /* @__PURE__ */ jsxs("div", { className: "mx-auto flex h-full max-w-5xl flex-col gap-4 overflow-hidden p-4", children: [
    /* @__PURE__ */ jsx("header", { className: "flex items-center justify-between", children: /* @__PURE__ */ jsx("h1", { className: "text-[0.9375rem] font-medium", children: k.title }) }),
    active.length > 0 && /* @__PURE__ */ jsxs("section", { className: "flex flex-col gap-2", children: [
      /* @__PURE__ */ jsxs("h2", { className: "text-[0.6875rem] uppercase tracking-wide text-(--ui-text-quaternary)", children: [
        k.queue,
        " \xB7 ",
        k.jobCount(active.length)
      ] }),
      active.map((job) => /* @__PURE__ */ jsx(
        QueueRow,
        {
          job,
          label: job.state === "queued" ? k.stateQueued : k.stateRunning,
          onCancel
        },
        job.id
      ))
    ] }),
    /* @__PURE__ */ jsxs("section", { className: "flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto", children: [
      /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between", children: [
        /* @__PURE__ */ jsx("h2", { className: "text-[0.6875rem] uppercase tracking-wide text-(--ui-text-quaternary)", children: k.library }),
        /* @__PURE__ */ jsxs("label", { className: "flex items-center gap-1.5 text-(--ui-text-quaternary)", children: [
          /* @__PURE__ */ jsx(Codicon, { name: "screen-normal", size: "0.7rem" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              "aria-label": k.thumbSize,
              className: "h-1 w-28 cursor-pointer appearance-none rounded-full bg-(--ui-stroke-tertiary)",
              max: THUMB_MAX,
              min: THUMB_MIN,
              onChange: (event) => setThumbSize(clampThumb(Number(event.target.value))),
              step: 8,
              style: { accentColor: "var(--dt-primary)" },
              type: "range",
              value: thumbSize
            }
          ),
          /* @__PURE__ */ jsx(Codicon, { name: "screen-full", size: "0.85rem" })
        ] })
      ] }),
      filtered.length === 0 ? /* @__PURE__ */ jsx(EmptyState, { description: k.emptyLibraryHint, title: k.emptyLibrary }) : /* @__PURE__ */ jsx(
        "div",
        {
          className: "grid gap-3",
          style: { gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))` },
          children: filtered.map((job) => /* @__PURE__ */ jsx(
            LibraryCard,
            {
              job,
              onOpen: setLightbox,
              onRemove,
              onRetry,
              onSendToChat,
              onUseAsInput
            },
            job.id
          ))
        }
      )
    ] }),
    /* @__PURE__ */ jsx(
      "div",
      {
        className: "shrink-0 rounded-xl border border-(--ui-stroke-tertiary) bg-(--ui-bg-primary) p-2 shadow-lg",
        style: { backgroundColor: "var(--ui-bg-primary)" },
        children: /* @__PURE__ */ jsx(
          CreatePanel,
          {
            endImage,
            imageMode,
            modalityFilter: filter,
            onFilter: setFilter,
            onClearEndImage: () => setEndImage(""),
            onClearStartImage: () => setStartImage(""),
            onEndImage: setEndImage,
            onImageMode: setImageMode,
            onProviderCatalog: (providers) => {
              providersRef.current = providers;
            },
            onReferences: setReferences,
            onReferenceStrengths: setReferenceStrengths,
            onStartImage: setStartImage,
            references,
            referenceStrengths,
            reuseRequest,
            startImage
          }
        )
      }
    ),
    lightbox && /* @__PURE__ */ jsx(
      Lightbox,
      {
        job: lightboxJob ?? lightbox,
        onClose: () => setLightbox(null),
        onMoreLikeThis: (
          // Needs a resubmittable row: a studio provider + a prompt. Agent
          // rows carry provider='agent'/tool-name models the engine can't
          // re-run directly.
          ["fal", "krea"].includes((lightboxJob ?? lightbox).provider) && jobPrompt(lightboxJob ?? lightbox) ? (job) => {
            onMoreLikeThis(job);
            setLightbox(null);
          } : null
        ),
        onNext: lightboxNext ? () => setLightbox(lightboxNext) : null,
        onPrev: lightboxPrev ? () => setLightbox(lightboxPrev) : null,
        onReuseParameters: ["fal", "krea"].includes((lightboxJob ?? lightbox).provider) ? onReuseParameters : null
      }
    )
  ] });
};

// desktop/src/plugin.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function StudioCount() {
  const k = useStudio();
  const { data } = useQuery2({
    queryFn: fetchJobs,
    queryKey: JOBS_KEY,
    refetchInterval: 6e4
  });
  const active = (data?.jobs ?? []).filter((job) => !isTerminal(job.state)).length;
  if (active === 0) {
    return null;
  }
  return /* @__PURE__ */ jsx2(Tip2, { label: k.jobCount(active), children: /* @__PURE__ */ jsxs2(
    "button",
    {
      className: "inline-flex h-full items-center gap-1 rounded-none px-1.5 text-[0.6875rem] tabular-nums text-(--ui-text-tertiary) transition-colors hover:bg-(--chrome-action-hover) hover:text-foreground",
      onClick: () => host2.navigate("/media"),
      type: "button",
      children: [
        /* @__PURE__ */ jsx2(Codicon2, { name: "sparkle", size: "0.7rem" }),
        /* @__PURE__ */ jsx2("span", { children: active })
      ]
    }
  ) });
}
var plugin = {
  id: "media-studio",
  name: "Media Studio",
  description: "Generative media workspace \u2014 generate images and video against portal providers (fal, Krea) with a durable job queue and a library of everything generated.",
  register(ctx) {
    ctx.i18n.register(STUDIO_LOCALES);
    ctx.onDispose(bindApi(ctx.rest, ctx.socket));
    const t = (key) => ctx.i18n.t(key);
    const openStudio = () => host2.navigate("/media");
    const hasComposerDoor = canAttachToComposer(host2);
    const attachLatest = async () => {
      try {
        const job = await latestResult();
        const path = job?.result_paths[0];
        if (!path) {
          host2.notify({ kind: "info", message: t("attachLatestEmpty") });
          return;
        }
        await host2.attachFileToComposer(path);
      } catch (error) {
        host2.notifyError(error, "Media Studio");
      }
    };
    ctx.onDispose(
      onJobTerminal((jobId, state) => {
        if (window.location.hash.startsWith("#/media")) {
          return;
        }
        void fetchJob(jobId).then(({ job }) => {
          if (job.source !== "studio") {
            return;
          }
          const prompt = String(job.params.prompt ?? "");
          const label = prompt.length > 64 ? `${prompt.slice(0, 64)}\u2026` : prompt;
          host2.notify({
            // Deep-link: land on /media with the finished item's lightbox
            // already open (the page reads ?job= on mount).
            action: {
              label: t("notifView"),
              onClick: () => host2.navigate(`/media?job=${encodeURIComponent(jobId)}`)
            },
            kind: state === "done" ? "success" : "error",
            message: label || job.model,
            title: state === "done" ? t("notifDone") : t("notifFailed")
          });
        }).catch(() => void 0);
      })
    );
    ctx.registerMany([
      {
        id: "page",
        area: ROUTES_AREA,
        data: { path: "/media" },
        render: () => /* @__PURE__ */ jsx2(MediaStudioPage, {})
      },
      {
        id: "nav",
        area: SIDEBAR_NAV_AREA,
        order: 55,
        data: { codicon: "sparkle", label: "Media", path: "/media" }
      },
      {
        id: "count",
        area: STATUSBAR_AREAS.right,
        order: 30,
        render: () => /* @__PURE__ */ jsx2(StudioCount, {})
      },
      ...hasComposerDoor ? [
        {
          id: "attach-latest",
          area: COMPOSER_AREAS.attachments,
          data: {
            icon: "sparkle",
            label: t("attachMenuLatest"),
            run: () => void attachLatest()
          }
        }
      ] : [],
      {
        id: "open",
        area: PALETTE_AREA,
        data: {
          id: "media-studio.open",
          action: "media-studio.open",
          keywords: ["media", "studio", "generate", "image", "video", "fal", "krea"],
          label: t("paletteOpen"),
          run: openStudio
        }
      },
      ...hasComposerDoor ? [
        {
          id: "attach-latest-palette",
          area: PALETTE_AREA,
          data: {
            id: "media-studio.attachLatest",
            keywords: ["media", "attach", "generation", "chat", "image", "video"],
            label: t("paletteAttachLatest"),
            run: () => void attachLatest()
          }
        }
      ] : [],
      {
        id: "open-keybind",
        area: KEYBINDS_AREA,
        data: {
          id: "media-studio.open",
          category: "view",
          defaults: ["mod+alt+g"],
          label: t("paletteOpen"),
          run: openStudio
        }
      }
    ]);
  }
};
var plugin_default = plugin;
export {
  plugin_default as default
};
