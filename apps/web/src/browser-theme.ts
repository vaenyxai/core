// The browser toolbar should use the same surface as the page on boot and on change.
export function syncBrowserTheme(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const background = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (meta && background) meta.content = background;
}
