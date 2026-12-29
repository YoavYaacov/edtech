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
 *   cheerpjRunMain("HevantiRunner", "/app/java/hevanti-runner.jar", source, input, outDir, mainClass, timeoutMs)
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
    }

    public static void main(String[] args) {
        String outDir = args.length > 2 ? args[2] : "/files/hv";
        String result;
        try {
            result = run(args[0], args[1], outDir, args[3], Long.parseLong(args[4]));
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

    static String run(String source, String inputFile, String outDir, String mainClass, long timeoutMs) throws Exception {
        File classes = new File(outDir, "classes");
        classes.mkdirs();
        // The page hands the files over in CheerpJ's read-only /str/ area; javac reads through NIO, which only sees
        // the writable /files/ area, so the source is copied there first with plain java.io.
        File src = new File(outDir, new File(source).getName());
        byte[] code = readAll(new File(source));
        try (FileOutputStream f = new FileOutputStream(src)) { f.write(code); }

        // 1. compile (javax.tools first, the old javac entry point as a fallback)
        StringWriter diag = new StringWriter();
        Boolean ok = compile(src.getPath(), classes.getPath(), new PrintWriter(diag, true));
        if (ok == null) return "NO_COMPILER\n";
        if (!ok) return "COMPILE_ERROR\n" + diag.toString().replace(src.getParent() + File.separator, "");

        // 2. run with the prepared input, capped output and a time limit
        byte[] input = readAll(new File(inputFile));
        CappedStream cap = new CappedStream();
        PrintStream out = new PrintStream(cap, true, "UTF-8");
        PrintStream oldOut = System.out, oldErr = System.err;
        java.io.InputStream oldIn = System.in;
        SecurityManager oldSm = System.getSecurityManager();
        final Throwable[] failure = new Throwable[1];
        final boolean[] exited = new boolean[1];
        String status;
        URLClassLoader loader = new URLClassLoader(new URL[] { classes.toURI().toURL() }, HevantiRunner.class.getClassLoader());
        Method m;
        try {
            Class<?> c = Class.forName(mainClass, true, loader);
            m = c.getMethod("main", String[].class);
            if (!Modifier.isStatic(m.getModifiers())) return "NO_MAIN\n";
        } catch (ClassNotFoundException | NoSuchMethodException e) {
            return "NO_MAIN\n";
        }
        final Method main = m;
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
            if (t.isAlive()) {
                stopThread(t);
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

        StringBuilder sb = new StringBuilder(status).append('\n');
        sb.append(cap.text());
        if (cap.truncated) sb.append("\n[TRUNCATED]");
        if ("RUNTIME_ERROR".equals(status)) {
            sb.append("\n[EXCEPTION]\n").append(studentTrace(failure[0]));
        }
        return sb.toString();
    }

    static byte[] readAll(File f) throws IOException {
        try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            return b.toByteArray();
        }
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
