import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { eq, and, ne } from 'drizzle-orm';
import { db, pool } from '../db/client';
import { users } from '../db/schema';
import { authenticate, requireAdmin } from '../middleware/auth';
import { resolveMemberAccountId } from '../middleware/permissions';
import { validateDocument } from '../middleware/validation';
import { ensureDefaultCategories } from '../services/defaultCategories';
import { findAccountAccessWithDocument, findOwnLoginWithDocument } from '../services/documentConflicts';
import { ensureDefaultIncomeClassifications } from '../services/incomeClassificationCatalog';
import { clearUserFinancialData } from '../services/clearFinancialDataService';
import { accountWhere } from '../utils/accountFilter';
import { isActiveFamilyMember } from '../utils/familyVisibility';
import { sendRequestError } from '../utils/requestInput';
import { canViewAnalytics } from '../utils/analytics';
import { errorLogDetails } from '../utils/errorLog';

const router = Router();

// GET /api/users/me
router.get('/me', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    // SQL raw (nao Drizzle) so aqui: precisa do mesmo COALESCE(conta, login)
    // ja usado em expenses.ts/incomes.ts para o autor do lancamento — dono
    // pode ter corrigido o nome na conta sem isso refletir no cadastro de
    // login (usuarios.nome). nomeExibicao e um campo A MAIS, o campo `nome`
    // original permanece intocado (ContasTab.tsx reenvia esse valor no PUT
    // /users/me ao trocar senha; se virasse o nome da conta, sobrescreveria
    // usuarios.nome sem o usuario pedir).
    //
    // O fallback precisa ser IDENTICO ao autor_nome de expenses.ts/incomes.ts
    // (nome + sobrenome, nao so nome): os filtros de lancamentos (useEntryFilters.ts) comparam
    // nomeExibicao contra autor_nome por igualdade de string para filtrar por
    // membro, e uma divergencia aqui faz o proprio lancamento do usuario
    // desaparecer da lista para ele mesmo.
    const result = await pool.query(
      `SELECT u.id, u.nome, u.sobrenome, u.email, u.documento, u.pais, u.estado, u.cidade,
              u.telefone, u.data_nascimento, u.tipo, u.status, u.foto,
              u.plano_status, u.plano_tipo, u.plano_expiracao, u.data_cadastro,
              COALESCE(c.nome, TRIM(CONCAT(u.nome, ' ', u.sobrenome))) AS "nomeExibicao"
       FROM usuarios u
       LEFT JOIN contas c ON c.usuario_id = u.id AND c.eh_padrao = true
       WHERE u.id = $1
       LIMIT 1`,
      [req.user!.id],
    );
    const user = result.rows[0];

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, data: { ...user, canViewAnalytics: canViewAnalytics(user.tipo, user.documento) } });
  } catch (error) {
    console.error('Get me error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to get user profile' });
  }
});

// PUT /api/users/me
router.put('/me', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { nome, sobrenome, email, documento, pais, estado, cidade, telefone, data_nascimento, nova_senha } =
      req.body as Record<string, string | undefined>;

    if (!nome?.trim()) {
      res.status(400).json({ success: false, message: 'Name is required' });
      return;
    }

    const [current] = await db
      .select({ password: users.password, email: users.email, document: users.document, type: users.type })
      .from(users)
      .where(eq(users.id, req.user!.id))
      .limit(1);

    if (!current) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Sem exigência de senha atual: campo único, preenchido vira a nova
    // senha; vazio, nada muda. Decisão explícita do usuário do produto —
    // simplificação de UX assumida em troca dessa camada de confirmação.
    let newHashedPassword: string | null = null;
    if (nova_senha) {
      if (nova_senha.length < 8) {
        res.status(400).json({ success: false, message: 'New password must be at least 8 characters' });
        return;
      }
      newHashedPassword = await bcrypt.hash(nova_senha, 10);
    }

    const newEmail = email ? email.toLowerCase() : current.email!;

    if (newEmail !== current.email) {
      const [emailInUse] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, newEmail), ne(users.id, req.user!.id)))
        .limit(1);

      if (emailInUse) {
        res.status(400).json({ success: false, message: 'Email already in use' });
        return;
      }
    }

    let newDocument = current.document!;
    if (documento) {
      const cleanDoc = documento.replace(/[^\d]+/g, '');

      if (!validateDocument(cleanDoc)) {
        res.status(400).json({ success: false, message: 'CPF/CNPJ inválido' });
        return;
      }

      if (cleanDoc !== current.document) {
        // Acesso próprio: o documento não pode ser de outro acesso próprio.
        // Membro: não pode ser de quem já tem acesso à conta do vínculo.
        let documentInUse: boolean;
        if (current.type === 'membro') {
          const memberAccountId = await resolveMemberAccountId(req.user!.id);
          documentInUse = memberAccountId !== null
            && await findAccountAccessWithDocument(db, memberAccountId, cleanDoc, req.user!.id);
        } else {
          documentInUse = await findOwnLoginWithDocument(db, cleanDoc, req.user!.id);
        }

        if (documentInUse) {
          res.status(400).json({ success: false, message: 'Este CPF/CNPJ já está em uso' });
          return;
        }
      }

      newDocument = cleanDoc;
    }

    const updateData: Partial<typeof users.$inferInsert> = {
      name: nome.trim(),
      lastName: sobrenome?.trim() || null,
      email: newEmail,
      document: newDocument,
      country: pais ?? null,
      state: estado ?? null,
      city: cidade ?? null,
      telefone: telefone ?? null,
      dataNascimento: data_nascimento ?? null,
      updatedAt: new Date(),
    };
    if (newHashedPassword) updateData.password = newHashedPassword;

    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, req.user!.id))
      .returning({
        id: users.id, nome: users.name, sobrenome: users.lastName, email: users.email, documento: users.document,
        pais: users.country, estado: users.state, cidade: users.city,
        telefone: users.telefone, data_nascimento: users.dataNascimento,
      });

    res.json({ success: true, message: 'Profile updated successfully', data: updated });
  } catch (error) {
    console.error('Update me error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
});

// PUT /api/users/me/password — troca só a senha do próprio usuário, sem
// reenviar o perfil (o PUT /me grava todos os campos e apagaria os que não
// vierem). Sem exigência de senha atual, a mesma decisão do PUT /me.
router.put('/me/password', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { nova_senha: newPassword } = req.body as { nova_senha?: unknown };

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ success: false, message: 'A nova senha precisa ter pelo menos 8 caracteres' });
      return;
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const [updated] = await db
      .update(users)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(users.id, req.user!.id))
      .returning({ id: users.id });

    if (!updated) {
      res.status(404).json({ success: false, message: 'Usuário não encontrado' });
      return;
    }

    res.json({ success: true, message: 'Senha alterada' });
  } catch (error) {
    console.error('Update password error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Não foi possível alterar a senha' });
  }
});

// DELETE /api/users/me/cancel
router.delete('/me/cancel', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { senha } = req.body as { senha?: string };

    if (!senha) {
      res.status(400).json({ success: false, message: 'Provide your password to confirm cancellation' });
      return;
    }

    const [user] = await db
      .select({ password: users.password, type: users.type })
      .from(users)
      .where(eq(users.id, req.user!.id))
      .limit(1);

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (user.type === 'admin') {
      res.status(403).json({ success: false, message: 'Admin account cannot be cancelled through this flow' });
      return;
    }

    const valid = await bcrypt.compare(senha, user.password);
    if (!valid) {
      res.status(400).json({ success: false, message: 'Incorrect password' });
      return;
    }

    await pool.query(
      `UPDATE usuarios SET status = 'cancelado', plano_status = 'expirado', data_atualizacao = CURRENT_TIMESTAMP WHERE id = $1`,
      [req.user!.id],
    );

    res.json({ success: true, message: 'Account cancelled successfully' });
  } catch (error) {
    console.error('Cancel account error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to cancel account' });
  }
});

// PUT /api/users/current/photo
router.put('/current/photo', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const { foto } = req.body as { foto?: string };
    await db.update(users).set({ photo: foto ?? null, updatedAt: new Date() }).where(eq(users.id, req.user!.id));
    res.json({ success: true, message: foto ? 'Photo updated' : 'Photo removed' });
  } catch (error) {
    console.error('Update photo error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to update photo' });
  }
});

// GET /api/users/stats/general (Admin only)
router.get('/stats/general', authenticate, requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(`
      SELECT
        COUNT(*) AS total_users,
        COUNT(CASE WHEN status = 'ativo' THEN 1 END) AS active_users,
        COUNT(CASE WHEN status = 'inativo' THEN 1 END) AS inactive_users,
        COUNT(CASE WHEN status = 'bloqueado' THEN 1 END) AS blocked_users,
        COUNT(CASE WHEN tipo = 'membro' THEN 1 END) AS standard_users,
        COUNT(CASE WHEN tipo = 'titular' THEN 1 END) AS gestor_users,
        COUNT(CASE WHEN tipo = 'admin' THEN 1 END) AS admin_users,
        COUNT(CASE WHEN plano_status = 'ativo' AND tipo != 'admin' THEN 1 END) AS paying_users,
        COUNT(CASE WHEN (plano_status = 'trial' OR plano_status IS NULL) AND tipo != 'admin' THEN 1 END) AS trial_users,
        COUNT(CASE WHEN plano_status = 'expirado' AND tipo != 'admin' THEN 1 END) AS expired_users,
        COUNT(CASE WHEN status = 'cancelado' THEN 1 END) AS cancelled_users
      FROM usuarios
    `);
    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error('Get stats error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to get statistics' });
  }
});

// GET /api/users (Admin only)
router.get('/', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const { page = '1', limit = '10', search = '', tipo = '', status: statusFilter = '' } = req.query as Record<string, string>;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const offset = (pageNum - 1) * limitNum;

    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];
    let p = 0;

    if (search.trim()) {
      p++;
      conditions.push(`(LOWER(nome) LIKE LOWER($${p}) OR LOWER(email) LIKE LOWER($${p}) OR documento LIKE $${p})`);
      params.push(`%${search.trim()}%`);
    }
    if (tipo && tipo !== 'todos') {
      p++;
      conditions.push(`tipo = $${p}`);
      params.push(tipo);
    }
    if (statusFilter && statusFilter !== 'todos') {
      p++;
      conditions.push(`status = $${p}`);
      params.push(statusFilter);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;

    const countResult = await pool.query(`SELECT COUNT(*) AS total FROM usuarios ${where}`, params);
    const total = parseInt((countResult.rows[0] as { total: string }).total);

    const dataResult = await pool.query(
      `SELECT id, nome, sobrenome, email, documento, tipo, status, pais, estado, cidade, data_cadastro, data_atualizacao
       FROM usuarios ${where}
       ORDER BY nome ASC
       LIMIT $${p + 1} OFFSET $${p + 2}`,
      [...params, limitNum, offset],
    );

    res.json({
      success: true,
      data: dataResult.rows,
      pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
    });
  } catch (error) {
    console.error('List users error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to list users' });
  }
});

// POST /api/users (Admin only)
router.post('/', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const { nome, sobrenome, email, documento, senha, tipo = 'titular', status = 'ativo', pais, estado, cidade } =
      req.body as Record<string, string | undefined>;

    if (!nome || !email || !documento || !senha) {
      res.status(400).json({ success: false, message: 'Name, email, document and password are required' });
      return;
    }
    if (senha.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ success: false, message: 'Invalid email' });
      return;
    }

    const [emailExists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (emailExists) {
      res.status(400).json({ success: false, message: 'Email already registered' });
      return;
    }

    const cleanDoc = documento.replace(/[^\d]+/g, '');
    // Acesso próprio (titular/admin) só esbarra em outro acesso próprio; um
    // membro avulso, sem conta para conferir, segue esbarrando em qualquer um.
    const documentTaken = tipo === 'membro'
      ? (await db.select({ id: users.id }).from(users).where(eq(users.document, cleanDoc)).limit(1)).length > 0
      : await findOwnLoginWithDocument(db, cleanDoc);
    if (documentTaken) {
      res.status(400).json({ success: false, message: 'Este CPF/CNPJ já está cadastrado' });
      return;
    }

    const hashedPassword = await bcrypt.hash(senha, 10);
    const [created] = await db
      .insert(users)
      .values({
        name: nome,
        lastName: sobrenome?.trim() || null,
        email,
        document: cleanDoc,
        password: hashedPassword,
        type: tipo as 'membro' | 'titular' | 'admin',
        status: status as 'ativo' | 'inativo' | 'bloqueado',
        country: pais ?? null,
        state: estado ?? null,
        city: cidade ?? null,
      })
      .returning({ id: users.id, nome: users.name, sobrenome: users.lastName, email: users.email, documento: users.document, tipo: users.type, status: users.status, pais: users.country, estado: users.state, cidade: users.city, data_cadastro: users.createdAt });

    res.status(201).json({ success: true, message: 'User created successfully', data: created });
  } catch (error) {
    console.error('Create user error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to create user' });
  }
});

// GET /api/users/:id/categorias
router.get('/:id/categorias', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (isNaN(userId)) {
      res.status(400).json({ success: false, message: 'User ID must be a valid number' });
      return;
    }
    if (req.user!.id !== userId) {
      res.status(403).json({ success: false, message: 'Acesso negado' });
      return;
    }
    const result = await pool.query('SELECT categorias FROM usuarios WHERE id = $1', [userId]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Usuário não encontrado' });
      return;
    }
    const categoriasPadrao = { despesas: ['Alimentação', 'Combustível', 'Moradia'] };
    const categorias = (result.rows[0] as { categorias: unknown }).categorias ?? categoriasPadrao;
    res.json({ success: true, categorias });
  } catch (error) {
    console.error('Get categorias error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Erro ao buscar categorias' });
  }
});

// PUT /api/users/:id/categorias
router.put('/:id/categorias', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (isNaN(userId)) {
      res.status(400).json({ success: false, message: 'User ID must be a valid number' });
      return;
    }
    if (req.user!.id !== userId) {
      res.status(403).json({ success: false, message: 'Acesso negado' });
      return;
    }
    const { categorias } = req.body as { categorias?: unknown };
    if (!categorias || typeof categorias !== 'object') {
      res.status(400).json({ success: false, message: 'Categorias inválidas' });
      return;
    }
    const result = await pool.query(
      'UPDATE usuarios SET categorias = $1, data_atualizacao = CURRENT_TIMESTAMP WHERE id = $2 RETURNING id',
      [JSON.stringify(categorias), userId],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Usuário não encontrado' });
      return;
    }
    res.json({ success: true, message: 'Categorias salvas com sucesso' });
  } catch (error) {
    console.error('Put categorias error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Erro ao salvar categorias' });
  }
});

// GET /api/users/:id/cartoes
router.get('/:id/cartoes', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (isNaN(userId)) {
      res.status(400).json({ success: false, message: 'User ID must be a valid number' });
      return;
    }
    if (req.user!.id !== userId) {
      res.status(403).json({ success: false, message: 'Acesso negado' });
      return;
    }
    const { conta_id } = req.query as Record<string, string | undefined>;
    let queryStr = `SELECT c.id, c.nome AS banco, c.limite, c.dia_fechamento, c.dia_vencimento, c.cor, c.ativo, c.numero_cartao
                    FROM cartoes c
                    WHERE c.usuario_id = $1`;
    const params: unknown[] = [userId];
    const accountClause = accountWhere(conta_id ? parseInt(conta_id) : null, 2, 'c');
    queryStr += accountClause.clause;
    params.push(...accountClause.params);
    queryStr += ' ORDER BY c.id ASC';
    const result = await pool.query(queryStr, params);
    const cartoes = result.rows.map((c: Record<string, unknown>, index: number) => ({
      id: c['id'],
      banco: c['banco'],
      nome: c['banco'],
      limite: parseFloat(String(c['limite'])) || 0,
      dia_fechamento: c['dia_fechamento'],
      dia_vencimento: c['dia_vencimento'],
      cor: (c['cor'] as string) || '#3498db',
      ativo: c['ativo'] !== false,
      numero_cartao: (c['numero_cartao'] as number) || index + 1,
    }));
    res.json({ success: true, cartoes });
  } catch (error) {
    console.error('Get cartoes error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Erro ao buscar cartões' });
  }
});

// GET /api/users/:id (Admin only)
router.get('/:id', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (isNaN(userId)) {
      res.status(400).json({ success: false, message: 'User ID must be a valid number' });
      return;
    }

    const [user] = await db
      .select({ id: users.id, nome: users.name, sobrenome: users.lastName, email: users.email, documento: users.document, tipo: users.type, status: users.status, pais: users.country, estado: users.state, cidade: users.city, data_cadastro: users.createdAt, data_atualizacao: users.updatedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, data: user });
  } catch (error) {
    console.error('Get user error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to get user' });
  }
});

// PUT /api/users/:id (Admin only)
router.put('/:id', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (isNaN(userId)) {
      res.status(400).json({ success: false, message: 'User ID must be a valid number' });
      return;
    }

    const [target] = await db.select({ id: users.id, type: users.type }).from(users).where(eq(users.id, userId)).limit(1);
    if (!target) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const { nome, sobrenome, email, senha, tipo, status: newStatus, pais, estado, cidade } = req.body as Record<string, string | undefined>;

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ success: false, message: 'Invalid email' });
      return;
    }

    if (email) {
      const [emailInUse] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), ne(users.id, userId))).limit(1);
      if (emailInUse) {
        res.status(400).json({ success: false, message: 'Email already in use' });
        return;
      }
    }

    if (senha && senha.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      return;
    }

    const updateData: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (nome) updateData.name = nome;
    if (sobrenome !== undefined) updateData.lastName = sobrenome.trim() || null;
    if (email) updateData.email = email;
    if (senha) updateData.password = await bcrypt.hash(senha, 10);
    if (tipo) updateData.type = tipo as 'membro' | 'titular' | 'admin';
    if (newStatus) updateData.status = newStatus as 'ativo' | 'inativo' | 'bloqueado';
    if (pais !== undefined) updateData.country = pais || null;
    if (estado !== undefined) updateData.state = estado || null;
    if (cidade !== undefined) updateData.city = cidade || null;

    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, userId))
      .returning({ id: users.id, nome: users.name, sobrenome: users.lastName, email: users.email, documento: users.document, tipo: users.type, status: users.status, data_atualizacao: users.updatedAt });

    res.json({ success: true, message: 'User updated successfully', data: updated });
  } catch (error) {
    console.error('Update user error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to update user' });
  }
});

// PUT /api/users/:id/status (Admin only)
router.put('/:id/status', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    const { status } = req.body as { status: string };

    if (!['ativo', 'inativo', 'bloqueado'].includes(status)) {
      res.status(400).json({ success: false, message: 'Status must be: ativo, inativo or bloqueado' });
      return;
    }
    if (userId === req.user!.id) {
      res.status(400).json({ success: false, message: 'Cannot change your own status' });
      return;
    }

    const [target] = await db.select({ id: users.id, name: users.name, type: users.type }).from(users).where(eq(users.id, userId)).limit(1);
    if (!target) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ status: status as 'ativo' | 'inativo' | 'bloqueado', updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning({ id: users.id, nome: users.name, status: users.status });

    res.json({ success: true, message: 'Status updated successfully', data: updated });
  } catch (error) {
    console.error('Update status error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
});

// DELETE /api/users/:id (Admin only)
router.delete('/:id', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (userId === req.user!.id) {
      res.status(400).json({ success: false, message: 'Cannot delete your own account' });
      return;
    }

    const [user] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const countResult = await pool.query(
      `SELECT COUNT(*) AS total FROM (SELECT id FROM receitas WHERE usuario_id = $1 UNION SELECT id FROM despesas WHERE usuario_id = $1) AS data`,
      [userId],
    );
    const total = parseInt((countResult.rows[0] as { total: string }).total);

    if (total > 0) {
      res.status(400).json({
        success: false,
        message: `Cannot delete: user has ${total} financial records. Deactivate instead.`,
      });
      return;
    }

    await db.delete(users).where(eq(users.id, userId));
    res.json({ success: true, message: `User "${user.name}" deleted successfully` });
  } catch (error) {
    console.error('Delete user error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to delete user' });
  }
});

// DELETE /api/users/:id/clear-data
router.delete('/:id/clear-data', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = parseInt(req.params['id']!);
    if (req.user!.id !== userId) {
      res.status(403).json({ success: false, message: 'Access denied' });
      return;
    }

    await clearUserFinancialData(userId);

    // Membro vinculado a conta de outra pessoa nao tem catalogo proprio —
    // recriar categorias padrao aqui deixaria sobras soltas (conta_id nulo)
    // duplicando visualmente o catalogo da conta do gestor.
    if (!(await isActiveFamilyMember(userId))) {
      await ensureDefaultCategories(userId, 'pessoal');
      await ensureDefaultIncomeClassifications(userId, 'pessoal');
    }

    res.json({ success: true, message: 'System reset: data, categories, cards and notifications cleared.' });
  } catch (error) {
    sendRequestError(res, error, 'Clear data error:', req.user?.id, 'Não foi possível limpar os dados');
  }
});

export default router;
