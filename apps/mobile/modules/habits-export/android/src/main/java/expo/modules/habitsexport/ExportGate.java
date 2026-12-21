package expo.modules.habitsexport;

import java.io.BufferedWriter;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

/** Only the generation that opened a picker can write its result. */
final class ExportGate {
    private static final AtomicInteger nextCode = new AtomicInteger(0x4800);
    private String ticket;
    private int code;

    static boolean valid(String name, String mime) {
        return name.matches("[A-Za-z0-9_-]{1,96}\\.(csv|json)") &&
            ((name.endsWith(".csv") && mime.equals("text/csv")) ||
             (name.endsWith(".json") && mime.equals("application/json")));
    }

    synchronized String reserve() {
        if (ticket != null) return "";
        ticket = UUID.randomUUID().toString();
        return ticket;
    }

    synchronized int start(String token) {
        if (code != 0 || !token.equals(ticket)) return 0;
        // Never recycle a request code in this process. A cancelled picker's
        // result can outlive a JS reload or a change of account.
        int next = nextCode.getAndIncrement();
        if (next > 0x7fff) {
            clear();
            return 0;
        }
        code = next;
        return code;
    }

    synchronized boolean active(int id) {
        return id != 0 && code == id;
    }

    synchronized void clear() {
        code = 0;
        ticket = null;
    }

    void write(int id, List<String> chunks, OutputStream stream) throws IOException {
        // A shared writer preserves surrogate pairs split across JS chunks.
        // Even closing a writer can flush multiple buffers after cancellation.
        OutputStream checked = new FilterOutputStream(stream) {
            @Override public void write(byte[] data, int offset, int length) throws IOException {
                if (!active(id)) throw new InterruptedIOException();
                out.write(data, offset, length);
            }
            @Override public void write(int value) throws IOException {
                if (!active(id)) throw new InterruptedIOException();
                out.write(value);
            }
        };
        try (BufferedWriter out = new BufferedWriter(
                new OutputStreamWriter(checked, StandardCharsets.UTF_8))) {
            for (String chunk : chunks) {
                for (int i = 0; i < chunk.length(); i += 8192) {
                    if (!active(id)) throw new InterruptedIOException();
                    out.write(chunk, i, Math.min(8192, chunk.length() - i));
                }
            }
            if (!active(id)) throw new InterruptedIOException();
        }
        if (!active(id)) throw new InterruptedIOException();
    }
}
