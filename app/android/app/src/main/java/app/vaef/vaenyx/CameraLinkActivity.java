package app.vaef.vaenyx;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

// Only this native dialog can enqueue an address. Never trust extras from a caller.
public final class CameraLinkActivity extends Activity {
    static final AtomicReference<String> confirmed = new AtomicReference<>();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String link = getIntent().getDataString();
        if (!Intent.ACTION_VIEW.equals(getIntent().getAction()) || link == null ||
                !link.startsWith("vaenyx://add/")) { finish(); return; }
        String origin = "https://" + link.substring("vaenyx://add/".length());
        if (!WorkspaceActivity.isOrigin(origin) || origin.endsWith(":8443")) { finish(); return; }
        boolean zh = Locale.getDefault().getLanguage().equals("zh");
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(zh ? "添加或切换电脑？" : "Add or switch computer?")
            .setMessage(origin + "\n\n" + (zh ? "请核对电脑上的地址。原连接将保留。" :
                "Match this address to your computer. Existing connections stay saved."))
            .setNegativeButton(android.R.string.cancel, (d, which) -> finish())
            .setOnCancelListener(d -> finish())
            .setPositiveButton(zh ? "连接" : "Connect", (d, which) -> {
                confirmed.set(origin);
                startActivity(new Intent(this, MainActivity.class).addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
                finish();
            }).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }
}
