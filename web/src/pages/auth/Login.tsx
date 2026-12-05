import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { AuthLayout, AuthTitle } from "../../components/AuthLayout";
import { Alert, Button, Field, Input, PasswordInput, Spinner } from "../../components/ui";
import { api, ApiError, errorMessage, safeNext } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranding } from "../../lib/branding";

/** Motivos de recusa do login único (voltam do servidor em /entrar?sso=…). */
const SSO_MESSAGES: Record<string, string> = {
  expirado: "O link do CRM expirou. Abra de novo pelo menu Treinamentos do CRM.",
  reutilizado: "Este link do CRM já foi usado. Abra de novo pelo menu Treinamentos do CRM.",
  invalido: "Não foi possível confirmar seu acesso pelo CRM. Abra de novo pelo menu Treinamentos do CRM.",
  sem_acesso: "Seu acesso à plataforma está desativado. Fale com o administrador.",
  desligado: "O acesso pelo CRM ainda não está configurado. Fale com o administrador.",
};

export function LoginPage() {
  const { me, refresh } = useAuth();
  const { branding, loaded } = useBranding();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Banco recém-criado (sem administrador): oferece a configuração inicial.
  const setup = useQuery({ queryKey: ["setup-status"], queryFn: () => api.get<{ available: boolean }>("/api/setup/status"), staleTime: 60_000, retry: false });

  // Acesso só pelo CRM: a entrada é o menu Treinamentos. Sem motivo para parar aqui, segue direto para o CRM,
  // que abre a plataforma já logada (ou leva à LP de consórcios, para quem não está logado no CRM).
  const crmOnly = !!branding.accessViaCrmOnly && !!branding.crmEntryUrl;
  const crmLink = branding.crmEntryUrl ? `${branding.crmEntryUrl}?destino=${encodeURIComponent(next)}` : null;
  const ssoReason = params.get("sso");
  const stop = ssoReason !== null || params.has("saiu") || params.has("emergencia");
  const goToCrm = loaded && crmOnly && !stop && !me?.mfa.satisfied;
  useEffect(() => {
    if (goToCrm && crmLink) window.location.replace(crmLink);
  }, [goToCrm, crmLink]);

  if (me?.mfa.satisfied) return <Navigate to={next} replace />;
  if (!loaded && !params.has("emergencia")) {
    return (
      <AuthLayout>
        <Spinner label="Carregando…" />
      </AuthLayout>
    );
  }
  if (goToCrm) {
    return (
      <AuthLayout>
        <AuthTitle title="Abrindo pelo CRM" subtitle="Você será levado ao CRM da Vero para confirmar o acesso." />
        <Spinner label="Redirecionando…" />
      </AuthLayout>
    );
  }
  if (crmOnly && !params.has("emergencia")) {
    return (
      <AuthLayout>
        <AuthTitle
          title={ssoReason !== null ? "Não foi possível entrar" : "Você saiu"}
          subtitle={ssoReason !== null ? (SSO_MESSAGES[ssoReason] ?? SSO_MESSAGES.invalido) : `Para voltar à ${branding.platformName}, use o menu Treinamentos do CRM.`}
        />
        <a href={crmLink!} className="block">
          <Button size="lg" glow icon={ExternalLink} className="w-full">
            Abrir pelo CRM
          </Button>
        </a>
        <p className="mt-6 text-center text-xs font-light text-muted">O acesso é feito pelo menu Treinamentos do CRM, com a sua conta de lá.</p>
      </AuthLayout>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<{ status: "ok" | "mfa_required" | "mfa_setup_required" }>("/api/auth/login", { email, password });
      await refresh();
      const q = `?next=${encodeURIComponent(next)}`;
      if (res.status === "mfa_required") navigate(`/entrar/verificacao${q}`, { replace: true });
      else if (res.status === "mfa_setup_required") navigate(`/entrar/configurar-mfa${q}`, { replace: true });
      else navigate(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setPassword("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthTitle
        title={crmOnly ? "Acesso de emergência" : "Entrar"}
        subtitle={crmOnly ? "Só para administradores, quando o CRM estiver indisponível. Os demais entram pelo menu Treinamentos do CRM." : branding.loginWithCrm ? "Use o mesmo e-mail e senha do CRM da Vero." : branding.loginMessage}
      />
      {ssoReason !== null && !crmOnly && (
        <div className="mb-5">
          <Alert tone="warning">{SSO_MESSAGES[ssoReason] ?? SSO_MESSAGES.invalido}</Alert>
        </div>
      )}
      {params.get("expirou") && !error && (
        <p className="mb-5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning" role="status">
          Sua sessão expirou. Entre novamente para continuar.
        </p>
      )}
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="E-mail" htmlFor="email">
          <Input id="email" type="email" autoComplete="username" placeholder="seu@email.com.br" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-12" />
        </Field>
        <Field label="Senha" htmlFor="password">
          <PasswordInput id="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required className="h-12" />
        </Field>
        <div>
          <Link to="/recuperar-acesso" className="text-sm font-medium text-primary hover:underline">
            Esqueceu sua senha?
          </Link>
        </div>
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        <Button type="submit" size="lg" glow loading={loading} className="w-full" disabled={!email || !password}>
          Entrar
        </Button>
      </form>
      {setup.error instanceof ApiError && setup.error.code === "not_configured" && (
        <div className="mt-6">
          <Alert tone="danger" title="Plataforma ainda não configurada">
            {setup.error.message}
          </Alert>
        </div>
      )}
      {setup.data?.available && (
        <div className="mt-6">
          <Alert tone="primary" title="Plataforma ainda sem administrador">
            <Link to="/configuracao-inicial" className="font-medium text-primary hover:underline">
              Fazer a configuração inicial
            </Link>
          </Alert>
        </div>
      )}
      <div className="mt-8 text-center text-sm text-muted">
        <p>Ainda não tem acesso?</p>
        <Link to="/primeiro-acesso/manual" className="font-medium text-primary hover:underline">
          Manual de primeiro acesso e ativação por convite
        </Link>
      </div>
    </AuthLayout>
  );
}
