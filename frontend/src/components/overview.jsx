import { GitBranch, Code2, Clock } from "lucide-react";
import { overviewMock } from "../data/overview-data";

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

function Overview() {
  const { repo, stats, insights } = overviewMock;
  const chip = "inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-xs text-slate-600 shadow-sm";

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className={`relative overflow-hidden p-6 sm:p-8 ${CARD}`}>
        <div className="pointer-events-none absolute -right-4 top-1/2 hidden h-44 w-80 -translate-y-1/2 sm:block">
          <GraphMotif />
        </div>
        <div className="relative">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-teal-600">Repository overview</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-indigo-950 sm:text-4xl">{repo.name}</h2>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className={chip}><GitBranch size={13} className="text-teal-500" />{repo.branch} branch</span>
            <span className={chip}><Code2 size={13} className="text-indigo-500" />{repo.language}</span>
            <span className={chip}><Clock size={13} className="text-fuchsia-500" />Analysed {repo.analyzedAt}</span>
          </div>
        </div>
      </div>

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
              <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-indigo-950">{stat.value}</p>
              <div className={`pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full ${t.tint}`} />
            </div>
          );
        })}
      </div>

      {/* Insights */}
      <div className="grid gap-4 lg:grid-cols-3">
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
      </div>
    </section>
  );
}

export default Overview;