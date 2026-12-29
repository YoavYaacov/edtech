import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import CodeLines from '../CodeLines';
import Markdown from '../../markdown/Markdown';

describe('CodeLines', () => {
  it('keeps the text and colours each brace by level', () => {
    const { container } = render(<pre><CodeLines text={'class A\n{\n    void f()\n    {\n    }\n}'} /></pre>);
    const rows = container.querySelectorAll('code > span');
    expect(rows).toHaveLength(6);
    expect(Array.from(rows, (r) => r.textContent).join('\n')).toBe('class A\n{\n    void f()\n    {\n    }\n}');
    const braces = container.querySelectorAll('code span span');
    expect(braces).toHaveLength(4);
    expect(braces[0].className).toMatch(/l1/);
    expect(braces[1].className).toMatch(/l2/);
    expect(rows[2].style.backgroundImage).toContain('--code-block-1');
  });
  it('is used for fenced code in Markdown', () => {
    const { container } = render(<Markdown>{'טקסט\n\n```java\nif (x)\n{\n    y();\n}\n```'}</Markdown>);
    expect(container.querySelectorAll('pre code > span')).toHaveLength(4);
    expect(container.querySelector('pre').textContent).toContain('y();');
  });
});
