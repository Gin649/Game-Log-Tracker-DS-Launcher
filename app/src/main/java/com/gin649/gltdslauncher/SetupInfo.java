package com.gin649.gltdslauncher;

import android.app.Activity;
import android.app.Presentation;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.Display;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Launcher settings on a two-screen device: the settings are on one screen and this panel is on the other. It shows the
 * six steps, an explanation of the setting the controller is on, and the buttons to use. Typing happens here too,
 * because the keyboard only works on this screen.
 */
final class SetupInfo extends Presentation {

    interface Typed {
        void text(String s);
    }

    private final Activity owner;
    private final int bg, gold, teal, text, muted, panel;

    private LinearLayout steps;
    private LinearLayout infoBox;
    private LinearLayout editBox;
    private TextView title;
    private TextView help;
    private TextView tip;
    private TextView editLabel;
    private EditText input;
    private Typed pending;

    SetupInfo(Activity owner, Display display, int bg, int gold, int teal, int text, int muted, int panel) {
        super(owner, display);
        this.owner = owner;
        this.bg = bg;
        this.gold = gold;
        this.teal = teal;
        this.text = text;
        this.muted = muted;
        this.panel = panel;
    }

    private int dp(int v) {
        return Math.round(v * getContext().getResources().getDisplayMetrics().density);
    }

    private TextView label(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(getContext());
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private GradientDrawable box(int fill, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(4));
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bg);
        root.setPadding(dp(20), dp(18), dp(20), dp(16));

        steps = new LinearLayout(getContext());
        steps.setOrientation(LinearLayout.HORIZONTAL);
        root.addView(steps);

        View line = new View(getContext());
        line.setBackgroundColor(panel);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        lp.setMargins(0, dp(14), 0, dp(14));
        root.addView(line, lp);

        // the explanation of the highlighted setting
        infoBox = new LinearLayout(getContext());
        infoBox.setOrientation(LinearLayout.VERTICAL);
        infoBox.addView(label("?  ABOUT THIS SETTING", 12, gold, true));
        title = label("", 20, text, true);
        title.setPadding(0, dp(8), 0, dp(6));
        infoBox.addView(title);
        help = label("", 15, text, false);
        help.setLineSpacing(0, 1.2f);
        infoBox.addView(help);
        tip = label("", 13, muted, false);
        tip.setPadding(dp(12), dp(10), dp(12), dp(10));
        tip.setBackground(box(panel, 0));
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        tlp.setMargins(0, dp(14), 0, 0);
        infoBox.addView(tip, tlp);
        tip.setVisibility(View.GONE);
        root.addView(infoBox, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        // typing: the keyboard only shows on this screen
        editBox = new LinearLayout(getContext());
        editBox.setOrientation(LinearLayout.VERTICAL);
        editLabel = label("", 16, text, true);
        editBox.addView(editLabel);
        input = new EditText(getContext());
        input.setTextColor(text);
        input.setHintTextColor(muted);
        input.setTextSize(17);
        input.setSingleLine(true);
        input.setBackgroundTintList(android.content.res.ColorStateList.valueOf(gold));
        input.setImeOptions(EditorInfo.IME_ACTION_DONE);
        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                finishEdit(true);
                return true;
            }
            return false;
        });
        editBox.addView(input);
        LinearLayout buttons = new LinearLayout(getContext());
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        Button cancel = button("Cancel", false);
        cancel.setOnClickListener(v -> finishEdit(false));
        Button done = button("Done", true);
        done.setOnClickListener(v -> finishEdit(true));
        buttons.addView(cancel, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        buttons.addView(done, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        editBox.addView(buttons);
        editBox.setVisibility(View.GONE);
        root.addView(editBox, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        // the buttons to use (the labels printed on the console)
        LinearLayout legend = new LinearLayout(getContext());
        legend.setOrientation(LinearLayout.HORIZONTAL);
        legend.setGravity(Gravity.CENTER_VERTICAL);
        addKey(legend, "B", "Open / change");
        addKey(legend, "A", "Back");
        addKey(legend, "L / R", "Page");
        root.addView(legend);

        setContentView(root);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }

    private Button button(String s, boolean primary) {
        Button b = new Button(getContext());
        b.setText(s);
        b.setAllCaps(false);
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(primary ? gold : panel));
        b.setTextColor(primary ? bg : text);
        return b;
    }

    private void addKey(LinearLayout row, String key, String what) {
        TextView k = label(key, 12, text, true);
        k.setPadding(dp(5), 0, dp(5), 0);
        k.setBackground(box(0, muted));
        row.addView(k);
        TextView w = label(what, 12, muted, false);
        w.setPadding(dp(6), 0, dp(16), 0);
        row.addView(w);
    }

    /** The six steps across the top, the current one picked out and the earlier ones ticked. */
    void showSteps(String[] names, int current) {
        if (steps == null) return;
        steps.removeAllViews();
        for (int i = 0; i < names.length; i++) {
            LinearLayout col = new LinearLayout(getContext());
            col.setOrientation(LinearLayout.VERTICAL);
            col.setGravity(Gravity.CENTER_HORIZONTAL);
            int color = i == current ? text : (i < current ? teal : muted);
            TextView dot = label(i < current ? "✓" : String.valueOf(i + 1), 12, color, true);
            dot.setGravity(Gravity.CENTER);
            GradientDrawable ring = new GradientDrawable();
            ring.setShape(GradientDrawable.OVAL);
            ring.setStroke(dp(2), color);
            ring.setColor(i == current ? panel : 0);
            dot.setBackground(ring);
            col.addView(dot, new LinearLayout.LayoutParams(dp(26), dp(26)));
            TextView n = label(names[i], 11, color, i == current);
            n.setPadding(0, dp(4), 0, 0);
            col.addView(n);
            steps.addView(col, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        }
    }

    /** The explanation of the highlighted setting. A tip (safe mode, say) shows in its own box under it. */
    void showInfo(String t, String h, String tipText) {
        if (title == null) return;
        title.setText(t == null ? "" : t);
        help.setText(h == null ? "" : h);
        boolean hasTip = tipText != null && !tipText.isEmpty();
        tip.setVisibility(hasTip ? View.VISIBLE : View.GONE);
        if (hasTip) tip.setText(tipText);
    }

    /** Asks for text on this screen, where the keyboard works. */
    void edit(String what, String value, boolean password, Typed done) {
        if (editBox == null) return;
        pending = done;
        editLabel.setText(what);
        input.setInputType(password
                ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD
                : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setText(value == null ? "" : value);
        input.setSelection(input.getText().length());
        infoBox.setVisibility(View.GONE);
        editBox.setVisibility(View.VISIBLE);
        input.requestFocus();
        input.postDelayed(() -> {
            InputMethodManager imm = (InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
        }, 250);
    }

    boolean editing() {
        return editBox != null && editBox.getVisibility() == View.VISIBLE;
    }

    private void finishEdit(boolean keep) {
        Typed p = pending;
        pending = null;
        String value = input.getText().toString();
        InputMethodManager imm = (InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
        editBox.setVisibility(View.GONE);
        infoBox.setVisibility(View.VISIBLE);
        if (keep && p != null) p.text(value);
    }

    // While nothing is being typed, the controller belongs to the settings on the other screen, even after this
    // screen was touched.
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (!editing()) return owner.dispatchKeyEvent(event);
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
            finishEdit(false);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
