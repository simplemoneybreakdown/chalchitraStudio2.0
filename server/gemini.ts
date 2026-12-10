import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AspectRatio, ImageModelTier, SceneItem, VisualStylePreset } from '../src/types.ts';
import {
  estimateImageCost,
  estimateTextTokensCost,
  estimateTtsCost,
} from './pricing.ts';

function getClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is missing. Set it in Settings > Secrets or local .env.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is missing. Set it in Settings > Secrets or local .env.');
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key rejected or lacks permission. Check GEMINI_API_KEY in Settings > Secrets (or local .env).',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Quota limit reached (429). Paid image models require a billing-enabled GEMINI_API_KEY in Settings > Secrets, or switch Engine to Lemo-Opuscar ($0 video).',
    };
  }
  return { status: 500, message: msg };
}

export interface RefinedScriptResult {
  title: string;
  refinedConcept: string;
  hookLine: string;
  scenes: Array<{
    title: string;
    durationSec: number;
    narration: string;
    visualPrompt: string;
    motionDirection: string;
  }>;
  inputTokens: number;
  outputTokens: number;
  actualUsd: number;
}

export async function refineIdeaAndScript(params: {
  rawIdea: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  engine: string;
}): Promise<RefinedScriptResult> {
  const ai = getClient();
  const avgSceneSec = params.targetDurationSec > 90 ? 10 : 7;
  const desiredScenes = Math.max(3, Math.min(30, Math.round(params.targetDurationSec / avgSceneSec)));

  const systemInstruction = `You are an expert non-lip-sync video director and scriptwriter.
Transform the user's raw video idea into a punchy, coherent voiceover-led video plan.
CRITICAL RULES:
- Do NOT write talking-head or lip-sync shots. Focus on atmospheric environments, objects, silhouettes, data/diagrams, or over-the-shoulder/scenic action.
- Split the script into ${desiredScenes} scenes totaling roughly ${params.targetDurationSec} seconds (each scene 4 to 15 seconds).
- Keep narration crisp (~2.2 words per second so voiceover fits comfortably in durationSec).
- visualPrompt must describe the visual scene clearly without baked-in garbled text.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Raw Video Idea: ${params.rawIdea}\nAspect Ratio: ${params.aspectRatio}\nTarget Duration: ${params.targetDurationSec}s\nEngine: ${params.engine}\n\nYou MUST return a non-empty scenes array with ${desiredScenes} scenes.`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        required: ['title', 'refinedConcept', 'hookLine', 'scenes'],
        properties: {
          title: { type: Type.STRING, description: 'Short punchy project title.' },
          refinedConcept: { type: Type.STRING, description: '2-3 sentence refined angle and storytelling arc.' },
          hookLine: { type: Type.STRING, description: 'Opening hook sentence to grab viewers in first 3 seconds.' },
          scenes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['title', 'durationSec', 'narration', 'visualPrompt', 'motionDirection'],
              properties: {
                title: { type: Type.STRING },
                durationSec: { type: Type.INTEGER },
                narration: { type: Type.STRING },
                visualPrompt: { type: Type.STRING },
                motionDirection: { type: Type.STRING },
              },
            },
          },
        },
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  const cleanJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!cleanJson) {
    throw new Error('Gemini returned an empty response while building the script. Please try again.');
  }

  const parsed = JSON.parse(cleanJson) as Omit<
    RefinedScriptResult,
    'inputTokens' | 'outputTokens' | 'actualUsd'
  >;

  const scenes = Array.isArray(parsed.scenes) ? parsed.scenes.filter((s) => s && (s.narration || s.visualPrompt)) : [];
  if (scenes.length === 0) {
    throw new Error('Model did not return any scenes in the script output. Please retry.');
  }

  const inputTokens = response.usageMetadata?.promptTokenCount ?? 500;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 800;

  return {
    ...parsed,
    scenes,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function generateCustomStylePreset(prompt: string): Promise<{
  preset: Omit<VisualStylePreset, 'id' | 'isBuiltIn' | 'createdAt'>;
  inputTokens: number;
  outputTokens: number;
  actualUsd: number;
}> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Create a reusable visual style guide for a non-lip-sync video generator based on: "${prompt}"`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: { type: Type.STRING },
          visualPromptPrefix: { type: Type.STRING },
          colorPalette: { type: Type.STRING },
          cameraLanguage: { type: Type.STRING },
          lemoStyleGuide: { type: Type.STRING },
        },
      },
    },
  });

  const preset = JSON.parse((response.text ?? '{}').trim()) as Omit<
    VisualStylePreset,
    'id' | 'isBuiltIn' | 'createdAt'
  >;
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 200;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 300;
  return {
    preset,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function generateStoryboardImage(params: {
  scene: SceneItem;
  stylePrefix: string;
  cameraLanguage: string;
  aspectRatio: AspectRatio;
  imageTier: ImageModelTier;
}): Promise<{ buffer: Buffer; mimeType: string; model: string; actualUsd: number }> {
  const ai = getClient();
  const model = params.imageTier === 'pro' ? 'gemini-nano-banana-3' : 'gemini-3.1-flash-lite-image';

  const fullPrompt = `${params.stylePrefix}. ${params.cameraLanguage}. Scene: ${params.scene.visualPrompt}. Composition strictly framed for ${params.aspectRatio}. No text watermarks.`;

  const config: Record<string, unknown> = {
    imageConfig:
      params.imageTier === 'pro'
        ? { aspectRatio: params.aspectRatio, imageSize: '1K' }
        : { aspectRatio: params.aspectRatio },
  };

  const response = await ai.models.generateContent({
    model,
    contents: { parts: [{ text: fullPrompt }] },
    config,
  });

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.thought) continue;
    if (part.inlineData?.data) {
      return {
        buffer: Buffer.from(part.inlineData.data, 'base64'),
        mimeType: part.inlineData.mimeType ?? 'image/png',
        model,
        actualUsd: estimateImageCost(1, params.imageTier),
      };
    }
  }
  throw new Error('Image model returned no image data.');
}

export async function generateLemoSceneHtml(params: {
  scene: SceneItem;
  styleGuide: string;
  aspectRatio: AspectRatio;
  concept: string;
}): Promise<{ html: string; inputTokens: number; outputTokens: number; actualUsd: number }> {
  const ai = getClient();
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;

  const systemInstruction = `You are a Lemo-Opuscar programmatic motion-graphics director.
Output ONLY a complete, self-contained HTML5 document (no markdown fences, no commentary) with an inline <script> that renders a crisp animated scene onto a full-bleed <canvas id="stage" width="${width}" height="${height}">.
STRICT CONTRACT:
1. Define \`window.render = function(t, duration) { ... }\` where \`t\` is current time in seconds (0 <= t <= duration).
2. Rendering MUST be 100% deterministic from \`t\` and \`duration\` (never rely on Date.now() or requestAnimationFrame for frame output, though you may call \`window.render(0, ${params.scene.durationSec})\` once on load so the preview works in an iframe!).
3. Zero external network assets (no CDN fonts, no external images). Use crisp canvas vector geometry, gradients, eased progress curves, typography, diagrams, and particle motion matching the Style Guide.
4. Keep text legible, well-padded inside safe margins, and aligned with the scene narration.`;

  const userPrompt = `Project Concept: ${params.concept}
Style Guide: ${params.styleGuide}
Canvas: ${width}x${height} (${params.aspectRatio})
Scene ${params.scene.index + 1}: "${params.scene.title}" (${params.scene.durationSec}s)
Narration: "${params.scene.narration}"
Visual Direction: ${params.scene.visualPrompt}
Motion Direction: ${params.scene.motionDirection}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  const html = stripHtmlFences(response.text ?? '');
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 600;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 1500;
  return {
    html,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function fixLemoSceneHtml(params: {
  brokenHtml: string;
  errorMessage: string;
  aspectRatio: AspectRatio;
}): Promise<{ html: string; inputTokens: number; outputTokens: number; actualUsd: number }> {
  const ai = getClient();
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const height = params.aspectRatio === '16:9' ? 720 : 1280;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Fix this HTML5 canvas scene (${width}x${height}) that threw an error during headless render.
Error: ${params.errorMessage}
Broken HTML:
${params.brokenHtml}

Return ONLY the fixed complete HTML document (no markdown fences). Ensure window.render(t, duration) is defined and error-free.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  const html = stripHtmlFences(response.text ?? '');
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 1200;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 1200;
  return {
    html,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function generateSceneVoiceover(params: {
  text: string;
  voiceName: string;
  voiceStyle: string;
}): Promise<{ wavBuffer: Buffer; actualUsd: number }> {
  const ttsAi = getTtsClient();
  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: params.text,
            speechMetadata: {
              style: params.voiceStyle || 'Clear, engaging documentary narrator',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceName || 'Kore',
          },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('TTS returned no audio data.');
  }
  return {
    wavBuffer: Buffer.from(base64Audio, 'base64'),
    actualUsd: estimateTtsCost(params.text.length),
  };
}

function stripHtmlFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:html)?\s*([\s\S]*?)\s*```/i);
  return (match ? match[1] : trimmed).trim();
}
