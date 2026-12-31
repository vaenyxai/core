package app.vaef.vaenyx;

import android.os.Bundle;
import android.view.Gravity;
import android.widget.FrameLayout;
import androidx.activity.EdgeToEdge;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onResume() {
        super.onResume();
        if (bridge != null && CameraLinkActivity.confirmed.get() != null)
            bridge.triggerWindowJSEvent("vaenyx-camera");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkspacePlugin.class);
        registerPlugin(AppUpdatesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge == null) return;
        var banner = new PlayUpdates(this).banner();
        var parent = (FrameLayout) findViewById(android.R.id.content);
        var position = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        parent.addView(banner, position);
        ViewCompat.setOnApplyWindowInsetsListener(parent, (view, insets) -> {
            var safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            if (position.bottomMargin != safe.bottom) {
                position.bottomMargin = safe.bottom;
                banner.setLayoutParams(position);
            }
            return insets;
        });
    }
}
