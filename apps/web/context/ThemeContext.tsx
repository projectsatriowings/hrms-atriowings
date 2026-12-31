"use client";

import { createContext, useCallback, useContext, useEffect } from "react";

type Theme = "light" | "dark";

interface ThemeCtx {
  theme: Theme;
  toggle: () => void;
}

const Ctx = createContext<ThemeCtx>({ theme: "light", toggle: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
  }, []);

  const toggle = useCallback(() => {
    /* Crextio uses a single warm cream & charcoal design system. */
  }, []);

  return <Ctx.Provider value={{ theme: "light", toggle }}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  return useContext(Ctx);
}
