import { Check, AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import type { PricingConfig, SystemCapabilities } from '../types.ts';

interface SystemPricingViewProps {
  capabilities: SystemCapabilities | null;
  pricing: PricingConfig;
  onSavePricing: (next: PricingConfig) => Promise<void>;
}

export function SystemPricingView({
  capabilities,
  pricing,
  onSavePricing,
}: SystemPricingViewProps) {
  const [draft, setDraft] = useState<PricingConfig>(pricing);
  const [savedMsg, setSavedMsg] = useState('');

  const handleSave = async () => {
    await onSavePricing(draft);
    setSavedMsg('Saved local pricing rates.');
    setTimeout(() => setSavedMsg(''), 2500);
  };

  const checks = [
    {
      label: 'Gemini API Key (Server Environment)',
      ok: Boolean(capabilities?.hasGeminiKey),
      hint: 'Configured via Settings > Secrets (or local .env GEMINI_API_KEY)',
    },
    {
      label: 'FFmpeg (Video & Audio Stitching)',
      ok: Boolean(capabilities?.ffmpeg),
      hint: 'Mac Mini one-time install: brew install ffmpeg',
    },
    {
      label: 'FFprobe (Exact Audio Timing for Free Subtitles)',
      ok: Boolean(capabilities?.ffprobe),
      hint: 'Included with Homebrew ffmpeg package',
    },
    {
      label: 'Chrome / Chromium (Lemo-Opuscar Local Frame Capture)',
      ok: Boolean(capabilities?.browserPath),
      hint: capabilities?.browserPath
        ? `Detected: ${capabilities.browserPath}`
        : 'Install Google Chrome or run: npx playwright install chromium',
    },
  ];

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Mac Mini Runtime & Cost Estimator Rates</h2>
        <p className="mt-1 text-sm text-slate-600">
          Verify local rendering tools and tune the rate table used for pre-run cost estimates.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {checks.map((item) => (
          <div key={item.label} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900">{item.label}</div>
              <div className="text-xs text-slate-500 font-mono mt-0.5">{item.hint}</div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
              {item.ok ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Check className="w-4 h-4" /> Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="w-4 h-4" /> Not Detected
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Estimator Pricing Table (USD)</h3>
          {savedMsg && <span className="text-xs text-emerald-700">{savedMsg}</span>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              ['geminiFlashInputPer1M', 'Flash Text Input ($ / 1M tokens)'],
              ['geminiFlashOutputPer1M', 'Flash Text Output ($ / 1M tokens)'],
              ['imageStandardPerImage', 'Standard Image ($ / frame)'],
              ['imageProPerImage', 'Pro Image ($ / frame)'],
              ['ttsPer1KChars', 'Voiceover TTS ($ / 1K chars)'],
            ] as Array<[keyof PricingConfig, string]>
          ).map(([key, label]) => (
            <label key={key} className="space-y-1">
              <span className="block text-xs font-medium text-slate-600">{label}</span>
              <input
                type="number"
                step="0.001"
                min="0"
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) || 0 })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
          ))}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            Save Pricing Rates
          </button>
        </div>
      </div>
    </div>
  );
}
