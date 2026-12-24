import { Router, Request, Response } from 'express';
import { pool } from '../db/client';
import { authenticate } from '../middleware/auth';
import { buildOwnerAndAccountWhere } from '../utils/ownerAndAccountWhere';
import { resolveAccountOwnerId, resolveVisibleUserIds, resolveOwnerForWrite } from '../utils/familyVisibility';
import { canWriteToAccount, ACCOUNT_ACCESS_DENIED } from '../utils/accountAccess';
import { getTodayIsoInTimezone } from '../utils/date';
import { RequestInputError, sendRequestError } from '../utils/requestInput';
import { withEntryAttachments } from '../services/attachmentService';
import { isClassificationAllowed } from '../services/incomeClassificationCatalog';
import { topUpOpenEndedContracts } from '../services/contractIncomes';
import { deferIncomes, listPendingIncomes } from '../services/fixedIncomes';
import {
  readCreateIncomeInput,
  readIncomeDuplicateQuery,
  readIncomeSuggestionsQuery,
  readReceiveIncomeInput,
  readUpdateIncomeInput,
  readIncomeDeferral,
  readIncomeMonth,
} from '../services/incomeInput';
import {
  cancelIncome,
  createIncome,
  deleteIncome,
  findIncomeForUpdate,
  findRecentIncomeDuplicate,
  getIncomeSuggestions,
  receiveIncome,
  updateIncome,
} from '../services/incomeService';
import { errorLogDetails } from '../utils/errorLog';

const router = Router();

const CATEGORY_NOT_AVAILABLE = 'Categoria indisponível para esta conta';

function buildWhereClause(
  userId: number,
  userType: string,
  queryUserId: string | undefined,
  mes: string | undefined,
  ano: string | undefined,
  accountId: string | undefined,
  visibleUserIds?: number[],
): Promise<{ where: string; params: unknown[] }> {
  return buildOwnerAndAccountWhere(userId, userType, queryUserId, mes, ano, accountId, 'r', visibleUserIds);
}

// GET /api/incomes
router.get('/', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { mes, ano, usuario_id, conta_id, escopo } = req.query as Record<string, string | undefined>;
    // Mesma regra das despesas: por padrao so os proprios lancamentos; amplia
    // para os demais membros so quando o cliente pede (escopo=familia) E o
    // solicitante tem a permissao correspondente.
    const visiveis = await resolveVisibleUserIds(req.user!.id, conta_id ? parseInt(conta_id) : null, escopo === 'familia');
    const { where, params } = await buildWhereClause(req.user!.id, req.user!.type, usuario_id, mes, ano, conta_id, visiveis);

    const result = await pool.query<{ id: number }>(
      // COALESCE com a conta padrao do autor: dono pode ter corrigido o nome
      // na conta sem isso refletir no cadastro de login (usuarios.nome).
      // O cliente vem do cadastro da conta da receita: o nome é sempre o atual.
      `SELECT r.*, cr.nome AS classificacao_nome, crp.nome AS classificacao_pai_nome, rep.nome AS representante_nome, COALESCE(ct.nome, TRIM(CONCAT(u.nome, ' ', u.sobrenome))) AS autor_nome,
              cl.nome AS cliente_nome, COALESCE(f.mes_final, make_date(COALESCE(f.ano_registrado, EXTRACT(YEAR FROM f.data_criacao)::int),12,1)) AS fixa_mes_final
       FROM receitas r
       LEFT JOIN comercial.clientes cl ON cl.id = r.cliente_id AND cl.conta_id = r.conta_id
       LEFT JOIN classificacoes_receita cr ON cr.id = r.classificacao_id
       LEFT JOIN classificacoes_receita_fixas f ON f.id = r.classificacao_fixa_id AND f.usuario_id = r.usuario_id AND f.conta_id = r.conta_id
       LEFT JOIN classificacoes_receita crp ON crp.id = cr.parent_id
       LEFT JOIN representantes rep ON rep.id = r.representante_id
       LEFT JOIN usuarios u ON u.id = r.usuario_id
       LEFT JOIN contas ct ON ct.usuario_id = u.id AND ct.eh_padrao = true
       ${where} ORDER BY r.data_recebimento DESC`,
      params,
    );

    // Só os metadados dos anexos, numa consulta para a lista toda: o arquivo se abre pelo link de cada anexo.
    res.json({ success: true, data: await withEntryAttachments('income', result.rows) });
  } catch (error) {
    console.error('List incomes error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to list incomes' });
  }
});

router.get('/pending', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawAccount = req.query['accountId'];
    const accountId = rawAccount === undefined ? null : Number(rawAccount);
    if (accountId !== null && (!Number.isInteger(accountId) || accountId <= 0)) throw new RequestInputError('Conta inválida');
    res.json({ success: true, data: await listPendingIncomes(req.user!.id, accountId, readIncomeMonth(req.query['month'])) });
  } catch (error) { sendRequestError(res, error, 'Pending incomes:', req.user?.id, 'Não foi possível buscar as receitas previstas'); }
});

router.patch('/defer', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const input = readIncomeDeferral(req.body);
    res.json({ success: true, data: await deferIncomes(req.user!.id, input.accountId, input.ids, input.deferred) });
  } catch (error) { sendRequestError(res, error, 'Defer incomes:', req.user?.id, 'Não foi possível alterar o adiamento'); }
});

// GET /api/incomes/suggestions?description=&account_id=
router.get('/suggestions', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const query = readIncomeSuggestionsQuery(req.query as Record<string, unknown>);
    res.json({ success: true, data: await getIncomeSuggestions(req.user!.id, query) });
  } catch (error) {
    sendRequestError(res, error, 'Income suggestions error:', req.user?.id, 'Não foi possível buscar as sugestões');
  }
});

// GET /api/incomes/duplicate?description=&amount=&client=&account_id=&exclude_id=
router.get('/duplicate', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const query = readIncomeDuplicateQuery(req.query as Record<string, unknown>);
    res.json({ success: true, data: { duplicate: await findRecentIncomeDuplicate(req.user!.id, query) } });
  } catch (error) {
    sendRequestError(res, error, 'Income duplicate check error:', req.user?.id, 'Não foi possível conferir se a receita já foi lançada');
  }
});

// POST /api/incomes — a receita e, na Fixa (billingType 'fixed' + endMonth), a série mensal até o mês final, numa transação
router.post('/', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const input = readCreateIncomeInput(req.body);
    if (!(await canWriteToAccount(input.accountId, req.user!.id))) {
      throw new RequestInputError(ACCOUNT_ACCESS_DENIED);
    }
    if (!(await isClassificationAllowed(req.user!.id, input.accountId, input.categoryId))) {
      throw new RequestInputError(CATEGORY_NOT_AVAILABLE);
    }
    // Comissão, horas do contrato e estoque saem do catálogo da conta (o
    // titular); a receita fica com quem lançou.
    const catalogOwnerId = await resolveAccountOwnerId(req.user!.id, input.accountId);
    const created = await createIncome(req.user!.id, catalogOwnerId, input);
    res.status(201).json({ success: true, message: 'Income created', data: created });
  } catch (error) {
    // Estoque insuficiente (StockError) é erro de quem lança: a mensagem diz quanto há disponível.
    sendRequestError(res, error, 'Create income error:', req.user?.id, 'Não foi possível registrar a receita. Tente novamente.');
  }
});

// PUT /api/incomes/:id — edita uma receita; conta, observação e status não mudam
router.put('/:id', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const incomeId = Number(req.params['id']);
    // Alterar lançamento de outro membro exige a permissão correspondente; sem
    // ela, a resposta é a mesma de registro inexistente.
    const ownerId = Number.isInteger(incomeId)
      ? await resolveOwnerForWrite('receitas', incomeId, req.user!.id)
      : null;
    const current = ownerId === null ? null : await findIncomeForUpdate(ownerId, incomeId);
    if (ownerId === null || current === null) {
      throw new RequestInputError('Receita não encontrada', 404);
    }

    const input = readUpdateIncomeInput(req.body);
    // A classificação que a receita já tem continua aceita: lançamentos antigos
    // podem apontar para classificações de antes do catálogo da conta.
    if (input.categoryId !== current.classificationId
      && !(await isClassificationAllowed(req.user!.id, current.accountId, input.categoryId))) {
      throw new RequestInputError(CATEGORY_NOT_AVAILABLE);
    }
    const updated = await updateIncome(ownerId, incomeId, current, input, getTodayIsoInTimezone(), req.user!.id);
    if (!updated) {
      throw new RequestInputError('Receita não encontrada', 404);
    }
    res.json({ success: true, message: 'Income updated', data: updated });
  } catch (error) {
    sendRequestError(res, error, 'Update income error:', req.user?.id, 'Não foi possível salvar a receita. Tente novamente.');
  }
});

// POST /api/incomes/contract-top-up — checagem ao abrir o sistema: completa as 12
// mensalidades à frente dos contratos sem prazo das contas de quem pediu (a rotina
// diária faz o mesmo para todas). As fixas manuais têm limite explícito e não
// passam por aqui.
router.post('/contract-top-up', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const contractIncomes = await topUpOpenEndedContracts({ userId: req.user!.id });
    res.json({ success: true, data: { contractIncomes } });
  } catch (error) {
    console.error('Top up contract incomes error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to top up contract incomes' });
  }
});

// PUT /api/incomes/:id/receber — a receita de contrato com representante gera a comissão aqui
router.put('/:id/receber', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { incomeId, ownerId } = await resolveIncomeOwner(req.params['id'], req.user!.id);
    const input = readReceiveIncomeInput(req.body);
    const received = await receiveIncome(ownerId, incomeId, input);
    if (!received) {
      throw new RequestInputError('Receita prevista não encontrada', 404);
    }
    res.json({ success: true, message: 'Income received', data: received });
  } catch (error) {
    sendRequestError(res, error, 'Receive income error:', req.user?.id, 'Não foi possível receber a receita. Tente novamente.');
  }
});

/** Dono da receita para escrever: sem permissão, a resposta é a mesma de receita inexistente. */
async function resolveIncomeOwner(rawId: string | undefined, requesterId: number): Promise<{ incomeId: number; ownerId: number }> {
  const incomeId = Number(rawId);
  const ownerId = Number.isInteger(incomeId) && incomeId > 0
    ? await resolveOwnerForWrite('receitas', incomeId, requesterId)
    : null;
  if (ownerId === null) {
    throw new RequestInputError('Receita não encontrada', 404);
  }
  return { incomeId, ownerId };
}

// PUT /api/incomes/:id/cancelar — devolve o estoque vendido e cancela a comissão não paga
router.put('/:id/cancelar', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { incomeId, ownerId } = await resolveIncomeOwner(req.params['id'], req.user!.id);
    if (!(await cancelIncome(ownerId, incomeId))) {
      throw new RequestInputError('Receita não encontrada', 404);
    }
    res.json({ success: true, message: 'Income cancelled' });
  } catch (error) {
    sendRequestError(res, error, 'Cancel income error:', req.user?.id, 'Não foi possível cancelar a receita. Tente novamente.');
  }
});

// DELETE /api/incomes/:id — devolve o estoque vendido e cancela a comissão não paga, se a receita não estava cancelada
router.delete('/:id', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { incomeId, ownerId } = await resolveIncomeOwner(req.params['id'], req.user!.id);
    if (!(await deleteIncome(ownerId, incomeId))) {
      throw new RequestInputError('Receita não encontrada', 404);
    }
    res.json({ success: true, message: 'Income deleted' });
  } catch (error) {
    sendRequestError(res, error, 'Delete income error:', req.user?.id, 'Não foi possível excluir a receita. Tente novamente.');
  }
});

export default router;
