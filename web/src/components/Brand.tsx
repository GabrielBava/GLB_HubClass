import { useBranding } from "../lib/branding";
import { cx } from "./ui";
import defaultLogoForLight from "../assets/brand/vero-logo-fundo-claro.webp";
import defaultLogoForDark from "../assets/brand/vero-logo-fundo-escuro.webp";

const HEIGHTS = { sm: "h-8", md: "h-9", lg: "h-12", xl: "h-14" } as const;

/**
 * Assinatura da plataforma: logotipo da organização (versão para fundo claro ou escuro, configurável
 * pelo administrador; padrão da Vero Consórcios, o mesmo do CRM) e o nome do produto como rótulo.
 * `onDark` indica um contêiner sempre escuro; fora dele, segue o tema (claro ou escuro).
 */
export function Brand({
  size = "md",
  onDark = false,
  product = true,
  align = "center",
  variant,
  className,
}: {
  size?: "sm" | "md" | "lg" | "xl";
  onDark?: boolean;
  product?: boolean;
  /** Alinhamento quando o nome do produto fica abaixo do logotipo (tamanhos lg e xl). */
  align?: "center" | "start";
  /** Força a versão do logotipo (prévias na tela de configurações). */
  variant?: "light" | "dark";
  className?: string;
}) {
  const { branding, isDark } = useBranding();
  const dark = variant ? variant === "dark" : onDark || isDark;
  const src = dark ? (branding.logoDarkUrl ?? defaultLogoForDark) : (branding.logoUrl ?? defaultLogoForLight);
  const stacked = size === "lg" || size === "xl";
  return (
    <span className={cx("inline-flex min-w-0", stacked ? cx("flex-col gap-2.5", align === "start" ? "items-start" : "items-center") : "items-center gap-3", className)}>
      <img src={src} alt={branding.organizationName} className={cx(HEIGHTS[size], "w-auto max-w-full shrink-0 object-contain")} draggable={false} />
      {product &&
        (stacked ? (
          <span className={cx("display-title whitespace-nowrap", size === "xl" ? "text-[1.35rem]" : "text-lg")}>{branding.platformName}</span>
        ) : (
          <span className="whitespace-nowrap border-l border-border pl-3 font-heading text-[13px] font-semibold leading-none tracking-[-0.01em] text-muted">
            {branding.platformName}
          </span>
        ))}
    </span>
  );
}
