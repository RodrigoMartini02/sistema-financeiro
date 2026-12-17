import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy } from 'lucide-react';
import { Button } from '@ui/components/button';
import { focusRow, rowActionProps } from '../components/listActions';
import { ProductMaterials, type Attachment } from '../components/commercial/ProductMaterials';
import {
  card,
  control,
  Feedback,
  Field,
  Heading,
  Pager,
  row,
  Search,
  useSearch,
  Workspace,
} from '../components/commercial/Kit';
import {
  catalogPage,
  commercialData,
  commercialGet,
  commercialKey,
  commercialPost,
  type ProductDetail,
  type ProductInput,
} from '../services/commercial';

export default function ProductsScreen() {
  return <Workspace>{(account) => <Products account={account} />}</Workspace>;
}

function Products({ account }: { account: number }) {
  const navigate = useNavigate();
  const [params, go] = useSearchParams();
  const id = params.get('id');
  const clone = id ? null : params.get('clonar');
  const source = id || clone;
  const editing = !!source || params.has('novo');
  const filters = useSearch(account + ':products');
  const { q, page, archived } = filters;
  const position = useRef<{ scroll: number; focus: string } | undefined>(undefined);
  const [message, notify] = useState('');
  const list = useQuery({
    queryKey: [...commercialKey(account), 'products', 'catalog', q, page, archived],
    queryFn: ({ signal }) => catalogPage(q, page, archived, signal),
    enabled: !editing,
  });
  const detail = useQuery({
    queryKey: [...commercialKey(account), 'products', 'detail', source],
    queryFn: ({ signal }) =>
      commercialGet<ProductDetail>('products/' + encodeURIComponent(String(source)), signal),
    enabled: !!source,
    gcTime: 0,
  });

  useEffect(() => {
    if (editing) {
      window.scrollTo(0, 0);
      return;
    }
    const target = position.current;
    if (!target || !list.data) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, target.scroll);
      (document.getElementById(target.focus) ?? document.getElementById('add-product'))?.focus({
        preventScroll: true,
      });
      position.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, list.data]);

  function open(params: Record<string, string>, focus: string) {
    position.current = { scroll: window.scrollY, focus };
    notify('');
    go(params);
  }
  function close(text = '') {
    notify(text);
    if (position.current) navigate(-1);
    else go({}, { replace: true });
  }

  if (editing)
    return (
      <>
        <header className={row}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Voltar à lista"
            aria-label="Voltar à lista"
            onClick={() => close()}
          >
            <ArrowLeft size={19} aria-hidden />
          </Button>
          <h1 className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#087281] dark:text-[#66d8d6]">
            {clone ? 'Clonar produto' : id ? 'Editar produto' : 'Novo produto'}
          </h1>
        </header>
        <Feedback pending={detail.isLoading} error={detail.error} />
        {(!source || detail.data) && (
          <ProductForm
            key={params.toString()}
            account={account}
            product={detail.data}
            clone={!!clone}
            close={close}
          />
        )}
      </>
    );

  return (
    <>
      <Heading title="Produtos">
        <Button id="add-product" onClick={() => open({ novo: '1' }, 'add-product')}>
          Adicionar produto
        </Button>
      </Heading>
      <section className={card}>
        <Search state={filters} label="Buscar produto" placeholder="Nome do produto" archive />
        {message && <p role="status">{message}</p>}
        <Feedback
          pending={list.isLoading}
          error={list.error}
          empty={list.data?.length === 0 ? 'Nenhum produto encontrado.' : undefined}
        />
        {!!list.data?.length && (
          <table aria-label="Produtos" className="w-full table-fixed text-left text-sm">
            <thead className="text-xs text-slate-600 dark:text-slate-300">
              <tr>
                <th scope="col" className="px-2 py-2">
                  Produto
                </th>
                <th scope="col" className="w-24 text-center">
                  Materiais
                </th>
                <th scope="col" className="w-16 text-center">
                  Clonar
                </th>
              </tr>
            </thead>
            <tbody>
              {list.data.slice(0, 20).map(({ id, name, materialCount }) => (
                <tr
                  key={id}
                  id={'product-' + id}
                  className={'border-t border-slate-200 dark:border-slate-700 ' + focusRow}
                  {...rowActionProps<HTMLTableRowElement>('Abrir ' + name, () => open({ id }, 'product-' + id))}
                >
                  <td className="break-words px-2 py-3 font-medium">{name}</td>
                  <td className="text-center tabular-nums">{materialCount}</td>
                  <td className="py-1.5 text-center">
                    <Button
                      type="button"
                      id={'clone-' + id}
                      variant="secondary"
                      size="icon"
                      title="Clonar produto"
                      aria-label={'Clonar ' + name}
                      onClick={() => open({ clonar: id }, 'clone-' + id)}
                    >
                      <Copy size={17} aria-hidden />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager state={filters} more={(list.data?.length ?? 0) > 20} />
      </section>
    </>
  );
}

function ProductForm({
  account,
  product,
  clone,
  close,
}: {
  account: number;
  product?: ProductDetail;
  clone: boolean;
  close: (text: string) => void;
}) {
  const client = useQueryClient();
  // Uma consulta em segundo plano não pode trocar a revisão que originou o formulário.
  const [current] = useState(clone ? undefined : product);
  const submitting = useRef(false);
  const [name, setName] = useState(current?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [attachments, setAttachments] = useState<Attachment[]>(
    () => product?.materials.filter((item) => !clone || !item.archived) ?? [],
  );
  const save = useMutation({
    mutationFn: async (archived: boolean) => {
      const input: ProductInput = {
        name,
        description,
        archived,
        revision: current?.revision ?? 0,
        materialIds: [],
        uploads: [],
      };
      for (const item of attachments) {
        if (item instanceof File) input.uploads.push({ name: item.name, data: await commercialData(item) });
        else input.materialIds.push(item.id);
      }
      return commercialPost(current ? 'products/' + current.id : 'products', input, current ? 'PUT' : 'POST');
    },
    onError: () => {
      submitting.current = false;
    },
    onSuccess: () => {
      const keys = commercialKey(account);
      void client.invalidateQueries({ queryKey: [...keys, 'products'] });
      void client.invalidateQueries({ queryKey: [...keys, 'pricing', 'catalog'] });
    },
  });
  const busy = save.isPending || save.isSuccess;
  function submit(archive: boolean) {
    if (submitting.current || !name.trim()) return;
    submitting.current = true;
    save.mutate(archive, {
      onSuccess: () =>
        close(archive ? 'Produto arquivado.' : current?.archived ? 'Produto reativado.' : 'Produto salvo.'),
    });
  }
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Field label="Nome">
          <input
            className={control + ' mt-1'}
            autoFocus
            required
            maxLength={180}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Descrição">
          <textarea
            className={control + ' mt-1 min-h-32 resize-y'}
            rows={5}
            maxLength={6000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <ProductMaterials
          items={attachments}
          change={(items) => {
            if (save.isError) save.reset();
            setAttachments(items);
          }}
        />
        <Feedback error={save.error} />
        <div className={row + ' justify-end'}>
          {current && !current.archived && (
            <Button
              type="button"
              variant="secondary"
              disabled={!name.trim()}
              onClick={() => {
                if (window.confirm('Arquivar este produto?')) submit(true);
              }}
            >
              Arquivar
            </Button>
          )}
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? 'Salvando…' : current?.archived ? 'Reativar' : 'Salvar'}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
