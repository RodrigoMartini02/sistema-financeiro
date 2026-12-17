import { useState } from 'react';
import type { Material, MaterialKind } from '../services/commercial';
import { commercialData } from '../services/commercial';
import { CatalogList, materialNames, SaveBar, useCatalogSave } from '../components/commercial/Catalog';
import { card, control, Field, grid, muted, Workspace, DownloadFile } from '../components/commercial/Kit';

function MaterialForm({ account, item, close }: { account: number; item?: Material; close: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [kind, setKind] = useState<MaterialKind>(item?.kind ?? 'folder');
  const [file, select] = useState<File>();
  const [error, fail] = useState<Error | null>(null);
  const [reading, read] = useState(false);
  const save = useCatalogSave(account, 'materials', item?.id, close);
  const limit = kind === 'video' ? 25 : 10;
  const accept =
    kind === 'video'
      ? '.mp4'
      : '.jpg,.jpeg,.png,.pdf' + (kind === 'presentation' ? ',.pptx' : kind === 'manual' ? ',.docx' : '');
  async function submit(archived = false) {
    fail(null);
    if (file && file.size > limit * 1024 * 1024) return fail(Error('Tamanho máximo de ' + limit + ' MB.'));
    read(true);
    try {
      save.mutate({
        name,
        kind,
        archived,
        revision: item?.revision ?? 0,
        file: file ? { name: file.name, data: await commercialData(file) } : undefined,
      });
    } catch {
      fail(Error('Não foi possível ler o arquivo.'));
    } finally {
      read(false);
    }
  }
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {item && <DownloadFile id={item.file.id} name={item.file.name} />}
      <fieldset disabled={save.isPending || reading || item?.archived} className={grid}>
        <Field label="Título">
          <input className={control} value={name} onChange={(e) => setName(e.target.value)} required maxLength={180} />
        </Field>
        <Field label="Tipo">
          <select
            className={control}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as MaterialKind);
              select(undefined);
              fail(null);
            }}
          >
            {Object.entries(materialNames).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field wide label={item ? 'Substituir arquivo' : 'Arquivo'}>
          <input
            className={control}
            type="file"
            key={kind}
            required={!item || kind !== item.kind}
            accept={accept}
            onChange={(e) => select(e.target.files?.[0])}
          />
        </Field>
      </fieldset>
      <p className={muted}>
        Até {limit} MB · {accept.split(',').join(' · ')}. A substituição preserva os anexos das propostas anteriores.
      </p>
      <SaveBar
        archived={item?.archived}
        busy={save.isPending || reading}
        onArchive={item ? () => void submit(!item.archived) : undefined}
        error={error ?? save.error}
      />
    </form>
  );
}

export default function MaterialsScreen() {
  return (
    <Workspace>
      {(account) => (
        <CatalogList
          account={account}
          kind="materials"
          title="Materiais comerciais"
          action="Novo material"
          form={(item, close) => <MaterialForm {...{ account, item, close }} />}
          summary={(item) => (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className={muted}>
                {materialNames[item.kind]} · {Math.ceil(item.file.size / 1024)} KB
              </p>
              <DownloadFile id={item.file.id} name={item.file.name} />
            </div>
          )}
        />
      )}
    </Workspace>
  );
}
