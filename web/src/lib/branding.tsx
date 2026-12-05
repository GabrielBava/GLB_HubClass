import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export interface Branding {
  platformName: string;
  organizationName: string;
  tagline: string;
  loginMessage: string;
  colors: { primary: string; brandSurface: string; accent: string };
  fonts: { heading: string; body: string };
  defaultMode: "light" | "dark" | "system";
  /** Logotipo para fundos claros (enviado pelo administrador); sem ele, usa o logotipo padrão. */
  logoUrl: string | null;
  /** Logotipo para fundos escuros (menu lateral e telas de acesso). */
  logoDarkUrl: string | null;
  /** O login aceita o mesmo e-mail e senha do CRM da Vero. */
  loginWithCrm?: boolean;
  /** Acesso só pelo CRM: a entrada é o menu Treinamentos do CRM (login único). */
  accessViaCrmOnly?: boolean;
  /** Endereço do CRM que abre a plataforma já logada (ou leva à LP, sem login no CRM). */
  crmEntryUrl?: string | null;
}

export const FALLBACK_BRANDING: Branding = {
  platformName: "Vero Academy",
  organizationName: "Vero Consórcios",
  tagline: "Universidade corporativa da Vero Consórcios. Aprender, praticar e executar.",
  loginMessage: "Acesse seu ambiente de aprendizado e desenvolvimento.",
  colors: { primary: "#415A77", brandSurface: "#0D1B2A", accent: "#778DA9" },
  fonts: { heading: "Manrope", body: "Poppins" },
  defaultMode: "system",
  logoUrl: null,
  logoDarkUrl: null,
};

type ThemePref = "light" | "dark" | "system";

interface BrandingContextValue {
  branding: Branding;
  /** A identidade veio do servidor (até lá, valem os padrões). */
  loaded: boolean;
  theme: ThemePref;
  setTheme: (t: ThemePref) => void;
  isDark: boolean;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

const INK = "#0D1B2A";
const SERIF_FONTS = new Set(["Newsreader", "Fraunces"]);
/** Cores padrão da Vero (ardósia e azul-noite): com elas, valem exatamente os tons do manual (index.css). */
const VERO_PRIMARY = "#415a77";
const VERO_SURFACE = "#0d1b2a";
/** Pesos de cada fonte no Google Fonts (pedir um peso inexistente faz a folha de estilos falhar). */
const FONT_AXES: Record<string, string> = {
  "Titillium Web": "ital,wght@0,300;0,400;0,600;0,700;1,300",
  Lato: "wght@300;400;700;900",
  Poppins: "ital,wght@0,300;0,400;0,500;0,600;0,700;1,400",
  Manrope: "wght@400;500;600;700",
};

export function isVeroPrimary(hex: string) {
  return hex.toLowerCase() === VERO_PRIMARY;
}

function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const c = rgb(hex);
  if (!c) return 0;
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** Razão de contraste WCAG entre duas cores. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

function mix(hex: string, target: string, amount: number): string {
  const a = rgb(hex)!;
  const b = rgb(target)!;
  return `#${a.map((v, i) => Math.round(v + (b[i]! - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}

/** Ajusta a cor em direção a `target` até atingir o contraste mínimo com todos os fundos. */
function untilContrast(hex: string, target: string, backgrounds: string[], min = 4.5): string {
  if (!rgb(hex)) return hex;
  for (let i = 0; i <= 50; i++) {
    const c = mix(hex, target, i * 0.02);
    if (backgrounds.every((bg) => contrastRatio(c, bg) >= min)) return c;
  }
  return target;
}

/** Texto (branco ou carvão) com maior contraste sobre a cor informada. */
export function readableOn(hex: string): string {
  if (!rgb(hex)) return "#ffffff";
  return contrastRatio(hex, "#ffffff") >= contrastRatio(hex, INK) ? "#ffffff" : INK;
}

/**
 * Tons derivados de uma cor da marca personalizada, calculados para manter o contraste
 * (texto e links 6:1, botão com texto legível 4,5:1, ícones 3:1). Com a cor padrão da Vero,
 * a interface usa os valores do manual e esta função serve só para a prévia.
 */
export function brandTones(brand: string) {
  const vero = isVeroPrimary(brand);
  const btn = vero ? "#0D1B2A" : untilContrast(brand, "#000000", ["#ffffff"], 4.5);
  return {
    textLight: vero ? "#415A77" : untilContrast(brand, "#000000", ["#ffffff", "#f3f4f2"], 6),
    textDark: vero ? "#A9B8CB" : untilContrast(brand, "#ffffff", ["#1b263b", "#22304a"], 6),
    btn,
    btnHover: vero ? "#1B263B" : mix(btn, "#000000", 0.1),
    iconLight: vero ? "#415A77" : untilContrast(brand, "#000000", ["#ffffff"], 3),
    iconDark: vero ? "#A9B8CB" : untilContrast(brand, "#ffffff", ["#1b263b"], 3),
    onBrand: readableOn(brand),
  };
}

/** Variáveis que a identidade personalizada sobrescreve; com os padrões da Vero, ficam as do index.css. */
const BRAND_VARS = [
  "--brand-light",
  "--brand-dark",
  "--primary-light",
  "--primary-dark",
  "--icon-light",
  "--icon-dark",
  "--on-brand-light",
  "--on-brand-dark",
  "--btn-light",
  "--btn-dark",
  "--btn-hover-light",
  "--btn-hover-dark",
  "--btn-fg-light",
  "--btn-fg-dark",
] as const;
const SURFACE_VARS = ["--bg-dark", "--shell-dark", "--sidebar-dark", "--card-dark", "--card-top-dark", "--subtle-dark"] as const;

export function applyBrandingVars(b: Branding, target: HTMLElement = document.documentElement) {
  const set = (k: string, v: string) => target.style.setProperty(k, v);
  const brand = b.colors.primary;
  if (isVeroPrimary(brand) || !rgb(brand)) {
    for (const k of BRAND_VARS) target.style.removeProperty(k);
  } else {
    // Cor própria: o mesmo tom de botão nos dois temas, com o texto de maior contraste.
    const t = brandTones(brand);
    const btnFg = readableOn(t.btn);
    set("--brand-light", brand);
    set("--brand-dark", brand);
    set("--primary-light", t.textLight);
    set("--primary-dark", t.textDark);
    set("--icon-light", t.iconLight);
    set("--icon-dark", t.iconDark);
    set("--on-brand-light", t.onBrand);
    set("--on-brand-dark", t.onBrand);
    set("--btn-light", t.btn);
    set("--btn-dark", t.btn);
    set("--btn-hover-light", t.btnHover);
    set("--btn-hover-dark", t.btnHover);
    set("--btn-fg-light", btnFg);
    set("--btn-fg-dark", btnFg);
  }
  set("--accent", rgb(b.colors.accent) ? b.colors.accent : "#778da9");
  // Fundo do tema escuro: a moldura usa a cor institucional; o fundo externo escurece e os cartões clareiam a partir dela.
  // Só cores bem escuras servem de fundo escuro; outras mantêm o azul-noite.
  const surface = b.colors.brandSurface;
  if (!rgb(surface) || surface.toLowerCase() === VERO_SURFACE || luminance(surface) > 0.03) {
    for (const k of SURFACE_VARS) target.style.removeProperty(k);
  } else {
    set("--bg-dark", mix(surface, "#000000", 0.35));
    set("--shell-dark", surface);
    set("--sidebar-dark", mix(surface, "#000000", 0.15));
    set("--card-dark", mix(surface, "#ffffff", 0.07));
    set("--card-top-dark", mix(surface, "#ffffff", 0.09));
    set("--subtle-dark", mix(surface, "#ffffff", 0.11));
  }
  set("--font-heading", fontStack(b.fonts.heading));
  set("--font-body", fontStack(b.fonts.body));
}

/** A Manrope entra depois da Famels (fonte comercial da marca), como no CRM; a Titillium Web, depois da Klavika. */
function fontStack(f: string) {
  if (f === "Manrope") return `"Famels", "Manrope", "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  if (f === "Poppins") return `"Poppins", "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  if (f === "Titillium Web") return `"Klavika", "Titillium Web", "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  return `"${f}", ${SERIF_FONTS.has(f) ? `Georgia, "Times New Roman", serif` : `system-ui, -apple-system, "Segoe UI", sans-serif`}`;
}

function loadFonts(b: Branding) {
  const families = [...new Set([b.fonts.heading, b.fonts.body])]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:${FONT_AXES[f] ?? "wght@300;400;500;600;700"}`)
    .join("&");
  const href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
  let link = document.getElementById("lc-fonts") as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.id = "lc-fonts";
    link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;
}

function readPref(): ThemePref | null {
  try {
    const v = localStorage.getItem("lc-theme");
    return v === "light" || v === "dark" || v === "system" ? v : null;
  } catch {
    return null;
  }
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const { data, isFetched } = useQuery({ queryKey: ["branding"], queryFn: () => api.get<Branding>("/api/public/branding"), staleTime: 5 * 60_000 });
  const branding = data ?? FALLBACK_BRANDING;
  const [pref, setPref] = useState<ThemePref | null>(readPref);
  const theme = pref ?? branding.defaultMode;
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq?.addEventListener("change", fn);
    return () => mq?.removeEventListener("change", fn);
  }, []);

  const isDark = theme === "dark" || (theme === "system" && systemDark);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    applyBrandingVars(branding);
    loadFonts(branding);
    document.title = branding.platformName;
    try {
      localStorage.setItem("lc-theme-default", branding.defaultMode);
    } catch {
      /* armazenamento indisponível */
    }
  }, [branding]);

  const setTheme = useCallback((t: ThemePref) => {
    setPref(t);
    try {
      localStorage.setItem("lc-theme", t);
    } catch {
      /* armazenamento indisponível */
    }
  }, []);

  const value = useMemo(() => ({ branding, loaded: isFetched, theme, setTheme, isDark }), [branding, isFetched, theme, setTheme, isDark]);
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding() {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error("BrandingProvider ausente");
  return ctx;
}
