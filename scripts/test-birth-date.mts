/**
 * Data de nascimento / idade no currículo.
 *
 * Guilherme pediu a opção de colocar idade ou data de nascimento.
 * Regras: o campo é opcional; a idade é calculada a partir da data
 * (nunca guardada solta nem inventada); a data só entra na
 * importação quando o texto a declara explicitamente como
 * nascimento; data futura ou absurda não entra.
 *
 * Uso: npx tsx scripts/test-birth-date.mts
 */
import {
  buildLabeledContactItems,
  calculateAge,
  extractBirthDateFromText,
  formatBirthDateDisplay,
  isValidBirthDate,
  sanitizeParsedContact,
} from '../shared/contactUtils.ts';
import { parseResumeLocally } from '../shared/localEngine.ts';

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

const REF = new Date(2026, 11, 10); // 10/12/2026

console.log('Idade calculada:');
check(
  'nascido em 06/02/2006 tem 20 anos em 10/12/2026',
  calculateAge('2006-02-06', REF) === 20,
  String(calculateAge('2006-02-06', REF)),
);
check(
  'um dia antes do aniversário ainda tem 19',
  calculateAge('2006-02-06', new Date(2026, 1, 5)) === 19,
  String(calculateAge('2006-02-06', new Date(2026, 1, 5))),
);
check(
  'no dia do aniversário já tem 20',
  calculateAge('2006-02-06', new Date(2026, 1, 6)) === 20,
  String(calculateAge('2006-02-06', new Date(2026, 1, 6))),
);
check(
  'nascido em 29/02/2000 tem 23 em 28/02/2024',
  calculateAge('2000-02-29', new Date(2024, 1, 28)) === 23,
  String(calculateAge('2000-02-29', new Date(2024, 1, 28))),
);
check(
  'nascido em 29/02/2000 tem 24 em 29/02/2024',
  calculateAge('2000-02-29', new Date(2024, 1, 29)) === 24,
  String(calculateAge('2000-02-29', new Date(2024, 1, 29))),
);
check(
  'data inválida não tem idade',
  calculateAge('não-é-data', REF) === null,
  String(calculateAge('não-é-data', REF)),
);

console.log('Formato de exibição:');
check(
  '"06/02/2006 · 20 anos" em 10/12/2026',
  formatBirthDateDisplay('2006-02-06', REF) === '06/02/2006 · 20 anos',
  formatBirthDateDisplay('2006-02-06', REF),
);
check(
  'sem data não exibe nada',
  formatBirthDateDisplay('', REF) === '',
  formatBirthDateDisplay('', REF),
);
check(
  'data futura não exibe nada',
  formatBirthDateDisplay('2099-01-01', REF) === '',
  formatBirthDateDisplay('2099-01-01', REF),
);

console.log('Validação:');
check('data real passada é válida', isValidBirthDate('2006-02-06', REF));
check(
  'data futura é inválida',
  !isValidBirthDate('2099-01-01', REF),
);
check('ano 1800 é inválido', !isValidBirthDate('1800-06-15', REF));
check('ano 1899 é inválido', !isValidBirthDate('1899-12-31', REF));
check(
  '30 de fevereiro não existe',
  !isValidBirthDate('2026-02-30', REF),
);
check(
  'formato brasileiro não é ISO válido',
  !isValidBirthDate('06/02/2006', REF),
);
check('vazio é inválido', !isValidBirthDate('', REF));

console.log('Extração do texto importado:');
check(
  '"Data de nascimento: 06/02/2006" vira 2006-02-06',
  extractBirthDateFromText('Data de nascimento: 06/02/2006') ===
    '2006-02-06',
  extractBirthDateFromText('Data de nascimento: 06/02/2006'),
);
check(
  '"Nascido em 6 de fevereiro de 2006" vira 2006-02-06',
  extractBirthDateFromText('Nascido em 6 de fevereiro de 2006') ===
    '2006-02-06',
  extractBirthDateFromText('Nascido em 6 de fevereiro de 2006'),
);
check(
  '"Nascimento: 2006-02-06" vira 2006-02-06',
  extractBirthDateFromText('Nascimento: 2006-02-06') === '2006-02-06',
  extractBirthDateFromText('Nascimento: 2006-02-06'),
);
check(
  'data solta sem rótulo não vira nascimento',
  extractBirthDateFromText('Admitido em 06/02/2006 na empresa.') === '',
  extractBirthDateFromText('Admitido em 06/02/2006 na empresa.'),
);
check(
  'idade solta ("20 anos") não vira data',
  extractBirthDateFromText('Tenho 20 anos e moro em Suzano.') === '',
  extractBirthDateFromText('Tenho 20 anos e moro em Suzano.'),
);
check(
  'data de nascimento futura é descartada',
  extractBirthDateFromText('Data de nascimento: 06/02/2099') === '',
  extractBirthDateFromText('Data de nascimento: 06/02/2099'),
);

console.log('Itens de contato:');
const withBirth = buildLabeledContactItems({
  email: 'gui@exemplo.com.br',
  phone: '(11) 99269-0636',
  location: 'Suzano, SP',
  birthDate: '2006-02-06',
  linkedin: '',
  portfolio: '',
});
const birthItem = withBirth.find((i) => i.label === 'Nascimento');
check(
  'com data válida aparece "Nascimento: 06/02/2006 · 20 anos"',
  birthItem?.value === `06/02/2006 · ${calculateAge('2006-02-06')} anos`,
  birthItem?.value ?? '(ausente)',
);
check(
  'sem data não aparece Nascimento',
  !buildLabeledContactItems({
    email: 'gui@exemplo.com.br',
    phone: '',
    location: '',
    birthDate: '',
    linkedin: '',
    portfolio: '',
  }).some((i) => i.label === 'Nascimento'),
);
check(
  'com data inválida não aparece Nascimento',
  !buildLabeledContactItems({
    email: 'gui@exemplo.com.br',
    phone: '',
    location: '',
    birthDate: '2099-01-01',
    linkedin: '',
    portfolio: '',
  }).some((i) => i.label === 'Nascimento'),
);

console.log('Higienização:');
check(
  'sanitize mantém data válida',
  sanitizeParsedContact({ birthDate: '2006-02-06' }).birthDate ===
    '2006-02-06',
  sanitizeParsedContact({ birthDate: '2006-02-06' }).birthDate ?? '',
);
check(
  'sanitize descarta data futura',
  sanitizeParsedContact({ birthDate: '2099-01-01' }).birthDate === '',
  sanitizeParsedContact({ birthDate: '2099-01-01' }).birthDate ?? '',
);

console.log('Parser local:');
const MINI_RESUME = `Guilherme Teste
Auxiliar Administrativo
guilherme.teste@exemplo.com.br
(11) 99269-0636
Suzano, SP
Data de nascimento: 06/02/2006

Objetivo
Busco oportunidade como Jovem Aprendiz.

Experiência
Assistente Administrativo — Empresa Exemplo
Jan/2024 – Dez/2024
- Atendimento a clientes.
`;
const parsed = parseResumeLocally(MINI_RESUME);
check(
  'parser extrai a data rotulada',
  parsed.contact.birthDate === '2006-02-06',
  parsed.contact.birthDate ?? '(ausente)',
);
check(
  'a linha de nascimento não vira habilidade',
  !parsed.content.skills.some((s) => /nasc/i.test(s)),
  parsed.content.skills.join(', '),
);

const NO_BIRTH = `João Pedro Teste
Auxiliar de Produção
joao@exemplo.com.br
(11) 98888-7777
Suzano, SP

Objetivo
Busco oportunidade como Jovem Aprendiz.

Experiência
Atendente — Loja Exemplo
Jan/2024 – Dez/2024
- Atendimento a clientes.
`;
const parsedNoBirth = parseResumeLocally(NO_BIRTH);
check(
  'sem data no texto, o campo fica vazio',
  (parsedNoBirth.contact.birthDate ?? '') === '',
  parsedNoBirth.contact.birthDate ?? '(ausente)',
);

const AGE_ONLY = `Maria Teste
Auxiliar Administrativo
maria@exemplo.com.br
(11) 97777-6666
Suzano, SP
Tenho 20 anos e muita vontade de aprender.

Objetivo
Busco oportunidade como Jovem Aprendiz.
`;
const parsedAgeOnly = parseResumeLocally(AGE_ONLY);
check(
  'só a idade ("20 anos") não vira data',
  (parsedAgeOnly.contact.birthDate ?? '') === '',
  parsedAgeOnly.contact.birthDate ?? '(ausente)',
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
