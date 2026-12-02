import React from 'react';

const ZONES = [
  { id: 'toes', label: 'Toes / Phalanges', cx: 110, cy: 52, rx: 38, ry: 18 },
  { id: 'metatarsals', label: 'Forefoot / Metatarsals', cx: 112, cy: 102, rx: 40, ry: 22 },
  { id: 'arch', label: 'Midfoot / Plantar Arch', cx: 104, cy: 158, rx: 30, ry: 24 },
  { id: 'heel', label: 'Hindfoot / Calcaneus (Heel)', cx: 102, cy: 215, rx: 28, ry: 22 },
];

export function PodiatryDiagram({ affectedArea = 'RIGHT_FOOT', annotations = {}, onToggleZone, readOnly = false }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-700">
          Schematic Foot Assessment Map ({affectedArea.replace(/_/g, ' ')})
        </span>
        <span className="text-[11px] text-slate-500">Click anatomical zones to flag findings</span>
      </div>
      <div className="flex flex-col sm:flex-row gap-4 items-center">
        <svg width="210" height="260" viewBox="0 0 210 260" className="bg-white rounded border border-slate-200 shrink-0">
          <path
            d="M82 32 C125 25, 155 62, 148 118 C142 162, 138 205, 122 232 C104 246, 76 238, 72 204 C70 172, 62 135, 68 90 C70 60, 65 36, 82 32 Z"
            fill="#f1f5f9"
            stroke="#475569"
            strokeWidth="2"
          />
          {ZONES.map((z) => {
            const active = Boolean(annotations?.[z.id]);
            return (
              <g
                key={z.id}
                onClick={() => !readOnly && onToggleZone?.(z.id, z.label)}
                className={readOnly ? 'cursor-default' : 'cursor-pointer'}
              >
                <ellipse
                  cx={z.cx}
                  cy={z.cy}
                  rx={z.rx}
                  ry={z.ry}
                  fill={active ? '#ef4444' : '#cbd5e1'}
                  fillOpacity={active ? 0.45 : 0.28}
                  stroke={active ? '#dc2626' : '#64748b'}
                  strokeWidth={active ? 2 : 1}
                />
                <text
                  x={z.cx}
                  y={z.cy + 4}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={active ? 'bold' : 'normal'}
                  fill={active ? '#991b1b' : '#334155'}
                >
                  {z.id}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="flex-1 w-full space-y-2 text-xs">
          {ZONES.map((z) => {
            const val = annotations?.[z.id];
            return (
              <div
                key={z.id}
                className={`flex items-center justify-between p-2 rounded border ${
                  val ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <div>
                  <div className="font-medium">{z.label}</div>
                  {val && (
                    <div className="text-[11px] text-rose-700">
                      {typeof val === 'string' ? val : val.note || 'Flagged for treatment'}
                    </div>
                  )}
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onToggleZone?.(z.id, z.label)}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      val ? 'bg-rose-200 text-rose-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {val ? 'Clear' : 'Flag'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
