import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileUp } from 'lucide-react';
import { ParsedFlightPlan, parseFlightPlanText } from '../utils/flightPlanParser';

interface FlightPlanDropzoneProps {
  onParsed: (plan: ParsedFlightPlan) => void;
  compact?: boolean;
}

export const FlightPlanDropzone: React.FC<FlightPlanDropzoneProps> = ({
  onParsed,
  compact = false,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = parseFlightPlanText(text, file.name);
        onParsed(parsed);

        const flightLabel = parsed.flightNo
          ? `${parsed.flightNo}${
              parsed.rawFlightId && parsed.rawFlightId !== parsed.flightNo
                ? ` (${parsed.rawFlightId})`
                : ''
            } · `
          : '';
        setStatus({
          type: 'success',
          text: `已解析 ${file.name} (${parsed.format.toUpperCase()}): ${flightLabel}${parsed.depIcao} → ${parsed.arrIcao}${
            parsed.altnIcao ? ` (ALTN ${parsed.altnIcao})` : ''
          }${parsed.airacCycle ? ` · AIRAC ${parsed.airacCycle}` : ''} · ${parsed.waypointCount} 个航路点`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '飞行计划文件解析失败';
        setStatus({ type: 'error', text: msg });
      }
    };
    reader.onerror = () => {
      setStatus({ type: 'error', text: '读取本地文件失败，请重试。' });
    };
    reader.readAsText(file);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="space-y-2">
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        className={`cursor-pointer rounded-xl border border-dashed transition flex items-center gap-3 ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
        } ${
          isDragging
            ? 'bg-[#006564]/30 border-[#38BDF8] text-white'
            : 'bg-[#0B0F19]/80 border-slate-700 hover:border-[#38BDF8]/60 hover:bg-[#0B0F19] text-slate-300'
        }`}
      >
        <div className="p-2 rounded-lg bg-[#006564]/30 border border-[#006564] text-[#38BDF8] shrink-0">
          <FileUp className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-white">
            拖入或点击选择 <span className="font-mono text-[#38BDF8]">.fpl</span> /{' '}
            <span className="font-mono text-[#38BDF8]">.pln</span> 飞行计划自动填表
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            纯本地浏览器解析（SimBrief / iniBuilds .fpl &amp; MSFS .pln），自动提取航班号、AIRAC、SID/跑道、航路与燃油备注
          </div>
        </div>
        <span className="hidden sm:inline-block px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200 shrink-0">
          选择文件
        </span>
        <input
          ref={inputRef}
          type="file"
          accept=".fpl,.pln,.xml,.txt"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {status && (
        <div
          className={`px-3 py-2 rounded-lg text-xs flex items-center gap-2 border ${
            status.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {status.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-mono text-[11px] break-all">{status.text}</span>
        </div>
      )}
    </div>
  );
};
