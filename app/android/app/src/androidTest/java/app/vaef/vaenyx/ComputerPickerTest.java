package app.vaef.vaenyx;

import android.app.Activity;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.RootMatchers.isPlatformPopup;
import static androidx.test.espresso.matcher.ViewMatchers.*;
import static org.hamcrest.Matchers.containsString;
import static org.junit.Assert.*;

public class ComputerPickerTest {
    private static final String MINI = "https://mini.example.ts.net";
    private static final String GAMING = "https://gaming.example.ts.net";
    private static WebView browser(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView child = browser(group.getChildAt(i));
                if (child != null) return child;
            }
        }
        return null;
    }

    private void choose(String current, String choice, String action, String target) throws Exception {
        var app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        var rows = "[{origin:'" + MINI + "',name:'Mini PC'},{origin:'" + GAMING +
            "',name:'Gaming PC'},{origin:'https://invalid.test',name:'Invalid'}]";
        var intent = new Intent(app, WorkspaceActivity.class).putExtra(WorkspaceActivity.ORIGIN, current)
            .putExtra(WorkspaceActivity.CONNECTION_MENU, true).putExtra("computers", rows);
        try (ActivityScenario<WorkspaceActivity> scenario = ActivityScenario.launchActivityForResult(intent)) {
            scenario.onActivity(activity -> {
                var web = browser(activity.findViewById(android.R.id.content));
                assertNotNull(web);
                web.stopLoading();
                web.setVisibility(View.VISIBLE);
                String name = current.equals(MINI) ? "Mini PC Office" : "Gaming PC Room";
                String header = "<div class='app-shell'><div class='pc-trigger'><b" +
                    (current.equals(MINI) ? " data-pc-name='" + name + "'>fallback" : ">" + name) +
                    "</b></div></div>";
                web.loadDataWithBaseURL(current + "/", header + "<a style='position:fixed;inset:0' " +
                    "href='/?phone-connection=1&theme=night'>Computers</a>", "text/html", "utf-8", current + "/");
            });
            Thread.sleep(1000);
            scenario.onActivity(activity -> {
                var page = browser(activity.findViewById(android.R.id.content));
                assertEquals(current + "/", page.getUrl());
            });
            onView(isAssignableFrom(WebView.class)).perform(click());
            Thread.sleep(600);
            onView(withText(containsString(current.equals(MINI) ? "Mini PC Office" : "Gaming PC Room")))
                .inRoot(isPlatformPopup()).check(matches(isDisplayed()));
            onView(withText(containsString("✓"))).inRoot(isPlatformPopup()).check(matches(isDisplayed()));
            onView(withText(containsString("Mini PC"))).inRoot(isPlatformPopup()).check(matches(isDisplayed()));
            onView(withText(containsString("Gaming PC"))).inRoot(isPlatformPopup()).check(matches(isDisplayed()));
            onView(withText(containsString(choice))).inRoot(isPlatformPopup()).perform(click());
            var result = scenario.getResult();
            assertEquals(Activity.RESULT_OK, result.getResultCode());
            assertEquals(action, result.getResultData().getStringExtra("pickerAction"));
            assertEquals(target, result.getResultData().getStringExtra("target"));
            assertEquals("night", result.getResultData().getStringExtra("theme"));
            assertEquals(current.equals(MINI) ? "Mini PC Office" : "Gaming PC Room",
                result.getResultData().getStringExtra("computerName"));
        }
    }

    @Test public void switchBothWays() throws Exception {
        choose(MINI, "Gaming PC", "switch", GAMING);
        choose(GAMING, "Mini PC", "switch", MINI);
    }

    @Test public void connectionActions() throws Exception {
        choose(MINI, "Add Computer", "add", null);
        choose(MINI, "Connection Settings", "settings", null);
    }
}
