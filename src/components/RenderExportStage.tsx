import { ArrowLeft, Download, Film, Loader2, RefreshCw } from 'lucide-react';
import { formatUsd, mediaUrl } from '../api.ts';
import type { StepCostEstimate, VideoProject } from '../types.ts';
import { CostLabel } from './CostLabel.tsx';

interface RenderExportStageProps {
  project: VideoProject;
  remainingEstimate?: StepCostEstimate;
  busy: boolean;
  onToggleSubtitles: (enabled: boolean) => void;
  onRenderRemaining: () => void;
  onRenderSingleScene: (sceneIndex: number) => void;
  onBackToGate: () => void;
  onStitchFinal: () => void;
}

export function RenderExportStage({
  project,
  remainingEstimate,
  busy,
  onToggleSubtitles,
  onRenderRemaining,
  onRenderSingleScene,
  onBackToGate,
  onStitchFinal,
}: RenderExportStageProps) {
  const readyCount = project.scenes.filter((s) => s.status === 'ready').length;
  const allReady = readyCount === project.scenes.length && project.scenes.length > 0;
  const finalSrc = mediaUrl(project.id, project.finalVideoFile);
  const srtSrc = mediaUrl(project.id, project.srtFile);

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">06. Full Render, Free Captions & Export</h2>
          <p className="mt-1 text-sm text-slate-600">
            Render remaining scenes, toggle free FFmpeg burned-in captions, and stitch your final video locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onBackToGate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Scene 1 Gate</span>
          </button>

          {!allReady && (
            <button
              type="button"
              disabled={busy}
              onClick={onRenderRemaining}
              className="inline-flex items-center gap-2.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{busy ? 'Rendering Scenes...' : 'Render Remaining Scenes'}</span>
              {remainingEstimate && (
                <CostLabel
                  tier={remainingEstimate.tier}
                  estimatedUsd={remainingEstimate.estimatedUsd}
                  inverted
                />
              )}
            </button>
          )}

          <button
            type="button"
            disabled={busy || !allReady}
            onClick={onStitchFinal}
            className="inline-flex items-center gap-2.5 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
            <span>{busy ? 'Stitching MP4...' : 'Stitch Final Video'}</span>
            <CostLabel tier="$0" inverted />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div>
          <div className="text-sm font-medium text-slate-900">
            Burn-in Auto Subtitles (Free · $0)
          </div>
          <div className="text-xs text-slate-500">
            Generated directly from narration text and exact measured audio clip lengths via FFmpeg.
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleSubtitles(!project.subtitlesEnabled)}
          className={`px-3.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
            project.subtitlesEnabled
              ? 'border-blue-600 bg-blue-50 text-blue-800'
              : 'border-slate-300 bg-white text-slate-600'
          }`}
        >
          {project.subtitlesEnabled ? 'Captions Enabled' : 'Captions Off'}
        </button>
      </div>

      {finalSrc && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="bg-slate-950">
            <video
              key={finalSrc}
              src={finalSrc}
              controls
              playsInline
              className={`w-full mx-auto ${
                project.aspectRatio === '9:16' ? 'max-h-[540px]' : 'aspect-video'
              }`}
            />
          </div>
          <div className="p-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200">
            <div className="text-sm text-slate-700">
              <span className="font-semibold text-slate-900">{project.title}</span>
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono text-xs tabular-nums">{project.aspectRatio}</span>
              <span className="mx-2 text-slate-300">·</span>
              <span className="font-mono text-xs tabular-nums">
                Total Spend: {formatUsd(project.actualTotalUsd)}
              </span>
            </div>
            <div className="flex items-center gap-3">
              {srtSrc && (
                <a
                  href={srtSrc}
                  download={`${project.title.replace(/\s+/g, '_')}.srt`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .SRT</span>
                </a>
              )}
              <a
                href={finalSrc}
                download={`${project.title.replace(/\s+/g, '_')}.mp4`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download MP4</span>
              </a>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">
            Scene Status ({readyCount}/{project.scenes.length} ready)
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {project.scenes.map((scene, idx) => (
            <div key={scene.id} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 truncate">
                  {String(idx + 1).padStart(2, '0')}. {scene.title}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {scene.status} · {scene.audioDurationSec ?? scene.durationSec}s
                  {scene.error ? ` · ${scene.error}` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRenderSingleScene(idx)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>{scene.status === 'ready' ? 'Re-render' : 'Render'}</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">Project Cost Ledger</span>
          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
            Total: {formatUsd(project.actualTotalUsd)}
          </span>
        </div>
        {project.costLogs.length === 0 ? (
          <div className="px-4 py-4 text-xs text-slate-500">No API usage recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2 font-medium">Step</th>
                  <th className="px-4 py-2 font-medium">Model / Engine</th>
                  <th className="px-4 py-2 font-medium text-right">Tokens</th>
                  <th className="px-4 py-2 font-medium text-right">Tier</th>
                  <th className="px-4 py-2 font-medium text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {project.costLogs.map((log) => (
                  <tr key={log.id} className="text-slate-700">
                    <td className="px-4 py-2 font-sans text-slate-900">{log.step}</td>
                    <td className="px-4 py-2">{log.model}</td>
                    <td className="px-4 py-2 text-right">
                      {log.inputTokens || log.outputTokens
                        ? `${log.inputTokens ?? 0} / ${log.outputTokens ?? 0}`
                        : '—'}
                    </td>
                    <td className="px-4 py-2 text-right">{log.tier}</td>
                    <td className="px-4 py-2 text-right">{formatUsd(log.actualUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
