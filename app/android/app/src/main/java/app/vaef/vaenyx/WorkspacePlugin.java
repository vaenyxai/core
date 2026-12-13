package app.vaef.vaenyx;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VaenyxWorkspace")
public class WorkspacePlugin extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        String origin = call.getString("origin");
        if (!WorkspaceActivity.isOrigin(origin)) {
            call.reject("Invalid Vaenyx address.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(getActivity(), WorkspaceActivity.class);
                intent.putExtra(WorkspaceActivity.ORIGIN, origin);
                intent.putExtra(WorkspaceActivity.CONNECTION_MENU, Boolean.TRUE.equals(call.getBoolean("connectionMenu")));
                startActivityForResult(call, intent, "workspaceClosed");
            } catch (RuntimeException error) {
                call.reject("Could not open Vaenyx.");
            }
        });
    }

    @ActivityCallback
    private void workspaceClosed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject outcome = new JSObject();
        outcome.put("manageConnection", result.getResultCode() == Activity.RESULT_OK);
        outcome.put("unavailable", result.getResultCode() == WorkspaceActivity.RESULT_UNAVAILABLE);
        call.resolve(outcome);
    }
}
