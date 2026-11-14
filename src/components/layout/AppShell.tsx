import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  BarChart3,
  Database,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Sparkles,
  SunMedium,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/layout/BrandMark";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: Sparkles, end: true },
  { to: "/data", label: "Data Sources", icon: Database },
  { to: "/analysis", label: "Analysis Studio", icon: BarChart3 },
  { to: "/dashboards", label: "Dashboards", icon: LayoutDashboard },
  { to: "/settings", label: "Settings", icon: Settings2 },
];

const SIDEBAR_KEY = "dunia-sidebar";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "collapsed";
  } catch {
    return false;
  }
}

export function AppShell() {
  const { theme, toggleTheme } = useSettingsStore();
  const [collapsed, setCollapsed] = useState(readCollapsed);

  const toggleSidebar = () => {
    setCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "expanded");
      } catch {
        // stockage indisponible : l'état reste valable pour la session
      }
      return next;
    });
  };

  return (
    <div className="flex h-full">
      {/* Barre latérale */}
      <aside
        className={cn(
          "flex shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200",
          collapsed ? "w-16" : "w-56",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2.5 py-4",
            collapsed ? "flex-col px-2" : "px-4",
          )}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-fg ring-1 ring-brand-fg/10">
            <BrandMark className="h-5 w-auto" />
          </div>
          {collapsed ? null : (
            <div className="min-w-0 leading-tight">
              <p className="text-sm font-semibold">DUNIA BI</p>
              <p className="text-[10px] text-muted">Business Intelligence</p>
            </div>
          )}
          <button
            onClick={toggleSidebar}
            title={collapsed ? "Déplier le menu" : "Replier le menu"}
            aria-label={collapsed ? "Déplier le menu" : "Replier le menu"}
            aria-expanded={!collapsed}
            className={cn(
              "rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-foreground",
              collapsed ? "" : "ml-auto",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 px-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={collapsed ? item.label : undefined}
              aria-label={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg py-2 text-sm transition-colors",
                  collapsed ? "justify-center px-0" : "px-3",
                  isActive
                    ? "bg-brand font-medium text-brand-fg shadow-sm ring-1 ring-brand-fg/10"
                    : "text-muted hover:bg-surface-2 hover:text-foreground",
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {collapsed ? null : <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        {collapsed ? null : (
          <div className="border-t border-border px-4 py-3">
            <Badge variant="accent">Moteur local</Badge>
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Calculs Pandas/NumPy, IA Groq ou Ollama. Vos données restent sur cette machine.
            </p>
          </div>
        )}
      </aside>

      {/* Contenu */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-end gap-3 border-b border-border bg-surface px-6">
          <button
            onClick={toggleTheme}
            title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
            className="rounded-lg p-2 text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
          >
            {theme === "dark" ? <SunMedium className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
