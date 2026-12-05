import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import {
  Bell,
  ChevronDown,
  BookMarked,
  BookOpen,
  Building,
  ChartColumn,
  ClipboardCheck,
  FileQuestion,
  FolderTree,
  GraduationCap,
  HelpCircle,
  Home,
  Inbox,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  NotebookPen,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  TrendingUp,
  User,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { ROLE_LABEL } from "../../../shared/domain";
import { api } from "../lib/api";
import { useAuth, useMe } from "../lib/auth";
import { useBranding } from "../lib/branding";
import { relativeTime } from "../lib/format";
import { useApi } from "../lib/hooks";
import { Brand } from "./Brand";
import { Avatar, cx } from "./ui";
import { useQueryClient } from "@tanstack/react-query";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

function useNavSections() {
  const me = useMe();
  const role = me.user.role;
  const sections: { title: string; items: NavItem[] }[] = [
    {
      title: "Aprender",
      items: [
        { to: "/", label: "Início", icon: Home, end: true },
        { to: "/areas", label: "Áreas de conhecimento", icon: GraduationCap },
        { to: "/trilhas", label: "Catálogo de trilhas", icon: BookOpen },
        { to: "/anotacoes", label: "Minhas anotações", icon: NotebookPen },
        { to: "/minha-evolucao", label: "Minha evolução", icon: TrendingUp },
        { to: "/biblioteca", label: "Biblioteca", icon: Library },
      ],
    },
  ];
  if (role === "leader" || role === "admin") {
    sections.push({
      title: "Liderança",
      items: [
        { to: "/lider", label: "Painel do líder", icon: LayoutDashboard, end: true },
        { to: "/lider/validacoes", label: "Validações", icon: ClipboardCheck },
        { to: "/lider/duvidas", label: "Dúvidas das trilhas", icon: MessagesSquare },
        { to: "/lider/solicitacoes", label: "Solicitações", icon: Inbox },
      ],
    });
  }
  if (role === "admin") {
    sections.push({
      title: "Conteúdo",
      items: [
        { to: "/admin/conteudos", label: "Áreas e trilhas", icon: FolderTree },
        { to: "/admin/questoes", label: "Banco de questões", icon: FileQuestion },
      ],
    });
  }
  if (role === "admin") {
    sections.push({
      title: "Administração",
      items: [
        { to: "/admin", label: "Painel administrativo", icon: ChartColumn, end: true },
        { to: "/admin/usuarios", label: "Usuários e convites", icon: Users },
        { to: "/admin/organizacao", label: "Organização", icon: Building },
        { to: "/admin/permissoes", label: "Permissões", icon: ShieldCheck },
        { to: "/admin/relatorios", label: "Relatórios", icon: TrendingUp },
        { to: "/admin/auditoria", label: "Auditoria", icon: ScrollText },
        { to: "/admin/seguranca", label: "Segurança", icon: Shield },
        { to: "/admin/biblioteca", label: "Gestão da biblioteca", icon: BookMarked },
        { to: "/admin/configuracoes", label: "Configurações", icon: Settings },
      ],
    });
  }
  return sections;
}

// Item do menu como no CRM: texto em névoa (ou azul-noite) levemente apagado; o ativo ganha fundo suave e sombra.
const navItemClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    "group flex items-center gap-[11px] rounded-[12px] px-3 py-2 text-[13px] leading-tight transition",
    isActive ? "bg-active font-medium text-fg shadow-soft" : "text-fg/85 hover:bg-pill hover:text-fg",
  );

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const sections = useNavSections();
  return (
    <nav aria-label="Navegação principal" className="flex h-full flex-col">
      <div className="px-[18px] pb-4 pt-5">
        <Link to="/" onClick={onNavigate} aria-label="Ir para o início" className="block">
          <Brand size="sm" />
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-6 scrollbar-thin">
        {sections.map((s, i) => (
          <div key={s.title}>
            <p className={cx("nav-group mx-3 mb-1.5", i === 0 ? "mt-1" : "mt-5")}>{s.title}</p>
            <ul className="space-y-[3px]">
              {s.items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} onClick={onNavigate} className={navItemClass}>
                    {({ isActive }) => (
                      <>
                        <item.icon className={cx("h-[18px] w-[18px] shrink-0", isActive ? "text-fg" : "text-icon opacity-85")} strokeWidth={1.7} aria-hidden />
                        {item.label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border-soft px-3 py-3">
        <NavLink to="/ajuda" onClick={onNavigate} className={navItemClass}>
          <HelpCircle className="h-[18px] w-[18px] text-icon opacity-85" strokeWidth={1.7} aria-hidden />
          Ajuda e suporte
        </NavLink>
      </div>
    </nav>
  );
}

function Popover({ button, children, label, buttonClassName }: { button: (open: boolean) => ReactNode; children: (close: () => void) => ReactNode; label: string; buttonClassName?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        data-tooltip={label}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "border border-glass-border bg-pill text-fg transition hover:bg-pill-active",
          buttonClassName ?? "grid h-10 w-10 place-items-center rounded-full",
          open && "bg-pill-active",
        )}
      >
        {button(open)}
      </button>
      {open && <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-[18px] border border-glass-border bg-card shadow-float">{children(() => setOpen(false))}</div>}
    </div>
  );
}

interface NotificationList {
  unread: number;
  items: { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }[];
}

function NotificationsBell() {
  const { data } = useApi<NotificationList>("/api/notifications", { refetchInterval: 60_000 });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const unread = data?.unread ?? 0;
  return (
    <Popover
      label={`Notificações${unread ? ` (${unread} não lidas)` : ""}`}
      button={() => (
        <span className="relative block">
          <Bell className="h-[18px] w-[18px]" strokeWidth={1.7} />
          {unread > 0 && <span className="absolute -right-2.5 -top-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold text-[var(--shell)]">{unread > 9 ? "9+" : unread}</span>}
        </span>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between border-b border-border-soft px-4 py-3">
            <p className="font-heading font-semibold">Notificações</p>
            {unread > 0 && (
              <button
                className="text-xs text-primary hover:underline"
                onClick={async () => {
                  await api.post("/api/notifications/read-all");
                  await qc.invalidateQueries({ queryKey: ["/api/notifications"] });
                }}
              >
                Marcar todas como lidas
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {(data?.items ?? []).slice(0, 8).map((n) => (
              <li key={n.id}>
                <button
                  className={cx("w-full border-b border-border-soft px-4 py-3 text-left hover:bg-active", !n.readAt && "bg-pill")}
                  onClick={async () => {
                    close();
                    if (!n.readAt) {
                      await api.post(`/api/notifications/${n.id}/read`);
                      void qc.invalidateQueries({ queryKey: ["/api/notifications"] });
                    }
                    if (n.link) navigate(n.link);
                  }}
                >
                  <p className="text-sm font-medium">{n.title}</p>
                  {n.body && <p className="line-clamp-2 text-xs font-light text-muted">{n.body}</p>}
                  <p className="mt-0.5 text-[11px] font-light text-muted">{relativeTime(n.createdAt)}</p>
                </button>
              </li>
            ))}
            {!data?.items.length && <li className="px-4 py-6 text-center text-sm text-muted">Nenhuma notificação por enquanto.</li>}
          </ul>
          <Link to="/notificacoes" onClick={close} className="block px-4 py-2.5 text-center text-sm font-medium text-primary hover:bg-active">
            Ver todas
          </Link>
        </div>
      )}
    </Popover>
  );
}

/** Tema em pílulas "Claro | Escuro", como no CRM. Sem escolha, vale o padrão da plataforma. */
function ThemeToggle() {
  const { setTheme, isDark } = useBranding();
  const options = [
    { id: "light" as const, label: "Claro", icon: Sun, active: !isDark },
    { id: "dark" as const, label: "Escuro", icon: Moon, active: isDark },
  ];
  return (
    <div className="inline-grid grid-cols-2 gap-0.5 rounded-full border border-glass-border bg-pill p-[3px]" role="group" aria-label="Tema de cores">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.active}
          onClick={() => setTheme(o.id)}
          className={cx(
            "flex h-[30px] items-center justify-center gap-1.5 rounded-full px-3 text-xs transition",
            o.active ? "bg-pill-active font-medium text-fg shadow-soft" : "text-muted hover:text-fg",
          )}
        >
          <o.icon className="h-3.5 w-3.5" aria-hidden />
          <span className="max-sm:sr-only">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function UserMenu() {
  const me = useMe();
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <Popover
      label="Menu do usuário"
      buttonClassName="flex h-10 items-center gap-2.5 rounded-full py-1 pl-1 pr-1 sm:pr-3"
      button={() => (
        <>
          <Avatar name={me.user.name} size={32} />
          <span className="hidden min-w-0 text-left leading-tight sm:block">
            <span className="block max-w-[160px] truncate text-[13px] font-semibold">{me.user.name}</span>
            <span className="block max-w-[160px] truncate text-[11px] font-light text-muted">{me.user.jobTitle || ROLE_LABEL[me.user.role]}</span>
          </span>
          <ChevronDown className="hidden h-4 w-4 text-muted sm:block" aria-hidden />
        </>
      )}
    >
      {(close) => (
        <div>
          <div className="border-b border-border-soft px-4 py-3">
            <p className="truncate font-medium">{me.user.name}</p>
            <p className="truncate text-xs text-muted">{me.user.email}</p>
            <p className="mt-1 text-xs text-muted">
              {ROLE_LABEL[me.user.role]} · {me.user.code}
            </p>
          </div>
          <ul className="p-1.5">
            <li>
              <Link to="/perfil" onClick={close} className="flex items-center gap-2.5 rounded-[12px] px-3 py-2 text-[13px] hover:bg-active">
                <User className="h-4 w-4" aria-hidden /> Meu perfil e segurança
              </Link>
            </li>
            <li>
              <Link to="/ajuda" onClick={close} className="flex items-center gap-2.5 rounded-[12px] px-3 py-2 text-[13px] hover:bg-active">
                <HelpCircle className="h-4 w-4" aria-hidden /> Ajuda
              </Link>
            </li>
            <li>
              <button
                onClick={async () => {
                  close();
                  await logout();
                  navigate("/entrar?saiu=1", { replace: true });
                }}
                className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-[13px] text-danger hover:bg-active"
              >
                <LogOut className="h-4 w-4" aria-hidden /> Sair
              </button>
            </li>
          </ul>
        </div>
      )}
    </Popover>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMobileOpen(false);
    document.getElementById("conteudo")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="relative min-h-screen lg:p-[14px]">
      <a href="#conteudo" className="skip-link rounded-lg bg-btn px-3 py-2 text-btn-fg">
        Pular para o conteúdo
      </a>
      {/* Moldura de vidro do CRM: camada decorativa atrás do conteúdo (fora dele, para não prender janelas e menus fixos). */}
      <div aria-hidden className="app-frame pointer-events-none absolute inset-[14px] hidden lg:block" />
      {/* Menu lateral flutuante dentro da moldura. */}
      <aside className="no-print fixed bottom-[28px] left-[28px] top-[28px] z-40 hidden w-[248px] overflow-hidden rounded-[20px] border border-border bg-sidebar shadow-card lg:block">
        <Sidebar />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-[var(--veil)] backdrop-blur-[6px]" onClick={() => setMobileOpen(false)} />
          <aside className="absolute bottom-0 left-0 top-0 w-[260px] max-w-[85vw] overflow-hidden rounded-r-[20px] border border-border bg-sidebar shadow-float">
            <button onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 rounded-full p-1.5 text-muted hover:bg-pill hover:text-fg" aria-label="Fechar menu">
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}
      <div className="relative lg:pl-[276px]">
        {/* Barra do topo: fixa só no celular; no computador rola com a página, sem cortar a luz do fundo. */}
        <header className="no-print relative z-30 flex h-16 items-center gap-2 px-3 max-lg:sticky max-lg:top-0 max-lg:bg-[color-mix(in_oklab,var(--shell)_82%,transparent)] max-lg:backdrop-blur-md sm:px-4 lg:h-[72px] lg:pr-6 lg:pt-2">
          <button className="grid h-10 w-10 place-items-center rounded-full border border-glass-border bg-pill text-fg hover:bg-pill-active lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-[18px] w-[18px]" />
          </button>
          <div className="min-w-0 lg:hidden">
            <Brand size="sm" product={false} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <NotificationsBell />
            <UserMenu />
          </div>
        </header>
        <main id="conteudo" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 pb-10 pt-4 outline-none sm:px-6 lg:pl-3 lg:pr-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
