# Chalchitra Studio — Project Context & Guidelines

## 1. Assistant Operating Rules (Strictly Follow)
- **Chat-First Default:** Do NOT write or edit code unless the user explicitly tells you to build/implement.
- **Grill Before Building:** Ask clarifying questions and get confirmation on doubts, trade-offs, or architecture choices before acting.
- **Rabbit-Hole Radar:** Flag low-ROI / high-effort features early and move them to the Parking Lot.
- **Token & Context Discipline:** Keep replies short and direct. Keep code modular in small files. Default recommendation = Flash (Low thinking for routine edits, Medium for planning/bugs); ask user before suggesting Pro/High thinking.
- **Context & Thread Hygiene:** Update `CONTEXT.md` only at major milestones (or on `"sync context"`), not every tiny edit. Remind user when starting a fresh thread makes sense.
- **Secrets & Git Safety:** Never commit `.env` or API keys. `.gitignore` excludes `.env*` and `data/`. GitHub Private repo is used for version history and cross-account portability.

## 2. Product Goal & Core Requirements
Self-running Mac Mini AI Video Studio (`React + Vite + Express + FFmpeg + Playwright`) where the entire end-to-end workflow happens seamlessly inside one app:
1. **Setup (`01`):** Any niche/idea, `16:9` or `9:16`, `15s–600s` (up to 10 min), single-speaker voice (`gemini-3.8-flash-lite-tts` with cached `Hear Voice` sample preview), engine choice.
2. **Script (`02`):** `gemini-4-hydrogen` auto-generates Title, Hook, Narrative Arc, and non-lip-sync Scene Breakdown (all editable).
3. **Visual Style & Library (`03`):** Built-in + user-saved reusable styles in `./data/styles.json` (plus AI style creator).
4. **Storyboard / Code (`04`):** Either `motion_stills` (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-3` + FFmpeg Ken Burns) OR `lemo_opuscar` (`render(t)` HTML5 Canvas/SVG captured via `playwright-core` + FFmpeg).
5. **Scene-1 Approval Gate (`05`):** Always render & preview Scene 1 (video + voiceover) first before spending on remaining scenes; includes 1-click Lemo Auto-Fix, Style swap, or Scene 1 edit.
6. **Render & Export (`06`):** Batch render remaining scenes, **free** `.srt` + FFmpeg burned-in subtitles, local FFmpeg `.mp4` stitch, in-app playback & download.
- **UX Standards:** Combo cost display (`$0–$$$` badges + pre-run `~$0.xx` estimate auto-synced from `ai.google.dev/gemini-api/docs/pricing` + `usageMetadata` spend ledger), `*` on mandatory fields, unlocked backward navigation, clear loading/success/error banners.

## 3. Locked Decisions Log
- **Removed Gemini Omni (`ai_video`):** Only `motion_stills` (`$`) and `lemo_opuscar` (`$0` video) supported to keep token/API cost low.
- **MVP Scope Cuts:** No lip-syncing; no background music in MVP.
- **Local Persistence:** File-backed `./data/projects/<id>/`, `./data/styles.json`, `./data/voice-samples/`, `./data/pricing.json` (zero cloud DB).
- **Mac Mini Dependencies:** One-time Node.js (`v20+`), FFmpeg/FFprobe, and Chrome/Chromium (or `npx playwright install chromium`).

## 4. Parking Lot
- Generate 3 thumbnails for the video
- Generate 3 A/B test titles + description + tags
- Direct publish to YouTube & TikTok
- Multi-model video selector (Fal.ai Kling/Hailuo/Wan, local open-source)
- Multi-model voice selector (local Apple Silicon Kokoro TTS)
- Local `whisper.cpp` kinetic word-by-word captions
- Lip-syncing character mode
- Background music layer

## 5. File Map
- `server.ts` — Express API + Vite middleware + `/media` & `/media-voice` static routes
- `src/types.ts` — Shared TypeScript interfaces (no runtime enums for Node 22 strip-types compatibility)
- `server/storage.ts` — Sanitized local file/JSON persistence (`projects`, `styles`, `pricing`, `voice-samples`)
- `server/pricing.ts` — Cost estimator (`~$0.xx`) & `usageMetadata` spend logger
- `server/gemini.ts` — `@google/genai` calls (`gemini-4-hydrogen`, image models, `v1beta` TTS)
- `server/renderer.ts` — FFmpeg Ken Burns, Playwright Lemo `render(t)` capture, free SRT generator, MP4 stitcher
- `src/App.tsx` — 3-zone top bar, sidebar, unlocked stages, progress/status/error banners
- `src/components/*` — `SetupStage`, `ScriptStage`, `StyleStage`, `StoryboardStage`, `SceneGateStage`, `RenderExportStage`, `SystemPricingView`, `CostLabel`

## 6. Recent Milestone (Implemented)
- **Resilient Per-Scene Execution (Option 1 + 503 Retries):**
  - `server/gemini.ts`: All Gemini & TTS calls automatically retry up to 3 times with exponential backoff + jitter on `503 UNAVAILABLE` / transient spikes.
  - `server.ts`: `/storyboard` and `/render-scene` auto-save `./data/projects/<id>/project.json` after every scene (and persist `status: 'error'` + error message on failure without losing prior scenes).
  - Frontend (`src/App.tsx`, `StyleStage.tsx`, `StoryboardStage.tsx`, `RenderExportStage.tsx`): Per-scene loop with live `Scene X of Y` progress bar, Stop button, and automatic Resume-from-breakpoint controls.
