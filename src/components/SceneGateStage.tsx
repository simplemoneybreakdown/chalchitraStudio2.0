import { CheckCircle2, Loader2, Palette, RefreshCw, Wrench } from 'lucide-react';
import { mediaUrl } from '../api.ts';
import {
  isSceneAudioValid,
  isSceneRenderStale,
  isSceneStoryboardStale,
} from '../lib/pipelineSync.ts';
import type { StepCostEstimate, VideoProject, VisualStylePreset } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface SceneGateStageProps {
  project: VideoProject;
  activeStyle?: VisualStylePreset;
  scene1Estimate?: StepCostEstimate;
  busy: boolean;
  onApproveScene1: () => void;
  onRetryScene1: () => void;
  onAutoFixLemo: () => void;
  onChangeStyle: () => void;
  onBackToStoryboard: () => void;
}

export function SceneGateStage({
  project,
  activeStyle,
  scene1Estimate,
  busy,
  onApproveScene1,
  onRetryScene1,
  onAutoFixLemo,
  onChangeStyle,
  onBackToStoryboard,
}: SceneGateStageProps) {
  const scene1 = project.scenes[0];
  const previewSrc = mediaUrl(project.id, scene1?.previewMuxFile);
  const audioSrc = mediaUrl(project.id, scene1?.audioFile);
  const scene1SbStale = scene1 ? isSceneStoryboardStale(project, scene1, activeStyle) : true;
  const scene1RenderStale = scene1 ? isSceneRenderStale(project, scene1, activeStyle) : true;
  const scene1AudioReused = scene1 ? isSceneAudioValid(project, scene1) : false;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">05. Scene 1 Approval Gate</h2>
        <p className="mt-1 text-sm text-slate-600">
          Verify the visual style, pacing, and narrator voice on Scene 1 before spending credits on the remaining scenes.
        </p>
      </div>

      {scene1 && scene1RenderStale && !scene1.error && previewSrc && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-900">
            <strong>Settings changed since Scene 1 was rendered:</strong>{' '}
            {scene1SbStale
              ? 'Update Scene 1 in Step 04 Storyboard first, then re-render Scene 1 preview.'
              : scene1AudioReused
                ? 'Re-render Scene 1 to match your latest aspect ratio / style (existing audio will be reused for $0).'
                : 'Re-render Scene 1 to generate the updated voiceover and video clip.'}
          </div>
          {scene1SbStale ? (
            <button
              type="button"
              disabled={busy}
              onClick={onBackToStoryboard}
              className="rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-800 whitespace-nowrap"
            >
              Update Scene 1 in Storyboard
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onRetryScene1}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Re-render Scene 1 Preview</span>
              {scene1Estimate && (
                <CostLabel tier={scene1Estimate.tier} estimatedUsd={scene1Estimate.estimatedUsd} inverted />
              )}
            </button>
          )}
        </div>
      )}

      {scene1?.error && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 space-y-3">
          <div className="text-sm font-semibold text-rose-900">Scene 1 Render Error</div>
          <p className="text-xs text-rose-800 font-mono break-words">{scene1.error}</p>
          <div className="flex flex-wrap items-center gap-3">
            {project.engine === 'lemo_opuscar' && (
              <button
                type="button"
                disabled={busy}
                onClick={onAutoFixLemo}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
                <span>Auto-Fix Scene Code</span>
                <CostLabel tier="$" estimatedUsd={0.001} inverted />
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onRetryScene1}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Retry Scene 1</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-slate-950 overflow-hidden">
          {previewSrc ? (
            <video
              key={previewSrc}
              src={previewSrc}
              controls
              playsInline
              className={`w-full mx-auto ${
                project.aspectRatio === '9:16' ? 'max-h-[520px]' : 'aspect-video'
              }`}
            />
          ) : (
            <div className="aspect-video flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm text-slate-300">
                Scene 1 has not been rendered yet.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={onRetryScene1}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{busy ? 'Rendering...' : 'Render Scene 1 Now'}</span>
                {scene1Estimate && (
                  <CostLabel tier={scene1Estimate.tier} estimatedUsd={scene1Estimate.estimatedUsd} inverted />
                )}
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <div className="text-xs text-slate-500">
              Scene 01 · {scene1?.audioDurationSec ?? scene1?.durationSec ?? 0}s · {project.aspectRatio}
            </div>
            <h3 className="mt-1 text-base font-semibold text-slate-900">{scene1?.title}</h3>
            <p className="mt-2 text-sm text-slate-700 leading-relaxed">{scene1?.narration}</p>
          </div>

          {audioSrc && (
            <div className="space-y-1 pt-2 border-t border-slate-100">
              <span className="text-xs font-medium text-slate-500">Isolated Voiceover</span>
              <audio src={audioSrc} controls className="w-full h-9" />
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <button
              type="button"
              disabled={busy || !previewSrc || scene1RenderStale}
              onClick={onApproveScene1}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>
                {scene1RenderStale && previewSrc
                  ? 'Re-render Scene 1 Above First'
                  : 'Approve Scene 1 & Unlock Full Video'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onChangeStyle}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Change Style</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onBackToStoryboard}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <span>Edit Scene 1</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
