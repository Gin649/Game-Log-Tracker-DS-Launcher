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
    private LinearLayout legend;
    private Button doneBtn;
    private Button androidKbBtn;   // touch typing: switch from the grid to Android's own keyboard
    private View stepsLine;

    // The controller keyboard: a grid of keys under the box, worked with the D-pad, like the tracker's own.
    private static final String[][] LETTERS = {
            {"1", "2", "3", "4", "5", "6", "7", "8", "9", "0"},
            {"q", "w", "e", "r", "t", "y", "u", "i", "o", "p"},
            {"a", "s", "d", "f", "g", "h", "j", "k", "l", "'"},
            {"z", "x", "c", "v", "b", "n", "m", "-", ".", "@"},
    };
    private static final String[][] SYMBOLS = {
            {"1", "2", "3", "4", "5", "6", "7", "8", "9", "0"},
            {"!", "?", "/", ":", ";", "_", "@", "#", "(", ")"},
            {"+", "=", "*", "%", "$", "~", "\"", ",", "<", ">"},
            {"[", "]", "{", "}", "|", "\\", "^", "`", "-", "."},
    };
    private static final String[] BOTTOM = {"{shift}", "{sym}", "{space}", "{paste}", "{del}", "{done}"};
    private static final String PAD_HELP = "B type   A delete   X space   Y capitals   R2 symbols   L2 paste   L1 / R1 cursor   Start done";
    private static final String TOUCH_HELP = "Tap the keys to type, or Paste what you copied, then Done.";
    private LinearLayout keyboard;
    private TextView preview;
    private TextView padHelp;
    private TextView[][] keyViews;
    private boolean padMode;       // typing with the controller (the grid) rather than Android's keyboard
    private boolean caps, sym;
    private int row = 1, col = 0;
    private int caret;
    private String typed = "";
    private boolean untouched;     // nothing changed since the box opened: a paste replaces what was there
    private boolean masked;
    private int swallowUp = -1;    // the button that closed the box: its release must not reopen it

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
        stepsLine = line;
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
        input.setOnClickListener(v -> askForAndroidKeyboard());
        editBox.addView(input);

        // controller typing: what has been typed, with a caret, then the keys
        preview = label("", 18, text, false);
        preview.setPadding(dp(10), dp(8), dp(10), dp(8));
        preview.setBackground(box(panel, gold));
        preview.setSingleLine(true);
        preview.setEllipsize(android.text.TextUtils.TruncateAt.START);
        editBox.addView(preview);
        keyboard = new LinearLayout(getContext());
        keyboard.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams klp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        klp.setMargins(0, dp(8), 0, dp(6));
        editBox.addView(keyboard, klp);
        padHelp = label(PAD_HELP, 11, muted, false);
        editBox.addView(padHelp);
        androidKbBtn = button("Use Android keyboard", false);
        androidKbBtn.setOnClickListener(v -> useAndroidKeyboard());
        androidKbBtn.setVisibility(View.GONE);
        LinearLayout.LayoutParams alp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        alp.setMargins(0, dp(4), 0, dp(4));
        editBox.addView(androidKbBtn, alp);

        LinearLayout buttons = new LinearLayout(getContext());
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        Button cancel = button("Cancel", false);
        cancel.setOnClickListener(v -> finishEdit(false));
        doneBtn = button("Done", true);
        doneBtn.setOnClickListener(v -> finishEdit(true));
        buttons.addView(cancel, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        buttons.addView(doneBtn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        editBox.addView(buttons);
        editBox.setVisibility(View.GONE);
        root.addView(editBox, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        // the buttons to use (the labels printed on the console)
        legend = new LinearLayout(getContext());
        legend.setOrientation(LinearLayout.HORIZONTAL);
        legend.setGravity(Gravity.CENTER_VERTICAL);
        addKey(legend, "B", "Open / change");
        addKey(legend, "A", "Back");
        addKey(legend, "L / R", "Page");
        root.addView(legend);

        setContentView(root);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        // This screen never takes the controller away from the settings: a tap here leaves the buttons working the
        // other screen. It only takes the focus while something is typed here by touch, for Android's keyboard.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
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

    /**
     * Asks for text on this screen, where the keyboard works. With the controller (byPad) the keys are a grid here
     * worked with the D-pad; by touch Android's keyboard is asked for, with the grid as a stand-in if it doesn't come.
     */
    void edit(String what, String value, boolean password, boolean byPad, Typed done) {
        if (editBox == null) return;
        pending = done;
        padMode = byPad;
        masked = password;
        editLabel.setText(what);
        typed = value == null ? "" : value;
        caret = typed.length();
        untouched = true;
        caps = false;
        sym = false;
        row = 1;
        col = 0;
        input.setInputType(password
                ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD
                : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setText(typed);
        input.setSelection(input.getText().length());
        infoBox.setVisibility(View.GONE);
        legend.setVisibility(View.GONE);
        // the steps go while typing, so the box and keys have the whole screen
        steps.setVisibility(View.GONE);
        stepsLine.setVisibility(View.GONE);
        editBox.setVisibility(View.VISIBLE);
        // Both ways start on the grid of keys here. A tap on the other screen can't bring Android's keyboard up on
        // this one (Android puts it on the screen last touched), which left the box blank or needing a second tap.
        // By touch, the keys are tapped; Android's keyboard is a button away for anyone who prefers it.
        hideAndroidKeyboard();
        input.setVisibility(View.GONE);
        padHelp.setText(byPad ? PAD_HELP : TOUCH_HELP);
        androidKbBtn.setVisibility(byPad ? View.GONE : View.VISIBLE);
        padMode = true;
        showKeys(true);
        editBox.invalidate();
    }

    /** Touch typing: from the grid to Android's keyboard. The tap on this button was on this screen, so it can come up. */
    private void useAndroidKeyboard() {
        if (!editing()) return;
        padMode = false;
        input.setText(typed);
        input.setSelection(input.getText().length());
        keyboard.setVisibility(View.GONE);
        preview.setVisibility(View.GONE);
        padHelp.setVisibility(View.GONE);
        androidKbBtn.setVisibility(View.GONE);
        input.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        askForAndroidKeyboard();
    }

    boolean editing() {
        return editBox != null && editBox.getVisibility() == View.VISIBLE;
    }

    /** Closes the box without keeping what was typed, when the settings page changes under it. */
    void cancelEdit() {
        if (editing()) finishEdit(false);
    }

    /** Asked for outright (flag 0): Android ignores an "implicit" request that didn't come from a tap on this screen. */
    private void askForAndroidKeyboard() {
        input.setFocusableInTouchMode(true);
        input.requestFocus();
        final InputMethodManager imm = (InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm == null) return;
        input.postDelayed(() -> {
            if (!editing() || padMode) return;
            imm.restartInput(input);
            if (!imm.showSoftInput(input, 0)) {
                input.postDelayed(() -> {
                    if (editing() && !padMode) imm.showSoftInput(input, 0);
                }, 250);
            }
        }, 120);
    }

    private void hideAndroidKeyboard() {
        InputMethodManager imm = (InputMethodManager) getContext().getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // this screen got the focus from a tap while typing by touch: now Android's keyboard can come up
        if (hasFocus && editing() && !padMode) {
            askForAndroidKeyboard();
            // still no keyboard after a moment: show the grid so typing works anyway
            input.postDelayed(() -> {
                if (!editing() || padMode) return;
                android.view.WindowInsets wi = input.getRootWindowInsets();
                if (wi == null || !wi.isVisible(android.view.WindowInsets.Type.ime())) showKeys(true);
            }, 900);
        }
    }

    // The grid

    /** Shows or hides the grid. By touch the grid types into the box itself; with the controller into the preview. */
    private void showKeys(boolean show) {
        if (show && !padMode) {
            // switching to the grid from a touch start: carry on from what's in the box
            typed = input.getText().toString();
            caret = typed.length();
            input.setVisibility(View.GONE);
            padMode = true;
            hideAndroidKeyboard();
        }
        keyboard.setVisibility(show ? View.VISIBLE : View.GONE);
        preview.setVisibility(show ? View.VISIBLE : View.GONE);
        padHelp.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show) {
            buildKeys();
            drawPreview();
        }
    }

    private String[][] rows() {
        String[][] top = sym ? SYMBOLS : LETTERS;
        String[][] all = new String[top.length + 1][];
        System.arraycopy(top, 0, all, 0, top.length);
        all[top.length] = BOTTOM;
        return all;
    }

    private String labelOf(String k) {
        switch (k) {
            case "{shift}": return caps ? "abc" : "ABC";
            case "{sym}": return sym ? "abc" : "#+=";
            case "{space}": return "Space";
            case "{paste}": return ""; // an icon (buildKeys)
            case "{del}": return "⌫";
            case "{done}": return "Done";
            default: return caps ? k.toUpperCase(java.util.Locale.ROOT) : k;
        }
    }

    private void buildKeys() {
        keyboard.removeAllViews();
        String[][] rs = rows();
        keyViews = new TextView[rs.length][];
        for (int r = 0; r < rs.length; r++) {
            LinearLayout line = new LinearLayout(getContext());
            line.setOrientation(LinearLayout.HORIZONTAL);
            keyViews[r] = new TextView[rs[r].length];
            for (int c = 0; c < rs[r].length; c++) {
                final int rr = r, cc = c;
                final String k = rs[r][c];
                TextView t = label(labelOf(k), 15, text, k.startsWith("{"));
                t.setGravity(Gravity.CENTER);
                t.setClickable(true);
                if (k.equals("{paste}")) {
                    android.graphics.drawable.Drawable icon = getContext().getDrawable(R.drawable.ic_paste);
                    if (icon != null) {
                        icon = icon.mutate();
                        icon.setTint(gold);
                        t.setForeground(icon);
                        t.setForegroundGravity(Gravity.CENTER);
                    }
                    t.setContentDescription("Paste");
                }
                t.setOnClickListener(v -> {
                    row = rr;
                    col = cc;
                    press();
                });
                float weight = k.equals("{space}") ? 3f : (k.startsWith("{") ? 1.5f : 1f);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(38), weight);
                lp.setMargins(dp(2), dp(2), dp(2), dp(2));
                line.addView(t, lp);
                keyViews[r][c] = t;
            }
            keyboard.addView(line);
        }
        if (row >= rs.length) row = rs.length - 1;
        if (col >= rs[row].length) col = rs[row].length - 1;
        drawHighlight();
    }

    private void drawHighlight() {
        if (keyViews == null) return;
        for (int r = 0; r < keyViews.length; r++) {
            for (int c = 0; c < keyViews[r].length; c++) {
                boolean on = r == row && c == col;
                keyViews[r][c].setBackground(box(on ? 0x33FFFFFF : panel, on ? gold : 0));
            }
        }
    }

    private void drawPreview() {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < typed.length(); i++) {
            if (i == caret) b.append('|');
            b.append(masked ? '•' : typed.charAt(i));
        }
        if (caret >= typed.length()) b.append('|');
        preview.setText(b.toString());
    }

    /** The text copied last, without the spaces and line breaks copying can bring along at its ends, or "". */
    static String copied(android.content.Context c) {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) c.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
            android.content.ClipData clip = cm == null ? null : cm.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return "";
            CharSequence s = clip.getItemAt(0).coerceToText(c);
            return s == null ? "" : s.toString().replaceAll("[\\r\\n]+", " ").trim();
        } catch (Exception e) {
            return ""; // Android only lets the app in front read it
        }
    }

    private void paste() {
        String s = copied(getContext());
        if (s.isEmpty()) {
            android.widget.Toast.makeText(getContext(), "Nothing to paste. Copy it first.", android.widget.Toast.LENGTH_SHORT).show();
            return;
        }
        if (untouched) { // an old key, say: the new one goes in its place, not after it
            typed = "";
            caret = 0;
        }
        type(s);
    }

    private void type(String s) {
        untouched = false;
        typed = typed.substring(0, caret) + s + typed.substring(caret);
        caret += s.length();
        drawPreview();
    }

    private void backspace() {
        untouched = false;
        if (caret == 0) return;
        typed = typed.substring(0, caret - 1) + typed.substring(caret);
        caret--;
        drawPreview();
    }

    /** Types the highlighted key, or does what it says. */
    private void press() {
        String k = rows()[row][col];
        switch (k) {
            case "{shift}": caps = !caps; buildKeys(); break;
            case "{sym}": sym = !sym; buildKeys(); break;
            case "{space}": type(" "); break;
            case "{paste}": paste(); break;
            case "{del}": backspace(); break;
            case "{done}": finishEdit(true); break;
            default: type(caps ? k.toUpperCase(java.util.Locale.ROOT) : k);
        }
    }

    /** Up and down keep to about the same spot across rows of different lengths. */
    private void moveRow(int step) {
        String[][] rs = rows();
        int next = (row + step + rs.length) % rs.length;
        int from = rs[row].length, to = rs[next].length;
        col = Math.min(to - 1, (int) ((col + 0.5f) * to / from));
        row = next;
        drawHighlight();
    }

    private void moveCol(int step) {
        int n = rows()[row].length;
        col = (col + step + n) % n;
        drawHighlight();
    }

    /**
     * The controller while typing with the grid. The settings screen hands its buttons here while the box is open.
     * Thor labels: B (Android's A) types, A (Android's B) deletes, X (Android's Y) space, Y (Android's X) capitals.
     */
    boolean padKey(KeyEvent e) {
        if (!editing()) return false;
        if (!padMode) {
            // typing by touch: the controller's back closes the box, anything else picks up the grid
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                int code = e.getKeyCode();
                if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_BUTTON_B) {
                    closeBy(code, false);
                } else {
                    showKeys(true);
                }
            }
            return true;
        }
        if (e.getAction() != KeyEvent.ACTION_DOWN) return true;
        int code = e.getKeyCode();
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_UP: moveRow(-1); break;
            case KeyEvent.KEYCODE_DPAD_DOWN: moveRow(1); break;
            case KeyEvent.KEYCODE_DPAD_LEFT: moveCol(-1); break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: moveCol(1); break;
            case KeyEvent.KEYCODE_BUTTON_A:
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (rows()[row][col].equals("{done}")) closeBy(code, true);
                else press();
                break;
            case KeyEvent.KEYCODE_BUTTON_B:
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_DEL:
                if (e.getRepeatCount() > 0 && typed.isEmpty()) break;
                if (typed.isEmpty() && e.getRepeatCount() == 0) closeBy(code, false);
                else backspace();
                break;
            case KeyEvent.KEYCODE_BUTTON_Y: if (e.getRepeatCount() == 0) type(" "); break;
            case KeyEvent.KEYCODE_BUTTON_X: if (e.getRepeatCount() == 0) { caps = !caps; buildKeys(); } break;
            case KeyEvent.KEYCODE_BUTTON_R2: if (e.getRepeatCount() == 0) { sym = !sym; buildKeys(); } break;
            case KeyEvent.KEYCODE_BUTTON_L2: if (e.getRepeatCount() == 0) paste(); break;
            case KeyEvent.KEYCODE_BUTTON_L1: untouched = false; if (caret > 0) { caret--; drawPreview(); } break;
            case KeyEvent.KEYCODE_BUTTON_R1: untouched = false; if (caret < typed.length()) { caret++; drawPreview(); } break;
            case KeyEvent.KEYCODE_BUTTON_START: if (e.getRepeatCount() == 0) closeBy(code, true); break;
            default: break;
        }
        return true;
    }

    private void closeBy(int code, boolean keep) {
        swallowUp = code;
        finishEdit(keep);
    }

    /** True for the release of the button that just closed the box, so it doesn't open the field again. */
    boolean swallowRelease(KeyEvent e) {
        if (swallowUp < 0 || e.getKeyCode() != swallowUp) return false;
        if (e.getAction() == KeyEvent.ACTION_UP) swallowUp = -1;
        return true;
    }

    private void finishEdit(boolean keep) {
        Typed p = pending;
        pending = null;
        String value = padMode ? typed : input.getText().toString();
        hideAndroidKeyboard();
        input.clearFocus();
        editBox.setVisibility(View.GONE);
        androidKbBtn.setVisibility(View.GONE);
        infoBox.setVisibility(View.VISIBLE);
        legend.setVisibility(View.VISIBLE);
        steps.setVisibility(View.VISIBLE);
        stepsLine.setVisibility(View.VISIBLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        if (keep && p != null) p.text(value);
    }

    // While nothing is being typed, the controller belongs to the settings on the other screen, even after this
    // screen was touched. While typing with the grid, it works the grid.
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (!editing()) {
            if (swallowRelease(event)) return true;
            return owner.dispatchKeyEvent(event);
        }
        if (padMode || isPadButton(event.getKeyCode())) return padKey(event);
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
            finishEdit(false);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private static boolean isPadButton(int code) {
        return KeyEvent.isGamepadButton(code) || code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN
                || code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT;
    }
}
