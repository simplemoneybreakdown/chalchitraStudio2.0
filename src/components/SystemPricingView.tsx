import { Check, AlertTriangle } from 'lucide-react';
import type { SystemCapabilities } from '../types.ts';

interface SystemPricingViewProps {
  capabilities: SystemCapabilities | null;
}

export function SystemPricingView({ capabilities }: SystemPricingViewProps) {
  const keyCount = capabilities?.configuredKeyCount ?? (capabilities?.hasGeminiKey ? 1 : 0);
  const checks = [
    {
      label: 'Gemini API Key (Server Environment)',
      ok: Boolean(capabilities?.hasGeminiKey),
      hint:
        keyCount > 1
          ? `${keyCount} key slots detected via Settings > Secrets / .env (manage order in Failover Chain tab)`
          : 'Configured via Settings > Secrets (or local .env GEMINI_API_KEY)',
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
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Mac Mini Runtime Setup</h2>
        <p className="mt-1 text-sm text-slate-600">
          Verify the local rendering tools and environment detected on your machine. Gemini API rates are synced automatically.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {checks.map((item) => (
          <div key={item.label} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900">{item.label}</div>
              <div className="text-xs text-slate-500 font-mono mt-0.5 break-all">{item.hint}</div>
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
    </div>
  );
}
