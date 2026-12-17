import React from 'react';

interface RouteTokenDisplayProps {
  routeString?: string;
  emptyText?: string;
  className?: string;
}

/**
 * Renders an ATS route string token-by-token so airway/waypoint codes (e.g. Y577, NOMAN)
 * never split mid-token across line wraps.
 */
export const RouteTokenDisplay: React.FC<RouteTokenDisplayProps> = ({
  routeString,
  emptyText = '',
  className = '',
}) => {
  const tokens = (routeString || '').trim().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return <span className="text-slate-500">{emptyText}</span>;
  }

  return (
    <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono ${className}`}>
      {tokens.map((tok, idx) => (
        <span key={`${tok}-${idx}`} className="inline-block whitespace-nowrap">
          {tok}
        </span>
      ))}
    </div>
  );
};
