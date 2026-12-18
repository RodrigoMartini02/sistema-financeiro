import pdfMake from 'pdfmake/build/pdfmake';
import type { TFontDictionary } from 'pdfmake/interfaces';
import { definition, proposalPreviewDefinition, type PrintJob, type ProposalPreviewJob } from './pdfDefinition';
import f00 from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import f01 from '@fontsource/roboto/files/roboto-latin-700-normal.woff?url';
import f02 from '@fontsource/roboto/files/roboto-latin-400-italic.woff?url';
import f03 from '@fontsource/roboto/files/roboto-latin-700-italic.woff?url';
import f10 from '@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff?url';
import f11 from '@fontsource/noto-serif/files/noto-serif-latin-700-normal.woff?url';
import f12 from '@fontsource/noto-serif/files/noto-serif-latin-400-italic.woff?url';
import f13 from '@fontsource/noto-serif/files/noto-serif-latin-700-italic.woff?url';
import f20 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff?url';
import f21 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff?url';
import f22 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-italic.woff?url';
import f23 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-italic.woff?url';

const sources = [
  [f00, f01, f02, f03],
  [f10, f11, f12, f13],
  [f20, f21, f22, f23],
];
async function render(job: PrintJob | ProposalPreviewJob) {
  const fonts: TFontDictionary = {};
  const vfs: Record<string, string> = {};
  await Promise.all(
    ['Roboto', 'Noto Serif', 'IBM Plex Mono'].map(async (name, index) => {
      if (index && (!('pages' in job) || !job.pages.some((page) => page.text.some((run) => run.font === name)))) return;
      const [normal, bold, italics, bolditalics] = await Promise.all(
        sources[index].map(async (url, i) => {
          const file = name + i + '.woff';
          const response = await fetch(url);
          if (!response.ok) throw Error('Fonte indisponível');
          const bytes = new Uint8Array(await response.arrayBuffer());
          let binary = '';
          for (let start = 0; start < bytes.length; start += 8192)
            binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
          vfs[file] = btoa(binary);
          return file;
        }),
      );
      fonts[name] = { normal, bold, italics, bolditalics };
    }),
  );
  const document = 'pages' in job ? definition(job) : proposalPreviewDefinition(job);
  pdfMake.createPdf(document, undefined, fonts, vfs).getBlob((blob) => self.postMessage(blob));
}
self.onmessage = (event: MessageEvent<PrintJob | ProposalPreviewJob>) =>
  void render(event.data).catch((error) => self.postMessage(String(error)));
self.addEventListener('unhandledrejection', (event) => self.postMessage(String(event.reason)));
