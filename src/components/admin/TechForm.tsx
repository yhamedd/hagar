"use client";

import { useState } from "react";
import { DAY_LABELS, TIME_OPTS, inputCls, labelCls, type Technician } from "@/components/admin/shared";

/** A technician being added (no id yet) or edited. */
export type TechDraft = Omit<Technician, "id"> & { id?: number };

export const NEW_TECH: TechDraft = {
  name: "", category: "lashes", slotType: "range", availableDays: [],
  startTime: "13:00", endTime: "19:00", slotInterval: 60, fixedSlots: [], dayHours: null, active: true,
};

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">Select…</option>
      {/* An existing time that is not on the half hour still has to show. */}
      {value && !TIME_OPTS.some((o) => o.v === value) && <option value={value}>{value}</option>}
      {TIME_OPTS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}

export default function TechForm({ draft, onChange, onSave, onCancel, saving }: {
  draft: TechDraft;
  onChange: (next: TechDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const isNew = draft.id === undefined;
  // Typed freely and parsed as it changes, so commas can be entered naturally.
  const [slotsText, setSlotsText] = useState((draft.fixedSlots || []).join(", "));
  const set = (patch: Partial<TechDraft>) => onChange({ ...draft, ...patch });
  const start = (draft.startTime || "").slice(0, 5);
  const end = (draft.endTime || "").slice(0, 5);
  const days = [...draft.availableDays].sort();

  const toggleDay = (day: number) => {
    const on = draft.availableDays.includes(day);
    const dayHours = { ...(draft.dayHours || {}) };
    if (on) delete dayHours[day];
    set({ availableDays: on ? draft.availableDays.filter((d) => d !== day) : [...draft.availableDays, day], dayHours });
  };
  const setDayHours = (day: number, patch: { start?: string; end?: string }) => {
    const current = draft.dayHours?.[day] || { start, end };
    set({ dayHours: { ...(draft.dayHours || {}), [day]: { ...current, ...patch } } });
  };
  const resetDay = (day: number) => {
    const dayHours = { ...(draft.dayHours || {}) };
    delete dayHours[day];
    set({ dayHours });
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="sm:col-span-1"><label className={labelCls}>Name</label><input value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} placeholder="Technician name" className={inputCls} /></div>
        <div><label className={labelCls}>Works on</label>
          {isNew ? (
            <select value={draft.category} onChange={(e) => set({ category: e.target.value })} className={inputCls}>
              <option value="lashes">Lashes</option>
              <option value="nails">Nails</option>
            </select>
          ) : <div className={`${inputCls} flex items-center bg-gray-50 text-gray-500 capitalize`}>{draft.category}</div>}
        </div>
        <div><label className={labelCls}>Schedule type</label>
          <select aria-label="Schedule type" value={draft.slotType} onChange={(e) => set({ slotType: e.target.value })} className={inputCls}>
            <option value="range">Working hours, every set interval</option>
            <option value="fixed">A fixed list of times</option>
          </select>
        </div>
      </div>

      <div>
        <label className={labelCls}>Working days</label>
        <div className="flex flex-wrap gap-1.5">
          {DAY_LABELS.map((d, i) => (
            <button key={d} type="button" aria-pressed={draft.availableDays.includes(i)} onClick={() => toggleDay(i)} className={`h-8 px-3 text-xs border transition-colors ${draft.availableDays.includes(i) ? "bg-black text-white border-black" : "border-gray-200 hover:border-gray-400"}`}>{d}</button>
          ))}
        </div>
      </div>

      {draft.slotType === "range" ? (
        <>
          <div>
            <label className={labelCls}>Working hours</label>
            <div className="grid grid-cols-3 gap-3">
              <div><span className="block text-[11px] text-gray-400 mb-1">First appointment</span><TimeSelect label="First appointment" value={start} onChange={(v) => set({ startTime: v })} /></div>
              <div><span className="block text-[11px] text-gray-400 mb-1">Last appointment</span><TimeSelect label="Last appointment" value={end} onChange={(v) => set({ endTime: v })} /></div>
              <div><span className="block text-[11px] text-gray-400 mb-1">Every (minutes)</span><input type="number" min={5} max={480} aria-label="Interval in minutes" value={draft.slotInterval || 60} onChange={(e) => set({ slotInterval: parseInt(e.target.value) || 60 })} className={inputCls} /></div>
            </div>
          </div>
          {days.length > 0 && (
            <div>
              <label className={labelCls}>Hours by day</label>
              <p className="text-[11px] text-gray-400 mb-2">Change a day only if its hours differ from the working hours above.</p>
              <div className="space-y-1.5">
                {days.map((day) => {
                  const own = draft.dayHours?.[day];
                  return (
                    <div key={day} className="grid grid-cols-[3rem_1fr_1fr_3.5rem] items-center gap-2">
                      <span className="text-sm">{DAY_LABELS[day]}</span>
                      <TimeSelect label={`${DAY_LABELS[day]} first appointment`} value={(own?.start || start).slice(0, 5)} onChange={(v) => setDayHours(day, { start: v })} />
                      <TimeSelect label={`${DAY_LABELS[day]} last appointment`} value={(own?.end || end).slice(0, 5)} onChange={(v) => setDayHours(day, { end: v })} />
                      {own ? <button type="button" onClick={() => resetDay(day)} className="text-[11px] text-gray-500 underline underline-offset-2 text-left">Reset</button> : <span className="text-[11px] text-gray-300">Usual</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : (
        <div>
          <label className={labelCls}>Appointment times</label>
          <input
            type="text" value={slotsText} placeholder="11:30, 13:00, 14:30" className={inputCls}
            onChange={(e) => { setSlotsText(e.target.value); set({ fixedSlots: e.target.value.split(",").map((s) => s.trim()).filter((s) => /^\d{2}:\d{2}$/.test(s)) }); }}
          />
          <p className="text-[11px] text-gray-400 mt-1">24-hour times separated by commas. The same times apply on every working day.</p>
        </div>
      )}

      <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />Active (shown on the booking page)</label>
      <div className="flex gap-2 pt-1">
        <button onClick={onSave} disabled={saving} className="h-9 px-4 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">{saving ? "Saving…" : isNew ? "Add technician" : "Save"}</button>
        <button onClick={onCancel} disabled={saving} className="h-9 px-4 border border-gray-200 text-sm hover:bg-gray-50 disabled:opacity-50 transition-colors">Cancel</button>
      </div>
    </div>
  );
}
