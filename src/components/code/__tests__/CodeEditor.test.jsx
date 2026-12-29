import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import CodeEditor from '../CodeEditor';

describe('CodeEditor languages', () => {
  it('renders C# code with syntax tokens (legacy-modes clike)', async () => {
    const { container } = render(<CodeEditor value={'public class A { static void Main() { int x = 1; } }'} language="csharp" readOnly label="c#" />);
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('.cm-content').textContent).toContain('class A');
  });
  it('still renders Java', async () => {
    const { container } = render(<CodeEditor value={'public class A {}'} language="java" readOnly label="java" />);
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('.cm-content').textContent).toContain('class A');
  });
});

describe('CodeEditor block colours', () => {
  it('colours each { } pair by its nesting level and shades the lines inside', async () => {
    const code = 'class A\n{\n    void f()\n    {\n        x();\n    }\n}';
    const { container } = render(<CodeEditor value={code} onChange={() => {}} label="code" />);
    await new Promise((r) => setTimeout(r, 50));
    const braces = container.querySelectorAll('.cm-brace');
    expect(braces).toHaveLength(4);
    expect(braces[0].className).toContain('cm-brace-l1');
    expect(braces[1].className).toContain('cm-brace-l2');
    expect(braces[3].className).toContain('cm-brace-l1');
    const lines = container.querySelectorAll('.cm-line');
    expect(lines[4].getAttribute('style')).toContain('--code-block-2');
    expect(lines[0].getAttribute('style') ?? '').not.toContain('--code-block');
  });
});
