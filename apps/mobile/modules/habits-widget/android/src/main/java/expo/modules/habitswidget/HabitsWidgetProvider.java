package expo.modules.habitswidget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** One private count cache shared by all instances. No network or SQLite access. */
public final class HabitsWidgetProvider extends AppWidgetProvider {
    private static final WidgetState.Tickets tickets = new WidgetState.Tickets();

    private static int[] instances(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(
            new ComponentName(c, HabitsWidgetProvider.class));
    }

    private static AtomicFile cache(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "habits-widget-v1"));
    }

    static synchronized String begin(Context c) {
        if (instances(c).length > 0) return tickets.begin();
        tickets.clear();
        cache(c).delete();
        return "";
    }

    static synchronized void clear(Context c) {
        tickets.clear();
        cache(c).delete();
        render(c, instances(c), null);
    }

    private static WidgetState decode(String raw) throws JSONException {
        JSONObject o = new JSONObject(raw);
        WidgetState s = new WidgetState(o.getString("date"), o.getLong("calculatedAt"),
            o.getLong("expiresAt"), o.getInt("daily"), o.getInt("overdue"),
            o.getInt("weekly"), o.getString("state"), o.getBoolean("pendingSync"));
        if (!s.current(System.currentTimeMillis())) throw new JSONException("Invalid snapshot");
        return s;
    }

    static synchronized void publish(Context c, String ticket, String payload) {
        if (!tickets.consume(ticket)) return;
        if (payload.isEmpty() || payload.length() > 1024) {
            clear(c);
            return;
        }
        int[] ids = instances(c);
        if (ids.length == 0) {
            cache(c).delete();
            return;
        }
        AtomicFile file = cache(c);
        FileOutputStream stream = null;
        WidgetState state;
        try {
            state = decode(payload);
            // Never store the original JSON, even if a future caller includes extra fields.
            byte[] data = new JSONObject()
                .put("date", state.date).put("calculatedAt", state.calculatedAt)
                .put("expiresAt", state.expiresAt).put("daily", state.daily)
                .put("overdue", state.overdue).put("weekly", state.weekly)
                .put("state", state.status.name()).put("pendingSync", state.pendingSync)
                .toString().getBytes(StandardCharsets.UTF_8);
            stream = file.startWrite();
            stream.write(data);
            file.finishWrite(stream);
        } catch (JSONException | IOException | IllegalArgumentException error) {
            if (stream != null) file.failWrite(stream);
            clear(c);
            return;
        }
        render(c, ids, state);
    }

    private static synchronized void redraw(Context c, int[] ids) {
        AtomicFile file = cache(c);
        WidgetState state = null;
        try {
            state = decode(new String(file.readFully(), StandardCharsets.UTF_8));
        } catch (JSONException | IOException | IllegalArgumentException error) {
            file.delete();
        }
        render(c, ids, state);
    }

    private static PendingIntent openToday(Context c) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("habits:///widget-today"))
            .setClassName(c, c.getPackageName() + ".MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static String count(Context c, int resource, int n) {
        // Explicit singular/plural even if the device uses different language rules.
        return c.getResources().getQuantityString(resource, n, n);
    }

    private static String title(Context c, WidgetState s) {
        switch (s.status) {
            case pending: return count(c, R.plurals.habits_widget_daily, s.daily);
            case complete: return c.getString(R.string.habits_widget_done);
            case resolved: return c.getString(R.string.habits_widget_resolved);
            default: return c.getString(R.string.habits_widget_empty);
        }
    }

    private static void render(Context c, int[] ids, WidgetState s) {
        if (ids.length == 0) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        PendingIntent action = openToday(c);
        String headline = s == null ? c.getString(R.string.habits_widget_refresh) : title(c, s);
        String stamp = c.getString(R.string.habits_widget_label);
        String additional = "";
        boolean pending = s != null && s.pendingSync;
        if (s != null) {
            String clock = new SimpleDateFormat("HH:mm", Locale.ROOT).format(new Date(s.calculatedAt));
            // Date belongs to the account. Clock shows the device-local time of the update.
            stamp = s.date.substring(8) + "/" + s.date.substring(5, 7) + " · " + clock;
            if (s.overdue > 0) additional = count(c, R.plurals.habits_widget_overdue, s.overdue);
            if (s.weekly > 0) {
                if (!additional.isEmpty()) additional += " · ";
                additional += count(c, R.plurals.habits_widget_weekly, s.weekly);
            }
        }
        for (int id : ids) {
            Bundle options = manager.getAppWidgetOptions(id);
            int width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
            int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
            boolean roomy = width >= 240 && height >= 130 &&
                c.getResources().getConfiguration().fontScale <= 1.2f;
            RemoteViews card = new RemoteViews(c.getPackageName(), R.layout.habits_widget);
            String header = roomy && s != null ? "Habits · " + stamp : stamp;
            card.setTextViewText(R.id.habits_widget_stamp, header);
            card.setTextViewText(R.id.habits_widget_title, headline);
            card.setTextViewTextSize(R.id.habits_widget_title, TypedValue.COMPLEX_UNIT_SP, roomy ? 22 : 16);
            card.setTextViewText(R.id.habits_widget_more, additional);
            card.setViewVisibility(R.id.habits_widget_more, additional.isEmpty() ? View.GONE : View.VISIBLE);
            card.setViewVisibility(R.id.habits_widget_sync, pending ? View.VISIBLE : View.GONE);
            String spoken = header + ". " + headline +
                (additional.isEmpty() ? "" : ". " + additional) +
                (pending ? ". " + c.getString(R.string.habits_widget_pending) : "") +
                ". " + c.getString(R.string.habits_widget_action);
            card.setContentDescription(R.id.habits_widget_card, spoken);
            card.setOnClickPendingIntent(R.id.habits_widget_card, action);
            manager.updateAppWidget(id, card);
        }
    }

    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        redraw(c, ids);
    }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager manager, int id, Bundle options) {
        redraw(c, new int[]{id});
    }

    @Override public void onDisabled(Context c) {
        clear(c);
    }
}
