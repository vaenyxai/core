package app.vaef.vaenyx;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;

/** An Android grant covers the app. Ask separately for each WebView origin. */
final class WorkspaceMicrophone {
    private final AppCompatActivity activity;
    private final ActivityResultLauncher<String> launcher;
    private WebView view;
    private String origin;
    private PermissionRequest pending;
    private AlertDialog dialog;
    private boolean requesting;
    private boolean permittedForPage;

    WorkspaceMicrophone(AppCompatActivity activity) {
        this.activity = activity;
        launcher = activity.registerForActivityResult(new ActivityResultContracts.RequestPermission(), ok -> {
            requesting = false;
            finish(ok);
        });
    }

    private boolean trusted() {
        if (pending == null || view == null || view.getUrl() == null || !view.isShown()
            || activity.isFinishing() || activity.isDestroyed()
            || !activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) return false;
        return WorkspaceActivity.isWorkspaceUrl(pending.getOrigin(), origin)
            && WorkspaceActivity.isWorkspaceUrl(Uri.parse(view.getUrl()), origin);
    }

    void request(WebView current, String confirmed, PermissionRequest request) {
        String[] resources = request.getResources();
        if (pending != null || requesting || current == null || !current.hasWindowFocus()
            || resources.length != 1 || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
            request.deny();
            return;
        }
        pending = request;
        view = current;
        origin = confirmed;
        if (!trusted()) {
            finish(false);
            return;
        }
        if (permittedForPage && allowed()) {
            finish(true);
            return;
        }
        dialog = new AlertDialog.Builder(activity)
            .setTitle(R.string.microphone_title)
            .setMessage(activity.getString(R.string.microphone_message, origin))
            .setNegativeButton(android.R.string.cancel, (d, which) -> finish(false))
            .setOnCancelListener(d -> finish(false))
            .setPositiveButton(android.R.string.ok, (d, which) -> {
                if (pending != request || !trusted()) { finish(false); return; }
                if (allowed()) { finish(true); return; }
                requesting = true;
                launcher.launch(Manifest.permission.RECORD_AUDIO);
            }).show();
    }

    private boolean allowed() {
        return activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    void canceled(PermissionRequest request) {
        if (pending == request) {
            pending = null;
            clear();
        }
    }

    void clear() {
        permittedForPage = false;
        finish(false);
        view = null;
        if (dialog != null) dialog.dismiss();
        dialog = null;
    }

    private void finish(boolean approved) {
        var target = pending;
        if (target == null) return;
        boolean grant = approved && allowed() && trusted();
        pending = null;
        permittedForPage = grant;
        if (grant) target.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        else target.deny();
    }
}
