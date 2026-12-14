# Reconstruir Dados da empresa e Dependentes em Licitações

## Origem e classificação

Task `.plans/tasks/refazer-perfis-licitacoes.md`. Frontend, API e deploy. O usuário autorizou a implementação e a publicação no Render ao enviar a referência.

## Estratégia

1. Ligar o cabeçalho e as abas da empresa ao modal de Configurações e preservar os destinos `?config=perfil` e `?config=usuarios`.
2. Substituir o formulário permanente por blocos de leitura e edição em modal. Reusar a validação, a lista de domínios e o salvamento do cadastro.
3. Exibir quadro societário a partir dos papéis de sócio existentes. Acrescentar ou retirar o papel na ficha da mesma pessoa, mantendo os documentos e o acesso. Exibir documentos da empresa em uma seção do perfil que usa o mesmo cofre de Documentação.
4. Substituir os cartões de Usuários por uma grade com filtro e ações. Unir usuários e fichas pelo vínculo registrado, com criação de ficha, edição, anexos e gerenciamento de acesso em modais.
5. Reaproveitar a consulta de CNPJ da conta com revisão e escolha de campos do cadastro. Associar o logotipo à conta em uma chave privada no armazenamento de objetos.
6. Conferir testes do frontend e da API, tipos, builds e carregamento responsivo. Publicar a API antes da interface quando os novos serviços forem usados pela tela.

## Arquivos verificados

- `apps/tenders/web/src/components/settings/SettingsModal.tsx`, `CompanyProfileSection.tsx`, `UsersSection.tsx`, `MemberFormDialog.tsx` e `PersonalDocuments.tsx`.
- `apps/tenders/web/src/hooks/useCompanyProfile.ts`, `apps/tenders/web/src/services/settingsService.ts` e `apps/tenders/web/src/utils/settings.ts`.
- `apps/tenders/api/src/routes/company.ts`, `apps/tenders/api/src/services/companyProfile.ts` e `apps/tenders/api/src/objectStorage.ts`.

## Verificação

Conferir leitura e gravação de dados de uma conta, acesso por titular, sincronização de papéis de sócio, vínculo de documento e recuperação de falhas. Testar busca, filtros, layout de celular e carregamento dos arquivos da versão publicada. Os dados de Editais, Contratos e autenticação permanecem no fluxo atual.
