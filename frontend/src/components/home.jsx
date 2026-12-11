import { useState } from "react";
import Overview from "./overview";
import RepositoriesPage from "./repo";
import DependencyGraphPage from "./dep-graph";
import Commits from "./commits";
import Contributors from "./contributors";
import AskAI from "./ask-ai";
import {
  Orbit, Boxes, Network, Activity, UsersRound, Settings, Sparkles,LifeBuoy,
  Menu, Search, Bell, PanelLeftClose, PanelLeftOpen, ChevronDown, LogOut, User, X,
} from "lucide-react";

const NAV = [
  { label: "Overview", icon: Orbit },
  { label: "Repositories", icon: Boxes },
  { label: "Dependency Graph", icon: Network },
  { label: "Commits", icon: Activity },
  { label: "Contributors", icon: UsersRound },
  { label: "Ask AI", icon: Sparkles },

];
const NAV_BOTTOM = [
  { label: "Settings", icon: Settings },
  { label: "Help", icon: LifeBuoy },
];

const CARD = "bg-white/75 backdrop-blur-xl shadow-[0_12px_40px_-16px_rgba(79,70,229,0.28)]";

/* ---------- Background: pale canvas + soft colour washes + faint node grid ---------- */
function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden bg-[#f6f5fc]">
      <div className="absolute -left-32 -top-32 h-[480px] w-[480px] rounded-full bg-teal-200/60 blur-[110px]" />
      <div className="absolute -bottom-40 right-[-100px] h-[520px] w-[520px] rounded-full bg-fuchsia-200/60 blur-[120px]" />
      <div className="absolute left-1/2 top-1/3 h-[360px] w-[360px] -translate-x-1/2 rounded-full bg-indigo-200/50 blur-[110px]" />
      <svg className="absolute inset-0 h-full w-full">
        <defs>
          <pattern id="dg-dots" width="36" height="36" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.2" fill="#a5b4fc" fillOpacity="0.45" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#dg-dots)" />
      </svg>
    </div>
  );
}

/* ---------- Logo: a small graph, no app-icon square ---------- */
function LogoMark({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="overflow-visible">
      <defs>
        <linearGradient id="dg-edge" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#14b8a6" />
          <stop offset="100%" stopColor="#c026d3" />
        </linearGradient>
        <radialGradient id="dg-node-a" cx="35%" cy="35%">
          <stop offset="0%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#0d9488" />
        </radialGradient>
        <radialGradient id="dg-node-b" cx="35%" cy="35%">
          <stop offset="0%" stopColor="#f0abfc" />
          <stop offset="100%" stopColor="#c026d3" />
        </radialGradient>
      </defs>
      <path d="M9 30 L20 9 L32 27 M9 30 L32 27" stroke="url(#dg-edge)" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
      <circle cx="9" cy="30" r="5" fill="url(#dg-node-a)" />
      <circle cx="20" cy="9" r="5.5" fill="url(#dg-node-b)" />
      <circle cx="32" cy="27" r="4.5" fill="#6366f1" />
    </svg>
  );
}

/* ---------- Floating rail ---------- */
function NavItem({ item, active, collapsed, onClick }) {
  const Icon = item.icon;
  return (
    <button
      onClick={onClick}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={`group relative flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
        active
          ? "bg-gradient-to-r from-teal-500 to-indigo-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.55)]"
          : "text-slate-600 hover:bg-white hover:text-indigo-700 hover:shadow-sm"
      } ${collapsed ? "lg:justify-center lg:px-0" : ""}`}
    >
      <Icon
        size={19}
        strokeWidth={1.8}
        className={active ? "text-white" : "text-slate-400 transition-colors group-hover:text-indigo-500"}
      />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </button>
  );
}

export function Sidebar({ active, setActive, collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const go = (label) => { setActive(label); setMobileOpen(false); };
  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-30 bg-indigo-950/30 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-3 left-3 z-40 flex flex-col rounded-[28px] ${CARD} transition-all duration-300 lg:static lg:inset-auto lg:my-3 lg:ml-3 ${
          mobileOpen ? "translate-x-0" : "-translate-x-[120%] lg:translate-x-0"
        } ${collapsed ? "w-64 lg:w-[76px]" : "w-64"}`}
      >
        <div className={`flex h-20 items-center px-5 ${collapsed ? "lg:justify-center lg:px-0" : "justify-between"}`}>
          <div className="flex items-center gap-3">
            <LogoMark />
            {!collapsed && (
              <span className="bg-gradient-to-r from-indigo-900 to-indigo-600 bg-clip-text text-xl font-semibold tracking-tight text-transparent">
                DevGraph
              </span>
            )}
          </div>
          <button
            className="rounded-full p-1.5 text-slate-500 hover:bg-indigo-50 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2" aria-label="Main">
          {NAV.map((i) => (
            <NavItem key={i.label} item={i} collapsed={collapsed} active={active === i.label} onClick={() => go(i.label)} />
          ))}
        </nav>

        <div className="space-y-1.5 px-3 pb-4 pt-2">
          <div className="mx-3 mb-2 h-px bg-gradient-to-r from-transparent via-indigo-200 to-transparent" />
          {NAV_BOTTOM.map((i) => (
            <NavItem key={i.label} item={i} collapsed={collapsed} active={active === i.label} onClick={() => go(i.label)} />
          ))}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm text-slate-400 transition-colors hover:bg-white hover:text-indigo-600 lg:flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen size={19} strokeWidth={1.8} className="mx-auto" />
            ) : (
              <>
                <PanelLeftClose size={19} strokeWidth={1.8} />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}

/* ---------- Floating top bar ---------- */
export function Navbar({ title, onMenu }) {
  const [open, setOpen] = useState(false);
  return (
    <header className={`mx-3 mt-3 flex h-16 shrink-0 items-center gap-3 rounded-[24px] px-4 sm:px-5 lg:mx-0 lg:mr-3 ${CARD}`}>
      <button onClick={onMenu} className="rounded-full p-2 text-slate-600 hover:bg-indigo-50 lg:hidden" aria-label="Open menu">
        <Menu size={20} />
      </button>

      <div className="flex items-center gap-2.5">
        <span className="hidden h-2 w-2 rounded-full bg-gradient-to-br from-teal-400 to-fuchsia-500 sm:block" />
        <h1 className="text-lg font-semibold tracking-tight text-indigo-950">{title}</h1>
      </div>

      <div className="relative ml-auto hidden w-96 md:block">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          placeholder="Search repositories, commits, people"
          className="w-full rounded-full bg-indigo-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300"
        />
      </div>

      <button
        className="relative ml-auto rounded-full p-2.5 text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-700 md:ml-0"
        aria-label="Notifications"
      >
        <Bell size={19} strokeWidth={1.8} />
        <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-fuchsia-500 ring-2 ring-white" />
      </button>

      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 rounded-full p-1 pr-2.5 transition-colors hover:bg-indigo-50"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-teal-400 via-indigo-500 to-fuchsia-500 text-sm font-semibold text-white">
            JD
          </div>
          <ChevronDown size={14} className={`hidden text-slate-400 transition-transform sm:block ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="menu"
            className="absolute right-0 z-50 mt-3 w-60 overflow-hidden rounded-2xl bg-white py-1.5 shadow-[0_24px_60px_-16px_rgba(79,70,229,0.35)]"
          >
            <div className="px-4 py-3">
              <p className="text-sm font-medium text-indigo-950">Jane Doe</p>
              <p className="text-xs text-slate-500">jane@devgraph.io</p>
            </div>
            <div className="mx-3 h-px bg-indigo-100" />
            <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-slate-600 hover:bg-indigo-50 hover:text-indigo-700">
              <User size={15} />Profile
            </button>
            <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-slate-600 hover:bg-indigo-50 hover:text-indigo-700">
              <Settings size={15} />Settings
            </button>
            <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-rose-600 hover:bg-rose-50">
              <LogOut size={15} />Log out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

/* ---------- Layout (wrap each page in this) ---------- */
export default function AppLayout({ children }) {
  const [active, setActive] = useState("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="relative flex h-screen text-slate-700">
      <Backdrop />
      <Sidebar
        active={active}
        setActive={setActive}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <Navbar title={active} onMenu={() => setMobileOpen(true)} />
        <main className={`flex-1 p-3 sm:p-4 lg:pr-3 ${active === "Ask AI" ? "overflow-hidden" : "overflow-y-auto"}`}>
          {children ?? (
            active === "Overview" ? <Overview onOpenGraph={() => setActive("Dependency Graph")} /> :
            active === "Repositories" ? <RepositoriesPage /> :
            active === "Dependency Graph" ? <DependencyGraphPage /> :
            active === "Commits" ? <Commits/> :
            active === "Contributors" ? <Contributors/> :
            active === "Ask AI" ? <AskAI /> :
            <div className={`grid place-items-center rounded-[28px] p-16 text-center ${CARD}`}>
              <Network size={28} className="mb-3 text-indigo-400" strokeWidth={1.5} />
              <p className="text-sm text-slate-500">{active} is still being wired up</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}