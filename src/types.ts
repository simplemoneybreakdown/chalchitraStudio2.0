export type AspectRatio = '16:9' | '9:16';

export type VideoEngine = 'motion_stills' | 'lemo_opuscar';

export type ImageModelTier = 'standard' | 'pro';

export type CostTier = '$0' | '$' | '$$' | '$$$';

export type PipelineStage =
  | 'setup'
  | 'script'
  | 'style'
  | 'storyboard'
  | 'scene1_gate'
  | 'render';

export interface VisualStylePreset {
  id: string;
  name: string;
  description: string;
  visualPromptPrefix: string;
  colorPalette: string;
  cameraLanguage: string;
  lemoStyleGuide: string;
  isBuiltIn: boolean;
  createdAt: string;
}

export type SceneStatus =
  | 'pending'
  | 'frame_ready'
  | 'code_ready'
  | 'rendering'
  | 'ready'
  | 'error';

export interface SceneItem {
  id: string;
  index: number;
  title: string;
  durationSec: number;
  narration: string;
  visualPrompt: string;
  motionDirection: string;
  storyboardImageFile?: string;
  lemoHtmlCode?: string;
  audioFile?: string;
  audioDurationSec?: number;
  videoClipFile?: string;
  previewMuxFile?: string;
  status: SceneStatus;
  error?: string;
}

export interface ProjectCostLog {
  id: string;
  step: string;
  model: string;
  tier: CostTier;
  estimatedUsd: number;
  actualUsd: number;
  inputTokens?: number;
  outputTokens?: number;
  timestamp: string;
}

export interface VideoProject {
  id: string;
  title: string;
  rawIdea: string;
  refinedConcept: string;
  hookLine: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  engine: VideoEngine;
  imageTier: ImageModelTier;
  voiceName: string;
  voiceStyle: string;
  styleId: string;
  customStylePrompt: string;
  currentStage: PipelineStage;
  scenes: SceneItem[];
  scene1Approved: boolean;
  subtitlesEnabled: boolean;
  finalVideoFile?: string;
  srtFile?: string;
  actualTotalUsd: number;
  costLogs: ProjectCostLog[];
  createdAt: string;
  updatedAt: string;
}

export interface PricingConfig {
  geminiFlashInputPer1M: number;
  geminiFlashOutputPer1M: number;
  imageStandardPerImage: number;
  imageProPerImage: number;
  ttsPer1KChars: number;
}

export interface SystemCapabilities {
  hasGeminiKey: boolean;
  ffmpeg: boolean;
  ffprobe: boolean;
  browserPath: string | null;
}

export interface StepCostEstimate {
  tier: CostTier;
  estimatedUsd: number;
  label: string;
}
