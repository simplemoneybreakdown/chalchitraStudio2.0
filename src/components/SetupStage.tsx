import { Loader2, RefreshCw, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.ts';
import { isScriptOutdated } from '../lib/pipelineSync.ts';
import type { AspectRatio, ImageModelTier, VideoEngine, VideoProject } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface SetupStageProps {
  project: VideoProject;
  busy: boolean;
  onChange: (patch: Partial<VideoProject>) => void;
  onRefine: () => void;
}

const STARTER_IDEAS = [
  'Why Tokyo vending machines survive earthquakes and power outages',
  'How noise-cancelling headphones actually erase sound waves',
  'The hidden engineering behind 2-minute F1 pit stops',
];

const VOICES = [
  { name: 'Kore', label: 'Kore · Warm & Clear' },
  { name: 'Fenrir', label: 'Fenrir · Deep Documentary' },
  { name: 'Puck', label: 'Puck · Energetic Explainer' },
  { name: 'Charon', label: 'Charon · Calm Authority' },
  { name: 'Zephyr', label: 'Zephyr · Crisp Modern' },
];

export function SetupStage({ project, busy, onChange, onRefine }: SetupStageProps) {
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const engines: Array<{
    id: VideoEngine;
    name: string;
    tier: '$0' | '$';
    summary: string;
  }> = [
    {
      id: 'motion_stills',
      name: 'Motion Stills (Images + Ken Burns)',
      tier: '$',
      summary: 'Generates storyboard frames and animates smooth camera pan/zoom locally with FFmpeg.',
    },
    {
      id: 'lemo_opuscar',
      name: 'Lemo-Opuscar (Code Animation)',
      tier: '$0',
      summary: 'Writes deterministic HTML5 Canvas/SVG scenes rendered locally via Chromium + FFmpeg. Zero video API spend.',
    },
  ];

  const aspects: Array<{ id: AspectRatio; label: string; sub: string }> = [
    { id: '16:9', label: '16:9 Landscape', sub: 'YouTube & Desktop' },
    { id: '9:16', label: '9:16 Vertical', sub: 'Shorts, Reels & TikTok' },
  ];

  const durations = [30, 60, 120, 180, 300];

  const handleVoicePreview = async () => {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await api.previewVoice(project.voiceName, project.voiceStyle);
      setPreviewAudioUrl(`${res.audioUrl}?t=${Date.now()}`);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Could not load voice sample');
    } finally {
      setPreviewLoading(false);
    }
  };

  const scriptOutdated = isScriptOutdated(project);

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">01. Video Idea & Production Engine</h2>
        <p className="mt-1 text-sm text-slate-600">
          Describe any topic or niche. Click the button below and the AI will automatically write your title, opening hook, narrative arc, and scene breakdown. Fields marked <span className="text-rose-600 font-semibold">*</span> are required.
        </p>
      </div>

      {scriptOutdated && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <RefreshCw className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>Duration or Video Idea changed:</strong> Rebuild the script below so story, audio, and scenes match your new length. Your chosen <strong>Visual Style</strong> stays preserved.
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="raw-idea" className="text-sm font-medium text-slate-900">
            Video Idea <span className="text-rose-600">*</span>
          </label>
          <span className="text-xs text-slate-500">Pick a starter or write your own</span>
        </div>
        <textarea
          id="raw-idea"
          rows={4}
          value={project.rawIdea}
          onChange={(e) => onChange({ rawIdea: e.target.value })}
          placeholder="Example: Explain how deep-sea internet cables withstand sharks and ocean pressure..."
          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
        />
        <div className="flex flex-wrap gap-2">
          {STARTER_IDEAS.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => onChange({ rawIdea: idea })}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors text-left"
            >
              {idea}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-200">
        <div className="space-y-2.5">
          <span className="block text-sm font-medium text-slate-900">
            Format & Aspect Ratio <span className="text-rose-600">*</span>
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            {aspects.map((ar) => {
              const active = project.aspectRatio === ar.id;
              return (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => onChange({ aspectRatio: ar.id })}
                  className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-medium whitespace-nowrap">{ar.label}</div>
                  <div className="text-xs text-slate-500">{ar.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="block text-sm font-medium text-slate-900">
              Target Duration <span className="text-rose-600">*</span>
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">15s – 600s (10 min)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {durations.map((sec) => {
              const active = project.targetDurationSec === sec;
              const label = sec >= 60 ? `${sec / 60}m` : `${sec}s`;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChange({ targetDurationSec: sec })}
                  className={`rounded-lg border px-3 py-2 text-center font-mono text-xs tabular-nums transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/60 font-semibold text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <label className="flex items-center gap-1.5 text-xs text-slate-600 ml-auto">
              <span>Custom</span>
              <input
                type="number"
                min={15}
                max={600}
                value={project.targetDurationSec}
                onChange={(e) =>
                  onChange({
                    targetDurationSec: Math.max(15, Math.min(600, Number(e.target.value) || 30)),
                  })
                }
                className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-xs tabular-nums"
              />
              <span>s</span>
            </label>
          </div>
        </div>
      </div>

      <div className="space-y-3 pt-2 border-t border-slate-200">
        <span className="block text-sm font-medium text-slate-900">
          Visual Rendering Engine <span className="text-rose-600">*</span>
        </span>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {engines.map((eng) => {
            const active = project.engine === eng.id;
            return (
              <button
                key={eng.id}
                type="button"
                onClick={() => onChange({ engine: eng.id })}
                className={`rounded-lg border p-4 text-left transition-colors flex flex-col justify-between gap-2 ${
                  active
                    ? 'border-blue-600 bg-blue-50/60'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{eng.name}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{eng.summary}</p>
                </div>
                <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs text-slate-500">
                  <span>Video rendering cost</span>
                  <CostLabel tier={eng.tier} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 pt-2 border-t border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="voice-select" className="block text-sm font-medium text-slate-900">
              Narrator Voice (Single Speaker) <span className="text-rose-600">*</span>
            </label>
            <div className="flex items-center gap-2">
              <select
                id="voice-select"
                value={project.voiceName}
                onChange={(e) => {
                  setPreviewAudioUrl(null);
                  onChange({ voiceName: e.target.value });
                }}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {VOICES.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={previewLoading}
                onClick={handleVoicePreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {previewLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>{previewLoading ? 'Loading...' : 'Hear Voice'}</span>
              </button>
            </div>
            {previewError && <p className="text-xs text-rose-700">{previewError}</p>}
            {previewAudioUrl && (
              <audio src={previewAudioUrl} controls autoPlay className="w-full h-9 mt-1" />
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="voice-style" className="block text-sm font-medium text-slate-900">
              Narration Delivery Tone
            </label>
            <input
              id="voice-style"
              type="text"
              value={project.voiceStyle}
              onChange={(e) => {
                setPreviewAudioUrl(null);
                onChange({ voiceStyle: e.target.value });
              }}
              placeholder="e.g., Calm, curious documentary narrator"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {project.engine !== 'lemo_opuscar' && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div>
            <div className="text-sm font-medium text-slate-900">Storyboard Image Tier</div>
            <div className="text-xs text-slate-500">
              Standard uses Flash Lite Image; Pro uses Nano Banana 3 for sharper detail.
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['standard', 'pro'] as ImageModelTier[]).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => onChange({ imageTier: tier })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  project.imageTier === tier
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier === 'standard' ? 'Standard ($)' : 'Pro ($$)'}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pt-4 border-t border-slate-200">
        <span className="text-xs text-slate-500">
          {!project.rawIdea.trim()
            ? 'Enter a Video Idea * above to continue.'
            : scriptOutdated
              ? 'Ready to rebuild script & scenes for updated duration/idea.'
              : project.scenes.length > 0
                ? 'Settings edits below automatically sync affected future steps.'
                : 'Ready to generate AI script & scene plan.'}
        </span>
        <button
          type="button"
          disabled={busy || !project.rawIdea.trim()}
          onClick={onRefine}
          className="inline-flex items-center gap-3 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>
            {busy
              ? 'Generating Script...'
              : scriptOutdated
                ? 'Rebuild Script for New Settings'
                : project.scenes.length > 0
                  ? 'Rebuild Script'
                  : 'Refine Idea & Build Script'}
          </span>
          <CostLabel tier="$" estimatedUsd={0.001} inverted />
        </button>
      </div>
    </div>
  );
}
