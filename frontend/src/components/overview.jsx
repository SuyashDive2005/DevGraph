import { useEffect, useState } from "react";
import { GitBranch, Code2, Clock, Link2, Plus, LoaderCircle, AlertCircle, ArrowUpRight } from "lucide-react";
import { fetchDependencyGraph, fetchRepositories, fetchRepositoryJob, submitRepository } from "../data/graph-data";

const CARD = "rounded-[28px] bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";

/* Rotating accents so cards feel varied without carrying meaning */
const TONES = [
  { tint: "bg-teal-50", dot: "from-teal-400 to-teal-600", title: "text-teal-700", tag: "bg-teal-50 text-teal-700" },
  { tint: "bg-indigo-50", dot: "from-indigo-400 to-indigo-600", title: "text-indigo-700", tag: "bg-indigo-50 text-indigo-700" },
  { tint: "bg-fuchsia-50", dot: "from-fuchsia-400 to-fuchsia-600", title: "text-fuchsia-700", tag: "bg-fuchsia-50 text-fuchsia-700" },
];

/* Decorative node-and-edge motif for the header card */
function GraphMotif() {
  return (
    <svg viewBox="0 0 220 120" aria-hidden="true" className="h-full w-full">
      <defs>
        <linearGradient id="ov-edge" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#2dd4bf" />
          <stop offset="100%" stopColor="#d946ef" />
        </linearGradient>
      </defs>
      <g stroke="url(#ov-edge)" strokeWidth="1.6" strokeLinecap="round" opacity="0.5" fill="none">
        <path d="M24 88 L74 36 L132 70 L190 26" />
        <path d="M74 36 L112 100 L132 70" />
        <path d="M132 70 L196 94" />
      </g>
      <circle cx="24" cy="88" r="6" fill="#14b8a6" />
      <circle cx="74" cy="36" r="8" fill="#6366f1" />
      <circle cx="132" cy="70" r="7" fill="#d946ef" />
      <circle cx="190" cy="26" r="5" fill="#2dd4bf" />
      <circle cx="112" cy="100" r="5" fill="#818cf8" />
      <circle cx="196" cy="94" r="6" fill="#f0abfc" />
    </svg>
  );
}

function Overview({ onOpenGraph }) {
  const [repositories, setRepositories] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState("");
  const [graph, setGraph] = useState(null);
  const [loadingRepositories, setLoadingRepositories] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [repositoryRefresh, setRepositoryRefresh] = useState(0);
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [job, setJob] = useState(null);
  const [submitError, setSubmitError] = useState("");
  const chip = "inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-xs text-slate-600 shadow-sm";
  const activeGraph = graph?.repo?.id === selectedRepoId ? graph : null;
  const repo = repositories.find((item) => item.id === selectedRepoId);
  const nodes = activeGraph?.nodes || [];
  const edges = activeGraph?.edges || [];
  const count = (type) => nodes.filter((node) => node.type === type).length;
  const formatNumber = (value) => new Intl.NumberFormat().format(value);
  const stats = [
    { key: "files", label: "Files", value: count("file") },
    { key: "classes", label: "Classes", value: count("class") },
    { key: "functions", label: "Functions", value: count("function") },
    { key: "imports", label: "Imports", value: edges.filter((edge) => edge.type === "imports").length },
    { key: "entities", label: "Graph entities", value: nodes.length },
    { key: "relationships", label: "Relationships", value: edges.length },
  ];
  const jobId = job?.id;
  const jobStatus = job?.status;
  const insights = activeGraph ? [
    {
      key: "structure",
      title: "Structural index",
      headline: `${formatNumber(nodes.length)} entities indexed`,
      detail: `${formatNumber(count("file"))} files, ${formatNumber(count("class"))} classes, and ${formatNumber(count("function"))} functions from the backend graph.`,
      tag: "Live graph",
    },
    {
      key: "connections",
      title: "Connections",
      headline: `${formatNumber(edges.length)} relationships`,
      detail: `${formatNumber(edges.filter((edge) => edge.type === "imports").length)} imports and ${formatNumber(edges.filter((edge) => edge.type === "calls").length)} calls are available to explore.`,
      tag: "Structural",
    },
    {
      key: "snapshot",
      title: "Indexed snapshot",
      headline: activeGraph.repo.snapshotSha?.slice(0, 12) || "HEAD",
      detail: repo?.url || activeGraph.repo.url,
      tag: activeGraph.repo.branch || "Current revision",
    },
  ] : [];

  useEffect(() => {
    const controller = new AbortController();
    fetchRepositories(controller.signal)
      .then((items) => {
        setRepositories(items);
        setSelectedRepoId((current) => items.some((item) => item.id === current) ? current : (items[0]?.id || ""));
      })
      .catch((cause) => {
        if (cause.name !== "AbortError") setLoadError(cause.message || "Could not load repositories");
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingRepositories(false); });
    return () => controller.abort();
  }, [repositoryRefresh]);

  useEffect(() => {
    if (!selectedRepoId) return undefined;
    const controller = new AbortController();
    fetchDependencyGraph(selectedRepoId, controller.signal)
      .then(setGraph)
      .catch((cause) => {
        if (cause.name !== "AbortError") setLoadError(cause.message || "Could not load repository graph");
      });
    return () => controller.abort();
  }, [selectedRepoId]);

  useEffect(() => {
    if (!jobId || !["queued", "running"].includes(jobStatus)) return undefined;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const update = await fetchRepositoryJob(jobId, controller.signal);
        if (controller.signal.aborted) return;
        setJob(update);
        if (update.status === "completed") {
          setSelectedRepoId(update.repositoryId);
          setRepositoryRefresh((value) => value + 1);
        } else if (update.status === "failed") {
          setSubmitError(update.error || "Repository indexing failed");
        } else {
          timer = window.setTimeout(poll, 1200);
        }
      } catch (cause) {
        if (cause.name !== "AbortError") setSubmitError(cause.message || "Could not check indexing status");
      }
    };
    timer = window.setTimeout(poll, 500);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [jobId, jobStatus]);

  const addRepository = async (event) => {
    event.preventDefault();
    setSubmitError("");
    try {
      const createdJob = await submitRepository(repositoryUrl);
      setJob(createdJob);
      setRepositoryUrl("");
    } catch (cause) {
      setSubmitError(cause.message || "Could not start repository indexing");
    }
  };

  const analyzedAt = activeGraph?.repo.analyzedAt
    ? new Date(activeGraph.repo.analyzedAt).toLocaleString()
    : "Not available";

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      <form onSubmit={addRepository} className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-end ${CARD}`}>
        <div className="min-w-0 flex-1">
          <label htmlFor="github-repository-url" className="mb-1.5 block text-sm font-medium text-indigo-950">Add a GitHub repository</label>
          <div className="relative">
            <Link2 size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="github-repository-url"
              type="url"
              value={repositoryUrl}
              onChange={(event) => setRepositoryUrl(event.target.value)}
              placeholder="https://github.com/owner/repository"
              required
              className="w-full rounded-full bg-indigo-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
          </div>
        </div>
        <button type="submit" disabled={job?.status === "queued" || job?.status === "running"} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60">
          {job?.status === "queued" || job?.status === "running" ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={16} />}
          {job?.status === "queued" || job?.status === "running" ? "Indexing" : "Add repository"}
        </button>
        {job?.status === "completed" && <p role="status" className="text-sm text-emerald-700">Repository added.</p>}
        {submitError && <p role="alert" className="text-sm text-rose-700">{submitError}</p>}
      </form>

      {/* Header */}
      <div className={`relative overflow-hidden p-6 sm:p-8 ${CARD}`}>
        <div className="pointer-events-none absolute -right-4 top-1/2 hidden h-44 w-80 -translate-y-1/2 sm:block">
          <GraphMotif />
        </div>
        <div className="relative">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-teal-600">Repository overview</p>
          {repositories.length > 1 && (
            <label className="mt-2 block max-w-sm">
              <span className="sr-only">Select repository</span>
              <select value={selectedRepoId} onChange={(event) => { setLoadError(""); setSelectedRepoId(event.target.value); }} className="w-full rounded-lg border border-indigo-100 bg-white/90 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-300">
                {repositories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <h2 className="mt-2 break-words text-3xl font-semibold tracking-tight text-indigo-950 sm:text-4xl">{repo?.name || (loadingRepositories ? "Loading repositories" : "No repository indexed")}</h2>
          {repo && (
            <>
              <p className="mt-2 break-all text-sm text-slate-500">{repo.url}</p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className={chip}><GitBranch size={13} className="text-teal-500" />{repo.branch || "HEAD"} branch</span>
                <span className={chip}><Code2 size={13} className="text-indigo-500" />{repo.language || "Python"}</span>
                <span className={chip}><Clock size={13} className="text-fuchsia-500" />Indexed {analyzedAt}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {(loadError || (!loadingRepositories && repositories.length === 0)) && (
        <div className={`flex flex-wrap items-center gap-2 p-4 text-sm ${CARD}`} role={loadError ? "alert" : "status"}>
          <AlertCircle size={16} className="shrink-0 text-amber-600" />
          <span>{loadError || "No indexed repositories yet. Add a GitHub repository above to begin."}</span>
          {loadError && <button type="button" onClick={() => { setLoadError(""); setRepositoryRefresh((value) => value + 1); }} className="ml-auto rounded-full bg-indigo-50 px-3 py-1.5 font-medium text-indigo-700 hover:bg-indigo-100">Retry</button>}
        </div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((stat, i) => {
          const t = TONES[i % TONES.length];
          return (
            <div key={stat.key} className={`relative overflow-hidden p-5 ${CARD}`}>
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full bg-gradient-to-br ${t.dot}`} />
                <p className="text-sm text-slate-500">{stat.label}</p>
              </div>
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-indigo-950">{activeGraph ? formatNumber(stat.value) : "—"}</p>
              <div className={`pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full ${t.tint}`} />
            </div>
          );
        })}
      </div>

      {/* Backend-derived summary */}
      {insights.length > 0 && <div className="grid gap-4 lg:grid-cols-3">
        {insights.map((insight, i) => {
          const t = TONES[i % TONES.length];
          return (
            <article key={insight.key} className={`flex flex-col p-6 ${CARD}`}>
              <p className={`text-xs font-semibold uppercase tracking-[0.12em] ${t.title}`}>{insight.title}</p>
              <h3 className="mt-3 text-lg font-semibold leading-snug text-indigo-950">{insight.headline}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{insight.detail}</p>
              <span className={`mt-5 inline-flex w-fit rounded-full px-3 py-1 text-xs font-medium ${t.tag}`}>
                {insight.tag}
              </span>
            </article>
          );
        })}
      </div>}

      {activeGraph && onOpenGraph && (
        <button type="button" onClick={onOpenGraph} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700">
          Explore dependency graph <ArrowUpRight size={16} />
        </button>
      )}
    </section>
  );
}

export default Overview;