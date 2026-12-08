# VagaCerta — Currículos Sob Medida & Vagas Reais com IA

Aplicação web em português (PT-BR) para importar ou editar seu currículo base, buscar vagas reais abertas em portais externos, adaptar automaticamente seu currículo para cada vaga e acompanhar suas candidaturas.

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

O site tem login de verdade: cada pessoa cria sua conta com e-mail e senha, e depois de digitar a senha recebe um **código de 6 dígitos por e-mail** (vale 10 minutos, só vale uma vez). Só com o código a pessoa entra. Cada conta é única por e-mail e os dados de cada usuário (currículo, adaptações, cartas, candidaturas) ficam separados por conta — ninguém vê os dados de outra pessoa, e tentar acessar dado alheio dá erro 403.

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

1. **E-mail (grátis):** no Gmail, crie uma **senha de app** (Conta Google > Segurança > Verificação em duas etapas > Senhas de app). Nunca use a senha normal do Gmail.
2. **Servidor (grátis):** crie uma conta no [Render](https://render.com) (plano gratuito, sem cartão), New > Web Service, conecte o repositório e use o `render.yaml` do projeto. No painel do Render, configure as variáveis: `AUTH_SECRET` (Generate), `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER` (seu Gmail), `SMTP_PASS` (a senha de app), `SMTP_FROM` (seu Gmail) e `ADMIN_EMAIL` (seu e-mail).
3. Abra o endereço que o Render der (ex.: `https://vagacerta.onrender.com`): o servidor serve o site e a API juntos, e o login com código passa a funcionar. O plano gratuito "dorme" sem uso e demora ~1 minuto para acordar no primeiro acesso.

Sem SMTP configurado, o servidor recusa o envio com erro claro. Em desenvolvimento local (`npm run dev`, sem `NODE_ENV=production`), o código aparece só no log do servidor, para teste — nunca no navegador.

**Se o código não chegar (erro `Connection timeout` nos logs):** o servidor tenta primeiro a porta 587 (STARTTLS) e, se a conexão falhar, tenta a porta 465 (TLS implícito), sempre forçando IPv4 — no plano gratuito do Render a saída SMTP na 587 falha com timeout mesmo com credenciais certas, e a 465 costuma passar. As variáveis `SMTP_PORT`/`SMTP_SECURE` continuam mandando na porta principal. Se nem a 465 funcionar, confira no Render (Environment) se `SMTP_HOST=smtp.gmail.com`, `SMTP_USER` e `SMTP_FROM` são o Gmail certo e se `SMTP_PASS` é a senha de app atual (a senha de app muda se for apagada e criada de novo). Último recurso: trocar o provedor de e-mail — o [Resend](https://resend.com) tem plano gratuito e bastaria apontar `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465`, `SMTP_SECURE=true` e usar a chave da API do Resend como `SMTP_PASS` (o usuário/remetente continua sendo um e-mail verificado no Resend).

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
  localidade e salário mínimo. O botão **Verificar alertas agora** busca
  vagas novas nos portais e envia **1 e-mail por alerta, com até 5 vagas**;
  cada vaga só é avisada uma vez. A conta dona também pode verificar os
  alertas de todos no painel **Usuários**.
- **Agendar a verificação (opcional)**: configure `ALERTS_CHECK_TOKEN` no
  servidor com um valor aleatório longo e crie um agendador gratuito (ex.:
  [cron-job.org](https://cron-job.org), 1x ao dia) fazendo
  `POST https://seu-servidor/api/alerts/run` com o cabeçalho
  `x-alerts-token: <o mesmo valor>`. Sem o token, o gatilho é recusado.
  Nunca coloque esse token no código — só no servidor e no agendador.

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
