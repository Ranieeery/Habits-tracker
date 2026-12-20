package dev.habits.probe;

import java.io.*;

public final class SnapshotTest {
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    public static void main(String[] args) throws IOException {
        Snapshot s = new Snapshot("2026-12-20", 10, 20, 2, 1, 3, "pending", true);
        check(!s.current(9) && s.current(10) && s.current(19) && !s.current(20));
        check(!new Snapshot("2026-12-20", 10, 20, 1, 0, 0, "empty", false).current(11));
        check(!new Snapshot("2026-12-20", 10, 20, 0, -1, 0, "resolved", false).current(11));
        check(new Snapshot("2026-12-20", 10, 20, 0, 1, 3, "complete", false).current(11));

        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        s.write(new DataOutputStream(bytes));
        Snapshot copy = Snapshot.read(new DataInputStream(new ByteArrayInputStream(bytes.toByteArray())));
        check(copy.current(15) && copy.date.equals(s.date) && copy.daily == 2
            && copy.overdue == 1 && copy.weekly == 3 && copy.pendingSync);

        Snapshot.Reads reads = new Snapshot.Reads();
        Object old = reads.begin();
        reads.invalidate();
        Object first = reads.begin();
        Object latest = reads.begin();
        check(!reads.accept(old, s, 11));
        check(!reads.accept(first, s, 11));
        check(reads.accept(latest, s, 11));
        check(!reads.accept(latest, s, 11));
        Object expired = reads.begin();
        check(!reads.accept(expired, s, 20));
        System.out.println("Snapshot checks passed");
    }
}
