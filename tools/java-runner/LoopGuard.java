import com.sun.source.tree.BlockTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.DoWhileLoopTree;
import com.sun.source.tree.EnhancedForLoopTree;
import com.sun.source.tree.ForLoopTree;
import com.sun.source.tree.StatementTree;
import com.sun.source.tree.WhileLoopTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreeScanner;
import com.sun.source.util.Trees;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.ToolProvider;

/**
 * Makes an endless loop stop instead of freezing the student's browser tab.
 * CheerpJ runs Java on the page's own thread and cannot interrupt a busy loop, so before compiling, every loop body
 * gets a call that checks the time limit: `while (x) {` becomes `while (x) { __HvG.t();`. A loop body that is a single
 * statement is wrapped in braces. Every insertion stays on its own line, so the line numbers in compile errors are the
 * student's. Two small classes are appended after the student's last line. If anything here fails (a syntax error,
 * no javac API), the original source is compiled unchanged and the run simply has no loop guard.
 */
public final class LoopGuard {
    public static final String GUARD = "__HvG";
    public static final String STOP = "__HvStop";

    private LoopGuard() { }

    private static final class Edit implements Comparable<Edit> {
        final long pos; final String text;
        Edit(long pos, String text) { this.pos = pos; this.text = text; }
        @Override public int compareTo(Edit o) { return Long.compare(o.pos, pos); } // from the end backwards
    }

    public static String instrument(String source) {
        try {
            JavaCompiler jc = ToolProvider.getSystemJavaCompiler();
            if (jc == null) return source;
            JavaFileObject file = new SimpleJavaFileObject(URI.create("string:///Student.java"), JavaFileObject.Kind.SOURCE) {
                @Override public CharSequence getCharContent(boolean ignoreEncodingErrors) { return source; }
            };
            final boolean[] errors = { false };
            JavacTask task = (JavacTask) jc.getTask(null, null, d -> {
                if (d.getKind() == javax.tools.Diagnostic.Kind.ERROR) errors[0] = true;
            }, List.of("-proc:none"), null, List.of(file));
            Iterable<? extends CompilationUnitTree> units = task.parse();
            if (errors[0]) return source; // let the real compile report the syntax error on the original text
            SourcePositions sp = Trees.instance(task).getSourcePositions();
            List<Edit> edits = new ArrayList<>();
            for (CompilationUnitTree unit : units) {
                new TreeScanner<Void, Void>() {
                    void guard(StatementTree body) {
                        if (body == null) return;
                        long start = sp.getStartPosition(unit, body);
                        long end = sp.getEndPosition(unit, body);
                        if (start < 0 || end < 0) return;
                        if (body instanceof BlockTree) {
                            edits.add(new Edit(start + 1, " " + GUARD + ".t();"));
                        } else {
                            edits.add(new Edit(start, "{ " + GUARD + ".t(); "));
                            edits.add(new Edit(end, " }"));
                        }
                    }
                    @Override public Void visitWhileLoop(WhileLoopTree t, Void v) { guard(t.getStatement()); return super.visitWhileLoop(t, v); }
                    @Override public Void visitDoWhileLoop(DoWhileLoopTree t, Void v) { guard(t.getStatement()); return super.visitDoWhileLoop(t, v); }
                    @Override public Void visitForLoop(ForLoopTree t, Void v) { guard(t.getStatement()); return super.visitForLoop(t, v); }
                    @Override public Void visitEnhancedForLoop(EnhancedForLoopTree t, Void v) { guard(t.getStatement()); return super.visitEnhancedForLoop(t, v); }
                }.scan(unit, null);
            }
            if (edits.isEmpty()) return source;
            Collections.sort(edits);
            StringBuilder sb = new StringBuilder(source);
            for (Edit e : edits) sb.insert((int) e.pos, e.text);
            // every 4096 rounds: give the browser a moment (Thread.yield lets CheerpJ return to the page) and check the clock;
            // a hard cap on rounds stops the loop even if the clock does not move while Java holds the page's thread
            sb.append("\nfinal class ").append(GUARD).append(" { public static volatile long d = Long.MAX_VALUE; static long n; ")
              .append("static void t() { if ((++n & 4095) != 0) return; Thread.yield(); ")
              .append("if (System.currentTimeMillis() > d || n > 400000000L) throw new ").append(STOP).append("(); } }")
              .append("\nfinal class ").append(STOP).append(" extends Error { ").append(STOP)
              .append("() { super(\"time limit\", null, false, false); } }\n");
            return sb.toString();
        } catch (Throwable t) {
            return source;
        }
    }
}
