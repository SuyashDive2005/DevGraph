import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Handle, Position, MarkerType,
  useNodesState, useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Layers, FileCode2, Box, Braces, Search, ZoomIn, ZoomOut, Maximize2, RotateCcw, Zap, Link2,
  GitBranch, Code2, Clock, GitCommit, ExternalLink, Crosshair, Network, Sparkles, History,
  ChevronRight, ChevronDown, Info, Database, LoaderCircle, AlertCircle,
} from "lucide-react";
import { fetchDependencyGraph, fetchRepositories } from "../data/graph-data";

/* ---------- Config & helpers ---------- */
const CARD = "rounded-[28px] bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";

const TYPE = {
  module: { label: "Module", Icon: Layers, tint: "bg-indigo-100 text-indigo-600" },
  file: { label: "File", Icon: FileCode2, tint: "bg-teal-100 text-teal-700" },
  class: { label: "Class", Icon: Box, tint: "bg-fuchsia-100 text-fuchsia-600" },
  function: { label: "Function", Icon: Braces, tint: "bg-amber-100 text-amber-700" },
};
const TYPE_ORDER = { module: 0, file: 1, class: 2, function: 3 };
const REL = { imports: "Imports", calls: "Calls", uses: "Uses", extends: "Extends", contains: "Contains" };
const DEFAULT_RELS = ["imports", "calls", "uses", "extends"];

const EVIDENCE = {
  structural: { label: "Structural", Icon: Network, tag: "Structural", metric: "Dependency strength", tint: "bg-indigo-50 text-indigo-700", bar: "from-indigo-400 to-indigo-600" },
  semantic: { label: "Semantic", Icon: Sparkles, tag: "Semantic", metric: "Similarity", tint: "bg-teal-50 text-teal-700", bar: "from-teal-300 to-teal-500" },
  historical: { label: "Historical", Icon: History, tag: "Historical", metric: "Co-change rate", tint: "bg-amber-50 text-amber-700", bar: "from-amber-300 to-amber-500" },
};

const ROLE_LABEL = { focus: "Focus", dependency: "Dependency", dependent: "Dependent", impacted: "Impacted", indirect: "Indirect" };

const COL_W = 310;
const ROW_H = 92;
const C_OUT = "#6366f1";
const C_IN = "#14b8a6";
const C_PRED = "#f43f5e";
const C_IDLE = "#cbd5e1";

const level = (r) =>
  r >= 75 ? { label: "Critical", color: "#f43f5e", cls: "bg-rose-50 text-rose-700" }
    : r >= 55 ? { label: "High", color: "#f59e0b", cls: "bg-amber-50 text-amber-700" }
      : r >= 35 ? { label: "Moderate", color: "#6366f1", cls: "bg-indigo-50 text-indigo-700" }
        : { label: "Low", color: "#10b981", cls: "bg-emerald-50 text-emerald-700" };

const ago = (d) => (d < 1 ? "today" : d === 1 ? "yesterday" : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`);
const dirOf = (p) => p.split("/").slice(0, -1).join("/");
const pct = (v) => Math.round(v * 100);
const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

function adjacency(edges) {
  const out = new Map(), inn = new Map();
  edges.forEach((e) => { push(out, e.source, e.target); push(inn, e.target, e.source); });
  return { out, inn };
}

function bfs(start, adj, maxD) {
  const d = new Map([[start, 0]]);
  let frontier = [start];
  for (let i = 1; i <= maxD; i++) {
    const next = [];
    frontier.forEach((u) => (adj.get(u) || []).forEach((v) => { if (!d.has(v)) { d.set(v, i); next.push(v); } }));
    frontier = next;
  }
  return d;
}

// Fallback when the backend has no prediction for an entity: structural dependents only.
function deriveImpact(src, inn) {
  const seen = new Map([[src, { d: 0, via: null }]]);
  let frontier = [src];
  for (let d = 1; d <= 3; d++) {
    const next = [];
    frontier.forEach((u) => (inn.get(u) || []).forEach((v) => { if (!seen.has(v)) { seen.set(v, { d, via: u }); next.push(v); } }));
    frontier = next;
  }
  const res = [];
  seen.forEach((s, id) => {
    if (id === src) return;
    const path = [id];
    let c = s.via;
    while (c) { path.push(c); c = seen.get(c).via; }
    res.push({
      id,
      risk: Math.round(84 - 18 * (s.d - 1)),
      confidence: +(0.6 - 0.1 * (s.d - 1)).toFixed(2),
      evidence: {
        structural: {
          score: +(1 / s.d).toFixed(2),
          path,
          detail: s.d === 1 ? "Depends directly on this entity." : `Depends on this entity through ${s.d} hops.`,
        },
      },
    });
  });
  return res;
}

function commitsFor(node, data) {
  const ids = new Set([node.id]);
  if (node.parent) ids.add(node.parent);
  if (node.type === "module") data.nodes.filter((n) => n.parent === node.id).forEach((n) => ids.add(n.id));
  return data.commits.filter((c) => c.touches.some((t) => ids.has(t))).sort((a, b) => a.days - b.days);
}

/* ---------- Small UI pieces (shared look with the repository page) ---------- */
const TAG = {
  Structural: "bg-indigo-50 text-indigo-700",
  Semantic: "bg-teal-50 text-teal-700",
  Historical: "bg-amber-50 text-amber-700",
  DevGraph: "bg-fuchsia-50 text-fuchsia-700",
};
function Panel({ tag, title, children }) {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-indigo-950">{title}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${TAG[tag]}`}>{tag} analysis</span>
      </div>
      {children}
    </div>
  );
}

const TONES = ["bg-teal-50", "bg-indigo-50", "bg-fuchsia-50", "bg-amber-50"];
function Stat({ label, value, i }) {
  return (
    <div className={`rounded-2xl p-3.5 ${TONES[i % TONES.length]}`}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums text-indigo-950">{value}</dd>
    </div>
  );
}

function Segmented({ label, options, value, onPick, multi }) {
  return (
    <div className="flex items-center gap-2">
      {label && <span className="hidden text-[11px] text-slate-500 sm:inline">{label}</span>}
      <div className="flex flex-wrap rounded-full bg-indigo-50/80 p-1 text-sm" role="group" aria-label={label}>
        {options.map(([v, l, I]) => {
          const on = multi ? value.includes(v) : value === v;
          return (
            <button
              key={v}
              onClick={() => onPick(v)}
              aria-pressed={on}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition ${on ? "bg-white text-indigo-700 shadow-sm" : "text-slate-400 hover:text-indigo-700"}`}
            >
              {I && <I size={13} />}{l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Graph node ---------- */
function EntityNode({ data }) {
  const { entity: n, role, risk, active, dim, hidden, expanded, onExpand, onCollapse } = data;
  const T = TYPE[n.type];
  const Icon = T.Icon;
  const focus = role === "focus";
  const impacted = role === "impacted";

  const shell = focus
    ? "border border-transparent bg-gradient-to-br from-indigo-500 via-indigo-500 to-fuchsia-500 text-white shadow-[0_16px_36px_-12px_rgba(79,70,229,0.7)]"
    : impacted
      ? "border-2 border-dashed border-rose-300 bg-rose-50/90 shadow-[0_10px_24px_-14px_rgba(244,63,94,0.6)]"
      : `border bg-white/95 shadow-[0_8px_22px_-14px_rgba(79,70,229,0.45)] ${role === "dependency" ? "border-indigo-200" : role === "dependent" ? "border-teal-200" : "border-slate-200"}`;
  const ring = active ? (focus ? "ring-2 ring-fuchsia-300 ring-offset-2" : "ring-2 ring-indigo-400 ring-offset-2") : "";
  const fade = dim ? (impacted ? "opacity-70" : "opacity-40") : "";

  return (
    <div className={`relative w-[220px] rounded-2xl px-3 py-2.5 transition-all duration-200 ${shell} ${ring} ${fade}`}>
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-transparent" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-transparent" />
      <div className="flex items-center gap-2.5">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${focus ? "bg-white/20 text-white" : T.tint}`}>
          <Icon size={16} strokeWidth={1.9} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${focus ? "text-white" : "text-indigo-950"}`} title={n.name}>{n.name}</span>
          <span className={`block truncate text-[11px] ${focus ? "text-white/75" : "text-slate-500"}`}>{T.label} · {ROLE_LABEL[role]}</span>
        </span>
        {impacted && risk != null && (
          <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white" title="Risk score">{risk}</span>
        )}
      </div>
      {(hidden > 0 || expanded) && (
        <button
          onClick={(e) => { e.stopPropagation(); hidden > 0 ? onExpand(n.id) : onCollapse(n.id); }}
          onDoubleClick={(e) => e.stopPropagation()}
          title={hidden > 0 ? `Show ${hidden} more connected ${hidden === 1 ? "entity" : "entities"}` : "Collapse expansion"}
          className="nodrag nopan absolute -bottom-2.5 -right-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold tabular-nums text-indigo-600 shadow-md ring-1 ring-indigo-100 transition hover:bg-indigo-50"
        >
          {hidden > 0 ? `+${hidden}` : "−"}
        </button>
      )}
    </div>
  );
}
const nodeTypes = { entity: memo(EntityNode) };

/* ---------- Detail panel ---------- */
function RiskRing({ value, color }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className="relative h-[88px] w-[88px] shrink-0">
      <svg viewBox="0 0 88 88" className="-rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" stroke="#e0e7ff" strokeWidth="8" />
        <circle cx="44" cy="44" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tabular-nums text-indigo-950">{value}</span>
        <span className="-mt-0.5 text-[10px] text-slate-500">risk</span>
      </div>
    </div>
  );
}

function EntityChip({ node, onClick }) {
  const T = TYPE[node.type];
  return (
    <button onClick={onClick} className="inline-flex max-w-full items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm hover:text-indigo-700">
      <T.Icon size={10} className="shrink-0" /><span className="truncate">{node.name}</span>
    </button>
  );
}

function EvidenceCard({ kind, ev, byId, jump }) {
  const M = EVIDENCE[kind];
  if (!ev) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-dashed border-indigo-100 p-3.5 text-sm text-slate-400">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-50"><M.Icon size={14} /></span>
        <span>No {M.label.toLowerCase()} signal for this pair.</span>
      </div>
    );
  }
  return (
    <div className="rounded-2xl bg-indigo-50/50 p-3.5">
      <div className="flex items-center gap-2.5">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${M.tint}`}><M.Icon size={14} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-indigo-950">{M.label} evidence</p>
          <p className="text-[11px] text-slate-500">{M.metric}</p>
        </div>
        <span className="text-lg font-semibold tabular-nums text-indigo-950">{pct(ev.score)}%</span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white">
        <div className={`h-full rounded-full bg-gradient-to-r ${M.bar}`} style={{ width: `${pct(ev.score)}%` }} />
      </div>
      <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{ev.detail}</p>
      {kind === "historical" && ev.coChanges != null && (
        <p className="mt-1.5 text-xs text-slate-500"><span className="font-semibold tabular-nums text-indigo-950">{ev.coChanges}</span> of {ev.total} commits changed together</p>
      )}
      {kind === "structural" && ev.path?.length > 1 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1">
          {ev.path.map((id, i) => byId[id] && (
            <span key={id} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight size={11} className="shrink-0 text-slate-300" />}
              <EntityChip node={byId[id]} onClick={() => jump(id)} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const LIMIT = 5;
function RelList({ label, items, byId, jump }) {
  const [all, setAll] = useState(false);
  const list = all ? items : items.slice(0, LIMIT);
  return (
    <div className="rounded-2xl bg-indigo-50/50 p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-indigo-950">{label}</span>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500">{items.length}</span>
      </div>
      {items.length === 0 && <p className="px-2 text-xs text-slate-400">None</p>}
      {list.map((it) => {
        const n = byId[it.id];
        if (!n) return null;
        const T = TYPE[n.type];
        return (
          <button key={it.id + it.rel} onClick={() => jump(it.id)} title={n.path} className="flex w-full min-w-0 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${T.tint}`}><T.Icon size={13} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-700">{n.name}</span>
              <span className="block truncate text-[11px] text-slate-400">{dirOf(n.path)}</span>
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">{it.rel}</span>
          </button>
        );
      })}
      {items.length > LIMIT && (
        <button onClick={() => setAll(!all)} className="flex items-center gap-1 px-2 pt-1 text-xs font-medium text-indigo-600 hover:underline">
          {all ? "Show less" : `Show ${items.length - LIMIT} more`}<ChevronDown size={12} className={all ? "rotate-180" : ""} />
        </button>
      )}
    </div>
  );
}

function DetailPanel({ node, data, byId, focusNode, imp, isFocus, jump, refocus, openRepo }) {
  const [tab, setTab] = useState(imp ? "impact" : "connections");
  const T = TYPE[node.type];
  const deps = data.edges.filter((e) => e.source === node.id && e.type !== "contains").map((e) => ({ id: e.target, rel: e.type }));
  const dependents = data.edges.filter((e) => e.target === node.id && e.type !== "contains").map((e) => ({ id: e.source, rel: e.type }));
  const commits = commitsFor(node, data);
  const parent = node.parent ? byId[node.parent] : null;
  const tabs = [...(imp ? [["impact", "Impact"]] : []), ["connections", "Connections"], ["commits", "Commits"]];
  const lv = imp ? level(imp.risk) : null;
  const available = imp ? Object.keys(EVIDENCE).filter((k) => imp.evidence[k]).length : 0;

  return (
    <div className="space-y-5">
      <div className={`p-6 ${CARD}`}>
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 via-indigo-500 to-fuchsia-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.6)]">
            <T.Icon size={22} strokeWidth={1.8} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold tracking-tight text-indigo-950" title={node.name}>{node.name}</h2>
            <p className="mt-0.5 break-all text-xs text-slate-500">{node.path}</p>
            {parent && <p className="mt-0.5 text-xs text-slate-400">Defined in {parent.name}</p>}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">{T.label}</span>
              {isFocus && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">Change source</span>}
              {imp && <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700"><Zap size={11} />Predicted impact</span>}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => openRepo(node)} className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-4 py-2 text-sm font-medium text-white shadow-[0_10px_24px_-10px_rgba(79,70,229,0.7)] transition hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
            <ExternalLink size={14} />View in repository
          </button>
          {!isFocus && (
            <button onClick={() => refocus(node.id)} className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100">
              <Crosshair size={14} />Re-centre graph here
            </button>
          )}
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat i={0} label="Dependencies" value={deps.length} />
          <Stat i={1} label="Dependents" value={dependents.length} />
          <Stat i={2} label="Commits" value={commits.length} />
          <Stat i={3} label="Lines" value={node.lines ? node.lines.toLocaleString() : "—"} />
        </dl>
      </div>

      <div className={`p-5 sm:p-6 ${CARD}`}>
        <div role="tablist" className="mb-6 inline-flex flex-wrap gap-1 rounded-full bg-indigo-50/80 p-1">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === id ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-indigo-700"}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === "impact" && imp && (
          <Panel tag="DevGraph" title="Predicted impact">
            <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-r from-rose-50 via-white to-indigo-50 p-4">
              <RiskRing value={imp.risk} color={lv.color} />
              <div className="min-w-0 flex-1">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${lv.cls}`}>{lv.label} risk</span>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  If <span className="font-medium text-indigo-950">{focusNode.name}</span> changes, this {T.label.toLowerCase()} will likely need updates.
                </p>
                <div className="mt-2.5">
                  <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                    <span>Confidence</span><span className="tabular-nums">{pct(imp.confidence)}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white">
                    <div className="h-full rounded-full bg-gradient-to-r from-teal-300 via-indigo-400 to-fuchsia-400" style={{ width: `${pct(imp.confidence)}%` }} />
                  </div>
                </div>
              </div>
            </div>
            <div className="mb-2 mt-5 flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Why DevGraph thinks so</p>
              <p className="text-[11px] text-slate-400">{available} of 3 signals available</p>
            </div>
            <div className="space-y-2.5">
              {Object.keys(EVIDENCE).map((k) => <EvidenceCard key={k} kind={k} ev={imp.evidence[k]} byId={byId} jump={jump} />)}
            </div>
          </Panel>
        )}

        {tab === "connections" && (
          <Panel tag="Structural" title="Relationships">
            <div className="grid gap-3">
              <RelList label="Dependencies" items={deps} byId={byId} jump={jump} />
              <RelList label="Dependents" items={dependents} byId={byId} jump={jump} />
            </div>
          </Panel>
        )}

        {tab === "commits" && (
          <Panel tag="Historical" title="Related commits">
            {commits.length === 0 ? <p className="text-sm text-slate-400">No commits recorded for this entity.</p> : (
              <ul className="space-y-2">
                {commits.map((c) => (
                  <li key={c.sha} className="flex items-start gap-3 rounded-2xl bg-indigo-50/50 p-3.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-amber-500 shadow-sm"><GitCommit size={14} /></span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-indigo-950">{c.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{c.sha} · {c.by} · {ago(c.days)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}

/* ---------- Legend ---------- */
function Legend() {
  const [open, setOpen] = useState(true);
  const Row = ({ swatch, label }) => (
    <li className="flex items-center gap-2 text-[11px] text-slate-600">{swatch}<span>{label}</span></li>
  );
  const line = (color, dashed) => (
    <span className="inline-block w-6 border-t-2" style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }} />
  );
  return (
    <div className="absolute bottom-4 left-4 z-10 max-w-[230px] rounded-2xl bg-white/85 p-3 shadow-[0_10px_30px_-14px_rgba(79,70,229,0.4)] backdrop-blur-md">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-6 text-xs font-semibold text-indigo-950">
        Legend <ChevronDown size={13} className={`text-slate-400 transition-transform ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && (
        <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-3">
          <ul className="space-y-1.5">
            {Object.entries(TYPE).map(([k, T]) => (
              <Row key={k} label={T.label} swatch={<span className={`flex h-5 w-5 items-center justify-center rounded-md ${T.tint}`}><T.Icon size={11} /></span>} />
            ))}
          </ul>
          <ul className="space-y-1.5">
            <Row label="Selected focus" swatch={<span className="h-4 w-5 rounded-md bg-gradient-to-br from-indigo-500 to-fuchsia-500" />} />
            <Row label="Dependency" swatch={<span className="h-4 w-5 rounded-md border border-indigo-300 bg-white" />} />
            <Row label="Dependent" swatch={<span className="h-4 w-5 rounded-md border border-teal-300 bg-white" />} />
            <Row label="Predicted impact" swatch={<span className="h-4 w-5 rounded-md border-2 border-dashed border-rose-300 bg-rose-50" />} />
          </ul>
          <ul className="col-span-2 space-y-1.5 border-t border-indigo-50 pt-2.5">
            <Row label="Depends on (outgoing)" swatch={line(C_OUT)} />
            <Row label="Depended on by (incoming)" swatch={line(C_IN)} />
            <Row label="Impact path / prediction" swatch={line(C_PRED, true)} />
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------- Page ---------- */
function GraphInner({ data, onOpenRepository, repositories, selectedRepoId, onSelectRepository }) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const byId = useMemo(() => Object.fromEntries(data.nodes.map((n) => [n.id, n])), [data]);
  const structInn = useMemo(() => adjacency(data.edges.filter((e) => e.type !== "contains")).inn, [data]);

  const [focus, setFocus] = useState(data.defaultFocus);
  const [active, setActive] = useState(data.defaultFocus);
  const [depth, setDepth] = useState(1);
  const [expanded, setExpanded] = useState([]);
  const [types, setTypes] = useState(Object.keys(TYPE));
  const [rels, setRels] = useState(DEFAULT_RELS);
  const [impactMode, setImpactMode] = useState(true);
  const [q, setQ] = useState("");

  const toggle = (arr, set) => (v) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  /* --- which entities are visible, and where --- */
  const model = useMemo(() => {
    const tOk = (id) => id === focus || types.includes(byId[id]?.type);
    const edges = data.edges.filter((e) => rels.includes(e.type) && tOk(e.source) && tOk(e.target));
    const { out, inn } = adjacency(edges);

    const col = new Map();
    bfs(focus, out, depth).forEach((d, id) => col.set(id, d));
    bfs(focus, inn, depth).forEach((d, id) => { if (!col.has(id) || d < Math.abs(col.get(id))) col.set(id, -d); });
    expanded.forEach((ex) => {
      if (!col.has(ex)) return;
      (out.get(ex) || []).forEach((v) => { if (!col.has(v)) col.set(v, col.get(ex) + 1); });
      (inn.get(ex) || []).forEach((v) => { if (!col.has(v)) col.set(v, col.get(ex) - 1); });
    });

    const imp = new Map();
    if (impactMode) (data.impact[focus] || deriveImpact(focus, structInn)).forEach((i) => { if (byId[i.id] && tOk(i.id)) imp.set(i.id, i); });
    const extras = [];
    imp.forEach((_, id) => { if (!col.has(id)) { col.set(id, -1); extras.push(id); } });

    const visibleEdges = edges.filter((e) => col.has(e.source) && col.has(e.target));
    const hidden = {};
    col.forEach((_, id) => {
      const nb = new Set([...(out.get(id) || []), ...(inn.get(id) || [])]);
      hidden[id] = [...nb].filter((x) => !col.has(x)).length;
    });

    const columns = new Map();
    col.forEach((c, id) => push(columns, c, id));
    const pos = {};
    columns.forEach((ids, c) => {
      ids.sort((a, b) =>
        (imp.has(b) - imp.has(a)) || ((imp.get(b)?.risk || 0) - (imp.get(a)?.risk || 0)) ||
        (TYPE_ORDER[byId[a].type] - TYPE_ORDER[byId[b].type]) || byId[a].name.localeCompare(byId[b].name));
      if (c === 0) {
        pos[focus] = { x: 0, y: 0 };
        ids.filter((i) => i !== focus).forEach((id, i) => { pos[id] = { x: 0, y: (i + 1) * ROW_H }; });
      } else {
        const off = (-(ids.length - 1) * ROW_H) / 2;
        ids.forEach((id, i) => { pos[id] = { x: c * COL_W, y: off + i * ROW_H }; });
      }
    });

    return {
      col, imp, extras, edges: visibleEdges, hidden, pos, out, inn,
      layoutKey: [focus, depth, expanded.join(), types.join(), rels.join(), impactMode].join("|"),
    };
  }, [data, byId, structInn, focus, depth, expanded, types, rels, impactMode]);

  /* --- highlighting relative to the inspected node --- */
  const activeImp = impactMode && active !== focus ? model.imp.get(active) : undefined;
  const { nb, pathPairs } = useMemo(() => {
    const s = new Set([active]);
    model.edges.forEach((e) => { if (e.source === active) s.add(e.target); if (e.target === active) s.add(e.source); });
    const pairs = new Set();
    const path = activeImp?.evidence?.structural?.path || [];
    path.forEach((id, i) => { s.add(id); if (i < path.length - 1) pairs.add(`${id}>${path[i + 1]}`); });
    if (activeImp) { s.add(focus); model.extras.includes(active) && s.add(focus); }
    return { nb: s, pathPairs: pairs };
  }, [model, active, activeImp, focus]);

  const onExpand = useCallback((id) => setExpanded((x) => (x.includes(id) ? x : [...x, id])), []);
  const onCollapse = useCallback((id) => setExpanded((x) => x.filter((i) => i !== id)), []);

  const baseNodes = useMemo(() => [...model.col.keys()].map((id) => {
    const role = id === focus ? "focus"
      : model.imp.has(id) ? "impacted"
        : (model.out.get(focus) || []).includes(id) ? "dependency"
          : (model.inn.get(focus) || []).includes(id) ? "dependent" : "indirect";
    return {
      id, type: "entity", position: model.pos[id],
      data: { entity: byId[id], role, risk: model.imp.get(id)?.risk, active: id === active, dim: !nb.has(id), hidden: model.hidden[id] || 0, expanded: expanded.includes(id), onExpand, onCollapse },
    };
  }), [model, byId, focus, active, nb, expanded, onExpand, onCollapse]);

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const posRef = useRef({});
  const keyRef = useRef(null);
  useEffect(() => {
    if (keyRef.current !== model.layoutKey) {
      posRef.current = {};
      keyRef.current = model.layoutKey;
      setNodes(baseNodes);
      setTimeout(() => fitView({ padding: 0.18, duration: 450, maxZoom: 1.1 }), 90);
      return;
    }
    setNodes(baseNodes.map((n) => (posRef.current[n.id] ? { ...n, position: posRef.current[n.id] } : n)));
  }, [baseNodes, model.layoutKey, setNodes, fitView]);

  const edges = useMemo(() => {
    const arrow = (color) => ({ type: MarkerType.ArrowClosed, color, width: 16, height: 16 });
    const label = { labelBgStyle: { fill: "#fff", fillOpacity: 0.92 }, labelBgPadding: [6, 3], labelBgBorderRadius: 8 };
    const list = model.edges.map((e) => {
      const onPath = pathPairs.has(`${e.source}>${e.target}`);
      const out = e.source === active, inc = e.target === active;
      const toFocus = model.imp.has(e.source) && e.target === focus;
      const hot = onPath || out || inc;
      const color = onPath ? C_PRED : out ? C_OUT : inc ? C_IN : toFocus ? C_PRED : C_IDLE;
      return {
        id: e.id, source: e.source, target: e.target, animated: hot, zIndex: hot ? 10 : 0,
        label: hot ? e.type : undefined,
        style: { stroke: color, strokeWidth: hot ? 2.3 : toFocus ? 1.8 : 1.4, opacity: hot ? 1 : toFocus ? 0.8 : 0.5 },
        markerEnd: arrow(color),
        labelStyle: { fontSize: 10, fontWeight: 600, fill: color },
        ...label,
      };
    });
    model.extras.forEach((id) => {
      const hot = id === active;
      list.push({
        id: `pred:${id}`, source: id, target: focus, zIndex: hot ? 10 : 0,
        label: hot ? `predicted · ${model.imp.get(id).risk}` : undefined,
        style: { stroke: C_PRED, strokeWidth: hot ? 2.3 : 1.5, strokeDasharray: "6 5", opacity: hot ? 1 : 0.55 },
        markerEnd: arrow(C_PRED),
        labelStyle: { fontSize: 10, fontWeight: 600, fill: C_PRED },
        ...label,
      });
    });
    return list;
  }, [model, active, focus, pathPairs]);

  /* --- actions --- */
  const refocus = useCallback((id) => { setFocus(id); setActive(id); setExpanded([]); }, []);
  const reset = () => {
    refocus(data.defaultFocus);
    setDepth(1); setTypes(Object.keys(TYPE)); setRels(DEFAULT_RELS); setImpactMode(true); setQ("");
    setTimeout(() => fitView({ padding: 0.18, duration: 450, maxZoom: 1.1 }), 90);
  };
  const jump = useCallback((id) => { if (model.col.has(id)) setActive(id); else refocus(id); }, [model.col, refocus]);
  const openRepo = (node) => (onOpenRepository ? onOpenRepository(node.path, node) : window.location.assign(`/repositories?select=${encodeURIComponent(node.path)}`));

  const ql = q.trim().toLowerCase();
  const results = ql ? data.nodes.filter((n) => n.name.toLowerCase().includes(ql) || n.path.toLowerCase().includes(ql)).slice(0, 6) : [];

  const node = byId[active] || byId[focus];
  const chip = "inline-flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1 text-xs text-slate-600 shadow-sm";
  const ctrl = "flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight text-indigo-950">Dependency graph</h1>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${data.source === "mock" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
            <Database size={13} />{data.source === "mock" ? "Sample data" : "Live from Neo4j"}
          </span>
          <RepositoryPicker
            repositories={repositories}
            selectedRepoId={selectedRepoId}
            onSelectRepository={onSelectRepository}
          />
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-500"><Link2 size={14} />{data.repo.url}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={chip}><GitBranch size={13} className="text-teal-500" />{data.repo.branch}</span>
          <span className={chip}><Code2 size={13} className="text-indigo-500" />{data.repo.language}</span>
          <span className={chip}><Clock size={13} className="text-fuchsia-500" />Last analysed {data.repo.analyzedAt}</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className={`space-y-3 p-3 ${CARD}`}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files, classes, functions and modules"
              className="w-full rounded-full bg-indigo-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
            {ql && (
              <ul className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl bg-white p-1.5 shadow-[0_16px_40px_-12px_rgba(79,70,229,0.35)]">
                {results.length === 0 && <li className="px-3 py-3 text-sm text-slate-400">Nothing matches “{q}”.</li>}
                {results.map((n) => {
                  const T = TYPE[n.type];
                  return (
                    <li key={n.id}>
                      <button onClick={() => { refocus(n.id); setQ(""); }} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-indigo-50/70">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${T.tint}`}><T.Icon size={14} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-indigo-950">{n.name}</span>
                          <span className="block truncate text-xs text-slate-400">{n.path}</span>
                        </span>
                        <span className="text-[11px] text-slate-400">{T.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <Segmented label="Depth" value={depth} onPick={setDepth} options={[[1, "1 hop"], [2, "2 hops"], [3, "3 hops"]]} />
          <button
            onClick={() => setImpactMode(!impactMode)} aria-pressed={impactMode}
            className={`flex items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-medium transition ${impactMode ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200" : "bg-indigo-50/80 text-slate-500 hover:text-indigo-700"}`}
          >
            <Zap size={14} />Impact prediction
          </button>
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
            <Segmented label="Entities" multi value={types} onPick={toggle(types, setTypes)} options={Object.entries(TYPE).map(([k, T]) => [k, T.label, T.Icon])} />
            <Segmented label="Relationships" multi value={rels} onPick={toggle(rels, setRels)} options={Object.entries(REL).map(([k, l]) => [k, l])} />
          </div>
          <p className="whitespace-nowrap px-1 text-xs text-slate-500">{model.col.size} of {data.nodes.length} entities shown · {model.edges.length + model.extras.length} links</p>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
        {/* Graph canvas */}
        <section className={`relative h-[62vh] min-h-[480px] overflow-hidden lg:sticky lg:top-0 lg:h-[calc(100vh-4rem)] lg:min-h-[600px] ${CARD}`} aria-label="Dependency graph">
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
            onNodeClick={(_, n) => setActive(n.id)}
            onNodeDoubleClick={(_, n) => refocus(n.id)}
            onNodeDragStop={(_, n) => { posRef.current[n.id] = n.position; }}
            nodesConnectable={false} elementsSelectable={false} minZoom={0.2} maxZoom={2}
            className="!bg-transparent"
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="#c7d2fe" />
          </ReactFlow>

          <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1.5 text-[11px] text-slate-500 shadow-sm backdrop-blur-md">
            <Info size={12} className="text-indigo-400" />Click to inspect · double-click to re-centre · +N to expand
          </div>

          <div className="absolute right-4 top-4 z-10 flex flex-col gap-0.5 rounded-full bg-white/85 p-1 shadow-[0_10px_30px_-14px_rgba(79,70,229,0.4)] backdrop-blur-md" role="group" aria-label="Graph controls">
            <button className={ctrl} onClick={() => zoomIn({ duration: 200 })} aria-label="Zoom in" title="Zoom in"><ZoomIn size={16} /></button>
            <button className={ctrl} onClick={() => zoomOut({ duration: 200 })} aria-label="Zoom out" title="Zoom out"><ZoomOut size={16} /></button>
            <button className={ctrl} onClick={() => fitView({ padding: 0.18, duration: 400, maxZoom: 1.1 })} aria-label="Fit to screen" title="Fit to screen"><Maximize2 size={15} /></button>
            <button className={ctrl} onClick={reset} aria-label="Reset graph" title="Reset graph"><RotateCcw size={15} /></button>
          </div>

          <Legend />
        </section>

        <DetailPanel
          key={node.id + (activeImp ? "i" : "")}
          node={node} data={data} byId={byId} focusNode={byId[focus]} imp={activeImp}
          isFocus={node.id === focus} jump={jump} refocus={refocus} openRepo={openRepo}
        />
      </div>
    </div>
  );
}

function RepositoryPicker({ repositories, selectedRepoId, onSelectRepository }) {
  if (repositories.length === 0) return null;
  return (
    <>
      <label className="sr-only" htmlFor="dependency-repository">Repository</label>
      <select
        id="dependency-repository"
        value={selectedRepoId}
        onChange={(event) => onSelectRepository(event.target.value)}
        className="max-w-64 rounded-full border border-white bg-white/85 px-3.5 py-2 text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
      >
        {repositories.map((repository) => (
          <option key={repository.id} value={repository.id}>{repository.name}</option>
        ))}
      </select>
    </>
  );
}

function GraphState({ loading, error, empty, repositories, selectedRepoId, onSelectRepository, onRetry }) {
  const message = error || (empty ? "No indexed repositories yet" : "Connecting to DevGraph API");
  return (
    <div className={`grid min-h-[50vh] place-items-center p-8 text-center ${CARD}`}>
      <div>
        {loading
          ? <LoaderCircle className="mx-auto mb-3 animate-spin text-indigo-500" size={28} />
          : <AlertCircle className="mx-auto mb-3 text-amber-600" size={28} />}
        <p className="text-sm font-medium text-slate-700">{message}</p>
        {error && <p className="mt-2 text-xs text-slate-500">Check that the backend API and Neo4j are running.</p>}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <RepositoryPicker
            repositories={repositories}
            selectedRepoId={selectedRepoId}
            onSelectRepository={onSelectRepository}
          />
          {error && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-full bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DependencyGraphPage({ data, onOpenRepository }) {
  const [repositories, setRepositories] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState(data?.repo?.id || "");
  const [remoteData, setRemoteData] = useState(null);
  const [loadingRepos, setLoadingRepos] = useState(!data);
  const [error, setError] = useState("");
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (data) return undefined;
    const controller = new AbortController();
    fetchRepositories(controller.signal)
      .then((items) => {
        setRepositories(items);
        setSelectedRepoId((current) => items.some((repository) => repository.id === current)
          ? current
          : (items[0]?.id || ""));
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setError(cause.message || "Could not load repositories");
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingRepos(false); });
    return () => controller.abort();
  }, [data, retryToken]);

  useEffect(() => {
    if (data || !selectedRepoId) return undefined;
    const controller = new AbortController();
    fetchDependencyGraph(selectedRepoId, controller.signal)
      .then(setRemoteData)
      .catch((cause) => {
        if (cause.name !== "AbortError") setError(cause.message || "Could not load repository graph");
      });
    return () => controller.abort();
  }, [data, retryToken, selectedRepoId]);

  const graph = data || (remoteData?.repo?.id === selectedRepoId ? remoteData : null);
  if (!graph) {
    const empty = !loadingRepos && repositories.length === 0 && !error;
    const loadingGraph = Boolean(selectedRepoId) && !error;
    return (
      <GraphState
        loading={loadingRepos || loadingGraph}
        error={error}
        empty={empty}
        repositories={repositories}
        selectedRepoId={selectedRepoId}
        onSelectRepository={(repoId) => { setError(""); setSelectedRepoId(repoId); }}
        onRetry={() => { setError(""); setRetryToken((current) => current + 1); }}
      />
    );
  }

  return (
    <ReactFlowProvider>
      <GraphInner
        key={graph.repo.id}
        data={graph}
        onOpenRepository={onOpenRepository}
        repositories={data ? [] : repositories}
        selectedRepoId={selectedRepoId}
        onSelectRepository={(repoId) => { setError(""); setSelectedRepoId(repoId); }}
      />
    </ReactFlowProvider>
  );
}