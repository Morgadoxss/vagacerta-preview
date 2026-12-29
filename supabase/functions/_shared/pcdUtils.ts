/**
 * Cópia adaptada de shared/pcdUtils.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Opções e variantes de busca PCD.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
import type { ContactInfo, DisabilityTypeId } from './types.ts';

/**
 * PCD — pessoa com deficiência.
 *
 * Pedido do Guilherme (2026-12-15): ao selecionar a opção PCD, têm
 * que aparecer as opções do tipo de deficiência que a pessoa tiver.
 *
 * Regras:
 * - O campo é opcional e só a própria pessoa marca, no editor
 *   manual. Importação e IA NUNCA preenchem nem inferem PCD — ver
 *   sanitizeParsedContact em contactUtils, que descarta esses
 *   campos de qualquer contato vindo de parser/IA.
 * - Desmarcar limpa tipo e texto livre.
 * - "Outra" guarda um texto livre curto e higienizado.
 * - O dado fica no currículo da própria conta (mesmo salvamento dos
 *   outros campos de contato, isolado por usuário) e só aparece no
 *   currículo/PDF quando a pessoa marcou.
 */

export interface DisabilityTypeOption {
  id: DisabilityTypeId;
  label: string;
}

export const DISABILITY_TYPES: DisabilityTypeOption[] = [
  { id: 'fisica', label: 'Física/motora' },
  { id: 'visual', label: 'Visual' },
  { id: 'auditiva', label: 'Auditiva' },
  { id: 'intelectual', label: 'Intelectual' },
  { id: 'psicossocial', label: 'Psicossocial/mental' },
  { id: 'multipla', label: 'Múltipla' },
  { id: 'reabilitado-inss', label: 'Reabilitado do INSS' },
  { id: 'outra', label: 'Outra' },
];

const DISABILITY_TYPE_IDS = new Set<string>(
  DISABILITY_TYPES.map((option) => option.id),
);

/** Verdadeiro somente para um id de tipo de deficiência conhecido. */
export function isDisabilityTypeId(
  value: string | undefined | null,
): value is DisabilityTypeId {
  return typeof value === 'string' && DISABILITY_TYPE_IDS.has(value);
}

/**
 * Higieniza o texto livre de "Outra": sem caracteres de controle,
 * espaços colapsados e no máximo 80 caracteres. Não inventa nada.
 */
export function sanitizeDisabilityOther(
  value: string | undefined | null,
): string {
  return (value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
}

export interface PcdFields {
  isPcd: boolean;
  disabilityType: DisabilityTypeId | '';
  disabilityOther: string;
}

/**
 * Normaliza os campos PCD de um contato guardado/editado:
 * - sem PCD marcado, tipo e texto livre somem;
 * - tipo desconhecido some (nunca vira texto solto no currículo);
 * - texto livre só existe com o tipo "outra".
 */
export function sanitizePcdFields(
  contact: Pick<ContactInfo, 'isPcd' | 'disabilityType' | 'disabilityOther'>,
): PcdFields {
  if (contact.isPcd !== true) {
    return { isPcd: false, disabilityType: '', disabilityOther: '' };
  }
  const disabilityType = isDisabilityTypeId(contact.disabilityType)
    ? contact.disabilityType
    : '';
  return {
    isPcd: true,
    disabilityType,
    disabilityOther:
      disabilityType === 'outra'
        ? sanitizeDisabilityOther(contact.disabilityOther)
        : '',
  };
}

/** Rótulo do tipo escolhido ("Física/motora", "Outra: ..."), ou ''. */
export function disabilityTypeLabel(
  type: string | undefined | null,
  other?: string | null,
): string {
  if (!isDisabilityTypeId(type)) return '';
  if (type === 'outra') {
    const text = sanitizeDisabilityOther(other);
    return text ? `Outra: ${text}` : 'Outra';
  }
  return DISABILITY_TYPES.find((option) => option.id === type)?.label ?? '';
}

/**
 * "PCD — Física/motora" para exibir no currículo; só "PCD" quando a
 * pessoa marcou PCD mas não escolheu o tipo; '' quando não marcou
 * (nada aparece para quem não selecionou).
 */
export function formatPcdDisplay(
  contact: Pick<ContactInfo, 'isPcd' | 'disabilityType' | 'disabilityOther'>,
): string {
  const fields = sanitizePcdFields(contact);
  if (!fields.isPcd) return '';
  const label = disabilityTypeLabel(
    fields.disabilityType,
    fields.disabilityOther,
  );
  return label ? `PCD — ${label}` : 'PCD';
}

/** Remove acentos e baixa a caixa, para casar texto de vaga. */
function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Palavras que indicam cada tipo de deficiência no texto de uma
 * vaga. Usadas só no filtro de vagas PCD: vaga que cita um tipo
 * diferente do escolhido sai da lista; vaga PCD que não especifica
 * tipo continua (a maioria das fontes não especifica).
 */
const DISABILITY_KEYWORDS: Record<Exclude<DisabilityTypeId, 'outra'>, RegExp> = {
  fisica:
    /\b(deficiencia fisica|deficiencia motora|fisica\/motora|cadeirante|mobilidade reduzida|amputad[oa]|parapleg|tetrapleg|hemipleg)\b/,
  visual:
    /\b(deficiencia visual|baixa visao|cegueira|cego|cega|visao monocular|monocular)\b/,
  auditiva: /\b(deficiencia auditiva|surdez|surdo|surda|perda auditiva)\b/,
  intelectual:
    /\b(deficiencia intelectual|deficiencia mental leve|sindrome de down|deficiencia cognitiva)\b/,
  psicossocial:
    /\b(deficiencia psicossocial|psicossocial|transtorno mental|deficiencia mental|tea\b|autismo|autista|espectro autista)/,
  multipla: /\b(deficiencia multipla|multiplas deficiencias)\b/,
  'reabilitado-inss': /\b(reabilitad[oa] (do|pelo) inss|reabilitacao profissional)\b/,
};

/** Tipos de deficiência citados explicitamente no texto da vaga. */
export function disabilityTypesMentionedInJob(
  text: string | undefined | null,
): DisabilityTypeId[] {
  const normalized = normalizeText(text || '');
  if (!normalized) return [];
  return (
    Object.entries(DISABILITY_KEYWORDS) as Array<
      [Exclude<DisabilityTypeId, 'outra'>, RegExp]
    >
  )
    .filter(([, pattern]) => pattern.test(normalized))
    .map(([id]) => id);
}

/**
 * A vaga PCD combina com o tipo escolhido no filtro?
 * - Sem tipo escolhido: combina.
 * - Vaga que não especifica tipo: continua na lista (não esconde
 *   vaga PCD genérica de quem escolheu um tipo).
 * - Vaga que especifica tipo(s): só fica se citar o tipo escolhido
 *   (para "outra", se citar o texto livre digitado).
 */
export function jobMatchesDisabilityType(
  jobText: string | undefined | null,
  type: string | undefined | null,
  other?: string | null,
): boolean {
  if (!isDisabilityTypeId(type)) return true;
  const mentioned = disabilityTypesMentionedInJob(jobText);
  if (type === 'outra') {
    const text = normalizeText(sanitizeDisabilityOther(other));
    if (!text) return mentioned.length === 0;
    return mentioned.length === 0 || normalizeText(jobText || '').includes(text);
  }
  return mentioned.length === 0 || mentioned.includes(type);
}

// ---------------------------------------------------------------------------
// Busca de vagas PCD nas fontes
//
// Reclamação do Guilherme (2026-12-15): "Tem muita pouca opção pra PCD
// de vagas". A causa era a mesma do antigo filtro "Jovem Aprendiz": o
// filtro PCD só filtrava a lista genérica já buscada (no feed geral, de
// 196 vagas só 1 vinha marcada como PCD). A correção é BUSCAR "PCD"
// nas fontes: buscando o termo, voltam centenas de vagas PCD reais.
// ---------------------------------------------------------------------------

/** O termo de busca já é uma busca PCD ("PCD", "pessoa com deficiência"...)? */
export function isPcdSearchQuery(query: string | undefined | null): boolean {
  const norm = normalizeText(query || '');
  return (
    /\bpcd\b/.test(norm) ||
    /pessoas? com deficiencia/.test(norm) ||
    /vaga afirmativa/.test(norm)
  );
}

/**
 * Termo efetivo da busca com o filtro PCD ligado: o termo "PCD" vai
 * junto na busca às fontes, combinado com o cargo que a pessoa
 * digitou ("auxiliar administrativo PCD"). Sem filtro PCD, o termo
 * fica exatamente como digitado.
 */
export function withPcdSearchTerm(term: string, pcdOn: boolean): string {
  const t = (term || '').trim();
  if (!pcdOn || isPcdSearchQuery(t)) return t;
  return t ? `${t} PCD` : 'PCD';
}

/**
 * Termo alternativo para a segunda rodada de busca PCD no servidor.
 * As fontes respondem conjuntos bem diferentes para "PCD" e para
 * "pessoa com deficiência" (medido em 2026-12-15: a segunda busca
 * trouxe dezenas de vagas PCD que a primeira não trouxe), então o
 * servidor busca os dois e junta sem repetir. Retorna [] quando a
 * busca não é PCD.
 */
export function pcdSearchVariants(query: string | undefined | null): string[] {
  const original = (query || '').trim();
  if (!isPcdSearchQuery(original)) return [];
  const base = original
    .replace(/\bpcd\b/gi, ' ')
    .replace(/pessoas?\s+com\s+defici[eê]ncia/gi, ' ')
    .replace(/vaga\s+afirmativa/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const variant = /pessoas?\s+com\s+defici[eê]ncia/i.test(original)
    ? base
      ? `${base} PCD`
      : 'PCD'
    : base
      ? `${base} pessoa com deficiência`
      : 'pessoa com deficiência';
  return normalizeText(variant) === normalizeText(original) ? [] : [variant];
}

/**
 * A lista na tela é o feed geral, mas o filtro PCD está ligado?
 * Aconteceu em 2026-12-15: Guilherme via só 2 vagas PCD — era o feed
 * geral (que tem ~2 PCD) filtrado pelo chip, porque a busca PCD não
 * tinha substituído a lista (aba aberta desde antes da publicação /
 * resposta antiga chegando depois da busca nova). Nesse estado a tela
 * deve refazer a busca PCD sozinha, sem a pessoa precisar tocar de novo.
 */
export function needsPcdResearch(
  pcdFilterOn: boolean,
  resultQuery: string | undefined | null,
): boolean {
  return pcdFilterOn && !isPcdSearchQuery(resultQuery);
}
