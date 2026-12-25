# Publicar a Vero Academy na Vercel

Este guia leva a plataforma do repositório para o ar na Vercel. Ao final, ela fica com:
- banco PostgreSQL da Neon;
- armazenamento privado de arquivos no Vercel Blob;
- uma rotina diária;
- o banco **vazio**: o primeiro administrador é criado por você e os materiais entram pelo painel (veja `docs/PUBLICAR-MATERIAIS.md`).

Nenhum dado fictício vai para produção. O seed de demonstração só roda em desenvolvimento e é recusado em produção.

## Antes de começar

- **Plano da Vercel.** O plano Hobby é só para uso pessoal e não comercial. Uma plataforma corporativa precisa do plano **Pro**.
- **Repositório.** O repositório `GLB_HubClass` precisa estar no GitHub. Hoje ele tem uma única branch, `claude/magical-lamport-rv0j50`, e é ela que a Vercel publica como produção. Se depois for criada uma branch `main`, ajuste em **Settings → Git → Production Branch**.
- **Segredos.** Gere três valores aleatórios e guarde-os num cofre de senhas. Este comando gera um valor por vez:

  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  ```

  - `APP_SECRET`: protege as chaves de verificação em duas etapas. **Não troque depois**, porque isso invalida as chaves já cadastradas.
  - `CRON_SECRET`: autoriza a rotina diária.
  - `SETUP_TOKEN`: código de uso único para criar o primeiro administrador.

## Passo a passo

### 1. Importar o projeto

1. Entre em [vercel.com](https://vercel.com) com a conta do GitHub, em **Continue with GitHub**. Se já tiver conta, conecte o GitHub em **Account Settings → Authentication**.
2. No painel, clique em **Add New… → Project**.
3. Em **Import Git Repository**, encontre `GLB_HubClass` e clique em **Import**. Se ele não aparecer:
   - clique em **Adjust GitHub App Permissions** (ou **Configure GitHub App**);
   - no GitHub, em *Repository access*, marque `GabrielBava/GLB_HubClass` e salve;
   - volte para a Vercel; o repositório passa a aparecer na lista.
4. Na tela **Configure Project**:
   - **Project Name**: por exemplo `life-class`; vira o endereço `life-class.vercel.app`;
   - **Framework Preset**: **Other**;
   - **Root Directory**: deixe `./`;
   - **Build and Output Settings**: não altere. O `vercel.json` já define a instalação (`npm ci`), o build (`npm run vercel-build`), a pasta da interface (`dist/web`), a função da API (`api/index.js`), a rotina diária e os cabeçalhos de segurança;
   - **Environment Variables**: dá para cadastrar aqui `APP_SECRET`, `CRON_SECRET` e `SETUP_TOKEN` (veja o passo 4) ou depois, em Settings.
5. Clique em **Deploy**. O primeiro deploy termina mesmo sem banco. Ao abrir o site, a tela de login avisa "Plataforma ainda não configurada" e lista o que falta. Siga os passos 2 a 5.

### 2. Banco de dados (Neon)

1. No projeto, abra **Storage → Create Database → Neon (Serverless Postgres)**.
2. Escolha a região **mais próxima do Brasil** disponível e conecte ao projeto, nos ambientes Production, Preview e Development.
3. A integração cria as variáveis `DATABASE_URL` (com pooler) e `DATABASE_URL_UNPOOLED`.

O build aplica as migrações automaticamente, pela conexão direta. Sem banco conectado, o build apenas avisa e segue. Ative o **Preview Branching** da Neon se quiser que as prévias usem uma cópia isolada do banco.

### 3. Armazenamento de arquivos (Vercel Blob privado)

1. Abra **Storage → Create → Blob**.
2. Em **Access**, escolha **Private**. Esse modo não pode ser alterado depois. Uma loja pública deixaria as apostilas acessíveis por link e não deve ser usada.
3. Conecte a loja **somente ao ambiente Production**. Para testar prévias, crie uma segunda loja privada e conecte só ao Preview. Assim, uma prévia nunca grava na loja de produção.

A plataforma detecta a Vercel e usa o Blob privado sozinha. A credencial vem da integração: OIDC do projeto ou `BLOB_READ_WRITE_TOKEN`.

### 4. Variáveis de ambiente

Abra **Settings → Environment Variables** e cadastre:

| Variável | Valor | Ambientes |
| --- | --- | --- |
| `APP_SECRET` | segredo gerado (48 bytes) | Production (e outro valor em Preview) |
| `CRON_SECRET` | segredo gerado | Production |
| `SETUP_TOKEN` | segredo gerado | Production |
| `APP_ORIGIN` | `https://seu-dominio.com.br`, só com domínio próprio | Production |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | e-mail corporativo (Google Workspace, Microsoft 365, Resend…) | Production |
| `CLAMAV_HOST`, `CLAMAV_PORT` | antivírus externo, opcional | Production |
| `CRM_URL` | endereço do CRM da Vero (ex.: `https://crm.veroconsorciosbr.com.br`) | Production e Preview |
| `CRM_ACADEMY_SECRET` | segredo compartilhado com o CRM, o **mesmo valor** nos dois projetos (`openssl rand -base64 48`): login único pelo menu Treinamentos e avisos no sino do CRM | Production e Preview |

Sem `APP_ORIGIN`, vale o domínio de produção da Vercel (`seu-projeto.vercel.app`).

Sem SMTP, a plataforma funciona normalmente. Os links de convite e de redefinição de senha aparecem para o administrador enviar por um canal seguro.

### 5. Publicar de novo

Variáveis novas e bancos conectados só valem para os **próximos** deploys. Abra **Deployments**, clique nos três pontos do deploy mais recente e escolha **Redeploy**.

O build segue esta ordem:
1. verifica os tipos;
2. compila a interface e o servidor;
3. cria as tabelas no Neon.

Para conferir, abra o log do build e procure "Migrações aplicadas (PostgreSQL)". Se aparecer "AVISO: banco de dados não conectado", o Neon do passo 2 não está ligado ao ambiente desse deploy (Production ou Preview).

### 6. Primeiro administrador

Há duas formas. Escolha uma.

**A. Pelas variáveis de ambiente, criado no próprio deploy.**
1. Em **Settings → Environment Variables** (ambiente Production), cadastre:
   - `BOOTSTRAP_ADMIN_EMAIL`: o e-mail do administrador;
   - `BOOTSTRAP_ADMIN_PASSWORD`: a senha inicial, com pelo menos 10 caracteres, letras e números. Marque como **Sensitive**;
   - `BOOTSTRAP_ADMIN_NAME`: opcional; sem ele, o nome sai do e-mail.
2. Faça **Redeploy**. Logo após criar as tabelas, o build cria o administrador já ativo. No log aparece "Administrador … criado". Se a senha não seguir toda a política (por exemplo, por ter datas), o log mostra um aviso.
3. Entre com esse e-mail e senha. No primeiro login, a plataforma pede a verificação em duas etapas.
4. Depois do primeiro login, **apague as variáveis `BOOTSTRAP_ADMIN_*`**. Elas só agem enquanto não existe administrador, então os próximos deploys não mudam nada, mas não precisam ficar guardadas.

**B. Pela tela de configuração inicial.**

1. Abra `https://seu-projeto.vercel.app/configuracao-inicial`. A tela de login também mostra o atalho enquanto não houver administrador.
2. Informe o `SETUP_TOKEN`, o nome e o e-mail corporativo do administrador.
3. Abra o link de convite, crie a senha e configure a verificação em duas etapas no aplicativo autenticador. Guarde também os códigos de recuperação.
4. A tela de configuração inicial se desativa sozinha quando existe um administrador. Se quiser, apague o `SETUP_TOKEN` das variáveis.

### 6.1. Acesso pelo CRM: menu Treinamentos (recomendado)

Com o login único, o item **Treinamentos** do CRM abre a Vero Academy numa nova guia, já logada com a conta do CRM.
- **Sem login no CRM:** a pessoa vai para a tela inicial do site (LP de consórcios).
- **Acesso por fora:** a plataforma passa a abrir só por esse caminho. Quem tenta entrar direto pelo endereço da Academy é mandado ao CRM.
- **Avisos:** os avisos da Academy também chegam ao sino do CRM. Por exemplo, nova dúvida de colaborador para o líder da área e os administradores. O item Treinamentos mostra quantos ainda não foram vistos.
- **Cadastro espelhado:** cada pessoa entra com o perfil, a equipe, as equipes que lidera e o cargo do CRM. Ao salvar um usuário ou uma equipe no CRM, a Academy é avisada na hora. Desativar alguém no CRM (ou tirar o módulo Treinamentos dessa pessoa) tranca o acesso aqui.

Configuração:
1. Gere um segredo uma vez: `openssl rand -base64 48`.
2. **Nos dois projetos da Vercel** (CRM e Academy), cadastre a variável `CRM_ACADEMY_SECRET` com esse mesmo valor.
3. No projeto da Academy, cadastre:
   - `CRM_URL`: o endereço do CRM, só com `https://` e sem `/api` no fim.
4. No projeto do CRM, cadastre:
   - `ACADEMY_URL`: o endereço da Academy;
   - `ACADEMY_SEM_LOGIN_URL` (opcional): para onde vai quem não está logado no CRM. O padrão é `/lp/`, a LP de consórcios do CRM.
5. Faça **Redeploy** nos dois projetos.
6. Abra `/api/health` da Academy. Deve aparecer `"crm": "ok"`, `"crmSso": true` e `"crmOnlyAccess": true`.

Como funciona:
- **Login:** ao clicar em Treinamentos, o CRM assina um token com quem está logado (e-mail, nome, perfil, equipe, equipes que lidera e cargo), válido por 60 segundos e uma única vez. A Academy confere a assinatura com o segredo compartilhado. O segredo nunca trafega.
- **Perfil (a cada entrada):** segue o CRM:

  | Perfil no CRM | Perfil aqui |
  | --- | --- |
  | Administrador | Administrador |
  | Gestor | Líder |
  | Especialista e leitura | Colaborador |

  Se "novos convites aguardam liberação" estiver ligado (Configurações › Primeiro acesso), a conta nova também aguarda.
- **Equipe e liderança:** cada equipe do CRM existe aqui com o mesmo nome (renomear lá renomeia aqui). O líder da equipe no CRM é líder dela aqui: acompanha o progresso, as validações e as dúvidas do time. Equipes e lideranças criadas só aqui não são mexidas.
- **Cargo:** o cargo do CRM vira o cargo aqui (filtra as trilhas recomendadas). Sem cargo no CRM, fica o definido aqui.
- **Contas que já existem aqui:** são ligadas ao CRM pelo e-mail no primeiro acesso. Depois, o vínculo é pelo id do CRM (trocar o e-mail lá atualiza aqui). Em **Usuários**, quem está ligado tem o selo **CRM**.
- **Atualizações:** o CRM avisa na hora quando alguém muda. A Academy também confere a lista completa a cada 6 horas (e na rotina diária, na Vercel). Para conferir na hora, use **Usuários › Atualizar do CRM**. Pessoas novas no CRM já aparecem aqui antes do primeiro acesso, para receberem trilhas.
- **Desativado no CRM:** o acesso é trancado na hora (sessões encerradas, liderança removida). O histórico de aprendizagem fica guardado. Reativada no CRM, a pessoa volta a entrar.
- **Verificação em duas etapas:** administradores e líderes continuam confirmando com o aplicativo autenticador.
- **Contas desligadas aqui:** continuam bloqueadas, mesmo ativas no CRM.
- **Sair:** a pessoa fica na tela de saída. Para voltar, usa o menu Treinamentos do CRM.
- **Acesso de emergência:** com o CRM fora do ar, administradores entram em `/entrar?emergencia=1` com o e-mail e a senha da própria plataforma (e a verificação em duas etapas). Para os demais, e-mail e senha não abrem a plataforma.
- **Voltar a aceitar e-mail e senha para todos:** cadastre `CRM_ONLY_ACCESS=0`.

### 6.2. Login com o mesmo e-mail e senha do CRM (sem o login único)

Só com `CRM_URL`, sem `CRM_ACADEMY_SECRET`, a tela de login da plataforma aceita o mesmo e-mail e senha do CRM. A tela mostra "Use o mesmo e-mail e senha do CRM da Vero."

Como funciona:
- **Senha:** fica só no CRM. A plataforma pergunta ao CRM se confere e fecha na hora a sessão aberta lá.
- **Contas:** o primeiro acesso e os perfis seguem a tabela do item 6.1. Um convite ainda não ativado é ativado no primeiro login com a senha do CRM.
- **Senha provisória do CRM:** é recusada até ser trocada no CRM.
- **Segurança:** as tentativas erradas contam para o bloqueio temporário. Com o CRM fora do ar, aparece "Não foi possível confirmar sua senha com o CRM agora". As senhas próprias da plataforma continuam funcionando.

### 7. Primeiros ajustes no painel

1. Em **Segurança e privacidade → Termos de uso**, publique os termos de uso e confidencialidade, com o texto aprovado pelo jurídico.
2. Em **Configurações**, revise:
   - a identidade visual;
   - o primeiro acesso (obrigatório ou não, liberação após o convite);
   - os prazos de retenção.
3. Siga `docs/PUBLICAR-MATERIAIS.md` para montar as áreas e trilhas e publicar as apostilas.

### 8. Domínio próprio (opcional)

1. Em **Settings → Domains**, adicione o domínio, por exemplo `class.veroconsorciosbr.com.br`, e configure o DNS indicado.
2. Atualize `APP_ORIGIN` com o novo endereço e faça um novo deploy.

## Como a plataforma se comporta na Vercel

- **Arquivos grandes.**
  - As funções da Vercel aceitam até 4,5 MB por requisição.
  - Acima de 4 MB, o navegador do administrador envia o PDF direto para o Blob privado, com um link assinado de uso único. Depois a plataforma confere e processa o arquivo.
  - Downloads acima de 4 MB saem por um link assinado válido por 5 minutos, emitido só para quem tem permissão e registrado na auditoria.
- **Processamento das apostilas.**
  - Acontece no próprio envio, com limite de 300 segundos por requisição. Isso é suficiente para apostilas comuns.
  - Documentos muito longos, com várias centenas de páginas, devem ser divididos em partes.
  - Se um processamento for interrompido, a rotina diária retoma.
- **Rotina diária**, às 03h17 de Brasília:
  - aplica a política de retenção;
  - executa desligamentos agendados (o login e as sessões já são recusados no horário exato);
  - retoma documentos pendentes;
  - apaga envios temporários abandonados.
- **DOCX.** A Vercel não tem LibreOffice, então as apostilas devem ser enviadas em **PDF**.
- **Antivírus.** Opcional, com um serviço ClamAV externo (`CLAMAV_HOST`). Sem ele, os arquivos passam pela validação de formato e de itens ativos do PDF.
- **Limite de tentativas.** É por instância da função. O bloqueio de conta após falhas de login fica no banco e vale para todas.

## Backup e continuidade

- **Banco.** A Neon oferece restauração para um ponto no tempo, conforme o plano contratado. Defina a janela de retenção com a TI.
- **Arquivos.** O Blob não tem backup automático entre lojas. Para uma cópia de segurança, a TI pode agendar a exportação periódica da loja com o SDK `@vercel/blob` (`list` e `get`).
- **Monitoramento.** Em **Logs** e **Observability**, acompanhe erros da função e a execução da rotina diária, em **Settings → Cron Jobs**.

## Logs e diagnóstico

Há quatro lugares para olhar, cada um para um tipo de problema.

### 1. Diagnóstico rápido: `/api/health`

Abra `https://seu-projeto.vercel.app/api/health` no navegador. A resposta diz, em português, o que falta configurar, sem mostrar segredos:
- `"ok": true`: está tudo configurado;
- `"problems"`: o que impede o uso. Por exemplo: banco sem tabelas, sem conexão com o banco, nenhum administrador, armazenamento de arquivos não conectado. Cada item diz o que fazer;
- `"warnings"`: o que convém ajustar. Por exemplo: `CRON_SECRET` ausente ou variáveis `BOOTSTRAP_ADMIN_*` esquecidas.

Comece sempre por aqui. Depois de cada correção, faça **Redeploy** e abra o endereço de novo.

### 2. Erros do deploy (build)

1. Abra **Deployments** e clique no deploy com status **Error**.
2. Abra a aba **Building** (ou **Build Logs**).
3. Role até a **primeira linha em vermelho**. As linhas seguintes costumam ser consequência dela.
4. A tabela de problemas comuns, abaixo, diz o que fazer com cada mensagem.

As mensagens da plataforma no build começam com "Migrações aplicadas", "AVISO" ou "Falha". Elas aparecem no fim do log, depois da compilação.

### 3. Erros com o site no ar (funções)

1. Abra a aba **Logs** do projeto.
2. Filtre **Level → Error**. A plataforma grava os próprios erros na saída de erro, que a Vercel classifica como Error. Requisições com status 5xx também aparecem marcadas.
3. Ajuste o período (**Last hour**, **Last 24 hours**) e, se quiser, filtre por caminho (ex.: `/api/admin`).
4. Clique numa linha para ver os detalhes. A mensagem vem em JSON e o campo `msg` resume o erro (ex.: "erro inesperado", "falha ao reprocessar documento").

### 4. Rotina diária

Em **Settings → Cron Jobs**, clique em **View Logs** ao lado de `/api/cron/maintenance`. A resposta mostra quantos desligamentos, documentos e envios foram tratados.

### Pela linha de comando (opcional)

```bash
npx vercel login
npx vercel inspect https://seu-projeto.vercel.app   # detalhes e saída do build da implantação
npx vercel logs https://seu-projeto.vercel.app      # logs das funções (consulte "npx vercel logs --help" para filtrar por nível)
```

### Para pedir ajuda

Copie a **primeira linha em vermelho** do build e as cerca de 10 linhas ao redor, ou a linha de erro da aba Logs, junto com o resultado de `/api/health`. Antes de enviar, confira se não há senhas ou tokens no trecho.

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
| --- | --- | --- |
| `Command "npm run vercel-build" exited with 1` | Veja a primeira linha em vermelho do log de build. | Siga as linhas abaixo conforme a mensagem. |
| Build com "Falha ao aplicar as migrações no banco" | O Neon não aceitou a conexão: banco pausado ou removido, ou variáveis antigas. | Em Storage, confira se o Neon está ligado ao ambiente do deploy e faça **Redeploy**. |
| Build com "Falha ao criar o administrador inicial" | `BOOTSTRAP_ADMIN_EMAIL` inválido ou senha com menos de 10 caracteres, ou sem letras e números. | Corrija a variável e faça **Redeploy**. |
| Build com "AVISO: banco de dados não conectado" | O Neon não está ligado ao ambiente do deploy (Production ou Preview). | Conecte em Storage e faça **Redeploy**. |
| Build com `tsc: not found` ou `vite: not found` | Existe uma variável `NODE_ENV=production` cadastrada, e as ferramentas de build não foram instaladas. | Apague `NODE_ENV` das variáveis; a Vercel e a plataforma já tratam o ambiente. Faça **Redeploy**. |
| Build com `npm ci` falhando ("lock file", "ERESOLVE") | `package-lock.json` diferente do `package.json`. | Não edite dependências pelo GitHub; peça o ajuste e envie os dois arquivos juntos. |
| Build com "o servidor não carrega no runtime da Vercel", ou login com "require() of ES Module … not supported" | Uma dependência passou a exigir um recurso do Node que o runtime de funções da Vercel não tem. Desde esta versão, o build detecta isso e a versão anterior continua no ar. | Envie a mensagem do log para ajuste no código; não é configuração do painel. |
| Login mostra "Plataforma ainda não configurada" | Falta `APP_SECRET` ou o banco (a mensagem diz qual). | Cadastre ou conecte o que falta e faça **Redeploy**. |
| `/api/health` com "tabelas não existem" | O banco foi conectado depois do último deploy. | Faça **Redeploy**. |
| `/api/health` com "Nenhum administrador" | As variáveis `BOOTSTRAP_ADMIN_*` não estavam cadastradas no deploy. | Cadastre e faça **Redeploy**, ou use `/configuracao-inicial`. |
| "Não foi possível confirmar sua senha com o CRM agora" | O CRM não respondeu ao endereço de `CRM_URL`. | Abra `/api/health` (campo `crm`), confira o endereço e se o CRM está no ar. |
| Treinamentos abre a LP mesmo logado no CRM | O CRM não reconheceu a sessão: ela expirou, ou é outro navegador. | Entre de novo no CRM e clique em Treinamentos. |
| "Não foi possível entrar" ao abrir pelo CRM | `CRM_ACADEMY_SECRET` diferente nos dois projetos, ou relógio do token vencido. | Confira se o valor é idêntico no CRM e aqui e faça Redeploy nos dois. |
| "Sua senha do CRM é provisória" | A conta foi criada no CRM com senha provisória. | Entre no CRM, troque a senha e use a nova aqui. |
| Login recusado com e-mail e senha certos | A conta foi bloqueada por tentativas (15 min) ou o administrador já existia antes do `BOOTSTRAP_ADMIN_*`. | Aguarde 15 minutos. Se o administrador já existia, use "Esqueceu sua senha?" (precisa de SMTP) ou peça a outro administrador um link de redefinição. |
| Envio de PDF grande falha | Loja Blob ausente, pública ou não conectada à produção. | Crie a loja como **Private**, conecte ao ambiente Production e faça **Redeploy**. |
| Erros "Task timed out" / 504 ao enviar apostila | PDF muito longo para os 300 s da função. | Divida o PDF em partes. A rotina diária retoma o que ficou pendente. |

## Desenvolvimento local

Nada muda: `npm run dev` usa o banco embutido e o disco local, e `npm run seed` cria dados fictícios só na sua máquina.

Para testar contra o banco da Vercel, use `vercel env pull .env` e depois `npm run dev`. Cuidado: assim você grava no banco real.
