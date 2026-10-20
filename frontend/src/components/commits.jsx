import { useMemo, useState } from "react";
import { GitCommit, Search } from "lucide-react";
import { commitsMock } from "../data/commit-data.js";

const CARD = "rounded-3xl bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";
const AVATARS = ["bg-teal-100 text-teal-700", "bg-indigo-100 text-indigo-700", "bg-fuchsia-100 text-fuchsia-700"];

const dayLabel = (iso) => {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
};
const timeLabel = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const initials = (name) => name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

function Commits() {
  const commits = commitsMock.commits;
  const [query, setQuery] = useState("");
  const [author, setAuthor] = useState("all");

  const authors = useMemo(() => [...new Set(commits.map((c) => c.author))], [commits]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = commits
      .filter((c) => (author === "all" || c.author === author) && (!q || c.message.toLowerCase().includes(q)))
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    const map = new Map();
    list.forEach((c) => {
      const key = dayLabel(c.date);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    });
    return [...map.entries()];
  }, [commits, query, author]);

  const shown = groups.reduce((n, [, items]) => n + items.length, 0);
  const field = "rounded-full bg-white/80 px-4 py-2 text-sm text-slate-700 shadow-sm outline-none focus:ring-2 focus:ring-indigo-300";

  return (
    <section className="mx-auto max-w-4xl space-y-4">
      {/* Header + filters */}
      <div className={`p-5 sm:p-6 ${CARD}`}>
        <div className="flex items-center gap-2">
          <GitCommit size={20} className="text-indigo-500" />
          <h2 className="text-2xl font-semibold tracking-tight text-indigo-950">Commits</h2>
        </div>
        <p className="mt-1 text-sm text-slate-500">A history of every change made to this repository.</p>

        <div className="mt-4 flex flex-wrap gap-3">
          <label className="relative min-w-0 flex-1">
            <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search commit messages"
              aria-label="Search commit messages"
              className={`${field} w-full pl-10`}
            />
          </label>
          <select value={author} onChange={(e) => setAuthor(e.target.value)} aria-label="Filter by author" className={field}>
            <option value="all">All authors</option>
            {authors.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <p className="mt-3 text-xs text-slate-500">Showing {shown} of {commits.length} commits</p>
      </div>

      {/* Commit list grouped by day */}
      {groups.length === 0 ? (
        <div className={`p-8 text-center text-sm text-slate-500 ${CARD}`}>No commits match. Try a different search or author.</div>
      ) : (
        groups.map(([day, items]) => (
          <div key={day}>
            <h3 className="mb-2 px-2 text-sm font-medium text-slate-500">{day}</h3>
            <ul className={`divide-y divide-indigo-50 overflow-hidden ${CARD}`}>
              {items.map((c) => (
                <li key={c.hash} className="flex items-center gap-4 px-5 py-4">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${AVATARS[c.author.length % AVATARS.length]}`}>
                    {initials(c.author)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-indigo-950">{c.message}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{c.author} · {timeLabel(c.date)}</p>
                  </div>
                  <div className="hidden shrink-0 text-right text-xs sm:block">
                    <p className="tabular-nums">
                      <span className="text-teal-600">+{c.additions}</span>{" "}
                      <span className="text-fuchsia-600">-{c.deletions}</span>
                    </p>
                    <p className="mt-0.5 text-slate-500">{c.files} {c.files === 1 ? "file" : "files"}</p>
                  </div>
                  <code className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700">{c.hash.slice(0, 7)}</code>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

export default Commits;