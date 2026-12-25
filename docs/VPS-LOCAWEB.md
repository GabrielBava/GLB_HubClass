# Vero Academy na VPS da Locaweb (junto do WhatsApp Lite do CRM)

Este roteiro coloca a Vero Academy em `https://academy.veroconsorciosbr.com.br`, **na mesma VPS da Locaweb** que já roda o conector do WhatsApp Lite (e o n8n, se instalado).

**Como fica na VPS:**
- A Academy entra no mesmo Docker do conector, atrás do mesmo Caddy que já gera o HTTPS do WhatsApp.
- Ela tem banco de dados próprio, separado do conector e do n8n.
- Nada do WhatsApp é desligado. Antes de mexer nos arquivos do conector, o instalador guarda uma cópia; se algo não validar, ele volta a cópia sozinho.

**Depois de ligada ao CRM:**
- O menu **Treinamentos** do CRM abre a Academy numa nova guia, já logada com a mesma conta do CRM.
- Quem não está logado no CRM vai para a LP de consórcios.
- Ninguém de fora entra: o acesso existe só para quem está ativo no CRM e tem o módulo Treinamentos.
- Perfil (administrador, líder ou colaborador), equipe, liderança e cargo vêm do CRM e se atualizam sozinhos.
- Desativar alguém no CRM tranca o acesso à Academy na hora.
- As dúvidas dos colaboradores aparecem no sino do CRM.

## Antes de começar

Você vai precisar de:
- acesso à VPS da Locaweb como `root`, o mesmo usado para instalar o conector;
- o painel da **HostGator** (cPanel), onde fica o DNS do domínio `veroconsorciosbr.com.br`;
- acesso ao projeto do CRM na **Vercel**.

**Memória da VPS:** com o conector, o n8n e a Academy juntos, use o plano de **2 GB** ou mais.
- Para ver quanto a VPS tem, entre nela e rode `free -m`. A linha `Mem:` mostra o total em MB.
- Com 1 GB, a Academy funciona usando a memória de troca que o conector criou. Mas a instalação fica lenta, e o n8n pode ficar apertado.
- Para subir o plano, use o painel da Locaweb. O IP da VPS continua o mesmo.

## 1. Aponte o subdomínio para a VPS (DNS na HostGator)

Use **o mesmo IP** da VPS que você usou para `whatsapp.veroconsorciosbr.com.br`.

1. Abra o cPanel da HostGator e entre em **Domínios → Editor de Zona** (*Zone Editor*).
2. Ao lado de `veroconsorciosbr.com.br`, clique em **+ Registro A** (ou em "Gerenciar" › "Adicionar registro").
3. Preencha:
   - nome: `academy`;
   - endereço: o IP da VPS da Locaweb;
   - TTL: 14400.
4. Salve.

A propagação costuma levar de alguns minutos a 1 hora. Você pode seguir para o passo 2 sem esperar: o HTTPS sai sozinho quando o DNS propagar.

## 2. Instale a Academy na VPS

1. **Entre na VPS:**
   - no **Windows**, abra o **PowerShell**; no **Mac**, abra o **Terminal**;
   - digite `ssh root@IP-DA-VPS`, trocando `IP-DA-VPS` pelo IP;
   - digite a senha do root. Ela não aparece enquanto você digita; é normal.
2. **Cole os comandos abaixo** e aperte Enter:
   ```
   apt-get install -y git
   git clone https://github.com/GabrielBava/GLB_HubClass /opt/vero-academy
   cd /opt/vero-academy
   DOMINIO=academy.veroconsorciosbr.com.br CRM_URL=https://crm.veroconsorciosbr.com.br bash deploy/vps/instalar.sh
   ```
   O console pelo site da Locaweb às vezes não aceita colar. Nesse caso, digite os comandos um de cada vez.
3. **Espere de 10 a 20 minutos.** A compilação deixa a tela parada por alguns minutos; é normal.

   O instalador percebe sozinho que o conector está na VPS e faz tudo:
   - baixa o Node.js e o PostgreSQL;
   - cria o banco da Academy com uma senha própria;
   - gera os segredos;
   - compila o sistema;
   - liga a Academy no Caddy do conector;
   - agenda o backup diário.
4. **No fim aparece um quadro** como este:
   ```
   Cadastre na Vercel do CRM (Settings > Environment Variables, Production) e faça Redeploy:
     ACADEMY_URL=https://academy.veroconsorciosbr.com.br
     CRM_ACADEMY_SECRET=(um segredo longo)
   ```
   **Copie os dois valores** para usar no passo 3.
   - O segredo foi gerado e guardado na VPS.
   - Para ver de novo, entre na VPS e rode `vero-academy dados`.
   - Não mande esse segredo por WhatsApp ou e-mail. Ele só vai para a Vercel.

Se aparecer "ainda não respondeu", quase sempre é o DNS do passo 1 que ainda não propagou. Espere; não precisa rodar de novo.

## 3. Ligue o CRM à Academy (Vercel do CRM)

1. Na Vercel, abra o projeto do CRM e vá em **Settings → Environment Variables**.
2. Cadastre as duas variáveis do quadro do passo 2, em **Production** (e em Preview, se você usa):

   | Variável | Valor |
   | --- | --- |
   | `ACADEMY_URL` | `https://academy.veroconsorciosbr.com.br` |
   | `CRM_ACADEMY_SECRET` | o segredo mostrado pelo instalador |

3. Coloque no ar a versão do CRM com a integração:
   - ela está no branch `claude/magical-lamport-rv0j50` do repositório do CRM;
   - esse branch precisa entrar no branch que a Vercel publica.
4. Faça **Redeploy**.

## 4. Teste

1. Abra `https://academy.veroconsorciosbr.com.br/api/health`. O esperado é:
   - `"database": "ok"` e `"crm": "ok"`;
   - `"crmSso": true` e `"crmOnlyAccess": true`.
2. Entre no CRM com a sua conta de **administrador** e clique em **Treinamentos**. A Academy abre numa nova guia, já logada.
   - O primeiro administrador do CRM que entrar vira administrador da Academy.
   - Administradores e gestores configuram a verificação em duas etapas no primeiro acesso, com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou outro).
3. Na Academy, abra **Usuários e convites** e clique em **Atualizar do CRM**. Todos os colaboradores ativos do CRM aparecem com o selo **CRM**, com a equipe e o perfil certos.
4. Numa janela anônima, abra `https://academy.veroconsorciosbr.com.br`. Sem login no CRM, você vai para a LP de consórcios.

Pronto: agora é cadastrar os conteúdos.
- Em **Áreas e trilhas**, crie as áreas e as trilhas, com capa.
- Dentro de cada trilha, adicione apostilas em PDF, vídeos, áudios, links e textos.
- Em **Permissões**, libere as trilhas por equipe, cargo, perfil ou pessoa. Na aba **Atribuição em massa**, você envia uma trilha a um grupo inteiro.
- Em **Gestão da biblioteca**, publique materiais de consulta avulsos.

## Dia a dia (na VPS, como root)

| Tarefa | Comando |
| --- | --- |
| Ver se está rodando | `vero-academy situacao` |
| Ver os registros (erros), ao vivo | `vero-academy registros` (Ctrl+C para sair) |
| Ver o endereço e o segredo para a Vercel | `vero-academy dados` |
| Atualizar para a versão mais recente do GitHub | `vero-academy atualizar` |
| Backup na hora | `vero-academy backup` |
| Reiniciar | `vero-academy reiniciar` |
| Ligar a Academy de novo no Caddy do conector | `vero-academy religar` |

**Atualizar:** antes de tudo, `vero-academy atualizar` faz um backup. Se a versão nova não compilar, ele volta sozinho para a versão anterior, e a Academy continua no ar.

**Se você rodar de novo o instalador do WhatsApp:**
- Com a versão atual do CRM, ele mantém a Academy.
- Com uma versão do CRM anterior a esta integração, ele pode desligar a Academy do Caddy. Nesse caso, rode `vero-academy religar` em seguida; banco, arquivos e segredos são mantidos.

**Backups:** todo dia às 3h17, em `/var/backups/vero-academy`.
- Cada backup tem o banco e os arquivos enviados (apostilas, capas e anexos) e fica guardado por 14 dias.
- Copie essa pasta para fora da VPS de tempos em tempos, por exemplo com `scp root@IP-DA-VPS:/var/backups/vero-academy/* .` no seu computador.

**Restaurar um backup** (troque `AAAAMMDD-HHMM` pela data do arquivo):
```bash
cd /opt/vero-whatsapp
docker compose stop academy
docker compose exec -T academy-db pg_restore -U academy -d academy --clean --if-exists < /var/backups/vero-academy/banco-AAAAMMDD-HHMM.dump
docker compose run --rm --no-deps -T --entrypoint tar academy -C /data -xzf - < /var/backups/vero-academy/arquivos-AAAAMMDD-HHMM.tar.gz
docker compose start academy
```

**Alterar configurações** (por exemplo, e-mail SMTP):
1. Acrescente as variáveis no fim de `/opt/vero-whatsapp/academy.env`. Exemplo: `SMTP_HOST=...`.
2. Rode `vero-academy religar`. As variáveis extras são mantidas.

**Acesso de emergência:** com o CRM fora do ar, administradores entram em `https://academy.veroconsorciosbr.com.br/entrar?emergencia=1`. Antes, crie uma senha para isso:
- já como administrador, gere um link de redefinição de senha para você em **Usuários e convites**; ou
- antes do primeiro acesso, rode o instalador de novo com `BOOTSTRAP_ADMIN_EMAIL=... BOOTSTRAP_ADMIN_PASSWORD=...` na frente. Isso só funciona enquanto não houver administrador.

## Problemas comuns

| Sintoma | O que fazer |
| --- | --- |
| O navegador diz que o site não é seguro, ou não abre | O DNS ainda não aponta para a VPS. No seu computador, rode `ping academy.veroconsorciosbr.com.br` e confira o IP. O certificado sai sozinho em seguida. |
| `/api/health` mostra `"crm": "sem resposta"` | Confira se o CRM está no ar e se `CRM_URL` em `/opt/vero-whatsapp/academy.env` está certo. Para corrigir, rode o instalador de novo com o `CRM_URL=` certo. |
| Treinamentos abre "Não foi possível entrar" | O segredo está diferente no CRM e aqui. Rode `vero-academy dados`, copie o `CRM_ACADEMY_SECRET` para a Vercel e faça Redeploy. |
| Treinamentos abre a página antiga do CRM | Faltam as variáveis na Vercel, o Redeploy não foi feito, ou a versão do CRM com a integração ainda não está no ar. |
| Entrei como líder, não como administrador | O perfil vem do CRM: a sua conta lá precisa ser de **administrador**. |
| A instalação parou com "falta de memória" ou ficou muito lenta | Suba a VPS para 2 GB no painel da Locaweb e rode o instalador de novo. |
| O WhatsApp parou depois da instalação | Rode `vero-whatsapp situacao`. As cópias dos arquivos do conector anteriores à Academy ficam em `/opt/vero-whatsapp/*.antes-da-academy-*`. Se precisar, fale com o suporte antes de apagar qualquer coisa. |
