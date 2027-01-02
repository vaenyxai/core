package app.vaef.vaenyx;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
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
    public void takeCameraLink(PluginCall call) {
        JSObject result = new JSObject();
        String origin = CameraLinkActivity.confirmed.getAndSet(null);
        if (origin != null) result.put("origin", origin);
        call.resolve(result);
    }

    private SharedPreferences connections() {
        return getContext().getSharedPreferences("mobile_connections", Activity.MODE_PRIVATE);
    }

    @PluginMethod
    public void loadConnections(PluginCall call) {
        JSObject result = new JSObject();
        String record = connections().getString("confirmed", null);
        if (record != null) result.put("record", record);
        call.resolve(result);
    }

    @PluginMethod
    public void saveConnections(PluginCall call) {
        // Keep only confirmed origins and edition hints. Never persist a phone grant.
        try {
            JSONObject input = new JSONObject(call.getString("record", ""));
            JSONArray hosts = input.getJSONArray("hosts");
            JSONArray clean = new JSONArray();
            String active = input.isNull("active") ? null : input.getString("active");
            boolean found = active == null;
            for (int i = 0; i < hosts.length(); i++) {
                JSONObject item = hosts.getJSONObject(i);
                String origin = item.getString("origin");
                String edition = item.optString("edition", "");
                if (!WorkspaceActivity.isOrigin(origin)) {
                    call.reject("Invalid Vaenyx address.");
                    return;
                }
                JSONObject host = new JSONObject().put("origin", origin);
                if ("core".equals(edition) || "lite".equals(edition) || "legacy".equals(edition)) {
                    host.put("edition", edition);
                }
                clean.put(host);
                if (origin.equals(active)) found = true;
            }
            if (!found) {
                call.reject("Unknown active connection.");
                return;
            }
            String record = new JSONObject().put("active", active == null ? JSONObject.NULL : active)
                .put("hosts", clean).toString();
            // Capacitor's plugin thread waits for disk before the workspace opens.
            if (connections().edit().putString("confirmed", record).commit()) call.resolve();
            else call.reject("Could not save connections.");
        } catch (JSONException error) {
            call.reject("Invalid connection list.");
        }
    }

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
                JSONArray computers = call.getArray("computers");
                if (computers != null) intent.putExtra("computers", computers.toString());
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
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            outcome.put("computerName", data.getStringExtra("computerName"));
            outcome.put("theme", data.getStringExtra("theme"));
            outcome.put("pickerAction", data.getStringExtra("pickerAction"));
            outcome.put("target", data.getStringExtra("target"));
        }
        call.resolve(outcome);
    }
}
