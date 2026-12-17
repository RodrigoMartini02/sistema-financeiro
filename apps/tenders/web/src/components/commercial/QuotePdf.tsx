import type { QuoteSummary } from '../../../../api/src/services/commercialQuote';
import { AttachmentPreviewDialog } from '../AttachmentPreviewDialog';

type QuoteRef = Pick<QuoteSummary, 'number' | 'year' | 'revision'>;

export const reference = (item: QuoteRef, revision = item.revision) =>
  item.number + '/' + item.year + ' · r' + revision;

export function QuotePdfDialog({
  quote,
  file = quote,
  onClose,
}: {
  quote: QuoteRef & Pick<QuoteSummary, 'pdfId'>;
  file?: Pick<QuoteSummary, 'revision' | 'pdfId'>;
  onClose: () => void;
}) {
  if (!file.pdfId) return null;
  return (
    <AttachmentPreviewDialog
      title={'Prévia do PDF · ' + reference(quote, file.revision)}
      path={'/commercial/files/' + file.pdfId + '/preview'}
      onClose={onClose}
    />
  );
}
