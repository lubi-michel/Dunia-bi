import { NavLink, Outlet } from "react-router-dom";
import {
  BarChart3,
  Database,
  LayoutDashboard,
  Moon,
  Settings2,
  Sparkles,
  SunMedium,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import { Badge } from "@/components/ui/badge";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: Sparkles, end: true },
  { to: "/data", label: "Data Sources", icon: Database },
  { to: "/analysis", label: "Analysis Studio", icon: BarChart3 },
  { to: "/dashboards", label: "Dashboards", icon: LayoutDashboard },
  { to: "/settings", label: "Settings", icon: Settings2 },
];

export function AppShell() {
  const { theme, toggleTheme } = useSettingsStore();

  return (
    <div className="flex h-full">
      {/* Barre latérale */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-surface">
        <div className="flex items-center gap-2.5 px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
            D
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold">DUNIA BI</p>
            <p className="text-[10px] text-muted">Business Intelligence</p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-accent/10 font-medium text-accent"
                    : "text-muted hover:bg-surface-2 hover:text-foreground",
                )
              }
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-border px-4 py-3">
          <Badge variant="accent">Moteur local</Badge>
          <p className="mt-2 text-[10px] leading-relaxed text-muted">
            Calculs Pandas/NumPy, IA Groq ou Ollama. Vos données restent sur cette machine.
          </p>
        </div>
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
