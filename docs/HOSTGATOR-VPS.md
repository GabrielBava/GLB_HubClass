# Vero Academy na HostGator (VPS) com o subdomínio academy.veroconsorciosbr.com.br

Este roteiro coloca a Vero Academy num **Servidor VPS da HostGator**, no endereço `https://academy.veroconsorciosbr.com.br`, ligada ao CRM que já está no ar. Com a integração:
- o menu **Treinamentos** do CRM abre a Academy já logada;
- quem não está logado no CRM vai para a LP;
- os avisos da Academy aparecem no sino do CRM.

> **Já tem a VPS da Locaweb com o WhatsApp Lite do CRM?** Siga [`VPS-LOCAWEB.md`](VPS-LOCAWEB.md): a Academy entra na mesma VPS, sem contratar outra. O instalador é o mesmo e percebe sozinho o conector.

## Antes de começar: qual plano da HostGator

| Plano | Serve para a Academy? |
| --- | --- |
| Hospedagem de sites (planos com cPanel: P, M, Turbo…) | **Não.** Esses planos rodam sites em PHP com MySQL. A Academy precisa de Node.js e PostgreSQL rodando o tempo todo. |
| **Servidor VPS** | **Sim.** Escolha **Ubuntu 24.04** (ou 22.04), com pelo menos **2 GB de memória** e 40 GB de disco. O cPanel não é necessário. |

Se você já tem um plano de hospedagem de sites para o site da Vero, ele continua como está. A VPS é só para a Academy.

## 1. Contrate a VPS e anote o IP

Ao contratar, escolha **Ubuntu 24.04** e defina a senha do usuário `root`. Depois da ativação, a HostGator envia o **endereço IP** da VPS. Anote, você vai usar nos próximos passos.

## 2. Aponte o subdomínio para a VPS (DNS)

Crie um registro **A** com nome `academy` apontando para o IP da VPS. Onde criar depende de onde fica o DNS do domínio `veroconsorciosbr.com.br`:

- **DNS na HostGator** (o caso mais comum quando o domínio ou o site estão lá):
  1. Abra o cPanel da hospedagem do domínio e entre em **Domínios → Editor de Zona** (*Zone Editor*).
  2. Clique em **Gerenciar** ao lado de `veroconsorciosbr.com.br`, depois em **+ Adicionar registro**.
  3. Preencha: tipo **A**, nome `academy`, endereço *o IP da VPS*, TTL 14400.
- **DNS na Vercel** (se os servidores de DNS do domínio são `ns1.vercel-dns.com`): em **Vercel → Domains → veroconsorciosbr.com.br**, adicione o registro A `academy` → IP da VPS.

Não sabe onde fica o DNS? Veja em registro.br, em **Servidores DNS** do domínio: `*.hostgator.com.br` indica a HostGator, e `*.vercel-dns.com` indica a Vercel.

A propagação costuma levar de alguns minutos a 1 hora. Para conferir, rode `ping academy.veroconsorciosbr.com.br`: a resposta deve mostrar o IP da VPS.

## 3. Gere o segredo compartilhado com o CRM

É uma senha longa que o CRM e a Academy usam para confiar um no outro. Gere uma vez e guarde. Ela vai **igual** nos dois.

```bash
openssl rand -base64 48
```

## 4. Instale a Academy na VPS

Acesse a VPS pelo terminal (no Windows, pelo PowerShell ou pelo PuTTY):

```bash
ssh root@IP-DA-VPS
```

E rode, trocando o segredo:

```bash
apt-get update && apt-get install -y git
git clone https://github.com/GabrielBava/GLB_HubClass /opt/vero-academy
cd /opt/vero-academy
DOMINIO=academy.veroconsorciosbr.com.br \
CRM_URL=https://crm.veroconsorciosbr.com.br \
CRM_ACADEMY_SECRET='COLE-AQUI-O-SEGREDO-DO-PASSO-3' \
bash deploy/vps/instalar.sh
```

O instalador leva de 5 a 10 minutos e faz tudo sozinho:
- instala o Node.js 22, o PostgreSQL e o Caddy, que gera e renova o certificado HTTPS automaticamente;
- cria o banco com uma senha própria;
- gera os segredos da plataforma em `/etc/vero-academy.env`, um arquivo que só o root lê;
- compila o sistema e cria as tabelas;
- deixa o serviço ligado: ele sobe com a máquina e reinicia se cair;
- agenda o backup diário.

No fim, ele mostra o diagnóstico e os próximos passos.

O HTTPS só fica ativo quando o DNS do passo 2 já aponta para a VPS. Se você instalou antes disso, o Caddy tenta de novo sozinho.

## 5. Ligue o CRM à Academy (Vercel do CRM)

No projeto do CRM na Vercel, em **Settings → Environment Variables** (Production e Preview), cadastre:

| Variável | Valor |
| --- | --- |
| `ACADEMY_URL` | `https://academy.veroconsorciosbr.com.br` |
| `CRM_ACADEMY_SECRET` | **o mesmo** segredo do passo 3 |

Depois:
1. Coloque no ar a versão do CRM com a integração. Ela está no branch `claude/magical-lamport-rv0j50` do repositório do CRM e precisa entrar no branch que a Vercel publica.
2. Faça **Redeploy**.

## 6. Teste

1. Abra `https://academy.veroconsorciosbr.com.br/api/health`. O esperado é `"database": "ok"`, `"crm": "ok"`, `"crmSso": true` e `"crmOnlyAccess": true`.
2. Entre no CRM e clique em **Treinamentos**: a Academy abre numa nova guia, já logada.
   - O primeiro administrador do CRM que entrar vira administrador da Academy.
   - Administradores e gestores configuram a verificação em duas etapas no primeiro acesso, com um aplicativo autenticador.
3. Numa janela anônima, abra `https://academy.veroconsorciosbr.com.br`. Sem login no CRM, você vai para a LP de consórcios.

## Dia a dia

| Tarefa | Comando (na VPS, como root) |
| --- | --- |
| Ver se está rodando | `systemctl status vero-academy` |
| Ver os registros (erros) | `journalctl -u vero-academy -f` |
| Atualizar para a versão mais recente do GitHub | `bash /opt/vero-academy/deploy/vps/atualizar.sh` (faz backup antes) |
| Backup na hora | `bash /opt/vero-academy/deploy/vps/backup.sh` |
| Alterar configurações (e-mail SMTP etc.) | edite `/etc/vero-academy.env` e rode `systemctl restart vero-academy` |

**Backups:** todo dia às 3h17, em `/var/backups/vero-academy`. Cada backup tem o banco e os arquivos enviados (apostilas, capas e anexos) e fica guardado por 14 dias.
- Copie essa pasta para fora da VPS de tempos em tempos, por exemplo com `scp` para o seu computador.
- Ative também o backup da própria HostGator, se o plano oferecer.

**Restaurar um backup:**
```bash
systemctl stop vero-academy
sudo -u postgres pg_restore --clean --if-exists -d academy /var/backups/vero-academy/banco-AAAAMMDD-HHMM.dump
tar -C /var/lib/vero-academy -xzf /var/backups/vero-academy/arquivos-AAAAMMDD-HHMM.tar.gz
systemctl start vero-academy
```

**Apostilas em Word:** por padrão, as apostilas entram em PDF. Para converter `.docx` automaticamente, rode o instalador de novo com `WORD=1` na frente; isso instala o LibreOffice, cerca de 600 MB.

**Acesso de emergência:** com o CRM fora do ar, administradores entram em `https://academy.veroconsorciosbr.com.br/entrar?emergencia=1`. Antes de mais nada, crie uma senha para isso:
1. rode o instalador de novo com `BOOTSTRAP_ADMIN_EMAIL=... BOOTSTRAP_ADMIN_PASSWORD=...` (só funciona enquanto não houver administrador);
2. ou, já como administrador, gere um link de redefinição de senha para você em **Usuários e convites**.

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| O navegador diz que o site não é seguro, ou não abre | O DNS ainda não aponta para a VPS. Confira com `ping academy.veroconsorciosbr.com.br` e aguarde a propagação. O Caddy emite o certificado sozinho em seguida. |
| `/api/health` mostra `"crm": "sem resposta"` | Confira `CRM_URL` em `/etc/vero-academy.env` e se o CRM está no ar. Depois rode `systemctl restart vero-academy`. |
| Treinamentos abre "Não foi possível entrar" | O `CRM_ACADEMY_SECRET` está diferente no CRM e aqui. Corrija um dos dois: no CRM, faça Redeploy; aqui, rode `systemctl restart vero-academy`. |
| Treinamentos abre a página antiga do CRM | Faltam `ACADEMY_URL` ou `CRM_ACADEMY_SECRET` no CRM, ou o Redeploy não foi feito. |
| Erro ao instalar: "este instalador é para Ubuntu" | A VPS foi criada com outro sistema, como AlmaLinux. Reinstale a VPS com Ubuntu 24.04 pelo painel da HostGator. |
