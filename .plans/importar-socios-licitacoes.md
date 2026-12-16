# Plano de importação de sócios em Licitações

## Origem
Pedido em conversa e aprovação do fluxo de importação para empresas novas e existentes. Classificação fullstack.

## Resumo
Consultar o quadro de sócios e administradores (QSA) pelo CNPJ após o cadastro autenticado. Permitir ler o contrato social no navegador, conferir os CPFs e confirmar o lote.

## Escopo
### Dentro do escopo
Mostrar automaticamente o quadro societário ao concluir o cadastro e ao abrir o perfil. Validar CPF, identificação da empresa, conflitos, papéis e limite. Preservar pessoas, documentos e vínculos.
### Fora do escopo
Acesso de novos usuários, troca de papéis societários existentes, gravação em produção e mudanças no produto Finanças.

## Leitura de Contexto
A consulta pública e o perfil ignoram o QSA. O cadastro manual exige CPF válido. O cofre já tem leitor de PDFs e unicidade de CPF por conta.

## Impacto por Área
### Frontend
Entrar na revisão pelo cadastro ou pelas configurações. Usar contrato local ou do cofre e permitir completar manualmente os campos.
### Backend
Consulta específica autenticada e confirmação transacional em lote, ambas limitadas à conta da sessão.
### Banco de Dados
Reutilizar pessoa e os papéis, sem migration.
### Infra/Deploy
Sem novas dependências nem publicação.

## Arquivos Provavelmente Afetados
- apps/site/src/screens/public/LoginPage.tsx e apps/site/src/services/session.ts
- apps/tenders/api/src/services/companyLookup.ts, vaultPeople.ts, vaultInput.ts e routes/company.ts
- apps/tenders/web/src/components/settings/CompanyPartners.tsx e CompanyProfileSection.tsx
- apps/tenders/web/src/utils/certificateReader.ts e novos módulos específicos de importação e testes

## Estratégia de Implementação
Separar a consulta do QSA da consulta pública. Cruzar nome, qualificação, parte visível do CPF e contrato da mesma empresa. Submeter apenas linhas escolhidas. Não completar dígitos por inferência. Reutilizar fichas compatíveis e preservar sócios já vinculados.

## Segurança, Dados e Multi-Tenant
Limitar acesso ao perfil autorizado, evitar CPFs em logs, URLs, armazenamento do navegador e consulta pública. Usar Drizzle com filtro por conta e bloqueio das gravações concorrentes.

## Validações Necessárias
Tipos, builds e testes com dados sintéticos. Não executar operações de banco sem autorização específica.

## Testes Recomendados
QSA ausente, CPF mascarado, múltiplos sócios, divergências, contrato de outra empresa, repetição, limite da conta e isolamento.

## Riscos e Pontos de Atenção
CPF incompleto ou ambíguo exige revisão. Não inferir sócios de procuradores, testemunhas ou assinaturas. Não bloquear cadastro se a fonte falhar.

## Perguntas em Aberto
Nenhuma para a implementação local.

## Critérios de Aceite
Empresa recém-cadastrada recebe revisão, empresa existente vê automaticamente as pendências, o lote confirmado só grava pessoas válidas sem duplicações. Sem alteração na consulta pública ou nas permissões.

## Instruções Para /implementar
Preservar alterações locais em andamento e validar sem tocar em dados reais ou publicar.

## Revisão aprovada em 16/12/2026
O cadastro automático substitui a etapa de importação manual. Reaproveitar o CNPJ validado no cadastro, gravar os campos da empresa e mostrar dados complementares e quadro societário no perfil da própria conta. Completar fichas com documentos locais, sem adivinhar dados mascarados nem criar acessos. Integrar leitura em lote, avisos de prazo, checklist, sugestões de busca e minutas editáveis. Reorganizar Empresa e Dependentes e testar em navegador isolado com exemplos fictícios. Usar os emissores disponíveis e informar limitações. Sem migrações ou publicação nesta revisão.
