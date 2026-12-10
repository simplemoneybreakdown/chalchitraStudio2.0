import { CheckCircle2, Loader2, Plus, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api, formatUsd } from './api.ts';
import { FailoverChainView } from './components/FailoverChainView.tsx';
import { RenderExportStage } from './components/RenderExportStage.tsx';
import { SceneGateStage } from './components/SceneGateStage.tsx';
import { ScriptStage } from './components/ScriptStage.tsx';
import { SetupStage } from './components/SetupStage.tsx';
import { StoryboardStage } from './components/StoryboardStage.tsx';
import { StyleStage } from './components/StyleStage.tsx';
import { SystemPricingView } from './components/SystemPricingView.tsx';
import {
  getProjectSyncSummary,
  isSceneRenderStale,
  isSceneStoryboardStale,
} from './lib/pipelineSync.ts';
import type {
  PipelineStage,
  SceneItem,
  StepCostEstimate,
  SystemCapabilities,
  VideoProject,
  VisualStylePreset,
} from './types.ts';

type WorkspaceTab = 'studio' | 'failover' | 'system';

interface BatchProgress {
  title: string;
  current: number;
  total: number;
  completedCount: number;
  sceneNumber: number;
  sceneTitle: string;
  stopping: boolean;
}

const STAGE_ORDER: Array<{ id: PipelineStage; label: string }> = [
  { id: 'setup', label: '01. Idea & Engine' },
  { id: 'script', label: '02. Story & Script' },
  { id: 'style', label: '03. Visual Style' },
  { id: 'storyboard', label: '04. Storyboard' },
  { id: 'scene1_gate', label: '05. Scene 1 Gate' },
  { id: 'render', label: '06. Render & Export' },
];

export default function App() {
  const [tab, setTab] = useState<WorkspaceTab>('studio');
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [styles, setStyles] = useState<VisualStylePreset[]>([]);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [estimates, setEstimates] = useState<Record<string, StepCostEstimate>>({});
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const stopBatchRef = useRef(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const busy = busyLabel !== null || batchProgress !== null;
  const activeProject = projects.find((p) => p.id === activeId) ?? null;
  const activeStyle = activeProject
    ? (styles.find((s) => s.id === activeProject.styleId) ?? styles[0])
    : styles[0];
  const syncSummary = activeProject
    ? getProjectSyncSummary(activeProject, activeStyle)
    : null;

  useEffect(() => {
    void bootstrap();
  }, []);

  useEffect(() => {
    if (!activeId) return;
    api.getEstimates(activeId).then(setEstimates).catch(() => {});
  }, [
    activeId,
    activeProject?.updatedAt,
    activeProject?.engine,
    activeProject?.imageTier,
    activeProject?.styleId,
    activeProject?.customStylePrompt,
    activeProject?.voiceName,
    activeProject?.voiceStyle,
    activeProject?.aspectRatio,
  ]);

  async function bootstrap() {
    try {
      const [projList, styleList, caps] = await Promise.all([
        api.listProjects(),
        api.listStyles(),
        api.health(),
      ]);
      setStyles(styleList);
      setCapabilities(caps);
      if (projList.length > 0) {
        setProjects(projList);
        setActiveId(projList[0].id);
      } else {
        const created = await api.createProject({});
        setProjects([created]);
        setActiveId(created.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize studio');
    }
  }

  function replaceProject(updated: VideoProject) {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  async function handleNewProject() {
    setErrorMsg(null);
    setStatusMsg('Created a new video project.');
    const created = await api.createProject({});
    setProjects((prev) => [created, ...prev]);
    setActiveId(created.id);
    setTab('studio');
  }

  async function handleDeleteProject(id: string) {
    await api.deleteProject(id);
    const remaining = projects.filter((p) => p.id !== id);
    if (remaining.length === 0) {
      const created = await api.createProject({});
      setProjects([created]);
      setActiveId(created.id);
    } else {
      setProjects(remaining);
      if (activeId === id) setActiveId(remaining[0].id);
    }
    setStatusMsg('Project deleted.');
  }

  async function patchActive(patch: Partial<VideoProject>) {
    if (!activeProject) return;
    const optimistic = { ...activeProject, ...patch };
    replaceProject(optimistic);
    try {
      const saved = await api.updateProject(activeProject.id, patch);
      replaceProject(saved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save project');
    }
  }

  async function runAction(
    progressText: string,
    successText: string | ((proj: VideoProject) => string),
    fn: () => Promise<VideoProject>,
  ) {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyLabel(progressText);
    try {
      const updated = await fn();
      replaceProject(updated);
      setStatusMsg(typeof successText === 'function' ? successText(updated) : successText);
    } catch (err) {
      if (err instanceof ApiError && err.project) {
        replaceProject(err.project);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusyLabel(null);
    }
  }

  function handleStopBatch() {
    stopBatchRef.current = true;
    setBatchProgress((prev) => (prev ? { ...prev, stopping: true } : null));
  }

  async function runStoryboardBatch(mode: 'resume' | 'all') {
    if (!activeProject || busy) return;
    const proj = activeProject;
    const targetScenes =
      mode === 'resume'
        ? proj.scenes.filter((s) => isSceneStoryboardStale(proj, s, activeStyle))
        : proj.scenes;

    if (targetScenes.length === 0) {
      await patchActive({ currentStage: 'storyboard' });
      return;
    }

    stopBatchRef.current = false;
    setErrorMsg(null);
    setStatusMsg(null);

    if (proj.currentStage === 'style') {
      await patchActive({ currentStage: 'storyboard' });
    }

    const batchTitle =
      proj.engine === 'lemo_opuscar'
        ? 'Generating Lemo-Opuscar Scene Code'
        : 'Generating Storyboard Frames';

    let completed = 0;
    try {
      for (let i = 0; i < targetScenes.length; i++) {
        if (stopBatchRef.current) {
          break;
        }
        const scene = targetScenes[i];
        setBatchProgress({
          title: batchTitle,
          current: i + 1,
          total: targetScenes.length,
          completedCount: completed,
          sceneNumber: scene.index + 1,
          sceneTitle: scene.title,
          stopping: stopBatchRef.current,
        });

        try {
          const updated = await api.generateStoryboard(proj.id, scene.id);
          replaceProject(updated);
          completed += 1;
          if (i < targetScenes.length - 1 && !stopBatchRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        } catch (err) {
          if (err instanceof ApiError && err.project) {
            replaceProject(err.project);
          }
          const detail = err instanceof Error ? err.message : 'Scene generation failed';
          setErrorMsg(
            `Paused at Scene ${scene.index + 1} (${scene.title}): ${detail} Completed scenes remain saved—click Resume to continue from Scene ${scene.index + 1}.`,
          );
          return;
        }
      }

      if (stopBatchRef.current && completed < targetScenes.length) {
        const remaining = targetScenes.length - completed;
        setStatusMsg(
          `Stopped after saving ${completed} of ${targetScenes.length} scenes. Click Resume (${remaining} remaining) anytime to continue.`,
        );
      } else {
        setStatusMsg(
          proj.engine === 'lemo_opuscar'
            ? 'Lemo-Opuscar scene code ready. Preview each scene or render Scene 1.'
            : 'Storyboard frames generated and saved. Review frames or render Scene 1.',
        );
      }
    } finally {
      setBatchProgress(null);
      stopBatchRef.current = false;
    }
  }

  async function runRenderRemainingBatch() {
    if (!activeProject || busy) return;
    let proj = activeProject;
    const pendingIndices = proj.scenes
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => isSceneRenderStale(proj, s, activeStyle))
      .map(({ idx }) => idx);

    if (pendingIndices.length === 0) {
      setStatusMsg('All scenes are already rendered.');
      return;
    }

    stopBatchRef.current = false;
    setErrorMsg(null);
    setStatusMsg(null);

    let completed = 0;
    try {
      for (let step = 0; step < pendingIndices.length; step++) {
        if (stopBatchRef.current) {
          break;
        }
        const sceneIdx = pendingIndices[step];
        const scene = proj.scenes[sceneIdx];
        setBatchProgress({
          title: 'Rendering Scene Audio & Video',
          current: step + 1,
          total: pendingIndices.length,
          completedCount: completed,
          sceneNumber: sceneIdx + 1,
          sceneTitle: scene.title,
          stopping: stopBatchRef.current,
        });

        try {
          const updated = await api.renderScene(proj.id, sceneIdx);
          proj = updated;
          replaceProject(updated);
          completed += 1;
          if (step < pendingIndices.length - 1 && !stopBatchRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        } catch (err) {
          if (err instanceof ApiError && err.project) {
            replaceProject(err.project);
          }
          const detail = err instanceof Error ? err.message : 'Scene render failed';
          setErrorMsg(
            `Paused at Scene ${sceneIdx + 1} (${scene.title}): ${detail} Completed scenes remain saved—click Resume Remaining to continue from Scene ${sceneIdx + 1}.`,
          );
          return;
        }
      }

      if (stopBatchRef.current && completed < pendingIndices.length) {
        const remaining = pendingIndices.length - completed;
        setStatusMsg(
          `Stopped after saving ${completed} of ${pendingIndices.length} remaining scenes. Click Resume Remaining (${remaining} left) anytime to continue.`,
        );
      } else {
        setStatusMsg('All scenes rendered and saved! Click "Stitch Final Video" to assemble the MP4.');
      }
    } finally {
      setBatchProgress(null);
      stopBatchRef.current = false;
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-zone Top Bar Contract */}
      <header className="h-14 border-b border-slate-200 bg-white px-6 flex items-center justify-between gap-8 shrink-0">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setTab('studio');
          }}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Chalchitra Studio
        </a>

        <nav className="flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setTab('studio')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              tab === 'studio'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Workspace
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('studio');
              if (activeProject) void patchActive({ currentStage: 'style' });
            }}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              tab === 'studio' && activeProject?.currentStage === 'style'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Style Library
          </button>
          <button
            type="button"
            onClick={() => setTab('system')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              tab === 'system'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Mac Setup
          </button>
          <button
            type="button"
            onClick={() => setTab('failover')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
              tab === 'failover'
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Failover Chain
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleNewProject}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Video</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar */}
        <aside className="w-64 border-r border-slate-200 bg-white p-4 flex flex-col justify-between gap-6 shrink-0">
          <div className="space-y-6">
            {activeProject && (
              <div className="space-y-1.5">
                <div className="px-2 text-xs font-semibold text-slate-500">Pipeline Stages</div>
                <div className="space-y-0.5">
                  {STAGE_ORDER.map((st) => {
                    const isCurrent = tab === 'studio' && activeProject.currentStage === st.id;
                    const gateValid = syncSummary?.scene1GateValid ?? activeProject.scene1Approved;
                    const lockReason =
                      st.id === 'render' && !gateValid
                        ? activeProject.scene1Approved
                          ? 'Re-verify Scene 1 Gate for updated settings first'
                          : 'Approve Scene 1 first'
                        : (st.id === 'storyboard' || st.id === 'scene1_gate') &&
                            activeProject.scenes.length === 0
                          ? 'Generate script in Step 01 first'
                          : null;
                    const hasPriorSb = activeProject.scenes.some((s) =>
                      Boolean(s.lemoHtmlCode || s.storyboardImageFile),
                    );
                    const needsUpdate =
                      Boolean(syncSummary) &&
                      !lockReason &&
                      ((st.id === 'script' && syncSummary!.scriptOutdated) ||
                        (st.id === 'storyboard' && hasPriorSb && syncSummary!.staleStoryboardCount > 0) ||
                        (st.id === 'scene1_gate' && activeProject.scene1Approved && !syncSummary!.scene1GateValid) ||
                        (st.id === 'render' &&
                          gateValid &&
                          (syncSummary!.staleRenderCount > 0 || syncSummary!.finalVideoStale)));
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={busy || Boolean(lockReason)}
                        title={lockReason ?? undefined}
                        onClick={() => {
                          setTab('studio');
                          setErrorMsg(null);
                          void patchActive({ currentStage: st.id });
                        }}
                        className={`w-full flex items-center justify-between gap-2 text-left px-2.5 py-2 rounded-md text-xs font-medium transition-colors ${
                          isCurrent
                            ? 'bg-blue-50 text-blue-700 font-semibold'
                            : busy || lockReason
                              ? 'text-slate-400 cursor-not-allowed'
                              : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">{st.label}</span>
                        {needsUpdate && (
                          <span className="font-mono text-[10px] text-amber-700 shrink-0">
                            Sync
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-4 border-t border-slate-200">
              <div className="px-2 text-xs font-semibold text-slate-500">Saved Projects</div>
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {projects.map((proj) => {
                  const selected = proj.id === activeId;
                  return (
                    <div
                      key={proj.id}
                      onClick={() => {
                        if (busy) return;
                        setActiveId(proj.id);
                        setTab('studio');
                        setErrorMsg(null);
                      }}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-md transition-colors ${
                        busy ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                      } ${
                        selected ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{proj.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {proj.aspectRatio} · {formatUsd(proj.actualTotalUsd)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (busy) return;
                          void handleDeleteProject(proj.id);
                        }}
                        aria-label="Delete project"
                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 disabled:opacity-0 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {activeProject && (
            <div className="pt-4 border-t border-slate-200 px-2 space-y-1">
              <div className="text-xs text-slate-500">Project Spend</div>
              <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {formatUsd(activeProject.actualTotalUsd)}
              </div>
              <div className="text-xs text-slate-500">
                {activeProject.engine === 'lemo_opuscar'
                  ? 'Lemo-Opuscar ($0 video)'
                  : 'Motion Stills'}
              </div>
            </div>
          )}
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 p-8 overflow-y-auto">
          {batchProgress && (
            <div className="mb-6 max-w-4xl rounded-lg border border-blue-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {batchProgress.title}
                    </div>
                    <div className="text-xs text-slate-600 font-mono tabular-nums truncate">
                      Scene {batchProgress.current} of {batchProgress.total} · Working on Scene{' '}
                      {String(batchProgress.sceneNumber).padStart(2, '0')} ({batchProgress.sceneTitle})
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    {batchProgress.completedCount}/{batchProgress.total} saved
                  </span>
                  <button
                    type="button"
                    disabled={batchProgress.stopping}
                    onClick={handleStopBatch}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>{batchProgress.stopping ? 'Stopping after scene...' : 'Stop'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        4,
                        Math.round((batchProgress.completedCount / batchProgress.total) * 100),
                      )}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Auto-saving after every scene · Automatic cooldown & retries on 429 / 503 spikes</span>
                  <span className="font-mono tabular-nums">
                    {Math.round((batchProgress.completedCount / batchProgress.total) * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {busyLabel && !batchProgress && (
            <div className="mb-6 max-w-4xl rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 flex items-center gap-3">
              <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" />
              <span className="text-xs font-medium text-blue-900">{busyLabel}</span>
            </div>
          )}

          {statusMsg && !busyLabel && !batchProgress && (
            <div className="mb-6 max-w-4xl rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="text-xs font-medium text-emerald-900">{statusMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMsg(null)}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-900 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mb-6 max-w-4xl rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-rose-900">{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-xs font-medium text-rose-700 hover:text-rose-900 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {tab === 'system' && <SystemPricingView capabilities={capabilities} />}
          {tab === 'failover' && <FailoverChainView />}

          {tab === 'studio' && activeProject && (
            <>
              {activeProject.currentStage === 'setup' && (
                <SetupStage
                  project={activeProject}
                  busy={busy}
                  onChange={(patch) => void patchActive(patch)}
                  onRefine={() =>
                    void runAction(
                      'Refining your idea and writing scene script...',
                      (u) => `Script generated (${u.scenes.length} scenes). Review or tweak below.`,
                      () =>
                        api.refineIdea(activeProject.id, {
                          rawIdea: activeProject.rawIdea,
                          aspectRatio: activeProject.aspectRatio,
                          targetDurationSec: activeProject.targetDurationSec,
                          engine: activeProject.engine,
                        }),
                    )
                  }
                />
              )}

              {activeProject.currentStage === 'script' && (
                <ScriptStage
                  project={activeProject}
                  activeStyle={activeStyle}
                  busy={busy}
                  onChange={(patch) => void patchActive(patch)}
                  onRefineAgain={() =>
                    void runAction(
                      'Regenerating title, hook, and scenes...',
                      (u) => `Regenerated script (${u.scenes.length} scenes).`,
                      () =>
                        api.refineIdea(activeProject.id, {
                          rawIdea: activeProject.rawIdea,
                          aspectRatio: activeProject.aspectRatio,
                          targetDurationSec: activeProject.targetDurationSec,
                          engine: activeProject.engine,
                        }),
                    )
                  }
                  onBackToSetup={() => void patchActive({ currentStage: 'setup' })}
                  onContinue={() => void patchActive({ currentStage: 'style' })}
                />
              )}

              {activeProject.currentStage === 'style' && (
                <StyleStage
                  project={activeProject}
                  styles={styles}
                  estimate={estimates.storyboard}
                  remainingEstimate={estimates.storyboardRemaining}
                  busy={busy}
                  onSelectStyle={(styleId) => {
                    setStatusMsg('Visual style updated.');
                    void patchActive({ styleId });
                  }}
                  onChangeCustomPrompt={(customStylePrompt) =>
                    void patchActive({ customStylePrompt })
                  }
                  onSaveStyleToLibrary={async (payload) => {
                    setErrorMsg(null);
                    setBusyLabel('Saving visual style to local library...');
                    try {
                      const res = await api.saveStyle(payload);
                      setStyles(res.styles);
                      await patchActive({ styleId: res.style.id });
                      setStatusMsg(`Saved "${res.style.name}" to your local Style Library.`);
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to save style');
                    } finally {
                      setBusyLabel(null);
                    }
                  }}
                  onDeleteStyle={async (id) => {
                    const res = await api.deleteStyle(id);
                    setStyles(res.styles);
                    setStatusMsg('Style removed from local library.');
                  }}
                  onBackToScript={() => void patchActive({ currentStage: 'script' })}
                  onGoToSetup={() => void patchActive({ currentStage: 'setup' })}
                  onViewStoryboard={() => void patchActive({ currentStage: 'storyboard' })}
                  onResumeStoryboard={() => void runStoryboardBatch('resume')}
                  onGenerateStoryboard={() => void runStoryboardBatch('all')}
                />
              )}

              {activeProject.currentStage === 'storyboard' && (
                <StoryboardStage
                  project={activeProject}
                  activeStyle={activeStyle}
                  storyboardEstimate={estimates.storyboard}
                  remainingEstimate={estimates.storyboardRemaining}
                  scene1Estimate={estimates.scene1Gate}
                  busy={busy}
                  onUpdateScene={(idx: number, patch: Partial<SceneItem>) => {
                    const next = activeProject.scenes.map((s, i) =>
                      i === idx ? { ...s, ...patch } : s,
                    );
                    void patchActive({ scenes: next });
                  }}
                  onRegenerateScene={(sceneId) =>
                    void runAction(
                      'Regenerating selected scene...',
                      'Scene regenerated and saved.',
                      () => api.generateStoryboard(activeProject.id, sceneId),
                    )
                  }
                  onResumeRemaining={() => void runStoryboardBatch('resume')}
                  onBackToStyle={() => void patchActive({ currentStage: 'style' })}
                  onRenderScene1={() =>
                    void runAction(
                      'Generating Scene 1 voiceover + rendering Scene 1 video preview...',
                      'Scene 1 preview is ready. Watch it below before approving the full video.',
                      () => api.renderScene(activeProject.id, 0),
                    )
                  }
                />
              )}

              {activeProject.currentStage === 'scene1_gate' && (
                <SceneGateStage
                  project={activeProject}
                  activeStyle={activeStyle}
                  scene1Estimate={estimates.scene1Gate}
                  busy={busy}
                  onApproveScene1={() =>
                    void runAction(
                      'Unlocking full video render...',
                      'Scene 1 approved! You can now render the remaining scenes and stitch the MP4.',
                      () => api.approveScene1(activeProject.id),
                    )
                  }
                  onRetryScene1={() =>
                    void runAction(
                      'Re-rendering Scene 1 preview...',
                      'Scene 1 preview updated.',
                      () => api.renderScene(activeProject.id, 0),
                    )
                  }
                  onAutoFixLemo={() =>
                    void runAction(
                      'Auto-fixing Lemo-Opuscar Scene 1 HTML code...',
                      'Scene 1 code fixed. Click Retry Scene 1 to render the preview.',
                      () => api.fixLemoScene(activeProject.id, activeProject.scenes[0].id),
                    )
                  }
                  onChangeStyle={() => void patchActive({ currentStage: 'style' })}
                  onBackToStoryboard={() => void patchActive({ currentStage: 'storyboard' })}
                />
              )}

              {activeProject.currentStage === 'render' && (
                <RenderExportStage
                  project={activeProject}
                  activeStyle={activeStyle}
                  remainingEstimate={estimates.remainingScenes}
                  busy={busy}
                  onToggleSubtitles={(enabled) =>
                    void patchActive({ subtitlesEnabled: enabled })
                  }
                  onRenderRemaining={() => void runRenderRemainingBatch()}
                  onRenderSingleScene={(idx) =>
                    void runAction(
                      `Rendering Scene ${idx + 1}...`,
                      `Scene ${idx + 1} rendered.`,
                      () => api.renderScene(activeProject.id, idx),
                    )
                  }
                  onBackToGate={() => void patchActive({ currentStage: 'scene1_gate' })}
                  onStitchFinal={() =>
                    void runAction(
                      'Stitching scenes, voiceovers, and free captions via FFmpeg...',
                      'Final MP4 video stitched and ready to play or download!',
                      () => api.stitchFinal(activeProject.id, activeProject.subtitlesEnabled),
                    )
                  }
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
