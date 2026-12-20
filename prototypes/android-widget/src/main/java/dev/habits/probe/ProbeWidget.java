package dev.habits.probe;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.util.AtomicFile;
import android.widget.RemoteViews;
import java.io.*;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

// One process, all calls serialized on the main thread for this small probe.
public final class ProbeWidget extends AppWidgetProvider {
    private static final Snapshot.Reads reads = new Snapshot.Reads();

    private static AtomicFile cache(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "probe-counts"));
    }

    static Object begin() { return reads.begin(); }

    static void clear(Context c) {
        reads.invalidate();
        cache(c).delete();
        refresh(c);
    }

    static void publish(Context c, Object ticket, Snapshot s) {
        if (!reads.accept(ticket, s, System.currentTimeMillis())) return;
        AtomicFile file = cache(c);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            s.write(new DataOutputStream(out));
            file.finishWrite(out);
        } catch (IOException error) {
            if (out != null) file.failWrite(out);
            clear(c);
            return;
        }
        refresh(c);
    }

    private static Snapshot load(Context c) {
        AtomicFile file = cache(c);
        try (DataInputStream in = new DataInputStream(file.openRead())) {
            Snapshot s = Snapshot.read(in);
            if (s.current(System.currentTimeMillis())) return s;
        } catch (IOException | RuntimeException ignored) {
            // Missing, malformed or truncated snapshots have the same fallback.
        }
        file.delete();
        return null;
    }

    static void refresh(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        render(c, manager, manager.getAppWidgetIds(new ComponentName(c, ProbeWidget.class)));
    }

    private static String describe(Snapshot s) {
        String status;
        switch (s.state) {
            case pending: status = "Pendências de hoje · " + s.daily; break;
            case resolved: status = "Sem pendências de hoje"; break;
            case complete: status = "Tudo concluído"; break;
            default: status = "Nada previsto hoje";
        }
        String time = Instant.ofEpochMilli(s.calculatedAt).atZone(ZoneId.systemDefault())
            .format(DateTimeFormatter.ofPattern("HH:mm"));
        return s.date + " · " + time + "\n" + status
            + (s.overdue > 0 ? "\nAtrasadas · " + s.overdue : "")
            + (s.weekly > 0 ? "\nSemanais · " + s.weekly : "")
            + (s.pendingSync ? "\nAlterações pendentes" : "");
    }

    private static void render(Context c, AppWidgetManager manager, int[] ids) {
        Snapshot s = load(c);
        RemoteViews views = new RemoteViews(c.getPackageName(), R.layout.counts);
        views.setTextViewText(R.id.counts, s == null ? c.getString(R.string.open_app) : describe(s));
        views.setOnClickPendingIntent(R.id.counts, PendingIntent.getActivity(c, 0,
            new Intent(c, Demo.class), PendingIntent.FLAG_IMMUTABLE));
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        render(c, manager, ids);
    }

    @Override public void onDisabled(Context c) {
        clear(c);
    }
}
