package expo.modules.habitswidget;

import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/** Only the data explicitly needed for a launcher card can cross into storage. */
final class WidgetState {
    enum Status { empty, pending, resolved, complete }
    final String date;
    final long calculatedAt, expiresAt;
    final int daily, overdue, weekly;
    final Status status;
    final boolean pendingSync;

    WidgetState(String date, long calculatedAt, long expiresAt, int daily,
                int overdue, int weekly, String state, boolean pendingSync) {
        this.date = date;
        this.calculatedAt = calculatedAt;
        this.expiresAt = expiresAt;
        this.daily = daily;
        this.overdue = overdue;
        this.weekly = weekly;
        this.status = Status.valueOf(state);
        this.pendingSync = pendingSync;
    }

    boolean current(long now) {
        if (calculatedAt < 0 || calculatedAt > now || expiresAt <= now ||
            expiresAt - calculatedAt > 48L * 3600 * 1000 ||
            daily < 0 || overdue < 0 || weekly < 0 ||
            (daily > 0) != (status == Status.pending)) return false;
        if (!date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return false;
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        format.setLenient(false);
        return format.parse(date, new ParsePosition(0)) != null;
    }

    // Both foreground and headless JS contexts run in the host process.
    // The provider serializes ticket consumption, writes and clear on one lock.
    static final class Tickets {
        private String current;
        String begin() { return current = UUID.randomUUID().toString(); }
        void clear() { current = null; }
        boolean consume(String ticket) {
            if (current == null || !current.equals(ticket)) return false;
            clear();
            return true;
        }
    }
}
