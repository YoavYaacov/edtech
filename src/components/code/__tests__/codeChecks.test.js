import { describe, expect, it } from 'vitest';
import { findCodeIssues } from '../codeChecks';

const ok = `import java.util.Scanner;

public class Main
{
    // comment without ;
    public static void main(String[] args)
    {
        Scanner in = new Scanner(System.in);
        int x = in.nextInt();
        if (x > 0)
            System.out.println("positive {");
        else if (x < 0)
        {
            System.out.println("neg");
        }
        for (int i = 0; i < 3; i++)
        {
            x = x
                + i;
        }
        do
        {
            x--;
        } while (x > 0);
        switch (x)
        {
            case 1:
                break;
            default:
                break;
        }
        System.out.println(
            x);
    }
}`;

describe('findCodeIssues', () => {
  it('stays quiet on correct Java in both brace styles', () => {
    expect(findCodeIssues(ok)).toEqual([]);
    expect(findCodeIssues('class A {\n  void f() {\n    if (x) {\n      y();\n    } else {\n      z();\n    }\n  }\n}')).toEqual([]);
  });
  it('stays quiet on correct C#', () => {
    const cs = 'using System;\nnamespace N\n{\n    [Serializable]\n    public class P\n    {\n        static void Main()\n        {\n            string s = @"a""}";\n            Console.WriteLine($"{s}");\n            foreach (var c in s)\n                Console.Write(c);\n        }\n    }\n}';
    expect(findCodeIssues(cs)).toEqual([]);
  });
  it('points at a missing ;', () => {
    const code = 'class A\n{\n    void f()\n    {\n        int x = 5\n        x++\n        System.out.println(x)\n    }\n}';
    expect(findCodeIssues(code)).toEqual([
      { line: 5, kind: 'semicolon', ch: ';' },
      { line: 6, kind: 'semicolon', ch: ';' },
      { line: 7, kind: 'semicolon', ch: ';' },
    ]);
  });
  it('points at a brace that is never closed, and skips the ; guess then', () => {
    const issues = findCodeIssues('class A\n{\n    void f()\n    {\n        int x = 5\n}');
    expect(issues).toEqual([{ line: 2, kind: 'unclosed', ch: '{' }]);
  });
  it('points at a closer with no opener and at an unclosed (', () => {
    expect(findCodeIssues('class A\n{\n}\n}')).toEqual([{ line: 4, kind: 'unopened', ch: '}' }]);
    expect(findCodeIssues('class A\n{\n    void f()\n    {\n        g(1, 2;\n    }\n}')).toEqual([{ line: 5, kind: 'unclosed', ch: '(' }]);
  });
  it('flags do-while without ;', () => {
    expect(findCodeIssues('do\n{\n    x--;\n} while (x > 0)\n')).toEqual([{ line: 4, kind: 'semicolon', ch: ';' }]);
  });
  it('ignores brackets in strings and comments', () => {
    expect(findCodeIssues('class A\n{\n    // {\n    /* ( */\n    String s = "[";\n    char c = \'}\';\n}')).toEqual([]);
  });
});
