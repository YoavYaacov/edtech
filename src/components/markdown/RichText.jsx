import Markdown from './Markdown';
import { textDir } from '../../lib/textDir';

// E1 — content written before the unified editor was plain text. It keeps its exact old look (line breaks, no formatting)
// instead of being re-interpreted as Markdown. Anything written or edited on/after this moment renders as rich text.
// ⚠ Set to the merge/deploy moment of E1 (UTC). Posts and comments from the Preview window before that stay plain.
export const RICH_CONTENT_SINCE = '2026-12-08T00:00:00Z';

export function isLegacy(stamp) {
  if (!stamp) return true;
  return new Date(stamp).getTime() < new Date(RICH_CONTENT_SINCE).getTime();
}

// `stamp` = when this text was last written (edited_at ?? created_at).
export default function RichText({ children, stamp, className }) {
  if (isLegacy(stamp)) return <div className={className} style={{ whiteSpace: 'pre-wrap' }} dir={textDir(typeof children === 'string' ? children : '')}>{children}</div>;
  return <div className={className}><Markdown breaks>{children}</Markdown></div>;
}
