package dev.habits.probe;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import java.time.LocalDate;

public final class Demo extends Activity {
    private void action(LinearLayout list, String label, Runnable run) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(view -> run.run());
        list.addView(button);
    }

    private Snapshot sample(int daily, long lifetime) {
        long now = System.currentTimeMillis();
        return new Snapshot(LocalDate.now().toString(), now, now + lifetime,
            daily, 1, 1, "pending", true);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setGravity(android.view.Gravity.CENTER);
        action(list, "Exemplo com duas pendências", () ->
            ProbeWidget.publish(this, ProbeWidget.begin(), sample(2, 3600000)));
        action(list, "Expirar em 10 segundos", () ->
            ProbeWidget.publish(this, ProbeWidget.begin(), sample(3, 10000)));
        action(list, "Reler cache", () -> ProbeWidget.refresh(this));
        action(list, "Trocar conta e simular retorno antigo", () -> {
            Object old = ProbeWidget.begin();
            ProbeWidget.clear(this);
            ProbeWidget.publish(this, ProbeWidget.begin(), sample(1, 3600000));
            ProbeWidget.publish(this, old, sample(9, 3600000));
        });
        action(list, "Sair e limpar", () -> ProbeWidget.clear(this));
        setContentView(list);
    }
}
