# FrameCraft Studio — Compact Project Context

## Goal
End-to-end, self-running Mac Mini AI Video Generator (`React + Vite + Express + FFmpeg + Playwright`). Everything happens inside one seamless app:
Idea -> Refine & Script -> Visual Style & Reusable Local Style Library -> Storyboard -> **Scene-1 Approval Gate** -> Remaining Scenes -> Single-Speaker TTS + Free SRT/Burned Subtitles -> Local FFmpeg Stitch -> `.mp4` Playback & Export.

## Locked Decisions
- **Aspect Ratios & Duration:** User selects `16:9` (YouTube) or `9:16` (Shorts/TikTok) and 15s–600s (up to 10 min).
- **Visual Engines (User Selects):**
  1. `motion_stills`: AI storyboard images + local FFmpeg Ken Burns zoom/pan (`$`).
  2. `lemo_opuscar`: Local `render(t)` HTML5 Canvas/SVG/WebGL captured via `playwright-core` + FFmpeg (`$0` video cost; Scene-1 auto-error check + 1-click Auto-Fix).
- **Scene-1 Approval Gate:** Always render Scene 1 (visual + Scene 1 voiceover) first for user approval before batch-rendering remaining scenes; user can swap style or edit Scene 1 on rejection.
- **Audio & Subtitles:** Single-speaker narration (`gemini-3.8-flash-lite-tts` with cached sample preview), no background music in MVP, **free** `.srt` + FFmpeg burned-in captions derived from scene script + exact audio duration. No lip-syncing in MVP.
- **Cost Transparency:** Combo indicator (`$0 / $ / $$ / $$$` badges + pre-run `~$0.xx` estimate + running actual spend from `usageMetadata` & editable rate table).
- **Local Persistence:** File-backed `./data/projects/<id>/` and `./data/styles.json` (zero cloud DB setup).
- **Model & Token Discipline:** Default `gemini-4-hydrogen` (Flash) for text/code; modular small files for low context overhead.
- **Secrets:** Never commit `.env` or API keys; `GEMINI_API_KEY` stays server-side.

## Parking Lot
- 3 thumbnails generator
- 3 A/B test titles, description & tags generator
- Direct YouTube & TikTok publishing
- Multi-model video selector (Fal.ai Kling/Hailuo/Wan, etc.)
- Multi-model voice selector (local Apple Silicon Kokoro TTS)
- Local `whisper.cpp` kinetic word-by-word captions
- Lip-syncing character mode
- Background music layer

## Architecture / File Map
- `server.ts` — Express server + Vite middleware + REST & `/media` routes
- `src/types.ts` — Shared pipeline, project, style, and cost types
- `server/storage.ts` — Local `./data/projects/` & `./data/styles.json` persistence (sanitized IDs)
- `server/pricing.ts` — Editable rate table + pre-run estimate & `usageMetadata` spend tracker
- `server/gemini.ts` — Server-side `@google/genai` (Refiner/Script, Images, TTS `v1beta`, Lemo HTML)
- `server/renderer.ts` — Local FFmpeg (Ken Burns, free SRT captions, audio mux, stitch) + Playwright `render(t)` Lemo-Opuscar runner
- `src/App.tsx` — Studio workspace shell (3-zone top bar, sidebar, unlocked back-navigation, progress/status banners)
- `src/components/*` — `SetupStage`, `ScriptStage`, `StyleStage`, `StoryboardStage`, `SceneGateStage`, `RenderExportStage`, `SystemPricingView`, `CostLabel`

## Status & Next Step
Refined MVP ready (Gemini Omni removed, 15s–600s duration, cached voice preview, full back-navigation, live progress/status feedback, `*` mandatory fields). Ready to test and push to GitHub.
