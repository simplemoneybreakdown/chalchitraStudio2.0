import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AspectRatio,
  FailoverChainRow,
  FailoverChainState,
  FailoverModelId,
  FailoverStatusRow,
  ImageModelTier,
  KeySlotInfo,
  SceneItem,
  VisualStylePreset,
} from '../src/types.ts';
import {
  estimateImageCost,
  estimateTextTokensCost,
  estimateTtsCost,
} from './pricing.ts';
import { getStoredFailoverRows, saveStoredFailoverRows } from './storage.ts';

export const HYDROGEN_MODEL: FailoverModelId = 'gemini-4-hydrogen';
export const FLASH_LITE_MODEL: FailoverModelId = 'gemini-3.5-flash-lite';

interface InternalKeySlot extends KeySlotInfo {
  apiKey: string;
}

interface CooldownEntry {
  until: number;
  reason: string;
}

const cooldownMap = new Map<string, CooldownEntry>();

function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return 'Not configured';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function discoverInternalKeySlots(): InternalKeySlot[] {
  const slots: InternalKeySlot[] = [];
  const seenKeys = new Set<string>();

  const pushIfValid = (id: string, label: string, envVar: string, rawVal?: string) => {
    const val = (rawVal ?? '').trim();
    if (!val || seenKeys.has(val)) return;
    seenKeys.add(val);
    slots.push({
      id,
      label,
      envVar,
      maskedKey: maskSecret(val),
      configured: true,
      apiKey: val,
    });
  };

  pushIfValid('GEMINI_API_KEY', 'Google Key #1 (Primary)', 'GEMINI_API_KEY', process.env.GEMINI_API_KEY);

  for (let i = 2; i <= 10; i++) {
    const envName = `GEMINI_API_KEY_${i}`;
    pushIfValid(envName, `Google Key #${i}`, envName, process.env[envName]);
  }

  const extraList = (process.env.GEMINI_API_KEYS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  extraList.forEach((keyVal, idx) => {
    const slotNum = slots.length + 1;
    pushIfValid(`GEMINI_API_KEYS_${idx + 1}`, `Google Key #${slotNum}`, 'GEMINI_API_KEYS', keyVal);
  });

  if (slots.length === 0) {
    slots.push({
      id: 'GEMINI_API_KEY',
      label: 'Google Key #1 (Primary)',
      envVar: 'GEMINI_API_KEY',
      maskedKey: 'Missing',
      configured: false,
      apiKey: '',
    });
  }

  return slots;
}

export function getKeySlotInfos(): KeySlotInfo[] {
  return discoverInternalKeySlots().map(({ apiKey: _secret, ...pub }) => pub);
}

export function getConfiguredKeyCount(): number {
  return discoverInternalKeySlots().filter((s) => s.configured).length;
}

function getDefaultChainRows(slots: KeySlotInfo[]): FailoverChainRow[] {
  const rows: FailoverChainRow[] = [];
  let idx = 1;
  for (const slot of slots) {
    rows.push({
      id: `row-${idx++}`,
      keySlotId: slot.id,
      model: HYDROGEN_MODEL,
      enabled: true,
    });
  }
  for (const slot of slots) {
    rows.push({
      id: `row-${idx++}`,
      keySlotId: slot.id,
      model: FLASH_LITE_MODEL,
      enabled: true,
    });
  }
  return rows;
}

function getEffectiveChainRows(): FailoverChainRow[] {
  const slots = getKeySlotInfos();
  const stored = getStoredFailoverRows();
  if (!stored || stored.length === 0) {
    return getDefaultChainRows(slots);
  }
  return stored.map((row, idx) => ({
    id: row.id || `row-${idx + 1}`,
    keySlotId: row.keySlotId || 'GEMINI_API_KEY',
    model: row.model === FLASH_LITE_MODEL ? FLASH_LITE_MODEL : HYDROGEN_MODEL,
    enabled: row.enabled !== false,
  }));
}

function cooldownKey(slotId: string, model: string): string {
  return `${slotId}::${model}`;
}

export function getFailoverChainState(): FailoverChainState {
  const slots = getKeySlotInfos();
  const slotMap = new Map(slots.map((s) => [s.id, s]));
  const rows = getEffectiveChainRows();
  const now = Date.now();

  const statusRows: FailoverStatusRow[] = rows.map((row) => {
    const slot = slotMap.get(row.keySlotId);
    const cd = cooldownMap.get(cooldownKey(row.keySlotId, row.model));
    const remainingMs = cd ? Math.max(0, cd.until - now) : 0;
    if (cd && remainingMs === 0) {
      cooldownMap.delete(cooldownKey(row.keySlotId, row.model));
    }
    return {
      ...row,
      configured: Boolean(slot?.configured),
      coolingDown: remainingMs > 0,
      cooldownRemainingSec: Math.ceil(remainingMs / 1000),
      cooldownReason: remainingMs > 0 ? cd?.reason : undefined,
    };
  });

  return {
    slots,
    rows: statusRows,
    updatedAt: new Date().toISOString(),
  };
}

export function updateFailoverChainRows(inputRows: FailoverChainRow[]): FailoverChainState {
  const sanitized: FailoverChainRow[] = inputRows
    .filter((r) => r && typeof r.keySlotId === 'string')
    .map((r) => ({
      id: (r.id && r.id.trim()) || `row-${crypto.randomUUID().slice(0, 6)}`,
      keySlotId: r.keySlotId.trim(),
      model: r.model === FLASH_LITE_MODEL ? FLASH_LITE_MODEL : HYDROGEN_MODEL,
      enabled: r.enabled !== false,
    }));

  saveStoredFailoverRows(sanitized);
  return getFailoverChainState();
}

export function clearFailoverCooldowns(): FailoverChainState {
  cooldownMap.clear();
  return getFailoverChainState();
}

function createClientForKey(apiKey: string, v1beta = false): GoogleGenAI {
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing. Set it in Settings > Secrets or local .env.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(v1beta ? { apiVersion: 'v1beta' } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const RETRYABLE_PATTERNS = [
  '503',
  'UNAVAILABLE',
  'high demand',
  'overloaded',
  'Service Unavailable',
  '502',
  '504',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'socket hang up',
  'fetch failed',
];

export interface GeminiErrorContext {
  model?: string;
  operation?: string;
}

interface ParsedGeminiError {
  status?: number;
  upstreamStatus?: string;
  detail: string;
  quotaMetrics: string[];
  retryDelaySec?: number;
  isPaidOnlyLimitZero: boolean;
  isDailyExhausted: boolean;
  isRateLimit429: boolean;
  isTransient5xx: boolean;
}

function extractErrorStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.status === 'number') return record.status;
    if (typeof record.statusCode === 'number') return record.statusCode;
  }
  return undefined;
}

function attachGeminiContext(err: unknown, ctx: GeminiErrorContext): void {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (ctx.model) record.geminiModel = ctx.model;
    if (ctx.operation) record.geminiOperation = ctx.operation;
  }
}

function parseGeminiError(err: unknown): ParsedGeminiError {
  const status = extractErrorStatus(err);
  const rawMsg = err instanceof Error ? err.message : String(err);

  let detail = rawMsg.trim();
  let upstreamStatus: string | undefined;
  let parsedCode: number | undefined = status;
  let retryDelaySec: number | undefined;
  let quotaSignals = rawMsg;
  const quotaMetrics: string[] = [];

  // Try to extract structured JSON payload from @google/genai error message
  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{
            retryDelay?: string;
            violations?: Array<{
              quotaId?: string;
              quotaMetric?: string;
              quotaValue?: string;
            }>;
          }>;
        };
      };
      if (parsed.error) {
        if (typeof parsed.error.code === 'number') parsedCode = parsed.error.code;
        if (typeof parsed.error.status === 'string') upstreamStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          detail = parsed.error.message.trim();
        }
        for (const d of parsed.error.details ?? []) {
          if (typeof d.retryDelay === 'string') {
            const m = d.retryDelay.match(/(\d+(?:\.\d+)?)/);
            if (m) retryDelaySec = Math.ceil(Number(m[1]));
          }
          for (const v of d.violations ?? []) {
            quotaSignals += ` ${v.quotaId ?? ''} ${v.quotaMetric ?? ''}`;
            const label = [v.quotaMetric, v.quotaId, v.quotaValue ? `limit=${v.quotaValue}` : '']
              .filter(Boolean)
              .join(' ');
            if (label && !quotaMetrics.includes(label)) {
              quotaMetrics.push(label);
            }
          }
        }
      }
    } catch {
      // Non-JSON message, keep rawMsg
    }
  }

  if (!retryDelaySec) {
    const retryMatch = detail.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
    if (retryMatch) {
      retryDelaySec = Math.ceil(Number(retryMatch[1]));
    }
  }

  // Collapse multi-line whitespace while preserving full quota metric details
  detail = detail
    .replace(/For more information on this error, head to: https?:\/\/\S+\s*/gi, '')
    .replace(/To monitor your current usage, head to: https?:\/\/\S+\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (detail.length > 900) {
    detail = `${detail.slice(0, 897)}...`;
  }

  if (quotaMetrics.length > 0 && !detail.includes(quotaMetrics[0])) {
    detail = `${detail} [Quota: ${quotaMetrics.join('; ')}]`;
  }

  const lowerSignals = `${quotaSignals} ${detail}`.toLowerCase();
  const is429 =
    parsedCode === 429 ||
    upstreamStatus === 'RESOURCE_EXHAUSTED' ||
    rawMsg.includes('RESOURCE_EXHAUSTED') ||
    /\b429\b/.test(rawMsg);

  const isPaidOnlyLimitZero =
    is429 &&
    (/limit:\s*0\b/i.test(lowerSignals) ||
      (lowerSignals.includes('free_tier') && lowerSignals.includes('limit: 0')) ||
      lowerSignals.includes('billing enabled') ||
      lowerSignals.includes('only available to billed'));

  const isDailyExhausted =
    is429 &&
    !isPaidOnlyLimitZero &&
    (lowerSignals.includes('perday') ||
      lowerSignals.includes('per_day') ||
      lowerSignals.includes('daily'));

  const isRateLimit429 = is429 && !isPaidOnlyLimitZero && !isDailyExhausted;

  const isTransient5xx =
    parsedCode === 502 ||
    parsedCode === 503 ||
    parsedCode === 504 ||
    upstreamStatus === 'UNAVAILABLE' ||
    RETRYABLE_PATTERNS.some((p) => lowerSignals.includes(p.toLowerCase()));

  return {
    status: parsedCode,
    upstreamStatus,
    detail,
    quotaMetrics,
    retryDelaySec,
    isPaidOnlyLimitZero,
    isDailyExhausted,
    isRateLimit429,
    isTransient5xx,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withGeminiRetry<T>(
  operationName: string,
  model: string,
  fn: () => Promise<T>,
  max503Retries = 3,
  max429Retries = 2,
): Promise<T> {
  let attempt503 = 0;
  let attempt429 = 0;

  while (true) {
    try {
      return await fn();
    } catch (err) {
      attachGeminiContext(err, { model, operation: operationName });
      const info = parseGeminiError(err);

      if (info.isRateLimit429 && attempt429 < max429Retries) {
        attempt429 += 1;
        const suggestedMs = info.retryDelaySec
          ? Math.min(35000, Math.max(4000, info.retryDelaySec * 1000 + 800))
          : attempt429 === 1
            ? 12000
            : 24000;
        console.warn(
          `[Gemini Retry] ${operationName} (${model}) hit 429 rate limit. Waiting ${suggestedMs}ms before retry ${attempt429}/${max429Retries}...`,
        );
        await sleep(suggestedMs);
        continue;
      }

      if (info.isTransient5xx && attempt503 < max503Retries) {
        const baseMs = 1500 * Math.pow(2, attempt503); // 1.5s, 3s, 6s
        const jitterMs = Math.floor(Math.random() * 450);
        const delayMs = baseMs + jitterMs;
        attempt503 += 1;
        console.warn(
          `[Gemini Retry] ${operationName} (${model}) failed (${info.detail.slice(0, 100)}). Retrying ${attempt503}/${max503Retries} in ${delayMs}ms...`,
        );
        await sleep(delayMs);
        continue;
      }

      throw err;
    }
  }
}

async function runWithFailoverChain<T>(params: {
  operationName: string;
  preferLiteFirst?: boolean;
  callModel: (ai: GoogleGenAI, model: FailoverModelId) => Promise<T>;
}): Promise<{ result: T; modelUsed: string }> {
  const { operationName, preferLiteFirst, callModel } = params;
  const slots = discoverInternalKeySlots();
  const configuredSlots = slots.filter((s) => s.configured);
  if (configuredSlots.length === 0) {
    throw new Error('GEMINI_API_KEY is missing. Set it in Settings > Secrets or local .env.');
  }
  const slotMap = new Map(configuredSlots.map((s) => [s.id, s]));

  let candidates = getEffectiveChainRows().filter((r) => r.enabled && slotMap.has(r.keySlotId));
  if (candidates.length === 0) {
    candidates = getDefaultChainRows(configuredSlots);
  }

  if (preferLiteFirst) {
    const liteRows = candidates.filter((r) => r.model === FLASH_LITE_MODEL);
    const otherRows = candidates.filter((r) => r.model !== FLASH_LITE_MODEL);
    candidates = [...liteRows, ...otherRows];
  }

  const now = Date.now();
  const readyCandidates = candidates.filter((r) => {
    const cd = cooldownMap.get(cooldownKey(r.keySlotId, r.model));
    return !cd || cd.until <= now;
  });

  let queue = readyCandidates;
  if (queue.length === 0) {
    // All rows are cooling down — pick the one whose cooldown expires earliest
    const sorted = [...candidates].sort((a, b) => {
      const aUntil = cooldownMap.get(cooldownKey(a.keySlotId, a.model))?.until ?? 0;
      const bUntil = cooldownMap.get(cooldownKey(b.keySlotId, b.model))?.until ?? 0;
      return aUntil - bUntil;
    });
    queue = sorted.slice(0, 1);
  }

  const multiKey = configuredSlots.length > 1;
  let lastErr: unknown;

  for (let i = 0; i < queue.length; i++) {
    const row = queue[i];
    const slot = slotMap.get(row.keySlotId)!;
    const hasMore = i < queue.length - 1;
    const displayModel = multiKey ? `${row.model} (${slot.label})` : row.model;

    try {
      const ai = createClientForKey(slot.apiKey);
      const result = await withGeminiRetry(
        operationName,
        displayModel,
        () => callModel(ai, row.model),
        3,
        hasMore ? 0 : 2,
      );
      return {
        result,
        modelUsed: displayModel,
      };
    } catch (err) {
      lastErr = err;
      const info = parseGeminiError(err);
      const isQuotaOrAuthOrMissing =
        info.isDailyExhausted ||
        info.isRateLimit429 ||
        info.isPaidOnlyLimitZero ||
        info.status === 403 ||
        info.status === 401 ||
        info.status === 404 ||
        info.upstreamStatus === 'NOT_FOUND';

      if (isQuotaOrAuthOrMissing) {
        const cooldownMs =
          info.isDailyExhausted || info.isPaidOnlyLimitZero || info.status === 403
            ? 15 * 60 * 1000
            : Math.max(60_000, (info.retryDelaySec ?? 45) * 1000);
        const reason = info.isDailyExhausted
          ? 'Daily quota reached'
          : info.isPaidOnlyLimitZero
            ? 'Billing required'
            : info.isRateLimit429
              ? 'Rate limit spike'
              : `HTTP ${info.status ?? 'error'}`;
        cooldownMap.set(cooldownKey(row.keySlotId, row.model), {
          until: Date.now() + cooldownMs,
          reason,
        });
      }

      if (!hasMore || !isQuotaOrAuthOrMissing) {
        throw err;
      }

      console.warn(
        `[Failover Chain] ${operationName}: ${displayModel} failed (${info.status ?? 429}). Advancing to next chain row...`,
      );
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All rows in the Failover Chain failed.');
}

function getOrderedConfiguredSlotsForSpecialty(): InternalKeySlot[] {
  const configured = discoverInternalKeySlots().filter((s) => s.configured);
  if (configured.length === 0) {
    throw new Error('GEMINI_API_KEY is missing. Set it in Settings > Secrets or local .env.');
  }
  const slotMap = new Map(configured.map((s) => [s.id, s]));
  const ordered: InternalKeySlot[] = [];
  const seen = new Set<string>();

  for (const row of getEffectiveChainRows()) {
    if (!row.enabled || seen.has(row.keySlotId)) continue;
    const slot = slotMap.get(row.keySlotId);
    if (slot) {
      seen.add(slot.id);
      ordered.push(slot);
    }
  }
  for (const slot of configured) {
    if (!seen.has(slot.id)) {
      ordered.push(slot);
    }
  }
  return ordered;
}

async function runAcrossConfiguredKeys<T>(params: {
  operationName: string;
  model: string;
  v1beta?: boolean;
  fn: (ai: GoogleGenAI) => Promise<T>;
}): Promise<T> {
  const orderedSlots = getOrderedConfiguredSlotsForSpecialty();
  const now = Date.now();
  const ready = orderedSlots.filter((s) => {
    const cd = cooldownMap.get(cooldownKey(s.id, params.model));
    return !cd || cd.until <= now;
  });
  const queue = ready.length > 0 ? ready : orderedSlots.slice(0, 1);
  const multiKey = orderedSlots.length > 1;
  let lastErr: unknown;

  for (let i = 0; i < queue.length; i++) {
    const slot = queue[i];
    const hasMore = i < queue.length - 1;
    const displayModel = multiKey ? `${params.model} (${slot.label})` : params.model;
    try {
      const ai = createClientForKey(slot.apiKey, Boolean(params.v1beta));
      return await withGeminiRetry(
        params.operationName,
        displayModel,
        () => params.fn(ai),
        3,
        hasMore ? 0 : 2,
      );
    } catch (err) {
      lastErr = err;
      const info = parseGeminiError(err);
      const isKeyQuota =
        info.isDailyExhausted ||
        info.isRateLimit429 ||
        info.isPaidOnlyLimitZero ||
        info.status === 403 ||
        info.status === 401;
      if (isKeyQuota) {
        const cooldownMs =
          info.isDailyExhausted || info.isPaidOnlyLimitZero || info.status === 403
            ? 15 * 60 * 1000
            : Math.max(60_000, (info.retryDelaySec ?? 45) * 1000);
        cooldownMap.set(cooldownKey(slot.id, params.model), {
          until: Date.now() + cooldownMs,
          reason: info.isPaidOnlyLimitZero ? 'Billing required' : 'Quota / rate limit',
        });
      }
      if (!hasMore || !isKeyQuota) {
        throw err;
      }
      console.warn(
        `[Key Failover] ${params.operationName} (${displayModel}) hit quota/auth error; trying next Google key slot...`,
      );
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(`${params.operationName} failed across all key slots.`);
}

export function formatGeminiError(
  err: unknown,
  context?: GeminiErrorContext,
): { status: number; message: string } {
  const errRecord = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const model =
    (typeof errRecord.geminiModel === 'string' ? errRecord.geminiModel : undefined) ??
    context?.model;
  const operation =
    (typeof errRecord.geminiOperation === 'string' ? errRecord.geminiOperation : undefined) ??
    context?.operation;

  const info = parseGeminiError(err);
  const whereParts = [operation, model].filter(Boolean);
  const where = whereParts.length > 0 ? ` during ${whereParts.join(' · ')}` : '';
  const detail = info.detail || 'Unknown upstream error';

  if (
    info.status === 403 ||
    info.status === 401 ||
    detail.includes('PERMISSION_DENIED') ||
    detail.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      message: `API key rejected or lacks permission (403)${where}: ${detail}. Check GEMINI_API_KEY in Settings > Secrets (or local .env).`,
    };
  }

  if (info.isPaidOnlyLimitZero) {
    const isImageModel = Boolean(model && (model.includes('image') || model.includes('nano-banana')));
    return {
      status: 429,
      message: isImageModel
        ? `${model} requires a billing-enabled GEMINI_API_KEY in Settings > Secrets (free-tier quota is 0). Add billing or switch Engine to Lemo-Opuscar ($0 video).`
        : `${model ?? 'This model'} requires a billing-enabled GEMINI_API_KEY in Settings > Secrets (free-tier quota is 0): ${detail}`,
    };
  }

  if (info.isDailyExhausted) {
    return {
      status: 429,
      message: `Daily API quota exhausted (429)${where}: ${detail}. Wait for the daily reset or use a billing-enabled GEMINI_API_KEY in Settings > Secrets.`,
    };
  }

  if (info.isRateLimit429) {
    const waitSec = info.retryDelaySec ?? 30;
    return {
      status: 429,
      message: `Rate limit reached (429)${where}: ${detail}. Automatic retries did not clear the spike—wait ~${waitSec}s and click Resume.`,
    };
  }

  if (info.status === 404 || info.upstreamStatus === 'NOT_FOUND' || detail.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: `Model not found or unsupported (404)${where}: ${detail}.`,
    };
  }

  if (info.status === 400 || info.upstreamStatus === 'INVALID_ARGUMENT') {
    return {
      status: 400,
      message: `Invalid request (400)${where}: ${detail}.`,
    };
  }

  if (info.isTransient5xx) {
    return {
      status: 503,
      message: `Model temporarily overloaded (503 UNAVAILABLE)${where} after automatic retries: ${detail}. Completed scenes are saved—click Resume to continue.`,
    };
  }

  return {
    status: 500,
    message: operation ? `${operation} failed: ${detail}` : detail,
  };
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
  modelUsed: string;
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
  const avgSceneSec = params.targetDurationSec > 90 ? 10 : 7;
  const desiredScenes = Math.max(3, Math.min(30, Math.round(params.targetDurationSec / avgSceneSec)));

  const systemInstruction = `You are an expert non-lip-sync video director and scriptwriter.
Transform the user's raw video idea into a punchy, coherent voiceover-led video plan.
CRITICAL RULES:
- Do NOT write talking-head or lip-sync shots. Focus on atmospheric environments, objects, silhouettes, data/diagrams, or over-the-shoulder/scenic action.
- Split the script into ${desiredScenes} scenes totaling roughly ${params.targetDurationSec} seconds (each scene 4 to 15 seconds).
- Keep narration crisp (~2.2 words per second so voiceover fits comfortably in durationSec).
- visualPrompt must describe the visual scene clearly without baked-in garbled text.`;

  const { result: response, modelUsed } = await runWithFailoverChain({
    operationName: 'Script Generation',
    preferLiteFirst: true,
    callModel: (ai, model) =>
      ai.models.generateContent({
        model,
        contents: `Raw Video Idea: ${params.rawIdea}\nAspect Ratio: ${params.aspectRatio}\nTarget Duration: ${params.targetDurationSec}s\nEngine: ${params.engine}\n\nYou MUST return a non-empty scenes array with ${desiredScenes} scenes.`,
        config: {
          systemInstruction,
          ...(model === HYDROGEN_MODEL ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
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
      }),
  });

  const rawText = (response.text ?? '').trim();
  const cleanJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!cleanJson) {
    throw new Error('Gemini returned an empty response while building the script. Please try again.');
  }

  const parsed = JSON.parse(cleanJson) as Omit<
    RefinedScriptResult,
    'modelUsed' | 'inputTokens' | 'outputTokens' | 'actualUsd'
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
    modelUsed,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function generateCustomStylePreset(prompt: string): Promise<{
  preset: Omit<VisualStylePreset, 'id' | 'isBuiltIn' | 'createdAt'>;
  modelUsed: string;
  inputTokens: number;
  outputTokens: number;
  actualUsd: number;
}> {
  const { result: response, modelUsed } = await runWithFailoverChain({
    operationName: 'Custom Style Preset',
    preferLiteFirst: true,
    callModel: (ai, model) =>
      ai.models.generateContent({
        model,
        contents: `Create a reusable visual style guide for a non-lip-sync video generator based on: "${prompt}"`,
        config: {
          ...(model === HYDROGEN_MODEL ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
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
      }),
  });

  const preset = JSON.parse((response.text ?? '{}').trim()) as Omit<
    VisualStylePreset,
    'id' | 'isBuiltIn' | 'createdAt'
  >;
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 200;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 300;
  return {
    preset,
    modelUsed,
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
  const model = params.imageTier === 'pro' ? 'gemini-nano-banana-3' : 'gemini-3.1-flash-lite-image';

  const fullPrompt = `${params.stylePrefix}. ${params.cameraLanguage}. Scene: ${params.scene.visualPrompt}. Composition strictly framed for ${params.aspectRatio}. No text watermarks.`;

  const config: Record<string, unknown> = {
    imageConfig:
      params.imageTier === 'pro'
        ? { aspectRatio: params.aspectRatio, imageSize: '1K' }
        : { aspectRatio: params.aspectRatio },
  };

  const response = await runAcrossConfiguredKeys({
    operationName: `Storyboard Scene ${params.scene.index + 1}`,
    model,
    fn: (ai) =>
      ai.models.generateContent({
        model,
        contents: { parts: [{ text: fullPrompt }] },
        config,
      }),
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
}): Promise<{ html: string; modelUsed: string; inputTokens: number; outputTokens: number; actualUsd: number }> {
  const systemInstruction = `You are a Lemo-Opuscar programmatic motion-graphics director.
Output ONLY a complete, self-contained HTML5 document (no markdown fences, no commentary) with an inline <script> that renders a crisp animated scene onto a full-bleed responsive <canvas id="stage">.
STRICT CONTRACT:
1. CSS: set \`html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }\` and \`#stage { display: block; width: 100vw; height: 100vh; }\`.
2. Responsive sizing: dynamically sync \`canvas.width = window.innerWidth || 1280\` and \`canvas.height = window.innerHeight || 720\` on load, on \`resize\`, and at the start of \`window.render\` when dimensions differ. Compute ALL coordinates, font sizes, margins, and graphics proportionally from \`canvas.width\` and \`canvas.height\` (never hardcode fixed 1280 or 720 pixel layout) so it renders cleanly in BOTH 16:9 landscape and 9:16 vertical!
3. Define \`window.render = function(t, duration) { ... }\` where \`t\` is current time in seconds (0 <= t <= duration).
4. Rendering MUST be 100% deterministic from \`t\` and \`duration\` (never rely on Date.now() or requestAnimationFrame for frame output, though you may call \`window.render(0, ${params.scene.durationSec})\` once on load so the preview works in an iframe!).
5. Zero external network assets (no CDN fonts, no external images). Use crisp canvas vector geometry, gradients, eased progress curves, typography, diagrams, and particle motion matching the Style Guide.
6. Keep text legible, auto-wrapped inside safe padding (at least 6% margin), and aligned with the scene narration.`;

  const userPrompt = `Project Concept: ${params.concept}
Style Guide: ${params.styleGuide}
Current Target Aspect Ratio: ${params.aspectRatio} (make sure layout adapts responsively to any viewport size)
Scene ${params.scene.index + 1}: "${params.scene.title}" (${params.scene.durationSec}s)
Narration: "${params.scene.narration}"
Visual Direction: ${params.scene.visualPrompt}
Motion Direction: ${params.scene.motionDirection}`;

  const { result: response, modelUsed } = await runWithFailoverChain({
    operationName: `Lemo Scene ${params.scene.index + 1} Code`,
    callModel: (ai, model) =>
      ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          ...(model === HYDROGEN_MODEL ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      }),
  });

  const html = stripHtmlFences(response.text ?? '');
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 600;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 1500;
  return {
    html,
    modelUsed,
    inputTokens,
    outputTokens,
    actualUsd: estimateTextTokensCost(inputTokens, outputTokens),
  };
}

export async function fixLemoSceneHtml(params: {
  brokenHtml: string;
  errorMessage: string;
  aspectRatio: AspectRatio;
}): Promise<{ html: string; modelUsed: string; inputTokens: number; outputTokens: number; actualUsd: number }> {
  const { result: response, modelUsed } = await runWithFailoverChain({
    operationName: 'Auto-Fix Lemo Scene',
    callModel: (ai, model) =>
      ai.models.generateContent({
        model,
        contents: `Fix this responsive HTML5 canvas scene (currently ${params.aspectRatio}) that threw an error during headless render.
Error: ${params.errorMessage}
Broken HTML:
${params.brokenHtml}

Return ONLY the fixed complete HTML document (no markdown fences). Ensure <canvas id="stage"> dynamically matches window.innerWidth x window.innerHeight and window.render(t, duration) is defined and error-free.`,
        config: {
          ...(model === HYDROGEN_MODEL ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      }),
  });

  const html = stripHtmlFences(response.text ?? '');
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 1200;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 1200;
  return {
    html,
    modelUsed,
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
  const response = await runAcrossConfiguredKeys({
    operationName: 'Voiceover TTS',
    model: 'gemini-3.8-flash-lite-tts',
    v1beta: true,
    fn: (ttsAi) =>
      ttsAi.models.generateContent({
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
      }),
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
