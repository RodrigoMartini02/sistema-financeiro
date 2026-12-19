import type { DocumentPage } from '../../types';
import type { EditorNode } from './studio';
import { fieldName } from './variables';

/** Modelos iniciais: nome, resumo e texto. O tipo de cada um é escolhido entre os da conta, na página de `modelPages`. */
export const models = [
  [
    'Proposta comercial',
    'Itens da proposta, valores e condições de entrega.',
    'Apresentamos nossa proposta para {notice.object}.\n{proposal.items}\nValor total de {proposal.total} ({proposal.words}).\nValidade da proposta · {proposal.validity}\nEntrega · {proposal.delivery}',
  ],
  [
    'Declaração unificada',
    'Requisitos e declarações do edital.',
    'Por meio de seu representante, a empresa declara o seguinte.\n{extra.statement}',
  ],
  [
    'Declaração de ME ou EPP',
    'Porte e enquadramento da empresa.',
    'Porte cadastrado · {company.size}\n{extra.statement}',
  ],
  [
    'Declaração sobre trabalho de menores',
    'Declaração da empresa sobre emprego de menores.',
    'Para fins de habilitação no certame, declaramos o seguinte.\n{extra.statement}',
  ],
  [
    'Credenciamento',
    'Identificação do preposto e atos autorizados.',
    'Credenciamos {extra.agent} para representar a empresa perante o órgão acima, com os seguintes poderes.\n{extra.powers}',
  ],
  [
    'Procuração',
    'Qualificação, poderes e vigência.',
    'A empresa, por seu representante {signer.name}, nomeia {extra.attorney} como procurador.\nPoderes concedidos · {extra.powers}\nVigência · {extra.term}',
  ],
  [
    'Indicação de responsável técnico',
    'Profissional, registro e objeto do contrato.',
    'Indicamos {extra.technical}, registro {extra.registration}, como responsável técnico por {notice.object}.\nAceite do profissional ____________________________',
  ],
] as const;
/** A página de cada modelo inicial, na mesma ordem de `models`: credenciamento e procuração emitidos vão para Declarações. */
export const modelPages: readonly DocumentPage[] = [
  'proposta', 'declaracoes', 'declaracoes', 'declaracoes', 'declaracoes', 'declaracoes', 'declaracoes',
];
export const token = (key: string, label = fieldName(key)) => ({ type: 'documentToken', attrs: { token: key, label } });
function paragraph(line: string, styleName?: 'date' | 'recipient'): EditorNode {
  return {
    type: 'paragraph',
    ...(styleName ? { attrs: { styleName } } : {}),
    content: line
      .split(/(\{[a-zA-Z.]+\})/)
      .filter(Boolean)
      .map((text) => (text.startsWith('{') ? token(text.slice(1, -1)) : { type: 'text', text })),
  };
}
export function modelBody(index: number): EditorNode {
  const [name, , content] = models[index];
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1, styleName: 'title' },
        content: [{ type: 'text', text: name.toUpperCase() }],
      },
      paragraph('Ao órgão {notice.agency}', 'recipient'),
      paragraph('Edital {notice.number}  ·  Processo {notice.process}', 'recipient'),
      paragraph('{company.name}  ·  CNPJ {company.cnpj}'),
      ...content.split('\n').map((line) => paragraph(line)),
      paragraph('{date.place}', 'date'),
      { type: 'signatureBlock' },
    ],
  };
}
