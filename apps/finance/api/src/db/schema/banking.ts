import { sql } from 'drizzle-orm';
import {
  boolean, check, date, decimal, index, integer, jsonb, pgTable, serial, text, timestamp, unique, uuid, varchar,
} from 'drizzle-orm/pg-core';
import { accounts } from './accounts';
import { categories } from './categories';
import { expenses } from './expenses';
import { incomeClassifications } from './incomeClassifications';
import { incomes } from './incomes';
import { users } from './users';

export const bankConnections = pgTable('conexoes_bancarias', {
  id: serial('id').primaryKey(),
  ownerId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  itemId: uuid('item_externo').notNull(),
  bankAccountId: uuid('conta_externa').notNull(),
  accountFingerprint: text('identificador_conta'),
  label: varchar('nome', { length: 120 }).notNull(),
  startDate: date('data_inicial').notNull(),
  status: text('status').$type<'waiting' | 'active' | 'action_required' | 'error' | 'paused'>().notNull().default('waiting'),
  autoReconcile: boolean('conciliacao_automatica').notNull().default(false),
  consentExpiresAt: timestamp('consentimento_expira_em', { withTimezone: true, mode: 'string' }),
  lastSyncAt: timestamp('ultima_sincronizacao', { withTimezone: true, mode: 'string' }),
}, (table) => [
  unique('conexoes_bancarias_item_conta_unique').on(table.itemId, table.bankAccountId),
  unique('conexoes_bancarias_carteira_identificador_unique').on(table.accountId, table.accountFingerprint),
  index('conexoes_bancarias_usuario_conta_idx').on(table.ownerId, table.accountId),
]);

export const bankTransactions = pgTable('movimentacoes_bancarias', {
  id: serial('id').primaryKey(),
  connectionId: integer('conexao_id').notNull().references(() => bankConnections.id, { onDelete: 'cascade' }),
  externalId: uuid('transacao_externa').notNull(),
  providerId: text('id_instituicao'),
  itemId: uuid('item_externo').notNull(),
  description: varchar('descricao', { length: 255 }).notNull(),
  descriptionKey: text('descricao_normalizada').notNull(),
  amount: decimal('valor', { precision: 10, scale: 2 }).notNull(),
  date: date('data_movimentacao').notNull(),
  direction: text('direcao').$type<'credit' | 'debit'>().notNull(),
  method: text('metodo'),
  kind: text('tipo').$type<'ordinary' | 'own_transfer' | 'review'>().notNull(),
  bankStatus: text('status_banco').$type<'posted' | 'pending' | 'removed'>().notNull(),
  resolution: text('conciliacao').$type<'review' | 'linked' | 'transfer' | 'ignored'>().notNull().default('review'),
  needsRecheck: boolean('requer_revisao').notNull().default(false),
  expenseId: integer('despesa_id').references(() => expenses.id, { onDelete: 'set null' }),
  incomeId: integer('receita_id').references(() => incomes.id, { onDelete: 'set null' }),
}, (table) => [
  unique('movimentacoes_bancarias_conexao_transacao_unique').on(table.connectionId, table.externalId),
  unique('movimentacoes_bancarias_despesa_unique').on(table.expenseId),
  unique('movimentacoes_bancarias_receita_unique').on(table.incomeId),
  index('movimentacoes_bancarias_conexao_data_idx').on(table.connectionId, table.date, table.id),
  index('movimentacoes_bancarias_provedor_idx').on(table.connectionId, table.providerId),
  check('movimentacoes_bancarias_um_lancamento', sql`${table.expenseId} IS NULL OR ${table.incomeId} IS NULL`),
]);

export const bankRules = pgTable('regras_conciliacao_bancaria', {
  id: serial('id').primaryKey(),
  connectionId: integer('conexao_id').notNull().references(() => bankConnections.id, { onDelete: 'cascade' }),
  descriptionKey: text('descricao_normalizada').notNull(),
  direction: text('direcao').$type<'credit' | 'debit'>().notNull(),
  method: text('metodo').notNull(),
  categoryId: integer('categoria_id').references(() => categories.id, { onDelete: 'cascade' }),
  classificationId: integer('classificacao_id').references(() => incomeClassifications.id, { onDelete: 'cascade' }),
}, (table) => [
  unique('regras_conciliacao_bancaria_match_unique').on(table.connectionId, table.direction, table.descriptionKey, table.method),
  check('regras_conciliacao_bancaria_categoria', sql`(
    ${table.direction} = 'credit' AND ${table.classificationId} IS NOT NULL AND ${table.categoryId} IS NULL
  ) OR (
    ${table.direction} = 'debit' AND ${table.categoryId} IS NOT NULL AND ${table.classificationId} IS NULL
  )`),
]);

export const bankSyncEvents = pgTable('eventos_sincronizacao_bancaria', {
  connectionId: integer('conexao_id').notNull().references(() => bankConnections.id, { onDelete: 'cascade' }),
  eventId: text('evento_id').notNull(),
  type: text('tipo').$type<'snapshot' | 'status' | 'created' | 'updated' | 'deleted'>().notNull(),
  itemId: uuid('item_externo').notNull(),
  transactionIds: jsonb('ids_transacoes').$type<string[]>(),
  createdFrom: timestamp('transacoes_desde', { withTimezone: true, mode: 'string' }),
  attempts: integer('tentativas').notNull().default(0),
  runAfter: timestamp('executar_apos', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  completedAt: timestamp('concluido_em', { withTimezone: true, mode: 'string' }),
}, (table) => [
  unique('eventos_sincronizacao_bancaria_unique').on(table.connectionId, table.eventId),
  index('eventos_sincronizacao_bancaria_pendentes_idx').on(table.runAfter).where(sql`${table.completedAt} IS NULL`),
]);

export type BankConnection = typeof bankConnections.$inferSelect;
export type BankTransaction = typeof bankTransactions.$inferSelect;
export type BankSyncEvent = typeof bankSyncEvents.$inferSelect;
