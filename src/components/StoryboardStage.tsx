import { ArrowLeft, Code2, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { mediaUrl } from '../api.ts';
import { isSceneStoryboardStale } from '../lib/pipelineSync.ts';
import type { SceneItem, StepCostEstimate, VideoProject, VisualStylePreset } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface StoryboardStageProps {
  project: VideoProject;
  activeStyle?: VisualStylePreset;
  storyboardEstimate?: StepCostEstimate;
  remainingEstimate?: StepCostEstimate;
  scene1Estimate?: StepCostEstimate;
  busy: boolean;
  onUpdateScene: (idx: number, patch: Partial<SceneItem>) => void;
  onRegenerateScene: (sceneId: string) => void;
  onResumeRemaining: () => void;
  onBackToStyle: () => void;
  onRenderScene1: () => void;
}

export function StoryboardStage({
  project,
  activeStyle,
  storyboardEstimate,
  remainingEstimate,
  scene1Estimate,
  busy,
  onUpdateScene,
  onRegenerateScene,
  onResumeRemaining,
  onBackToStyle,
  onRenderScene1,
}: StoryboardStageProps) {
  const [expandedCodeId, setExpandedCodeId] = useState<string | null>(null);
  const isLemo = project.engine === 'lemo_opuscar';
  const perSceneUsd =
    storyboardEstimate && project.scenes.length > 0
      ? storyboardEstimate.estimatedUsd / project.scenes.length
      : 0.02;

  const incompleteCount = project.scenes.filter((s) =>
    isSceneStoryboardStale(project, s, activeStyle),
  ).length;

  const scene1 = project.scenes[0];
  const scene1ReadyForTest = scene1
    ? !isSceneStoryboardStale(project, scene1, activeStyle)
    : false;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            04. {isLemo ? 'Lemo-Opuscar Scene Code' : 'Storyboard Frames'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Inspect every scene before rendering. Next, we render Scene 1 only so you can approve the look and pacing first.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onBackToStyle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Style</span>
          </button>

          {incompleteCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onResumeRemaining}
              className="inline-flex items-center gap-2.5 rounded-lg border border-blue-600 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Update / Resume ({incompleteCount} pending)</span>
              {remainingEstimate && (
                <CostLabel tier={remainingEstimate.tier} estimatedUsd={remainingEstimate.estimatedUsd} />
              )}
            </button>
          )}

          <button
            type="button"
            disabled={busy || !scene1ReadyForTest}
            onClick={onRenderScene1}
            className="inline-flex items-center gap-3 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{busy ? 'Rendering Scene 1...' : 'Render Scene 1 Preview'}</span>
            {scene1Estimate && (
              <CostLabel tier={scene1Estimate.tier} estimatedUsd={scene1Estimate.estimatedUsd} inverted />
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {project.scenes.map((scene, idx) => {
          const imgSrc = mediaUrl(project.id, scene.storyboardImageFile);
          const showCode = expandedCodeId === scene.id;
          const sceneStale = isSceneStoryboardStale(project, scene, activeStyle);
          const hasExistingAsset = isLemo ? Boolean(scene.lemoHtmlCode) : Boolean(imgSrc);
          return (
            <div
              key={scene.id}
              className={`rounded-lg border bg-white overflow-hidden flex flex-col ${
                sceneStale && hasExistingAsset ? 'border-amber-300' : 'border-slate-200'
              }`}
            >
              <div
                className={`bg-slate-900 relative flex items-center justify-center mx-auto w-full ${
                  project.aspectRatio === '9:16' ? 'aspect-[9/16] max-h-80 max-w-[180px]' : 'aspect-video'
                }`}
              >
                {isLemo ? (
                  scene.lemoHtmlCode ? (
                    <iframe
                      title={scene.title}
                      srcDoc={scene.lemoHtmlCode}
                      sandbox="allow-scripts"
                      className="w-full h-full border-0 bg-slate-950"
                    />
                  ) : (
                    <div className="text-xs text-slate-400 px-4 text-center">
                      No Lemo HTML generated for this scene yet. Click Update / Resume above.
                    </div>
                  )
                ) : imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={scene.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-xs text-slate-400 px-4 text-center">
                    No storyboard frame generated yet. Click Update / Resume above.
                  </div>
                )}
              </div>

              <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {String(idx + 1).padStart(2, '0')}. {scene.title}
                    </span>
                    <span
                      className={`font-mono text-xs tabular-nums shrink-0 ${
                        scene.status === 'error'
                          ? 'text-rose-700 font-semibold'
                          : sceneStale && hasExistingAsset
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-500'
                      }`}
                    >
                      {scene.status === 'error'
                        ? 'Error · '
                        : sceneStale && hasExistingAsset
                          ? 'Needs Update · '
                          : ''}
                      {scene.durationSec}s
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">{scene.narration}</p>

                  {scene.status === 'error' && scene.error && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-800 break-words">
                      {scene.error}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-500">Visual Prompt</label>
                    <textarea
                      rows={2}
                      value={scene.visualPrompt}
                      onChange={(e) => onUpdateScene(idx, { visualPrompt: e.target.value })}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  {isLemo && scene.lemoHtmlCode && showCode && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-slate-500">
                        Lemo HTML5 Canvas Code (`window.render(t, duration)`)
                      </label>
                      <textarea
                        rows={8}
                        value={scene.lemoHtmlCode}
                        onChange={(e) => onUpdateScene(idx, { lemoHtmlCode: e.target.value })}
                        className="w-full rounded-md border border-slate-300 bg-slate-950 p-2.5 font-mono text-xs text-slate-100 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRegenerateScene(scene.id)}
                    className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate</span>
                    <CostLabel tier="$" estimatedUsd={perSceneUsd} />
                  </button>

                  {isLemo && scene.lemoHtmlCode && (
                    <button
                      type="button"
                      onClick={() => setExpandedCodeId(showCode ? null : scene.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{showCode ? 'Hide Code' : 'Edit Code'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
