import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { contributorsMock } from "../data/contributors-data";

const CARD = "rounded-3xl bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";
const TONES = [
  { avatar: "bg-teal-100 text-teal-700", bar: "bg-teal-500" },
  { avatar: "bg-indigo-100 text-indigo-700", bar: "bg-indigo-500" },
  { avatar: "bg-fuchsia-100 text-fuchsia-700", bar: "bg-fuchsia-500" },
];

const initials = (name) => name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
const fmt = (n) => n.toLocaleString();

function lastActiveLabel(iso) {
  const days = Math.round((new Date(new Date().toDateString()) - new Date(new Date(iso).toDateString())) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.round(days / 30);
  return `${months} ${months === 1 ? "month" : "months"} ago`;
}

function Contributors() {
  const { contributors } = contributorsMock;
  const [sort, setSort] = useState("commits");

  const totalCommits = contributors.reduce((n, c) => n + c.commits, 0);
  const maxCommits = Math.max(...contributors.map((c) => c.commits), 1);

  const sorted = useMemo(() => {
    const list = [...contributors];
    if (sort === "recent") return list.sort((a, b) => new Date(b.lastActive) - new Date(a.lastActive));
    return list.sort((a, b) => b.commits - a.commits);
  }, [contributors, sort]);

  const summary = [
    { label: "Contributors", value: contributors.length },
    { label: "Total commits", value: fmt(totalCommits) },
    { label: "Top contributor", value: [...contributors].sort((a, b) => b.commits - a.commits)[0]?.name ?? "-" },
  ];

  return (
    <section className="mx-auto max-w-4xl space-y-4">
      {/* Header */}
      <div className={`p-5 sm:p-6 ${CARD}`}>
        <div className="flex items-center gap-2">
          <Users size={20} className="text-indigo-500" />
          <h2 className="text-2xl font-semibold tracking-tight text-indigo-950">Contributors</h2>
        </div>
        <p className="mt-1 text-sm text-slate-500">The people who have worked on this repository.</p>

        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {summary.map((s) => (
            <div key={s.label} className="rounded-2xl bg-white/80 px-4 py-3">
              <dt className="text-xs text-slate-500">{s.label}</dt>
              <dd className="mt-0.5 truncate text-xl font-semibold tabular-nums text-indigo-950">{s.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Sort */}
      <div className="flex items-center justify-between px-2">
        <p className="text-sm text-slate-500">{sorted.length} people</p>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort contributors"
          className="rounded-full bg-white/80 px-4 py-2 text-sm text-slate-700 shadow-sm outline-none focus:ring-2 focus:ring-indigo-300"
        >
          <option value="commits">Most commits</option>
          <option value="recent">Recently active</option>
        </select>
      </div>

      {/* List */}
      <ul className={`divide-y divide-indigo-50 overflow-hidden ${CARD}`}>
        {sorted.map((c, i) => {
          const t = TONES[c.name.length % TONES.length];
          const share = Math.round((c.commits / totalCommits) * 100);
          return (
            <li key={c.name} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${t.avatar}`}>
                {initials(c.name)}
              </span>

              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium text-indigo-950">{c.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">Last active {lastActiveLabel(c.lastActive)}</p>
              </div>

              <div className="w-full basis-full sm:w-56 sm:basis-auto">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium tabular-nums text-indigo-950">{fmt(c.commits)} commits</span>
                  <span className="text-slate-500">{share}%</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-indigo-50">
                  <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${(c.commits / maxCommits) * 100}%` }} />
                </div>
              </div>

              <p className="hidden w-28 shrink-0 text-right text-xs tabular-nums sm:block">
                <span className="text-teal-600">+{fmt(c.additions)}</span>{" "}
                <span className="text-fuchsia-600">-{fmt(c.deletions)}</span>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default Contributors;