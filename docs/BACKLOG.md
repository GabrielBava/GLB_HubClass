# Backlog da Vero Academy

**Situação: aguardando liberação.** Nada desta lista é executado até o Gabriel liberar. Hoje as prioridades são o blog e o CRM.

## Como funciona
- Cada ideia ou ajuste das nossas conversas entra aqui como um item, com a data e o que foi pedido.
- Quando algo ainda não estiver decidido, entra como **pergunta em aberto**, e não como tarefa.
- Na liberação, a lista é revisada **linha a linha** com o Gabriel: o que entra, o que sai e a ordem. Só então é executada.

## Rumo da plataforma
- **Hoje:** capacitação interna. Só entram colaboradores ativos no CRM, pelo menu Treinamentos, com o perfil do CRM (administrador, líder ou colaborador).
- **Futuro:** capacitação também para o público externo, com acessos separados (30/12/2026):
  - **Interno (colaboradores):** acesso completo à capacitação, à Biblioteca e aos conteúdos da Vero.
  - **Externo:** para a pessoa entender como funcionam os cursos, as trilhas e a capacitação. Cursos de vendas monetizados, com o termo próprio do comprador (item 1). Sem as indicações de livros.
- **Por enquanto, tudo é só para o público interno.** Vamos liberando aos poucos.

## Ordem de execução (30/12/2026)
1. **Primeiro, a plataforma operacional:** tudo o que faz a Academy funcionar no dia a dia (itens 1 a 9, menos o visual).
2. **Por último, o Liquid Glass:** a parte de design, separada e só no final. O Gabriel envia a referência depois.

## Pendências para colocar no ar (ações do Gabriel)
- [x] Juntar o pedido do CRM (Treinamentos com login único). Juntado.
- [ ] DNS: registro A `academy` na HostGator, com o mesmo IP do `whatsapp`.
- [ ] VPS da Locaweb: instalar, ou, se já instalou, rodar `cd /opt/vero-academy && git pull` e depois `vero-academy religar`.
- [ ] Vercel do CRM: cadastrar `ACADEMY_URL` e `CRM_ACADEMY_SECRET` e fazer Redeploy.
- [ ] Verificar o erro "conexão recusada" em `academy.veroconsorciosbr.com.br`, pelos 3 passos da conversa de 25/12. As causas prováveis são o IP errado no DNS ou o Caddy parado; a correção do Caddy já está no GitHub.
- [ ] Testar: saúde, entrada pelo Treinamentos, "Atualizar do CRM" e janela anônima.

## Itens das conversas

### 1. Confidencialidade e LGPD reforçadas (30/12/2026)
**Pedido:** um processo forte de LGPD e confidencialidade. A pessoa se compromete, de forma registrada, que as informações da plataforma ficam privadas, sem distribuição, repasse ou comercialização.
- **Agora:** especialistas (colaboradores internos).
- **Futuro:** quem comprar os cursos de vendas da Vero também não pode revender nem repassar o conteúdo.

**O que já existe (ponto de partida):**
- Termos versionados ("Termos de uso, confidencialidade e aviso de privacidade"), com aceite registrado: data, IP cifrado e navegador.
- Uma versão nova pede um novo aceite.
- O aceite só bloqueia os conteúdos quando o primeiro acesso está como obrigatório nas configurações.
- Marca d'água individual (nome, código e data) nas páginas das apostilas.
- Desligamento com o histórico guardado e anonimização da conta.

**A fazer na execução:**
- Deixar o aceite dos termos sempre obrigatório para entrar nos conteúdos, sem depender da configuração do primeiro acesso.
- Reescrever o termo com cláusulas explícitas:
  - uso só para estudo e trabalho na Vero;
  - proibição de copiar, gravar, fotografar, repassar, publicar, revender ou comercializar;
  - vale também depois do desligamento;
  - consequências do descumprimento.
- Fazer o aceite ativo: marcações específicas (ex.: "não vou distribuir nem comercializar"), e não só um botão de ciência.
- Separar em dois documentos:
  - o termo de confidencialidade;
  - o aviso de privacidade da LGPD, com os dados tratados, a finalidade, a base legal, o prazo de guarda, os direitos do titular e o contato do encarregado.
- Comprovante do aceite: o administrador consulta e exporta quem aceitou, qual versão e quando.
- Futuro (externos): um termo próprio do comprador, com licença pessoal e intransferível, aceito junto da compra.
- Não prometer bloqueio total de prints: a plataforma desencoraja e identifica a origem (marca d'água); o termo cobre a parte legal.

**Perguntas em aberto:**
- O texto vem do jurídico da Vero, ou eu escrevo uma primeira versão para o advogado revisar?
- Quem é o encarregado de dados (DPO) da Vero, para constar no aviso de privacidade?
- Por quanto tempo guardar os dados de quem é desligado?

### 2. Jornada inicial do especialista (30/12/2026)
**Pedido:** no primeiro acesso, a "Minha jornada" vira a **Jornada inicial**:
- com as trilhas **obrigatórias** e as **recomendadas**;
- com uma explicação na tela de como funciona e do passo a passo;
- com o lado institucional: a empresa, como funciona, os processos e o simulador.

Esses conteúdos vão sendo ligados à jornada de cada pessoa.

**O que já existe (ponto de partida):**
- Primeiro acesso em etapas, com a "Minha jornada" listando as trilhas obrigatórias (atribuídas) e as recomendadas (pelo cargo).
- Painel com as obrigatórias pendentes, a próxima atividade recomendada e o botão "Continuar de onde parei".

**A fazer na execução:**
- Renomear para "Jornada inicial" e explicar o passo a passo na própria tela, pensando em quem está entrando agora.
- Montar a jornada institucional (empresa, como funciona, processos, simulador) como trilha obrigatória para todos.
- Ligar as jornadas ao perfil, à equipe e ao cargo que vêm do CRM, para cada pessoa receber a sua jornada sozinha.

**Perguntas em aberto:**
- Quais trilhas entram como obrigatórias para todos e quais variam por cargo ou equipe?
- Existe prazo para concluir a jornada inicial (ex.: 30 dias)? O líder deve ser avisado de quem está atrasado?

### 3. Última tela do primeiro acesso: "Tudo pronto" com o V da Vero (30/12/2026)
**Pedido:** a última tela, "Tudo pronto", mostra o símbolo da Vero (só o V) e leva a pessoa para a capacitação.

**Como está hoje:**
- Ícone de foguete, o título "Tudo pronto!" e o botão "Iniciar minha capacitação".
- O botão leva ao painel inicial.
- A Academy tem só o logotipo completo da Vero, sem o V separado.

**A fazer na execução:**
- Trocar o foguete pelo V da Vero, usando o arquivo que o Gabriel vai enviar.
- Fazer o botão levar direto à primeira trilha obrigatória da Jornada inicial; sem trilha obrigatória, ao painel.

**Pergunta em aberto:** o botão leva direto à primeira trilha, ou ao painel com a Jornada inicial em destaque?

### 4. Pontos falados na ligação (30/12/2026) — confirmar na revisão linha a linha
Registrados a pedido do Gabriel ("vai anotando"). Vieram da conversa por voz, então o texto exato deve ser confirmado na revisão.

- **Logos:** o Gabriel vai enviar os logos, entre eles o da Vero Academy e o V da Vero. Usar cada um no lugar certo: login, menu, ícone da aba, telas do primeiro acesso e certificado.
  - Com o logo da Vero Academy, **só o logo aparece**: sai o texto "Academy" que hoje fica embaixo do logotipo da Vero, no menu e no login.
  - Hoje o login e o menu mostram o logotipo completo da Vero com o nome "Academy" embaixo.
  - Na execução: usar o logo novo no login e na plataforma, mantendo o nome "Vero Academy".
- **Boas-vindas:** deixar claro o propósito: **aprender, praticar e executar**.
  - Hoje a etapa "Boas-vindas" do primeiro acesso tem um texto genérico.
- **Como usar, mais visual:** pensar em quem está entrando agora.
  - Mostrar de forma simples:
    - o acesso às trilhas e aos dados (painel e evolução);
    - como fazer o reporte;
    - as anotações;
    - como fazer perguntas;
    - como pedir suporte.
  - Hoje a etapa "Como utilizar" tem 7 cartões só de texto (trilhas, apostilas, progresso, exercícios, anotações, feedbacks e suporte).
- **Layout Liquid Glass:** foi para a fase final, separada (ver "Fase final: Liquid Glass").

### 5. Área de Início (30/12/2026)
O Gabriel achou a área de Início bem interessante como está. Manter:
- a evolução geral;
- os prazos;
- as avaliações;
- as certificações.

Ajustes, se houver, na revisão linha a linha.

### 6. Modelo Vero de certificado (30/12/2026)
**Pedido:** criar o modelo de certificado da Vero para as capacitações. É um modelo único; mudam só os dados de cada certificado:
- o nome da pessoa;
- a capacitação concluída;
- a carga horária;
- e dados parecidos, como data e código.

**Como está hoje:**
- O certificado é ligado à trilha e liberado trilha a trilha (opção "Com certificado").
- A página do certificado é simples: logotipo, nome da pessoa, trilha, empresa, data de emissão e código, com um botão "Imprimir".
- Não tem carga horária nem um layout próprio da Vero.

**A fazer na execução:**
- Desenhar o modelo Vero, com os logos enviados, e gerar o certificado em PDF pronto para baixar e imprimir.
- Incluir a carga horária, informada na trilha ou calculada pelo tempo estimado dos conteúdos.
- Criar uma página pública de conferência pelo código, para qualquer pessoa confirmar que o certificado é verdadeiro.
- Permitir que o administrador veja e reemita os certificados.

**Perguntas em aberto:**
- Quem assina o certificado (nome e cargo)? Com assinatura em imagem?
- A carga horária é informada à mão em cada trilha, ou calculada pelo tempo estimado?
- Haverá certificado também para os cursos externos no futuro, com o mesmo modelo?

### 7. Biblioteca: dicas de leitura com link externo (30/12/2026, revisado no mesmo dia)
**Pedido (versão final):**
- A Biblioteca não guarda os livros. Cada livro vira uma **dica de leitura**:
  - por que ler: o benefício e o que agrega no dia a dia de quem vende consórcio;
  - os prós e os contras do livro;
  - o **link externo** para baixar ou acessar.
- Assim, a responsabilidade pelo arquivo fica fora da Vero Academy.
- Com isso, **a plataforma não tem download em lugar nenhum**: as apostilas e os conteúdos das trilhas são só para ler na plataforma, e a Biblioteca só aponta para fora.
- O bloco "Recomendações de leitura" do Início continua apontando para a Biblioteca.
- As indicações de livros são **só para colaboradores internos**. O público externo, no futuro, não vê a Biblioteca.

**Como está hoje:**
- Cada item da Biblioteca tem título, autor, categoria, tema, descrição, nível, tempo estimado, capa e link externo.
- Cada item também pode ter um arquivo próprio, com a opção "permitir download".
- Os conteúdos das trilhas também têm a opção "permitir download", desligada por padrão.

**A fazer na execução:**
- Livros sempre como indicação, com link externo, sem arquivo hospedado na Biblioteca.
- Campos próprios na dica de leitura, para todas ficarem no mesmo formato:
  - "Por que ler" (benefício e o que agrega);
  - "Prós";
  - "Contras";
  - o botão "Acessar o livro", que abre o link externo.
- Tirar a opção de download dos conteúdos das trilhas.

**Cuidado com os links:** usar só fontes legítimas: editora, loja (Amazon, Google Livros), o site do autor ou obras em domínio público. Link para cópia pirata não tira a responsabilidade da Vero; pelo contrário, ela passa a divulgar a cópia ilegal.

### 8. Áreas de conhecimento: 5 áreas, 2 abertas agora (30/12/2026)
**Pedido:**
- O Gabriel gostou das Áreas de conhecimento. Dá para melhorar o layout dos temas.
- As áreas, nesta ordem de liberação:

  | Área | Agora |
  | --- | --- |
  | Institucional | aberta, com os primeiros treinamentos |
  | Consórcio | aberta, com os primeiros treinamentos |
  | Seguros | aparece na tela, bloqueada |
  | Planejamento | aparece na tela, bloqueada |
  | Investimentos | aparece na tela, bloqueada |

- As áreas bloqueadas aparecem na tela, para mostrar o que vem por aí, mas não abrem. Elas serão liberadas aos poucos.
- Tudo só para o público interno, por enquanto.

**Como está hoje:**
- As áreas têm nome, descrição, ícone, cor, ordem e a opção "visível" (aparece ou some).
- Não existe o estado "aparece, mas bloqueada".
- Os dados de demonstração têm outras áreas e precisam ser trocados por estas 5.

**A fazer na execução:**
- Criar as 5 áreas com ícone e cor próprios.
- Criar o estado "Em breve" para a área: aparece só com o nome, um cadeado e o selo "Em breve", e não abre.
- Melhorar o layout dos cartões das áreas e dos temas dentro de cada área.
- O visual final das áreas entra na fase final (Liquid Glass).

**Resolvido:** a área bloqueada mostra só o nome e o selo "Em breve", sem prévia das trilhas.

### 9. Catálogo de trilhas: manter (30/12/2026)
O Gabriel gostou do Catálogo de trilhas e quer manter. Ele ajuda no estudo e organiza bem:
- **Áreas de conhecimento:** a visão geral, por área (item 8).
- **Catálogo de trilhas:** cada trilha abre com mais detalhes:
  - os módulos;
  - como a trilha funciona;
  - a carga estimada;
  - os objetivos.

**Como está hoje:** a página da trilha já mostra a carga estimada, a lista de módulos (com o progresso, o tempo e o motivo do bloqueio, quando houver) e os objetivos.

**A fazer na execução:** nada na fase operacional. Os ajustes visuais ficam para a fase final (Liquid Glass). Na revisão linha a linha, confirmar se falta algo na página da trilha.

### 10. Aviso de conteúdo em rascunho dentro de trilha publicada (30/12/2026, sugestão para decidir na revisão)
**Situação vista pelo Gabriel:** a trilha de Consórcio aparece liberada para o especialista, mas sem a apostila. No administrador, ela aparece.

**Por que acontece:** o colaborador só vê módulos e conteúdos **publicados**. O administrador vê também os rascunhos, com o selo "Rascunho", então as duas telas ficam diferentes sem aviso.

**Sugestão:**
- Avisar o administrador quando uma trilha publicada tiver módulo ou conteúdo em rascunho ou em revisão, com o atalho "Publicar".
- Botão "Ver como colaborador" na trilha, para conferir o que o especialista enxerga.
- Mostrar na lista do administrador quando a apostila ainda está "Na fila", "Processando" ou "Falhou".

### 11. Leitor de apostilas em PDF: sumário à esquerda e rolagem contínua (30/12/2026, validado pelo Gabriel)
**Pedido:** dentro do módulo, a apostila em PDF tem que funcionar como um livro online. O objetivo é treinar as pessoas a ler, anotar e fazer.
- **Sumário à esquerda:** mostra o que vai ser falado e o que tem em cada página, para a pessoa se localizar antes e depois do ponto em que está.
- **Seletor de página:** de 1 até a última, para ir direto à página escolhida (por exemplo, a 8).
- **Rolagem contínua:** a pessoa rola para baixo e as páginas vão passando, sem precisar clicar página a página. O indicador acompanha a rolagem ("9 de 16").
- **Manter:** anotações, marcações e comentários na apostila.
- **Proteção:** sem download, sem baixar e sem acesso fora da plataforma (itens 1 e 7).

**Como está hoje:**
- O leitor tem o painel "Sumário", mas ele só mostra os títulos se o PDF já vier com sumário interno (marcadores do PDF). Embaixo há uma grade com os números das páginas.
- A leitura é **uma página por vez**: precisa clicar para passar. O Gabriel achou isso ruim e feio.
- O indicador "Página X de Y · % lido" já existe.
- Já existem anotações, marcadores e comentários por página, e a marca d'água individual. Não existe download.

**A fazer na execução:**
- Trocar para rolagem contínua, carregando as páginas conforme a pessoa rola, e atualizando "X de Y" e o progresso pela página visível.
- Sumário sempre presente, com o título de cada página:
  - vem do sumário do PDF quando existir;
  - senão, do primeiro título encontrado na página;
  - o administrador pode ajustar.
- Campo "Ir para a página" (de 1 ao total), além da grade de páginas.
- Manter a proteção atual: páginas como imagem com marca d'água, sem arquivo para baixar.

### 12. Vídeo dentro da plataforma, com tempo mínimo e marcações por minuto (30/12/2026)
**Pedido:**
- Quando o conteúdo for vídeo, ele toca dentro da plataforma.
- Tem um **tempo mínimo** para contar como assistido, com configurações de capacitação.
- **Marcações por tempo:** em 2:31 a pessoa marca o momento e escreve a anotação do que achou interessante.
- Cada marcação fica guardada com o minuto exato, como nas anotações da apostila, para a pessoa voltar direto àquele ponto e lembrar por que marcou.
- **Proteção:** sem download nem acesso fora da plataforma.

**Como está hoje:** o vídeo **não toca na plataforma**. Aparece o aviso "Reprodução integrada prevista para a Fase 2", um botão "Abrir conteúdo" (link externo) e "Marcar como concluído". As anotações só existem por página, para apostilas.

**A fazer na execução:**
- Player de vídeo dentro da plataforma, sem botão de download, tocando o vídeo enviado à plataforma ou de um serviço de vídeo com link privado.
- Tempo mínimo configurável por vídeo (por exemplo, 90% assistido), contado pelo tempo realmente assistido. Pular para o fim não conta.
- Configurações por vídeo:
  - se a pessoa pode avançar o vídeo antes de assistir;
  - a velocidade máxima;
  - se o vídeo é obrigatório para concluir o módulo.
- Botão "Marcar este momento": guarda o minuto e a anotação. A lista de marcações fica ao lado do vídeo; clicar volta ao minuto.
- As marcações aparecem também em "Minhas anotações", junto das anotações das apostilas.

**Decidido (30/12/2026):**
- **Tempo mínimo: 80%** do vídeo, contado pelo tempo realmente assistido.
- **Hospedagem: YouTube.** O Gabriel posta no YouTube e coloca o link na plataforma.
  - O vídeo precisa estar como **"Não listado"**, e não como "Privado": o YouTube não deixa vídeo privado tocar dentro de outro site.
  - No não listado, só quem tem o link assiste, e ele não aparece em buscas nem no canal.

**Como fica na execução:**
- No cadastro do conteúdo de vídeo, o administrador cola o link do YouTube. A plataforma busca sozinha o título e a capa. A duração vem do próprio player.
- O vídeo toca dentro da Academy pelo player oficial do YouTube. Esse player permite à plataforma:
  - medir o tempo assistido (regra dos 80%);
  - levar ao minuto marcado (marcações por tempo).
- Pedido do Gabriel: **não deixar a pessoa abrir o vídeo direto no YouTube**. Ele fica só na tela da Academy.
  - A Academy não mostra o link em lugar nenhum.
  - Os controles do YouTube ficam escondidos, e os controles da Academy (tocar, pausar, marcar momento, velocidade) ficam **abaixo** do vídeo, não por cima. Assim dá para impedir que a pessoa pule o vídeo antes dos 80%.
  - Ao fim do vídeo, a Academy para o player antes das sugestões de outros vídeos do YouTube.
- Marca d'água com o nome e o código da pessoa **na moldura ao redor** do vídeo, não por cima dele.

**Limites do YouTube:**
- As regras do YouTube proíbem colocar qualquer coisa por cima do player dele (botões, camadas, marca d'água). Por isso, o título e o logotipo do YouTube continuam no vídeo, e clicar neles abre o YouTube. Dentro dessas regras, não dá para bloquear isso.
- Quem tiver o link do vídeo não listado consegue assistir fora da Academy. Não dá para impedir 100% que alguém copie e repasse o link. O termo de confidencialidade (item 1) cobre isso.
- O YouTube não impede programas de terceiros de baixar o vídeo.
- **Resolvido (30/12/2026):** na fase interna, segue o YouTube, aceitando esse limite.
- **Para os cursos externos e pagos (futuro):** trocar para um serviço com bloqueio por domínio, em que o vídeo só toca dentro da Academy, e proteção contra download, como Panda Video ou Vimeo. A plataforma deve aceitar os dois tipos de link para essa troca não exigir refazer nada.

### 13. Menu lateral e barra do topo (30/12/2026)
**Pedido:**
- **No alto do menu lateral:** quem está logado (foto ou iniciais, nome e perfil).
- **Dentro do menu lateral:** "Ajuda e suporte".
- **Canto superior direito:** só dois ícones, sem texto:
  - as notificações;
  - um botão de tema claro ou escuro, com ícone de sol ou lua.
- **Sai** o seletor com as palavras "Claro | Escuro".

**Como está hoje:**
- No topo, à direita: o seletor "Claro | Escuro" (com texto), o sino de notificações e o menu da pessoa (foto, nome, Ajuda e Sair).
- "Ajuda e suporte" fica no rodapé do menu lateral.

**A fazer na execução:**
- Levar a pessoa logada para o alto do menu lateral, com as opções da conta e o "Sair".
- Deixar "Ajuda e suporte" no menu.
- No topo, só o sino e o ícone de tema. O ícone troca na hora entre claro e escuro.
- Fazer o mesmo no celular, dentro do menu que abre pelo botão.

## Fase final: Liquid Glass (design)
**Pedido:** levar todas as telas para o modelo visual da Vero, o Liquid Glass.
- Fica bem separado e é a última etapa, depois de a plataforma estar operacional.
- O Gabriel envia a referência depois.
- Entram aqui os ajustes visuais citados nos itens 8 (áreas e temas) e 9 (página da trilha).
- **Refatoração visual total** nessa fase, mantendo os temas claro e escuro, que o Gabriel considera ideais.
