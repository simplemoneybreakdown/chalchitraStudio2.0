import type {
  PricingConfig,
  StepCostEstimate,
  SystemCapabilities,
  VideoProject,
  VisualStylePreset,
} from './types.ts';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => request<SystemCapabilities>('/api/health'),
  previewVoice: (voiceName: string, voiceStyle: string) =>
    request<{ audioUrl: string; cached: boolean }>('/api/voice-preview', {
      method: 'POST',
      body: JSON.stringify({ voiceName, voiceStyle }),
    }),
  getPricing: () => request<PricingConfig>('/api/pricing'),
  savePricing: (cfg: PricingConfig) =>
    request<PricingConfig>('/api/pricing', { method: 'PUT', body: JSON.stringify(cfg) }),

  listStyles: () => request<VisualStylePreset[]>('/api/styles'),
  saveStyle: (payload: Partial<VisualStylePreset> & { generateFromPrompt?: string }) =>
    request<{ style: VisualStylePreset; styles: VisualStylePreset[]; costUsd: number }>(
      '/api/styles',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteStyle: (id: string) =>
    request<{ styles: VisualStylePreset[] }>(`/api/styles/${id}`, { method: 'DELETE' }),

  listProjects: () => request<VideoProject[]>('/api/projects'),
  createProject: (payload: Partial<VideoProject>) =>
    request<VideoProject>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  updateProject: (id: string, patch: Partial<VideoProject>) =>
    request<VideoProject>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  getEstimates: (id: string) =>
    request<Record<string, StepCostEstimate>>(`/api/projects/${id}/estimates`),

  refineIdea: (
    id: string,
    payload: { rawIdea: string; aspectRatio: string; targetDurationSec: number; engine: string },
  ) => request<VideoProject>(`/api/projects/${id}/refine`, { method: 'POST', body: JSON.stringify(payload) }),

  generateStoryboard: (id: string, sceneId?: string) =>
    request<VideoProject>(`/api/projects/${id}/storyboard`, {
      method: 'POST',
      body: JSON.stringify(sceneId ? { sceneId } : {}),
    }),

  fixLemoScene: (id: string, sceneId: string) =>
    request<VideoProject>(`/api/projects/${id}/fix-lemo`, {
      method: 'POST',
      body: JSON.stringify({ sceneId }),
    }),

  renderScene: (id: string, sceneIndex: number) =>
    request<VideoProject>(`/api/projects/${id}/render-scene`, {
      method: 'POST',
      body: JSON.stringify({ sceneIndex }),
    }),

  approveScene1: (id: string) =>
    request<VideoProject>(`/api/projects/${id}/approve-scene1`, { method: 'POST' }),

  renderRemaining: (id: string) =>
    request<VideoProject>(`/api/projects/${id}/render-remaining`, { method: 'POST' }),

  stitchFinal: (id: string, subtitlesEnabled: boolean) =>
    request<VideoProject>(`/api/projects/${id}/stitch`, {
      method: 'POST',
      body: JSON.stringify({ subtitlesEnabled }),
    }),
};

export function mediaUrl(projectId: string, fileName?: string): string | undefined {
  if (!fileName) return undefined;
  return `/media/${encodeURIComponent(projectId)}/${encodeURIComponent(fileName)}`;
}

export function formatUsd(amount: number): string {
  if (amount <= 0) return '$0.00';
  if (amount < 0.01) return `~$${amount.toFixed(4)}`;
  return `~$${amount.toFixed(2)}`;
}
