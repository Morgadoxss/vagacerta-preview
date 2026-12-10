/**
 * Exemplo legado ("Mariana Costa Ribeiro") — detecção e migração.
 *
 * Até 2026-12-10 o currículo de exemplo tinha a identidade "Mariana
 * Costa Ribeiro" (mariana.costa@exemplo.com.br). Contas que carregaram
 * o exemplo antes dessa data ainda têm o dado antigo guardado, e a
 * detecção nova (nome/e-mail genéricos) não o reconhecia mais — o
 * painel cumprimentava "Boa tarde, Mariana.".
 *
 * Regras:
 * - O exemplo legado é detectado pelo `name` do documento, pelo
 *   e-mail do exemplo antigo, ou pelo nome completo + LinkedIn do
 *   exemplo antigo juntos. O nome sozinho nunca basta: uma usuária
 *   real chamada Mariana, com e-mail e dados próprios, NÃO é exemplo.
 * - Na carga, o exemplo legado é migrado: a identidade vira a
 *   genérica atual ("Seu nome", e-mail genérico) e o resto do conteúdo
 *   de demonstração é preservado. A saudação continua genérica.
 * - Os identificadores do exemplo legado vivem só em
 *   shared/sampleUtils.ts, como dados de detecção/migração — nenhuma
 *   tela os exibe.
 *
 * Uso: npx tsx scripts/test-legacy-sample.mts
 */
import fs from 'node:fs';
import {
  isLegacySampleResume,
  isSampleResume,
  migrateLegacySampleResume,
} from '../shared/sampleUtils.ts';
import type { ResumeDocument } from '../shared/types.ts';

const ROOT = new URL('..', import.meta.url).pathname;

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function read(rel: string): string {
  return fs.readFileSync(`${ROOT}/${rel}`, 'utf8');
}

function fakeResume(overrides: {
  name?: string;
  isSample?: boolean;
  contact?: Partial<ResumeDocument['contact']>;
}): ResumeDocument {
  return {
    id: 'main-resume',
    name: overrides.name ?? 'Meu currículo principal',
    ...(overrides.isSample !== undefined
      ? { isSample: overrides.isSample }
      : {}),
    updatedAt: new Date().toISOString(),
    template: 'lateral',
    accent: 'azul',
    contact: {
      fullName: '',
      headline: '',
      email: '',
      phone: '',
      location: '',
      linkedin: '',
      portfolio: '',
      ...(overrides.contact ?? {}),
    },
    content: {
      objective: 'Atuar como Auxiliar Administrativo',
      summary: 'Profissional com experiência em atendimento.',
      experiences: [
        {
          id: 'exp-1',
          role: 'Desenvolvedora Full-Stack Pleno',
          company: 'Fintech Horizonte',
          location: 'São Paulo, SP (Híbrido)',
          startDate: 'Mar/2023',
          endDate: 'Atual',
          current: true,
          bullets: ['Liderou a reconstrução do fluxo de onboarding.'],
        },
      ],
      education: [],
      skills: ['TypeScript', 'React'],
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
  } as ResumeDocument;
}

/** O exemplo antigo, como ficou guardado antes de 2026-12-10. */
function legacySampleResume(): ResumeDocument {
  return fakeResume({
    name: 'Currículo Base — Mariana Costa',
    isSample: true,
    contact: {
      fullName: 'Mariana Costa Ribeiro',
      headline: 'Desenvolvedora Full-Stack & Produto Digital',
      email: 'mariana.costa@exemplo.com.br',
      phone: '(11) 98765-4321',
      location: 'São Paulo, SP',
      linkedin: 'linkedin.com/in/mariana-costa-dev',
      portfolio: 'github.com/marianacosta',
    },
  });
}

/** O mesmo dado antigo, mas sem a flag isSample (cópia mais antiga). */
function legacySampleWithoutFlag(): ResumeDocument {
  const resume = legacySampleResume();
  delete (resume as Partial<ResumeDocument>).isSample;
  return resume;
}

console.log('\n=== Exemplo legado: detecção ===');

check(
  'exemplo legado é detectado pelo nome do documento',
  isLegacySampleResume(
    fakeResume({
      name: 'Currículo Base — Mariana Costa',
      contact: { email: 'outro@email.com', fullName: 'Outro Nome' },
    }),
  ),
);
check(
  'exemplo legado é detectado pelo e-mail do exemplo antigo',
  isLegacySampleResume(
    fakeResume({
      name: 'Meu currículo principal',
      contact: {
        email: 'mariana.costa@exemplo.com.br',
        fullName: 'Qualquer Nome',
      },
    }),
  ),
);
check(
  'exemplo legado é detectado por nome completo + LinkedIn juntos',
  isLegacySampleResume(
    fakeResume({
      name: 'Meu currículo principal',
      contact: {
        fullName: 'Mariana Costa Ribeiro',
        email: 'outra@coisa.com',
        linkedin: 'linkedin.com/in/mariana-costa-dev',
      },
    }),
  ),
);
check(
  'exemplo legado sem a flag isSample continua sendo exemplo',
  isSampleResume(legacySampleWithoutFlag()) &&
    isLegacySampleResume(legacySampleWithoutFlag()),
);
check(
  'exemplo novo continua sendo exemplo (flag, nome e e-mail genéricos)',
  isSampleResume(fakeResume({ name: 'Currículo de exemplo' })) &&
    isSampleResume(
      fakeResume({
        contact: { email: 'seu.email@exemplo.com.br' },
      }),
    ) &&
    isSampleResume(fakeResume({ isSample: true })),
);

console.log('\n=== Exemplo legado: migração ===');

const migrated = migrateLegacySampleResume(legacySampleResume());
check(
  'migração neutraliza o nome do documento e marca como exemplo',
  migrated.name === 'Currículo de exemplo' && migrated.isSample === true,
);
check(
  'migração neutraliza o contato (nome, e-mail, telefone, LinkedIn, portfólio)',
  migrated.contact.fullName === 'Seu nome' &&
    migrated.contact.email === 'seu.email@exemplo.com.br' &&
    migrated.contact.phone === '(11) 90000-0000' &&
    migrated.contact.linkedin === 'linkedin.com/in/seu-perfil' &&
    migrated.contact.portfolio === 'github.com/seu-usuario',
);
check(
  'migração preserva o conteúdo de demonstração (experiências, habilidades, objetivo)',
  migrated.content.experiences.length === 1 &&
    migrated.content.experiences[0].company === 'Fintech Horizonte' &&
    migrated.content.skills.join(',') === 'TypeScript,React' &&
    migrated.content.objective === 'Atuar como Auxiliar Administrativo',
);
check(
  'migração preserva o modelo e a paleta escolhidos',
  migrated.template === 'lateral' && migrated.accent === 'azul',
);
check(
  'currículo migrado é detectado como exemplo (saudação genérica)',
  isSampleResume(migrated) && !isLegacySampleResume(migrated),
);
check(
  'a identidade genérica da migração é a mesma do exemplo atual',
  read('src/data/samples.ts').includes("fullName: 'Seu nome'") &&
    read('src/data/samples.ts').includes(
      "email: 'seu.email@exemplo.com.br'",
    ) &&
    read('src/data/samples.ts').includes("phone: '(11) 90000-0000'") &&
    read('src/data/samples.ts').includes(
      "linkedin: 'linkedin.com/in/seu-perfil'",
    ),
);

console.log('\n=== Exemplo legado: usuária real não é tocada ===');

const realMariana = fakeResume({
  name: 'Meu currículo principal',
  contact: {
    fullName: 'Mariana Costa Ribeiro',
    headline: 'Analista Financeira',
    email: 'mariana.ribeiro@gmail.com',
    phone: '(11) 98888-7777',
    linkedin: 'linkedin.com/in/mariana-ribeiro',
    portfolio: 'github.com/mariana-ribeiro',
  },
});
check(
  'usuária real chamada Mariana Costa Ribeiro, com e-mail e dados próprios, NÃO é exemplo',
  !isLegacySampleResume(realMariana) && !isSampleResume(realMariana),
);
check(
  'usuária real chamada só Mariana (outro sobrenome) NÃO é exemplo',
  !isLegacySampleResume(
    fakeResume({
      contact: {
        fullName: 'Mariana Silva',
        email: 'mari.silva@gmail.com',
      },
    }),
  ),
);
check(
  'nome completo igual ao do exemplo, mas sem nenhum outro marcador, NÃO é exemplo',
  !isLegacySampleResume(
    fakeResume({
      contact: {
        fullName: 'Mariana Costa Ribeiro',
        email: 'mariana.costa.ribeiro@outlook.com',
        linkedin: '',
      },
    }),
  ),
);

console.log('\n=== Exemplo legado: carga e saudação ===');

check(
  'carga local migra o exemplo legado (useAppState)',
  read('src/hooks/useAppState.ts').includes('isLegacySampleResume') &&
    read('src/hooks/useAppState.ts').includes('migrateLegacySampleResume'),
);
check(
  'sincronização com o servidor migra o exemplo legado (App)',
  read('src/App.tsx').includes('isLegacySampleResume') &&
    read('src/App.tsx').includes('migrateLegacySampleResume') &&
    read('src/App.tsx').includes('serverLegacyMigrated'),
);
check(
  'saudação continua genérica quando o currículo é exemplo (HomePage)',
  read('src/pages/HomePage.tsx').includes(
    "const firstName = isSampleResume ? '' : fullName.trim().split(/\\s+/)[0];",
  ),
);
check(
  'nenhuma tela exibe a identidade legada: landing, exemplo, banners, saudação e App não citam "Mariana"',
  !read('src/components/ui/LoginIntro.tsx').includes('Mariana') &&
    !read('src/data/samples.ts').includes('Mariana') &&
    !read('src/pages/HomePage.tsx').includes('Mariana') &&
    !read('src/pages/ResumePage.tsx').includes('Mariana') &&
    !read('src/App.tsx').includes('Mariana') &&
    !read('src/hooks/useAppState.ts').includes('Mariana') &&
    !read('shared/types.ts').includes('Mariana'),
);
check(
  'os identificadores legados vivem só em sampleUtils.ts, como dados de detecção — nenhuma tela os usa',
  read('shared/sampleUtils.ts').includes('LEGACY_SAMPLE_RESUME_EMAIL') &&
    read('shared/sampleUtils.ts').includes('migrateLegacySampleResume') &&
    !read('src/pages/HomePage.tsx').includes('LEGACY_SAMPLE_') &&
    !read('src/pages/ResumePage.tsx').includes('LEGACY_SAMPLE_') &&
    !read('src/components/ui/LoginIntro.tsx').includes('LEGACY_SAMPLE_') &&
    !read('src/App.tsx').includes('LEGACY_SAMPLE_') &&
    !read('src/hooks/useAppState.ts').includes('LEGACY_SAMPLE_'),
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log(`FAILURES: ${failures.join(' | ')}`);
  process.exit(1);
}
