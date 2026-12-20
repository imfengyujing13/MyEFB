import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, CloudDownload, FileUp, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { fetchSimbriefLatestOfp } from '../services/simbriefService';
import { ParsedFlightPlan, parseFlightPlanText } from '../utils/flightPlanParser';

interface FlightPlanDropzoneProps {
  onParsed: (plan: ParsedFlightPlan) => void;
  simbriefUsername?: string;
  onSaveSimbriefUsername?: (username: string) => void;
  compact?: boolean;
}

export const FlightPlanDropzone: React.FC<FlightPlanDropzoneProps> = ({
  onParsed,
  simbriefUsername = '',
  onSaveSimbriefUsername,
  compact = false,
}) => {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const [isDragging, setIsDragging] = useState(false);
  const [sbInput, setSbInput] = useState(simbriefUsername);
  const [fetchingSb, setFetchingSb] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (simbriefUsername && !sbInput) {
      setSbInput(simbriefUsername);
    }
  }, [simbriefUsername]);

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
          text: `${isZh ? '已解析' : 'Parsed'} ${file.name} (${parsed.format.toUpperCase()}): ${flightLabel}${parsed.depIcao} → ${parsed.arrIcao}${
            parsed.altnIcao ? ` (ALTN ${parsed.altnIcao})` : ''
          }${parsed.airacCycle ? ` · AIRAC ${parsed.airacCycle}` : ''}`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '飞行计划文件解析失败';
        setStatus({ type: 'error', text: msg });
      }
    };
    reader.onerror = () => {
      setStatus({ type: 'error', text: isZh ? '读取本地文件失败，请重试。' : 'Failed to read file.' });
    };
    reader.readAsText(file);
  };

  const handleFetchSimbrief = async () => {
    const clean = sbInput.trim();
    setFetchingSb(true);
    setStatus(null);
    try {
      const parsed = await fetchSimbriefLatestOfp(clean, locale);
      if (onSaveSimbriefUsername && clean && clean !== simbriefUsername) {
        onSaveSimbriefUsername(clean);
      }
      if (parsed.simbriefAirframeId && parsed.aircraftIcaoType) {
        window.dispatchEvent(
          new CustomEvent('myefb:simbrief-airframe-learned', {
            detail: {
              aircraftType: parsed.aircraftIcaoType,
              airframeId: parsed.simbriefAirframeId,
              aircraftReg: parsed.aircraftReg,
            },
          })
        );
      }
      onParsed(parsed);
      setStatus({
        type: 'success',
        text: `${isZh ? '已拉取 SimBrief 最新计划' : 'Fetched SimBrief OFP'}: ${
          parsed.flightNo ? `${parsed.flightNo} · ` : ''
        }${parsed.depIcao} → ${parsed.arrIcao}${
          parsed.altnIcao ? ` (ALTN ${parsed.altnIcao})` : ''
        }${parsed.airacCycle ? ` · AIRAC ${parsed.airacCycle}` : ''}`,
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'SimBrief fetch failed',
      });
    } finally {
      setFetchingSb(false);
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="space-y-2">
      {/* Online SimBrief Live Fetch Bar (Zero API Key) */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-xl bg-[#0B0F19] border border-slate-800">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <CloudDownload className="w-4 h-4 text-[#38BDF8] shrink-0" />
          <input
            type="text"
            value={sbInput}
            onChange={(e) => setSbInput(e.target.value)}
            placeholder={
              isZh ? 'SimBrief Pilot ID / 用户名 (免费直连)' : 'SimBrief Pilot ID / Username'
            }
            className="w-full bg-transparent text-base sm:text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          disabled={fetchingSb}
          onClick={handleFetchSimbrief}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition disabled:opacity-50 shrink-0"
        >
          {fetchingSb ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CloudDownload className="w-3.5 h-3.5" />
          )}
          <span>{isZh ? '拉取 SimBrief 最新计划' : 'Fetch SimBrief OFP'}</span>
        </button>
      </div>

      {/* Local .fpl / .pln Drag & Drop Fallback */}
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        className={`cursor-pointer rounded-xl border border-dashed transition flex items-center gap-3 ${
          compact ? 'px-3.5 py-2' : 'px-4 py-3'
        } ${
          isDragging
            ? 'bg-[#006564]/30 border-[#38BDF8] text-white'
            : 'bg-[#0B0F19]/80 border-slate-700 hover:border-[#38BDF8]/60 hover:bg-[#0B0F19] text-slate-300'
        }`}
      >
        <div className="p-1.5 rounded-lg bg-[#006564]/30 border border-[#006564] text-[#38BDF8] shrink-0">
          <FileUp className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-white">
            {isZh ? '或拖入本地 ' : 'Or drop local '}
            <span className="font-mono text-[#38BDF8]">.fpl</span> /{' '}
            <span className="font-mono text-[#38BDF8]">.pln</span>
            {isZh ? ' 文件自动填表' : ' file'}
          </div>
        </div>
        <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200 shrink-0">
          {isZh ? '选择文件' : 'Browse'}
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
