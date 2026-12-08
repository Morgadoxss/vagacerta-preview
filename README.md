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

## Principais funcionalidades

- **Vagas Reais**: busca ao vivo na **Gupy**, **LinkedIn**, **Remotar** e **Remotive**, cálculo de `% match` contra seu currículo, atalhos pré-filtrados para **Indeed Brasil** e **CIEE** (mais busca via Google Search quando o Gemini estiver configurado) e adaptação em 1 clique.
- **Importação de currículo**: leitura de PDF direto no navegador (`pdfjs-dist`), colagem de texto/LinkedIn ou perfil exemplo pronto.
- **Adaptar à Vaga**: comparação de palavras-chave presentes vs ausentes e geração sob medida em português, inglês ou espanhol sem inventar experiências.
- **4 templates A4 e exportação**: *Moderno*, *Clássico*, *Compacto* e *Minimalista ATS*, prontos para baixar em PDF ou Markdown (`.md`).
- **Cartas & Candidaturas**: criação de cartas personalizadas e funil completo de vagas com lembretes e anotações salvas automaticamente.
