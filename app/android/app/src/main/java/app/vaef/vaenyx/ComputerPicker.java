package app.vaef.vaenyx;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.net.Uri;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.PopupWindow;
import android.widget.ScrollView;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A native surface. No computer name, probe or choice enters the host WebView. */
final class ComputerPicker {
    private final Activity owner;
    private final String current;
    private final JSONArray computers;
    private final boolean zh = Locale.getDefault().getLanguage().equals("zh");
    private PopupWindow popup;
    private final int ink = Color.rgb(237,233,226);
    private final int accent = Color.rgb(131,213,183);

    ComputerPicker(Activity owner, String current, String rows) {
        this.owner = owner;
        this.current = current;
        JSONArray saved;
        try { saved = new JSONArray(rows == null ? "[]" : rows); }
        catch (JSONException e) { saved = new JSONArray(); }
        computers = saved;
    }

    private int dp(int value) {
        return Math.round(owner.getResources().getDisplayMetrics().density * value);
    }

    private Button row(LinearLayout parent, String title) {
        Button button = new Button(owner, null, android.R.attr.borderlessButtonStyle);
        button.setFilterTouchesWhenObscured(true);
        button.setAllCaps(false);
        button.setTextSize(15);
        button.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        button.setPadding(dp(15), dp(8), dp(15), dp(8));
        button.setMinHeight(dp(50));
        button.setTextColor(ink);
        button.setText(title);
        parent.addView(button, new LinearLayout.LayoutParams(-1, -2));
        return button;
    }

    void dismiss() {
        if (popup != null) popup.dismiss();
    }

    private String computerName;

    // Read only the current signed-in header. Older PCs only have text.
    private boolean sameHost(WebView page) {
        String url = page.getUrl();
        return url != null && WorkspaceActivity.isWorkspaceUrl(Uri.parse(url), current);
    }

    private void readName(WebView page, PopupWindow window, Button active) {
        if (!sameHost(page)) return;
        page.evaluateJavascript("(()=>{const b=document.querySelector('.app-shell .pc-trigger b');if(!b)return '';const n=(b.dataset.pcName??b.textContent).trim();return n.length<=100&&!/[\\x00-\\x1f\\x7f-\\x9f\\u061c\\u200e\\u200f\\u2028-\\u202e\\u2066-\\u2069]/.test(n)?n:''})()", encoded -> {
            if (popup != window || !sameHost(page) || encoded == null) return;
            try {
                Object value = new org.json.JSONTokener(encoded).nextValue();
                if (!(value instanceof String name) || name.isEmpty() || name.length() > 100) return;
                computerName = name;
                String label = name.equals("My Vaenyx") ? Uri.parse(current).getHost().split("[.]")[0] : name;
                active.setText(label + (zh ? "    ✓ 当前" : "    ✓ Current") + "\n" + current.substring(8));
            } catch (JSONException ignored) { /* Keep the last known name. */ }
        });
    }

    void show(WebView anchor, String theme) {
        if (popup != null || owner.isFinishing() || owner.isDestroyed()) return;
        ScrollView scroll = new ScrollView(owner);
        LinearLayout list = new LinearLayout(owner);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(4), dp(4), dp(4), dp(4));
        scroll.addView(list);
        int width = Math.min(dp(320), anchor.getWidth() - dp(20));
        int limit = anchor.getHeight() - dp(72);
        if (width <= 0 || limit < dp(48)) return;
        PopupWindow window = new PopupWindow(scroll, width, -2, true);
        popup = window;
        GradientDrawable surface = new GradientDrawable();
        surface.setColor(Color.rgb(33,31,28));
        surface.setStroke(dp(1), Color.rgb(73,70,65));
        surface.setCornerRadius(dp(16));
        window.setBackgroundDrawable(surface);
        window.setElevation(dp(14));
        window.setOutsideTouchable(true);
        ExecutorService probes = Executors.newFixedThreadPool(3);
        window.setOnDismissListener(() -> {
            probes.shutdownNow();
            popup = null;
        });
        for (int i = 0; i < computers.length(); i++) {
            JSONObject item = computers.optJSONObject(i);
            if (item == null) continue;
            String origin = item.optString("origin");
            if (!WorkspaceActivity.isOrigin(origin)) continue;
            String name = item.optString("name", "");
            if (name.isEmpty()) name = origin.substring(8);
            final String title = name;
            if (current.equals(origin)) {
                Button active = row(list, title + (zh ? "    ✓ 当前" : "    ✓ Current"));
                active.setTextColor(accent);
                readName(anchor, window, active);
                active.setOnClickListener(v -> dismiss());
                continue;
            }
            Button other = row(list, title);
            if (item.optBoolean("core")) {
                Runnable check = () -> {
                    other.setEnabled(false);
                    other.setText(title + (zh ? "    检查中…" : "    Checking…"));
                    probes.execute(() -> {
                        boolean ok = available(origin);
                        owner.runOnUiThread(() -> {
                            if (popup != window) return;
                            other.setEnabled(true);
                            other.setText(title + (ok ? (zh ? "    在线" : "    Online")
                                : (zh ? "    离线 · 重试" : "    Offline · Retry")));
                            if (ok) other.setOnClickListener(v -> select(theme, "switch", origin));
                        });
                    });
                };
                other.setOnClickListener(v -> check.run());
                check.run();
            } else {
                other.setOnClickListener(v -> select(theme, "switch", origin));
            }
        }
        row(list, zh ? "＋ 添加电脑" : "+ Add Computer")
            .setOnClickListener(v -> select(theme, "add", null));
        row(list, zh ? "连接设置" : "Connection Settings")
            .setOnClickListener(v -> select(theme, "settings", null));
        scroll.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(limit, View.MeasureSpec.AT_MOST));
        window.setHeight(scroll.getMeasuredHeight());
        scroll.getChildAt(0).addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (popup == window && b - t != ob - ot) window.update(width, Math.min(limit, b - t));
        });
        int[] position = new int[2];
        anchor.getLocationInWindow(position);
        window.showAtLocation(anchor, Gravity.TOP | Gravity.LEFT, position[0]+dp(10), position[1]+dp(56));
    }

    private void select(String theme, String action, String origin) {
        if (popup == null || owner.isFinishing()) return;
        dismiss();
        owner.setResult(Activity.RESULT_OK, new Intent().putExtra("theme", theme)
            .putExtra("computerName", computerName).putExtra("pickerAction", action).putExtra("target", origin));
        owner.finish();
    }

    // Availability only. The companion validates the address and edition again before saving.
    private static boolean available(String origin) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(origin + "/v1/companion").openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(4500);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != 200) return false;
            byte[] bytes = new byte[4097];
            int n = 0;
            try (var stream = connection.getInputStream()) {
                while (n < bytes.length) {
                    int read = stream.read(bytes, n, bytes.length - n);
                    if (read < 0) break;
                    n += read;
                }
            }
            if (n == bytes.length) return false;
            JSONObject data = new JSONObject(new String(bytes, 0, n, StandardCharsets.UTF_8));
            return "Vaenyx".equals(data.optString("product")) && "core".equals(data.optString("edition"))
                && data.optString("version").matches("[0-9]+(?:[.][0-9]+){3}(?:-dev)?");
        } catch (Exception ignored) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
