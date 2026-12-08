"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { formatTime12h } from "@/lib/timeFormat";
import { generateTimeSlots, scheduleForDate } from "@/lib/slots";
import type { ServiceCatalogItem } from "@/lib/serviceCatalog";
import {
  Badge, CANCELLED_STATUSES, DAY_LABELS, Pagination, RemindButton, STATUSES, Stat, TABS,
  fmtDate, fmtPrice, inputCls, labelCls,
  type BlockedDate, type BookingRow, type CalView, type ClientRow, type ClientSort, type OpenDate, type Tab, type Technician,
} from "@/components/admin/shared";
import Overview, { type AdminStats } from "@/components/admin/Overview";
import BookingDrawer from "@/components/admin/BookingDrawer";
import ServicesTab, { TechServices } from "@/components/admin/ServicesTab";
import TechForm, { NEW_TECH, type TechDraft } from "@/components/admin/TechForm";

// ────────────────────────────────────────────────────────
// Login Form
// ────────────────────────────────────────────────────────
function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u, password: p }),
      });
      const d = await r.json().catch(() => ({ error: "The server returned an invalid response" }));
      if (!r.ok) { setErr(d.error || "Login failed"); setBusy(false); return; }
      await new Promise((r) => setTimeout(r, 120));
      onSuccess();
    } catch {
      setErr("Something went wrong");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-5">
      <div className="w-full max-w-sm">
        <div className="text-center mb-10">
          <h1 className="text-xl font-semibold tracking-tight mb-1">Admin Dashboard</h1>
          <p className="text-sm text-gray-400">Hagar Lashes & Nails</p>
        </div>

        <form onSubmit={go} className="space-y-5">
          <div>
            <label htmlFor="usr" className={labelCls}>Username</label>
            <input id="usr" type="text" value={u} onChange={(e) => setU(e.target.value)} className="w-full h-11 border-b border-gray-200 text-base focus:border-black focus:outline-none transition-colors" autoComplete="username" />
          </div>
          <div>
            <label htmlFor="pwd" className={labelCls}>Password</label>
            <input id="pwd" type="password" value={p} onChange={(e) => setP(e.target.value)} className="w-full h-11 border-b border-gray-200 text-base focus:border-black focus:outline-none transition-colors" autoComplete="current-password" />
          </div>
          {err && <p className="text-sm text-red-600 bg-red-50 px-4 py-2.5 border border-red-100">{err}</p>}
          <button type="submit" disabled={busy} className={`w-full h-11 text-sm font-medium tracking-wide transition-colors ${busy ? "bg-gray-100 text-gray-400 cursor-not-allowed" : "bg-black text-white hover:bg-gray-800"}`}>
            {busy ? "Signing in…" : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────
// Admin Page
// ────────────────────────────────────────────────────────
/** First day, plus an optional last day to cover a run of days. */
function DateRange({ label, from, to, onFrom, onTo }: { label: string; from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="block min-w-0"><span className="block text-[11px] text-gray-400 mb-1">First day</span>
        <input aria-label={`First day to ${label}`} type="date" value={from} onChange={(e) => onFrom(e.target.value)} className={`${inputCls} !px-2`} />
      </label>
      <label className="block min-w-0"><span className="block text-[11px] text-gray-400 mb-1">Last day (optional)</span>
        <input aria-label={`Last day to ${label}`} type="date" value={to} min={from || undefined} onChange={(e) => onTo(e.target.value)} className={`${inputCls} !px-2`} />
      </label>
    </div>
  );
}

export default function AdminPage() {
  const [auth, setAuth] = useState<"loading" | "login" | "ok">("loading");
  const [tab, setTab] = useState<Tab>("overview");

  // ── Data ──
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [bookingTotal, setBookingTotal] = useState(0);
  const [bookingPage, setBookingPage] = useState(1);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [techs, setTechs] = useState<Technician[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [clientTotal, setClientTotal] = useState(0);
  const [clientPage, setClientPage] = useState(1);
  const [blocked, setBlocked] = useState<BlockedDate[]>([]);
  const [opened, setOpened] = useState<OpenDate[]>([]);
  const [oTech, setOTech] = useState(0);
  const [oDate, setODate] = useState("");
  // Optional last day, to open or close a run of days in one go.
  const [oDateTo, setODateTo] = useState("");
  const [bDateTo, setBDateTo] = useState("");
  const [cDateTo, setCDateTo] = useState("");
  const [oBusy, setOBusy] = useState(false);
  const [serviceCatalog, setServiceCatalog] = useState<ServiceCatalogItem[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsError, setStatsError] = useState(false);
  const [drawer, setDrawer] = useState<BookingRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // ── Filters ──
  const [fStatus, setFStatus] = useState("all");
  const [fTech, setFTech] = useState(0);
  const [clientQ, setClientQ] = useState("");
  const [clientSort, setClientSort] = useState<{ by: ClientSort; dir: "asc" | "desc" }>({ by: "recent", dir: "desc" });
  const [bookingQ, setBookingQ] = useState("");

  // ── Active states ──
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [editTech, setEditTech] = useState<TechDraft | null>(null);
  const [savingTech, setSavingTech] = useState(false);
  const [servicesTech, setServicesTech] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [portalUsername, setPortalUsername] = useState("technicians");
  const [portalPassword, setPortalPassword] = useState("");
  const [portalActive, setPortalActive] = useState(true);
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalMessage, setPortalMessage] = useState("");
  const [selClient, setSelClient] = useState<{ client: ClientRow; bookings: BookingRow[] } | null>(null);
  const [clientNotes, setClientNotes] = useState("");

  // ── Blocked dates ──
  const [bTech, setBTech] = useState(0);
  const [bDate, setBDate] = useState("");
  const [bReason, setBReason] = useState("");
  const [bBusy, setBBusy] = useState(false);
  const [cDate, setCDate] = useState("");
  const [cReason, setCReason] = useState("");
  const [cBusy, setCBusy] = useState(false);

  // ── Manual booking ──
  const [mCat, setMCat] = useState<"lashes" | "nails" | "">("");
  const [mTech, setMTech] = useState(0);
  const [mName, setMName] = useState("");
  const [mPhone, setMPhone] = useState("");
  const [mSvc, setMSvc] = useState("");
  const [mDate, setMDate] = useState("");
  const [mTime, setMTime] = useState("");
  const [mNotes, setMNotes] = useState("");
  const [mBusy, setMBusy] = useState(false);
  const [mMsg, setMMsg] = useState("");

  // ── Calendar ──
  const [calView, setCalView] = useState<CalView>("day");
  const [calCursor, setCalCursor] = useState(() => new Date());
  const [calTech, setCalTech] = useState(0);
  const [calItems, setCalItems] = useState<BookingRow[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState("");
  const [calShowCancelled, setCalShowCancelled] = useState(false);

  // ── Derived ──
  const allT = techs;
  const tName = useCallback((id: number) => allT.find((t) => t.id === id)?.name ?? "—", [allT]);
  // Opened and closed dates in one list, soonest first.
  const scheduleRows = useMemo(() => [
    ...blocked.map((b) => ({ id: b.id, technicianId: b.technicianId, date: b.blockedDate, reason: b.reason, open: false })),
    ...opened.map((o) => ({ id: o.id, technicianId: o.technicianId, date: o.openDate, reason: null as string | null, open: true })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.technicianId - b.technicianId), [blocked, opened]);
  const mTechs = useMemo(() => mCat ? allT.filter((t) => t.category === mCat) : [], [allT, mCat]);
  const mSvcs = useMemo(() => mCat ? serviceCatalog.filter((service) => service.category === mCat) : [], [mCat, serviceCatalog]);
  // Only offer times the selected technician actually works, instead of every hour of the day.
  const mTimeOpts = useMemo(() => {
    const tech = allT.find((t) => t.id === mTech);
    // Hours can differ by weekday, so the times follow the chosen date.
    const schedule = tech && mDate ? scheduleForDate(tech, mDate, true) || tech : tech;
    return schedule ? generateTimeSlots(schedule).map((v) => ({ v, l: formatTime12h(v) })) : [];
  }, [allT, mTech, mDate]);

  // ── Calendar derived ──
  const calRange = useMemo(() => {
    if (calView === "day") return { from: calCursor, to: calCursor };
    if (calView === "week") return { from: startOfWeek(calCursor), to: endOfWeek(calCursor) };
    return { from: startOfMonth(calCursor), to: endOfMonth(calCursor) };
  }, [calView, calCursor]);
  const calFrom = format(calRange.from, "yyyy-MM-dd");
  const calTo = format(calRange.to, "yyyy-MM-dd");
  const calGroups = useMemo(() => {
    const map = new Map<string, BookingRow[]>();
    for (const row of calItems) {
      if (!calShowCancelled && CANCELLED_STATUSES.includes(row.bookings.status)) continue;
      map.set(row.bookings.bookingDate, [...(map.get(row.bookings.bookingDate) || []), row]);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([date, rows]) => [date, [...rows].sort((a, b) => (a.bookings.bookingTime < b.bookings.bookingTime ? -1 : 1))] as [string, BookingRow[]]);
  }, [calItems, calShowCancelled]);
  const calVisibleCount = useMemo(() => calGroups.reduce((sum, [, rows]) => sum + rows.length, 0), [calGroups]);
  const calRevenue = useMemo(
    () => calGroups.reduce((sum, [, rows]) => sum + rows.reduce((s, r) => s + (r.bookings.status === "confirmed" || r.bookings.status === "completed" ? r.bookings.price || 0 : 0), 0), 0),
    [calGroups]
  );

  // ── Fetch helper ──
  const af = useCallback((url: string, opts?: RequestInit) =>
    fetch(url, { credentials: "include", cache: "no-store", ...opts }), []);

  const notify = useCallback((text: string, error = false) => setActionMessage({ text, error }), []);

  // ── Data loaders ──
  const loadBookings = useCallback(async () => {
    setLoadingBookings(true);
    try {
      const query = new URLSearchParams({ page: String(bookingPage), pageSize: "25", status: fStatus, technicianId: String(fTech), search: bookingQ });
      const r = await af(`/api/admin/bookings?${query}`);
      if (r.ok) { const d = await r.json(); setBookings(d.items); setBookingTotal(d.total); }
    } finally { setLoadingBookings(false); }
  }, [af, bookingPage, fStatus, fTech, bookingQ]);
  const loadTechs = useCallback(async () => { const r = await af("/api/admin/technicians"); if (r.ok) setTechs(await r.json()); }, [af]);
  const loadPortal = useCallback(async () => { const r = await af("/api/admin/technician-portal"); if (r.ok) { const d = await r.json(); if (d) { setPortalUsername(d.username); setPortalActive(d.active); } } }, [af]);
  const loadBlocked = useCallback(async () => {
    const [b, o] = await Promise.all([af("/api/admin/blocked-dates"), af("/api/admin/open-dates")]);
    if (b.ok) setBlocked(await b.json());
    if (o.ok) setOpened(await o.json());
  }, [af]);
  const loadClients = useCallback(async () => {
    const query = new URLSearchParams({ search: clientQ, page: String(clientPage), pageSize: "25", sort: clientSort.by, dir: clientSort.dir });
    const r = await af(`/api/admin/clients?${query}`);
    if (r.ok) { const d = await r.json(); setClients(d.items); setClientTotal(d.total); }
  }, [af, clientQ, clientPage, clientSort]);
  const loadStats = useCallback(async () => {
    try {
      const r = await af("/api/admin/stats");
      if (!r.ok) throw new Error();
      const d = await r.json();
      setStats({ ...d, loadedAt: Date.now() });
      setStatsError(false);
    } catch {
      setStatsError(true);
    }
  }, [af]);
  const loadCalendar = useCallback(async () => {
    setCalLoading(true);
    setCalError("");
    try {
      const query = new URLSearchParams({ from: calFrom, to: calTo, status: "all", technicianId: String(calTech) });
      const r = await af(`/api/admin/bookings?${query}`);
      if (!r.ok) throw new Error();
      const d = await r.json();
      setCalItems(Array.isArray(d.items) ? d.items : []);
    } catch {
      setCalError("The calendar could not be loaded.");
    } finally {
      setCalLoading(false);
    }
  }, [af, calFrom, calTo, calTech]);

  // The price list used by the New Booking form; reloaded after a service is edited.
  const loadCatalog = useCallback(() => {
    fetch("/api/services", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((items) => setServiceCatalog(items))
      .catch(() => setServiceCatalog([]));
  }, []);

  // ── Init ──
  useEffect(() => {
    fetch("/api/admin/session", { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((session) => setAuth(session.authenticated ? "ok" : "login"))
      .catch(() => setAuth("login"));
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    // Authenticated data loading is the external synchronization for this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (auth === "ok") loadTechs();
  }, [auth, loadTechs]);

  // Each tab fetches only what it shows, when it is opened, instead of
  // loading every dataset up front on sign-in.
  useEffect(() => {
    if (auth !== "ok") return;
    const timer = window.setTimeout(() => {
      if (tab === "overview" || tab === "technicians") loadStats();
      if (tab === "technicians") loadPortal();
      if (tab === "blocked") loadBlocked();
    }, 0);
    // Keep the overview current while it is left open on the front desk.
    const interval = tab === "overview" ? window.setInterval(() => { if (!document.hidden) loadStats(); }, 60_000) : 0;
    return () => { window.clearTimeout(timer); window.clearInterval(interval); };
  }, [auth, tab, loadStats, loadPortal, loadBlocked]);

  useEffect(() => {
    if (auth !== "ok" || tab !== "bookings") return;
    const timer = window.setTimeout(() => loadBookings(), 250);
    return () => window.clearTimeout(timer);
  }, [auth, tab, loadBookings]);

  useEffect(() => {
    if (auth !== "ok" || tab !== "calendar") return;
    const timer = window.setTimeout(() => loadCalendar(), 200);
    return () => window.clearTimeout(timer);
  }, [auth, tab, loadCalendar]);

  useEffect(() => {
    if (auth !== "ok" || tab !== "clients") return;
    const timer = window.setTimeout(() => loadClients(), 250);
    return () => window.clearTimeout(timer);
  }, [auth, tab, loadClients]);

  // Toasts clear themselves; errors linger a little longer.
  useEffect(() => {
    if (!actionMessage) return;
    const timer = window.setTimeout(() => setActionMessage(null), actionMessage.error ? 6000 : 3500);
    return () => window.clearTimeout(timer);
  }, [actionMessage]);

  /** Reload whatever the current tab is showing. */
  const refresh = useCallback(async () => {
    await Promise.all([
      loadTechs(),
      tab === "overview" || tab === "technicians" ? loadStats() : null,
      tab === "bookings" ? loadBookings() : null,
      tab === "calendar" ? loadCalendar() : null,
      tab === "clients" ? loadClients() : null,
      tab === "blocked" ? loadBlocked() : null,
    ]);
  }, [tab, loadTechs, loadStats, loadBookings, loadCalendar, loadClients, loadBlocked]);

  /** Run a write request; on failure show the server's reason instead of failing silently. */
  const mutate = useCallback(async (url: string, opts: RequestInit, fallback: string) => {
    try {
      const r = await af(url, opts);
      if (r.ok) return true;
      const d = await r.json().catch(() => ({}));
      setActionMessage({ text: d.error || fallback, error: true });
    } catch {
      setActionMessage({ text: fallback, error: true });
    }
    return false;
  }, [af]);
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  // ── Actions ──
  // Fired as the WhatsApp chat opens: record the reminder and reflect it
  // immediately in both the list and the calendar.
  const markReminded = async (id: number, sent = true) => {
    const stamp = (rows: BookingRow[]) => rows.map((r) => (r.bookings.id === id ? { ...r, bookings: { ...r.bookings, reminderSentAt: sent ? new Date().toISOString() : null } } : r));
    setBookings(stamp);
    setCalItems(stamp);
    setStats((prev) => prev && { ...prev, lists: { today: stamp(prev.lists.today), tomorrow: stamp(prev.lists.tomorrow), pending: stamp(prev.lists.pending) } });
    setDrawer((prev) => (prev ? stamp([prev])[0] : prev));
    if (await mutate("/api/admin/bookings/reminder", json("POST", { id, sent }), sent ? "WhatsApp opened, but the reminder could not be recorded" : "Could not mark the booking as not reminded") && tab === "overview") loadStats();
  };

  // The change shows on screen at once; the server call and the reload that
  // follows happen behind it, so a slow connection never leaves a dead button.
  const changeStatus = async (id: number, status: string) => {
    setUpdatingId(id);
    setActionMessage(null);
    const patch = (rows: BookingRow[]) => rows.map((r) => (r.bookings.id === id ? { ...r, bookings: { ...r.bookings, status } } : r));
    setBookings(patch);
    setCalItems(patch);
    setStats((prev) => prev && { ...prev, lists: { today: patch(prev.lists.today), tomorrow: patch(prev.lists.tomorrow), pending: patch(prev.lists.pending).filter((r) => r.bookings.status === "pending_deposit") } });
    try {
      const r = await af("/api/admin/bookings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) });
      const d = await r.json().catch(() => ({}));
      setActionMessage(r.ok ? { text: "Booking status updated", error: false } : { text: d.error || "Could not update booking", error: true });
    } catch {
      setActionMessage({ text: "Could not update booking. Check your connection and try again.", error: true });
    } finally {
      setUpdatingId(null);
      refresh(); // picks up the saved state, or puts the old one back after a failure
    }
  };

  const moveCal = (dir: -1 | 1) =>
    setCalCursor((d) => (calView === "day" ? addDays(d, dir) : calView === "week" ? addWeeks(d, dir) : addMonths(d, dir)));
  const calTitle =
    calView === "day"
      ? format(calCursor, "EEEE, MMMM d, yyyy")
      : calView === "week"
        ? `${format(calRange.from, "MMM d")} – ${format(calRange.to, "MMM d, yyyy")}`
        : format(calCursor, "MMMM yyyy");

  const saveTech = async () => {
    if (!editTech) return; setSavingTech(true);
    const isNew = editTech.id === undefined;
    try { if (await mutate("/api/admin/technicians", json(isNew ? "POST" : "PUT", editTech), isNew ? "Could not add technician" : "Could not save technician")) { setEditTech(null); setActionMessage({ text: isNew ? `${editTech.name.trim()} added` : "Technician saved", error: false }); await loadTechs(); } } finally { setSavingTech(false); }
  };

  const toggleTechActive = async (t: Technician) => {
    setTogglingId(t.id);
    try {
      if (await mutate("/api/admin/technicians", json("PUT", { id: t.id, active: !t.active }), "Could not update technician")) await loadTechs();
    } finally { setTogglingId(null); }
  };

  const removeTech = async (t: Technician) => {
    if (!window.confirm(`Remove ${t.name} permanently?\n\nThey disappear from the dashboard and the booking page, and this cannot be undone here. Their past bookings stay in client history.`)) return;
    setTogglingId(t.id);
    try {
      if (await mutate(`/api/admin/technicians?id=${t.id}`, { method: "DELETE" }, "Could not remove technician")) {
        setActionMessage({ text: `${t.name} removed`, error: false });
        await loadTechs();
      }
    } finally { setTogglingId(null); }
  };

  // Clicking a column sorts by it; clicking it again flips the direction.
  const sortClients = (by: ClientSort) => {
    setClientSort((prev) => (prev.by === by ? { by, dir: prev.dir === "asc" ? "desc" : "asc" } : { by, dir: by === "name" ? "asc" : "desc" }));
    setClientPage(1);
  };

  const savePortal = async () => {
    setPortalBusy(true); setPortalMessage("");
    try {
      const r = await af("/api/admin/technician-portal", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: portalUsername, password: portalPassword, active: portalActive }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setPortalMessage(d.error || "Could not save portal access"); return; }
      setPortalPassword(""); setPortalMessage("Technician portal access updated");
    } finally { setPortalBusy(false); }
  };

  /** Every day from `from` to `to`; null (with a message) when the range is invalid. */
  const dateRange = (from: string, to: string): string[] | null => {
    if (!to || to === from) return [from];
    if (to < from) { setActionMessage({ text: "The last day must be after the first day", error: true }); return null; }
    const days = eachDayOfInterval({ start: parseISO(from), end: parseISO(to) }).map((d) => format(d, "yyyy-MM-dd"));
    if (days.length > 120) { setActionMessage({ text: "Choose at most 120 days at a time", error: true }); return null; }
    return days;
  };
  const rangeLabel = (days: string[]) => (days.length === 1 ? fmtDate(days[0]) : `${fmtDate(days[0])} – ${fmtDate(days[days.length - 1])} (${days.length} days)`);

  const addBlock = async () => {
    if (!bTech || !bDate) return;
    const days = dateRange(bDate, bDateTo); if (!days) return;
    setBBusy(true);
    try { if (await mutate("/api/admin/blocked-dates", json("POST", { technicianId: bTech, blockedDates: days, reason: bReason || null }), "Could not close those dates")) { setBDate(""); setBDateTo(""); setBReason(""); setActionMessage({ text: `${tName(bTech)} is closed on ${rangeLabel(days)}`, error: false }); await loadBlocked(); } } finally { setBBusy(false); }
  };

  const openDate = async () => {
    if (!oTech || !oDate) return;
    const days = dateRange(oDate, oDateTo); if (!days) return;
    setOBusy(true);
    try { if (await mutate("/api/admin/open-dates", json("POST", { technicianId: oTech, openDates: days }), "Could not open those dates")) { setActionMessage({ text: `${tName(oTech)} is open on ${rangeLabel(days)}`, error: false }); setODate(""); setODateTo(""); await loadBlocked(); } } finally { setOBusy(false); }
  };
  const removeOpen = async (id: number) => { if (await mutate(`/api/admin/open-dates?id=${id}`, { method: "DELETE" }, "Could not remove that date")) loadBlocked(); };

  const closeStore = async () => {
    if (!cDate) return;
    const days = dateRange(cDate, cDateTo); if (!days) return;
    setCBusy(true);
    try {
      const results = await Promise.all(allT.map((t) => mutate("/api/admin/blocked-dates", json("POST", { technicianId: t.id, blockedDates: days, reason: cReason.trim() || "Store closed" }), "Could not close the store for those dates")));
      if (results.every(Boolean)) { setCDate(""); setCDateTo(""); setCReason(""); setActionMessage({ text: `Store closed on ${rangeLabel(days)}`, error: false }); }
      await loadBlocked();
    } finally { setCBusy(false); }
  };

  const removeBlock = async (id: number) => { if (await mutate(`/api/admin/blocked-dates?id=${id}`, { method: "DELETE" }, "Could not remove that block")) loadBlocked(); };

  const createBooking = async () => {
    if (!mTech || !mName || !mPhone || !mSvc || !mDate || !mTime) { setMMsg("Fill all required fields"); return; }
    setMBusy(true); setMMsg("");
    try {
      const r = await af("/api/admin/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ technicianId: mTech, clientName: mName, clientPhone: mPhone, service: mSvc, bookingDate: mDate, bookingTime: mTime, notes: mNotes || null }) });
      if (r.ok) { setMMsg("Booking created!"); setMName(""); setMPhone(""); setMSvc(""); setMDate(""); setMTime(""); setMNotes(""); setMTech(0); setMCat(""); loadBookings(); loadClients(); setTimeout(() => setMMsg(""), 3000); }
      else { const d = await r.json(); setMMsg(d.error || "Failed"); }
    } finally { setMBusy(false); }
  };

  const openClient = async (id: number) => {
    const r = await af(`/api/admin/clients?id=${id}`);
    if (r.ok) { const d = await r.json(); setSelClient(d); setClientNotes(d.client.notes || ""); setTab("clients"); }
  };

  const saveNotes = async () => {
    if (!selClient) return;
    if (!(await mutate("/api/admin/clients", json("PUT", { id: selClient.client.id, notes: clientNotes }), "Could not save notes"))) return;
    setActionMessage({ text: "Notes saved", error: false });
    openClient(selClient.client.id);
  };

  // ── Render ──
  if (auth === "loading") return <div className="min-h-screen flex items-center justify-center bg-white"><div className="w-5 h-5 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" /></div>;
  if (auth === "login") return <LoginForm onSuccess={() => setAuth("ok")} />;

  return (
    <div className="min-h-screen bg-gray-50/80">
      {/* ── Header ── */}
      <header className="sticky top-0 z-50 bg-white border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 h-14 flex items-center justify-between">
          <h1 className="text-sm font-semibold tracking-tight sm:text-base">Hagar Lashes & Nails</h1>
          <div className="flex items-center gap-4 text-sm text-gray-400">
            <button type="button" disabled={refreshing} onClick={async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } }} className="hover:text-black disabled:opacity-50 transition-colors">{refreshing ? "Refreshing…" : "Refresh"}</button>
            <a href="/" target="_blank" rel="noopener noreferrer" className="hidden sm:inline hover:text-black transition-colors">View site</a>
            <button type="button" onClick={async () => { await af("/api/admin/logout", { method: "POST" }); setAuth("login"); }} className="hover:text-black transition-colors">Sign out</button>
          </div>
        </div>
      </header>

      {/* ── Tabs ── */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-5 sm:px-6">
          <nav className="flex gap-1 overflow-x-auto no-scrollbar -mb-px">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); setSelClient(null); }}
                className={`px-3 py-3 text-sm whitespace-nowrap border-b-2 transition-colors ${tab === t.key ? "border-black text-black font-medium" : "border-transparent text-gray-400 hover:text-gray-600"}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* ── Content ── */}
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-5">
        {tab === "overview" && (
          <Overview
            stats={stats}
            error={statsError}
            onRetry={loadStats}
            updatingId={updatingId}
            onOpen={setDrawer}
            onStatus={changeStatus}
            onReminded={markReminded}
            onShowPending={() => { setFStatus("pending_deposit"); setFTech(0); setBookingQ(""); setBookingPage(1); setTab("bookings"); }}
            onShowCalendar={() => { setCalView("day"); setCalCursor(new Date()); setTab("calendar"); }}
          />
        )}

        {/* ═══════════════ BOOKINGS ═══════════════ */}
        {tab === "bookings" && (
          <section>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <h2 className="text-lg font-medium mr-auto">Bookings</h2>
              <input value={bookingQ} onChange={(e) => { setBookingQ(e.target.value); setBookingPage(1); }} placeholder="Search client, phone, service…" aria-label="Search bookings" className="h-10 sm:h-8 w-full sm:w-56 text-xs border border-gray-200 px-3 focus:outline-none focus:border-black" />
              <select value={fStatus} onChange={(e) => { setFStatus(e.target.value); setBookingPage(1); }} className="h-10 sm:h-8 text-xs border border-gray-200 px-2 focus:outline-none focus:border-black">
                <option value="all">All status</option>
                {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <select value={fTech} onChange={(e) => { setFTech(+e.target.value); setBookingPage(1); }} className="h-10 sm:h-8 text-xs border border-gray-200 px-2 focus:outline-none focus:border-black">
                <option value={0}>All techs</option>
                {allT.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>

            {loadingBookings ? (
              <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-14 skeleton" />)}</div>
            ) : bookings.length === 0 ? (
              <p className="text-gray-400 text-sm py-12 text-center">No bookings match your filters.</p>
            ) : (
              <div className="bg-white border border-gray-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                        <th className="text-left px-4 py-2.5 font-medium">Client</th>
                        <th className="text-left px-4 py-2.5 font-medium">Tech</th>
                        <th className="text-left px-4 py-2.5 font-medium">Service</th>
                        <th className="text-left px-4 py-2.5 font-medium">Date</th>
                        <th className="text-left px-4 py-2.5 font-medium">Price</th>
                        <th className="text-left px-4 py-2.5 font-medium">Status</th>
                        <th className="text-left px-4 py-2.5 font-medium">Reminder</th>
                        <th className="text-left px-4 py-2.5 font-medium w-28"></th>
                        <th className="px-4 py-2.5 w-12"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {bookings.map((r) => (
                        <tr key={r.bookings.id} className="hover:bg-gray-50/60 transition-colors">
                          <td className="px-4 py-2.5">
                            <button onClick={() => r.bookings.clientId && openClient(r.bookings.clientId)} className="text-left group">
                              <span className="font-medium group-hover:underline">{r.bookings.clientName}</span>
                              <span className="block text-[11px] text-gray-400">{r.bookings.clientPhone}</span>
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-gray-600">{r.technicians?.name || tName(r.bookings.technicianId)}</td>
                          <td className="px-4 py-2.5 text-gray-600 max-w-[140px] truncate">{r.bookings.service}</td>
                          <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">
                            {fmtDate(r.bookings.bookingDate)}<br />
                            <span className="text-[11px] text-gray-400">{formatTime12h(r.bookings.bookingTime)}</span>
                          </td>
                          <td className="px-4 py-2.5 text-gray-600">{fmtPrice(r.bookings.price)}{r.bookings.priceIsEstimate ? <span className="block text-[10px] text-amber-600">Estimate</span> : null}</td>
                          <td className="px-4 py-2.5"><Badge status={r.bookings.status} /></td>
                          <td className="px-4 py-2.5"><RemindButton row={r} techName={r.technicians?.name || tName(r.bookings.technicianId)} onSent={markReminded} /></td>
                          <td className="px-4 py-2.5">
                            {updatingId === r.bookings.id ? <span className="text-[11px] text-gray-400">…</span> : (
                              <select value="" onChange={(e) => e.target.value && changeStatus(r.bookings.id, e.target.value)} className="text-[11px] border border-gray-200 px-1.5 py-1 focus:outline-none focus:border-black bg-white">
                                <option value="">Change…</option>
                                {STATUSES.filter((s) => s.value !== r.bookings.status).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                              </select>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right"><button type="button" onClick={() => setDrawer(r)} className="text-[11px] text-gray-500 underline underline-offset-2 hover:text-black">Edit</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={bookingPage} total={bookingTotal} pageSize={25} onPage={setBookingPage} />
              </div>
            )}
          </section>
        )}

        {/* ═══════════════ CALENDAR ═══════════════ */}
        {tab === "calendar" && (
          <section>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <h2 className="text-lg font-medium mr-auto">Calendar</h2>
              <select
                value={calTech}
                onChange={(e) => setCalTech(+e.target.value)}
                aria-label="Filter calendar by technician"
                className="h-10 sm:h-8 text-xs border border-gray-200 px-2 focus:outline-none focus:border-black"
              >
                <option value={0}>All techs</option>
                {allT.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <div className="inline-grid grid-cols-3 border border-gray-200">
                {(["day", "week", "month"] as CalView[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setCalView(option)}
                    className={`h-10 sm:h-8 px-3 text-xs capitalize transition-colors ${calView === option ? "bg-black text-white" : "bg-white text-gray-500 hover:text-black"}`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{calTitle}</p>
                <p className="text-xs text-gray-400">
                  {calVisibleCount} appointment{calVisibleCount === 1 ? "" : "s"}
                  {calRevenue > 0 && ` · ${fmtPrice(calRevenue)} booked`}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={() => moveCal(-1)} aria-label="Previous period" className="w-9 h-9 sm:w-8 sm:h-8 border border-gray-200 hover:border-black transition-colors">←</button>
                <button type="button" onClick={() => setCalCursor(new Date())} className="h-9 sm:h-8 px-3 border border-gray-200 text-xs hover:border-black transition-colors">Today</button>
                <button type="button" onClick={() => moveCal(1)} aria-label="Next period" className="w-9 h-9 sm:w-8 sm:h-8 border border-gray-200 hover:border-black transition-colors">→</button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-gray-500 mb-4">
              <input type="checkbox" checked={calShowCancelled} onChange={(e) => setCalShowCancelled(e.target.checked)} />
              Show cancelled &amp; rescheduled
            </label>

            {calError && (
              <div role="alert" className="mb-4 flex items-center justify-between gap-4 border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
                <span>{calError}</span>
                <button type="button" onClick={loadCalendar} className="underline">Retry</button>
              </div>
            )}

            {calLoading ? (
              <div className="space-y-2">{[1, 2, 3, 4].map((i) => <div key={i} className="h-16 skeleton" />)}</div>
            ) : calGroups.length === 0 ? (
              <p className="text-gray-400 text-sm py-12 text-center">No appointments in this period.</p>
            ) : (
              <div className="space-y-6">
                {calGroups.map(([date, rows]) => (
                  <div key={date}>
                    <div className="flex items-baseline justify-between mb-2 border-b border-gray-100 pb-1.5">
                      <h3 className="text-sm font-medium">{fmtDate(date)}</h3>
                      <span className="text-xs text-gray-400">{rows.length} appointment{rows.length === 1 ? "" : "s"}</span>
                    </div>
                    <div className="space-y-2">
                      {rows.map((r) => (
                        <article key={r.bookings.id} className="bg-white border border-gray-200 border-l-2 border-l-black px-4 py-3 flex flex-wrap items-start gap-x-4 gap-y-2">
                          <time className="w-16 shrink-0 text-sm font-semibold tabular-nums pt-0.5">{formatTime12h(r.bookings.bookingTime)}</time>
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => r.bookings.clientId && openClient(r.bookings.clientId)}
                              className="text-left group disabled:cursor-default"
                              disabled={!r.bookings.clientId}
                            >
                              <span className={`text-sm font-medium ${r.bookings.clientId ? "group-hover:underline" : ""}`}>{r.bookings.clientName}</span>
                              <span className="block text-[11px] text-gray-400">{r.bookings.clientPhone}</span>
                            </button>
                            <p className="text-xs text-gray-500 mt-1">
                              {r.bookings.service}
                              <span className="text-gray-400"> · {r.technicians?.name || tName(r.bookings.technicianId)} · {r.bookings.duration || 60} min</span>
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-sm text-gray-600">
                              {fmtPrice(r.bookings.price)}
                              {r.bookings.priceIsEstimate ? <span className="block text-[10px] text-amber-600">Estimate</span> : null}
                            </span>
                            <Badge status={r.bookings.status} />
                            <RemindButton row={r} techName={r.technicians?.name || tName(r.bookings.technicianId)} onSent={markReminded} />
                            {updatingId === r.bookings.id ? (
                              <span className="text-[11px] text-gray-400 w-20 text-center">…</span>
                            ) : (
                              <select
                                value=""
                                onChange={(e) => e.target.value && changeStatus(r.bookings.id, e.target.value)}
                                aria-label={`Change status for ${r.bookings.clientName}`}
                                className="text-[11px] border border-gray-200 px-1.5 py-1 focus:outline-none focus:border-black bg-white"
                              >
                                <option value="">Change…</option>
                                {STATUSES.filter((s) => s.value !== r.bookings.status).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                              </select>
                            )}
                            <button type="button" onClick={() => setDrawer(r)} className="text-[11px] text-gray-500 underline underline-offset-2 hover:text-black">Edit</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ═══════════════ CLIENTS LIST ═══════════════ */}
        {tab === "clients" && !selClient && (
          <section>
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <h2 className="text-lg font-medium mr-auto">Clients</h2>
              <label className="sr-only" htmlFor="client-sort">Sort clients</label>
              <select
                id="client-sort"
                value={`${clientSort.by}:${clientSort.dir}`}
                onChange={(e) => { const [by, dir] = e.target.value.split(":"); setClientSort({ by: by as ClientSort, dir: dir as "asc" | "desc" }); setClientPage(1); }}
                className="h-8 border border-gray-200 px-2 text-xs bg-white focus:outline-none focus:border-black"
              >
                <option value="recent:desc">Recently active</option>
                <option value="name:asc">Name A–Z</option>
                <option value="name:desc">Name Z–A</option>
                <option value="spent:desc">Highest spend</option>
                <option value="spent:asc">Lowest spend</option>
                <option value="bookings:desc">Most bookings</option>
                <option value="bookings:asc">Fewest bookings</option>
                <option value="upcoming:desc">Most upcoming</option>
                <option value="lastBooking:desc">Latest booking</option>
                <option value="lastBooking:asc">Oldest booking</option>
              </select>
              <input
                type="text"
                value={clientQ}
                onChange={(e) => { setClientQ(e.target.value); setClientPage(1); }}
                placeholder="Search name or phone…"
                className="h-8 border border-gray-200 px-3 text-xs focus:outline-none focus:border-black w-56"
              />
            </div>

            {clients.length === 0 ? (
              <p className="text-gray-400 text-sm py-12 text-center">{clientQ ? "No results." : "No clients yet."}</p>
            ) : (
              <div className="bg-white border border-gray-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                        {([["name", "Name"], [null, "Phone"], ["bookings", "Bookings"], ["spent", "Spent"], ["upcoming", "Upcoming"], ["lastBooking", "Last booking"]] as [ClientSort | null, string][]).map(([key, label]) => (
                          <th key={label} className="text-left px-4 py-2.5 font-medium whitespace-nowrap" aria-sort={key && clientSort.by === key ? (clientSort.dir === "asc" ? "ascending" : "descending") : undefined}>
                            {key ? (
                              <button type="button" onClick={() => sortClients(key)} className={`uppercase tracking-wider hover:text-black transition-colors ${clientSort.by === key ? "text-black" : ""}`}>
                                {label}<span className="inline-block w-3 text-[10px]">{clientSort.by === key ? (clientSort.dir === "asc" ? "↑" : "↓") : ""}</span>
                              </button>
                            ) : label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {clients.map((c) => (
                        <tr key={c.id} className="hover:bg-gray-50/60 cursor-pointer transition-colors" onClick={() => openClient(c.id)}>
                          <td className="px-4 py-2.5 font-medium">{c.name}</td>
                          <td className="px-4 py-2.5 text-gray-500">{c.phone}</td>
                          <td className="px-4 py-2.5">{c.totalBookings}</td>
                          <td className="px-4 py-2.5">{c.totalSpent > 0 ? fmtPrice(c.totalSpent) : "—"}</td>
                          <td className="px-4 py-2.5">{c.upcoming > 0 ? <span className="text-green-600 font-medium">{c.upcoming}</span> : "0"}</td>
                          <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">{c.lastBooking ? fmtDate(c.lastBooking) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={clientPage} total={clientTotal} pageSize={25} onPage={setClientPage} />
              </div>
            )}
          </section>
        )}

        {/* ═══════════════ CLIENT PROFILE ═══════════════ */}
        {tab === "clients" && selClient && (
          <section>
            <button onClick={() => setSelClient(null)} className="text-xs text-gray-400 hover:text-black mb-4 inline-flex items-center gap-1 transition-colors">
              ← Back to Clients
            </button>

            <div className="bg-white border border-gray-200 p-5 mb-4">
              <h2 className="text-xl font-semibold mb-0.5">{selClient.client.name}</h2>
              <p className="text-sm text-gray-400 mb-5">{selClient.client.phone}</p>

              <div className="grid grid-cols-3 gap-2 mb-5">
                <Stat value={selClient.client.totalBookings} label="Bookings" />
                <Stat value={selClient.client.totalSpent > 0 ? fmtPrice(selClient.client.totalSpent) : "—"} label="Spent" color="bg-green-50" />
                <Stat value={selClient.client.upcoming} label="Upcoming" color="bg-blue-50" />
              </div>

              {/* Insights */}
              {selClient.bookings.length > 0 && (() => {
                const sc: Record<string, number> = {};
                const tc: Record<string, number> = {};
                selClient.bookings.forEach((b) => { sc[b.bookings.service] = (sc[b.bookings.service] || 0) + 1; const n = b.technicians?.name; if (n) tc[n] = (tc[n] || 0) + 1; });
                const topS = Object.entries(sc).sort((a, b) => b[1] - a[1]).slice(0, 3);
                const topT = Object.entries(tc).sort((a, b) => b[1] - a[1])[0];
                return (
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600 mb-5">
                    {topT && <div><span className="text-[10px] text-gray-400 uppercase tracking-wider block mb-0.5">Preferred Tech</span><span className="font-medium">{topT[0]}</span></div>}
                    <div><span className="text-[10px] text-gray-400 uppercase tracking-wider block mb-0.5">Top Services</span>{topS.map(([s]) => s).join(", ")}</div>
                  </div>
                );
              })()}

              {/* Notes */}
              <div>
                <label className={labelCls}>Internal Notes</label>
                <textarea value={clientNotes} onChange={(e) => setClientNotes(e.target.value)} rows={2} className="w-full border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:border-black resize-none" />
                <button onClick={saveNotes} className="mt-2 h-8 px-4 bg-black text-white text-xs font-medium hover:bg-gray-800 transition-colors">Save Notes</button>
              </div>
            </div>

            {/* History */}
            <h3 className="text-sm font-medium mb-2">Booking History ({selClient.bookings.length})</h3>
            {selClient.bookings.length === 0 ? <p className="text-gray-400 text-sm">No bookings yet.</p> : (
              <div className="bg-white border border-gray-200 overflow-hidden"><div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="bg-gray-50 border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                    <th className="text-left px-4 py-2 font-medium">Date</th>
                    <th className="text-left px-4 py-2 font-medium">Service</th>
                    <th className="text-left px-4 py-2 font-medium">Tech</th>
                    <th className="text-left px-4 py-2 font-medium">Price</th>
                    <th className="text-left px-4 py-2 font-medium">Status</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {selClient.bookings.map((r) => (
                      <tr key={r.bookings.id}>
                        <td className="px-4 py-2 whitespace-nowrap">{fmtDate(r.bookings.bookingDate)} <span className="text-gray-400 text-[11px]">{formatTime12h(r.bookings.bookingTime)}</span></td>
                        <td className="px-4 py-2">{r.bookings.service}</td>
                        <td className="px-4 py-2 text-gray-500">{r.technicians?.name ?? "—"}</td>
                        <td className="px-4 py-2">{fmtPrice(r.bookings.price)}</td>
                        <td className="px-4 py-2"><Badge status={r.bookings.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div></div>
            )}
          </section>
        )}

        {/* ═══════════════ TECHNICIANS ═══════════════ */}
        {tab === "technicians" && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-medium">Technicians</h2>
              <button onClick={() => setEditTech({ ...NEW_TECH })} disabled={editTech !== null} className="h-9 px-4 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">Add technician</button>
            </div>
            {editTech && editTech.id === undefined && (
              <div className="bg-white border border-black p-4 mb-6">
                <h3 className="font-medium mb-4">New technician</h3>
                <TechForm draft={editTech} onChange={setEditTech} onSave={saveTech} onCancel={() => setEditTech(null)} saving={savingTech} />
              </div>
            )}
            <div className="bg-[#f8f4f3] border border-[#eadfdb] p-5 mb-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
                <div><h3 className="font-medium">Shared calendar login</h3><p className="text-xs text-gray-500 mt-1">One read-only login for the whole technician team. Client names and phone numbers are never shared.</p></div>
                <a href="/technician" target="_blank" className="text-xs underline underline-offset-4 shrink-0">Open portal</a>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div><label className={labelCls}>Shared username</label><input value={portalUsername} onChange={(e) => setPortalUsername(e.target.value)} className={inputCls} autoComplete="off" /></div>
                <div><label className={labelCls}>New password</label><input type="password" value={portalPassword} onChange={(e) => setPortalPassword(e.target.value)} placeholder="Leave blank to keep current" className={inputCls} autoComplete="new-password" /></div>
              </div>
              <div className="flex flex-wrap items-center gap-4 mt-4">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={portalActive} onChange={(e) => setPortalActive(e.target.checked)} />Portal enabled</label>
                <button onClick={savePortal} disabled={portalBusy} className="h-9 px-4 bg-black text-white text-sm disabled:opacity-50">{portalBusy ? "Saving…" : "Save access"}</button>
                {portalMessage && <p className={`text-xs ${portalMessage.includes("updated") ? "text-green-700" : "text-red-700"}`}>{portalMessage}</p>}
              </div>
            </div>
            <div className="grid gap-3">
              {techs.map((t) => {
                // All-time totals from the server (not the current page of the bookings list).
                const ts = stats?.technicians.find((x) => x.technicianId === t.id);
                const done = ts?.completed ?? 0;
                const up = ts?.upcoming ?? 0;
                const rev = ts?.revenue ?? 0;
                const uc = ts?.clients ?? 0;

                return (
                  <div key={t.id} className="bg-white border border-gray-200 p-4">
                    {editTech?.id === t.id ? (
                      <TechForm draft={editTech} onChange={setEditTech} onSave={saveTech} onCancel={() => setEditTech(null)} saving={savingTech} />
                    ) : (
                      <div>
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <h3 className="font-medium text-[15px]">{t.name}{!t.active && <span className="text-xs text-red-500 ml-2">(Off)</span>}</h3>
                            <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">
                              {t.category === "lashes" ? "Lash Tech" : "Nail Tech"}
                              {t.availableDays.length > 0 && ` · ${t.availableDays.sort().map((d) => DAY_LABELS[d]).join(", ")}`}
                              {t.slotType === "range" && t.startTime && ` · ${formatTime12h(t.startTime)}–${formatTime12h(t.endTime || "")}`}
                              {t.slotType === "range" && Object.entries(t.dayHours || {}).map(([d, h]) => ` · ${DAY_LABELS[+d]} ${formatTime12h(h.start)}–${formatTime12h(h.end)}`).join("")}
                              {t.slotType === "fixed" && t.fixedSlots && ` · ${t.fixedSlots.map((s) => formatTime12h(s)).join(", ")}`}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 ml-4">
                            <button
                              onClick={() => { if (t.active && !window.confirm(`Deactivate ${t.name}? They'll stop appearing for new bookings.`)) return; toggleTechActive(t); }}
                              disabled={togglingId === t.id}
                              className={`text-xs transition-colors disabled:opacity-50 ${t.active ? "text-gray-400 hover:text-red-600" : "text-gray-400 hover:text-green-700"}`}
                            >
                              {togglingId === t.id ? "…" : t.active ? "Deactivate" : "Reactivate"}
                            </button>
                            <button onClick={() => setServicesTech(servicesTech === t.id ? null : t.id)} className={`text-xs transition-colors ${servicesTech === t.id ? "text-black font-medium" : "text-gray-400 hover:text-black"}`}>Services</button>
                            {techs.length > 0 && <button onClick={() => setEditTech({ ...t })} disabled={editTech !== null} className="text-xs text-gray-400 hover:text-black transition-colors">Edit</button>}
                            <button onClick={() => removeTech(t)} disabled={togglingId === t.id} className="text-xs text-gray-400 hover:text-red-600 transition-colors disabled:opacity-50">Remove</button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <Stat value={done} label="Completed" />
                          <Stat value={up} label="Upcoming" color="bg-purple-50" />
                          <Stat value={uc} label="Clients" color="bg-blue-50" />
                          <Stat value={rev > 0 ? fmtPrice(rev) : "—"} label="Revenue" color="bg-green-50" />
                        </div>
                        {servicesTech === t.id && <TechServices af={af} notify={notify} technicianId={t.id} technicianName={t.name} category={t.category} onClose={() => setServicesTech(null)} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === "services" && <ServicesTab af={af} notify={notify} onChanged={loadCatalog} />}

        {/* ═══════════════ SCHEDULE (BLOCKED) ═══════════════ */}
        {tab === "blocked" && (
          <section>
            <h2 className="text-lg font-medium mb-4">Schedule & Closures</h2>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 items-stretch gap-3 mb-4">
              {/* Open single tech */}
              <div className="bg-white border border-gray-200 p-4 h-full flex flex-col">
                <p className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-1">Open a Technician</p>
                <p className="text-[11px] leading-4 text-gray-400 mb-3 min-h-8">Takes bookings on those days, even days off or closed dates.</p>
                <div className="flex flex-1 flex-col gap-2">
                  <select aria-label="Technician to open" value={oTech} onChange={(e) => setOTech(+e.target.value)} className={inputCls}><option value={0}>Technician…</option>{allT.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                  <DateRange label="open" from={oDate} to={oDateTo} onFrom={setODate} onTo={setODateTo} />
                  <button onClick={openDate} disabled={oBusy || !oTech || !oDate} className="mt-auto w-full h-9 bg-green-700 text-white text-sm font-medium hover:bg-green-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">{oBusy ? "Opening…" : oDateTo && oDateTo !== oDate ? "Open Dates" : "Open Date"}</button>
                </div>
              </div>

              {/* Close single tech */}
              <div className="bg-white border border-gray-200 p-4 h-full flex flex-col">
                <p className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-1">Close a Technician</p>
                <p className="text-[11px] leading-4 text-gray-400 mb-3 min-h-8">No bookings for one technician on those days.</p>
                <div className="flex flex-1 flex-col gap-2">
                  <select value={bTech} onChange={(e) => setBTech(+e.target.value)} className={inputCls}><option value={0}>Technician…</option>{allT.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                  <DateRange label="close" from={bDate} to={bDateTo} onFrom={setBDate} onTo={setBDateTo} />
                  <input type="text" value={bReason} onChange={(e) => setBReason(e.target.value)} placeholder="Reason (optional)" className={inputCls} />
                  <button onClick={addBlock} disabled={bBusy || !bTech || !bDate} className="mt-auto w-full h-9 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">{bBusy ? "Closing…" : bDateTo && bDateTo !== bDate ? "Close Dates" : "Close Date"}</button>
                </div>
              </div>

              {/* Close store */}
              <div className="bg-white border border-gray-200 p-4 h-full flex flex-col">
                <p className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-1">Close Store</p>
                <p className="text-[11px] leading-4 text-gray-400 mb-3 min-h-8">No bookings for any technician on those days.</p>
                <div className="flex flex-1 flex-col gap-2">
                  <div className={`${inputCls} flex items-center bg-gray-50 text-gray-500`} aria-label="All technicians">All technicians</div>
                  <DateRange label="close the store" from={cDate} to={cDateTo} onFrom={setCDate} onTo={setCDateTo} />
                  <input type="text" value={cReason} onChange={(e) => setCReason(e.target.value)} placeholder="Reason (e.g. Holiday)" className={inputCls} />
                  <button onClick={closeStore} disabled={cBusy || !cDate} className="mt-auto w-full h-9 bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">{cBusy ? "Closing…" : "Close Store"}</button>
                </div>
              </div>
            </div>

            {blocked.length + opened.length === 0 ? <p className="text-gray-400 text-sm py-8 text-center">No opened or closed dates coming up.</p> : (
              <div className="bg-white border border-gray-200 overflow-hidden"><div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="bg-gray-50 border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                    <th className="text-left px-4 py-2.5 font-medium">Tech</th>
                    <th className="text-left px-4 py-2.5 font-medium">Date</th>
                    <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    <th className="text-left px-4 py-2.5 font-medium">Reason</th>
                    <th className="px-4 py-2.5 w-16"></th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {scheduleRows.map((r) => (
                      <tr key={`${r.open ? "o" : "b"}${r.id}`}>
                        <td className="px-4 py-2.5">{tName(r.technicianId)}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(r.date)}</td>
                        <td className="px-4 py-2.5"><span className={`text-xs font-medium ${r.open ? "text-green-700" : "text-red-600"}`}>{r.open ? "Open (extra day)" : "Closed"}</span></td>
                        <td className="px-4 py-2.5 text-gray-400">{r.reason || "—"}</td>
                        <td className="px-4 py-2.5 text-right"><button onClick={() => (r.open ? removeOpen(r.id) : removeBlock(r.id))} className="text-[11px] text-red-500 hover:underline">Remove</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div></div>
            )}
          </section>
        )}

        {/* ═══════════════ NEW BOOKING ═══════════════ */}
        {tab === "manual" && (
          <section>
            <h2 className="text-lg font-medium mb-4">New Booking</h2>
            <div className="bg-white border border-gray-200 p-5 max-w-md space-y-4">
              {/* Category */}
              <div>
                <label className={labelCls}>Category</label>
                <div className="grid grid-cols-2 gap-2">
                  {(["lashes", "nails"] as const).map((c) => (
                    <button key={c} type="button" onClick={() => { setMCat(c); setMTech(0); setMSvc(""); }} className={`h-10 text-sm border capitalize transition-colors ${mCat === c ? "bg-black text-white border-black" : "border-gray-200 hover:border-gray-400"}`}>{c}</button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Technician</label>
                <select value={mTech} onChange={(e) => { setMTech(+e.target.value); setMTime(""); }} disabled={!mCat} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-400`}>
                  <option value={0}>{mCat ? "Select technician…" : "Pick category first"}</option>
                  {mTechs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>

              <div>
                <label className={labelCls}>Service</label>
                <select value={mSvc} onChange={(e) => setMSvc(e.target.value)} disabled={!mCat} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-400`}>
                  <option value="">{mCat ? "Select service…" : "Pick category first"}</option>
                  {mSvcs.map((s) => <option key={s.name} value={s.name}>{s.name} — {s.priceLabel}</option>)}
                </select>
              </div>

              <div><label className={labelCls}>Client Name</label><input type="text" value={mName} onChange={(e) => setMName(e.target.value)} className={inputCls} /></div>
              <div><label className={labelCls}>Phone</label><input type="tel" value={mPhone} onChange={(e) => setMPhone(e.target.value)} className={inputCls} /></div>

              <div><label className={labelCls}>Date</label><input type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} className={inputCls} /></div>
              <div>
                <label className={labelCls}>Time</label>
                <select value={mTime} onChange={(e) => setMTime(e.target.value)} disabled={!mTech} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-400`}>
                  <option value="">{mTech ? "Select…" : "Pick technician first"}</option>
                  {mTimeOpts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </div>

              <div><label className={labelCls}>Notes</label><textarea value={mNotes} onChange={(e) => setMNotes(e.target.value)} rows={2} className="w-full border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:border-black resize-none" /></div>

              {mMsg && <p className={`text-sm ${mMsg.includes("created") ? "text-green-600" : "text-red-600"}`}>{mMsg}</p>}

              <button onClick={createBooking} disabled={mBusy} className="w-full h-10 bg-black text-white text-sm font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                {mBusy ? "Creating…" : "Create Booking"}
              </button>
            </div>
          </section>
        )}
      </div>

      {drawer && (
        <BookingDrawer
          key={drawer.bookings.id}
          row={drawer}
          techs={techs}
          af={af}
          onClose={() => setDrawer(null)}
          onSaved={() => { setDrawer(null); setActionMessage({ text: "Booking updated", error: false }); refresh(); }}
          onReminded={markReminded}
          onOpenClient={(id) => { setDrawer(null); openClient(id); }}
        />
      )}

      {actionMessage && (
        <div role="status" className={`toast-in fixed bottom-5 left-1/2 z-[70] max-w-[calc(100vw-2rem)] px-4 py-2.5 text-sm shadow-lg ${actionMessage.error ? "bg-red-600 text-white" : "bg-black text-white"}`}>
          {actionMessage.text}
        </div>
      )}
    </div>
  );
}
