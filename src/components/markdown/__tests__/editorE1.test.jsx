import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import Markdown from '../Markdown';
import MarkdownField from '../MarkdownField';
import { htmlToMarkdown, shouldConvert } from '../htmlToMarkdown';

function Host({ variant, initial = '' }) {
  const [v, setV] = useState(initial);
  return <MarkdownField label="x" value={v} onChange={(e) => setV(e.target.value)} variant={variant} />;
}

describe('E1 display', () => {
  it('strikethrough renders, lone tildes and code stay', () => {
    const { container } = render(<Markdown>{'~~ישן~~ ו־a~b `~~x~~`'}</Markdown>);
    expect(container.querySelector('del').textContent).toBe('ישן');
    expect(container.querySelector('code').textContent).toBe('~~x~~');
    expect(container.textContent).toContain('a~b');
  });
  it('links are safe: javascript: is not an href, raw html is skipped', () => {
    const { container } = render(<Markdown>{'[a](javascript:alert(1)) <script>x</script> [b](https://e.com)'}</Markdown>);
    expect(container.querySelector('script')).toBeNull();
    expect(Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('javascript'))).toEqual([]);
    expect(container.querySelector('a[href="https://e.com"]').rel).toContain('noopener');
  });
  it('Hebrew paragraphs are RTL even when they start with a Latin letter; plain English keeps auto', () => {
    const { container } = render(<Markdown>{'שלום\n\n**i.** מה ההסתברות?\n\nI. חשבו את x\n\n$P(A)$.\n\n`a % b`\n\nhello world'}</Markdown>);
    expect(Array.from(container.querySelectorAll('p')).map((p) => p.getAttribute('dir'))).toEqual(['rtl', 'rtl', 'rtl', 'rtl', 'rtl', 'auto']);
  });
  it('list items follow the same rule', () => {
    const { container } = render(<Markdown>{'- ii. ערך\n- `x` גדול\n- only english'}</Markdown>);
    expect(Array.from(container.querySelectorAll('li')).map((li) => li.getAttribute('dir'))).toEqual(['rtl', 'rtl', 'auto']);
  });
});

describe('E1 paste conversion', () => {
  it('converts rich html', () => {
    expect(htmlToMarkdown('<p>א <b>מודגש</b> ו<i>נטוי</i> <s>x</s></p><ul><li>one</li><li>two</li></ul>'))
      .toBe('א **מודגש** ו*נטוי* ~~x~~\n\n- one\n- two');
  });
  it('drops unsafe links, scripts and images', () => {
    const md = htmlToMarkdown('<a href="javascript:x()">bad</a><script>evil()</script><img src=x onerror=y><a href="https://ok.com">ok</a>');
    expect(md).toBe('bad[ok](https://ok.com)');
  });
  it('keeps pre blocks and TeX from KaTeX', () => {
    expect(htmlToMarkdown('<pre>int i=0;\nx++;</pre>')).toBe('```\nint i=0;\nx++;\n```');
    expect(htmlToMarkdown('<span class="katex"><annotation encoding="application/x-tex">x^2</annotation></span>')).toBe('$x^2$');
  });
  it('plain or code-only html is not converted', () => {
    expect(shouldConvert('<span>hello</span>')).toBe(false);
    expect(shouldConvert('<b>x</b>')).toBe(true);
  });
});

describe('E1 field', () => {
  it('compact shows the common tools up front; the rest opens under "more tools"', async () => {
    render(<Host variant="compact" />);
    expect(screen.getByRole('button', { name: /מודגש/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'קו חוצה' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'עוד כלים' }));
    expect(screen.getByRole('button', { name: 'קו חוצה' })).toBeTruthy();
  });
  it('link button wraps the selection', async () => {
    render(<Host initial="abc" />);
    const ta = screen.getByRole('textbox');
    await userEvent.click(screen.getByRole('button', { name: 'עוד כלים' }));
    ta.setSelectionRange(0, 3);
    await userEvent.click(screen.getByRole('button', { name: /קישור/ }));
    expect(ta.value).toBe('[abc](https://)');
  });
  it('basic editing stays native: backspace, selection replace, mid-text typing, newline', async () => {
    render(<Host initial="שלום hello" />);
    const ta = screen.getByRole('textbox');
    await userEvent.click(ta);
    ta.setSelectionRange(10, 10);
    await userEvent.keyboard('{Backspace}{Backspace}');
    expect(ta.value).toBe('שלום hel');
    ta.setSelectionRange(0, 4);
    await userEvent.keyboard('X');
    expect(ta.value).toBe('X hel');
    ta.setSelectionRange(1, 1);
    await userEvent.keyboard('Q{Enter}');
    expect(ta.value).toBe('XQ\n hel');
  });
});
