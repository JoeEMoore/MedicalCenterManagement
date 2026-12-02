import React from 'react';

const UPPER_TEETH = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28'];
const LOWER_TEETH = ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'];

export function DentalChart({ selectedTeeth = [], onToggleTooth, readOnly = false }) {
  const selectedSet = new Set(selectedTeeth.map(String));

  const renderRow = (teeth, label) => (
    <div className="space-y-1">
      <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">{label}</div>
      <div className="grid grid-cols-16 gap-1" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
        {teeth.map((tooth, idx) => {
          const isSelected = selectedSet.has(tooth);
          const isMidline = idx === 7;
          return (
            <button
              key={tooth}
              type="button"
              disabled={readOnly}
              onClick={() => !readOnly && onToggleTooth?.(tooth)}
              title={`FDI Tooth ${tooth}`}
              className={`flex flex-col items-center justify-center py-1.5 px-0.5 rounded border text-xs font-mono transition ${
                isMidline ? 'mr-1' : ''
              } ${
                isSelected
                  ? 'bg-amber-100 border-amber-500 text-amber-900 font-bold shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
            >
              <svg width="16" height="18" viewBox="0 0 16 18" className="mb-0.5">
                <rect
                  x="2"
                  y="2"
                  width="12"
                  height="14"
                  rx="4"
                  fill={isSelected ? '#f59e0b' : '#f1f5f9'}
                  stroke={isSelected ? '#b45309' : '#94a3b8'}
                  strokeWidth="1.4"
                />
              </svg>
              <span className="text-[10px]">{tooth}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">
          Schematic FDI Odontogram (Illustrative)
        </span>
        <span className="text-xs text-slate-500">
          Affected teeth: {selectedTeeth.length > 0 ? selectedTeeth.join(', ') : 'None selected'}
        </span>
      </div>
      {renderRow(UPPER_TEETH, 'Upper Arch (Q1 Right 18–11 | Q2 Left 21–28)')}
      {renderRow(LOWER_TEETH, 'Lower Arch (Q4 Right 48–41 | Q3 Left 31–38)')}
    </div>
  );
}
