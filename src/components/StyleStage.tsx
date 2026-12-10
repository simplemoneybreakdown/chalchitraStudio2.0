import { ArrowLeft, BookmarkPlus, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { isSceneStoryboardStale } from '../lib/pipelineSync.ts';
import type { StepCostEstimate, VideoProject, VisualStylePreset } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface StyleStageProps {
  project: VideoProject;
  styles: VisualStylePreset[];
  estimate?: StepCostEstimate;
  remainingEstimate?: StepCostEstimate;
  busy: boolean;
  onSelectStyle: (styleId: string) => void;
  onChangeCustomPrompt: (val: string) => void;
  onSaveStyleToLibrary: (style: Partial<VisualStylePreset> & { generateFromPrompt?: string }) => Promise<void>;
  onDeleteStyle: (id: string) => Promise<void>;
  onBackToScript: () => void;
  onGoToSetup: () => void;
  onViewStoryboard: () => void;
  onResumeStoryboard: () => void;
  onGenerateStoryboard: () => void;
}

export function StyleStage({
  project,
  styles,
  estimate,
  remainingEstimate,
  busy,
  onSelectStyle,
  onChangeCustomPrompt,
  onSaveStyleToLibrary,
  onDeleteStyle,
  onBackToScript,
  onGoToSetup,
  onViewStoryboard,
  onResumeStoryboard,
  onGenerateStoryboard,
}: StyleStageProps) {
  const [newStyleName, setNewStyleName] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedStyle = styles.find((s) => s.id === project.styleId) ?? styles[0];
  const hasScenes = project.scenes.length > 0;
  const remainingStoryboardCount = project.scenes.filter((s) =>
    isSceneStoryboardStale(project, s, selectedStyle),
  ).length;
  const completedStoryboardCount = project.scenes.length - remainingStoryboardCount;
  const hadPreviousStoryboard = project.scenes.some((s) =>
    Boolean(s.lemoHtmlCode || s.storyboardImageFile),
  );

  const handleSaveCurrent = async () => {
    if (!newStyleName.trim() || !selectedStyle) return;
    setSaving(true);
    try {
      await onSaveStyleToLibrary({
        name: newStyleName.trim(),
        description: `Derived from ${selectedStyle.name}`,
        visualPromptPrefix: [selectedStyle.visualPromptPrefix, project.customStylePrompt]
          .filter(Boolean)
          .join('. '),
        colorPalette: selectedStyle.colorPalette,
        cameraLanguage: selectedStyle.cameraLanguage,
        lemoStyleGuide: [selectedStyle.lemoStyleGuide, project.customStylePrompt]
          .filter(Boolean)
          .join('. '),
      });
      setNewStyleName('');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateAiStyle = async () => {
    if (!aiPrompt.trim()) return;
    setSaving(true);
    try {
      await onSaveStyleToLibrary({ generateFromPrompt: aiPrompt.trim() });
      setAiPrompt('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">03. Visual Style & Reusable Style Library</h2>
        <p className="mt-1 text-sm text-slate-600">
          Pick a saved visual look for all scenes. Any customized style can be saved locally to reuse across future videos.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {styles.map((style) => {
          const active = style.id === project.styleId;
          return (
            <div
              key={style.id}
              onClick={() => onSelectStyle(style.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectStyle(style.id);
              }}
              className={`rounded-lg border p-4 cursor-pointer transition-colors flex flex-col justify-between gap-3 ${
                active
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{style.name}</h3>
                  {!style.isBuiltIn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteStyle(style.id);
                      }}
                      aria-label="Delete saved style"
                      className="text-slate-400 hover:text-rose-600 p-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">{style.description}</p>
              </div>
              <div className="pt-2 border-t border-slate-200/70 text-xs text-slate-500 truncate">
                {style.isBuiltIn ? 'Studio Preset' : 'Saved Custom Style'} · {style.colorPalette}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="text-sm font-semibold text-slate-900">
            Fine-Tune & Save Style to Local Library
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600">
              Additional Style Direction (applied to all scenes)
            </label>
            <textarea
              rows={2}
              value={project.customStylePrompt}
              onChange={(e) => onChangeCustomPrompt(e.target.value)}
              placeholder="e.g., Warm amber rim light, shallow depth of field, subtle film grain..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newStyleName}
              onChange={(e) => setNewStyleName(e.target.value)}
              placeholder="Style Name * (e.g., Tech Doc V2)"
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              disabled={saving || !newStyleName.trim()}
              onClick={handleSaveCurrent}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
              <span>Save Style</span>
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-slate-900">Create New Style Preset with AI</span>
            <CostLabel tier="$" estimatedUsd={0.001} />
          </div>
          <p className="text-xs text-slate-600">
            Describe a look in plain words and save it directly into your local Style Library.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Describe visual style * (e.g., 1970s magazine ink)"
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              disabled={saving || !aiPrompt.trim()}
              onClick={handleGenerateAiStyle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{saving ? 'Generating...' : 'Generate & Save'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={hasScenes ? onBackToScript : onGoToSetup}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{hasScenes ? 'Back to Script' : 'Go to Step 01: Idea & Engine'}</span>
        </button>

        {!hasScenes ? (
          <div className="flex items-center gap-3">
            <span className="text-xs text-amber-800">
              Generate a script in Step 01 before creating scenes.
            </span>
            <button
              type="button"
              onClick={onGoToSetup}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              Go to Step 01
            </button>
          </div>
        ) : remainingStoryboardCount > 0 && (completedStoryboardCount > 0 || hadPreviousStoryboard) ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onViewStoryboard}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <span>Inspect Storyboard</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onResumeStoryboard}
              className="inline-flex items-center gap-3 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {busy
                  ? 'Updating...'
                  : project.engine === 'lemo_opuscar'
                    ? `Update ${remainingStoryboardCount} Scene Code (${selectedStyle?.name ?? 'New Style'})`
                    : `Update ${remainingStoryboardCount} Frames (${selectedStyle?.name ?? 'New Style'})`}
              </span>
              {remainingEstimate && (
                <CostLabel
                  tier={remainingEstimate.tier}
                  estimatedUsd={remainingEstimate.estimatedUsd}
                  inverted
                />
              )}
            </button>
          </div>
        ) : completedStoryboardCount === project.scenes.length ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onGenerateStoryboard}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Regenerate All ({project.scenes.length})</span>
              {estimate && <CostLabel tier={estimate.tier} estimatedUsd={estimate.estimatedUsd} />}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onViewStoryboard}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <span>View Storyboard</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onGenerateStoryboard}
            className="inline-flex items-center gap-3 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {busy
                ? project.engine === 'lemo_opuscar'
                  ? 'Generating Scene Code...'
                  : 'Generating Storyboard...'
                : project.engine === 'lemo_opuscar'
                  ? `Generate Lemo Scene Code (${project.scenes.length} scenes)`
                  : `Generate Storyboard (${project.scenes.length} frames)`}
            </span>
            {estimate && <CostLabel tier={estimate.tier} estimatedUsd={estimate.estimatedUsd} inverted />}
          </button>
        )}
      </div>
    </div>
  );
}
