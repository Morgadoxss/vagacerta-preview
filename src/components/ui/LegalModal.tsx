import { useEffect, useRef } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';

export type LegalDocId = 'termos' | 'privacidade';

interface LegalSection {
  heading: string;
  body: string;
}

interface LegalDoc {
  title: string;
  intro: string;
  sections: LegalSection[];
}

/**
 * Termos de Uso e Política de Privacidade curtos e honestos, escritos
 * para o que o VagaCerta de fato faz hoje: conta por usuário, login por
 * e-mail e código (Supabase Auth), alertas de vagas por e-mail
 * (SendGrid), adaptação de currículo com IA (Gemini) e dados guardados
 * por usuário, sem mistura entre contas. Nada aqui promete emprego,
 * entrevista ou contratação.
 */
const LEGAL_DOCS: Record<LegalDocId, LegalDoc> = {
  termos: {
    title: 'Termos de Uso',
    intro:
      'Ao criar uma conta no VagaCerta, você concorda com os termos abaixo. Eles são curtos de propósito: o essencial, sem juridiquês.',
    sections: [
      {
        heading: 'O que é o VagaCerta',
        body: 'Uma ferramenta para montar e adaptar currículos para vagas específicas, buscar vagas reais, acompanhar candidaturas e treinar para entrevistas. O uso é gratuito no plano atual.',
      },
      {
        heading: 'Sua conta',
        body: 'Um e-mail = uma conta. Cada conta vê só os próprios dados — currículos, cartas, candidaturas e alertas nunca se misturam com os de outra pessoa. Você é responsável por manter sua senha em segredo e pelas informações que coloca no currículo: não invente dados, empresas ou experiências.',
      },
      {
        heading: 'Uso aceitável',
        body: 'Não use o site para fins ilegais, para tentar acessar dados de outras contas ou para enviar spam. O conteúdo gerado pela IA deve ser revisado por você antes de enviar a qualquer empresa — confira nomes, datas e experiências.',
      },
      {
        heading: 'Sem garantia de emprego',
        body: 'O VagaCerta ajuda a preparar candidaturas melhores, mas não garante emprego, entrevista ou contratação. As vagas vêm de fontes externas e podem mudar, expirar ou sair do ar sem aviso.',
      },
      {
        heading: 'Mudanças nestes termos',
        body: 'Estes termos podem mudar quando o site ganhar funções novas. A versão atualizada fica sempre nesta página.',
      },
    ],
  },
  privacidade: {
    title: 'Política de Privacidade',
    intro:
      'O que guardamos, para que usamos e como você pode apagar. Seus dados ficam separados por conta e nunca se misturam com os de outra pessoa.',
    sections: [
      {
        heading: 'Dados que guardamos',
        body: 'E-mail e senha (a senha fica guardada só como hash — ninguém, nem o dono do site, vê a sua senha), currículo, cartas, candidaturas, vagas salvas, alertas e preferências do site.',
      },
      {
        heading: 'Conta e senha',
        body: 'Sua conta fica no Supabase Auth: ao criar a conta, você confirma o e-mail por um link; se esquecer a senha, enviamos um link de redefinição que expira e só vale uma vez.',
      },
      {
        heading: 'Alertas por e-mail',
        body: 'Seus alertas ficam salvos na sua conta e as vagas que combinam ganham o selo “Alerta” na aba Vagas. O envio automático por e-mail está sendo religado nesta versão; quando ativo, vai só para quem criou um alerta ativo. Você pode pausar ou apagar o alerta quando quiser, na aba Alertas.',
      },
      {
        heading: 'Inteligência artificial',
        body: 'A adaptação do currículo, a análise, as cartas e o treino de entrevista usam o Gemini (Google). A IA só processa o conteúdo do seu currículo e da descrição da vaga quando você pede — nada é enviado sem a sua ação.',
      },
      {
        heading: 'Quem vê os seus dados',
        body: 'Só você. O dono do site vê, no painel de administração, apenas o e-mail de cadastro, a data de criação da conta e contagens — nunca senhas, códigos ou o conteúdo do seu currículo.',
      },
      {
        heading: 'Exportar e apagar',
        body: 'Você pode exportar um backup dos seus dados no rodapé do site ("Exportar backup JSON") e apagar os dados salvos neste navegador ("Reiniciar / Limpar dados"). Para apagar a sua conta no servidor, fale com o dono do site.',
      },
      {
        heading: 'Dados no navegador',
        body: 'O site guarda a sua sessão e uma cópia dos seus dados neste navegador. Limpar os dados do navegador apaga essa cópia local; a conta no servidor continua existindo até você pedir para apagar.',
      },
    ],
  },
};

interface LegalModalProps {
  /** null = fechado. */
  doc: LegalDocId | null;
  onClose: () => void;
}

export function LegalModal({ doc, onClose }: LegalModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!doc) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;
  const content = LEGAL_DOCS[doc];
  const Icon = doc === 'termos' ? FileText : ShieldCheck;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={content.title}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-card bg-card p-6 text-ink shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Icon className="h-5 w-5 shrink-0 text-accent" />
            {content.title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-accent-soft hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {content.intro}
        </p>
        <div className="mt-4 space-y-4">
          {content.sections.map((section) => (
            <div key={section.heading}>
              <h3 className="text-sm font-semibold">{section.heading}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                {section.body}
              </p>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-primary mt-6 w-full"
        >
          Entendi
        </button>
      </div>
    </div>
  );
}
