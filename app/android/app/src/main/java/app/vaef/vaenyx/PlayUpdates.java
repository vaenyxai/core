package app.vaef.vaenyx;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.SystemClock;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;
import com.google.android.gms.tasks.Task;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

final class PlayUpdates implements DefaultLifecycleObserver {
    private static final long CHECK_INTERVAL = 60_000;
    private static final long SNOOZE_INTERVAL = 24 * 60 * 60 * 1000;
    private record Offer(int version, boolean ready) {}
    private static Offer lastOffer;
    private static long checkedAt = -CHECK_INTERVAL;
    private static Task<AppUpdateInfo> pendingCheck;
    private static boolean consentInProgress;

    private final ComponentActivity activity;
    private final AppUpdateManager manager;
    private final SharedPreferences settings;
    private final ActivityResultLauncher<IntentSenderRequest> consent;
    private final long installedVersion;
    private final InstallStateUpdatedListener listener;
    private final View banner;
    private final TextView message;
    private final Button update;
    private final Button later;
    private int bannerVersion;
    private boolean downloaded;
    private boolean busy;

    PlayUpdates(ComponentActivity activity) {
        this.activity = activity;
        manager = AppUpdateManagerFactory.create(activity);
        settings = activity.getSharedPreferences("mobile_updates", 0);
        installedVersion = installedVersion(activity);
        consent = activity.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            consentInProgress = false;
            unlock();
            if (result.getResultCode() != ComponentActivity.RESULT_OK) postpone();
            lastOffer = null;
            check(true);
        });
        banner = activity.getLayoutInflater().inflate(R.layout.mobile_update_banner, null);
        message = banner.findViewById(R.id.update_message);
        update = banner.findViewById(R.id.update_action);
        later = banner.findViewById(R.id.update_later);
        update.setOnClickListener(ignored -> performUpdate());
        later.setOnClickListener(ignored -> postpone());
        listener = state -> {
            if (state.installStatus() == InstallStatus.DOWNLOADED) {
                busy = false;
                unlock();
                check(true);
            } else if (state.installStatus() == InstallStatus.FAILED ||
                       state.installStatus() == InstallStatus.CANCELED) {
                busy = false;
                postpone();
            }
        };
        activity.getLifecycle().addObserver(this);
    }

    View banner() { return banner; }

    @Override public void onStart(LifecycleOwner owner) { manager.registerListener(listener); }
    @Override public void onResume(LifecycleOwner owner) { check(false); }
    @Override public void onStop(LifecycleOwner owner) { manager.unregisterListener(listener); }

    private boolean postponed(int version, boolean ready) {
        String key = "later_" + ready;
        long elapsed = System.currentTimeMillis() - settings.getLong(key, 0);
        return settings.getInt(key + "_version", 0) == version && elapsed >= 0 && elapsed < SNOOZE_INTERVAL;
    }

    private void postpone() {
        if (bannerVersion > 0) {
            String key = "later_" + downloaded;
            settings.edit().putLong(key, System.currentTimeMillis()).putInt(key + "_version", bannerVersion).apply();
        }
        banner.setVisibility(View.GONE);
    }

    private void check(boolean askPlay) {
        if (activity.isFinishing()) return;
        long now = SystemClock.elapsedRealtime();
        if (!askPlay && pendingCheck == null && now - checkedAt < CHECK_INTERVAL) {
            showOffer(lastOffer);
            return;
        }
        if (pendingCheck == null || pendingCheck.isComplete()) {
            pendingCheck = manager.getAppUpdateInfo();
        }
        pendingCheck
            .addOnCompleteListener(task -> {
                if (pendingCheck == task) {
                    pendingCheck = null;
                    checkedAt = SystemClock.elapsedRealtime();
                }
                if (!task.isSuccessful()) {
                    lastOffer = null;
                    showOffer(null);
                    return;
                }
                var info = task.getResult();
                int version = info.availableVersionCode();
                boolean ready = info.installStatus() == InstallStatus.DOWNLOADED;
                boolean available = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                    info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE) &&
                    info.installStatus() != InstallStatus.DOWNLOADING &&
                    info.installStatus() != InstallStatus.PENDING;
                lastOffer = (available || ready) && version > installedVersion ? new Offer(version, ready) : null;
                showOffer(lastOffer);
            });
    }

    private void showOffer(Offer offer) {
        if (activity.isDestroyed() || activity.isFinishing()) return;
        if (offer == null || offer.version() <= installedVersion || busy || postponed(offer.version(), offer.ready())) {
            banner.setVisibility(View.GONE);
            return;
        }
        bannerVersion = offer.version();
        downloaded = offer.ready();
        message.setText(downloaded ? R.string.update_downloaded : R.string.update_available);
        update.setText(downloaded ? R.string.update_install : R.string.update_now);
        update.setOnClickListener(ignored -> performUpdate());
        banner.setVisibility(View.VISIBLE);
    }

    private void performUpdate() {
        if (busy) return;
        busy = true;
        update.setEnabled(false);
        later.setEnabled(false);
        if (downloaded) {
            manager.completeUpdate()
                .addOnFailureListener(activity, ignored -> offerStore())
                .addOnCompleteListener(task -> unlock());
            return;
        }
        manager.getAppUpdateInfo()
            .addOnCompleteListener(task -> {
                if (activity.isDestroyed() || activity.isFinishing()) return;
                if (!task.isSuccessful()) {
                    offerStore();
                    return;
                }
                var info = task.getResult();
                if (consentInProgress || info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE ||
                    info.availableVersionCode() <= installedVersion || !info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                    offerStore();
                    return;
                }
                try {
                    consentInProgress = manager.startUpdateFlowForResult(info, consent,
                        AppUpdateOptions.defaultOptions(AppUpdateType.FLEXIBLE));
                } catch (RuntimeException unavailable) {
                    consentInProgress = false;
                }
                if (!consentInProgress) {
                    offerStore();
                    return;
                }
                banner.setVisibility(View.GONE);
                lastOffer = null;
            });
    }

    private void unlock() {
        busy = false;
        update.setEnabled(true);
        later.setEnabled(true);
    }

    private void offerStore() {
        if (activity.isDestroyed() || activity.isFinishing()) return;
        unlock();
        message.setText(R.string.update_open_store);
        update.setText(R.string.update_view_store);
        update.setOnClickListener(ignored -> openStore(activity));
        banner.setVisibility(View.VISIBLE);
    }

    static void openStore(ComponentActivity activity) {
        String id = activity.getPackageName();
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id))
                .setPackage("com.android.vending"));
        } catch (ActivityNotFoundException ignored) {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW,
                    Uri.parse("https://play.google.com/store/apps/details?id=" + id)));
            } catch (ActivityNotFoundException noBrowser) {
                android.widget.Toast.makeText(activity, R.string.workspace_external_error, android.widget.Toast.LENGTH_SHORT).show();
            }
        }
    }

    private static long installedVersion(ComponentActivity activity) {
        try {
            return androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(
                activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0));
        } catch (android.content.pm.PackageManager.NameNotFoundException error) {
            return Long.MAX_VALUE;
        }
    }
}
