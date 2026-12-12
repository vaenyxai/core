package app.vaef.vaenyx;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VaenyxAppUpdates")
public class AppUpdatesPlugin extends Plugin {
    @PluginMethod
    public void openStore(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            PlayUpdates.openStore(getActivity());
            call.resolve();
        });
    }
}
