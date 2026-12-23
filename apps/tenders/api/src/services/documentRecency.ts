import { sql, type SQL } from 'drizzle-orm';
import { tenderDocuments } from '../db/schema';

/**
 * Do mais recente para o mais antigo dentro de um tipo de documento (e de uma pessoa): a emissão mais nova e, no empate, o
 * último enviado. Documentos do mesmo tipo convivem (task B); esta ordem organiza a lista do cofre (vaultDocuments.ts) e
 * escolhe a via mais recente da procuração na lista de pessoas.
 */
export const documentRecencyOrder: SQL[] = [sql`${tenderDocuments.issuedOn} desc nulls last`, sql`${tenderDocuments.id} desc`];
