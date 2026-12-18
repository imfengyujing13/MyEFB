import React, { useState } from 'react';
import { Building2, Check, Globe2, Plus, Sparkles, X } from 'lucide-react';
import { AIRLINE_PRESETS, AirlinePreset } from '../data/airlinePresets';
import { useI18n } from '../i18n/I18nContext';
import { AirportMeta, PilotProfile } from '../types/efb';
import { resolveAirportMeta } from '../utils/timeUtils';

interface AirlineHubModalProps {
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  onClose: () => void;
  onUpdateProfile: (next: PilotProfile) => void;
  onApplyPreset: (preset: AirlinePreset, mode: 'append' | 'replace') => void;
}

export const AirlineHubModal: React.FC<AirlineHubModalProps> = ({
  profile,
  customAirports,
  onClose,
  onUpdateProfile,
  onApplyPreset,
}) => {
  const { t } = useI18n();
  const [mergeMode, setMergeMode] = useState<'append' | 'replace'>('append');

  // Editable custom/current profile fields
  const [homeBase, setHomeBase] = useState<string>(profile.homeBase);
  const [airlineName, setAirlineName] = useState<string>(profile.airlineName);
  const [airlineIcao, setAirlineIcao] = useState<string>(profile.airlineIcao);
  const [callsignPrefix, setCallsignPrefix] = useState<string>(profile.callsignPrefix);
  const [simbriefUsername, setSimbriefUsername] = useState<string>(
    profile.simbriefUsername || ''
  );

  const resolvedBase = resolveAirportMeta(homeBase || 'VHHH', customAirports);

  const handleSaveProfileOnly = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = homeBase.trim().toUpperCase() || 'VHHH';
    onUpdateProfile({
      ...profile,
      homeBase: cleanBase,
      clockAirportIcao: cleanBase,
      airlineName: airlineName.trim() || 'Custom Airline',
      airlineIcao: airlineIcao.trim().toUpperCase() || 'MYE',
      callsignPrefix: callsignPrefix.trim().toUpperCase() || 'MY',
      simbriefUsername: simbriefUsername.trim(),
      activeAirlineId:
        airlineIcao.trim().toUpperCase() === profile.airlineIcao
          ? profile.activeAirlineId
          : 'custom',
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-[#111827] border border-slate-700/90 shadow-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#006564]/40 via-[#111827] to-[#111827] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#006564]/40 border border-[#38BDF8]/30 text-[#38BDF8]">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">{t.hubModal.title}</h2>
              <p className="text-xs text-slate-400">{t.hubModal.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Current Profile & Custom Airline Quick Editor */}
          <form
            onSubmit={handleSaveProfileOnly}
            className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-[#38BDF8] flex items-center gap-1.5">
                <Globe2 className="w-4 h-4" />
                <span>{t.hubModal.currentProfile} / {t.hubModal.customTitle}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {resolvedBase.icao} ({resolvedBase.iata}) · {resolvedBase.city} · {resolvedBase.timezone}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.homeBaseLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={homeBase}
                  onChange={(e) => setHomeBase(e.target.value.toUpperCase())}
                  placeholder="VHHH"
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8] font-bold uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.airlineNameLabel}
                </label>
                <input
                  type="text"
                  value={airlineName}
                  onChange={(e) => setAirlineName(e.target.value)}
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.airlineIcaoLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={airlineIcao}
                  onChange={(e) => setAirlineIcao(e.target.value.toUpperCase())}
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.callsignPrefixLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={callsignPrefix}
                  onChange={(e) => setCallsignPrefix(e.target.value.toUpperCase())}
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                SimBrief Pilot ID / Username (用于一键在线拉取最新 OFP 计划)
              </label>
              <input
                type="text"
                value={simbriefUsername}
                onChange={(e) => setSimbriefUsername(e.target.value)}
                placeholder="如: 123456 或 your_simbrief_username"
                className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">{t.hubModal.customDesc}</span>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white transition"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{t.hubModal.saveProfileBtn}</span>
              </button>
            </div>
          </form>

          {/* Merge Mode Selector */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              {t.hubModal.mergeModeTitle}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMergeMode('append')}
                className={`p-3 rounded-xl border text-left text-xs transition ${
                  mergeMode === 'append'
                    ? 'bg-[#006564]/30 border-[#38BDF8] text-white'
                    : 'bg-[#0B0F19] border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t.hubModal.modeAppend}</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMergeMode('replace')}
                className={`p-3 rounded-xl border text-left text-xs transition ${
                  mergeMode === 'replace'
                    ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                    : 'bg-[#0B0F19] border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold">{t.hubModal.modeReplace}</div>
              </button>
            </div>
          </div>

          {/* 14 Global Airline Presets Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#38BDF8]" />
                <span>{t.hubModal.presetsTitle}</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {AIRLINE_PRESETS.map((preset) => {
                const isActive = profile.activeAirlineId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`rounded-xl bg-[#0B0F19] border p-3.5 flex flex-col justify-between transition ${
                      isActive
                        ? 'border-[#38BDF8] shadow-lg shadow-[#38BDF8]/10'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: preset.themeAccent }}
                          />
                          <span className="text-xs font-bold text-white">
                            {preset.airlineNameZh}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-[#38BDF8]">
                          {preset.airlineIcao} / {preset.callsignPrefix}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {preset.airlineName} · Base{' '}
                        <span className="font-mono text-slate-200 font-semibold">
                          {preset.homeBase} ({preset.homeBaseIata})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
                        {preset.description}
                      </p>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between">
                      <span className="font-mono text-[11px] text-slate-400">
                        {preset.fleet.length} {t.hubModal.aircraftCountUnit} · {preset.routes.length}{' '}
                        {t.hubModal.routeCountUnit}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onApplyPreset(preset, mergeMode);
                          onClose();
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          isActive
                            ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                            : 'bg-[#006564]/40 hover:bg-[#006564] text-white border border-[#006564]'
                        }`}
                      >
                        {t.hubModal.applyPresetBtn}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
