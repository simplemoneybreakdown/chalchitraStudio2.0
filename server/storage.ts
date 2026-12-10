import fs from 'fs';
import path from 'path';
import type {
  FailoverChainRow,
  PricingConfig,
  VideoProject,
  VisualStylePreset,
} from '../src/types.ts';
import {
  finalVideoSignature,
  sceneAudioSignature,
  sceneRenderSignature,
  sceneStoryboardSignature,
  scriptSpecSignature,
} from '../src/lib/pipelineSync.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const VOICE_SAMPLES_DIR = path.join(DATA_DIR, 'voice-samples');
const STYLES_FILE = path.join(DATA_DIR, 'styles.json');
const PRICING_FILE = path.join(DATA_DIR, 'pricing.json');
const FAILOVER_FILE = path.join(DATA_DIR, 'failover-chain.json');

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILE_RE = /^[a-zA-Z0-9._-]{1,120}$/;

const BUILT_IN_STYLES: VisualStylePreset[] = [
  {
    id: 'editorial-documentary',
    name: 'Editorial Documentary',
    description: 'High-contrast 35mm photography feel, crisp shadows, natural lighting, calm storytelling.',
    visualPromptPrefix: 'Documentary editorial still, Leica 35mm film aesthetic, dramatic natural window light, rich authentic textures, muted cinematic color grading, no text overlays, no talking faces',
    colorPalette: 'Charcoal slate, warm tungsten highlights, muted olive shadows',
    cameraLanguage: 'Slow atmospheric push-in, shallow depth of field, medium-wide framing',
    lemoStyleGuide: 'Dark charcoal canvas (#111418), crisp bone white serif/sans typography (#F4F4F0), fine 1px hairline grids, subtle amber accent lines (#EAB308), smooth eased transitions',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'kinetic-whiteboard',
    name: 'Clean Whiteboard Explainer',
    description: 'Minimalist hand-drawn ink diagrams on warm paper, ideal for educational & how-to topics.',
    visualPromptPrefix: 'Clean editorial ink illustration on warm off-white textured paper, crisp black linework with selective cobalt blue and amber highlights, isometric visual diagram, no random text gibberish',
    colorPalette: 'Off-white paper (#FAF9F6), India ink (#18181B), cobalt accent (#2563EB)',
    cameraLanguage: 'Overhead flat-lay framing, steady progressive reveal',
    lemoStyleGuide: 'Warm paper background (#FAF9F6), progressive stroke-dashoffset SVG/Canvas line drawing animations, crisp charcoal ink (#18181B), cobalt blue callout highlights (#2563EB)',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'isometric-tech',
    name: 'Isometric Technical Lab',
    description: 'Precision studio 3D cutaway look with clean architectural geometry and rim lighting.',
    visualPromptPrefix: 'Clean scientific isometric 3D render, brushed aluminum and matte glass surfaces, subtle studio rim lighting on cool slate backdrop, precision engineering aesthetic, no text labels',
    colorPalette: 'Cool slate (#0F172A), silver alloy (#CBD5E1), sky cyan rim (#0EA5E9)',
    cameraLanguage: '45-degree isometric orbit, slow measured pan across components',
    lemoStyleGuide: 'Deep slate background (#0F172A), isometric vector/canvas grids, crisp cyan schematic paths (#38BDF8), smooth modular blocks sliding into alignment',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'storybook-watercolor',
    name: 'Atmospheric Watercolor',
    description: 'Soft painterly gouache and watercolor wash for folklore, travel, and human stories.',
    visualPromptPrefix: 'Hand-painted gouache and watercolor illustration on cold-press paper, soft atmospheric depth, warm golden hour wash, expressive brushstrokes, poetic storytelling frame, no text',
    colorPalette: 'Warm cream, burnt sienna, indigo twilight wash',
    cameraLanguage: 'Gentle lateral drift, soft vignette framing',
    lemoStyleGuide: 'Textured parchment canvas (#F5EFE6), layered translucent organic watercolor blobs animated smoothly with Perlin-like sine drift, warm sepia ink accents (#432818)',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'vox-data-motion',
    name: 'Modern Data Essay',
    description: 'Bold editorial motion graphics with high-contrast charts, callouts, and sharp geometric beats.',
    visualPromptPrefix: 'Bold modern editorial collage illustration, halftone newspaper texture mixed with crisp geometric shapes, high contrast studio lighting, clean minimalist composition, no garbled text',
    colorPalette: 'Crisp cream (#F8FAFC), obsidian (#09090B), vermilion accent (#DC2626)',
    cameraLanguage: 'Punchy rhythmic cuts, crisp framing, dynamic rule-of-thirds composition',
    lemoStyleGuide: 'High-contrast off-white (#F8FAFC) or obsidian (#09090B), bold animated bar/line data reveals, spring-eased kinetic headline cards, sharp vermilion highlights (#DC2626)',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'noir-mystery',
    name: 'Midnight Noir Archive',
    description: 'Moody chiaroscuro lighting, rain-slicked surfaces, and dramatic mystery atmosphere.',
    visualPromptPrefix: 'Moody neo-noir cinematic still, dramatic chiaroscuro venetian blind shadows, wet asphalt reflections, tungsten streetlamp glow, atmospheric fog, 35mm grain, no faces talking',
    colorPalette: 'Deep obsidian (#090D16), steel blue (#334155), sodium amber (#F59E0B)',
    cameraLanguage: 'Slow creeping dolly shot, low-angle suspense framing',
    lemoStyleGuide: 'Obsidian canvas (#090D16), dramatic spotlight radial gradients, subtle drifting dust particles, glowing amber timeline markers (#F59E0B), film-grain texture overlay',
    isBuiltIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_PRICING: PricingConfig = {
  geminiFlashInputPer1M: 1.5,
  geminiFlashOutputPer1M: 7.5,
  imageStandardPerImage: 0.0336,
  imageProPerImage: 0.0336,
  ttsPer1KChars: 0.01,
  sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
};

export function ensureDataDirs(): void {
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  fs.mkdirSync(VOICE_SAMPLES_DIR, { recursive: true });
  if (!fs.existsSync(STYLES_FILE)) {
    fs.writeFileSync(STYLES_FILE, JSON.stringify(BUILT_IN_STYLES, null, 2), 'utf-8');
  }
  if (!fs.existsSync(PRICING_FILE)) {
    fs.writeFileSync(PRICING_FILE, JSON.stringify(DEFAULT_PRICING, null, 2), 'utf-8');
  }
}

export function getVoiceSamplePath(fileName: string): string {
  ensureDataDirs();
  return path.join(VOICE_SAMPLES_DIR, sanitizeFileName(fileName));
}

export function sanitizeId(id: string): string {
  if (!SAFE_ID_RE.test(id)) {
    throw new Error('Invalid identifier format.');
  }
  return id;
}

export function sanitizeFileName(fileName: string): string {
  const base = path.basename(fileName);
  if (!SAFE_FILE_RE.test(base) || base !== fileName) {
    throw new Error('Invalid media filename.');
  }
  return base;
}

export function getProjectDir(projectId: string): string {
  ensureDataDirs();
  return path.join(PROJECTS_DIR, sanitizeId(projectId));
}

export function getProjectMediaPath(projectId: string, fileName: string): string {
  return path.join(getProjectDir(projectId), sanitizeFileName(fileName));
}

export function listProjects(): VideoProject[] {
  ensureDataDirs();
  const entries = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true });
  const projects: VideoProject[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    const jsonPath = path.join(PROJECTS_DIR, entry.name, 'project.json');
    if (!fs.existsSync(jsonPath)) continue;
    try {
      const raw = fs.readFileSync(jsonPath, 'utf-8');
      projects.push(normalizeProjectSignatures(JSON.parse(raw) as VideoProject));
    } catch {
      // Skip corrupted entries safely
    }
  }
  return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getProject(projectId: string): VideoProject | null {
  const jsonPath = path.join(getProjectDir(projectId), 'project.json');
  if (!fs.existsSync(jsonPath)) return null;
  return normalizeProjectSignatures(JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as VideoProject);
}

export function saveProject(project: VideoProject): VideoProject {
  const dir = getProjectDir(project.id);
  fs.mkdirSync(dir, { recursive: true });
  const updated: VideoProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(updated, null, 2), 'utf-8');
  return updated;
}

export function deleteProject(projectId: string): void {
  const dir = getProjectDir(projectId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function listStyles(): VisualStylePreset[] {
  ensureDataDirs();
  try {
    const parsed = JSON.parse(fs.readFileSync(STYLES_FILE, 'utf-8')) as VisualStylePreset[];
    return parsed;
  } catch {
    return BUILT_IN_STYLES;
  }
}

export function saveStyle(style: VisualStylePreset): VisualStylePreset[] {
  const styles = listStyles();
  const idx = styles.findIndex((s) => s.id === style.id);
  if (idx >= 0) {
    styles[idx] = style;
  } else {
    styles.unshift(style);
  }
  fs.writeFileSync(STYLES_FILE, JSON.stringify(styles, null, 2), 'utf-8');
  return styles;
}

export function deleteStyle(styleId: string): VisualStylePreset[] {
  const safe = sanitizeId(styleId);
  const styles = listStyles().filter((s) => s.id !== safe || s.isBuiltIn);
  fs.writeFileSync(STYLES_FILE, JSON.stringify(styles, null, 2), 'utf-8');
  return styles;
}

export function getPricingConfig(): PricingConfig {
  ensureDataDirs();
  try {
    return {
      ...DEFAULT_PRICING,
      ...(JSON.parse(fs.readFileSync(PRICING_FILE, 'utf-8')) as Partial<PricingConfig>),
    };
  } catch {
    return DEFAULT_PRICING;
  }
}

export function savePricingConfig(next: PricingConfig): PricingConfig {
  ensureDataDirs();
  fs.writeFileSync(PRICING_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function getStoredFailoverRows(): FailoverChainRow[] | null {
  ensureDataDirs();
  if (!fs.existsSync(FAILOVER_FILE)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(FAILOVER_FILE, 'utf-8')) as {
      rows?: FailoverChainRow[];
    };
    return Array.isArray(raw.rows) ? raw.rows : null;
  } catch {
    return null;
  }
}

export function saveStoredFailoverRows(rows: FailoverChainRow[]): FailoverChainRow[] {
  ensureDataDirs();
  fs.writeFileSync(
    FAILOVER_FILE,
    JSON.stringify({ rows, updatedAt: new Date().toISOString() }, null, 2),
    'utf-8',
  );
  return rows;
}

export function normalizeProjectSignatures(project: VideoProject): VideoProject {
  if (project.scenes.length === 0) return project;
  const styles = listStyles();
  const activeStyle = styles.find((s) => s.id === project.styleId) ?? styles[0];
  let changed = false;

  const scriptSourceSignature =
    project.scriptSourceSignature ?? ((changed = true), scriptSpecSignature(project));

  const scenes = project.scenes.map((scene) => {
    let next = scene;
    const hasSbAsset =
      project.engine === 'lemo_opuscar'
        ? Boolean(scene.lemoHtmlCode)
        : Boolean(scene.storyboardImageFile);

    if (hasSbAsset && !scene.storyboardSignature) {
      changed = true;
      next = { ...next, storyboardSignature: sceneStoryboardSignature(project, next, activeStyle) };
    }
    if (scene.audioFile && !scene.audioSignature) {
      changed = true;
      next = { ...next, audioSignature: sceneAudioSignature(project, next) };
    }
    if (scene.status === 'ready' && scene.videoClipFile && scene.audioFile && !scene.renderSignature) {
      changed = true;
      next = { ...next, renderSignature: sceneRenderSignature(project, next, activeStyle) };
    }
    return next;
  });

  let finalVideoSig = project.finalVideoSignature;
  if (project.finalVideoFile && !finalVideoSig) {
    changed = true;
    finalVideoSig = finalVideoSignature({ ...project, scenes }, activeStyle);
  }

  if (!changed) return project;
  return {
    ...project,
    scriptSourceSignature,
    scenes,
    finalVideoSignature: finalVideoSig,
  };
}
