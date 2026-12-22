package dev.habits.notices;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.UUID;

/** Local-only instrumentation. No Habits storage, credentials, FCM or Expo runtime. */
public final class Probe extends Activity {
    private static final String CHANNEL = "probe";
    private static final int ID = 6;
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final String REVIEW = "dev.habits.notices.REVIEW";
    private TextView report;
    private LinearLayout column;

    private static SharedPreferences state(Context c) {
        return c.getSharedPreferences("probe", MODE_PRIVATE);
    }

    private static void record(Context c, String event) {
        SharedPreferences store = state(c);
        String log = SystemClock.elapsedRealtime() + " ms · " + event + "\n" + store.getString("events", "");
        store.edit().putString("events", log.substring(0, Math.min(1200, log.length()))).apply();
    }

    public static final class Action extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent intent) {
            String ticket = intent.getStringExtra("ticket");
            SharedPreferences store = state(c);
            if (ticket == null || !ticket.equals(store.getString("active", ""))) return;
            boolean dismissed = "dismiss".equals(intent.getAction());
            if (!dismissed && (Build.VERSION.SDK_INT < 31 ||
                    c.getSystemService(KeyguardManager.class).isDeviceLocked())) {
                record(c, "Ação recusada");
                return;
            }
            // Consume only the synthetic event. Replayed callbacks have no effect.
            store.edit().remove("active").apply();
            record(c, dismissed ? "Dispensada" : "Botão recebido sem abrir a tela");
            c.getSystemService(NotificationManager.class).cancel(ID);
        }
    }

    private PendingIntent callback(String action, String ticket) {
        Intent intent = new Intent(this, Action.class).setAction(action)
            .setData(android.net.Uri.parse("probe://event/" + ticket)).putExtra("ticket", ticket);
        return PendingIntent.getBroadcast(this, 0, intent, FLAGS);
    }

    private boolean visible() {
        for (StatusBarNotification item : getSystemService(NotificationManager.class).getActiveNotifications()) {
            if (item.getId() == ID) return true;
        }
        return false;
    }

    private void publish(boolean replace) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled() ||
                manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) {
            record(this, "Permissão ou canal desativado");
            return;
        }
        String ticket = replace ? state(this).getString("active", "") : UUID.randomUUID().toString();
        if (replace && (ticket.isEmpty() || !visible())) {
            record(this, "Ausente, sem republicação");
            return;
        }
        PendingIntent review = PendingIntent.getActivity(this, 0,
            new Intent(this, Probe.class).setAction(REVIEW), FLAGS);
        Notification.Builder notice = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Ensaio P6")
            .setContentText(replace ? "Leitura · atualizado" : "Leitura · inicial")
            .setContentIntent(review)
            .setDeleteIntent(callback("dismiss", ticket))
            .setOnlyAlertOnce(true)
            .setAutoCancel(true);
        if (Build.VERSION.SDK_INT >= 31 && getSystemService(KeyguardManager.class).isDeviceSecure()) {
            notice.addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null,
                "Simular conclusão", callback("simulate", ticket)).setAuthenticationRequired(true).build());
        } else {
            notice.addAction(new Notification.Action.Builder((android.graphics.drawable.Icon) null,
                "Revisar", review).build());
        }
        state(this).edit().putString("active", ticket).apply();
        record(this, replace ? "Atualização solicitada" : "Publicação solicitada");
        manager.notify(ID, notice.build());
        record(this, "notify retornou");
    }

    private void refresh() {
        report.setText((visible() ? "Na bandeja" : "Fora da bandeja") + "\n" +
            state(this).getString("events", ""));
    }

    private void add(String label, Runnable task) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(v -> { task.run(); refresh(); });
        column.addView(button);
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "Ensaio local", NotificationManager.IMPORTANCE_HIGH));
        ScrollView scroll = new ScrollView(this);
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(16, insets.getSystemWindowInsetTop(), 16, insets.getSystemWindowInsetBottom());
            return insets;
        });
        add("Permitir notificações", () -> {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
            }
        });
        add("Publicar", () -> publish(false));
        add("Atualizar sem novo alerta", () -> publish(true));
        add("Retirar e limpar", () -> {
            state(this).edit().clear().apply();
            getSystemService(NotificationManager.class).cancel(ID);
        });
        add("Conferir estado", () -> record(this, "Consulta manual"));
        report = new TextView(this);
        report.setTextIsSelectable(true);
        column.addView(report);
        setContentView(scroll);
        if (saved == null) record(this, REVIEW.equals(getIntent().getAction()) ?
            "Abertura pelo aviso" : "Abertura pelo ícone");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (REVIEW.equals(intent.getAction())) record(this, "Toque com tela existente");
    }

    @Override protected void onResume() {
        super.onResume();
        refresh();
    }
}
