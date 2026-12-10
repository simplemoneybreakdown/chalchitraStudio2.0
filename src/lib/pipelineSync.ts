import type { SceneItem, VideoProject, VisualStylePreset } from '../types.ts';

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function scriptSpecSignature(proj: Pick<VideoProject, 'rawIdea' | 'targetDurationSec'>): string {
  return shortHash(`${proj.rawIdea.trim()}||${proj.targetDurationSec}`);
}

export function styleSpecSignature(
  proj: Pick<VideoProject, 'styleId' | 'customStylePrompt'>,
  style?: VisualStylePreset | null,
): string {
  return shortHash(
    [
      proj.styleId,
      proj.customStylePrompt.trim(),
      style?.visualPromptPrefix ?? '',
      style?.lemoStyleGuide ?? '',
      style?.cameraLanguage ?? '',
    ].join('||'),
  );
}

export function sceneAudioSignature(
  proj: Pick<VideoProject, 'voiceName' | 'voiceStyle'>,
  scene: Pick<SceneItem, 'narration'>,
): string {
  return shortHash(`${proj.voiceName}||${proj.voiceStyle.trim()}||${scene.narration.trim()}`);
}

export function sceneStoryboardSignature(
  proj: Pick<VideoProject, 'engine' | 'imageTier' | 'styleId' | 'customStylePrompt' | 'refinedConcept'>,
  scene: Pick<SceneItem, 'title' | 'narration' | 'visualPrompt' | 'motionDirection'>,
  style?: VisualStylePreset | null,
): string {
  const styleSig = styleSpecSignature(proj, style);
  if (proj.engine === 'lemo_opuscar') {
    return shortHash(
      [
        'lemo_opuscar',
        styleSig,
        proj.refinedConcept.trim(),
        scene.title.trim(),
        scene.narration.trim(),
        scene.visualPrompt.trim(),
        scene.motionDirection.trim(),
      ].join('||'),
    );
  }
  return shortHash(
    [
      'motion_stills',
      proj.imageTier,
      styleSig,
      scene.visualPrompt.trim(),
      scene.motionDirection.trim(),
      scene.narration.trim(),
    ].join('||'),
  );
}

export function sceneRenderSignature(
  proj: Pick<
    VideoProject,
    'aspectRatio' | 'engine' | 'imageTier' | 'voiceName' | 'voiceStyle' | 'styleId' | 'customStylePrompt' | 'refinedConcept'
  >,
  scene: Pick<
    SceneItem,
    'title' | 'narration' | 'visualPrompt' | 'motionDirection' | 'durationSec' | 'lemoHtmlCode' | 'storyboardImageFile'
  >,
  style?: VisualStylePreset | null,
): string {
  const audioSig = sceneAudioSignature(proj, scene);
  const sbSig = sceneStoryboardSignature(proj, scene, style);
  const assetFingerprint =
    proj.engine === 'lemo_opuscar'
      ? shortHash(scene.lemoHtmlCode ?? '')
      : (scene.storyboardImageFile ?? '');
  return shortHash(`${proj.aspectRatio}||${proj.engine}||${audioSig}||${sbSig}||${assetFingerprint}||${scene.durationSec}`);
}

export function finalVideoSignature(
  proj: Pick<
    VideoProject,
    | 'aspectRatio'
    | 'engine'
    | 'imageTier'
    | 'voiceName'
    | 'voiceStyle'
    | 'styleId'
    | 'customStylePrompt'
    | 'refinedConcept'
    | 'subtitlesEnabled'
    | 'scenes'
  >,
  style?: VisualStylePreset | null,
): string {
  const parts = proj.scenes.map(
    (s) =>
      `${s.id}:${sceneRenderSignature(proj, s, style)}:${s.videoClipFile ?? ''}:${s.audioFile ?? ''}`,
  );
  return shortHash(`${proj.subtitlesEnabled}||${proj.aspectRatio}||${parts.join('|')}`);
}

export function isScriptOutdated(proj: VideoProject): boolean {
  if (proj.scenes.length === 0 || !proj.scriptSourceSignature) return false;
  return proj.scriptSourceSignature !== scriptSpecSignature(proj);
}

export function isSceneStoryboardStale(
  proj: VideoProject,
  scene: SceneItem,
  style?: VisualStylePreset | null,
): boolean {
  if (scene.status === 'error') return true;
  const hasAsset =
    proj.engine === 'lemo_opuscar'
      ? Boolean(scene.lemoHtmlCode)
      : Boolean(scene.storyboardImageFile);
  if (!hasAsset) return true;
  if (!scene.storyboardSignature) return false;
  return scene.storyboardSignature !== sceneStoryboardSignature(proj, scene, style);
}

export function isSceneAudioValid(proj: VideoProject, scene: SceneItem): boolean {
  if (!scene.audioFile) return false;
  if (!scene.audioSignature) return true;
  return scene.audioSignature === sceneAudioSignature(proj, scene);
}

export function isSceneRenderStale(
  proj: VideoProject,
  scene: SceneItem,
  style?: VisualStylePreset | null,
): boolean {
  if (scene.status !== 'ready' || !scene.videoClipFile || !scene.audioFile) return true;
  if (!isSceneAudioValid(proj, scene)) return true;
  if (isSceneStoryboardStale(proj, scene, style)) return true;
  if (!scene.renderSignature) return false;
  return scene.renderSignature !== sceneRenderSignature(proj, scene, style);
}

export function isScene1GateValid(proj: VideoProject, style?: VisualStylePreset | null): boolean {
  if (!proj.scene1Approved || proj.scenes.length === 0) return false;
  return !isSceneRenderStale(proj, proj.scenes[0], style);
}

export function isFinalVideoStale(proj: VideoProject, style?: VisualStylePreset | null): boolean {
  if (!proj.finalVideoFile) return false;
  if (proj.scenes.some((s) => isSceneRenderStale(proj, s, style))) return true;
  if (!proj.finalVideoSignature) return false;
  return proj.finalVideoSignature !== finalVideoSignature(proj, style);
}

export interface ProjectSyncSummary {
  scriptOutdated: boolean;
  staleStoryboardCount: number;
  staleAudioCount: number;
  staleRenderCount: number;
  scene1GateValid: boolean;
  finalVideoStale: boolean;
}

export function getProjectSyncSummary(
  proj: VideoProject,
  style?: VisualStylePreset | null,
): ProjectSyncSummary {
  const scriptOutdated = isScriptOutdated(proj);
  const staleStoryboardCount = proj.scenes.filter((s) =>
    isSceneStoryboardStale(proj, s, style),
  ).length;
  const staleAudioCount = proj.scenes.filter((s) => !isSceneAudioValid(proj, s)).length;
  const staleRenderCount = proj.scenes.filter((s) =>
    isSceneRenderStale(proj, s, style),
  ).length;
  const scene1GateValid = isScene1GateValid(proj, style);
  const finalVideoStale = isFinalVideoStale(proj, style);
  return {
    scriptOutdated,
    staleStoryboardCount,
    staleAudioCount,
    staleRenderCount,
    scene1GateValid,
    finalVideoStale,
  };
}
