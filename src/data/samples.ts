import {
  ApplicationRecord,
  JobInput,
  ResumeDocument,
} from '@shared/types';

export const EMPTY_RESUME: ResumeDocument = {
  id: 'main-resume',
  name: 'Meu currículo principal',
  updatedAt: new Date().toISOString(),
  template: 'lateral',
  accent: 'azul',
  contact: {
    fullName: '',
    headline: '',
    email: '',
    phone: '',
    location: '',
    isPcd: false,
    disabilityType: '',
    disabilityOther: '',
    linkedin: '',
    portfolio: '',
  },
  content: {
    objective: '',
    summary: '',
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    sectionOrder: [
      'objective',
      'summary',
      'experiences',
      'skills',
      'education',
      'languages',
      'certifications',
    ],
  },
};

export const SAMPLE_RESUME: ResumeDocument = {
  id: 'main-resume',
  name: 'Currículo de exemplo',
  isSample: true,
  updatedAt: new Date().toISOString(),
  template: 'lateral',
  accent: 'azul',
  contact: {
    fullName: 'Seu nome',
    headline: 'Desenvolvedora Full-Stack & Produto Digital',
    email: 'seu.email@exemplo.com.br',
    phone: '(11) 90000-0000',
    location: 'São Paulo, SP',
    linkedin: 'linkedin.com/in/seu-perfil',
    portfolio: 'github.com/seu-usuario',
  },
  content: {
    objective:
      'Atuar como Desenvolvedora Full-Stack em produtos digitais de alta escala.',
    summary:
      'Desenvolvedora Full-Stack com mais de 4 anos de experiência criando produtos digitais de alta escala com TypeScript, React, Node.js e bancos SQL/NoSQL. Forte atuação junto a times de Produto e Design (UX), foco em acessibilidade, performance web (Core Web Vitals) e entregas orientadas a métricas de conversão e retenção.',
    experiences: [
      {
        id: 'exp-1',
        role: 'Desenvolvedora Full-Stack Pleno',
        company: 'Fintech Horizonte',
        location: 'São Paulo, SP (Híbrido)',
        startDate: 'Mar/2023',
        endDate: 'Atual',
        current: true,
        bullets: [
          'Liderou a reconstrução do fluxo de onboarding web em React, TypeScript e Tailwind CSS, elevando a taxa de conclusão de cadastro de 61% para 79% em três meses.',
          'Projetou APIs REST em Node.js e PostgreSQL com cache em Redis, reduzindo o tempo médio de resposta (p95) de 480ms para 145ms.',
          'Implementou testes automatizados com Vitest e Playwright e estruturou pipeline CI/CD no GitHub Actions, diminuindo regressões em produção em 42%.',
          'Atuou em squad ágil (Scrum/Kanban) com PMs e designers para priorizar backlog usando métricas de funil e experimentação A/B.',
        ],
      },
      {
        id: 'exp-2',
        role: 'Desenvolvedora Front-end Júnior',
        company: 'Varejo Conectado',
        location: 'Remoto',
        startDate: 'Jan/2021',
        endDate: 'Fev/2023',
        current: false,
        bullets: [
          'Desenvolveu componentes reutilizáveis de Design System em React com foco em acessibilidade (WCAG AA) e responsividade mobile-first.',
          'Otimizou carregamento de vitrines de e-commerce e lazy loading de imagens, melhorando o LCP de 3,8s para 1,9s e aumentando vendas móveis em 14%.',
          'Integrou checkout com APIs de pagamento e antifraude, além de painéis de acompanhamento de pedidos com gráficos interativos.',
        ],
      },
      {
        id: 'exp-3',
        role: 'Estagiária em Engenharia de Software',
        company: 'Estúdio Nuvem',
        location: 'Campinas, SP',
        startDate: 'Fev/2020',
        endDate: 'Dez/2020',
        current: false,
        bullets: [
          'Apoiou o desenvolvimento de aplicações web internas em JavaScript, HTML5, CSS3 e SQL.',
          'Participou de revisões de código, documentação de endpoints REST e correção de bugs reportados por clientes.',
        ],
      },
    ],
    education: [
      {
        id: 'edu-1',
        degree: 'Bacharelado em Ciência da Computação',
        institution: 'Universidade Estadual de Campinas (UNICAMP)',
        period: '2017 – 2021',
        details: 'Projeto de conclusão focado em usabilidade e otimização de aplicações web.',
      },
    ],
    skills: [
      'TypeScript',
      'React',
      'Next.js',
      'Node.js',
      'Tailwind CSS',
      'PostgreSQL',
      'APIs REST',
      'Git / GitHub Actions',
      'Testes Automatizados',
      'Core Web Vitals',
      'Acessibilidade (WCAG)',
      'Scrum / Produto',
    ],
    languages: [
      { id: 'lang-1', name: 'Português', level: 'Nativo' },
      { id: 'lang-2', name: 'Inglês', level: 'Avançado (C1)' },
      { id: 'lang-3', name: 'Espanhol', level: 'Intermediário (B1)' },
    ],
    certifications: [
      {
        id: 'cert-1',
        title: 'AWS Certified Cloud Practitioner',
        issuer: 'Amazon Web Services',
        year: '2024',
        description: 'Fundamentos de arquitetura em nuvem, segurança e deploy escalável.',
      },
      {
        id: 'cert-2',
        title: 'Design Systems & Acessibilidade na Prática',
        issuer: 'Formação Especializada',
        year: '2023',
        description: 'Padronização de componentes, tokens visuais e leitores de tela.',
      },
    ],
    sectionOrder: [
      'objective',
      'summary',
      'experiences',
      'skills',
      'education',
      'languages',
      'certifications',
    ],
  },
};

export const SAMPLE_JOBS: JobInput[] = [
  {
    title: 'Desenvolvedor(a) Front-end Pleno',
    company: 'Nubank',
    location: 'São Paulo, SP',
    workMode: 'Remoto',
    url: 'https://nubank.com.br/carreiras',
    language: 'pt-BR',
    tone: 'tecnico',
    description: `Buscamos Pessoa Desenvolvedora Front-end Pleno para atuar em squads de experiência do cliente, construindo interfaces rápidas, acessíveis e confiáveis para milhões de usuários.

Responsabilidades:
- Desenvolver e manter aplicações web escaláveis utilizando React, TypeScript e Tailwind CSS ou CSS moderno.
- Garantir alta qualidade técnica com testes automatizados (Vitest, Jest, Testing Library ou Playwright).
- Otimizar performance (Core Web Vitals, LCP, bundle splitting) e acessibilidade digital (WCAG).
- Colaborar de perto com Product Managers, Designers e engenheiros de backend na integração de APIs REST e GraphQL.
- Participar de code reviews, evolução do Design System e métricas de conversão do produto.

Requisitos:
- Experiência sólida com React e TypeScript em produção.
- Conhecimento em testes automatizados, CI/CD e Git.
- Vivência com Design Systems, acessibilidade e responsividade mobile-first.
- Boa comunicação em português e inglês técnico para leitura/escrita.
- Diferenciais: Next.js, GraphQL, observabilidade e experimentação A/B.`,
  },
  {
    title: 'Analista de Produto & Dados Jr/Pleno',
    company: 'Magalu',
    location: 'São Paulo, SP',
    workMode: 'Híbrido',
    url: 'https://carreiras.magazineluiza.com.br',
    language: 'pt-BR',
    tone: 'equilibrado',
    description: `Estamos contratando Analista de Produto & Dados para acelerar a jornada de conversão no nosso marketplace e aplicativo.

O que você vai fazer:
- Mapear funis de conversão, retenção e onboarding, transformando dados em hipóteses de melhoria.
- Conduzir testes A/B junto aos times de engenharia, UX e negócios.
- Escrever consultas SQL para análise exploratória e acompanhar dashboards de KPIs.
- Apoiar a priorização do backlog em ritos ágeis (Scrum/Kanban) e documentar requisitos funcionais e técnicos.
- Colaborar diretamente com desenvolvedores front-end e back-end para destravar integrações de APIs e melhorias de performance.

O que procuramos:
- Experiência prévia com produtos digitais, tecnologia ou análise de dados.
- Conhecimento prático de SQL, análise de funil, testes A/B e métricas de produto.
- Familiaridade com metodologias ágeis, UX e visão centrada no cliente.
- Capacidade analítica e comunicação clara com áreas técnicas e de negócio.`,
  },
];

export const SAMPLE_APPLICATIONS: ApplicationRecord[] = [
  {
    id: 'app-sample-1',
    company: 'Nubank',
    role: 'Desenvolvedor(a) Front-end Pleno',
    location: 'São Paulo, SP',
    workMode: 'Remoto',
    url: 'https://nubank.com.br/carreiras',
    status: 'entrevista',
    matchScore: 89,
    sentDate: '2026-12-01',
    followUpDate: '2026-12-09',
    notes: 'Conversa técnica marcada para terça-feira às 14h. Revisar métricas de LCP e WCAG.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'app-sample-2',
    company: 'Magalu',
    role: 'Analista de Produto & Dados Jr/Pleno',
    location: 'São Paulo, SP',
    workMode: 'Híbrido',
    url: 'https://carreiras.magazineluiza.com.br',
    status: 'enviada',
    matchScore: 76,
    sentDate: '2026-12-04',
    followUpDate: '2026-12-11',
    notes: 'Currículo adaptado enviado pelo portal; falar com recrutadora caso não haja retorno até sexta.',
    updatedAt: new Date().toISOString(),
  },
];
