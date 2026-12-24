package in.ocade.probe;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A form, a control at the right edge in the middle (where the bubble sits), and a log line for each touch that arrives. */
public final class Probe extends Activity {
    private float x, y;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        float d = getResources().getDisplayMetrics().density;
        FrameLayout root = new FrameLayout(this);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding((int) (24 * d), (int) (64 * d), (int) (90 * d), 0);
        EditText name = new EditText(this);
        name.setHint("Name");
        name.setSingleLine(true);
        TextView result = new TextView(this);
        result.setText("Nothing kept yet");
        Button keep = new Button(this);
        keep.setText("Keep");
        keep.setAllCaps(false);
        keep.setOnClickListener(v -> {
            result.setText("Kept: " + name.getText());
            Log.i("Probe", "kept " + name.getText());
        });
        form.addView(name);
        form.addView(keep);
        form.addView(result);
        root.addView(form);
        TextView next = new TextView(this); // answers to touches only, like many hand-drawn controls
        next.setText("Next");
        next.setGravity(Gravity.CENTER);
        next.setBackgroundColor(0xFFFFCC00);
        next.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_DOWN) Log.i("Probe", "next touched");
            return true;
        });
        root.addView(next, new FrameLayout.LayoutParams((int) (56 * d), (int) (56 * d), Gravity.END | Gravity.CENTER_VERTICAL));
        setContentView(root);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getAction() == MotionEvent.ACTION_DOWN) {
            x = e.getRawX();
            y = e.getRawY();
        } else if (e.getAction() == MotionEvent.ACTION_UP) Log.i("Probe", "touch " + (int) (e.getRawX() - x) + " " + (int) (e.getRawY() - y));
        return super.dispatchTouchEvent(e);
    }
}
