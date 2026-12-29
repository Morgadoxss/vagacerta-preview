# VagaCerta — Currículos Sob Medida & Vagas Reais com IA

> **No ar, testável agora (GitHub Pages + Supabase):** https://morgadoxss.github.io/vagacerta-preview/ · **Portfólio:** https://morgadoxss.github.io/portfolio/ · **Autor:** Guilherme Broggio Sousa ([@Morgadoxss](https://github.com/Morgadoxss))

![Tela real do VagaCerta](docs/preview.jpg)

Aplicação web em português (PT-BR) para importar ou editar seu currículo base, buscar vagas reais abertas em portais externos, adaptar automaticamente seu currículo para cada vaga e acompanhar suas candidaturas.

## Estudo de caso

- **Problema:** adaptar o currículo para cada vaga consome tempo e as oportunidades ficam espalhadas em vários portais. Sem ajustar o conteúdo à descrição da vaga, a candidatura perde aderência logo na triagem.
- **O que eu fiz:** construí a plataforma em React, TypeScript e Supabase (Auth, Postgres com RLS e Edge Functions) com adaptação automática de currículo por IA, prévia fiel ao PDF, busca de vagas reais (incluindo PCD), treino de entrevista e alertas por e-mail.
- **Resultado:** no ar no GitHub Pages com backend serverless no Supabase, testável agora sem servidor dormindo: importa currículo, adapta com IA automática e envia alertas de vagas com dados isolados por conta (RLS).

## Arquitetura atual (sem servidor próprio)

O site no ar roda **sem o servidor do Render**: o frontend fica no
GitHub Pages e o backend é o **Supabase** — Auth (conta, confirmação de
e-mail e redefinição de senha por link), Postgres com RLS (cada pessoa
só lê/escreve a própria linha em `vagacerta_user_data`) e Edge Functions
para o que precisa de segredo (IA automática com a chave do site, busca
completa de vagas, alertas por e-mail e painel do dono). O código das
funções e o passo a passo de publicação ficam em
[`supabase/README.md`](supabase/README.md). Sem as funções publicadas, o
site continua funcionando com chave pessoal do Gemini ou Modo Local e
busca direta do navegador.

Contas criadas na versão antiga (servidor próprio) não foram migradas
automaticamente: quem usava o site antes cria a conta de novo com o
mesmo e-mail nesta versão. Os dados que estavam no navegador sobem para
a nuvem no primeiro login.

O servidor Express em `server/` continua no repositório para
desenvolvimento local (`npm run dev`) e como referência da lógica que
foi portada para as Edge Functions.

## Como executar localmente

1. Instale as dependências:

```powershell
npm.cmd install
```

2. Inicie o servidor backend + frontend em modo desenvolvimento:

```powershell
npm.cmd run dev
```

O site ficará disponível em **http://localhost:5173** (e a API em `http://localhost:3001`).

## Como ativar o Google Gemini (opcional)

O **VagaCerta** funciona imediatamente sem chave externa usando o **Modo Local inteligente** (extração de palavras-chave PT/EN, análise ATS, adaptação estrutural e busca direta nos portais abertos).

Para potencializar com o **Google Gemini** (`gemini-4-hydrogen`, `gemini-4-argon` ou `gemini-3.5-flash-lite`) e habilitar também pesquisa via Google Search no **Indeed Brasil** e **CIEE**:

- **Direto no site**: clique no botão **"Modo Local · IA"** no topo do site, cole sua `GEMINI_API_KEY` e clique em **Testar chave Gemini**.
- **Ou via arquivo `.env`**: copie `.env.example` para `.env` na raiz do projeto e preencha `GEMINI_API_KEY=...`.

## Login com código por e-mail + banco de dados

O site tem login de verdade: cada pessoa cria sua conta com e-mail e senha, e depois de digitar a senha recebe um **código por e-mail** (6 dígitos no código do app, 6 a 8 dígitos no Supabase Auth, conforme o "Email OTP length" do projeto — 8 dígitos neste projeto; só vale uma vez; vale 10 minutos no código do app, ou 1 hora quando o código vem do Supabase Auth). Só com o código a pessoa entra. Cada conta é única por e-mail e os dados de cada usuário (currículo, adaptações, cartas, candidaturas) ficam separados por conta — ninguém vê os dados de outra pessoa, e tentar acessar dado alheio dá erro 403.

### O que fica guardado e onde

- **Banco de dados real** (tabelas criadas sozinhas ao subir o servidor):
  - `users` (id, e-mail único, hash da senha, data de cadastro, último login, dona/admin ou não)
  - `otps` (códigos com hash, expiração, tentativas, uso único)
  - `sessions` (tokens de sessão, só o hash é guardado — dá para sair e invalidar)
  - `user_data` (currículo, adaptações, cartas e candidaturas de cada usuário, com chave estrangeira para `users.id` — nenhum registro existe sem dono)
  - `saved_jobs` (vagas salvas de cada usuário), `job_alerts` (alertas de vaga nova por e-mail de cada usuário) e `alert_notified` (vagas já avisadas por alerta, para não repetir o aviso). A tabela `users` também guarda `google_id` para vincular o login com Google à conta do mesmo e-mail.
- **Padrão: SQLite** em `server/data/vagacerta.db` (arquivo local, ignorado pelo git — nunca sobe para o GitHub). Para **Postgres**, configure `DATABASE_URL` e o servidor usa Postgres.
- Senhas ficam só como hash (bcrypt). Códigos OTP ficam só como hash. O painel **Usuários** (só para a conta dona — a primeira conta criada, ou o e-mail em `ADMIN_EMAIL`) mostra e-mail, cadastro, último login e quantidades de uso. **Nunca** mostra senha, hash ou código de ninguém, nem o conteúdo do currículo de outros usuários.
- **Backup do banco (SQLite):** com o servidor parado, copie `server/data/vagacerta.db` (e o `-wal`, se existir). No Postgres, use `pg_dump`.
- **Aviso honesto:** hospedagem gratuita com disco efêmero pode perder o arquivo SQLite num reinício. Para produção, use Postgres.

### Para o código chegar de verdade no e-mail

O site estático no GitHub Pages **não tem servidor**, então lá o login com código não funciona — a tela de login avisa isso e oferece o modo local (sem conta). Para ativar de verdade, de graça:

1. **E-mail (grátis, RECOMENDADO): Supabase Auth.** Crie um projeto gratuito em [Supabase](https://supabase.com) (plano gratuito, sem cartão): New project, nome (ex.: VagaCerta), senha do banco (guarde — é a senha do Postgres do Supabase, não vai para o site), região (ex.: South America - São Paulo). Depois, em Project Settings > API, copie **Project URL**, **anon public key** e **service_role secret**. No Supabase, em Authentication > Email Templates, confira que o modelo **Magic Link** contém `{{ .Token }}` (é o código que o usuário digita) — sem ele, o e-mail chega sem o código. O tamanho do código é o configurado em Authentication > Settings, "Email OTP length" (8 dígitos neste projeto); a tela aceita de 6 a 8 dígitos. Opcional: em Authentication > Settings, o prazo do código ("Email OTP expiry") é 1 hora por padrão.
2. **Servidor (grátis):** crie uma conta no [Render](https://render.com) (plano gratuito, sem cartão), New > Web Service, conecte o repositório e use o `render.yaml` do projeto. No painel do Render, configure as variáveis: `AUTH_SECRET` (Generate), `SUPABASE_URL` (a Project URL do passo 1), `SUPABASE_ANON_KEY` (a anon key), `SUPABASE_SERVICE_ROLE_KEY` (a service_role — **segredo: nunca mande no chat nem commite; só cole no Render**) e `ADMIN_EMAIL` (seu e-mail).
3. Abra o endereço que o Render der (ex.: `https://vagacerta.onrender.com`): o servidor serve o site e a API juntos, e o login com código passa a funcionar. O plano gratuito "dorme" sem uso e demora ~1 minuto para acordar no primeiro acesso.

Sem nenhum provedor de e-mail configurado, o servidor recusa o envio com erro claro. Em desenvolvimento local (`npm run dev`, sem `NODE_ENV=production`), o código aparece só no log do servidor, para teste — nunca no navegador.

**Como funciona o código com o Supabase (e o que NÃO mudou):** o Supabase Auth só envia e verifica o código — o e-mail sai dos servidores do Supabase (HTTPS), por isso funciona no Render gratuito, onde a saída SMTP é bloqueada. O login verifica o código com type 'email' e a redefinição de senha com type 'recovery' (os OTPs do reset aparecem como 'recovery' nos logs do Auth); se o tipo principal falhar com expirado/inválido, o site tenta uma vez o outro tipo. As senhas continuam guardadas no banco do app (bcrypt), as sessões continuam as do app e os dados continuam no Postgres do Render, separados por usuário. O servidor nunca confia no navegador: depois de verificar o código, o navegador devolve um token ao servidor, que o valida com a service role key antes de emitir a sessão. Migrar a identidade inteira para o Supabase Auth está fora deste passo (hashes bcrypt não podem ser importados — os usuários teriam que recriar a senha).

**Alternativa (se não quiser o Supabase): API do SendGrid por HTTPS.** Crie uma conta no [SendGrid](https://sendgrid.com) (plano gratuito, 100 e-mails/dia, sem cartão). Em Settings > Sender Authentication > Single Sender Verification, verifique o seu Gmail (ex.: guibroggio@gmail.com) — ele será o remetente. Depois, em Settings > API Keys, crie uma chave com permissão **Mail Send** e guarde a chave (ela só aparece uma vez). No Render, configure `SENDGRID_API_KEY` (a chave) e `SMTP_FROM` (o Gmail verificado). O remetente PRECISA ser o e-mail verificado, senão o SendGrid recusa com 403. Sem `SUPABASE_*` e sem `SENDGRID_API_KEY`, o servidor usa SMTP (`SMTP_HOST/USER/PASS/FROM`, Gmail com senha de app) — serve para desenvolvimento local e hospedagens onde a saída SMTP funciona, mas **não funciona no Render gratuito** (timeout nas portas 587 e 465).

**Se o código não chegar:** confira em `https://seu-servidor.onrender.com/api/health` — com Supabase deve mostrar `"authProvider":"supabase"` e `"emailProvider":"supabase"`. Se mostrar `"custom"`/`"sendgrid"`, as chaves do Supabase não estão no Render (ou o deploy ainda não terminou). Nos logs do Render, um login com Supabase aparece como `[auth] Login (domínio) vai verificar o código pelo Supabase`; com SendGrid, um envio bem-sucedido aparece como `[auth] OTP enviado (login) para domínio gmail.com (SendGrid)`.

**Aviso:** os alertas de vagas por e-mail continuam usando SendGrid/SMTP (`sendEmail`) — o Supabase Auth não envia e-mails arbitrários, só os códigos de autenticação. Sem SendGrid/SMTP, os alertas não são enviados (o login com código não é afetado).

### Login com Google (opcional)

Na tela de login há o botão **Entrar com Google**. Ele usa o fluxo OAuth 2.0
do Google no servidor (authorization-code): o Google confirma o e-mail e o
servidor cria ou vincula a conta (mesmo e-mail = mesma conta) e emite a mesma
sessão do login por código. Sem as credenciais abaixo, o botão mostra um aviso
e o login por e-mail + código continua funcionando.

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um
   projeto (ou use um existente). Não é preciso ativar nenhuma API extra:
   basta a tela de consentimento OAuth e as credenciais.
2. **APIs e serviços > Tela de consentimento OAuth**: preencha nome do app
   (VagaCerta), e-mail de suporte e, em "Público de teste", adicione seu
   e-mail (enquanto o app estiver em modo de teste, só e-mails listados
   entram).
3. **APIs e serviços > Credenciais > Criar credencial > ID do cliente
   OAuth > Aplicativo da Web**. Em **URIs de redirecionamento autorizados**,
   coloque exatamente o endereço do seu servidor + o caminho:
   `https://vagacerta-preview.onrender.com/api/auth/google/callback`
   (troque o domínio se o seu servidor for outro; em desenvolvimento local,
   use `http://localhost:3001/api/auth/google/callback`).
4. Copie o **ID do cliente** e o **Segredo do cliente** e configure no
   servidor (`.env` ou painel do Render): `GOOGLE_CLIENT_ID`,
   `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI` (a mesma URI do passo 3).
   Em desenvolvimento local com o Vite em outra porta, configure também
   `GOOGLE_FRONTEND_URL=http://localhost:5173`.

### Vagas salvas, candidaturas e alertas por e-mail

- **Vagas salvas**: o coração no card da vaga favorita a guarda na aba
  **Salvas** da página de Vagas. Fica salva na conta (servidor) e também no
  navegador (modo local) — nunca vaza para outra conta.
- **Candidaturas**: cada candidatura tem etapa — Preparação, Enviada,
  **Em análise**, Entrevista, Oferta ou Recusada — que pode ser mudada na
  hora, além de anotações e um resumo com totais por etapa.
- **Alertas de vagas**: na aba **Alertas**, crie um alerta com cargo,
  localidade e salário mínimo. A aba mostra se os e-mails estão ativos e
  como ativar o envio gratuito (SendGrid). O botão **Verificar alertas
  agora** busca vagas novas nos portais e envia **1 e-mail por alerta, com
  até 5 vagas**; cada vaga só é avisada uma vez. Ao abrir a aba, a
  verificação roda sozinha 1x por dia. E na aba **Vagas**, a atualização
  automática (a cada 60 s) já avisa na hora quando chega uma vaga que casa
  com um alerta — selo “Alerta” no card — mesmo antes do e-mail. A conta
  dona também pode verificar os alertas de todos no painel **Usuários**.
- **Agendar a verificação (opcional)**: configure `ALERTS_CHECK_TOKEN` no
  servidor com um valor aleatório longo e crie um agendador gratuito (ex.:
  [cron-job.org](https://cron-job.org), 1x ao dia) fazendo
  `POST https://seu-servidor/api/alerts/run` com o cabeçalho
  `x-alerts-token: <o mesmo valor>`. Sem o token, o gatilho é recusado.
  Nunca coloque esse token no código — só no servidor e no agendador.
- **Treino para entrevista**: no resultado do **Adaptar** ou em uma
  candidatura, toque em **Treinar entrevista**. A IA monta 5 a 8 perguntas
  sobre a empresa, a vaga e as experiências reais do currículo — sem
  inventar nada sobre a empresa ou o candidato. Você responde uma por vez
  e recebe nota, pontos fortes, o que melhorar e um modelo de resposta,
  além de dicas e perguntas para fazer ao entrevistador. Funciona com a
  chave do Gemini no navegador; sem chave, o treino é gerado localmente.
- **Candidatura por e-mail**: no card da vaga ou no resultado do
  **Adaptar**, toque em **Candidatar por e-mail**. O site prepara o
  e-mail do recrutador (quando a vaga informa; senão, você cola), o
  assunto e a carta — e abre o aplicativo de e-mail com tudo pronto. O
  PDF não vai anexado automaticamente: baixe o PDF no mesmo passo e anexe
  antes de enviar. Depois de enviar, toque em “Já enviei” e a candidatura
  é registrada como enviada em **Candidaturas**.

### Localmente (desenvolvimento)

```powershell
Copy-Item .env.example .env
# preencha AUTH_SECRET e o SMTP no .env
npm.cmd install
npm.cmd run dev
```

O site fica em `http://localhost:5173` e a API em `http://localhost:3001`.

## Principais funcionalidades

- **Vagas Reais**: busca ao vivo na **Gupy**, **LinkedIn**, **Remotar** e **Remotive**, cálculo de `% match` contra seu currículo, atalhos pré-filtrados para **Indeed Brasil** e **CIEE** (mais busca via Google Search quando o Gemini estiver configurado) e adaptação em 1 clique.
- **Importação de currículo**: leitura de PDF direto no navegador (`pdfjs-dist`), colagem de texto/LinkedIn ou perfil exemplo pronto.
- **Adaptar à Vaga**: comparação de palavras-chave presentes vs ausentes e geração sob medida em português, inglês ou espanhol sem inventar experiências.
- **4 templates A4 e exportação**: *Moderno*, *Clássico*, *Compacto* e *Minimalista ATS*, prontos para baixar em PDF ou Markdown (`.md`).
- **Cartas & Candidaturas**: criação de cartas personalizadas e funil completo de vagas com lembretes e anotações salvas automaticamente.

## Tecnologias

- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Backend:** Node.js + Express + TypeScript
- **Banco de dados:** PostgreSQL (produção) / SQLite (local)
- **IA do produto:** Google Gemini (opcional, com chave do usuário) + modo local inteligente sem chave
- **Deploy:** GitHub Pages + Supabase (Auth, Postgres RLS e Edge Functions)

## Autor

Desenvolvido por **Guilherme Broggio Sousa** ([@Morgadoxss](https://github.com/Morgadoxss)), estudante de Análise e Desenvolvimento de Sistemas (UMC) em Suzano/SP. Eu criei o VagaCerta para adaptar meu próprio currículo a cada vaga sem reescrever tudo na mão — e deixei o projeto aberto para quem está na mesma busca por uma oportunidade.
