import React, { useState, useEffect, useCallback } from "react";
import {
  Users, ClipboardList, CalendarCheck, Star, Plus, X, Check, ChevronRight, Loader2,
  ClipboardCheck, Link2, Lock, Bell, ExternalLink, LayoutGrid, KeyRound, Copy, ShieldCheck,
  UserCog, ChevronLeft, FileText, MonitorPlay, MessageSquare, Download, RotateCcw, Sparkles,
} from "lucide-react";
import { db } from "./lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";

// ============================================================
// Storage
// Shared data (interns, tasks, ops, staff, settings) lives in Firestore so every
// visitor to the deployed site sees the same data. Each key below is one document
// in the "internHubData" collection, shaped as { value: <the actual data> }.
// ============================================================
const KEYS = { interns: "interns", tasks: "tasks", ops: "ops", staff: "staff", settings: "settings" };
const FIRESTORE_COLLECTION = "internHubData";

async function loadShared(key, fallback) {
  try {
    const snap = await getDoc(doc(db, FIRESTORE_COLLECTION, key));
    return snap.exists() ? snap.data().value : fallback;
  } catch (e) {
    console.error("Firestore load failed for", key, e);
    return fallback;
  }
}
async function saveShared(key, value) {
  try {
    await setDoc(doc(db, FIRESTORE_COLLECTION, key), { value });
  } catch (e) {
    console.error("Firestore save failed for", key, e);
  }
}

// ============================================================
// Helpers
// ============================================================
const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7);
const fmtDate = (d) => {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const fmtMonth = (m) => {
  if (!m) return "—";
  const dt = new Date(m + "-01T00:00:00");
  return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
};

// Lightweight client-side hashing so plaintext credentials are never written to storage.
// This is NOT server-verified security — see the note shown in the Access Management tab.
async function hashSecret(secret, salt) {
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}:${secret}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomSalt(len = 8) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Easy-to-remember passcodes — a plain word plus a two-digit number, e.g. "Falcon47".
// This is meant as access control (keep people out once their internship ends), not enterprise-grade security.
const MEMORABLE_WORDS = [
  "Falcon", "River", "Comet", "Maple", "Harbor", "Lantern", "Willow", "Granite", "Ember", "Cobalt",
  "Meadow", "Sable", "Quartz", "Orbit", "Cedar", "Frost", "Amber", "Beacon", "Thistle", "Juniper",
  "Marble", "Copper", "Violet", "Saffron", "Boulder", "Canyon", "Driftwood", "Pioneer", "Sunrise", "Compass",
];
function randomMemorableSecret() {
  const arr = new Uint32Array(2);
  crypto.getRandomValues(arr);
  const word = MEMORABLE_WORDS[arr[0] % MEMORABLE_WORDS.length];
  const num = 10 + (arr[1] % 90);
  return `${word}${num}`;
}
function slugUsername(name) {
  const base = name.toLowerCase().trim().replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).join(".");
  return base || "user";
}
function uniqueUsername(base, existingUsernames) {
  let candidate = base;
  let n = 1;
  const taken = new Set(existingUsernames.map((u) => (u || "").toLowerCase()));
  while (taken.has(candidate.toLowerCase())) {
    n += 1;
    candidate = `${base}${n}`;
  }
  return candidate;
}

// Login is simplified to "pick your name, enter your passcode" — no username to type or remember.
async function verifyStaffLoginById(id, password, staffList) {
  const acct = staffList.find((s) => s.id === id);
  if (!acct) return { ok: false, error: "Account not found." };
  if (acct.deleted) return { ok: false, error: "This account has been deleted." };
  if (acct.deactivated) return { ok: false, error: "This account has been deactivated. Ask your coordinator to reactivate it." };
  const hash = await hashSecret(password, acct.salt);
  if (hash !== acct.hash) return { ok: false, error: "Incorrect password." };
  return { ok: true, account: acct };
}
function computeStaffStatus(s) {
  return s.deactivated ? "deactivated" : "active";
}
function staffDisplayName(id, staffList) {
  if (!id) return "Unassigned";
  const s = staffList.find((x) => x.id === id);
  if (!s) return "Unassigned";
  if (s.deleted) return "Deleted User";
  return s.name;
}
function computePasscodeStatus(intern) {
  if (intern.deactivated) return "inactive";
  if (intern.endDate && intern.endDate < today()) return "expired";
  return "active";
}
async function verifyInternLoginById(id, passcode, internsList) {
  const intern = internsList.find((i) => i.id === id);
  if (!intern) return { ok: false, error: "Intern not found." };
  const status = computePasscodeStatus(intern);
  if (status === "expired") return { ok: false, error: "This passcode has expired. Ask your coordinator to reissue one." };
  if (status === "inactive") return { ok: false, error: "This access has been deactivated. Ask your coordinator to reactivate it." };
  if (!intern.hash) return { ok: false, error: "No passcode has been set up yet. Ask your coordinator." };
  const hash = await hashSecret(passcode, intern.salt);
  if (hash !== intern.hash) return { ok: false, error: "Incorrect passcode." };
  return { ok: true, intern };
}

// Session persistence — this is per-browser, not shared, so plain localStorage is the right tool
// (unlike the app data above, which needs to be the same for everyone).
async function loadSession() {
  try { const raw = localStorage.getItem("internhub_session"); return raw ? JSON.parse(raw) : null; }
  catch { return null; }
}
async function saveSession(session) {
  try { localStorage.setItem("internhub_session", JSON.stringify(session)); } catch { /* ignore */ }
}
async function clearSession() {
  try { localStorage.removeItem("internhub_session"); } catch { /* ignore */ }
}

function computeInternStatus(intern, tasks) {
  if (intern.endDate && intern.endDate < today()) return "completed";
  const mine = tasks.filter((t) => t.internId === intern.id);
  if (mine.some((t) => t.status === "submitted")) return "submitted";
  if (mine.some((t) => ["assigned", "in_progress", "changes_requested"].includes(t.status))) return "working";
  return "idle";
}

const INTERN_STATUS_META = {
  working: { label: "Working on Assignment", emoji: "🟢", color: "#2E7D46" },
  idle: { label: "Idle (No Task Assigned)", emoji: "🟡", color: "#B8860B" },
  submitted: { label: "Work Submitted", emoji: "🔵", color: "#2563A8" },
  completed: { label: "Internship Completed", emoji: "⚪", color: "#6B6B6B" },
};
const ASSIGNMENT_STATUS_META = {
  assigned: { label: "Assigned", color: "#6B6B6B" },
  in_progress: { label: "In Progress", color: "#B3131E" },
  submitted: { label: "Submitted", color: "#2563A8" },
  changes_requested: { label: "Changes Requested", color: "#B3131E" },
  approved: { label: "Approved", color: "#2E7D46" },
  completed: { label: "Completed", color: "#2E7D46" },
};
const PRIORITY_META = {
  low: { label: "Low", color: "#6B6B6B" },
  medium: { label: "Medium", color: "#B8860B" },
  high: { label: "High", color: "#B3131E" },
};
const PASSCODE_STATUS_META = {
  active: { label: "Active", color: "#2E7D46" },
  expired: { label: "Expired", color: "#B3131E" },
  inactive: { label: "Inactive", color: "#6B6B6B" },
};
const STAFF_STATUS_META = {
  active: { label: "Active", color: "#2E7D46" },
  deactivated: { label: "Deactivated", color: "#6B6B6B" },
};
const SUBMISSION_STATUS_META = {
  pending: { label: "Pending", color: "#6B6B6B" },
  submitted: { label: "Submitted", color: "#2563A8" },
};
const REVIEW_STATUS_META = {
  pending: { label: "Pending Review", color: "#6B6B6B" },
  approved: { label: "Approved", color: "#2E7D46" },
  changes_requested: { label: "Changes Requested", color: "#B3131E" },
};
const BLANK_BLOG = {
  topic: "", topicSavedDate: "",
  firstDraft: { googleDocsLink: "", status: "pending", submittedDate: "" },
  finalDraft: { googleDocsLink: "", status: "pending", submittedDate: "" },
  comments: [], reviewStatus: "pending",
};
const BLANK_PRESENTATION = {
  slidesLink: "", status: "pending", submittedDate: "",
  comments: [], reviewStatus: "pending",
};

const isStaff = (role) => role === "coordinator" || role === "team_member";
const isCoordinator = (role) => role === "coordinator";

// ============================================================
// Global style — unchanged Vidhi red/white design system
// ============================================================
function GlobalStyle() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
      .idesk-root {
        --ink: #1A1A1A;
        --paper: #FFFFFF;
        --paper-card: #FFFFFF;
        --brass: #B3131E;
        --teal: #B3131E;
        --rule: #E4E4E4;
        --danger: #B3131E;
        --good: #2E7D46;
        --muted: #6B6B6B;
        font-family: 'Inter', system-ui, sans-serif;
        color: var(--ink);
        background: var(--paper);
        min-height: 100%;
        width: 100%;
        box-sizing: border-box;
      }
      .idesk-root *, .idesk-root *::before, .idesk-root *::after { box-sizing: border-box; }
      .idesk-display { font-family: 'Inter', system-ui, sans-serif; font-weight: 700; letter-spacing: -0.01em; }
      .idesk-mono { font-family: 'Inter', system-ui, sans-serif; }
      .idesk-eyebrow {
        font-family: 'Inter', system-ui, sans-serif; font-weight: 600;
        font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--teal);
      }
      .idesk-stamp {
        display: inline-flex; align-items: center; gap: 5px;
        font-family: 'Inter', system-ui, sans-serif;
        font-size: 10.5px; font-weight: 600; letter-spacing: 0.03em;
        padding: 3px 10px; border-radius: 100px; white-space: nowrap;
        background: color-mix(in srgb, currentColor 12%, white); border: 1px solid color-mix(in srgb, currentColor 35%, white);
      }
      .idesk-card {
        background: var(--paper-card); border: 1px solid var(--rule); border-radius: 12px;
        position: relative; box-shadow: 0 1px 2px rgba(0,0,0,0.04), 0 1px 8px rgba(0,0,0,0.03);
      }
      .idesk-tab {
        font-family: 'Inter', system-ui, sans-serif; font-size: 13.5px; font-weight: 500;
        display: flex; align-items: center; gap: 8px; padding: 12px 4px; cursor: pointer;
        border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--muted);
        transition: color 0.15s, border-color 0.15s; white-space: nowrap; margin-right: 22px;
      }
      .idesk-tab[data-active="true"] { color: var(--ink); font-weight: 700; border-bottom: 2px solid var(--teal); }
      .idesk-btn {
        font-family: 'Inter', system-ui, sans-serif; font-weight: 600; font-size: 13.5px;
        padding: 9px 16px; border-radius: 8px; border: 1px solid var(--teal); background: var(--teal);
        color: #fff; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
        transition: background 0.15s, box-shadow 0.15s;
      }
      .idesk-btn:disabled { opacity: 0.4; cursor: not-allowed; }
      .idesk-btn:hover:not(:disabled) { background: #911019; }
      .idesk-btn-ghost { background: #fff; color: var(--teal); border: 1px solid var(--teal); }
      .idesk-btn-ghost:hover:not(:disabled) { background: #FBEAEC; }
      .idesk-btn-danger { background: transparent; color: var(--danger); border: 1px solid var(--danger); }
      .idesk-btn-danger:hover:not(:disabled) { background: #FBEAEC; }
      .idesk-input, .idesk-select, .idesk-textarea {
        font-family: 'Inter', system-ui, sans-serif; font-size: 13.5px; padding: 9px 11px;
        border: 1px solid var(--rule); border-radius: 8px; background: #fff; color: var(--ink); width: 100%;
      }
      .idesk-input:focus, .idesk-select:focus, .idesk-textarea:focus { outline: 2px solid var(--teal); outline-offset: 1px; border-color: var(--teal); }
      .idesk-label {
        font-family: 'Inter', system-ui, sans-serif; font-weight: 600; font-size: 10.5px; letter-spacing: 0.06em;
        text-transform: uppercase; color: var(--muted); margin-bottom: 4px; display: block;
      }
      .idesk-scrollbar::-webkit-scrollbar { height: 6px; width: 6px; }
      .idesk-scrollbar::-webkit-scrollbar-thumb { background: var(--rule); border-radius: 3px; }
      .idesk-toggle {
        font-family: 'Inter', system-ui, sans-serif; font-size: 11px; font-weight: 600;
        padding: 5px 12px; border-radius: 100px; cursor: pointer; letter-spacing: 0.02em;
      }
      .idesk-wordmark { display: inline-flex; align-items: center; gap: 8px; }
      .idesk-wordmark-sep { width: 1px; height: 12px; background: var(--rule); display: inline-block; }
    `}</style>
  );
}

function VidhiWordmark({ size = 11 }) {
  return (
    <span className="idesk-wordmark idesk-eyebrow" style={{ fontSize: size }}>
      <span>Vidhi</span>
      <span className="idesk-wordmark-sep" />
      <span>Maharashtra</span>
    </span>
  );
}

function Modal({ title, onClose, children, wide }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(26,26,26,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={onClose}>
      <div className="idesk-card" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: wide ? 600 : 420, padding: 22, maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div className="idesk-display" style={{ fontSize: 18 }}>{title}</div>
          {onClose && <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--muted)" }}><X size={18} /></button>}
        </div>
        {children}
      </div>
    </div>
  );
}

function EmptyState({ text }) {
  return (
    <div className="idesk-card" style={{ padding: "28px 20px", textAlign: "center", color: "var(--muted)", fontSize: 13.5, border: "1px dashed var(--rule)" }}>
      {text}
    </div>
  );
}

function CopyField({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { /* clipboard unavailable — value remains visible for manual copy */ }
  };
  return (
    <div>
      <label className="idesk-label">{label}</label>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="idesk-input" readOnly value={value} style={{ fontWeight: 700 }} />
        <button className="idesk-btn idesk-btn-ghost" onClick={copy} style={{ flexShrink: 0 }}><Copy size={13} /> {copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

// ============================================================
// Identity Gate — pick your name, enter your passcode. No usernames to type or remember.
// ============================================================
function IdentityGate({ interns, staff, setStaff, persistStaff, onPick }) {
  const [view, setView] = useState("pillars"); // pillars | coordinator-bootstrap | coordinator-login | team-login | intern-login | force-reset
  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [secret, setSecret] = useState("");
  const [confirmSecret, setConfirmSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingAccount, setPendingAccount] = useState(null);

  const hasCoordinator = staff.some((s) => s.role === "coordinator");
  const coordinators = staff.filter((s) => s.role === "coordinator");
  const teamMembers = staff.filter((s) => s.role === "team_member" && !s.deleted);

  const reset = () => { setName(""); setSelectedId(""); setSecret(""); setConfirmSecret(""); setError(""); setPendingAccount(null); };

  const openCoordinator = () => { reset(); setView(hasCoordinator ? "coordinator-login" : "coordinator-bootstrap"); };
  const openTeam = () => { reset(); setView("team-login"); };
  const openIntern = () => { reset(); setView("intern-login"); };

  const submitBootstrap = async () => {
    // TEMP: password requirement disabled for team preview — see submitStaffLogin/submitInternLogin below.
    if (!name.trim()) { setError("Enter your name."); return; }
    setBusy(true);
    const salt = randomSalt();
    const hash = await hashSecret(secret || randomMemorableSecret(), salt);
    const acct = { id: uid(), username: slugUsername(name), name: name.trim(), role: "coordinator", salt, hash, createdDate: today(), lastLoginDate: today() };
    const next = [...staff, acct];
    setStaff(next); await persistStaff(next);
    setBusy(false);
    onPick({ role: "coordinator", staffId: acct.id, name: acct.name });
  };

  const submitStaffLogin = async () => {
    // TEMP: no password check right now — anyone with the link can pick a name and go straight in.
    if (!selectedId) { setError("Choose your name."); return; }
    setBusy(true);
    const acct = staff.find((s) => s.id === selectedId);
    setBusy(false);
    if (!acct) { setError("Account not found."); return; }
    const next = staff.map((s) => (s.id === acct.id ? { ...s, lastLoginDate: today() } : s));
    setStaff(next); persistStaff(next);
    onPick({ role: acct.role, staffId: acct.id, name: acct.name });
  };

  const submitForceReset = async () => {
    if (!secret || secret.length < 4) { setError("Choose a new password (at least 4 characters)."); return; }
    if (secret !== confirmSecret) { setError("Passwords don't match."); return; }
    setBusy(true);
    const salt = randomSalt();
    const hash = await hashSecret(secret, salt);
    const next = staff.map((s) => (s.id === pendingAccount.id ? { ...s, salt, hash, mustResetPassword: false, lastLoginDate: today() } : s));
    setStaff(next); await persistStaff(next);
    setBusy(false);
    onPick({ role: pendingAccount.role, staffId: pendingAccount.id, name: pendingAccount.name });
  };

  const submitInternLogin = async () => {
    // TEMP: no passcode check right now — anyone with the link can pick a name and go straight in.
    if (!selectedId) { setError("Choose your name."); return; }
    const intern = interns.find((i) => i.id === selectedId);
    if (!intern) { setError("Intern not found."); return; }
    onPick({ role: "intern", internId: intern.id, name: intern.name });
  };

  const PILLARS = [
    { id: "coordinator", icon: ClipboardCheck, title: "Internship Coordinator", onClick: openCoordinator },
    { id: "team_member", icon: Users, title: "Team Member", onClick: openTeam },
    { id: "intern", icon: ClipboardList, title: "Intern", onClick: openIntern },
  ];

  const back = () => { setView("pillars"); reset(); };

  return (
    <div className="idesk-root" style={{ minHeight: "100vh", padding: "48px 20px", position: "relative", overflow: "hidden" }}>
      <GlobalStyle />
      <img
        aria-hidden="true"
        alt=""
        src="data:image/webp;base64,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"
        style={{
          position: "fixed", left: "50%", bottom: 0, transform: "translateX(-50%)",
          width: "min(1100px, 90vw)", minWidth: 320, maxWidth: "none",
          opacity: 0.32, filter: "grayscale(15%) contrast(1.1)",
          pointerEvents: "none", userSelect: "none", zIndex: 0,
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "fixed", inset: 0, zIndex: 0,
          background: "linear-gradient(180deg, var(--paper) 0%, rgba(244,239,229,0) 22%, rgba(244,239,229,0) 78%, var(--paper) 100%)",
          pointerEvents: "none",
        }}
      />
      <div style={{ maxWidth: 760, margin: "0 auto", textAlign: "center", position: "relative", zIndex: 1 }}>
        <VidhiWordmark />        <div style={{ fontSize: 13.5, color: "var(--muted)", fontStyle: "italic", margin: "14px 0" }}>Better Laws. Better Governance.</div>
        <div className="idesk-display" style={{ fontSize: 32, marginBottom: 34 }}>Intern Hub</div>

        {view === "pillars" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
            {PILLARS.map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.id} className="idesk-card" style={{ padding: "26px 18px", display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ width: 44, height: 44, borderRadius: "50%", background: "#FBEAEC", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
                    <Icon size={20} color="var(--teal)" />
                  </div>
                  <div className="idesk-display" style={{ fontSize: 16, marginBottom: 18 }}>{p.title}</div>
                  <button className="idesk-btn" style={{ width: "100%", justifyContent: "center" }} onClick={p.onClick}>Login</button>
                </div>
              );
            })}
          </div>
        )}

        {view !== "pillars" && (
          <div style={{ maxWidth: 360, margin: "0 auto", textAlign: "left" }}>
            {view !== "force-reset" && (
              <button onClick={back} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontSize: 12.5, marginBottom: 14 }}>
                <ChevronLeft size={14} /> Back
              </button>
            )}
            <div className="idesk-card" style={{ padding: 22 }}>
              <div className="idesk-display" style={{ fontSize: 16, marginBottom: 16 }}>
                {view === "coordinator-bootstrap" && "Create Coordinator Account"}
                {view === "coordinator-login" && "Internship Coordinator"}
                {view === "team-login" && "Team Member"}
                {view === "intern-login" && "Intern"}
                {view === "force-reset" && "Set a New Password"}
              </div>

              {view === "coordinator-bootstrap" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>No coordinator account exists yet — create the first one.</div>
                  <input className="idesk-input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitBootstrap()} />
                  {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}
                  <button className="idesk-btn" style={{ justifyContent: "center" }} disabled={busy} onClick={submitBootstrap}>{busy ? "Creating…" : "Continue"}</button>
                </div>
              )}

              {view === "coordinator-login" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <select className="idesk-select" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setError(""); }}>
                    <option value="" disabled>Select your name…</option>
                    {coordinators.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}
                  <button className="idesk-btn" style={{ justifyContent: "center" }} disabled={busy} onClick={submitStaffLogin}>{busy ? "Checking…" : "Continue"}</button>
                </div>
              )}

              {view === "team-login" && (
                teamMembers.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>No team member accounts yet. Ask your coordinator to create one from People.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <select className="idesk-select" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setError(""); }}>
                      <option value="" disabled>Select your name…</option>
                      {teamMembers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}
                    <button className="idesk-btn" style={{ justifyContent: "center" }} disabled={busy} onClick={submitStaffLogin}>{busy ? "Checking…" : "Continue"}</button>
                  </div>
                )
              )}

              {view === "intern-login" && (
                interns.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>No interns are on the roster yet. Ask your coordinator to add you first.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <select className="idesk-select" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setError(""); }}>
                      <option value="" disabled>Select your name…</option>
                      {interns.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                    {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}
                    <button className="idesk-btn" style={{ justifyContent: "center" }} disabled={busy} onClick={submitInternLogin}>{busy ? "Checking…" : "Continue"}</button>
                  </div>
                )
              )}

              {view === "force-reset" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>You logged in with a temporary passcode. Choose a permanent password to continue.</div>
                  <input className="idesk-input" type="password" placeholder="New password" value={secret} onChange={(e) => setSecret(e.target.value)} />
                  <input className="idesk-input" type="password" placeholder="Confirm new password" value={confirmSecret} onChange={(e) => setConfirmSecret(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitForceReset()} />
                  {error && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{error}</div>}
                  <button className="idesk-btn" style={{ justifyContent: "center" }} disabled={busy} onClick={submitForceReset}>{busy ? "Saving…" : "Set password & continue"}</button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 40 }}>
          © {new Date().getFullYear()} <VidhiWordmark size={10.5} />
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Dashboard Tab — "who's working, who's idle" at a glance
// ============================================================
function DashboardTab({ interns, tasks, staff, onOpenProfile, role }) {
  const withStatus = interns.map((i) => ({ ...i, _status: computeInternStatus(i, tasks) }));
  const order = { idle: 0, working: 1, submitted: 2, completed: 3 };
  withStatus.sort((a, b) => order[a._status] - order[b._status]);
  const idleCount = withStatus.filter((i) => i._status === "idle").length;
  const dayOfMonth = new Date().getDate();
  const nearMonthEnd = isCoordinator(role) && dayOfMonth >= 25 && interns.length > 0;

  return (
    <div>
      {nearMonthEnd && (
        <div className="idesk-card" style={{ padding: "12px 14px", marginBottom: 16, borderLeft: "3px solid var(--brass)", background: "#FBEAEC" }}>
          <div style={{ fontSize: 12.5 }}>
            The month is wrapping up — open an intern's profile to generate their AI feedback summary for the month before you close it out.
          </div>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 8 }}>
        <div className="idesk-eyebrow">Who has work, who doesn't</div>
        {idleCount > 0 && <span className="idesk-stamp" style={{ color: "#B8860B" }}>🟡 {idleCount} idle</span>}
      </div>
      <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 16 }}>{interns.length} intern{interns.length !== 1 ? "s" : ""} total</div>

      {withStatus.length === 0 && <EmptyState text="No interns on the roster yet." />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 14 }}>
        {withStatus.map((i) => {
          const meta = INTERN_STATUS_META[i._status];
          const highlight = i._status === "idle";
          return (
            <div
              key={i.id}
              className="idesk-card"
              onClick={() => onOpenProfile(i.id)}
              style={{ padding: "16px 16px", cursor: "pointer", borderLeft: highlight ? "3px solid #B8860B" : "3px solid transparent", background: highlight ? "#FFFBF0" : "#fff" }}
            >
              <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4 }}>{i.name}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>{staffDisplayName(i.teamMemberId, staff)}</div>
              <span className="idesk-stamp" style={{ color: meta.color }}>{meta.emoji} {meta.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Intern Profile Modal
// ============================================================
function InternProfileModal({ intern, interns, setInterns, persistInterns, tasks, staff, onClose, role, me }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: intern.name, college: intern.college || "", email: intern.email || "", phone: intern.phone || "", teamMemberId: intern.teamMemberId || "", startDate: intern.startDate || "", endDate: intern.endDate || "" });
  const [resetCreds, setResetCreds] = useState(null);
  const [summaryMonth, setSummaryMonth] = useState(thisMonth());
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const teamOptions = staff.filter((s) => (s.role === "coordinator" || s.role === "team_member") && !s.deleted && !s.deactivated);

  const myTasks = tasks.filter((t) => t.internId === intern.id).sort((a, b) => (b.assignedDate || "").localeCompare(a.assignedDate || ""));
  const current = myTasks.find((t) => !["approved", "completed"].includes(t.status)) || myTasks[0];
  const allFeedback = myTasks.flatMap((t) => (t.feedback || []).map((f) => ({ ...f, taskTitle: t.title }))).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const status = computeInternStatus(intern, tasks);
  const meta = INTERN_STATUS_META[status];
  const canEdit = isCoordinator(role) || (role === "intern" && me?.internId === intern.id);
  const canManage = isCoordinator(role);

  const save = () => {
    const next = interns.map((i) => (i.id === intern.id ? { ...i, ...form } : i));
    setInterns(next); persistInterns(next);
    setEditing(false);
  };
  const resetPasscode = async () => {
    const passcode = randomMemorableSecret();
    const salt = randomSalt();
    const hash = await hashSecret(passcode, salt);
    const next = interns.map((i) => (i.id === intern.id ? { ...i, salt, hash, deactivated: false } : i));
    setInterns(next); await persistInterns(next);
    setResetCreds({ name: intern.name, username: intern.username, passcode });
  };
  const toggleDeactivate = () => {
    const next = interns.map((i) => (i.id === intern.id ? { ...i, deactivated: !i.deactivated } : i));
    setInterns(next); persistInterns(next);
  };

  const generateSummary = async () => {
    setSummaryError(""); setSummaryLoading(true);
    try {
      const entries = gatherMonthFeedback(intern, myTasks, summaryMonth);
      if (entries.length === 0) {
        setSummaryError("No feedback was recorded for this intern in that month yet.");
        setSummaryLoading(false);
        return;
      }
      const text = await callAISummary(intern, summaryMonth, entries);
      const nextSummaries = { ...(intern.aiSummaries || {}), [summaryMonth]: { text, generatedDate: today(), entryCount: entries.length } };
      const next = interns.map((i) => (i.id === intern.id ? { ...i, aiSummaries: nextSummaries } : i));
      setInterns(next); await persistInterns(next);
    } catch (e) {
      console.error("AI summary failed", e);
      setSummaryError("Couldn't generate a summary just now — try again in a moment.");
    } finally {
      setSummaryLoading(false);
    }
  };
  const existingSummary = intern.aiSummaries?.[summaryMonth];

  return (
    <Modal title={intern.name} onClose={onClose} wide>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 18 }}>
        <span className="idesk-stamp" style={{ color: meta.color }}>{meta.emoji} {meta.label}</span>
      </div>

      <div className="idesk-eyebrow" style={{ marginBottom: 8 }}>Basic Information</div>
      {!editing ? (
        <div className="idesk-card" style={{ padding: 14, marginBottom: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 13 }}>
            <div><div className="idesk-label">College</div>{intern.college || "—"}</div>
            <div><div className="idesk-label">Assigned Team Member</div>{staffDisplayName(intern.teamMemberId, staff)}</div>
            <div><div className="idesk-label">Email</div>{intern.email || "—"}</div>
            <div><div className="idesk-label">Phone</div>{intern.phone || "—"}</div>
            <div><div className="idesk-label">Start Date</div>{fmtDate(intern.startDate)}</div>
            <div><div className="idesk-label">End Date</div>{fmtDate(intern.endDate)}</div>
          </div>
          {canEdit && <button className="idesk-btn idesk-btn-ghost" style={{ marginTop: 12, fontSize: 12 }} onClick={() => setEditing(true)}>Edit</button>}
        </div>
      ) : (
        <div className="idesk-card" style={{ padding: 14, marginBottom: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div><label className="idesk-label">Name</label><input className="idesk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="idesk-label">College</label><input className="idesk-input" value={form.college} onChange={(e) => setForm({ ...form, college: e.target.value })} /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label className="idesk-label">Email</label><input className="idesk-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div><label className="idesk-label">Phone</label><input className="idesk-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            </div>
            {canManage && (
              <>
                <div>
                  <label className="idesk-label">Assigned team member</label>
                  <select className="idesk-select" value={form.teamMemberId} onChange={(e) => setForm({ ...form, teamMemberId: e.target.value })}>
                    <option value="">Unassigned</option>
                    {teamOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><label className="idesk-label">Start date</label><input type="date" className="idesk-input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></div>
                  <div><label className="idesk-label">End date</label><input type="date" className="idesk-input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></div>
                </div>
              </>
            )}
            <div style={{ display: "flex", gap: 8 }}>
              <button className="idesk-btn" onClick={save}><Check size={14} /> Save</button>
              <button className="idesk-btn idesk-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {canManage && (
        <div style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
          <button className="idesk-btn idesk-btn-ghost" onClick={resetPasscode}>Reset Passcode</button>
          <button className="idesk-btn idesk-btn-ghost" onClick={toggleDeactivate}>{intern.deactivated ? "Reactivate" : "Deactivate"}</button>
        </div>
      )}

      <div className="idesk-eyebrow" style={{ marginBottom: 8 }}>Current Assignment</div>
      <div className="idesk-card" style={{ padding: 14, marginBottom: 18 }}>
        {current ? (
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{current.title}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><div className="idesk-label">Assignment Status</div><span className="idesk-stamp" style={{ color: ASSIGNMENT_STATUS_META[current.status]?.color }}>{ASSIGNMENT_STATUS_META[current.status]?.label}</span></div>
              <div><div className="idesk-label">Deadline</div>{fmtDate(current.dueDate)}</div>
              <div><div className="idesk-label">Current Stage</div>{ASSIGNMENT_STATUS_META[current.status]?.label}</div>
            </div>
          </div>
        ) : <div style={{ fontSize: 13, color: "var(--muted)" }}>No assignment on file.</div>}
      </div>

      <div className="idesk-eyebrow" style={{ marginBottom: 8 }}>Feedback History</div>
      {allFeedback.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--muted)" }}>No feedback written yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {allFeedback.map((f) => (
            <div key={f.id} className="idesk-card" style={{ padding: 12 }}>
              <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>{fmtDate(f.date)} · {f.author} · on "{f.taskTitle}"</div>
              <div style={{ fontSize: 13 }}>{f.text}</div>
            </div>
          ))}
        </div>
      )}

      {canManage && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, marginTop: 22, flexWrap: "wrap", gap: 8 }}>
            <div className="idesk-eyebrow">AI Monthly Summary</div>
            <input type="month" className="idesk-input" style={{ width: 160 }} value={summaryMonth} onChange={(e) => { setSummaryMonth(e.target.value); setSummaryError(""); }} />
          </div>
          <div className="idesk-card" style={{ padding: 14 }}>
            {existingSummary ? (
              <>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>{existingSummary.text}</div>
                <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 10 }}>
                  Generated {fmtDate(existingSummary.generatedDate)} from {existingSummary.entryCount} feedback entr{existingSummary.entryCount === 1 ? "y" : "ies"}
                </div>
                <button className="idesk-btn idesk-btn-ghost" style={{ marginTop: 10, fontSize: 12 }} disabled={summaryLoading} onClick={generateSummary}>
                  {summaryLoading ? "Regenerating…" : "Regenerate"}
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 10 }}>
                  Pull together everything team members and the coordinator said about this intern's work in {fmtMonth(summaryMonth)}, synthesized into a short summary.
                </div>
                <button className="idesk-btn" disabled={summaryLoading} onClick={generateSummary}>{summaryLoading ? "Generating…" : "Generate summary"}</button>
              </>
            )}
            {summaryError && <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 8 }}>{summaryError}</div>}
          </div>
        </>
      )}

      {resetCreds && (
        <CredentialsModal title={`${resetCreds.name} — new passcode`} username={resetCreds.username} secret={resetCreds.passcode} secretLabel="New passcode" onClose={() => setResetCreds(null)} />
      )}
    </Modal>
  );
}

// ============================================================
// Credentials reveal modal (shown once at creation)
// ============================================================
function CredentialsModal({ title, username, secret, secretLabel, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Copy these now and share them directly — they won't be shown again in plain text.</div>
        <CopyField label="Username" value={username} />
        <CopyField label={secretLabel} value={secret} />
        <button className="idesk-btn" style={{ justifyContent: "center" }} onClick={onClose}><Check size={14} /> Done</button>
      </div>
    </Modal>
  );
}

// ============================================================
// Lifecycle Checklist — a simple personal checklist for the coordinator,
// shown at the bottom of the Dashboard. No sub-steps, no navigation, just tick/untick.
// ============================================================
function LifecycleChecklist({ ops, setOps, persistOps }) {
  const month = thisMonth();
  const entry = { orientationDone: false, selectionDone: false, stipendDone: false, certificateDone: false, ...(ops[month] || {}) };

  const toggle = (key) => {
    const nextEntry = { ...entry, [key]: !entry[key] };
    const next = { ...ops, [month]: nextEntry };
    setOps(next); persistOps(next);
  };

  const ITEMS = [
    { key: "orientationDone", label: "Orientation" },
    { key: "selectionDone", label: "Internship Selection" },
    { key: "stipendDone", label: "Stipend Processing" },
    { key: "certificateDone", label: "Certificate Processing" },
  ];

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 12 }}>Internship Lifecycle Checklist</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {ITEMS.map((item) => {
          const done = !!entry[item.key];
          return (
            <div
              key={item.key}
              className="idesk-card"
              onClick={() => toggle(item.key)}
              style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 17, lineHeight: 1 }}>{done ? "☑" : "☐"}</span>
                <span style={{ fontWeight: 600, fontSize: 13.5, color: done ? "var(--muted)" : "var(--ink)", textDecoration: done ? "line-through" : "none" }}>{item.label}</span>
              </div>
              <span className="idesk-stamp" style={{ color: done ? "var(--good)" : "var(--muted)" }}>{done ? "Completed" : "Pending"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Team Member Profile Modal
// ============================================================
function TeamMemberProfileModal({ member, staff, setStaff, persistStaff, me, setMe, onClose }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: member.name, designation: member.designation || "", email: member.email || "", phone: member.phone || "" });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPromote, setConfirmPromote] = useState(false);
  const [resetCreds, setResetCreds] = useState(null);

  const status = computeStaffStatus(member);
  const meta = STAFF_STATUS_META[status];

  const save = () => {
    const next = staff.map((s) => (s.id === member.id ? { ...s, ...form } : s));
    setStaff(next); persistStaff(next);
    setEditing(false);
  };
  const resetPassword = async () => {
    const password = randomMemorableSecret();
    const salt = randomSalt();
    const hash = await hashSecret(password, salt);
    const next = staff.map((s) => (s.id === member.id ? { ...s, salt, hash, mustResetPassword: true, deactivated: false } : s));
    setStaff(next); await persistStaff(next);
    setResetCreds({ name: member.name, username: member.username, password });
  };
  const toggleDeactivate = () => {
    const next = staff.map((s) => (s.id === member.id ? { ...s, deactivated: !s.deactivated } : s));
    setStaff(next); persistStaff(next);
  };
  const deleteAccount = () => {
    const next = staff.map((s) => (s.id === member.id ? { ...s, deleted: true, deactivated: true } : s));
    setStaff(next); persistStaff(next);
    setConfirmDelete(false);
    onClose();
  };
  const promote = () => {
    const next = staff.map((s) => {
      if (s.id === member.id) return { ...s, role: "coordinator" };
      if (s.id === me.staffId) return { ...s, role: "team_member" };
      return s;
    });
    setStaff(next); persistStaff(next);
    setConfirmPromote(false);
    onClose();
    const updatedMe = { role: "team_member", staffId: me.staffId, name: me.name };
    setMe(updatedMe);
    saveSession(updatedMe);
  };

  return (
    <Modal title={member.name} onClose={onClose} wide>
      <span className="idesk-stamp" style={{ color: meta.color }}>{meta.label}</span>

      {!editing ? (
        <div className="idesk-card" style={{ padding: 14, marginTop: 14, marginBottom: 18 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 13 }}>
            <div><div className="idesk-label">Designation</div>{member.designation || "—"}</div>
            <div><div className="idesk-label">Username</div>@{member.username}</div>
            <div><div className="idesk-label">Email</div>{member.email || "—"}</div>
            <div><div className="idesk-label">Phone</div>{member.phone || "—"}</div>
            <div><div className="idesk-label">Created</div>{fmtDate(member.createdDate)}</div>
            <div><div className="idesk-label">Last Login</div>{member.lastLoginDate ? fmtDate(member.lastLoginDate) : "—"}</div>
          </div>
          <button className="idesk-btn idesk-btn-ghost" style={{ marginTop: 12, fontSize: 12 }} onClick={() => setEditing(true)}>Edit</button>
        </div>
      ) : (
        <div className="idesk-card" style={{ padding: 14, marginTop: 14, marginBottom: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div><label className="idesk-label">Name</label><input className="idesk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="idesk-label">Designation</label><input className="idesk-input" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label className="idesk-label">Email</label><input className="idesk-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div><label className="idesk-label">Phone</label><input className="idesk-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="idesk-btn" onClick={save}><Check size={14} /> Save</button>
              <button className="idesk-btn idesk-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="idesk-btn idesk-btn-ghost" onClick={resetPassword}>Reset Password</button>
        <button className="idesk-btn idesk-btn-ghost" onClick={toggleDeactivate}>{member.deactivated ? "Reactivate" : "Deactivate"}</button>
        <button className="idesk-btn idesk-btn-danger" onClick={() => setConfirmDelete(true)}>Delete Account</button>
      </div>

      <div style={{ marginTop: 18, paddingTop: 18, borderTop: "1px solid var(--rule)" }}>
        <div className="idesk-label" style={{ marginBottom: 8 }}>Coordinator handover</div>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>Make this Team Member the new Internship Coordinator. You'll immediately become a Team Member yourself.</div>
        <button className="idesk-btn idesk-btn-ghost" onClick={() => setConfirmPromote(true)}><UserCog size={13} /> Promote to Internship Coordinator</button>
      </div>

      {confirmDelete && (
        <Modal title="Delete team member account" onClose={() => setConfirmDelete(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 13.5 }}>Delete <strong>{member.name}</strong>'s account? This action cannot be undone.</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
              They'll immediately lose login access and won't appear as an option for new assignments. Assignments and roster history already linked to them will be preserved, shown under "Deleted User."
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="idesk-btn idesk-btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button className="idesk-btn idesk-btn-danger" style={{ background: "var(--danger)", color: "#fff" }} onClick={deleteAccount}>Delete account</button>
            </div>
          </div>
        </Modal>
      )}

      {confirmPromote && (
        <Modal title="Promote to Internship Coordinator" onClose={() => setConfirmPromote(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 13.5 }}>Make <strong>{member.name}</strong> the new Internship Coordinator? You will become a Team Member immediately, and all permissions update right away. No data is lost.</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="idesk-btn idesk-btn-ghost" onClick={() => setConfirmPromote(false)}>Cancel</button>
              <button className="idesk-btn" onClick={promote}>Confirm transfer</button>
            </div>
          </div>
        </Modal>
      )}

      {resetCreds && (
        <CredentialsModal title={`${resetCreds.name} — new password`} username={resetCreds.username} secret={resetCreds.password} secretLabel="Temporary password" onClose={() => setResetCreds(null)} />
      )}
    </Modal>
  );
}

// ============================================================
// People — merges the former Roster and Access Management pages
// ============================================================
function PeopleTab({ interns, setInterns, persistInterns, staff, setStaff, persistStaff, me, setMe, onOpenProfile }) {
  const [subTab, setSubTab] = useState("team");

  const [creatingTeam, setCreatingTeam] = useState(false);
  const [teamDraft, setTeamDraft] = useState({ name: "", designation: "", email: "", phone: "" });
  const [newTeamCreds, setNewTeamCreds] = useState(null);
  const [selectedMemberId, setSelectedMemberId] = useState(null);

  const [internDraft, setInternDraft] = useState(null);
  const [newInternCreds, setNewInternCreds] = useState(null);

  const teamMembers = staff.filter((s) => s.role === "team_member" && !s.deleted);
  const teamOptions = staff.filter((s) => (s.role === "coordinator" || s.role === "team_member") && !s.deleted && !s.deactivated);
  const selectedMember = selectedMemberId ? staff.find((s) => s.id === selectedMemberId) : null;

  const createTeamMember = async () => {
    if (!teamDraft.name.trim()) return;
    const base = slugUsername(teamDraft.name);
    const username = uniqueUsername(base, staff.map((s) => s.username));
    const password = randomMemorableSecret();
    const salt = randomSalt();
    const hash = await hashSecret(password, salt);
    const acct = {
      id: uid(), username, name: teamDraft.name.trim(), designation: teamDraft.designation.trim(),
      email: teamDraft.email.trim(), phone: teamDraft.phone.trim(),
      role: "team_member", salt, hash, createdDate: today(), mustResetPassword: true, deactivated: false, deleted: false,
    };
    const next = [...staff, acct];
    setStaff(next); await persistStaff(next);
    setCreatingTeam(false); setTeamDraft({ name: "", designation: "", email: "", phone: "" });
    setNewTeamCreds({ name: acct.name, username, password });
  };

  const openNewIntern = () => setInternDraft({ id: uid(), name: "", email: "", phone: "", college: "", teamMemberId: teamOptions[0]?.id || "", startDate: today(), endDate: "" });
  const saveNewIntern = async () => {
    if (!internDraft.name.trim()) return;
    const base = slugUsername(internDraft.name);
    const username = uniqueUsername(base, interns.map((i) => i.username));
    const passcode = randomMemorableSecret();
    const salt = randomSalt();
    const hash = await hashSecret(passcode, salt);
    const withCreds = { ...internDraft, username, salt, hash, deactivated: false, credentialsCreatedDate: today() };
    const next = [...interns, withCreds];
    setInterns(next); await persistInterns(next);
    setInternDraft(null);
    setNewInternCreds({ name: internDraft.name, username, passcode });
  };
  const resetInternPasscode = async (intern) => {
    const passcode = randomMemorableSecret();
    const salt = randomSalt();
    const hash = await hashSecret(passcode, salt);
    const next = interns.map((i) => (i.id === intern.id ? { ...i, salt, hash, deactivated: false } : i));
    setInterns(next); await persistInterns(next);
    setNewInternCreds({ name: intern.name, username: intern.username, passcode });
  };
  const toggleDeactivateIntern = (intern) => {
    const next = interns.map((i) => (i.id === intern.id ? { ...i, deactivated: !i.deactivated } : i));
    setInterns(next); persistInterns(next);
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 6 }}>People</div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 16, maxWidth: 620 }}>
        Team Members and Interns in one place. Click anyone to view or edit their full profile.
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: "1px solid var(--rule)" }}>
        <div className="idesk-tab" data-active={subTab === "team"} onClick={() => setSubTab("team")}>Team Members</div>
        <div className="idesk-tab" data-active={subTab === "interns"} onClick={() => setSubTab("interns")}>Interns</div>
      </div>

      {subTab === "team" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div className="idesk-eyebrow">{teamMembers.length} team member{teamMembers.length !== 1 ? "s" : ""}</div>
            <button className="idesk-btn" onClick={() => setCreatingTeam(true)}><Plus size={14} /> Create team member</button>
          </div>
          {teamMembers.length === 0 && <EmptyState text="No team member accounts yet." />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 12 }}>
            {teamMembers.map((s) => {
              const status = computeStaffStatus(s);
              const meta = STAFF_STATUS_META[status];
              return (
                <div key={s.id} className="idesk-card" style={{ padding: "14px 16px", cursor: "pointer" }} onClick={() => setSelectedMemberId(s.id)}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{s.name}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{s.designation || "Team Member"}</div>
                  <span className="idesk-stamp" style={{ color: meta.color, marginTop: 10, display: "inline-block" }}>{meta.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === "interns" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div className="idesk-eyebrow">{interns.length} intern{interns.length !== 1 ? "s" : ""}</div>
            <button className="idesk-btn" onClick={openNewIntern}><Plus size={14} /> Create intern</button>
          </div>
          {interns.length === 0 && <EmptyState text="No interns on the roster yet." />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 12 }}>
            {interns.map((i) => {
              const pstatus = computePasscodeStatus(i);
              const pmeta = PASSCODE_STATUS_META[pstatus];
              return (
                <div key={i.id} className="idesk-card" style={{ padding: "14px 16px" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, cursor: "pointer" }} onClick={() => onOpenProfile(i.id)}>{i.name}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{staffDisplayName(i.teamMemberId, staff)}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10, flexWrap: "wrap", gap: 6 }}>
                    <span className="idesk-stamp" style={{ color: pmeta.color }}>{pmeta.label}</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button className="idesk-btn idesk-btn-ghost" style={{ fontSize: 10.5, padding: "4px 8px" }} onClick={() => resetInternPasscode(i)}>Reset</button>
                      <button className="idesk-btn idesk-btn-ghost" style={{ fontSize: 10.5, padding: "4px 8px" }} onClick={() => toggleDeactivateIntern(i)}>{i.deactivated ? "Reactivate" : "Deactivate"}</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {creatingTeam && (
        <Modal title="Create team member" onClose={() => setCreatingTeam(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div><label className="idesk-label">Full name</label><input className="idesk-input" value={teamDraft.name} onChange={(e) => setTeamDraft({ ...teamDraft, name: e.target.value })} placeholder="Priya Nair" /></div>
            <div><label className="idesk-label">Designation</label><input className="idesk-input" value={teamDraft.designation} onChange={(e) => setTeamDraft({ ...teamDraft, designation: e.target.value })} placeholder="Programme Associate" /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label className="idesk-label">Email</label><input className="idesk-input" value={teamDraft.email} onChange={(e) => setTeamDraft({ ...teamDraft, email: e.target.value })} placeholder="priya@vidhilegalpolicy.in" /></div>
              <div><label className="idesk-label">Phone</label><input className="idesk-input" value={teamDraft.phone} onChange={(e) => setTeamDraft({ ...teamDraft, phone: e.target.value })} placeholder="+91 ..." /></div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="idesk-btn" onClick={createTeamMember}><Check size={14} /> Create</button>
              <button className="idesk-btn idesk-btn-ghost" onClick={() => setCreatingTeam(false)}>Cancel</button>
            </div>
          </div>
        </Modal>
      )}

      {internDraft && (
        <Modal title="Create intern" onClose={() => setInternDraft(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div><label className="idesk-label">Full name</label><input className="idesk-input" value={internDraft.name} onChange={(e) => setInternDraft({ ...internDraft, name: e.target.value })} placeholder="Jordan Reyes" /></div>
            <div><label className="idesk-label">College</label><input className="idesk-input" value={internDraft.college} onChange={(e) => setInternDraft({ ...internDraft, college: e.target.value })} placeholder="Government Law College" /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label className="idesk-label">Email</label><input className="idesk-input" value={internDraft.email} onChange={(e) => setInternDraft({ ...internDraft, email: e.target.value })} placeholder="jordan@mail.com" /></div>
              <div><label className="idesk-label">Phone</label><input className="idesk-input" value={internDraft.phone} onChange={(e) => setInternDraft({ ...internDraft, phone: e.target.value })} placeholder="+91 ..." /></div>
            </div>
            <div>
              <label className="idesk-label">Assigned team member</label>
              <select className="idesk-select" value={internDraft.teamMemberId} onChange={(e) => setInternDraft({ ...internDraft, teamMemberId: e.target.value })}>
                <option value="">Unassigned</option>
                {teamOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label className="idesk-label">Start date</label><input type="date" className="idesk-input" value={internDraft.startDate} onChange={(e) => setInternDraft({ ...internDraft, startDate: e.target.value })} /></div>
              <div><label className="idesk-label">End date</label><input type="date" className="idesk-input" value={internDraft.endDate} onChange={(e) => setInternDraft({ ...internDraft, endDate: e.target.value })} /></div>
            </div>
            <button className="idesk-btn" style={{ width: "fit-content" }} onClick={saveNewIntern}><Check size={14} /> Create</button>
          </div>
        </Modal>
      )}

      {selectedMember && (
        <TeamMemberProfileModal member={selectedMember} staff={staff} setStaff={setStaff} persistStaff={persistStaff} me={me} setMe={setMe} onClose={() => setSelectedMemberId(null)} />
      )}
      {newTeamCreds && (
        <CredentialsModal title={`${newTeamCreds.name} — login created`} username={newTeamCreds.username} secret={newTeamCreds.password} secretLabel="Temporary password" onClose={() => setNewTeamCreds(null)} />
      )}
      {newInternCreds && (
        <CredentialsModal title={`${newInternCreds.name} — login created`} username={newInternCreds.username} secret={newInternCreds.passcode} secretLabel="Temporary passcode" onClose={() => setNewInternCreds(null)} />
      )}
    </div>
  );
}

// ============================================================
// Team Directory — Intern-facing contact list (Team Members only, not other interns)
// ============================================================
function TeamDirectoryTab({ staff }) {
  const people = staff.filter((s) => (s.role === "coordinator" || s.role === "team_member") && !s.deleted && !s.deactivated);
  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 6 }}>Team Directory</div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 16 }}>Who to reach out to at Vidhi.</div>
      {people.length === 0 && <EmptyState text="No contacts to show yet." />}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
        {people.map((s) => (
          <div key={s.id} className="idesk-card" style={{ padding: "16px 16px" }}>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>{s.name}</div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>{s.designation || (s.role === "coordinator" ? "Internship Coordinator" : "Team Member")}</div>
            <div className="idesk-mono" style={{ fontSize: 12, lineHeight: 1.8 }}>
              <div>{s.email || "No email on file"}</div>
              <div>{s.phone || "No phone on file"}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
// ============================================================
// Feedback Form Tab (monthly Google Form — separate from per-assignment feedback)
// ============================================================
function FeedbackFormTab({ settings, setSettings, persistSettings, role }) {
  const [editing, setEditing] = useState(false);
  const [urlDraft, setUrlDraft] = useState(settings.feedbackFormUrl || "");
  const [dayDraft, setDayDraft] = useState(settings.reminderStartDay || 25);

  const dayOfMonth = new Date().getDate();
  const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const nearMonthEnd = dayOfMonth >= (settings.reminderStartDay || 25);

  const save = () => {
    const next = { ...settings, feedbackFormUrl: urlDraft.trim(), reminderStartDay: Number(dayDraft) || 25 };
    setSettings(next); persistSettings(next); setEditing(false);
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 14 }}>Monthly feedback form</div>

      {nearMonthEnd && (
        <div className="idesk-card" style={{ padding: "14px 16px", marginBottom: 16, borderLeft: "3px solid var(--brass)", background: "#FBEAEC" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Bell size={15} color="var(--brass)" />
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>The month is wrapping up — {daysInMonth - dayOfMonth} day{daysInMonth - dayOfMonth === 1 ? "" : "s"} left to fill out this month's feedback form.</span>
          </div>
        </div>
      )}

      <div className="idesk-card" style={{ padding: "20px 18px" }}>
        {settings.feedbackFormUrl ? (
          <>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>This month's feedback form</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 14 }}>Filled out by coordinators and team members — takes a couple of minutes.</div>
            <a href={settings.feedbackFormUrl} target="_blank" rel="noopener noreferrer" className="idesk-btn" style={{ textDecoration: "none", width: "fit-content" }}>
              Open feedback form <ExternalLink size={13} />
            </a>
          </>
        ) : (
          <div style={{ fontSize: 13.5, color: "var(--muted)" }}>
            No feedback form linked yet.{isCoordinator(role) ? " Add the Google Form link below." : " Ask your coordinator to add one."}
          </div>
        )}
      </div>

      {isCoordinator(role) && (
        <div style={{ marginTop: 18 }}>
          {!editing ? (
            <button className="idesk-btn idesk-btn-ghost" onClick={() => { setUrlDraft(settings.feedbackFormUrl || ""); setDayDraft(settings.reminderStartDay || 25); setEditing(true); }}>
              {settings.feedbackFormUrl ? "Change form link" : "Add form link"}
            </button>
          ) : (
            <div className="idesk-card" style={{ padding: "16px 18px" }}>
              <div style={{ marginBottom: 12 }}>
                <label className="idesk-label">Google Form link</label>
                <input className="idesk-input" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} placeholder="https://forms.gle/…" />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label className="idesk-label">Show the reminder banner starting on day of month</label>
                <input type="number" min={1} max={28} className="idesk-input" style={{ maxWidth: 100 }} value={dayDraft} onChange={(e) => setDayDraft(e.target.value)} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="idesk-btn" onClick={save}><Check size={14} /> Save</button>
                <button className="idesk-btn idesk-btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// AI Summary — dedicated page listing every intern, coordinator-only
// ============================================================
function AISummaryTab({ interns, setInterns, persistInterns, tasks }) {
  const [monthByIntern, setMonthByIntern] = useState({});
  const [loadingId, setLoadingId] = useState(null);
  const [errorByIntern, setErrorByIntern] = useState({});

  const monthFor = (internId) => monthByIntern[internId] || thisMonth();

  const generate = async (intern) => {
    const month = monthFor(intern.id);
    setErrorByIntern((prev) => ({ ...prev, [intern.id]: "" }));
    setLoadingId(intern.id);
    try {
      const entries = gatherMonthFeedback(intern, tasks, month);
      if (entries.length === 0) {
        setErrorByIntern((prev) => ({ ...prev, [intern.id]: "No feedback was recorded for this intern in that month yet." }));
        setLoadingId(null);
        return;
      }
      const text = await callAISummary(intern, month, entries);
      const nextSummaries = { ...(intern.aiSummaries || {}), [month]: { text, generatedDate: today(), entryCount: entries.length } };
      const next = interns.map((i) => (i.id === intern.id ? { ...i, aiSummaries: nextSummaries } : i));
      setInterns(next); await persistInterns(next);
    } catch (e) {
      console.error("AI summary failed", e);
      setErrorByIntern((prev) => ({ ...prev, [intern.id]: "Couldn't generate a summary just now — try again in a moment." }));
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 6 }}>AI Summary</div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 18, maxWidth: 620 }}>
        A monthly synthesis of everything team members and the coordinator said about each intern's work — one place to review or generate them all.
      </div>

      {interns.length === 0 && <EmptyState text="No interns on the roster yet." />}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {interns.map((intern) => {
          const month = monthFor(intern.id);
          const existing = intern.aiSummaries?.[month];
          const loading = loadingId === intern.id;
          const error = errorByIntern[intern.id];
          return (
            <div key={intern.id} className="idesk-card" style={{ padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{intern.name}</div>
                <input
                  type="month" className="idesk-input" style={{ width: 160 }}
                  value={month}
                  onChange={(e) => { setMonthByIntern((prev) => ({ ...prev, [intern.id]: e.target.value })); setErrorByIntern((prev) => ({ ...prev, [intern.id]: "" })); }}
                />
              </div>

              {existing ? (
                <>
                  <div style={{ fontSize: 13, lineHeight: 1.6 }}>{existing.text}</div>
                  <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 10 }}>
                    Generated {fmtDate(existing.generatedDate)} from {existing.entryCount} feedback entr{existing.entryCount === 1 ? "y" : "ies"}
                  </div>
                  <button className="idesk-btn idesk-btn-ghost" style={{ marginTop: 10, fontSize: 12 }} disabled={loading} onClick={() => generate(intern)}>
                    {loading ? "Regenerating…" : "Regenerate"}
                  </button>
                </>
              ) : (
                <button className="idesk-btn" disabled={loading} onClick={() => generate(intern)}>{loading ? "Generating…" : "Generate summary"}</button>
              )}
              {error && <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 8 }}>{error}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Intern's own Dashboard — personal only, never shows other interns
// ============================================================
function InternDashboardTab({ intern, tasks, staff }) {
  const myTasks = tasks.filter((t) => t.internId === intern.id).sort((a, b) => (b.assignedDate || "").localeCompare(a.assignedDate || ""));
  const current = myTasks.find((t) => !["approved", "completed"].includes(t.status)) || myTasks[0];
  const allFeedback = myTasks.flatMap((t) => (t.feedback || []).map((f) => ({ ...f, taskTitle: t.title }))).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const status = computeInternStatus(intern, tasks);
  const meta = INTERN_STATUS_META[status];

  return (
    <div>
      <div className="idesk-display" style={{ fontSize: 20, marginBottom: 8 }}>Welcome, {intern.name}</div>
      <span className="idesk-stamp" style={{ color: meta.color }}>{meta.emoji} {meta.label}</span>

      <div className="idesk-eyebrow" style={{ margin: "22px 0 8px" }}>Basic Information</div>
      <div className="idesk-card" style={{ padding: 14, marginBottom: 18 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 13 }}>
          <div><div className="idesk-label">College</div>{intern.college || "—"}</div>
          <div><div className="idesk-label">Assigned Team Member</div>{staffDisplayName(intern.teamMemberId, staff)}</div>
          <div><div className="idesk-label">Start Date</div>{fmtDate(intern.startDate)}</div>
          <div><div className="idesk-label">End Date</div>{fmtDate(intern.endDate)}</div>
        </div>
      </div>

      <div className="idesk-eyebrow" style={{ marginBottom: 8 }}>Current Assignment</div>
      <div className="idesk-card" style={{ padding: 14, marginBottom: 18 }}>
        {current ? (
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{current.title}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><div className="idesk-label">Status</div><span className="idesk-stamp" style={{ color: ASSIGNMENT_STATUS_META[current.status]?.color }}>{ASSIGNMENT_STATUS_META[current.status]?.label}</span></div>
              <div><div className="idesk-label">Deadline</div>{fmtDate(current.dueDate)}</div>
            </div>
          </div>
        ) : <div style={{ fontSize: 13, color: "var(--muted)" }}>No assignment on file.</div>}
      </div>

      <div className="idesk-eyebrow" style={{ marginBottom: 8 }}>Feedback History</div>
      {allFeedback.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--muted)" }}>No feedback written yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {allFeedback.map((f) => (
            <div key={f.id} className="idesk-card" style={{ padding: 12 }}>
              <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>{fmtDate(f.date)} · {f.author} · on "{f.taskTitle}"</div>
              <div style={{ fontSize: 13 }}>{f.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function gatherMonthFeedback(intern, tasks, month) {
  const entries = [];
  tasks.filter((t) => t.internId === intern.id).forEach((t) => (t.feedback || []).forEach((f) => { if ((f.date || "").startsWith(month)) entries.push({ source: t.title, author: f.author, date: f.date, text: f.text }); }));
  const blog = mergeBlog(intern.blog);
  blog.comments.forEach((c) => { if ((c.date || "").startsWith(month)) entries.push({ source: "Blog", author: c.author, date: c.date, text: c.text }); });
  const pres = mergePresentation(intern.presentation);
  pres.comments.forEach((c) => { if ((c.date || "").startsWith(month)) entries.push({ source: "Final Presentation", author: c.author, date: c.date, text: c.text }); });
  return entries.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
}

async function callAISummary(intern, month, entries) {
  const prompt = `You are helping an internship coordinator review a month of feedback about an intern's work.

Intern: ${intern.name}
Month: ${fmtMonth(month)}

Feedback received this month, from team members and the coordinator:
${entries.map((e) => `- [${e.source}, ${fmtDate(e.date)}, from ${e.author}]: ${e.text}`).join("\n")}

Write a concise synthesis for the coordinator (4-6 sentences): the overall themes, strengths that came up more than once, any recurring concerns or areas for growth, and one practical suggestion if one is warranted. Don't just restate each comment — synthesize the substance. Keep a neutral, professional tone.`;

  // This calls our own /api/summarize serverless function (see /api/summarize.js), which holds
  // the real Anthropic API key on the server. The key must never be sent to the browser directly.
  const response = await fetch("/api/summarize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `Request failed (${response.status})`);
  }
  const data = await response.json();
  const text = (data.text || "").trim();
  if (!text) throw new Error("Empty response");
  return text;
}

function mergeBlog(blog) {
  return {
    ...BLANK_BLOG, ...(blog || {}),
    firstDraft: { ...BLANK_BLOG.firstDraft, ...(blog?.firstDraft || {}) },
    finalDraft: { ...BLANK_BLOG.finalDraft, ...(blog?.finalDraft || {}) },
  };
}
function mergePresentation(p) {
  return { ...BLANK_PRESENTATION, ...(p || {}) };
}

function LinkRow({ label, href }) {
  if (!href) return null;
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5 }}>
      <span style={{ color: "var(--muted)", minWidth: 90 }}>{label}</span>
      <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal)", display: "inline-flex", alignItems: "center", gap: 4 }}><ExternalLink size={12} /> Open</a>
      <a href={href} download target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal)", display: "inline-flex", alignItems: "center", gap: 4 }}><Download size={12} /> Download</a>
    </div>
  );
}

// ============================================================
// Blog — Intern-facing (three stages)
// ============================================================
function BlogTab({ intern, interns, setInterns, persistInterns }) {
  const blog = mergeBlog(intern.blog);
  const [topicDraft, setTopicDraft] = useState(blog.topic);
  const [firstLink, setFirstLink] = useState(blog.firstDraft.googleDocsLink);
  const [finalLink, setFinalLink] = useState(blog.finalDraft.googleDocsLink);

  const patchBlog = (patch) => {
    const nextBlog = { ...blog, ...patch };
    const next = interns.map((i) => (i.id === intern.id ? { ...i, blog: nextBlog } : i));
    setInterns(next); persistInterns(next);
  };

  const saveTopic = () => patchBlog({ topic: topicDraft.trim(), topicSavedDate: today() });
  const submitFirst = () => patchBlog({ firstDraft: { ...blog.firstDraft, googleDocsLink: firstLink, status: "submitted", submittedDate: today() } });
  const submitFinal = () => patchBlog({ finalDraft: { ...blog.finalDraft, googleDocsLink: finalLink, status: "submitted", submittedDate: today() } });

  const DraftStage = ({ stepNum, title, link, setLink, onSubmit, stage }) => {
    const meta = SUBMISSION_STATUS_META[stage.status];
    return (
      <div className="idesk-card" style={{ padding: 18, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div className="idesk-display" style={{ fontSize: 15 }}>Step {stepNum} — {title}</div>
          <span className="idesk-stamp" style={{ color: meta.color }}>{meta.label}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <label className="idesk-label">Google Docs link</label>
            <input className="idesk-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/…" />
          </div>
          <button className="idesk-btn" style={{ width: "fit-content" }} onClick={onSubmit}>{stage.status === "submitted" ? "Update submission" : "Submit"}</button>
          {stage.status === "submitted" && stage.submittedDate && <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)" }}>Submitted {fmtDate(stage.submittedDate)}</div>}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 14 }}>Blog</div>

      <div className="idesk-card" style={{ padding: 18, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div className="idesk-display" style={{ fontSize: 15 }}>Step 1 — Topic Selection</div>
          <span className="idesk-stamp" style={{ color: blog.topic ? "var(--good)" : "var(--muted)" }}>{blog.topic ? "Saved" : "Not set"}</span>
        </div>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>Discuss possible topics with your Internship Coordinator, then record the final approved topic here.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="idesk-input" value={topicDraft} onChange={(e) => setTopicDraft(e.target.value)} placeholder="Selected topic" />
          <button className="idesk-btn" style={{ flexShrink: 0 }} onClick={saveTopic}>Save</button>
        </div>
        {blog.topicSavedDate && <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>Saved {fmtDate(blog.topicSavedDate)}</div>}
      </div>

      <DraftStage stepNum={2} title="First Draft" link={firstLink} setLink={setFirstLink} onSubmit={submitFirst} stage={blog.firstDraft} />
      <DraftStage stepNum={3} title="Final Draft" link={finalLink} setLink={setFinalLink} onSubmit={submitFinal} stage={blog.finalDraft} />

      {blog.comments.length > 0 && (
        <div>
          <div className="idesk-label" style={{ marginBottom: 8 }}>Coordinator comments</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {blog.comments.map((c) => (
              <div key={c.id} style={{ fontSize: 12.5, background: "#FAFAFA", borderRadius: 6, padding: "8px 10px" }}>
                <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{c.author} · {fmtDate(c.date)}</div>
                {c.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Final Presentation — Intern-facing
// ============================================================
function FinalPresentationTab({ intern, interns, setInterns, persistInterns }) {
  const pres = mergePresentation(intern.presentation);
  const [slidesLink, setSlidesLink] = useState(pres.slidesLink);
  const meta = SUBMISSION_STATUS_META[pres.status];

  const submit = () => {
    const nextPres = { ...pres, slidesLink, status: "submitted", submittedDate: today() };
    const next = interns.map((i) => (i.id === intern.id ? { ...i, presentation: nextPres } : i));
    setInterns(next); persistInterns(next);
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 14 }}>Final Presentation</div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 16 }}>The presentation you deliver at the end of your internship.</div>

      <div className="idesk-card" style={{ padding: 18, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div className="idesk-display" style={{ fontSize: 15 }}>Submission</div>
          <span className="idesk-stamp" style={{ color: meta.color }}>{meta.label}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <label className="idesk-label">Google Slides link</label>
            <input className="idesk-input" value={slidesLink} onChange={(e) => setSlidesLink(e.target.value)} placeholder="https://docs.google.com/presentation/…" />
          </div>
          <button className="idesk-btn" style={{ width: "fit-content" }} onClick={submit}>{pres.status === "submitted" ? "Update submission" : "Submit"}</button>
          {pres.status === "submitted" && pres.submittedDate && <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)" }}>Uploaded {fmtDate(pres.submittedDate)}</div>}
        </div>
      </div>

      {pres.comments.length > 0 && (
        <div>
          <div className="idesk-label" style={{ marginBottom: 8 }}>Coordinator comments</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {pres.comments.map((c) => (
              <div key={c.id} style={{ fontSize: 12.5, background: "#FAFAFA", borderRadius: 6, padding: "8px 10px" }}>
                <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{c.author} · {fmtDate(c.date)}</div>
                {c.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Blog Review — Coordinator-facing
// ============================================================
function BlogReviewTab({ interns, setInterns, persistInterns, me }) {
  const [commentDraft, setCommentDraft] = useState({});

  const patch = (internId, patch) => {
    const next = interns.map((i) => (i.id === internId ? { ...i, blog: { ...mergeBlog(i.blog), ...patch } } : i));
    setInterns(next); persistInterns(next);
  };
  const addComment = (intern) => {
    const text = (commentDraft[intern.id] || "").trim();
    if (!text) return;
    const blog = mergeBlog(intern.blog);
    patch(intern.id, { comments: [...blog.comments, { id: uid(), author: me.name || "Coordinator", date: today(), text }] });
    setCommentDraft({ ...commentDraft, [intern.id]: "" });
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 14 }}>Blog Review</div>
      {interns.length === 0 && <EmptyState text="No interns on the roster yet." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {interns.map((intern) => {
          const blog = mergeBlog(intern.blog);
          const rmeta = REVIEW_STATUS_META[blog.reviewStatus];
          return (
            <div key={intern.id} className="idesk-card" style={{ padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{intern.name}</div>
                <span className="idesk-stamp" style={{ color: rmeta.color }}>{rmeta.label}</span>
              </div>

              <div style={{ marginTop: 10, fontSize: 13 }}><span className="idesk-label" style={{ display: "inline" }}>Topic </span>{blog.topic || "Not set yet"}</div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 12 }}>
                {[{ label: "First Draft", stage: blog.firstDraft }, { label: "Final Draft", stage: blog.finalDraft }].map((d) => {
                  const smeta = SUBMISSION_STATUS_META[d.stage.status];
                  return (
                    <div key={d.label} style={{ border: "1px solid var(--rule)", borderRadius: 8, padding: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{d.label}</span>
                        <span className="idesk-stamp" style={{ color: smeta.color, fontSize: 10 }}>{smeta.label}</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <LinkRow label="Google Docs" href={d.stage.googleDocsLink} />
                        {!d.stage.googleDocsLink && <div style={{ fontSize: 12, color: "var(--muted)" }}>Nothing submitted yet.</div>}
                      </div>
                      {d.stage.submittedDate && <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 6 }}>Submitted {fmtDate(d.stage.submittedDate)}</div>}
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--rule)" }}>
                <div className="idesk-label" style={{ marginBottom: 8 }}>Comments</div>
                {blog.comments.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
                    {blog.comments.map((c) => (
                      <div key={c.id} style={{ fontSize: 12.5, background: "#FAFAFA", borderRadius: 6, padding: "8px 10px" }}>
                        <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{c.author} · {fmtDate(c.date)}</div>
                        {c.text}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <input className="idesk-input" placeholder="Leave a comment…" value={commentDraft[intern.id] || ""} onChange={(e) => setCommentDraft({ ...commentDraft, [intern.id]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addComment(intern)} />
                  <button className="idesk-btn idesk-btn-ghost" style={{ flexShrink: 0 }} onClick={() => addComment(intern)}><MessageSquare size={13} /> Add</button>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button className="idesk-btn" onClick={() => patch(intern.id, { reviewStatus: "approved" })}><Check size={14} /> Approve</button>
                  <button className="idesk-btn idesk-btn-ghost" onClick={() => patch(intern.id, { reviewStatus: "changes_requested" })}><RotateCcw size={13} /> Request changes</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Presentation Review — Coordinator-facing
// ============================================================
function PresentationReviewTab({ interns, setInterns, persistInterns, me }) {
  const [commentDraft, setCommentDraft] = useState({});

  const patch = (internId, patch) => {
    const next = interns.map((i) => (i.id === internId ? { ...i, presentation: { ...mergePresentation(i.presentation), ...patch } } : i));
    setInterns(next); persistInterns(next);
  };
  const addComment = (intern) => {
    const text = (commentDraft[intern.id] || "").trim();
    if (!text) return;
    const pres = mergePresentation(intern.presentation);
    patch(intern.id, { comments: [...pres.comments, { id: uid(), author: me.name || "Coordinator", date: today(), text }] });
    setCommentDraft({ ...commentDraft, [intern.id]: "" });
  };

  return (
    <div>
      <div className="idesk-eyebrow" style={{ marginBottom: 14 }}>Presentation Review</div>
      {interns.length === 0 && <EmptyState text="No interns on the roster yet." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {interns.map((intern) => {
          const pres = mergePresentation(intern.presentation);
          const smeta = SUBMISSION_STATUS_META[pres.status];
          const rmeta = REVIEW_STATUS_META[pres.reviewStatus];
          return (
            <div key={intern.id} className="idesk-card" style={{ padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{intern.name}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <span className="idesk-stamp" style={{ color: smeta.color }}>{smeta.label}</span>
                  <span className="idesk-stamp" style={{ color: rmeta.color }}>{rmeta.label}</span>
                </div>
              </div>

              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
                <LinkRow label="Google Slides" href={pres.slidesLink} />
                {!pres.slidesLink && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Nothing submitted yet.</div>}
              </div>
              {pres.submittedDate && <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>Uploaded {fmtDate(pres.submittedDate)}</div>}

              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--rule)" }}>
                <div className="idesk-label" style={{ marginBottom: 8 }}>Comments</div>
                {pres.comments.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
                    {pres.comments.map((c) => (
                      <div key={c.id} style={{ fontSize: 12.5, background: "#FAFAFA", borderRadius: 6, padding: "8px 10px" }}>
                        <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{c.author} · {fmtDate(c.date)}</div>
                        {c.text}
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <input className="idesk-input" placeholder="Leave a comment…" value={commentDraft[intern.id] || ""} onChange={(e) => setCommentDraft({ ...commentDraft, [intern.id]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addComment(intern)} />
                  <button className="idesk-btn idesk-btn-ghost" style={{ flexShrink: 0 }} onClick={() => addComment(intern)}><MessageSquare size={13} /> Add</button>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button className="idesk-btn" onClick={() => patch(intern.id, { reviewStatus: "approved" })}><Check size={14} /> Approve</button>
                  <button className="idesk-btn idesk-btn-ghost" onClick={() => patch(intern.id, { reviewStatus: "changes_requested" })}><RotateCcw size={13} /> Request changes</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Assignments Tab — merges tasks, submissions, and reviews
// ============================================================
function AssignmentsTab({ interns, tasks, setTasks, persistTasks, role, me }) {
  const [editing, setEditing] = useState(null);
  const [filterIntern, setFilterIntern] = useState("all");
  const [feedbackDraft, setFeedbackDraft] = useState({});
  const [submissionDraft, setSubmissionDraft] = useState({});

  const scoped = isStaff(role)
    ? (filterIntern === "all" ? tasks : tasks.filter((t) => t.internId === filterIntern))
    : tasks.filter((t) => t.internId === me.internId);
  const sorted = scoped.slice().sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));

  const internName = (id) => interns.find((i) => i.id === id)?.name || "Unassigned";

  const openNew = () => setEditing({
    id: uid(), internId: interns[0]?.id || "", title: "", description: "", assignedBy: me.name || "",
    assignedDate: today(), dueDate: "", priority: "medium", referenceLink: "", status: "assigned",
    submissionLink: "", submissionDate: "", feedback: [],
  });
  const save = () => {
    if (!editing.title.trim() || !editing.internId) return;
    const exists = tasks.some((t) => t.id === editing.id);
    const next = exists ? tasks.map((t) => (t.id === editing.id ? editing : t)) : [...tasks, editing];
    setTasks(next); persistTasks(next); setEditing(null);
  };
  const remove = (id) => {
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next); persistTasks(next); setEditing(null);
  };
  const patchTask = (id, patch) => {
    const next = tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
    setTasks(next); persistTasks(next);
  };

  const addFeedback = (task) => {
    const text = (feedbackDraft[task.id] || "").trim();
    if (!text) return;
    const entry = { id: uid(), author: me.name || (isCoordinator(role) ? "Coordinator" : "Team Member"), date: today(), text };
    patchTask(task.id, { feedback: [...(task.feedback || []), entry] });
    setFeedbackDraft({ ...feedbackDraft, [task.id]: "" });
  };

  const submitWork = (task) => {
    const link = (submissionDraft[task.id] ?? task.submissionLink ?? "").trim();
    if (!link) return;
    patchTask(task.id, { submissionLink: link, submissionDate: today(), status: "submitted" });
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
        <div className="idesk-eyebrow">{sorted.length} assignment{sorted.length !== 1 ? "s" : ""}</div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {isStaff(role) && interns.length > 0 && (
            <select className="idesk-select" style={{ width: 170 }} value={filterIntern} onChange={(e) => setFilterIntern(e.target.value)}>
              <option value="all">All interns</option>
              {interns.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          )}
          {isStaff(role) && <button className="idesk-btn" onClick={openNew} disabled={interns.length === 0}><Plus size={14} /> New assignment</button>}
        </div>
      </div>

      {sorted.length === 0 && <EmptyState text={isStaff(role) ? "No assignments yet." : "Nothing assigned to you yet."} />}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {sorted.map((t) => {
          const meta = ASSIGNMENT_STATUS_META[t.status];
          const pmeta = PRIORITY_META[t.priority] || PRIORITY_META.medium;
          const overdue = t.dueDate && t.dueDate < today() && !["approved", "completed"].includes(t.status);
          return (
            <div key={t.id} className="idesk-card" style={{ padding: "16px 18px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{t.title}</div>
                  {isStaff(role) && <div className="idesk-mono" style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>Assigned to {internName(t.internId)} · by {t.assignedBy || "—"} · {fmtDate(t.assignedDate)}</div>}
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="idesk-stamp" style={{ color: pmeta.color }}>{pmeta.label} priority</span>
                  <span className="idesk-stamp" style={{ color: overdue ? "var(--danger)" : meta.color }}>{overdue ? "Overdue" : meta.label}</span>
                </div>
              </div>

              {t.description && <div style={{ fontSize: 13, color: "var(--ink)", marginTop: 10, lineHeight: 1.5 }}>{t.description}</div>}

              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 12, fontSize: 12.5 }}>
                <div><span className="idesk-label" style={{ display: "inline" }}>Deadline </span><span style={{ fontWeight: 700, color: overdue ? "var(--danger)" : "var(--ink)" }}>{fmtDate(t.dueDate)}</span></div>
                {t.referenceLink && <a href={t.referenceLink} target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal)", display: "inline-flex", alignItems: "center", gap: 4 }}><Link2 size={12} /> Reference document</a>}
              </div>

              {isStaff(role) && (
                <div style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <select className="idesk-select" style={{ width: 170, fontSize: 12 }} value={t.status} onChange={(e) => patchTask(t.id, { status: e.target.value })}>
                    {Object.entries(ASSIGNMENT_STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  <button className="idesk-btn idesk-btn-ghost" style={{ fontSize: 12, padding: "6px 10px" }} onClick={() => setEditing(t)}>Edit details</button>
                </div>
              )}

              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--rule)" }}>
                <div className="idesk-label" style={{ marginBottom: 8 }}>Submission</div>
                {t.submissionLink ? (
                  <div style={{ fontSize: 12.5 }}>
                    <a href={t.submissionLink} target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal)", display: "inline-flex", alignItems: "center", gap: 4 }}><ExternalLink size={12} /> Open submitted work</a>
                    <span style={{ color: "var(--muted)", marginLeft: 8 }}>Submitted {fmtDate(t.submissionDate)}</span>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: "var(--muted)" }}>No work submitted yet. (File uploads aren't supported here — a Google Docs or Drive link works.)</div>
                )}
                {role === "intern" && me.internId === t.internId && (
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <input className="idesk-input" placeholder="Paste your Google Docs / Drive link" value={submissionDraft[t.id] ?? t.submissionLink ?? ""} onChange={(e) => setSubmissionDraft({ ...submissionDraft, [t.id]: e.target.value })} />
                    <button className="idesk-btn" style={{ flexShrink: 0 }} onClick={() => submitWork(t)}>{t.submissionLink ? "Update" : "Submit"}</button>
                  </div>
                )}
              </div>

              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--rule)" }}>
                <div className="idesk-label" style={{ marginBottom: 8 }}>Feedback</div>
                {(t.feedback || []).length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>No feedback yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
                    {t.feedback.map((f) => (
                      <div key={f.id} style={{ fontSize: 12.5, background: "#FAFAFA", borderRadius: 6, padding: "8px 10px" }}>
                        <div className="idesk-mono" style={{ fontSize: 11, color: "var(--muted)", marginBottom: 2 }}>{f.author} · {fmtDate(f.date)}</div>
                        {f.text}
                      </div>
                    ))}
                  </div>
                )}
                {isStaff(role) && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input className="idesk-input" placeholder="Add feedback…" value={feedbackDraft[t.id] || ""} onChange={(e) => setFeedbackDraft({ ...feedbackDraft, [t.id]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addFeedback(t)} />
                    <button className="idesk-btn idesk-btn-ghost" style={{ flexShrink: 0 }} onClick={() => addFeedback(t)}>Add</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <Modal title={tasks.some((t) => t.id === editing.id) ? "Edit assignment" : "New assignment"} onClose={() => setEditing(null)} wide>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <label className="idesk-label">Assign to</label>
              <select className="idesk-select" value={editing.internId} onChange={(e) => setEditing({ ...editing, internId: e.target.value })}>
                {interns.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>
            <div>
              <label className="idesk-label">Task title</label>
              <input className="idesk-input" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Draft literature review" />
            </div>
            <div>
              <label className="idesk-label">Description</label>
              <textarea className="idesk-textarea" rows={3} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label className="idesk-label">Assigned date</label>
                <input type="date" className="idesk-input" value={editing.assignedDate} onChange={(e) => setEditing({ ...editing, assignedDate: e.target.value })} />
              </div>
              <div>
                <label className="idesk-label">Deadline</label>
                <input type="date" className="idesk-input" value={editing.dueDate} onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })} />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label className="idesk-label">Priority</label>
                <select className="idesk-select" value={editing.priority} onChange={(e) => setEditing({ ...editing, priority: e.target.value })}>
                  {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div>
                <label className="idesk-label">Status</label>
                <select className="idesk-select" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                  {Object.entries(ASSIGNMENT_STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="idesk-label">Reference document link</label>
              <input className="idesk-input" value={editing.referenceLink} onChange={(e) => setEditing({ ...editing, referenceLink: e.target.value })} placeholder="https://drive.google.com/…" />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
              {tasks.some((t) => t.id === editing.id) ? <button className="idesk-btn idesk-btn-danger" onClick={() => remove(editing.id)}>Delete</button> : <span />}
              <button className="idesk-btn" onClick={save}><Check size={14} /> Save</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ============================================================
// Main App
// ============================================================
export default function InternDesk() {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState(null);
  const [interns, setInterns] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [ops, setOps] = useState({});
  const [staff, setStaff] = useState([]);
  const [settings, setSettings] = useState({ feedbackFormUrl: "", reminderStartDay: 25 });
  const [tab, setTab] = useState("dashboard");
  const [profileInternId, setProfileInternId] = useState(null);

  useEffect(() => {
    (async () => {
      const [i, t, o, s, se, session] = await Promise.all([
        loadShared(KEYS.interns, []),
        loadShared(KEYS.tasks, []),
        loadShared(KEYS.ops, {}),
        loadShared(KEYS.staff, []),
        loadShared(KEYS.settings, { feedbackFormUrl: "", reminderStartDay: 25 }),
        loadSession(),
      ]);
      setInterns(i); setTasks(t); setOps(o); setStaff(s); setSettings(se);

      if (session) {
        if (session.role === "intern") {
          const intern = i.find((x) => x.id === session.internId);
          if (intern && computePasscodeStatus(intern) === "active") { setMe(session); setTab("dashboard"); }
          else await clearSession();
        } else {
          const acct = s.find((x) => x.id === session.staffId);
          if (acct && !acct.deleted && !acct.deactivated) {
            // Always trust the current staff record's role, not the role saved at login time —
            // this matters after a Coordinator handover changes someone's role.
            setMe({ role: acct.role, staffId: acct.id, name: acct.name });
            setTab("dashboard");
          } else {
            await clearSession();
          }
        }
      }
      setLoading(false);
    })();
  }, []);

  const persistInterns = useCallback((next) => saveShared(KEYS.interns, next), []);
  const persistTasks = useCallback((next) => saveShared(KEYS.tasks, next), []);
  const persistOps = useCallback((next) => saveShared(KEYS.ops, next), []);
  const persistStaff = useCallback((next) => saveShared(KEYS.staff, next), []);
  const persistSettings = useCallback((next) => saveShared(KEYS.settings, next), []);

  if (loading) {
    return (
      <div className="idesk-root" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <GlobalStyle />
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)" }}>
          <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          Opening the hub…
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <IdentityGate
        interns={interns} staff={staff} setStaff={setStaff} persistStaff={persistStaff}
        onPick={(picked) => { setMe(picked); setTab("dashboard"); saveSession(picked); }}
      />
    );
  }

  const roleLabel = me.role === "coordinator" ? "Coordinator" : me.role === "team_member" ? "Team Member" : me.name;
  const profileIntern = profileInternId ? interns.find((i) => i.id === profileInternId) : null;

  const TABS = me.role === "team_member"
    ? [
        { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
        { id: "assignments", label: "Assignments", icon: ClipboardList },
        { id: "feedbackform", label: "Feedback Form", icon: Bell },
      ]
    : me.role === "intern"
    ? [
        { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
        { id: "assignments", label: "Assignments", icon: ClipboardList },
        { id: "blog", label: "Blog", icon: FileText },
        { id: "presentation", label: "Final Presentation", icon: MonitorPlay },
        { id: "teamdirectory", label: "Team Directory", icon: Users },
      ]
    : [
        { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
        { id: "assignments", label: "Assignments", icon: ClipboardList },
        { id: "people", label: "People", icon: Users },
        { id: "blogreview", label: "Blog Review", icon: FileText },
        { id: "presentationreview", label: "Presentation Review", icon: MonitorPlay },
        { id: "lifecycle", label: "Internship Lifecycle", icon: ClipboardCheck },
        { id: "feedbackform", label: "Feedback Form", icon: Bell },
        { id: "aisummary", label: "AI Summary", icon: Sparkles },
      ];

  return (
    <div className="idesk-root" style={{ minHeight: "100vh", padding: "20px 16px 60px" }}>
      <GlobalStyle />
      <div style={{ maxWidth: 1020, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 24, flexWrap: "wrap", gap: 10 }}>
          <div>
            <VidhiWordmark />
            <div className="idesk-display" style={{ fontSize: 26, marginTop: 6 }}>Intern Hub</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", fontStyle: "italic", marginTop: 4 }}>Better Laws. Better Governance.</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="idesk-mono" style={{ fontSize: 12.5, color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 5 }}><UserCog size={13} /> {roleLabel}</span>
            <button className="idesk-btn idesk-btn-ghost" style={{ fontSize: 12.5 }} onClick={() => { clearSession(); setMe(null); }}>Logout</button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 4, overflowX: "auto", borderBottom: "1px solid var(--rule)" }} className="idesk-scrollbar">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <div key={t.id} className="idesk-tab" data-active={tab === t.id} onClick={() => setTab(t.id)}>
                <Icon size={14} />
                {t.label}
              </div>
            );
          })}
        </div>

        <div className="idesk-card" style={{ padding: 22, marginTop: 20 }}>
          {tab === "dashboard" && isStaff(me.role) && <DashboardTab interns={interns} tasks={tasks} staff={staff} onOpenProfile={setProfileInternId} role={me.role} />}
          {tab === "dashboard" && me.role === "intern" && (() => {
            const myIntern = interns.find((i) => i.id === me.internId);
            return myIntern ? <InternDashboardTab intern={myIntern} tasks={tasks} staff={staff} /> : <EmptyState text="Your profile could not be found." />;
          })()}
          {tab === "people" && isCoordinator(me.role) && <PeopleTab interns={interns} setInterns={setInterns} persistInterns={persistInterns} staff={staff} setStaff={setStaff} persistStaff={persistStaff} me={me} setMe={setMe} onOpenProfile={setProfileInternId} />}
          {tab === "lifecycle" && isCoordinator(me.role) && <LifecycleChecklist ops={ops} setOps={setOps} persistOps={persistOps} />}
          {tab === "feedbackform" && isStaff(me.role) && <FeedbackFormTab settings={settings} setSettings={setSettings} persistSettings={persistSettings} role={me.role} />}
          {tab === "aisummary" && isCoordinator(me.role) && <AISummaryTab interns={interns} setInterns={setInterns} persistInterns={persistInterns} tasks={tasks} />}
          {tab === "assignments" && <AssignmentsTab interns={interns} tasks={tasks} setTasks={setTasks} persistTasks={persistTasks} role={me.role} me={me} />}
          {tab === "blog" && me.role === "intern" && (() => {
            const myIntern = interns.find((i) => i.id === me.internId);
            return myIntern ? <BlogTab intern={myIntern} interns={interns} setInterns={setInterns} persistInterns={persistInterns} /> : <EmptyState text="Your profile could not be found." />;
          })()}
          {tab === "presentation" && me.role === "intern" && (() => {
            const myIntern = interns.find((i) => i.id === me.internId);
            return myIntern ? <FinalPresentationTab intern={myIntern} interns={interns} setInterns={setInterns} persistInterns={persistInterns} /> : <EmptyState text="Your profile could not be found." />;
          })()}
          {tab === "teamdirectory" && me.role === "intern" && <TeamDirectoryTab staff={staff} />}
          {tab === "blogreview" && isCoordinator(me.role) && <BlogReviewTab interns={interns} setInterns={setInterns} persistInterns={persistInterns} me={me} />}
          {tab === "presentationreview" && isCoordinator(me.role) && <PresentationReviewTab interns={interns} setInterns={setInterns} persistInterns={persistInterns} me={me} />}
        </div>

        <div style={{ textAlign: "center", marginTop: 18 }}>
          <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>Data is shared with everyone who has this app's link</div>
          <div className="idesk-mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 4, display: "flex", justifyContent: "center", gap: 6 }}>© {new Date().getFullYear()} <VidhiWordmark size={10.5} /></div>
        </div>
      </div>

      {profileIntern && <InternProfileModal intern={profileIntern} interns={interns} setInterns={setInterns} persistInterns={persistInterns} tasks={tasks} staff={staff} onClose={() => setProfileInternId(null)} role={me.role} me={me} />}
    </div>
  );
}
