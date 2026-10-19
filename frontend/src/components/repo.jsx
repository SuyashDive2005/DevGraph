import { useCallback, useMemo, useState } from "react";
import {
  Folder, FileCode2, FileText, ChevronRight, Search, Link2, GitBranch, Code2, Clock,
  CheckCircle2, Loader2, XCircle, Zap, FileWarning, Flame, BookCheck, ShieldCheck, Package, ArrowDownUp, Home,
} from "lucide-react";
import { repositoriesMock } from "../data/repo-data";

/* ---------- Config & helpers ---------- */
const CARD = "rounded-[28px] bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";

const IND = {
  impact: { label: "High Impact", Icon: Zap, cls: "bg-rose-50 text-rose-700", icon: "text-rose-500", why: "Many components depend on this, so changes ripple widely." },
  drift: { label: "Documentation Drift", Icon: FileWarning, cls: "bg-amber-50 text-amber-700", icon: "text-amber-500", why: "Documentation no longer matches the current implementation." },
  frequent: { label: "Frequently Changed", Icon: Flame, cls: "bg-sky-50 text-sky-700", icon: "text-sky-500", why: "Modified far more often than the rest of the repository." },
  documented: { label: "Well Documented", Icon: BookCheck, cls: "bg-emerald-50 text-emerald-700", icon: "text-emerald-500", why: "Most public symbols are covered by docs and docstrings." },
  stable: { label: "Stable", Icon: ShieldCheck, cls: "bg-slate-100 text-slate-600", icon: "text-slate-400", why: "Rarely changes and has seen few recent edits." },
};
const FILE_TYPE = { py: "Python", js: "JavaScript", jsx: "React (JSX)", json: "JSON", md: "Markdown", txt: "Text", yml: "YAML" };
const CODE = ["py", "js", "jsx"];
const ext = (n) => n.split(".").pop();
const isCode = (n) => CODE.includes(ext(n));
const ago = (d) => (d < 1 ? "today" : d === 1 ? "yesterday" : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`);
const freq = (m) => (m >= 40 ? "High" : m >= 15 ? "Moderate" : "Low");
const uniq = (a) => [...new Set(a)];
const parentOf = (p) => p.split("/").slice(0, -1).join("/");

function buildIndex(tree, edges) {
  const byPath = {}, stats = {}, files = {}, deg = {};
  edges.forEach(([a, b]) => { deg[a] = (deg[a] || 0) + 1; deg[b] = (deg[b] || 0) + 1; });
  const walk = (n) => {
    byPath[n.path] = n;
    if (n.type === "file") {
      stats[n.path] = { files: 1, folders: 0, classes: n.classes, functions: n.functions, lines: n.lines, mods: n.mods, deg: deg[n.path] || 0 };
      files[n.path] = [n.path];
      return;
    }
    const s = { files: 0, folders: 0, classes: 0, functions: 0, lines: 0, mods: 0, deg: 0 };
    files[n.path] = [];
    n.children.forEach((c) => {
      walk(c);
      Object.keys(s).forEach((k) => { s[k] += stats[c.path][k]; });
      if (c.type === "folder") s.folders += 1;
      files[n.path].push(...files[c.path]);
    });
    stats[n.path] = s;
  };
  walk(tree);
  return { byPath, stats, files };
}

// Relationships crossing the boundary of a set of files (one file or a whole folder).
function relate(paths, edges) {
  const S = new Set(paths);
  const out = (k) => uniq(edges.filter((e) => S.has(e[0]) && !S.has(e[1]) && (!k || e[2] === k)).map((e) => e[1]));
  const inc = (k) => uniq(edges.filter((e) => S.has(e[1]) && !S.has(e[0]) && (!k || e[2] === k)).map((e) => e[0]));
  return { imports: out("imports"), calls: out("calls"), calledBy: inc("calls"), uses: out("uses"), usedBy: inc(), deps: out() };
}

/* ---------- Small UI pieces ---------- */
const STATUS = {
  complete: ["Analysis complete", "bg-emerald-50 text-emerald-700", CheckCircle2],
  running: ["Analysing", "bg-indigo-50 text-indigo-700", Loader2],
  failed: ["Analysis failed", "bg-rose-50 text-rose-700", XCircle],
};
function StatusBadge({ status }) {
  const [label, cls, Icon] = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${cls}`}>
      <Icon size={13} className={status === "running" ? "animate-spin" : ""} />{label}
    </span>
  );
}

function IndicatorBadge({ k }) {
  const { label, Icon, cls } = IND[k];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cls}`}>
      <Icon size={11} />{label}
    </span>
  );
}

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

function PathLink({ path, jump }) {
  const i = path.lastIndexOf("/");
  const name = path.slice(i + 1);
  const dir = i >= 0 ? path.slice(0, i) : "";
  return (
    <button
      onClick={() => jump(path)}
      title={path}
      className="flex w-full min-w-0 items-baseline gap-2 rounded-lg px-2 py-1 text-left text-sm transition-colors hover:bg-white"
    >
      <span className="max-w-[60%] shrink-0 truncate font-medium text-slate-700">{name}</span>
      {dir && <span className="min-w-0 truncate text-xs text-slate-400">{dir}</span>}
    </button>
  );
}

const LIMIT = 4;
function RelGroup({ label, items, external = [], jump }) {
  const [all, setAll] = useState(false);
  const n = items.length + external.length;
  const list = all ? items : items.slice(0, LIMIT);
  return (
    <div className="min-w-0 rounded-2xl bg-indigo-50/50 p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-indigo-950">{label}</span>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500">{n}</span>
      </div>
      {n === 0 && <p className="px-2 text-xs text-slate-400">None</p>}
      {list.map((p) => <PathLink key={p} path={p} jump={jump} />)}
      {items.length > LIMIT && (
        <button onClick={() => setAll(!all)} className="px-2 pt-1 text-xs font-medium text-indigo-600 hover:underline">
          {all ? "Show less" : `Show ${items.length - LIMIT} more`}
        </button>
      )}
      {external.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5 px-1">
          {external.map((e) => (
            <span key={e} className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-600">
              <Package size={10} />{e}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Header & toolbar ---------- */
function RepoHeader({ repo }) {
  const chip = "inline-flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1 text-xs text-slate-600 shadow-sm";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-indigo-950">{repo.name}</h1>
        <StatusBadge status={repo.status} />
      </div>
      <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-500"><Link2 size={14} />{repo.url}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className={chip}><GitBranch size={13} className="text-teal-500" />{repo.branch}</span>
        <span className={chip}><Code2 size={13} className="text-indigo-500" />{repo.language}</span>
        <span className={chip}><Clock size={13} className="text-fuchsia-500" />Last analysed {repo.analyzedAt}</span>
      </div>
    </div>
  );
}

function Toolbar({ q, setQ, filter, setFilter, sort, setSort, total, shown }) {
  return (
    <div className={`flex flex-col gap-3 p-3 md:flex-row md:items-center ${CARD}`}>
      <div className="relative flex-1">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search files and folders"
          className="w-full rounded-full bg-indigo-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300"
        />
      </div>
      <div className="flex rounded-full bg-indigo-50/80 p-1 text-sm" role="group" aria-label="Filter">
        {[["all", "All"], ["files", "Files"], ["folders", "Folders"]].map(([v, l]) => (
          <button
            key={v}
            onClick={() => setFilter(v)}
            aria-pressed={filter === v}
            className={`rounded-full px-3.5 py-1.5 font-medium transition ${filter === v ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-indigo-700"}`}
          >
            {l}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 rounded-full bg-indigo-50/80 px-3 text-sm text-slate-500">
        <ArrowDownUp size={15} className="text-slate-400" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="bg-transparent py-2.5 pr-2 text-sm text-slate-700 focus:outline-none">
          <option value="name">Name</option>
          <option value="lines">Lines of code</option>
          <option value="changes">Most changed</option>
          <option value="connected">Most connected</option>
        </select>
      </label>
      <p className="whitespace-nowrap px-1 text-xs text-slate-500">
        {q ? <>{shown} matches · </> : null}{total.files} files · {total.folders} folders
      </p>
    </div>
  );
}

/* ---------- Explorer (drill-down tiles) ---------- */
function Tile({ node, selected, onPick, flags, meta }) {
  const folder = node.type === "folder";
  const Icon = folder ? Folder : isCode(node.name) ? FileCode2 : FileText;
  const tint = folder ? "bg-indigo-100 text-indigo-600" : isCode(node.name) ? "bg-teal-100 text-teal-700" : "bg-fuchsia-100 text-fuchsia-600";
  return (
    <button
      onClick={() => onPick(node)}
      aria-pressed={selected}
      className={`group flex min-w-0 items-center gap-3 rounded-2xl p-3 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
        selected ? "bg-white shadow-[0_10px_28px_-12px_rgba(79,70,229,0.5)] ring-2 ring-indigo-300" : "bg-white/60 hover:bg-white hover:shadow-md"
      }`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon size={18} strokeWidth={1.8} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-indigo-950">{node.name}</span>
        <span className="block truncate text-xs text-slate-500">{meta}</span>
        {flags.length > 0 && (
          <span className="mt-1 flex items-center gap-1.5">
            {flags.map((k) => {
              const { Icon: I, icon, label } = IND[k];
              return <span key={k} title={label}><I size={12} className={icon} /></span>;
            })}
          </span>
        )}
      </span>
      {folder && <ChevronRight size={15} className="shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-400" />}
    </button>
  );
}

function Crumbs({ cwd, rootName, go, searching }) {
  if (searching) return <span className="text-sm font-medium text-indigo-950">Search results</span>;
  const parts = cwd ? cwd.split("/") : [];
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      <button onClick={() => go("")} className="flex items-center gap-1 rounded-full px-2 py-0.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700">
        <Home size={13} />{rootName}
      </button>
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-1">
          <ChevronRight size={13} className="text-slate-300" />
          <button
            onClick={() => go(parts.slice(0, i + 1).join("/"))}
            className={`rounded-full px-2 py-0.5 hover:bg-indigo-50 hover:text-indigo-700 ${i === parts.length - 1 ? "font-medium text-indigo-950" : "text-slate-500"}`}
          >
            {p}
          </button>
        </span>
      ))}
    </nav>
  );
}

/* ---------- Detail panel ---------- */
const TONES = ["bg-teal-50", "bg-indigo-50", "bg-fuchsia-50", "bg-amber-50", "bg-sky-50"];
function Stat({ label, value, i }) {
  return (
    <div className={`rounded-2xl p-3.5 ${TONES[i % TONES.length]}`}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums text-indigo-950">{value}</dd>
    </div>
  );
}
const Field = ({ label, children }) => (
  <div className="rounded-2xl bg-indigo-50/50 p-3.5">
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="mt-0.5 truncate text-sm font-semibold text-indigo-950">{children}</dd>
  </div>
);

const TABS = [["purpose", "Purpose"], ["connections", "Connections"], ["history", "History"], ["indicators", "Indicators"]];

function Detail({ node, idx, data, jump, flagsOf, rootName }) {
  const [tab, setTab] = useState("purpose");
  const folder = node.type === "folder";
  const paths = idx.files[node.path];
  const files = paths.map((p) => idx.byPath[p]);
  const s = idx.stats[node.path];
  const r = relate(paths, data.edges);
  const external = uniq(files.flatMap((f) => f.deps || []));
  const depCount = r.deps.length + external.length;
  const sem = data.semantic[node.path];
  const code = folder || isCode(node.name);
  const num = (v) => (code ? v : "—");

  const hist = paths.map((p) => data.history[p]).filter(Boolean);
  const contrib = Object.entries(hist.flatMap((h) => h.contributors).reduce((a, [n, c]) => ({ ...a, [n]: (a[n] || 0) + c }), {})).sort((a, b) => b[1] - a[1]);
  const recent = hist.map((h) => h.recent).sort((a, b) => a.days - b.days)[0];
  const lastDays = files.length ? Math.min(...files.map((f) => f.days)) : 0;
  const hotspot = [...files].sort((a, b) => b.mods - a.mods)[0] || null;
  const important = [...files].sort((a, b) => idx.stats[b.path].deg - idx.stats[a.path].deg).slice(0, 4);
  const flags = flagsOf(node);
  const crumbs = [rootName, ...node.path.split("/").filter(Boolean)];
  const Icon = folder ? Folder : isCode(node.name) ? FileCode2 : FileText;

  return (
    <div className="space-y-5">
      {/* Summary */}
      <div className={`p-6 ${CARD}`}>
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 via-indigo-500 to-fuchsia-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.6)]">
            <Icon size={22} strokeWidth={1.8} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold tracking-tight text-indigo-950">{node.path ? node.name : rootName}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-slate-500">
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight size={11} className="text-slate-300" />}{c}
                </span>
              ))}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                {folder ? "Folder" : FILE_TYPE[ext(node.name)] || "File"}
              </span>
              {flags.map((k) => <IndicatorBadge key={k} k={k} />)}
            </div>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {folder ? (<>
            <Stat i={0} label="Files" value={s.files} />
            <Stat i={1} label="Classes" value={s.classes} />
            <Stat i={2} label="Functions" value={s.functions} />
            <Stat i={3} label="Dependencies" value={depCount} />
            <Stat i={4} label="Lines" value={s.lines.toLocaleString()} />
          </>) : (<>
            <Stat i={0} label="Lines" value={s.lines} />
            <Stat i={1} label="Classes" value={num(s.classes)} />
            <Stat i={2} label="Functions" value={num(s.functions)} />
            <Stat i={3} label="Dependencies" value={depCount} />
            <Stat i={4} label="Used by" value={r.usedBy.length} />
          </>)}
        </dl>

        {folder && important.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-xs font-medium text-slate-500">Most connected components</p>
            <ul className="space-y-0.5 rounded-2xl bg-indigo-50/50 p-2">
              {important.map((f) => (
                <li key={f.path} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1"><PathLink path={f.path} jump={jump} /></div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] tabular-nums text-slate-500">{idx.stats[f.path].deg} links</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Tabbed analysis */}
      <div className={`p-5 sm:p-6 ${CARD}`}>
        <div role="tablist" className="mb-6 inline-flex flex-wrap gap-1 rounded-full bg-indigo-50/80 p-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${
                tab === id ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-indigo-700"
              }`}
            >
              {label}
              {id === "indicators" && flags.length > 0 && (
                <span className="rounded-full bg-fuchsia-100 px-1.5 text-[10px] font-semibold text-fuchsia-700">{flags.length}</span>
              )}
            </button>
          ))}
        </div>

        {tab === "purpose" && (
          <Panel tag="Semantic" title="Purpose & meaning">
            {sem ? (
              <div className="space-y-5">
                <div>
                  <p className="text-base font-medium text-indigo-950">{sem.purpose}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{sem.does}</p>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-500">Responsibilities</p>
                  <ul className="space-y-1.5">
                    {sem.responsibilities.map((x) => (
                      <li key={x} className="flex items-start gap-2.5 text-sm text-slate-700">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-br from-teal-400 to-fuchsia-500" />{x}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-slate-500">Business / semantic concepts</p>
                  <div className="flex flex-wrap gap-1.5">
                    {sem.concepts.map((c) => <span key={c} className="rounded-full bg-teal-50 px-3 py-1 text-xs text-teal-700">{c}</span>)}
                  </div>
                </div>
              </div>
            ) : <p className="text-sm text-slate-400">No semantic summary is available for this item in the mock data.</p>}
          </Panel>
        )}

        {tab === "connections" && (
          <Panel tag="Structural" title="Relationships">
            <div className="grid gap-3 sm:grid-cols-2">
              <RelGroup label="Imports" items={r.imports} jump={jump} />
              <RelGroup label="Calls" items={r.calls} jump={jump} />
              <RelGroup label="Called by" items={r.calledBy} jump={jump} />
              <RelGroup label="Uses" items={r.uses} jump={jump} />
              <RelGroup label="Used by" items={r.usedBy} jump={jump} />
              <RelGroup label="Dependencies" items={r.deps} external={external} jump={jump} />
            </div>
          </Panel>
        )}

        {tab === "history" && (
          <Panel tag="Historical" title="Change history">
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Field label="Modifications">{s.mods}</Field>
              <Field label="Last modified">{ago(lastDays)}</Field>
              <Field label="Change frequency">{freq(folder ? hotspot?.mods ?? 0 : node.mods)}</Field>
              {folder
                ? <Field label="Hotspot">{hotspot ? <button onClick={() => jump(hotspot.path)} className="max-w-full truncate text-indigo-600 hover:underline">{hotspot.name}</button> : "—"}</Field>
                : <Field label="Contributors">{contrib.length || "—"}</Field>}
            </dl>
            {contrib.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {contrib.map(([n, c]) => (
                  <span key={n} className="inline-flex items-center gap-1.5 rounded-full bg-white py-0.5 pl-0.5 pr-3 text-xs text-slate-600 shadow-sm">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-teal-300 to-indigo-400 text-[10px] font-semibold uppercase text-white">{n[0]}</span>
                    {n} · {c}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-4 rounded-2xl bg-gradient-to-r from-teal-50 via-indigo-50 to-fuchsia-50 px-4 py-3.5">
              <p className="text-xs font-medium text-slate-500">Recent important change</p>
              {recent
                ? <p className="mt-0.5 text-sm text-indigo-950">{recent.title} <span className="text-slate-500">· {recent.by}, {ago(recent.days)}</span></p>
                : <p className="mt-0.5 text-sm text-slate-400">No notable change recorded.</p>}
            </div>
          </Panel>
        )}

        {tab === "indicators" && (
          <Panel tag="DevGraph" title="Indicators">
            {flags.length === 0 ? <p className="text-sm text-slate-400">No indicators for this item.</p> : (
              <ul className="space-y-2.5">
                {flags.map((k) => {
                  const flagged = folder ? files.filter((f) => f.flags.includes(k)) : [];
                  return (
                    <li key={k} className="flex flex-col gap-2 rounded-2xl bg-indigo-50/50 p-3.5 sm:flex-row sm:items-start sm:gap-4">
                      <div className="sm:w-48 sm:shrink-0"><IndicatorBadge k={k} /></div>
                      <div className="min-w-0 text-sm text-slate-600">
                        {folder ? (
                          <>
                            <span className="text-slate-500">{flagged.length} {flagged.length === 1 ? "file" : "files"}: </span>
                            {flagged.map((f, i) => (
                              <span key={f.path}>
                                <button onClick={() => jump(f.path)} className="text-indigo-600 hover:underline">{f.name}</button>
                                {i < flagged.length - 1 ? ", " : ""}
                              </span>
                            ))}
                          </>
                        ) : IND[k].why}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}

/* ---------- Page ---------- */
export default function RepositoriesPage({ data = repositoriesMock }) {
  const idx = useMemo(() => buildIndex(data.tree, data.edges), [data]);
  const rootName = data.repo.name;
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("name");
  const [selected, setSelected] = useState("backend/services/lineage_service.py");
  const [cwd, setCwd] = useState("backend/services");

  const flagsOf = (n) => {
    const present = new Set(idx.files[n.path].flatMap((p) => idx.byPath[p].flags));
    return Object.keys(IND).filter((k) => present.has(k));
  };
  const cmp = useCallback((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    const A = idx.stats[a.path], B = idx.stats[b.path];
    const v = { name: 0, lines: B.lines - A.lines, changes: B.mods - A.mods, connected: B.deg - A.deg }[sort];
    return v || a.name.localeCompare(b.name);
  }, [idx, sort]);

  const query = q.trim().toLowerCase();
  const searching = !!query;
  const items = useMemo(() => {
    const base = searching
      ? Object.values(idx.byPath).filter((n) => n.path && n.name.toLowerCase().includes(query))
      : (idx.byPath[cwd] || data.tree).children || [];
    return base
      .filter((n) => (filter === "files" ? n.type === "file" : filter === "folders" ? n.type === "folder" : true))
      .sort(cmp);
  }, [idx, data.tree, cwd, query, searching, filter, cmp]);
  const total = idx.stats[""];

  const pick = (node) => {
    setSelected(node.path);
    if (node.type === "folder") { setCwd(node.path); setQ(""); }
  };
  const goCrumb = (path) => { setCwd(path); setSelected(path); setQ(""); };
  const jump = (path) => { setSelected(path); setCwd(parentOf(path)); setQ(""); };
  const node = idx.byPath[selected] || data.tree;

  const metaOf = (n) => {
    const st = idx.stats[n.path];
    if (searching) return parentOf(n.path) || "Top level";
    return n.type === "folder" ? `${st.files} files · ${st.lines.toLocaleString()} lines` : `${st.lines} lines`;
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <RepoHeader repo={data.repo} />
      <Toolbar
        q={q} setQ={setQ} filter={filter} setFilter={setFilter} sort={sort} setSort={setSort}
        total={{ files: total.files, folders: total.folders }} shown={items.length}
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className={`lg:sticky lg:top-0 ${CARD}`}>
          <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
            <Crumbs cwd={cwd} rootName={rootName} go={goCrumb} searching={searching} />
            <span className="shrink-0 text-[11px] text-slate-400">{items.length} {items.length === 1 ? "item" : "items"}</span>
          </header>
          <div className="max-h-[calc(100vh-19rem)] min-h-[260px] overflow-y-auto p-3 pt-1">
            {items.length === 0 ? (
              <p className="px-3 py-10 text-center text-sm text-slate-400">
                {searching ? <>Nothing matches “{q}”.</> : "This folder is empty."}
              </p>
            ) : (
              <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
                {items.map((n) => (
                  <Tile key={n.path} node={n} selected={selected === n.path} onPick={pick} meta={metaOf(n)}
                    flags={flagsOf(n).filter((k) => n.type === "file" || k === "impact" || k === "drift").slice(0, 3)} />
                ))}
              </div>
            )}
          </div>
        </section>

        <Detail key={node.path} node={node} idx={idx} data={data} jump={jump} flagsOf={flagsOf} rootName={rootName} />
      </div>
    </div>
  );
}