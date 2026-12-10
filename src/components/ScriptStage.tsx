import { ArrowLeft, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  isSceneAudioValid,
  isSceneStoryboardStale,
  isScriptOutdated,
} from '../lib/pipelineSync.ts';
import type { SceneItem, VideoProject, VisualStylePreset } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface ScriptStageProps {
  project: VideoProject;
  activeStyle?: VisualStylePreset;
  busy: boolean;
  onChange: (patch: Partial<VideoProject>) => void;
  onRefineAgain: () => void;
  onBackToSetup: () => void;
  onContinue: () => void;
}

export function ScriptStage({
  project,
  activeStyle,
  busy,
  onChange,
  onRefineAgain,
  onBackToSetup,
  onContinue,
}: ScriptStageProps) {
  const updateScene = (idx: number, patch: Partial<SceneItem>) => {
    const next = project.scenes.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange({ scenes: next });
  };

  const addScene = () => {
    const nextIdx = project.scenes.length;
    const newScene: SceneItem = {
      id: `scene-${Date.now().toString().slice(-4)}`,
      index: nextIdx,
      title: `Scene ${nextIdx + 1}`,
      durationSec: 6,
      narration: '',
      visualPrompt: '',
      motionDirection: 'Slow subtle zoom in',
      status: 'pending',
    };
    onChange({ scenes: [...project.scenes, newScene] });
  };

  const removeScene = (idx: number) => {
    if (project.scenes.length <= 1) return;
    const next = project.scenes
      .filter((_, i) => i !== idx)
      .map((s, i) => ({ ...s, index: i }));
    onChange({ scenes: next });
  };

  if (project.scenes.length === 0) {
    return (
      <div className="max-w-2xl rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">No Script Generated Yet</h2>
        <p className="text-sm text-slate-600">
          In Step 01, enter your Video Idea and click <strong>Refine Idea & Build Script</strong>. The AI will automatically write the Title, Opening Hook, Narrative Arc, and all scene prompts for you to review here.
        </p>
        <button
          type="button"
          onClick={onBackToSetup}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Go to Step 01: Idea & Engine</span>
        </button>
      </div>
    );
  }

  const totalSec = project.scenes.reduce((sum, s) => sum + s.durationSec, 0);
  const scriptOutdated = isScriptOutdated(project);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">02. AI-Generated Story & Scene Script</h2>
          <p className="mt-1 text-sm text-slate-600">
            The AI pre-filled your title, hook, arc, and scenes below. Editing any scene automatically flags only that scene&apos;s audio, code/frame, and clip to update while keeping your Visual Style.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            {project.scenes.length} scenes · {totalSec}s total
          </span>
          <button
            type="button"
            disabled={busy || !project.rawIdea.trim()}
            onClick={onRefineAgain}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap ${
              scriptOutdated
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : scriptOutdated ? <RefreshCw className="w-3.5 h-3.5" /> : null}
            <span>{busy ? 'Regenerating...' : scriptOutdated ? 'Sync Script to New Duration / Idea' : 'Regenerate Script'}</span>
            <CostLabel tier="$" estimatedUsd={0.001} inverted={scriptOutdated} />
          </button>
        </div>
      </div>

      {scriptOutdated && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Duration or Video Idea changed in Step 01:</strong> Click <strong>Sync Script to New Duration / Idea</strong> above to update the scenes, audio, and renders (Visual Style stays preserved).
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-5">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-600">
            AI-Generated Title (editable) <span className="text-rose-600">*</span>
          </label>
          <input
            type="text"
            value={project.title}
            onChange={(e) => onChange({ title: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-600">AI-Generated Opening Hook (optional tweak)</label>
          <input
            type="text"
            value={project.hookLine}
            onChange={(e) => onChange({ hookLine: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="md:col-span-2 space-y-1.5">
          <label className="text-xs font-medium text-slate-600">AI-Generated Narrative Arc (optional tweak)</label>
          <textarea
            rows={2}
            value={project.refinedConcept}
            onChange={(e) => onChange({ refinedConcept: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      <div className="space-y-3">
        {project.scenes.map((scene, idx) => {
          const hadArtifacts = Boolean(scene.lemoHtmlCode || scene.storyboardImageFile || scene.audioFile);
          const needsRebuild =
            hadArtifacts &&
            (isSceneStoryboardStale(project, scene, activeStyle) || !isSceneAudioValid(project, scene));
          return (
          <div key={scene.id} className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                  Scene {String(idx + 1).padStart(2, '0')}
                </span>
                <input
                  type="text"
                  value={scene.title}
                  onChange={(e) => updateScene(idx, { title: e.target.value })}
                  className="flex-1 min-w-0 rounded-md border border-transparent hover:border-slate-200 focus:border-blue-600 px-2 py-1 text-sm font-semibold text-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {needsRebuild && (
                  <span className="font-mono text-[11px] text-amber-700">Needs downstream update</span>
                )}
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span>Sec</span>
                  <input
                    type="number"
                    min={3}
                    max={15}
                    value={scene.durationSec}
                    onChange={(e) =>
                      updateScene(idx, {
                        durationSec: Math.max(3, Math.min(15, Number(e.target.value) || 5)),
                      })
                    }
                    className="w-14 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
                  />
                </label>
                {project.scenes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeScene(idx)}
                    aria-label="Remove scene"
                    className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">
                  Voiceover Narration <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  value={scene.narration}
                  onChange={(e) => updateScene(idx, { narration: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600">
                    Visual Description <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={2}
                    value={scene.visualPrompt}
                    onChange={(e) => updateScene(idx, { visualPrompt: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600">Camera / Motion</label>
                  <input
                    type="text"
                    value={scene.motionDirection}
                    onChange={(e) => updateScene(idx, { motionDirection: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Idea & Engine</span>
          </button>
          <button
            type="button"
            onClick={addScene}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Scene</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
        >
          Continue to Visual Style
        </button>
      </div>
    </div>
  );
}
