import type { ContactInfo } from './types';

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

export type ContactLabel = 'E-mail' | 'Telefone' | 'Localização' | 'LinkedIn' | 'Portfólio';

export interface LabeledContactItem {
  label: ContactLabel;
  value: string;
}

/**
 * Itens de contato prontos para exibir, sempre com rótulo e sempre
 * válidos: e-mail sem @ não entra, telefone vai formatado. Usado pelo
 * preview e pela exportação de PDF — nenhum contato aparece solto,
 * sem rótulo, em lugar nenhum do currículo.
 */
export function buildLabeledContactItems(
  contact: Pick<ContactInfo, 'email' | 'phone' | 'location' | 'linkedin' | 'portfolio'>,
): LabeledContactItem[] {
  const items: LabeledContactItem[] = [];
  const email = (contact.email || '').trim();
  if (isValidEmail(email)) items.push({ label: 'E-mail', value: email });
  const phone = (contact.phone || '').trim();
  if (phone) items.push({ label: 'Telefone', value: formatPhoneBr(phone) });
  const location = (contact.location || '').trim();
  if (location) items.push({ label: 'Localização', value: location });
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
  out.linkedin = (contact.linkedin || '').trim();
  out.portfolio = (contact.portfolio || '').trim();
  return out;
}
