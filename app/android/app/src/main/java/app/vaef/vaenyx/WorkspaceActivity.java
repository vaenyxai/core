package app.vaef.vaenyx;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.regex.Pattern;

/** Fullscreen host content. This WebView has no Capacitor bridge. */
public class WorkspaceActivity extends AppCompatActivity {
    static final String ORIGIN = "app.vaef.vaenyx.WORKSPACE_ORIGIN";
    private static final String LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    private static final Pattern ORIGIN_PATTERN = Pattern.compile(
        "https://" + LABEL + "\\." + LABEL + "\\.ts\\.net(?::(?:8443|10000))?"
    );
    private static final int SURFACE = Color.rgb(28, 27, 25);
    private WebView view;
    private String origin;
    private TextView notice;
    private Button reload;
    private ProgressBar progress;
    private ValueCallback<Uri[]> filePicker;
    private boolean failed;
    private final ActivityResultLauncher<Intent> fileRequest = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(), result -> {
            ValueCallback<Uri[]> callback = filePicker;
            filePicker = null;
            if (callback != null) {
                Uri[] picked = WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData());
                if (picked != null) {
                    for (Uri uri : picked) {
                        if (uri == null || !"content".equals(uri.getScheme())) {
                            picked = null;
                            break;
                        }
                    }
                }
                callback.onReceiveValue(picked);
            }
        }
    );

    static boolean isOrigin(String value) {
        return value != null && ORIGIN_PATTERN.matcher(value).matches();
    }

    static boolean isWorkspaceUrl(Uri url, String origin) {
        return "https".equals(url.getScheme())
            && url.getEncodedAuthority() != null
            && origin.equals("https://" + url.getEncodedAuthority());
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        origin = getIntent().getStringExtra(ORIGIN);
        if (!isOrigin(origin)) {
            finish();
            return;
        }

        EdgeToEdge.enable(this);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(SURFACE);
        ViewCompat.setOnApplyWindowInsetsListener(layout, (target, windowInsets) -> {
            Insets inset = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            target.setPadding(inset.left, inset.top, inset.right, inset.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(layout);
        var controller = ViewCompat.getWindowInsetsController(layout);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        Button back = toolbarButton("‹", R.string.workspace_back);
        back.setOnClickListener(ignored -> goBackOrClose());
        toolbar.addView(back);
        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextColor(Color.WHITE);
        title.setTextSize(17);
        title.setGravity(Gravity.CENTER);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, -1, 1));
        reload = toolbarButton("↻", R.string.workspace_reload);
        reload.setOnClickListener(ignored -> loadWorkspace());
        reload.setVisibility(Button.INVISIBLE);
        toolbar.addView(reload);
        layout.addView(toolbar, new LinearLayout.LayoutParams(-1, dp(48)));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        layout.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        notice = new TextView(this);
        notice.setTextColor(Color.WHITE);
        notice.setGravity(Gravity.CENTER);
        notice.setPadding(dp(22), dp(16), dp(22), dp(16));
        notice.setVisibility(TextView.GONE);
        layout.addView(notice, new LinearLayout.LayoutParams(-1, -2));

        view = new WebView(this);
        view.setBackgroundColor(SURFACE);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString() + " VaenyxWorkspace/1");
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        view.setWebViewClient(workspaceClient());
        view.setWebChromeClient(workspaceChrome());
        layout.addView(view, new LinearLayout.LayoutParams(-1, 0, 1));
        var updates = new PlayUpdates(this);
        layout.addView(updates.banner(), new LinearLayout.LayoutParams(-1, -2));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { goBackOrClose(); }
        });
        loadWorkspace();
    }

    private WebViewClient workspaceClient() {
        return new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isWorkspaceUrl(url, origin)) return false;
                if (request.isForMainFrame() && request.hasGesture() && !request.isRedirect()
                    && "https".equals(url.getScheme()) && url.getHost() != null && url.getUserInfo() == null) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (ActivityNotFoundException error) {
                        notice.setText(R.string.workspace_external_error);
                        notice.setVisibility(TextView.VISIBLE);
                    }
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView webView, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showUnavailable();
            }

            @Override
            public void onReceivedHttpError(WebView webView, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400) showUnavailable();
            }

            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                removeWorkspaceView();
                finish();
                return true;
            }
        };
    }

    private WebChromeClient workspaceChrome() {
        return new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView webView, int percent) {
                if (failed) return;
                progress.setProgress(percent);
                progress.setVisibility(percent == 100 ? ProgressBar.INVISIBLE : ProgressBar.VISIBLE);
                if (percent == 100) webView.setVisibility(WebView.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (webView.getUrl() == null || !isWorkspaceUrl(Uri.parse(webView.getUrl()), origin)
                    || (params.getMode() != FileChooserParams.MODE_OPEN && params.getMode() != FileChooserParams.MODE_OPEN_MULTIPLE)) {
                    return false;
                }
                if (filePicker != null) filePicker.onReceiveValue(null);
                filePicker = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                if (types.length == 1 && types[0].contains("/")) {
                    intent.setType(types[0]);
                } else {
                    intent.setType("*/*");
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    fileRequest.launch(intent);
                } catch (ActivityNotFoundException error) {
                    filePicker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        };
    }

    private void loadWorkspace() {
        failed = false;
        reload.setVisibility(Button.INVISIBLE);
        notice.setVisibility(TextView.GONE);
        progress.setVisibility(ProgressBar.VISIBLE);
        progress.setProgress(0);
        String current = view.getUrl();
        if (current != null && isWorkspaceUrl(Uri.parse(current), origin)) view.reload();
        else view.loadUrl(origin + "/");
    }

    private void showUnavailable() {
        failed = true;
        reload.setVisibility(Button.VISIBLE);
        progress.setVisibility(ProgressBar.INVISIBLE);
        view.setVisibility(WebView.INVISIBLE);
        notice.setText(R.string.workspace_offline);
        notice.setVisibility(TextView.VISIBLE);
    }

    private Button toolbarButton(String text, int label) {
        Button button = new Button(this);
        button.setText(text);
        button.setContentDescription(getString(label));
        button.setTextColor(Color.WHITE);
        button.setTextSize(24);
        button.setPadding(0, 0, 0, 0);
        var value = new android.util.TypedValue();
        if (getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, value, true)) {
            button.setBackgroundResource(value.resourceId);
        }
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(52), -1));
        return button;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void goBackOrClose() {
        if (!failed && view != null && view.canGoBack()) view.goBack();
        else finish();
    }

    @Override
    protected void onDestroy() {
        if (filePicker != null) {
            filePicker.onReceiveValue(null);
            filePicker = null;
        }
        removeWorkspaceView();
        super.onDestroy();
    }

    private void removeWorkspaceView() {
        if (view != null) {
            if (view.getParent() instanceof ViewGroup parent) parent.removeView(view);
            view.destroy();
            view = null;
        }
    }
}
