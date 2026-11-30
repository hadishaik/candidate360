"use client";

import { ConfigProvider, theme as antdTheme } from "antd";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { PropsWithChildren } from "react";

export type ThemeMode = "light" | "dark";
type ThemeContextValue = {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
};

const DEFAULT_PRIMARY = "#6558f5";
const DEFAULT_SECONDARY = "#12b8a6";
const THEME_EVENT = "yi-candidate360-theme-updated";

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getThemeSnapshot(): ThemeMode {
  const stored = window.localStorage.getItem("yi-candidate360-theme");
  if (stored === "dark" || stored === "light") return stored;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getServerThemeSnapshot(): ThemeMode {
  return "light";
}

function subscribeToTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getTenantBrandingSnapshot(): string {
  const shell = document.querySelector<HTMLElement>(".app-shell");
  const computed = window.getComputedStyle(shell || document.documentElement);
  const primary =
    computed.getPropertyValue("--tenant-primary").trim() || DEFAULT_PRIMARY;
  const secondary =
    computed.getPropertyValue("--tenant-secondary").trim() || DEFAULT_SECONDARY;
  return `${primary}|${secondary}`;
}

function getServerTenantBrandingSnapshot(): string {
  return `${DEFAULT_PRIMARY}|${DEFAULT_SECONDARY}`;
}

function subscribeToTenantBranding(callback: () => void) {
  window.addEventListener("tenant-branding-updated", callback);
  return () => window.removeEventListener("tenant-branding-updated", callback);
}

export function useThemeMode() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useThemeMode must be used inside Providers.");
  return value;
}

export function Providers({ children }: PropsWithChildren) {
  const mode = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );
  const brandingSnapshot = useSyncExternalStore(
    subscribeToTenantBranding,
    getTenantBrandingSnapshot,
    getServerTenantBrandingSnapshot,
  );
  const [brandPrimary, brandSecondary] = brandingSnapshot.split("|");

  const applyMode = useCallback((nextMode: ThemeMode) => {
    window.localStorage.setItem("yi-candidate360-theme", nextMode);
    document.documentElement.dataset.theme = nextMode;
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  useEffect(() => {
    document.documentElement.style.setProperty("--tenant-primary", brandPrimary);
    document.documentElement.style.setProperty(
      "--tenant-secondary",
      brandSecondary,
    );
  }, [brandPrimary, brandSecondary]);

  const toggleMode = useCallback(
    () => applyMode(mode === "dark" ? "light" : "dark"),
    [applyMode, mode],
  );
  const contextValue = useMemo(
    () => ({ mode, setMode: applyMode, toggleMode }),
    [mode, applyMode, toggleMode],
  );
  const dark = mode === "dark";

  return (
    <ThemeContext.Provider value={contextValue}>
      <ConfigProvider
        theme={{
          algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
          token: {
            colorPrimary: brandPrimary,
            colorSuccess: brandSecondary,
            colorInfo: "#378BFA",
            colorWarning: "#F4B740",
            colorError: "#F16B77",
            colorBgBase: dark ? "#101626" : "#FFFFFF",
            colorBgContainer: dark ? "#171F31" : "#FFFFFF",
            colorBgElevated: dark ? "#1D2740" : "#FFFFFF",
            colorText: dark ? "#E8ECF7" : "#202342",
            colorTextSecondary: dark ? "#A3ADC4" : "#737B91",
            colorBorder: dark ? "#303B54" : "#E9ECF4",
            borderRadius: 12,
            fontFamily:
              "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
            controlHeight: 40,
          },
          components: {
            Table: {
              headerBg: dark ? "#202A40" : "#F7F8FC",
              rowHoverBg: dark ? "#202B42" : "#F8F8FF",
              borderColor: dark ? "#303B54" : "#E9ECF4",
            },
            Modal: { borderRadiusLG: 18 },
            Tabs: { itemSelectedColor: brandPrimary, inkBarColor: brandPrimary },
            Card: { colorBgContainer: dark ? "#171F31" : "#FFFFFF" },
          },
        }}
      >
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
