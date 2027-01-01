import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkBreaks from './remarkBreaks';
import remarkUnderline, { remarkStrike } from './remarkUnderline';
import 'katex/dist/katex.min.css';
import './mathUpright.css';
import SmartLink from '../media/SmartLink';
import CodeLines from '../code/CodeLines';
import { InlineVideoContext, InlineVideoSlot, useInlineVideo } from '../media/InlineVideo';
import { nodeDir } from '../../lib/textDir';
import styles from './Markdown.module.css';

// Safe Markdown + math (decision 51: LaTeX inside Markdown, rendered by KaTeX).
//  * $...$ inline math, $$...$$ display math. A literal dollar sign: \$
//  * Raw HTML is still skipped, so user text can never inject markup.
//  * Code blocks and inline code are untouched (math is parsed only in text).
//  * Math is LTR and bidi-isolated inside RTL Hebrew text; prose stays RTL.
//  * ++text++ is underline (R1B-3), see remarkUnderline.js; programming text such as i++ is never touched.
//  * Invalid LaTeX renders as a small error mark instead of breaking the page.
const remarkPlugins = [remarkMath, remarkUnderline, remarkStrike];
const remarkPluginsBreaks = [...remarkPlugins, remarkBreaks];
const rehypePlugins = [[rehypeKatex, { throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' }]];

// the plain text of a fenced block: <pre><code>text</code></pre>; null when it holds anything else
function codeText(children) {
  const el = Array.isArray(children) ? (children.length === 1 ? children[0] : null) : children;
  const inner = el?.props?.children;
  if (typeof inner === 'string') return inner;
  if (Array.isArray(inner) && inner.every((c) => typeof c === 'string')) return inner.join('');
  return null;
}

const components = {
  // every block with Hebrew (or with only formulas / code / numbers) is RTL, even when it starts with a Latin letter;
  // only plain English with no Hebrew keeps the browser's choice (lib/textDir.js)
  p: ({ node, children }) => <p dir={nodeDir(node)}>{children}</p>,
  li: ({ node, children }) => <li dir={nodeDir(node)}>{children}</li>,
  // code blocks get the editor's block colours (one pastel colour per "{ }" level, CodeLines.jsx)
  pre: ({ children }) => <pre className={styles.pre} dir="ltr">{codeText(children) != null ? <CodeLines text={codeText(children)} /> : children}</pre>,
  code: ({ children, className }) => <code className={className} dir="ltr">{children}</code>,
  // a YouTube video opens in a frame under the text (InlineVideo); any other link opens in a new tab
  a: ({ href, children }) => <SmartLink href={href}>{children}</SmartLink>,
};

export default function Markdown({ children, empty = null, breaks = false }) {
  const player = useInlineVideo();
  if (!children || !children.trim()) return empty;
  return (
    <InlineVideoContext.Provider value={player.ctx}>
      <div className={styles.md}>
        <ReactMarkdown skipHtml remarkPlugins={breaks ? remarkPluginsBreaks : remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
          {children}
        </ReactMarkdown>
      </div>
      <InlineVideoSlot player={player} />
    </InlineVideoContext.Provider>
  );
}
