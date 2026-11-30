import { create } from "zustand";
import { persist } from "zustand/middleware";

type Theme = "light" | "dark";

interface SettingsState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  applyTheme: () => void;
}

function applyToDom(theme: Theme) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: "light",
      setTheme: (theme) => {
        applyToDom(theme);
        set({ theme });
      },
      toggleTheme: () => {
        const theme: Theme = get().theme === "dark" ? "light" : "dark";
        applyToDom(theme);
        set({ theme });
      },
      applyTheme: () => applyToDom(get().theme),
    }),
    {
      name: "dunia-settings",
      onRehydrateStorage: () => (state) => state?.applyTheme(),
    },
  ),
);
