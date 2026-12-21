package expo.modules.habitsexport;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

// Run with javac --release 17 and java -ea. No Android SDK needed.
public final class ExportGateTest {
    public static void main(String[] args) throws IOException {
        assert ExportGate.valid("habits-metas-semanais-2026-01-02.csv", "text/csv");
        assert ExportGate.valid("habits-2026-01-02.json", "application/json");
        assert !ExportGate.valid("../account.csv", "text/csv");
        assert !ExportGate.valid("account.json", "text/csv");
        assert !ExportGate.valid("account.csv.exe", "text/csv");

        ExportGate gate = new ExportGate();
        String stale = gate.reserve();
        assert gate.reserve().isEmpty();
        gate.clear(); // logout between reserve and AsyncFunction dispatch
        String ticket = gate.reserve();
        assert gate.start(stale) == 0;
        int first = gate.start(ticket);
        assert first != 0 && gate.start(ticket) == 0 && gate.reserve().isEmpty();
        gate.clear(); // cancelled while picker open
        int second = gate.start(gate.reserve());
        assert !gate.active(first) && !gate.active(0) && gate.active(second);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try {
            gate.write(first, List.of("stale"), bytes);
            throw new AssertionError("Late result accepted");
        } catch (InterruptedIOException expected) {
            assert bytes.size() == 0;
        }
        String prefix = "\uFEFF" + "a".repeat(8190);
        gate.write(second, List.of(prefix + "\uD83C", "\uDF31a\u00E7\u00E3o"), bytes);
        assert bytes.toString(StandardCharsets.UTF_8).equals(prefix + "\uD83C\uDF31a\u00E7\u00E3o");
        try {
            gate.write(second, List.of("ok"), new ByteArrayOutputStream() {
                @Override public void close() throws IOException { throw new IOException("full"); }
            });
            throw new AssertionError("Provider close failure ignored");
        } catch (IOException expected) {
            assert "full".equals(expected.getMessage());
        }
        ByteArrayOutputStream interrupted = new ByteArrayOutputStream() {
            @Override public void write(byte[] data, int offset, int length) {
                if (!gate.active(second)) throw new AssertionError("Flushed after logout");
                super.write(data, offset, length);
                gate.clear();
            }
        };
        try {
            gate.write(second, List.of("x".repeat(100000)), interrupted);
            throw new AssertionError("Cancellation ignored");
        } catch (InterruptedIOException expected) {
            assert interrupted.size() > 0 && interrupted.size() < 100000;
        }
        ExportGate next = new ExportGate();
        assert next.start(next.reserve()) != second;
    }
}
