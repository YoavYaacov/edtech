// Code completion for the live-lesson editor (teacher): language keywords and common library names, plus every word
// already in the code. Nothing is sent anywhere; it is a plain word list.
import { autocompletion, completeAnyWord } from '@codemirror/autocomplete';

const JAVA = ['public', 'private', 'protected', 'static', 'final', 'class', 'void', 'int', 'double', 'boolean', 'char',
  'long', 'float', 'String', 'new', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'default', 'true', 'false', 'null', 'this', 'import', 'extends', 'implements', 'interface', 'try', 'catch', 'finally',
  'throw', 'throws', 'Scanner', 'System.out.println', 'System.out.print', 'System.in', 'Math', 'Integer', 'Character',
  'nextInt', 'nextLine', 'nextDouble', 'length', 'charAt', 'substring', 'equals', 'main'];
const CSHARP = ['public', 'private', 'protected', 'static', 'class', 'void', 'int', 'double', 'bool', 'char', 'long',
  'string', 'new', 'return', 'if', 'else', 'for', 'foreach', 'while', 'do', 'switch', 'case', 'break', 'continue',
  'default', 'true', 'false', 'null', 'this', 'using', 'namespace', 'try', 'catch', 'finally', 'throw',
  'Console.WriteLine', 'Console.Write', 'Console.ReadLine', 'int.Parse', 'Math', 'Length', 'Main'];

function keywords(list) {
  const options = list.map((label) => ({ label, type: 'keyword' }));
  return (ctx) => {
    const word = ctx.matchBefore(/[\w.]+/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    return { from: word.from, options, validFor: /^[\w.]*$/ };
  };
}

export function codeCompletion(language) {
  return autocompletion({ override: [keywords(language === 'csharp' ? CSHARP : JAVA), completeAnyWord], activateOnTyping: true });
}
