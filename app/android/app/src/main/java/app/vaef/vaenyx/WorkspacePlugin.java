package app.vaef.vaenyx;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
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
                getActivity().startActivity(intent);
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("Could not open Vaenyx.");
            }
        });
    }
}
