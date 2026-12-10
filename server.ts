import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import type { SceneItem, VideoProject, VisualStylePreset } from './src/types.ts';
import {
  clearFailoverCooldowns,
  fixLemoSceneHtml,
  formatGeminiError,
  generateCustomStylePreset,
  generateLemoSceneHtml,
  generateSceneVoiceover,
  generateStoryboardImage,
  getFailoverChainState,
  refineIdeaAndScript,
  updateFailoverChainRows,
} from './server/gemini.ts';
import {
  appendCostLog,
  ensureFreshPricing,
  estimateStageActions,
  estimateTextTokensCost,
  tierFromUsd,
} from './server/pricing.ts';
import {
  finalVideoSignature,
  isScene1GateValid,
  isSceneAudioValid,
  isSceneRenderStale,
  sceneAudioSignature,
  sceneRenderSignature,
  sceneStoryboardSignature,
  scriptSpecSignature,
} from './src/lib/pipelineSync.ts';
import {
  buildSrtFromScenes,
  detectCapabilities,
  getAudioDurationSec,
  muxScenePreview,
  renderLemoSceneClip,
  renderMotionStillClip,
  stitchFinalVideo,
} from './server/renderer.ts';
import {
  deleteProject,
  deleteStyle,
  ensureDataDirs,
  getProject,
  getProjectDir,
  getProjectMediaPath,
  getVoiceSamplePath,
  listProjects,
  listStyles,
  saveProject,
  saveStyle,
} from './server/storage.ts';

ensureDataDirs();

const app = express();
app.use(express.json({ limit: '10mb' }));

// Health & local Mac Mini capability check
app.get('/api/health', async (_req, res) => {
  try {
    const caps = await detectCapabilities();
    res.json(caps);
  } catch (err) {
    res.status(500).json({ message: err instanceof Error ? err.message : 'Health check failed' });
  }
});

// Cached narrator voice preview
app.post('/api/voice-preview', async (req, res) => {
  try {
    const voiceName = String(req.body?.voiceName || 'Kore').trim();
    const voiceStyle = String(req.body?.voiceStyle || 'Clear, engaging documentary narrator').trim();
    const sampleText = `Hello! I am ${voiceName}. This is how your video narration will sound.`;
    const hash = crypto
      .createHash('sha1')
      .update(`${voiceName}:${voiceStyle}:${sampleText}`)
      .digest('hex')
      .slice(0, 10);
    const fileName = `sample-${voiceName.toLowerCase()}-${hash}.wav`;
    const samplePath = getVoiceSamplePath(fileName);

    let cached = true;
    if (!fs.existsSync(samplePath)) {
      cached = false;
      const tts = await generateSceneVoiceover({
        text: sampleText,
        voiceName,
        voiceStyle,
      });
      fs.writeFileSync(samplePath, tts.wavBuffer);
    }
    res.json({ audioUrl: `/media-voice/${encodeURIComponent(fileName)}`, cached });
  } catch (err) {
    const formatted = formatGeminiError(err, {
      operation: 'Voice Preview',
      model: 'gemini-3.8-flash-lite-tts',
    });
    res.status(formatted.status).json({ message: formatted.message });
  }
});

app.get('/media-voice/:fileName', (req, res) => {
  try {
    const filePath = getVoiceSamplePath(req.params.fileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(filePath);
  } catch {
    res.status(400).send('Invalid voice sample path');
  }
});

// Auto-synced Gemini pricing rates
app.get('/api/pricing', async (_req, res) => {
  res.json(await ensureFreshPricing());
});

// Multi-key / multi-model failover chain
app.get('/api/failover-chain', (_req, res) => {
  res.json(getFailoverChainState());
});

app.put('/api/failover-chain', (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    res.json(updateFailoverChainRows(rows));
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Failed to save failover chain' });
  }
});

app.post('/api/failover-chain/clear-cooldowns', (_req, res) => {
  res.json(clearFailoverCooldowns());
});

// Style library
app.get('/api/styles', (_req, res) => {
  res.json(listStyles());
});

app.post('/api/styles', async (req, res) => {
  try {
    const { generateFromPrompt, ...directStyle } = req.body as Partial<VisualStylePreset> & {
      generateFromPrompt?: string;
    };

    if (generateFromPrompt) {
      const result = await generateCustomStylePreset(generateFromPrompt);
      const created: VisualStylePreset = {
        id: `style-${crypto.randomUUID().slice(0, 8)}`,
        ...result.preset,
        isBuiltIn: false,
        createdAt: new Date().toISOString(),
      };
      const styles = saveStyle(created);
      res.json({ style: created, styles, costUsd: result.actualUsd });
      return;
    }

    if (!directStyle.name?.trim()) {
      res.status(400).json({ message: 'Style name is required.' });
      return;
    }

    const created: VisualStylePreset = {
      id: directStyle.id || `style-${crypto.randomUUID().slice(0, 8)}`,
      name: directStyle.name.trim(),
      description: directStyle.description?.trim() || 'Saved custom studio style',
      visualPromptPrefix: directStyle.visualPromptPrefix?.trim() || '',
      colorPalette: directStyle.colorPalette?.trim() || 'Balanced studio tones',
      cameraLanguage: directStyle.cameraLanguage?.trim() || 'Steady cinematic framing',
      lemoStyleGuide: directStyle.lemoStyleGuide?.trim() || directStyle.visualPromptPrefix?.trim() || '',
      isBuiltIn: false,
      createdAt: directStyle.createdAt || new Date().toISOString(),
    };
    const styles = saveStyle(created);
    res.json({ style: created, styles, costUsd: 0 });
  } catch (err) {
    const formatted = formatGeminiError(err, {
      operation: 'Custom Style Preset',
    });
    res.status(formatted.status).json({ message: formatted.message });
  }
});

app.delete('/api/styles/:id', (req, res) => {
  try {
    const styles = deleteStyle(req.params.id);
    res.json({ styles });
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Delete failed' });
  }
});

// Projects CRUD
app.get('/api/projects', (_req, res) => {
  res.json(listProjects());
});

app.post('/api/projects', (req, res) => {
  const styles = listStyles();
  const defaultStyle = styles[0];
  const now = new Date().toISOString();
  const project: VideoProject = {
    id: `proj-${crypto.randomUUID().slice(0, 8)}`,
    title: req.body?.title?.trim() || 'Untitled Video Project',
    rawIdea: req.body?.rawIdea || '',
    refinedConcept: '',
    hookLine: '',
    aspectRatio: req.body?.aspectRatio === '9:16' ? '9:16' : '16:9',
    targetDurationSec: Number(req.body?.targetDurationSec) || 30,
    engine: req.body?.engine || 'motion_stills',
    imageTier: req.body?.imageTier || 'standard',
    voiceName: req.body?.voiceName || 'Kore',
    voiceStyle: req.body?.voiceStyle || 'Clear, engaging documentary narrator',
    styleId: req.body?.styleId || defaultStyle?.id || 'editorial-documentary',
    customStylePrompt: '',
    currentStage: 'setup',
    scenes: [],
    scene1Approved: false,
    subtitlesEnabled: true,
    actualTotalUsd: 0,
    costLogs: [],
    createdAt: now,
    updatedAt: now,
  };
  res.json(saveProject(project));
});

app.get('/api/projects/:id', (req, res) => {
  try {
    const proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    res.json(proj);
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Invalid project' });
  }
});

app.patch('/api/projects/:id', (req, res) => {
  try {
    const existing = getProject(req.params.id);
    if (!existing) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    const updated = saveProject({ ...existing, ...req.body, id: existing.id });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Update failed' });
  }
});

app.delete('/api/projects/:id', (req, res) => {
  try {
    deleteProject(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Delete failed' });
  }
});

app.get('/api/projects/:id/estimates', async (req, res) => {
  try {
    await ensureFreshPricing();
    const proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    res.json(estimateStageActions(proj));
  } catch (err) {
    res.status(400).json({ message: err instanceof Error ? err.message : 'Estimate failed' });
  }
});

// Stage 2: Idea Refiner & Script Breakdown
app.post('/api/projects/:id/refine', async (req, res) => {
  try {
    const proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    const rawIdea = (req.body?.rawIdea ?? proj.rawIdea).trim();
    if (!rawIdea) {
      res.status(400).json({ message: 'Please enter a video idea first.' });
      return;
    }

    const aspectRatio = req.body?.aspectRatio ?? proj.aspectRatio;
    const targetDurationSec = Number(req.body?.targetDurationSec ?? proj.targetDurationSec) || 30;
    const engine = req.body?.engine ?? proj.engine;
    const est = estimateTextTokensCost(800, 1200);

    const refined = await refineIdeaAndScript({
      rawIdea,
      aspectRatio,
      targetDurationSec,
      engine,
    });

    const scenes: SceneItem[] = refined.scenes.map((s, idx) => ({
      id: `scene-${idx + 1}`,
      index: idx,
      title: s.title || `Scene ${idx + 1}`,
      durationSec: Math.max(3, Math.min(15, Number(s.durationSec) || 6)),
      narration: s.narration || '',
      visualPrompt: s.visualPrompt || '',
      motionDirection: s.motionDirection || 'Slow steady camera push',
      status: 'pending',
    }));

    let next: VideoProject = {
      ...proj,
      rawIdea,
      aspectRatio,
      targetDurationSec,
      engine,
      title: refined.title || proj.title,
      refinedConcept: refined.refinedConcept || '',
      hookLine: refined.hookLine || '',
      scenes,
      scriptSourceSignature: scriptSpecSignature({ rawIdea, targetDurationSec }),
      scene1Approved: false,
      finalVideoFile: undefined,
      srtFile: undefined,
      finalVideoSignature: undefined,
      currentStage: 'script',
    };

    next = appendCostLog(next, {
      step: 'Idea Refine & Script',
      model: refined.modelUsed,
      tier: tierFromUsd(refined.actualUsd),
      estimatedUsd: est,
      actualUsd: refined.actualUsd,
      inputTokens: refined.inputTokens,
      outputTokens: refined.outputTokens,
    });

    res.json(saveProject(next));
  } catch (err) {
    const formatted = formatGeminiError(err, {
      operation: 'Script Generation',
    });
    res.status(formatted.status).json({ message: formatted.message });
  }
});

// Stage 4: Generate Storyboard Frames OR Lemo-Opuscar Code (all scenes or single sceneId)
app.post('/api/projects/:id/storyboard', async (req, res) => {
  try {
    let proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    const targetSceneId = req.body?.sceneId as string | undefined;
    const styles = listStyles();
    const activeStyle = styles.find((s) => s.id === proj!.styleId) ?? styles[0];
    const stylePrefix = [activeStyle?.visualPromptPrefix, proj.customStylePrompt].filter(Boolean).join('. ');
    const lemoGuide = [activeStyle?.lemoStyleGuide, proj.customStylePrompt].filter(Boolean).join('. ');

    if (proj.scenes.length === 0) {
      res.status(400).json({
        message: 'No scenes in this project yet. Go to Step 01 and click "Refine Idea & Build Script" first.',
      });
      return;
    }

    const indicesToRun = proj.scenes
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => (!targetSceneId ? true : s.id === targetSceneId))
      .map(({ idx }) => idx);

    if (indicesToRun.length === 0) {
      res.status(400).json({ message: 'No matching scenes found.' });
      return;
    }

    for (const idx of indicesToRun) {
      const scene = proj.scenes[idx];
      try {
        const nextScenes = [...proj.scenes];
        if (proj.engine === 'lemo_opuscar') {
          const result = await generateLemoSceneHtml({
            scene,
            styleGuide: lemoGuide,
            aspectRatio: proj.aspectRatio,
            concept: proj.refinedConcept || proj.rawIdea,
          });
          const updatedScene: SceneItem = {
            ...scene,
            lemoHtmlCode: result.html,
            status: 'code_ready',
            error: undefined,
          };
          updatedScene.storyboardSignature = sceneStoryboardSignature(proj, updatedScene, activeStyle);
          nextScenes[idx] = updatedScene;
          proj = appendCostLog(
            {
              ...proj,
              scenes: nextScenes,
              ...(idx === 0 ? { scene1Approved: false } : {}),
              currentStage: proj.currentStage === 'style' ? 'storyboard' : proj.currentStage,
            },
            {
              step: `Lemo Scene ${idx + 1} Code`,
              model: result.modelUsed,
              tier: tierFromUsd(result.actualUsd),
              estimatedUsd: result.actualUsd,
              actualUsd: result.actualUsd,
              inputTokens: result.inputTokens,
              outputTokens: result.outputTokens,
            },
          );
        } else {
          const img = await generateStoryboardImage({
            scene,
            stylePrefix,
            cameraLanguage: activeStyle?.cameraLanguage || 'Steady framing',
            aspectRatio: proj.aspectRatio,
            imageTier: proj.imageTier,
          });
          const fileName = `scene-${idx + 1}-${Date.now()}.png`;
          fs.writeFileSync(getProjectMediaPath(proj.id, fileName), img.buffer);
          const updatedScene: SceneItem = {
            ...scene,
            storyboardImageFile: fileName,
            status: 'frame_ready',
            error: undefined,
          };
          updatedScene.storyboardSignature = sceneStoryboardSignature(proj, updatedScene, activeStyle);
          nextScenes[idx] = updatedScene;
          proj = appendCostLog(
            {
              ...proj,
              scenes: nextScenes,
              ...(idx === 0 ? { scene1Approved: false } : {}),
              currentStage: proj.currentStage === 'style' ? 'storyboard' : proj.currentStage,
            },
            {
              step: `Storyboard Frame ${idx + 1}`,
              model: img.model,
              tier: proj.imageTier === 'pro' ? '$$' : '$',
              estimatedUsd: img.actualUsd,
              actualUsd: img.actualUsd,
            },
          );
        }
        proj = saveProject(proj);
      } catch (err) {
        const fallbackModel =
          proj.engine === 'lemo_opuscar'
            ? undefined
            : proj.imageTier === 'pro'
              ? 'gemini-nano-banana-3'
              : 'gemini-3.1-flash-lite-image';
        const formatted = formatGeminiError(err, {
          operation:
            proj.engine === 'lemo_opuscar'
              ? `Lemo Scene ${idx + 1} Code`
              : `Storyboard Scene ${idx + 1}`,
          model: fallbackModel,
        });
        const nextScenes = [...proj.scenes];
        nextScenes[idx] = {
          ...scene,
          status: 'error',
          error: formatted.message,
        };
        const saved = saveProject({ ...proj, scenes: nextScenes });
        res.status(formatted.status).json({ message: formatted.message, project: saved });
        return;
      }
    }

    res.json(proj);
  } catch (err) {
    const formatted = formatGeminiError(err, { operation: 'Storyboard Generation' });
    res.status(formatted.status).json({ message: formatted.message });
  }
});

// 1-Click Auto-Fix for Lemo-Opuscar Scene HTML error
app.post('/api/projects/:id/fix-lemo', async (req, res) => {
  try {
    let proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    const sceneId = req.body?.sceneId as string;
    const idx = proj.scenes.findIndex((s) => s.id === sceneId);
    if (idx < 0) {
      res.status(404).json({ message: 'Scene not found.' });
      return;
    }
    const scene = proj.scenes[idx];
    if (!scene.lemoHtmlCode) {
      res.status(400).json({ message: 'No Lemo scene code to fix.' });
      return;
    }
    const fixed = await fixLemoSceneHtml({
      brokenHtml: scene.lemoHtmlCode,
      errorMessage: scene.error || 'Unknown Canvas runtime error',
      aspectRatio: proj.aspectRatio,
    });
    const styles = listStyles();
    const activeStyle = styles.find((s) => s.id === proj!.styleId) ?? styles[0];
    const nextScenes = [...proj.scenes];
    const updatedScene: SceneItem = {
      ...scene,
      lemoHtmlCode: fixed.html,
      status: 'code_ready',
      error: undefined,
    };
    updatedScene.storyboardSignature = sceneStoryboardSignature(proj, updatedScene, activeStyle);
    nextScenes[idx] = updatedScene;
    proj = appendCostLog(
      { ...proj, scenes: nextScenes, ...(idx === 0 ? { scene1Approved: false } : {}) },
      {
        step: `Auto-Fix Lemo Scene ${idx + 1}`,
        model: fixed.modelUsed,
        tier: '$',
        estimatedUsd: fixed.actualUsd,
        actualUsd: fixed.actualUsd,
        inputTokens: fixed.inputTokens,
        outputTokens: fixed.outputTokens,
      },
    );
    res.json(saveProject(proj));
  } catch (err) {
    const formatted = formatGeminiError(err, {
      operation: 'Auto-Fix Lemo Scene',
    });
    res.status(formatted.status).json({ message: formatted.message });
  }
});

async function renderSingleScene(proj: VideoProject, sceneIndex: number): Promise<VideoProject> {
  const scene = proj.scenes[sceneIndex];
  if (!scene) throw new Error('Scene not found.');

  let updatedProj = proj;
  const projectDir = getProjectDir(proj.id);
  const styles = listStyles();
  const activeStyle = styles.find((s) => s.id === proj.styleId) ?? styles[0];

  // 1. Voiceover TTS (reuse saved audio for $0 when voice & narration have not changed)
  const desiredAudioSig = sceneAudioSignature(proj, scene);
  let audioFile = scene.audioFile;
  let audioPath = audioFile ? getProjectMediaPath(proj.id, audioFile) : '';
  let audioDurationSec = scene.audioDurationSec;
  const canReuseAudio =
    Boolean(audioFile) &&
    Boolean(audioPath) &&
    fs.existsSync(audioPath) &&
    isSceneAudioValid(proj, scene);

  if (canReuseAudio && audioFile) {
    if (!audioDurationSec) {
      audioDurationSec = await getAudioDurationSec(audioPath);
    }
    updatedProj = appendCostLog(updatedProj, {
      step: `Reuse Voiceover Scene ${sceneIndex + 1}`,
      model: 'cached-local-wav',
      tier: '$0',
      estimatedUsd: 0,
      actualUsd: 0,
    });
  } else {
    const tts = await generateSceneVoiceover({
      text: scene.narration,
      voiceName: proj.voiceName,
      voiceStyle: proj.voiceStyle,
    });
    audioFile = `scene-${sceneIndex + 1}-vo-${Date.now()}.wav`;
    audioPath = getProjectMediaPath(proj.id, audioFile);
    fs.writeFileSync(audioPath, tts.wavBuffer);
    audioDurationSec = await getAudioDurationSec(audioPath);

    updatedProj = appendCostLog(updatedProj, {
      step: `Voiceover Scene ${sceneIndex + 1}`,
      model: 'gemini-3.8-flash-lite-tts',
      tier: '$',
      estimatedUsd: tts.actualUsd,
      actualUsd: tts.actualUsd,
    });
  }

  // 2. Render visual clip matched to audio duration
  const clipFile = `scene-${sceneIndex + 1}-clip-${Date.now()}.mp4`;
  const clipPath = getProjectMediaPath(proj.id, clipFile);
  const targetDur = Math.max(3, Math.ceil((audioDurationSec ?? scene.durationSec) + 0.4));

  if (proj.engine === 'lemo_opuscar') {
    if (!scene.lemoHtmlCode) {
      throw new Error(`Scene ${sceneIndex + 1} has no Lemo-Opuscar HTML code yet.`);
    }
    await renderLemoSceneClip({
      htmlCode: scene.lemoHtmlCode,
      outMp4Path: clipPath,
      durationSec: targetDur,
      aspectRatio: proj.aspectRatio,
    });
    updatedProj = appendCostLog(updatedProj, {
      step: `Lemo Render Scene ${sceneIndex + 1}`,
      model: 'local-playwright-ffmpeg',
      tier: '$0',
      estimatedUsd: 0,
      actualUsd: 0,
    });
  } else {
    if (!scene.storyboardImageFile) {
      throw new Error(`Scene ${sceneIndex + 1} has no storyboard image yet.`);
    }
    await renderMotionStillClip({
      imagePath: path.join(projectDir, scene.storyboardImageFile),
      outMp4Path: clipPath,
      durationSec: targetDur,
      aspectRatio: proj.aspectRatio,
      sceneIndex,
    });
    updatedProj = appendCostLog(updatedProj, {
      step: `Motion Still Scene ${sceneIndex + 1}`,
      model: 'local-ffmpeg-kenburns',
      tier: '$0',
      estimatedUsd: 0,
      actualUsd: 0,
    });
  }

  // 3. Mux scene preview (video + voiceover) for instant in-app playback
  const previewFile = `scene-${sceneIndex + 1}-preview-${Date.now()}.mp4`;
  const previewPath = getProjectMediaPath(proj.id, previewFile);
  await muxScenePreview({
    videoPath: clipPath,
    audioPath,
    outMp4Path: previewPath,
    durationSec: audioDurationSec ?? scene.durationSec,
  });

  const nextScenes = [...updatedProj.scenes];
  const renderedScene: SceneItem = {
    ...scene,
    storyboardSignature:
      scene.storyboardSignature ?? sceneStoryboardSignature(updatedProj, scene, activeStyle),
    audioFile,
    audioDurationSec,
    audioSignature: desiredAudioSig,
    videoClipFile: clipFile,
    previewMuxFile: previewFile,
    status: 'ready',
    error: undefined,
  };
  renderedScene.renderSignature = sceneRenderSignature(updatedProj, renderedScene, activeStyle);
  nextScenes[sceneIndex] = renderedScene;

  return saveProject({
    ...updatedProj,
    scenes: nextScenes,
  });
}

// Render a single scene (used primarily for Scene-1 Approval Gate & retries)
app.post('/api/projects/:id/render-scene', async (req, res) => {
  const sceneIndex = Number(req.body?.sceneIndex ?? 0);
  let proj = getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ message: 'Project not found.' });
    return;
  }
  if (!proj.scenes[sceneIndex]) {
    res.status(404).json({ message: 'Scene not found.' });
    return;
  }

  try {
    proj = await renderSingleScene(proj, sceneIndex);
    if (sceneIndex === 0 && proj.currentStage === 'storyboard') {
      proj = saveProject({ ...proj, currentStage: 'scene1_gate' });
    }
    res.json(proj);
  } catch (err) {
    const formatted = formatGeminiError(err, {
      operation: `Render Scene ${sceneIndex + 1}`,
    });
    const nextScenes = [...proj.scenes];
    nextScenes[sceneIndex] = {
      ...nextScenes[sceneIndex],
      status: 'error',
      error: formatted.message,
    };
    const saved = saveProject({ ...proj, scenes: nextScenes });
    res.status(formatted.status).json({ message: formatted.message, project: saved });
  }
});

// Approve Scene 1 & unlock remaining render
app.post('/api/projects/:id/approve-scene1', (req, res) => {
  const proj = getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ message: 'Project not found.' });
    return;
  }
  const updated = saveProject({
    ...proj,
    scene1Approved: true,
    currentStage: 'render',
  });
  res.json(updated);
});

// Render all remaining scenes after Scene-1 approval
app.post('/api/projects/:id/render-remaining', async (req, res) => {
  let proj = getProject(req.params.id);
  if (!proj) {
    res.status(404).json({ message: 'Project not found.' });
    return;
  }
  const styles = listStyles();
  const activeStyle = styles.find((s) => s.id === proj!.styleId) ?? styles[0];
  if (!isScene1GateValid(proj, activeStyle)) {
    res.status(400).json({ message: 'Please render and approve Scene 1 with the latest settings first.' });
    return;
  }

  for (let i = 0; i < proj.scenes.length; i++) {
    if (!isSceneRenderStale(proj, proj.scenes[i], activeStyle)) {
      continue;
    }
    try {
      proj = await renderSingleScene(proj, i);
    } catch (err) {
      const formatted = formatGeminiError(err, {
        operation: `Render Scene ${i + 1}`,
      });
      const nextScenes = [...proj.scenes];
      nextScenes[i] = {
        ...nextScenes[i],
        status: 'error',
        error: formatted.message,
      };
      const saved = saveProject({ ...proj, scenes: nextScenes });
      res.status(formatted.status).json({ message: formatted.message, project: saved });
      return;
    }
  }
  res.json(proj);
});

// Final FFmpeg Stitch + Free SRT Subtitles
app.post('/api/projects/:id/stitch', async (req, res) => {
  try {
    let proj = getProject(req.params.id);
    if (!proj) {
      res.status(404).json({ message: 'Project not found.' });
      return;
    }
    const subtitlesEnabled =
      typeof req.body?.subtitlesEnabled === 'boolean'
        ? req.body.subtitlesEnabled
        : proj.subtitlesEnabled;
    const styles = listStyles();
    const activeStyle = styles.find((s) => s.id === proj!.styleId) ?? styles[0];

    const projectDir = getProjectDir(proj.id);
    const srtFile = `captions-${Date.now()}.srt`;
    const srtPath = getProjectMediaPath(proj.id, srtFile);
    buildSrtFromScenes(proj.scenes, srtPath);

    const finalVideoFile = `final-${Date.now()}.mp4`;
    const finalVideoPath = getProjectMediaPath(proj.id, finalVideoFile);

    await stitchFinalVideo({
      projectDir,
      scenes: proj.scenes,
      srtPath,
      outMp4Path: finalVideoPath,
      subtitlesEnabled,
      aspectRatio: proj.aspectRatio,
    });

    const nextBase: VideoProject = {
      ...proj,
      subtitlesEnabled,
      finalVideoFile,
      srtFile,
      currentStage: 'render',
    };
    nextBase.finalVideoSignature = finalVideoSignature(nextBase, activeStyle);

    proj = appendCostLog(
      nextBase,
      {
        step: 'Final Stitch & Free Captions',
        model: 'local-ffmpeg',
        tier: '$0',
        estimatedUsd: 0,
        actualUsd: 0,
      },
    );

    res.json(saveProject(proj));
  } catch (err) {
    res.status(500).json({ message: err instanceof Error ? err.message : 'Stitch failed' });
  }
});

// Safe local media serving
app.get('/media/:projectId/:fileName', (req, res) => {
  try {
    const filePath = getProjectMediaPath(req.params.projectId, req.params.fileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(filePath);
  } catch {
    res.status(400).send('Invalid media path');
  }
});

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Chalchitra Studio running on http://localhost:${port}`);
    void ensureFreshPricing();
  });
}

startServer();
