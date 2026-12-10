import crypto from 'crypto';
import type {
  CostTier,
  ImageModelTier,
  PricingConfig,
  ProjectCostLog,
  StepCostEstimate,
  VideoProject,
} from '../src/types.ts';
import {
  isSceneAudioValid,
  isSceneRenderStale,
  isSceneStoryboardStale,
} from '../src/lib/pipelineSync.ts';
import { DEFAULT_PRICING, getPricingConfig, listStyles, savePricingConfig } from './storage.ts';

const GEMINI_PRICING_URL = 'https://ai.google.dev/gemini-api/docs/pricing';
const PRICING_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
let inflightRefresh: Promise<PricingConfig> | null = null;

function extractSection(doc: string, heading: string): string {
  const start = doc.indexOf(heading);
  if (start < 0) return '';
  const rest = doc.slice(start + heading.length);
  const nextHeading = rest.search(/\n##\s+/);
  return nextHeading >= 0 ? rest.slice(0, nextHeading) : rest.slice(0, 5000);
}

function extractStandardTab(section: string): string {
  const batchIdx = section.indexOf('tab title="Batch"');
  return batchIdx >= 0 ? section.slice(0, batchIdx) : section;
}

function parseLiveGeminiPricing(doc: string, fallback: PricingConfig): PricingConfig {
  const next: PricingConfig = {
    ...fallback,
    lastSyncedAt: new Date().toISOString(),
    sourceUrl: GEMINI_PRICING_URL,
  };

  // 1. Gemini 4 Hydrogen (text & Lemo code generation)
  const hydrogen = extractStandardTab(extractSection(doc, '## Gemini 4 Hydrogen'));
  if (hydrogen) {
    const inMatch = hydrogen.match(
      /\*\s*Input price[\s\S]*?\*\s*(?:Free of charge|Not available)\s*\*\s*\$(\d+(?:\.\d+)?)/i,
    );
    const outMatch = hydrogen.match(
      /\*\s*Output price[\s\S]*?\*\s*(?:Free of charge|Not available)\s*\*\s*\$(\d+(?:\.\d+)?)/i,
    );
    if (inMatch) next.geminiFlashInputPer1M = Number(inMatch[1]);
    if (outMatch) next.geminiFlashOutputPer1M = Number(outMatch[1]);
  }

  // 2. Gemini 3.1 Flash Lite Image (Standard tier)
  const stdImage = extractStandardTab(extractSection(doc, '## Gemini 3.1 Flash Lite Image'));
  if (stdImage) {
    const m = stdImage.match(/Equivalent to\s*\$(\d+(?:\.\d+)?)\s*per\s*1K/i);
    if (m) next.imageStandardPerImage = Number(m[1]);
  }

  // 3. Gemini Nano Banana 3 (Pro tier)
  const proImage = extractStandardTab(extractSection(doc, '## Gemini Nano Banana 3'));
  if (proImage) {
    const m = proImage.match(/Equivalent to\s*\$(\d+(?:\.\d+)?)\s*per\s*1K/i);
    if (m) next.imageProPerImage = Number(m[1]);
  }

  // 4. Gemini 3.8 Flash-Lite TTS (~150 chars per 10s speech)
  const tts = extractStandardTab(extractSection(doc, '## Gemini 3.8 Flash-Lite TTS'));
  if (tts) {
    const matches = [...tts.matchAll(/Equivalent to\s*\$(\d+(?:\.\d+)?)\s*per\s*10s audio/gi)];
    if (matches.length > 0) {
      const isPromo2026 = Date.now() <= Date.UTC(2026, 11, 31, 23, 59, 59);
      const picked = isPromo2026 ? matches[0] : (matches[1] ?? matches[0]);
      const per10s = Number(picked[1]);
      if (Number.isFinite(per10s) && per10s > 0) {
        next.ttsPer1KChars = Number(((per10s / 150) * 1000).toFixed(4));
      }
    }
  }

  return next;
}

export async function refreshLivePricing(): Promise<PricingConfig> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    const current = getPricingConfig();
    try {
      const res = await fetch(GEMINI_PRICING_URL, {
        headers: { Accept: 'text/plain, text/html' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const doc = await res.text();
      const parsed = parseLiveGeminiPricing(doc, { ...DEFAULT_PRICING, ...current });
      return savePricingConfig(parsed);
    } catch (err) {
      console.warn(
        '[Pricing] Could not refresh live Gemini pricing from internet, using cached/default rates:',
        err instanceof Error ? err.message : String(err),
      );
      return current;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

export async function ensureFreshPricing(): Promise<PricingConfig> {
  const current = getPricingConfig();
  const syncedMs = current.lastSyncedAt ? Date.parse(current.lastSyncedAt) : 0;
  if (!syncedMs || Date.now() - syncedMs > PRICING_TTL_MS) {
    return refreshLivePricing();
  }
  return current;
}

export function tierFromUsd(usd: number): CostTier {
  if (usd <= 0) return '$0';
  if (usd < 0.05) return '$';
  if (usd < 0.25) return '$$';
  return '$$$';
}

export function estimateTextTokensCost(
  inputTokens: number,
  outputTokens: number,
  pricing: PricingConfig = getPricingConfig(),
): number {
  const inCost = (inputTokens / 1_000_000) * pricing.geminiFlashInputPer1M;
  const outCost = (outputTokens / 1_000_000) * pricing.geminiFlashOutputPer1M;
  return Number((inCost + outCost).toFixed(5));
}

export function estimateImageCost(
  count: number,
  imageTier: ImageModelTier,
  pricing: PricingConfig = getPricingConfig(),
): number {
  const rate = imageTier === 'pro' ? pricing.imageProPerImage : pricing.imageStandardPerImage;
  return Number((count * rate).toFixed(4));
}

export function estimateTtsCost(
  charCount: number,
  pricing: PricingConfig = getPricingConfig(),
): number {
  return Number(((charCount / 1000) * pricing.ttsPer1KChars).toFixed(4));
}

export function estimateStageActions(project: VideoProject): Record<string, StepCostEstimate> {
  const pricing = getPricingConfig();
  const styles = listStyles();
  const activeStyle = styles.find((s) => s.id === project.styleId) ?? styles[0];
  const sceneCount = Math.max(1, project.scenes.length);
  const totalChars = project.scenes.reduce((acc, s) => acc + s.narration.length, 0) || 400;
  const scene1 = project.scenes[0];
  const scene1NeedsTts = scene1 ? !isSceneAudioValid(project, scene1) : true;
  const scene1Chars = scene1NeedsTts ? (scene1?.narration.length ?? 100) : 0;

  const pendingStoryboardScenes = project.scenes.filter((s) =>
    isSceneStoryboardStale(project, s, activeStyle),
  );
  const pendingStoryboardCount = pendingStoryboardScenes.length;

  const remainingScenes = project.scenes.filter((s, idx) =>
    idx === 0
      ? project.scene1Approved && isSceneRenderStale(project, s, activeStyle)
      : isSceneRenderStale(project, s, activeStyle),
  );
  const remainingTtsChars = remainingScenes
    .filter((s) => !isSceneAudioValid(project, s))
    .reduce((acc, s) => acc + s.narration.length, 0);

  const refineEst = estimateTextTokensCost(800, 1400, pricing);
  const storyboardEst =
    project.engine === 'lemo_opuscar'
      ? estimateTextTokensCost(1500 * sceneCount, 2200 * sceneCount, pricing)
      : estimateImageCost(sceneCount, project.imageTier, pricing);
  const storyboardRemainingEst =
    project.engine === 'lemo_opuscar'
      ? estimateTextTokensCost(1500 * pendingStoryboardCount, 2200 * pendingStoryboardCount, pricing)
      : estimateImageCost(pendingStoryboardCount, project.imageTier, pricing);

  const scene1RenderEst = estimateTtsCost(scene1Chars, pricing);
  const remainingRenderEst = estimateTtsCost(remainingTtsChars, pricing);
  const totalTtsEst = estimateTtsCost(totalChars, pricing);

  return {
    refine: {
      tier: '$',
      estimatedUsd: refineEst,
      label: 'Idea Refine & Script',
    },
    storyboard: {
      tier:
        project.engine === 'lemo_opuscar'
          ? '$'
          : project.imageTier === 'pro'
            ? '$$'
            : '$',
      estimatedUsd: storyboardEst,
      label: project.engine === 'lemo_opuscar' ? 'Generate Scene Code' : 'Generate Storyboard',
    },
    storyboardRemaining: {
      tier:
        pendingStoryboardCount === 0
          ? '$0'
          : project.engine === 'lemo_opuscar'
            ? '$'
            : project.imageTier === 'pro'
              ? '$$'
              : '$',
      estimatedUsd: storyboardRemainingEst,
      label: `Update ${pendingStoryboardCount} Scenes`,
    },
    scene1Gate: {
      tier: scene1RenderEst > 0 ? '$' : '$0',
      estimatedUsd: Number(scene1RenderEst.toFixed(4)),
      label: 'Render Scene 1 Preview',
    },
    remainingScenes: {
      tier: remainingRenderEst > 0 ? '$' : '$0',
      estimatedUsd: Number(remainingRenderEst.toFixed(4)),
      label: `Render Remaining ${remainingScenes.length} Scenes`,
    },
    stitch: {
      tier: '$0',
      estimatedUsd: 0,
      label: 'FFmpeg Stitch + Free Captions',
    },
    ttsAll: {
      tier: '$',
      estimatedUsd: totalTtsEst,
      label: 'All Scene Voiceovers',
    },
  };
}

export function appendCostLog(
  project: VideoProject,
  entry: Omit<ProjectCostLog, 'id' | 'timestamp'>,
): VideoProject {
  const log: ProjectCostLog = {
    ...entry,
    id: crypto.randomUUID().slice(0, 8),
    timestamp: new Date().toISOString(),
  };
  const costLogs = [...project.costLogs, log];
  const actualTotalUsd = Number(
    costLogs.reduce((sum, item) => sum + item.actualUsd, 0).toFixed(5),
  );
  return {
    ...project,
    costLogs,
    actualTotalUsd,
  };
}
