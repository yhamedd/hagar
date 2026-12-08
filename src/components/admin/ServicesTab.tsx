"use client";

import { useCallback, useEffect, useState } from "react";
import { inputCls, labelCls } from "@/components/admin/shared";

export interface AdminService {
  id: number;
  name: string;
  category: string;
  price: number | null;
  priceMax: number | null;
  priceLabel: string;
  duration: number;
  active: boolean;
}

type Fetcher = (url: string, opts?: RequestInit) => Promise<Response>;
type Notify = (text: string, error?: boolean) => void;
type Draft = { id?: number; name: string; category: string; price: string; priceMax: string; duration: string; active: boolean; technicianIds: number[] };
type TechOption = { id: number; name: string; category: string };

const CATEGORIES = [
  { key: "lashes", label: "Lashes" },
  { key: "nails", label: "Nails" },
  { key: "extras", label: "Extras (add-ons)" },
];
const jsonBody = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Sends a change and reports the server's reason when it is refused. */
async function send(af: Fetcher, notify: Notify, url: string, opts: RequestInit, fallback: string): Promise<boolean> {
  try {
    const r = await af(url, opts);
    if (r.ok) return true;
    const d = await r.json().catch(() => ({}));
    notify(d.error || fallback, true);
  } catch {
    notify(fallback, true);
  }
  return false;
}

function ServiceForm({ draft, techs, onChange, onSave, onCancel, saving }: { draft: Draft; techs: TechOption[]; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void; saving: boolean }) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const isNew = draft.id === undefined;
  const offeredBy = techs.filter((t) => t.category === draft.category);
  const toggleTech = (id: number) => set({ technicianIds: draft.technicianIds.includes(id) ? draft.technicianIds.filter((x) => x !== id) : [...draft.technicianIds, id] });
  return (
    <div className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <div><label className={labelCls}>Name</label><input value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={200} placeholder="Service name" className={inputCls} /></div>
        <div><label className={labelCls}>Type</label>
          <select aria-label="Service type" value={draft.category} onChange={(e) => set({ category: e.target.value, technicianIds: techs.filter((t) => t.category === e.target.value).map((t) => t.id) })} className={inputCls}>
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div><label className={labelCls}>Price (EGP)</label><input type="number" min={0} inputMode="numeric" aria-label="Price in EGP" value={draft.price} onChange={(e) => set({ price: e.target.value })} className={inputCls} /></div>
        <div><label className={labelCls}>Up to (optional)</label><input type="number" min={0} inputMode="numeric" aria-label="Upper price in EGP" value={draft.priceMax} onChange={(e) => set({ priceMax: e.target.value })} placeholder="—" className={inputCls} /></div>
        <div><label className={labelCls}>Minutes</label><input type="number" min={5} max={480} inputMode="numeric" aria-label="Duration in minutes" value={draft.duration} onChange={(e) => set({ duration: e.target.value })} className={inputCls} /></div>
      </div>
      <p className="text-[11px] text-gray-400">Fill in “Up to” only when the price is a range, e.g. 1,500–2,000 EGP.</p>
      <div>
        <label className={labelCls}>Offered by</label>
        {draft.category === "extras" ? <p className="text-xs text-gray-400">Extras can be added to a booking with any technician.</p> : offeredBy.length === 0 ? <p className="text-xs text-gray-400">No technicians in this category yet.</p> : (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {offeredBy.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={draft.technicianIds.includes(t.id)} onChange={() => toggleTech(t.id)} />{t.name}</label>)}
          </div>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} />Shown on the booking page</label>
      <div className="flex gap-2 pt-1">
        <button onClick={onSave} disabled={saving} className="h-9 px-4 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">{saving ? "Saving…" : isNew ? "Add service" : "Save"}</button>
        <button onClick={onCancel} disabled={saving} className="h-9 px-4 border border-gray-200 text-sm hover:bg-gray-50 disabled:opacity-50 transition-colors">Cancel</button>
      </div>
    </div>
  );
}

/** The salon's price list: add, edit, hide or delete services. */
export default function ServicesTab({ af, notify, onChanged }: { af: Fetcher; notify: Notify; onChanged: () => void }) {
  const [items, setItems] = useState<AdminService[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [techs, setTechs] = useState<TechOption[]>([]);
  // Saved service lists per technician; a technician without one offers everything.
  const [lists, setLists] = useState<Record<number, number[]>>({});

  const load = useCallback(async () => {
    const [s, t, l] = await Promise.all([af("/api/admin/services"), af("/api/admin/technicians"), af("/api/admin/technician-services")]);
    if (s.ok) setItems(await s.json());
    if (t.ok) setTechs(await t.json());
    if (l.ok) setLists((await l.json()).byTechnician || {});
  }, [af]);
  const offering = (s: AdminService) => techs.filter((t) => t.category === s.category && (!lists[t.id]?.length || lists[t.id].includes(s.id)));
  useEffect(() => { const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [load]);

  const save = async () => {
    if (!draft) return;
    const price = Number(draft.price), duration = Number(draft.duration);
    if (!draft.name.trim()) return notify("Enter the service name", true);
    if (draft.price === "" || !Number.isInteger(price) || price < 0) return notify("Enter the price as a whole number", true);
    if (!Number.isInteger(duration) || duration < 5) return notify("Enter how many minutes the service takes", true);
    const body = { id: draft.id, name: draft.name.trim(), category: draft.category, price, priceMax: draft.priceMax === "" ? null : Number(draft.priceMax), duration, active: draft.active, technicianIds: draft.category === "extras" ? undefined : draft.technicianIds };
    if (body.technicianIds && draft.active && !body.technicianIds.length && techs.some((t) => t.category === draft.category)) return notify("Tick at least one technician who offers this service, or hide it", true);
    const isNew = draft.id === undefined;
    setSaving(true);
    try {
      if (await send(af, notify, "/api/admin/services", jsonBody(isNew ? "POST" : "PUT", body), "Could not save the service")) {
        setDraft(null); notify(isNew ? `${body.name} added` : "Service saved"); await load(); onChanged();
      }
    } finally { setSaving(false); }
  };

  const toggle = async (s: AdminService) => {
    setBusyId(s.id);
    try { if (await send(af, notify, "/api/admin/services", jsonBody("PUT", { id: s.id, active: !s.active }), "Could not update the service")) { await load(); onChanged(); } } finally { setBusyId(null); }
  };
  const remove = async (s: AdminService) => {
    if (!window.confirm(`Delete ${s.name}?\n\nThis only works for a service that was never booked. To stop offering a service that has bookings, hide it instead.`)) return;
    setBusyId(s.id);
    try { if (await send(af, notify, `/api/admin/services?id=${s.id}`, { method: "DELETE" }, "Could not delete the service")) { notify(`${s.name} deleted`); await load(); onChanged(); } } finally { setBusyId(null); }
  };
  const edit = (s: AdminService) => setDraft({ id: s.id, name: s.name, category: s.category, price: s.price === null ? "" : String(s.price), priceMax: s.priceMax === null ? "" : String(s.priceMax), duration: String(s.duration), active: s.active, technicianIds: offering(s).map((t) => t.id) });

  return (
    <section>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-medium">Services</h2>
        <button onClick={() => setDraft({ name: "", category: "lashes", price: "", priceMax: "", duration: "60", active: true, technicianIds: techs.filter((t) => t.category === "lashes").map((t) => t.id) })} disabled={draft !== null} className="h-9 px-4 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">Add service</button>
      </div>
      {draft && draft.id === undefined && (
        <div className="bg-white border border-black p-4 mb-6">
          <h3 className="font-medium mb-4">New service</h3>
          <ServiceForm draft={draft} techs={techs} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} saving={saving} />
        </div>
      )}
      {items === null ? <p className="text-gray-400 text-sm py-8 text-center">Loading…</p> : CATEGORIES.map((c) => {
        const rows = items.filter((s) => s.category === c.key);
        return (
          <div key={c.key} className="mb-6">
            <p className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-2">{c.label} <span className="text-gray-400 normal-case">· {rows.length}</span></p>
            {rows.length === 0 ? <p className="text-gray-400 text-sm bg-white border border-gray-200 p-4">No services yet.</p> : (
              <div className="bg-white border border-gray-200 divide-y divide-gray-100">
                {rows.map((s) => draft?.id === s.id ? (
                  <div key={s.id} className="p-4"><ServiceForm draft={draft} techs={techs} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} saving={saving} /></div>
                ) : (
                  <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className={`text-sm truncate ${s.active ? "" : "text-gray-400"}`}>{s.name}{!s.active && <span className="text-xs text-red-500 ml-2">(Hidden)</span>}</p>
                      <p className="text-xs text-gray-400">{s.priceLabel} · {s.duration} min{s.category !== "extras" && techs.length > 0 && ` · ${offering(s).length === techs.filter((t) => t.category === s.category).length ? "all technicians" : offering(s).map((t) => t.name).join(", ") || "no technician"}`}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button onClick={() => toggle(s)} disabled={busyId === s.id} className="text-xs text-gray-400 hover:text-black transition-colors disabled:opacity-50">{busyId === s.id ? "…" : s.active ? "Hide" : "Show"}</button>
                      <button onClick={() => edit(s)} disabled={draft !== null} className="text-xs text-gray-400 hover:text-black transition-colors disabled:opacity-50">Edit</button>
                      <button onClick={() => remove(s)} disabled={busyId === s.id} className="text-xs text-gray-400 hover:text-red-600 transition-colors disabled:opacity-50">Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Which of their category's services one technician offers. */
export function TechServices({ af, notify, technicianId, technicianName, category, onClose }: { af: Fetcher; notify: Notify; technicianId: number; technicianName: string; category: string; onClose: () => void }) {
  const [options, setOptions] = useState<AdminService[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([af("/api/admin/services"), af(`/api/admin/technician-services?technicianId=${technicianId}`)]).then(async ([s, t]) => {
      if (!live || !s.ok || !t.ok) return;
      const all: AdminService[] = (await s.json()).filter((x: AdminService) => x.category === category && x.active);
      const { serviceIds }: { serviceIds: number[] } = await t.json();
      // No saved list means the technician offers everything in their category.
      setChosen(new Set(serviceIds.length ? serviceIds : all.map((x) => x.id)));
      setOptions(all);
    }).catch(() => notify("Could not load the services", true));
    return () => { live = false; };
  }, [af, notify, technicianId, category]);

  const all = options !== null && options.every((s) => chosen.has(s.id));
  const toggle = (id: number) => setChosen((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const save = async () => {
    if (!options) return;
    const ids = options.filter((s) => chosen.has(s.id)).map((s) => s.id);
    if (!ids.length) return notify("Choose at least one service", true);
    setSaving(true);
    try {
      // Sending an empty list means "everything", so services added later are included automatically.
      if (await send(af, notify, "/api/admin/technician-services", jsonBody("PUT", { technicianId, serviceIds: all ? [] : ids }), "Could not save the services")) {
        notify(`${technicianName}'s services saved`); onClose();
      }
    } finally { setSaving(false); }
  };

  return (
    <div className="mt-4 pt-4 border-t border-gray-100">
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs text-gray-500 uppercase tracking-wider font-medium">Services {technicianName} offers</p>
        {options && options.length > 0 && <button type="button" onClick={() => setChosen(all ? new Set() : new Set(options.map((s) => s.id)))} className="text-[11px] text-gray-500 underline underline-offset-2">{all ? "Clear all" : "Select all"}</button>}
      </div>
      <p className="text-[11px] text-gray-400 mb-3">{all ? "Offers every service, including ones you add later." : "Offers only the ticked services. New services must be ticked here to be offered."}</p>
      {options === null ? <p className="text-gray-400 text-sm">Loading…</p> : options.length === 0 ? <p className="text-gray-400 text-sm">No services in this category yet.</p> : (
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
          {options.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" checked={chosen.has(s.id)} onChange={() => toggle(s.id)} /><span className="truncate">{s.name}</span><span className="text-xs text-gray-400 shrink-0">{s.priceLabel}</span></label>
          ))}
        </div>
      )}
      <div className="flex gap-2 mt-4">
        <button onClick={save} disabled={saving || !options} className="h-9 px-4 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">{saving ? "Saving…" : "Save services"}</button>
        <button onClick={onClose} disabled={saving} className="h-9 px-4 border border-gray-200 text-sm hover:bg-gray-50 disabled:opacity-50 transition-colors">Cancel</button>
      </div>
    </div>
  );
}
