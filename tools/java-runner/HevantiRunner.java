import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.security.Permission;

/**
 * Compiles and runs ONE student program inside CheerpJ (Java in the browser, no server).
 * Built by tools/java-runner/build.sh into public/java/hevanti-runner.jar. The web page calls:
 *   cheerpjRunMain("HevantiRunner", "/app/java/hevanti-runner-<ver>.jar", sourceText, inputText, outDir, fileName, mainClass, timeoutMs)
 * The code and the input come in as arguments (plain strings), so nothing depends on CheerpJ's JS-side file areas.
 * and reads outDir/result.txt: first line = status, the rest = what the student should see.
 * Statuses: OK, COMPILE_ERROR, RUNTIME_ERROR, TIMEOUT, NO_MAIN, NO_COMPILER, INTERNAL.
 * Nothing here touches the network; the student's code never leaves the device.
 */
public class HevantiRunner {
    static final int MAX_OUTPUT = 20000;

    /** Thrown by the capped output stream: stops a program that prints forever. */
    static final class OutputLimit extends Error {
        OutputLimit() { super("output limit"); }
    }

    /** Stops System.exit from ending the whole page's JVM: the program just ends there. */
    static final class ExitCalled extends SecurityException {
        final int status;
        ExitCalled(int status) { super("exit " + status); this.status = status; }
    }

    static final class CappedStream extends OutputStream {
        final java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
        boolean truncated;
        @Override public synchronized void write(int b) {
            if (buf.size() >= MAX_OUTPUT) { truncated = true; throw new OutputLimit(); }
            buf.write(b);
        }
        @Override public synchronized void write(byte[] b, int off, int len) {
            for (int i = 0; i < len; i++) write(b[off + i]);
        }
        synchronized String text() { return new String(buf.toByteArray(), StandardCharsets.UTF_8); }
        synchronized byte[] bytes() { return buf.toByteArray(); }
    }

    /** Library mode (cheerpjRunLibrary): one warm JVM for all runs, the result comes back as a string, no file read. */
    public static String runJob(String sourceText, String inputText, String outDir, String fileName, String mainClass, int timeoutMs) {
        try {
            return run(sourceText, inputText, outDir, fileName, mainClass, timeoutMs);
        } catch (Throwable t) {
            return "INTERNAL\n" + t;
        }
    }

    public static void main(String[] args) {
        String outDir = args.length > 2 ? args[2] : "/files/hv";
        String result;
        try {
            result = run(args[0], args[1], outDir, args[3], args[4], Long.parseLong(args[5]));
        } catch (Throwable t) {
            result = "INTERNAL\n" + t;
        }
        try {
            new File(outDir).mkdirs();
            try (FileOutputStream f = new FileOutputStream(new File(outDir, "result.txt"))) {
                f.write(result.getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException e) {
            System.err.println("hevanti-runner: cannot write result: " + e);
        }
    }

    /** What a successful compile hands to the run: the main method, and the loop guard's deadline field (or null). */
    static final class Prepared {
        Method main; java.lang.reflect.Field guard; long compileMs;
    }

    /** Compiles the student's code (loop-guarded copy, see LoopGuard). Returns a Prepared, or the finished result text. */
    static Object prepare(String sourceText, String outDir, String fileName, String mainClass) throws Exception {
        File classes = new File(outDir, "classes");
        classes.mkdirs();
        File src = new File(outDir, fileName);
        long t0 = System.currentTimeMillis();
        String guarded;
        try { guarded = LoopGuard.instrument(sourceText); } catch (Throwable e) { guarded = sourceText; }
        boolean hasGuard = !guarded.equals(sourceText);
        write(src, guarded);
        StringWriter diag = new StringWriter();
        Boolean ok = compile(src.getPath(), classes.getPath(), new PrintWriter(diag, true));
        if (ok == null) return "NO_COMPILER\n";
        if (!ok && hasGuard) {
            // errors are reported on the student's own text, never on the guarded copy
            write(src, sourceText);
            diag = new StringWriter();
            ok = compile(src.getPath(), classes.getPath(), new PrintWriter(diag, true));
            hasGuard = false;
            if (ok == null) return "NO_COMPILER\n";
        }
        long compileMs = System.currentTimeMillis() - t0;
        if (!ok) return "COMPILE_ERROR " + compileMs + " 0\n" + diag.toString().replace(src.getParent() + File.separator, "");
        URLClassLoader loader = new URLClassLoader(new URL[] { classes.toURI().toURL() }, HevantiRunner.class.getClassLoader());
        Prepared p = new Prepared();
        p.compileMs = compileMs;
        try {
            Class<?> c = Class.forName(mainClass, true, loader);
            p.main = c.getMethod("main", String[].class);
            if (!Modifier.isStatic(p.main.getModifiers())) return "NO_MAIN\n";
        } catch (ClassNotFoundException | NoSuchMethodException e) {
            return "NO_MAIN\n";
        }
        if (hasGuard) {
            String pkg = mainClass.lastIndexOf('.') >= 0 ? mainClass.substring(0, mainClass.lastIndexOf('.') + 1) : "";
            try { p.guard = Class.forName(pkg + LoopGuard.GUARD, true, loader).getField("d"); } catch (Throwable ignore) { p.guard = null; }
        }
        return p;
    }

    static String run(String sourceText, String inputText, String outDir, String fileName, String mainClass, long timeoutMs) throws Exception {
        Object prep = prepare(sourceText, outDir, fileName, mainClass);
        if (prep instanceof String) return (String) prep;
        Prepared pr = (Prepared) prep;
        long compileMs = pr.compileMs;
        long t1 = System.currentTimeMillis();
        final Method main = pr.main;
        if (pr.guard != null) {
            try { pr.guard.setLong(null, System.currentTimeMillis() + timeoutMs); } catch (Throwable ignore) { }
        }

        // 2. run with the prepared input (non-interactive fallback), capped output and a time limit
        byte[] input = inputText.getBytes(StandardCharsets.UTF_8);
        CappedStream cap = new CappedStream();
        PrintStream out = new PrintStream(cap, true, "UTF-8");
        PrintStream oldOut = System.out, oldErr = System.err;
        java.io.InputStream oldIn = System.in;
        SecurityManager oldSm = System.getSecurityManager();
        final Throwable[] failure = new Throwable[1];
        final boolean[] exited = new boolean[1];
        String status;
        try {
            installExitGuard();
            System.setIn(new ByteArrayInputStream(input));
            System.setOut(out);
            System.setErr(out);
            Thread t = new Thread(() -> {
                try {
                    main.invoke(null, (Object) new String[0]);
                } catch (InvocationTargetException e) {
                    Throwable cause = e.getCause();
                    if (cause instanceof ExitCalled) exited[0] = true;
                    else failure[0] = cause;
                } catch (Throwable e) {
                    failure[0] = e;
                }
            }, "main");
            t.setDaemon(true);
            t.start();
            t.join(timeoutMs);
            if (t.isAlive() || (failure[0] != null && LoopGuard.STOP.equals(failure[0].getClass().getSimpleName()))) {
                if (t.isAlive()) stopThread(t);
                failure[0] = null;
                status = "TIMEOUT";
            } else if (failure[0] instanceof OutputLimit || cap.truncated) {
                status = "OK";
            } else if (failure[0] != null) {
                status = "RUNTIME_ERROR";
            } else {
                status = "OK";
            }
        } finally {
            out.flush();
            System.setOut(oldOut);
            System.setErr(oldErr);
            System.setIn(oldIn);
            try { System.setSecurityManager(oldSm); } catch (Throwable ignore) { }
        }

        // first line: status, then compile and run times in ms (for measuring; the page shows only the status)
        StringBuilder sb = new StringBuilder(status).append(' ').append(compileMs).append(' ').append(System.currentTimeMillis() - t1).append('\n');
        sb.append(cap.text());
        if (cap.truncated) sb.append("\n[TRUNCATED]");
        if ("RUNTIME_ERROR".equals(status)) {
            sb.append("\n[EXCEPTION]\n").append(studentTrace(failure[0]));
        }
        return sb.toString();
    }

    static void write(File f, String text) throws IOException {
        try (FileOutputStream out = new FileOutputStream(f)) { out.write(text.getBytes(StandardCharsets.UTF_8)); }
    }

    static Boolean compile(String source, String classesDir, PrintWriter diag) {
        String[] args = { "-encoding", "UTF-8", "-nowarn", "-d", classesDir, source };
        try {
            Class<?> tp = Class.forName("javax.tools.ToolProvider");
            Object compiler = tp.getMethod("getSystemJavaCompiler").invoke(null);
            if (compiler != null) {
                OutputStream sink = new OutputStream() {
                    @Override public void write(int b) { diag.write(b); }
                    @Override public void write(byte[] b, int off, int len) { diag.write(new String(b, off, len, StandardCharsets.UTF_8)); }
                };
                Method run = compiler.getClass().getMethod("run", java.io.InputStream.class, OutputStream.class, OutputStream.class, String[].class);
                run.setAccessible(true);
                int code = (Integer) run.invoke(compiler, null, sink, sink, args);
                diag.flush();
                return code == 0;
            }
        } catch (Throwable ignore) {
            // fall through to the old entry point
        }
        try {
            Class<?> javac = Class.forName("com.sun.tools.javac.Main");
            Method compile = javac.getMethod("compile", String[].class, PrintWriter.class);
            int code = (Integer) compile.invoke(null, (Object) args, diag);
            return code == 0;
        } catch (Throwable e) {
            return null;
        }
    }

    @SuppressWarnings("removal")
    static void installExitGuard() {
        try {
            System.setSecurityManager(new SecurityManager() {
                @Override public void checkPermission(Permission perm) { }
                @Override public void checkPermission(Permission perm, Object context) { }
                @Override public void checkExit(int status) { throw new ExitCalled(status); }
            });
        } catch (Throwable ignore) {
            // not supported: System.exit then ends the run early, the page still shows what was printed
        }
    }

    @SuppressWarnings({"deprecation", "removal"})
    static void stopThread(Thread t) {
        try { t.interrupt(); } catch (Throwable ignore) { }
        try { Thread.class.getMethod("stop").invoke(t); } catch (Throwable ignore) { }
    }

    /** The exception and only the stack lines from the student's own classes. */
    static String studentTrace(Throwable e) {
        StringBuilder sb = new StringBuilder(e.toString());
        for (StackTraceElement el : e.getStackTrace()) {
            String cls = el.getClassName();
            if (cls.startsWith("java.") || cls.startsWith("jdk.") || cls.startsWith("sun.") || cls.startsWith("HevantiRunner")) continue;
            sb.append("\n    at ").append(el);
        }
        return sb.toString();
    }
}
