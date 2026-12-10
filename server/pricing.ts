import crypto from 'crypto';
import type {
  CostTier,
  ImageModelTier,
  PricingConfig,
  ProjectCostLog,
  StepCostEstimate,
  VideoProject,
} from '../src/types.ts';
import { getPricingConfig } from './storage.ts';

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
  const sceneCount = Math.max(1, project.scenes.length);
  const totalChars = project.scenes.reduce((acc, s) => acc + s.narration.length, 0) || 400;
  const scene1 = project.scenes[0];
  const scene1Chars = scene1?.narration.length ?? 100;
  const remainingScenes = project.scenes.slice(1);
  const remainingChars = remainingScenes.reduce((acc, s) => acc + s.narration.length, 0);

  const refineEst = estimateTextTokensCost(800, 1400, pricing);
  const storyboardEst =
    project.engine === 'lemo_opuscar'
      ? estimateTextTokensCost(1500 * sceneCount, 2200 * sceneCount, pricing)
      : estimateImageCost(sceneCount, project.imageTier, pricing);

  const scene1RenderEst = estimateTtsCost(scene1Chars, pricing);
  const remainingRenderEst = estimateTtsCost(remainingChars, pricing);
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
    scene1Gate: {
      tier: '$',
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
