import type { ReactNode } from "react";
import { useBranding } from "../lib/branding";
import { Brand } from "./Brand";

/**
 * Telas de acesso como no CRM: fundo com a luz ambiente da marca (segue o tema claro ou escuro) e o
 * formulário num cartão centralizado, com o logotipo no topo. Com `aside` (ex.: passos do primeiro
 * acesso), as orientações ficam à esquerda e o cartão à direita.
 */
export function AuthLayout({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  const { branding } = useBranding();
  const card = (
    <div className="lc-card mx-auto w-full max-w-[420px] rounded-[20px] p-7 shadow-float sm:p-8">
      <Brand size="lg" align="start" className="mb-6" />
      {children}
    </div>
  );
  return (
    <div className="flex min-h-screen flex-col text-fg">
      {aside ? (
        <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-10 px-6 py-10 sm:px-10 lg:grid-cols-2 lg:gap-16 lg:py-0">
          <section className="flex flex-col justify-center lg:py-16" aria-label="Orientações">
            <div className="max-w-xl">{aside}</div>
          </section>
          <section className="flex flex-col justify-center lg:py-16">{card}</section>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center px-5 py-10">{card}</div>
      )}
      <footer className="pb-6 text-center text-xs font-light text-muted">Ambiente restrito a colaboradores autorizados · {branding.organizationName}</footer>
    </div>
  );
}

export function AuthTitle({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="display-title text-[1.6rem]">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm font-light text-muted">{subtitle}</p>}
    </div>
  );
}
