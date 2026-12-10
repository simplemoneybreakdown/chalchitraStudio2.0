import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  GripVertical,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type {
  FailoverChainRow,
  FailoverChainState,
  FailoverModelId,
} from '../types.ts';

const MODEL_OPTIONS: Array<{ id: FailoverModelId; label: string; note: string }> = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (gemini-4-hydrogen)', note: 'Low thinking · Best Lemo canvas quality' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash Lite (gemini-3.5-flash-lite)', note: 'High free quota · Minimal overhead' },
];

export function FailoverChainView() {
  const [state, setState] = useState<FailoverChainState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const loadState = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getFailoverChain();
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load failover chain');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, []);

  const persistRows = async (nextRows: FailoverChainRow[]) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.saveFailoverChain(nextRows);
      setState(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save failover chain');
    } finally {
      setSaving(false);
    }
  };

  const toPlainRows = (rows: FailoverChainState['rows']): FailoverChainRow[] =>
    rows.map(({ id, keySlotId, model, enabled }) => ({ id, keySlotId, model, enabled }));

  const handleReorder = (fromIdx: number, toIdx: number) => {
    if (!state || fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    const rows = toPlainRows(state.rows);
    const [moved] = rows.splice(fromIdx, 1);
    rows.splice(toIdx, 0, moved);
    void persistRows(rows);
  };

  const handleUpdateRow = (idx: number, patch: Partial<FailoverChainRow>) => {
    if (!state) return;
    const rows = toPlainRows(state.rows).map((r, i) => (i === idx ? { ...r, ...patch } : r));
    void persistRows(rows);
  };

  const handleDeleteRow = (idx: number) => {
    if (!state || state.rows.length <= 1) return;
    const rows = toPlainRows(state.rows).filter((_, i) => i !== idx);
    void persistRows(rows);
  };

  const handleAddRow = () => {
    if (!state) return;
    const rows = toPlainRows(state.rows);
    const slots = state.slots;
    // Pick first key+model combo not already present, or default to first slot + Flash Lite
    let chosenSlot = slots[0]?.id ?? 'GEMINI_API_KEY';
    let chosenModel: FailoverModelId = 'gemini-3.5-flash-lite';
    outer: for (const slot of slots) {
      for (const m of MODEL_OPTIONS) {
        if (!rows.some((r) => r.keySlotId === slot.id && r.model === m.id)) {
          chosenSlot = slot.id;
          chosenModel = m.id;
          break outer;
        }
      }
    }
    const nextRow: FailoverChainRow = {
      id: `row-${Date.now().toString(36)}`,
      keySlotId: chosenSlot,
      model: chosenModel,
      enabled: true,
    };
    void persistRows([...rows, nextRow]);
  };

  const handleClearCooldowns = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.clearFailoverCooldowns();
      setState(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset cooldowns');
    } finally {
      setSaving(false);
    }
  };

  const formatCooldown = (sec: number) => {
    if (sec < 60) return `${sec}s`;
    return `${Math.ceil(sec / 60)}m`;
  };

  const anyCooldown = Boolean(state?.rows.some((r) => r.coolingDown));

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Failover Chain & Multi-Account Priority</h2>
          <p className="mt-1 text-sm text-slate-600">
            Drag and drop rows to set the exact execution chain. When Row #1 hits a quota or rate limit, the studio automatically cools it down and continues with Row #2, Row #3, and so on without losing scene context.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {anyCooldown && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleClearCooldowns()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Cooldowns</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadState()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Slots</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Detected Server Key Slots (Zero raw key input UI) */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">Detected Google Account Key Slots</h3>
          </div>
          <span className="text-xs text-slate-500 font-mono">
            Configured in Settings &gt; Secrets or local .env
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(state?.slots ?? []).map((slot) => (
            <div
              key={slot.id}
              className={`rounded-md border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                slot.configured
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-amber-200 bg-amber-50/50'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">{slot.label}</div>
                <div className="text-[11px] font-mono text-slate-500 truncate">{slot.envVar}</div>
              </div>
              <span className="font-mono text-[11px] text-slate-700 shrink-0">{slot.maskedKey}</span>
            </div>
          ))}
        </div>

        <p className="text-xs text-slate-500">
          To add more Google accounts for multi-account rotation, add <span className="font-mono text-slate-700">GEMINI_API_KEY_2</span>, <span className="font-mono text-slate-700">GEMINI_API_KEY_3</span> (or comma-separated <span className="font-mono text-slate-700">GEMINI_API_KEYS</span>) in <strong>Settings &gt; Secrets</strong> or your Mac Mini <span className="font-mono text-slate-700">.env</span> file, then click <strong>Refresh Slots</strong>.
        </p>
      </div>

      {/* Drag & Drop Priority Chain */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Execution Priority Chain</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lemo Scene Code &amp; Auto-Fix follow Row #1 → Row #N strictly. Script &amp; Style prefer configured Flash Lite rows first to preserve Flash quota.
            </p>
          </div>
          <button
            type="button"
            disabled={saving || !state}
            onClick={handleAddRow}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Row</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {(state?.rows ?? []).map((row, idx) => {
            const isDragging = dragIdx === idx;
            const isDropTarget = dragOverIdx === idx && dragIdx !== null && dragIdx !== idx;
            return (
              <div
                key={row.id}
                draggable={!saving}
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverIdx !== idx) setDragOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (dragOverIdx === idx) setDragOverIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIdx !== null) handleReorder(dragIdx, idx);
                  setDragIdx(null);
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setDragOverIdx(null);
                }}
                className={`px-4 py-3 flex flex-wrap items-center gap-3 transition-colors ${
                  isDragging ? 'opacity-50 bg-slate-50' : 'bg-white'
                } ${isDropTarget ? 'border-t-2 border-t-blue-600 bg-blue-50/40' : ''} ${
                  !row.enabled ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-2 shrink-0 cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-700">
                  <GripVertical className="w-4 h-4" />
                  <span className="font-mono text-xs font-semibold text-slate-700 w-6">
                    #{idx + 1}
                  </span>
                </div>

                <select
                  value={row.keySlotId}
                  disabled={saving}
                  onChange={(e) => handleUpdateRow(idx, { keySlotId: e.target.value })}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none min-w-[180px]"
                >
                  {(state?.slots ?? []).map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.label} ({slot.maskedKey})
                    </option>
                  ))}
                  {!state?.slots.some((s) => s.id === row.keySlotId) && (
                    <option value={row.keySlotId}>{row.keySlotId} (Not configured)</option>
                  )}
                </select>

                <select
                  value={row.model}
                  disabled={saving}
                  onChange={(e) =>
                    handleUpdateRow(idx, { model: e.target.value as FailoverModelId })
                  }
                  className="flex-1 min-w-[230px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {MODEL_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2 ml-auto shrink-0">
                  {!row.configured ? (
                    <span className="font-mono text-[11px] text-amber-700">Key missing</span>
                  ) : row.coolingDown ? (
                    <span
                      title={row.cooldownReason}
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-700"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Cooldown {formatCooldown(row.cooldownRemainingSec)}</span>
                    </span>
                  ) : row.enabled ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Ready</span>
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] text-slate-400">Paused</span>
                  )}

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleUpdateRow(idx, { enabled: !row.enabled })}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {row.enabled ? 'Disable' : 'Enable'}
                  </button>

                  <div className="flex items-center border border-slate-200 rounded-md overflow-hidden">
                    <button
                      type="button"
                      disabled={saving || idx === 0}
                      onClick={() => handleReorder(idx, idx - 1)}
                      aria-label="Move up"
                      className="p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={saving || idx === (state?.rows.length ?? 1) - 1}
                      onClick={() => handleReorder(idx, idx + 1)}
                      aria-label="Move down"
                      className="p-1 text-slate-500 hover:bg-slate-50 border-l border-slate-200 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {(state?.rows.length ?? 0) > 1 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleDeleteRow(idx)}
                      aria-label="Remove row"
                      className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
