import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Minus, Plus } from 'lucide-react';

interface UtcDatetimePickerProps {
  /** UTC value in "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss" or ISO string */
  value: string;
  /** Emits "YYYY-MM-DDTHH:mm" (or "YYYY-MM-DDTHH:mm:ss" when showSeconds=true) */
  onChange: (nextVal: string) => void;
  showSeconds?: boolean;
  accent?: 'emerald' | 'amber' | 'sky';
  ariaLabel?: string;
  className?: string;
}

interface UtcParts {
  dateStr: string; // YYYY-MM-DD
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function parseUtcParts(val: string): UtcParts {
  let d = new Date();
  if (val) {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      const normalized = trimmed.length === 16 ? `${trimmed}:00.000Z` : `${trimmed}.000Z`;
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) d = parsed;
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) d = parsed;
    }
  }
  const yyyy = d.getUTCFullYear();
  const mm = pad2(d.getUTCMonth() + 1);
  const dd = pad2(d.getUTCDate());
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

function formatDateShort(dateStr: string): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const monIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${m[3]} ${months[monIdx]} ${m[1]}`;
}

function buildUtcString(d: Date, showSeconds: boolean): string {
  const yyyy = d.getUTCFullYear();
  const mm = pad2(d.getUTCMonth() + 1);
  const dd = pad2(d.getUTCDate());
  const hh = pad2(d.getUTCHours());
  const min = pad2(d.getUTCMinutes());
  if (showSeconds) {
    const sec = pad2(d.getUTCSeconds());
    return `${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}`;
  }
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function partsToDate(parts: UtcParts): Date {
  const iso = `${parts.dateStr}T${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}.000Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

interface NumericUnitCellProps {
  value: number;
  max: number;
  label: string;
  onStep: (delta: number) => void;
  onSetDirect: (val: number) => void;
}

/**
 * Single 24h unit stepper (HH / MM / SS):
 * - Direct numeric keyboard input
 * - Single-step -/+ micro buttons
 * - Throttled native non-passive mouse wheel (strictly ±1 unit per notch, never scrolls outer page)
 */
const NumericUnitCell: React.FC<NumericUnitCellProps> = ({
  value,
  max,
  label,
  onStep,
  onSetDirect,
}) => {
  const [draft, setDraft] = useState<string>(pad2(value));
  const [focused, setFocused] = useState<boolean>(false);
  const cellRef = useRef<HTMLDivElement>(null);
  const lastWheelTsRef = useRef<number>(0);
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  useEffect(() => {
    if (!focused) {
      setDraft(pad2(value));
    }
  }, [value, focused]);

  useEffect(() => {
    const el = cellRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastWheelTsRef.current < 130) return; // Strict single-step throttle
      if (Math.abs(e.deltaY) < 1) return;
      lastWheelTsRef.current = now;
      onStepRef.current(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const commitDraft = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      setDraft(pad2(value));
      return;
    }
    const num = Math.max(0, Math.min(max, Number(digits)));
    onSetDirect(num);
    setDraft(pad2(num));
  };

  return (
    <div
      ref={cellRef}
      title={`${label} (00–${pad2(max)})`}
      className="inline-flex items-center h-[34px] rounded-md bg-[#111827] border border-slate-700/90 focus-within:border-[#38BDF8] overflow-hidden select-none"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Decrease ${label}`}
        onClick={() => onStep(-1)}
        className="w-6 h-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 active:bg-slate-700 transition"
      >
        <Minus className="w-3 h-3" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        maxLength={2}
        aria-label={label}
        value={focused ? draft : pad2(value)}
        onFocus={(e) => {
          setFocused(true);
          setDraft(pad2(value));
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const clean = e.target.value.replace(/\D/g, '').slice(0, 2);
          setDraft(clean);
          if (clean.length === 2) {
            const num = Math.max(0, Math.min(max, Number(clean)));
            onSetDirect(num);
          }
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onStep(1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onStep(-1);
          } else if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        className="w-7 h-full bg-transparent text-center font-mono tabular-nums text-[13px] font-bold text-white focus:outline-none"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Increase ${label}`}
        onClick={() => onStep(1)}
        className="w-6 h-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 active:bg-slate-700 transition"
      >
        <Plus className="w-3 h-3" />
      </button>
    </div>
  );
};

/**
 * Strict 24-hour UTC Datetime Picker (zero AM/PM on any OS/browser):
 * - Compact native date selector pill (calendar only, never AM/PM)
 * - Dedicated 24h HH (00–23), MM (00–59), and optional SS (00–59) steppers
 *   supporting keyboard typing, ±1 micro buttons, and throttled ±1 wheel scroll.
 */
export const UtcDatetimePicker: React.FC<UtcDatetimePickerProps> = ({
  value,
  onChange,
  showSeconds = false,
  accent = 'sky',
  ariaLabel = 'UTC Date and Time',
  className = '',
}) => {
  const parts = parseUtcParts(value);

  const emitDate = (d: Date) => {
    onChange(buildUtcString(d, showSeconds));
  };

  const handleDateChange = (nextDateStr: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDateStr)) return;
    emitDate(partsToDate({ ...parts, dateStr: nextDateStr }));
  };

  const handleStepMs = (deltaMs: number) => {
    const base = partsToDate(parts);
    emitDate(new Date(base.getTime() + deltaMs));
  };

  const handleSetField = (field: 'hour' | 'minute' | 'second', nextVal: number) => {
    emitDate(partsToDate({ ...parts, [field]: nextVal }));
  };

  const borderColor =
    accent === 'emerald'
      ? 'border-emerald-500/35 hover:border-emerald-400/60'
      : accent === 'amber'
      ? 'border-amber-500/35 hover:border-amber-400/60'
      : 'border-slate-700/90 hover:border-[#38BDF8]/60';

  const iconColor =
    accent === 'emerald'
      ? 'text-emerald-400'
      : accent === 'amber'
      ? 'text-amber-400'
      : 'text-[#38BDF8]';

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#0B0F19] border px-2 py-1.5 transition ${borderColor} ${className}`}
    >
      {/* Calendar Date Pill (Date only — never renders AM/PM) */}
      <div className="relative h-[34px] rounded-md bg-[#111827] border border-slate-700/90 hover:border-slate-500 px-2.5 inline-flex items-center gap-1.5 select-none shrink-0">
        <Calendar className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} />
        <span className="font-mono tabular-nums text-[12px] font-semibold text-slate-100 whitespace-nowrap pointer-events-none">
          {formatDateShort(parts.dateStr)}
        </span>
        <input
          type="date"
          value={parts.dateStr}
          aria-label={`${ariaLabel} Date`}
          onChange={(e) => handleDateChange(e.target.value)}
          onClick={(e) => {
            try {
              (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
            } catch {
              // Safari / iOS opens native date picker on tap
            }
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-[16px]"
        />
      </div>

      {/* Strict 24h HH : MM (: SS) Z Steppers */}
      <div className="inline-flex items-center gap-1 shrink-0">
        <NumericUnitCell
          value={parts.hour}
          max={23}
          label="UTC Hour"
          onStep={(delta) => handleStepMs(delta * 3_600_000)}
          onSetDirect={(v) => handleSetField('hour', v)}
        />
        <span className="font-mono font-bold text-slate-400 text-xs select-none">:</span>
        <NumericUnitCell
          value={parts.minute}
          max={59}
          label="UTC Minute"
          onStep={(delta) => handleStepMs(delta * 60_000)}
          onSetDirect={(v) => handleSetField('minute', v)}
        />
        {showSeconds && (
          <>
            <span className="font-mono font-bold text-slate-400 text-xs select-none">:</span>
            <NumericUnitCell
              value={parts.second}
              max={59}
              label="UTC Second"
              onStep={(delta) => handleStepMs(delta * 1_000)}
              onSetDirect={(v) => handleSetField('second', v)}
            />
          </>
        )}
        <span className="font-mono text-[11px] font-bold text-[#38BDF8] pl-0.5 select-none">
          Z
        </span>
      </div>
    </div>
  );
};
