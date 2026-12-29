/**
 * Cópia adaptada de shared/contactUtils.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Limpeza e validação dos dados de contato do currículo.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
import type { ContactInfo } from './types.ts';
import { disabilityTypeLabel, sanitizePcdFields } from './pcdUtils.ts';

/**
 * Regras de contato — o que o print do Guilherme mostrou de errado:
 * um fragmento de usuário ("guilhermeroberto2727familia", sem @ e sem
 * domínio) era exibido como se fosse um e-mail, e o telefone aparecia
 * como um número solto, sem rótulo nem formatação.
 *
 * - E-mail só é e-mail com @ + domínio. Sem isso, não é apresentado
 *   como e-mail em lugar nenhum (fica vazio no parse e some do
 *   currículo até o usuário corrigir).
 * - Telefone brasileiro é exibido sempre rotulado e formatado
 *   (XX) XXXX-XXXX ou (XX) XXXXX-XXXX.
 */

const EMAIL_PATTERN = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

/** Verdadeiro somente para e-mail completo (usuário + @ + domínio). */
export function isValidEmail(value: string | undefined | null): boolean {
  const v = (value || '').trim();
  if (!v || v.length > 254) return false;
  return EMAIL_PATTERN.test(v);
}

/** Extrai só os dígitos de um telefone. */
export function phoneDigits(value: string | undefined | null): string {
  return (value || '').replace(/\D/g, '');
}

/**
 * Formata telefone brasileiro: 11 dígitos -> (XX) XXXXX-XXXX,
 * 10 dígitos -> (XX) XXXX-XXXX. Qualquer outra coisa volta como
 * estava (sem inventar dígito nenhum).
 */
export function formatPhoneBr(value: string | undefined | null): string {
  const raw = (value || '').trim();
  const digits = phoneDigits(raw);
  const d = digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits;
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return raw;
}

/** Telefone plausível: 10 ou 11 dígitos (com ou sem DDD/país). */
export function isValidPhoneBr(value: string | undefined | null): boolean {
  const digits = phoneDigits(value);
  const d = digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits;
  return d.length === 10 || d.length === 11;
}

export type ContactLabel =
  | 'E-mail'
  | 'Telefone'
  | 'Localização'
  | 'Nascimento'
  | 'PCD'
  | 'LinkedIn'
  | 'Portfólio';

export interface LabeledContactItem {
  label: ContactLabel;
  value: string;
}

/**
 * Data de nascimento — formato ISO AAAA-MM-DD, o mesmo do
 * <input type="date">. Guardada no contato; a idade é sempre
 * calculada a partir dela na hora de exibir, nunca guardada solta.
 */
export interface BirthDateParts {
  year: number;
  month: number;
  day: number;
}

/** Extrai ano/mês/dia de uma data ISO válida, ou null. */
export function parseBirthDateParts(
  value: string | undefined | null,
): BirthDateParts | null {
  const v = (value || '').trim();
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  )
    return null;
  return { year, month, day };
}

/**
 * Data de nascimento válida: data real do calendário, ano de 1900
 * em diante e nunca no futuro. Data futura ou absurda (ex.: ano
 * 1800, 30 de fevereiro) não entra no currículo.
 */
export function isValidBirthDate(
  value: string | undefined | null,
  refDate: Date = new Date(),
): boolean {
  const parts = parseBirthDateParts(value);
  if (!parts) return false;
  if (parts.year < 1900) return false;
  const d = new Date(parts.year, parts.month - 1, parts.day);
  const today = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
  );
  return d <= today;
}

/**
 * Idade completa em anos na data de referência: conta se o
 * aniversário já passou no ano corrente. Ex.: quem nasceu em
 * 06/02/2006 tem 20 anos em 10/12/2026 e 19 em 05/02/2026.
 */
export function calculateAge(
  birthDate: string | undefined | null,
  refDate: Date = new Date(),
): number | null {
  const parts = parseBirthDateParts(birthDate);
  if (!parts) return null;
  let age = refDate.getFullYear() - parts.year;
  const birthdayThisYear = new Date(
    refDate.getFullYear(),
    parts.month - 1,
    parts.day,
  );
  const today = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
  );
  if (today < birthdayThisYear) age -= 1;
  return age;
}

/**
 * "06/02/2006 · 20 anos" — o formato exibido no currículo, em
 * pt-BR. Vazio quando não há data válida (nunca inventa idade).
 */
export function formatBirthDateDisplay(
  birthDate: string | undefined | null,
  refDate: Date = new Date(),
): string {
  const parts = parseBirthDateParts(birthDate);
  if (!parts || !isValidBirthDate(birthDate, refDate)) return '';
  const age = calculateAge(birthDate, refDate);
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  return `${dd}/${mm}/${parts.year} · ${age} ${age === 1 ? 'ano' : 'anos'}`;
}

const PT_MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  'março': 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

/**
 * Extrai a data de nascimento de um texto de currículo — SOMENTE
 * quando o texto ROTULA a data como nascimento ("Data de
 * nascimento: 06/02/2006", "Nascido em 6 de fevereiro de 2006").
 * Uma data solta nunca vira data de nascimento (pode ser admissão,
 * formatura ou qualquer outra coisa), e uma idade solta ("20 anos")
 * nunca vira data. Devolve ISO (AAAA-MM-DD) ou ''.
 */
export function extractBirthDateFromText(
  text: string | undefined | null,
): string {
  const t = text || '';
  const labelPattern =
    /(?:data\s+de\s+nascimento|nascimento|nascido\s+em|nascida\s+em|\bnasc\.?|dt\.?\s*nasc\.?)\s*:?\s*/i;
  const labelMatch = t.match(labelPattern);
  if (!labelMatch || labelMatch.index === undefined) return '';
  const after = t.slice(
    labelMatch.index + labelMatch[0].length,
    labelMatch.index + labelMatch[0].length + 40,
  );
  // 06/02/2006, 06-02-2006, 06.02.2006
  const numeric = after.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (numeric) {
    const iso = `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}`;
    return isValidBirthDate(iso) ? iso : '';
  }
  // 2006-02-06
  const isoMatch = after.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return isValidBirthDate(isoMatch[0]) ? isoMatch[0] : '';
  }
  // 6 de fevereiro de 2006
  const named = after.match(/^(\d{1,2})\s+de\s+([a-zà-ú]+)\s+de\s+(\d{4})/i);
  if (named) {
    const month = PT_MONTHS[named[2].toLowerCase()];
    if (month) {
      const iso = `${named[3]}-${String(month).padStart(2, '0')}-${String(Number(named[1])).padStart(2, '0')}`;
      return isValidBirthDate(iso) ? iso : '';
    }
  }
  return '';
}

/**
 * Itens de contato prontos para exibir, sempre com rótulo e sempre
 * válidos: e-mail sem @ não entra, telefone vai formatado. Usado pelo
 * preview e pela exportação de PDF — nenhum contato aparece solto,
 * sem rótulo, em lugar nenhum do currículo.
 */
export function buildLabeledContactItems(
  contact: Pick<
    ContactInfo,
    | 'email'
    | 'phone'
    | 'location'
    | 'birthDate'
    | 'isPcd'
    | 'disabilityType'
    | 'disabilityOther'
    | 'linkedin'
    | 'portfolio'
  >,
): LabeledContactItem[] {
  const items: LabeledContactItem[] = [];
  const email = (contact.email || '').trim();
  if (isValidEmail(email)) items.push({ label: 'E-mail', value: email });
  const phone = (contact.phone || '').trim();
  if (phone) items.push({ label: 'Telefone', value: formatPhoneBr(phone) });
  const location = (contact.location || '').trim();
  if (location) items.push({ label: 'Localização', value: location });
  // Nascimento só aparece quando há data válida — nunca inventada.
  const birthDisplay = formatBirthDateDisplay(contact.birthDate);
  if (birthDisplay)
    items.push({ label: 'Nascimento', value: birthDisplay });
  // PCD só aparece quando a própria pessoa marcou no editor manual,
  // com o tipo de deficiência que ela escolheu (ou "Sim", sem tipo).
  const pcd = sanitizePcdFields(contact);
  if (pcd.isPcd) {
    items.push({
      label: 'PCD',
      value:
        disabilityTypeLabel(pcd.disabilityType, pcd.disabilityOther) ||
        'Sim',
    });
  }
  const linkedin = (contact.linkedin || '').trim();
  if (linkedin) items.push({ label: 'LinkedIn', value: linkedin });
  const portfolio = (contact.portfolio || '').trim();
  if (portfolio) items.push({ label: 'Portfólio', value: portfolio });
  return items;
}

/**
 * Higieniza um contato vindo do parser ou da IA: e-mail sem @ e domínio
 * é descartado (nunca vira "e-mail" no currículo); telefone vai
 * formatado quando tem 10/11 dígitos. Não inventa nenhum dado.
 */
export function sanitizeParsedContact(
  contact: Partial<ContactInfo>,
): Partial<ContactInfo> {
  const out: Partial<ContactInfo> = { ...contact };
  const email = (contact.email || '').trim();
  out.email = isValidEmail(email) ? email : '';
  const phone = (contact.phone || '').trim();
  out.phone = phone ? formatPhoneBr(phone) : '';
  out.fullName = (contact.fullName || '').trim();
  out.headline = (contact.headline || '').trim();
  out.location = (contact.location || '').trim();
  // Data de nascimento inválida (futura, absurda ou fora de formato)
  // é descartada — nunca vira idade no currículo.
  out.birthDate = isValidBirthDate(contact.birthDate)
    ? (contact.birthDate || '').trim()
    : '';
  // PCD nunca vem de parser/IA: mesmo que o texto importado cite
  // deficiência, só a própria pessoa marca no editor manual. A
  // marcação manual anterior é preservada na importação (App.tsx).
  out.isPcd = false;
  out.disabilityType = '';
  out.disabilityOther = '';
  out.linkedin = (contact.linkedin || '').trim();
  out.portfolio = (contact.portfolio || '').trim();
  return out;
}
