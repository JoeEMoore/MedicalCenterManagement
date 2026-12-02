import React from 'react';

export function DynamicSpecialtyForm({ schema, value = {}, onChange, readOnly = false }) {
  const properties = schema?.properties || {};
  const required = new Set(schema?.required || []);

  const handleFieldChange = (key, fieldVal) => {
    onChange?.({ ...value, [key]: fieldVal });
  };

  if (Object.keys(properties).length === 0) {
    return (
      <div className="text-xs text-slate-500 italic">
        No custom JSON schema fields defined for this specialty.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {Object.entries(properties).map(([key, prop]) => {
        const label = prop.title || key.replace(/_/g, ' ');
        const isRequired = required.has(key);
        const currentVal = value[key] ?? '';

        return (
          <div key={key} className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 capitalize">
              {label} {isRequired && <span className="text-rose-600">*</span>}
            </label>
            {Array.isArray(prop.enum) ? (
              <select
                disabled={readOnly}
                value={currentVal}
                onChange={(e) => handleFieldChange(key, e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm bg-white disabled:bg-slate-100"
              >
                <option value="">Select...</option>
                {prop.enum.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            ) : prop.type === 'integer' || prop.type === 'number' ? (
              <input
                type="number"
                disabled={readOnly}
                min={prop.minimum}
                value={currentVal}
                onChange={(e) => handleFieldChange(key, e.target.value === '' ? '' : Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm disabled:bg-slate-100"
              />
            ) : (
              <input
                type="text"
                disabled={readOnly}
                value={currentVal}
                onChange={(e) => handleFieldChange(key, e.target.value)}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm disabled:bg-slate-100"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
