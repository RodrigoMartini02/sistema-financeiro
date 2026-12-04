import { isCoveredSphere, type TenderCoverage } from '../config/coverage';
import municipalities from '../data/ibge-municipalities.json';
import {
  BRAZILIAN_STATES,
  COMPANY_SIZES,
  CONTRACT_CATEGORIES,
  CONTRACT_TYPES,
  DOCUMENT_TYPES,
  GOVERNMENT_SPHERES,
  LEGAL_TYPES,
  MEMBER_JOB_TITLES,
  MEMBER_SECTORS,
  PERSON_ROLES,
  TENDER_MODALITIES,
  TENDER_SITUATIONS,
  TRACKING_STATUSES,
} from '../domains';

export interface Municipality {
  code: string;
  name: string;
  state: string;
}

export interface DomainLists {
  modalities: typeof TENDER_MODALITIES;
  situations: typeof TENDER_SITUATIONS;
  /** Esfera do órgão (filtro de Editais e de Contratos). */
  spheres: ReadonlyArray<(typeof GOVERNMENT_SPHERES)[number]>;
  states: typeof BRAZILIAN_STATES;
  trackingStatuses: typeof TRACKING_STATUSES;
  contractCategories: typeof CONTRACT_CATEGORIES;
  contractTypes: typeof CONTRACT_TYPES;
  /** Setores e cargos padrão do colaborador (formulário de usuários). */
  memberSectors: typeof MEMBER_SECTORS;
  memberJobTitles: typeof MEMBER_JOB_TITLES;
  /** Porte e tipo jurídico da empresa (perfil da empresa). */
  companySizes: typeof COMPANY_SIZES;
  legalTypes: typeof LEGAL_TYPES;
  /** Tipos de documento do cofre (com o dono, a validade padrão e o site do órgão emissor) e papéis das pessoas. */
  documentTypes: typeof DOCUMENT_TYPES;
  personRoles: typeof PERSON_ROLES;
  municipalities: ReadonlyArray<Municipality>;
}

export const IBGE_MUNICIPALITIES: ReadonlyArray<Municipality> = municipalities.flatMap(([code, name, state]) =>
  code && name && state ? [{ code, name, state }] : [],
);

export function readDomainLists(coverage?: TenderCoverage): DomainLists {
  return {
    modalities: TENDER_MODALITIES,
    situations: TENDER_SITUATIONS,
    spheres: GOVERNMENT_SPHERES.filter(({ id }) => isCoveredSphere(coverage, id)),
    states: BRAZILIAN_STATES,
    trackingStatuses: TRACKING_STATUSES,
    contractCategories: CONTRACT_CATEGORIES,
    contractTypes: CONTRACT_TYPES,
    memberSectors: MEMBER_SECTORS,
    memberJobTitles: MEMBER_JOB_TITLES,
    companySizes: COMPANY_SIZES,
    legalTypes: LEGAL_TYPES,
    documentTypes: DOCUMENT_TYPES,
    personRoles: PERSON_ROLES,
    municipalities: IBGE_MUNICIPALITIES,
  };
}
