package dev.habits.probe;

import java.io.DataInput;
import java.io.DataOutput;
import java.io.IOException;
import java.time.LocalDate;

// No Android dependencies. Accept only fields explicitly needed by the launcher.
final class Snapshot {
    enum State { empty, complete, resolved, pending }
    final LocalDate date;
    final long calculatedAt, expiresAt;
    final int daily, overdue, weekly;
    final State state;
    final boolean pendingSync;

    Snapshot(String date, long calculatedAt, long expiresAt, int daily, int overdue,
             int weekly, String state, boolean pendingSync) {
        this.date = LocalDate.parse(date);
        this.calculatedAt = calculatedAt;
        this.expiresAt = expiresAt;
        this.daily = daily;
        this.overdue = overdue;
        this.weekly = weekly;
        this.state = State.valueOf(state);
        this.pendingSync = pendingSync;
    }

    boolean current(long now) {
        return calculatedAt <= now && now < expiresAt && daily >= 0 && overdue >= 0
            && weekly >= 0 && (daily > 0) == (state == State.pending);
    }

    void write(DataOutput out) throws IOException {
        out.writeUTF(date.toString());
        out.writeLong(calculatedAt);
        out.writeLong(expiresAt);
        out.writeInt(daily);
        out.writeInt(overdue);
        out.writeInt(weekly);
        out.writeUTF(state.name());
        out.writeBoolean(pendingSync);
    }

    static Snapshot read(DataInput in) throws IOException {
        return new Snapshot(in.readUTF(), in.readLong(), in.readLong(), in.readInt(),
            in.readInt(), in.readInt(), in.readUTF(), in.readBoolean());
    }

    // A ticket is local to the running process. Invalidating it on sign-out or
    // at the start of a newer read also rejects late results after A → B → A.
    static final class Reads {
        private Object latest;
        Object begin() { return latest = new Object(); }
        void invalidate() { latest = null; }
        boolean accept(Object ticket, Snapshot snapshot, long now) {
            if (ticket == null || ticket != latest) return false;
            invalidate();
            return snapshot.current(now);
        }
    }
}
