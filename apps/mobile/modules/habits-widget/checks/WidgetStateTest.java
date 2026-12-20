package expo.modules.habitswidget;

// Run with javac --release 17 and java -ea. No Android SDK needed.
public final class WidgetStateTest {
    public static void main(String[] args) {
        WidgetState s = new WidgetState("2028-02-29", 10, 20, 3, 0, 1, "pending", true);
        assert !s.current(9) && s.current(10) && s.current(19) && !s.current(20);
        assert !new WidgetState("2026-02-29", 1, 3, 0, 0, 0, "empty", false).current(2);
        assert !new WidgetState("2026-01-01", 1, 3, -1, 0, 0, "empty", false).current(2);
        assert !new WidgetState("2026-01-01", 1, 3, 1, 0, 0, "complete", false).current(2);
        WidgetState.Tickets tickets = new WidgetState.Tickets();
        assert !tickets.consume("");
        String first = tickets.begin();
        String second = tickets.begin();
        assert !tickets.consume(first);
        assert tickets.consume(second);
        assert !tickets.consume(second);
        String late = tickets.begin();
        tickets.clear();
        assert !tickets.consume(late);
        System.out.println("Widget state checks passed");
    }
}
