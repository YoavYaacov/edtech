import java.io.InputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.nio.charset.StandardCharsets;

/**
 * A terminal-like run: the program's output and the student's input share one window, and a Scanner read waits
 * until the student types a line, exactly like a console. Called from the page in CheerpJ library mode:
 *   start(source, outDir, fileName, mainClass, timeoutMs)  -> "STARTED" or a finished result (compile error, ...)
 *   poll()                                                 -> "RUNNING|WAITING\n<new output>" or "DONE <STATUS> <compileMs> <runMs>\n<rest>"
 *   feed(line)                                             -> gives the program one line of input
 *   stop()                                                 -> ends the run (the student pressed stop or left)
 * The time limit counts only the time the program computes: waiting for the student's input never runs it out.
 * One run at a time (the page queues them).
 */
public final class HevantiTerminal {
    private HevantiTerminal() { }

    static final Object LOCK = new Object();
    static final long MAX_WAIT_MS = 10 * 60 * 1000; // a program left waiting for input ends after 10 minutes

    private static Session cur;

    static final class Session {
        final HevantiRunner.CappedStream cap = new HevantiRunner.CappedStream();
        byte[] in = new byte[0];
        int inPos;
        int sentBytes;
        volatile boolean waiting, done, stopped;
        volatile String status;
        Throwable failure;
        long compileMs, runStart, waitStart, waitedMs, guardLeft = -1;
        long timeoutMs;
        java.lang.reflect.Field guard;
        Thread thread;
        PrintStream oldOut, oldErr;
        InputStream oldIn;
        SecurityManager oldSm;
        boolean finished; // streams restored and final text handed out
    }

    /** System.in for the program: blocks (yielding to the page) until the student types a line. */
    static final class TerminalIn extends InputStream {
        final Session s;
        TerminalIn(Session s) { this.s = s; }
        @Override public int read() {
            byte[] b = new byte[1];
            int n = read(b, 0, 1);
            return n <= 0 ? -1 : (b[0] & 0xff);
        }
        @Override public int read(byte[] b, int off, int len) {
            if (len == 0) return 0;
            synchronized (LOCK) {
                while (s.inPos >= s.in.length) {
                    if (s.stopped) return -1;
                    beginWait(s);
                    if (System.currentTimeMillis() - s.waitStart > MAX_WAIT_MS) { s.stopped = true; return -1; }
                    try { LOCK.wait(150); } catch (InterruptedException e) { return -1; }
                }
                endWait(s);
                int n = Math.min(len, s.in.length - s.inPos);
                System.arraycopy(s.in, s.inPos, b, off, n);
                s.inPos += n;
                return n;
            }
        }
        @Override public int available() {
            synchronized (LOCK) { return s.in.length - s.inPos; }
        }
    }

    // waiting for input pauses the loop guard's clock, and resumes it with the time that was left
    static void beginWait(Session s) {
        if (s.waiting) return;
        s.waiting = true;
        s.waitStart = System.currentTimeMillis();
        if (s.guard != null) {
            try { s.guardLeft = s.guard.getLong(null) - s.waitStart; s.guard.setLong(null, Long.MAX_VALUE); } catch (Throwable ignore) { }
        }
    }

    static void endWait(Session s) {
        if (!s.waiting) return;
        s.waiting = false;
        long now = System.currentTimeMillis();
        s.waitedMs += now - s.waitStart;
        if (s.guard != null && s.guardLeft >= 0) {
            try { s.guard.setLong(null, now + Math.max(0, s.guardLeft)); } catch (Throwable ignore) { }
        }
    }

    public static String start(String sourceText, String outDir, String fileName, String mainClass, int timeoutMs) {
        try {
            stop();
            Object prep = HevantiRunner.prepare(sourceText, outDir, fileName, mainClass);
            if (prep instanceof String) return (String) prep; // compile error, no main, no compiler: finished already
            HevantiRunner.Prepared p = (HevantiRunner.Prepared) prep;
            Session s = new Session();
            s.compileMs = p.compileMs;
            s.timeoutMs = timeoutMs;
            s.guard = p.guard;
            s.oldOut = System.out; s.oldErr = System.err; s.oldIn = System.in; s.oldSm = System.getSecurityManager();
            PrintStream out = new PrintStream(s.cap, true, "UTF-8");
            HevantiRunner.installExitGuard();
            System.setIn(new TerminalIn(s));
            System.setOut(out);
            System.setErr(out);
            s.runStart = System.currentTimeMillis();
            if (s.guard != null) {
                try { s.guard.setLong(null, s.runStart + timeoutMs); } catch (Throwable ignore) { }
            }
            synchronized (LOCK) { cur = s; }
            final java.lang.reflect.Method main = p.main;
            Thread t = new Thread(() -> {
                String st = "OK";
                try {
                    main.invoke(null, (Object) new String[0]);
                } catch (InvocationTargetException e) {
                    Throwable c = e.getCause();
                    if (c instanceof HevantiRunner.ExitCalled) st = "OK";
                    else if (c != null && LoopGuard.STOP.equals(c.getClass().getSimpleName())) st = "TIMEOUT";
                    else if (c instanceof HevantiRunner.OutputLimit) st = "OK";
                    else { s.failure = c; st = "RUNTIME_ERROR"; }
                } catch (Throwable e) {
                    s.failure = e; st = "RUNTIME_ERROR";
                }
                synchronized (LOCK) {
                    if (s.status == null) s.status = s.stopped ? "STOPPED" : st;
                    s.done = true;
                }
            }, "main");
            t.setDaemon(true);
            s.thread = t;
            t.start();
            return "STARTED " + s.compileMs;
        } catch (Throwable e) {
            return "INTERNAL\n" + e;
        }
    }

    public static String poll() {
        Session s;
        synchronized (LOCK) { s = cur; }
        if (s == null) return "DONE INTERNAL 0 0\n";
        // a program that computes too long without a loop the guard can see (for example a long sleep)
        if (!s.done && !s.waiting && System.currentTimeMillis() - s.runStart - s.waitedMs > s.timeoutMs + 1000) {
            synchronized (LOCK) { if (s.status == null) s.status = "TIMEOUT"; s.done = true; }
            HevantiRunner.stopThread(s.thread);
        }
        String chunk = newOutput(s);
        if (!s.done) return (s.waiting ? "WAITING" : "RUNNING") + "\n" + chunk;
        finish(s);
        long runMs = System.currentTimeMillis() - s.runStart - s.waitedMs;
        StringBuilder sb = new StringBuilder("DONE ").append(s.status).append(' ').append(s.compileMs).append(' ').append(runMs).append('\n');
        sb.append(chunk + newOutput(s));
        if (s.cap.truncated) sb.append("\n[TRUNCATED]");
        if ("RUNTIME_ERROR".equals(s.status) && s.failure != null) sb.append("\n[EXCEPTION]\n").append(HevantiRunner.studentTrace(s.failure));
        synchronized (LOCK) { if (cur == s) cur = null; }
        return sb.toString();
    }

    public static void feed(String line) {
        synchronized (LOCK) {
            Session s = cur;
            if (s == null || s.done) return;
            byte[] add = (line + "\n").getBytes(StandardCharsets.UTF_8);
            byte[] rest = new byte[s.in.length - s.inPos + add.length];
            System.arraycopy(s.in, s.inPos, rest, 0, s.in.length - s.inPos);
            System.arraycopy(add, 0, rest, s.in.length - s.inPos, add.length);
            s.in = rest;
            s.inPos = 0;
            LOCK.notifyAll();
        }
    }

    public static void stop() {
        Session s;
        synchronized (LOCK) {
            s = cur;
            if (s == null) return;
            s.stopped = true;
            if (s.status == null) s.status = "STOPPED";
            s.done = true;
            LOCK.notifyAll();
        }
        if (s.thread != null && s.thread.isAlive()) HevantiRunner.stopThread(s.thread);
        finish(s);
        synchronized (LOCK) { if (cur == s) cur = null; }
    }

    static void finish(Session s) {
        synchronized (LOCK) {
            if (s.finished) return;
            s.finished = true;
        }
        System.out.flush();
        System.setOut(s.oldOut);
        System.setErr(s.oldErr);
        System.setIn(s.oldIn);
        try { System.setSecurityManager(s.oldSm); } catch (Throwable ignore) { }
    }

    /** Output written since the last poll, cut at a whole UTF-8 character. */
    static String newOutput(Session s) {
        byte[] all = s.cap.bytes();
        int end = all.length;
        // do not split a multi-byte character: step back over an unfinished sequence at the end
        int k = end - 1, back = 0;
        while (k >= s.sentBytes && back < 4 && (all[k] & 0xC0) == 0x80) { k--; back++; }
        if (k >= s.sentBytes && (all[k] & 0x80) != 0) {
            int need = (all[k] & 0xE0) == 0xC0 ? 2 : (all[k] & 0xF0) == 0xE0 ? 3 : (all[k] & 0xF8) == 0xF0 ? 4 : 1;
            if (end - k < need) end = k;
        }
        if (end <= s.sentBytes) return "";
        String out = new String(all, s.sentBytes, end - s.sentBytes, StandardCharsets.UTF_8);
        s.sentBytes = end;
        return out;
    }
}
