import { useContext, useId, useRef, useState } from "react";
import { build, canLeave, ComputerOnline } from "./computer-status";
import "./computer-menu.css";

import {key, read, short, address, type Shortcut} from "./computer-shortcuts";
export function isPhoneWorkspace() {
  return /\bVaenyxWorkspace\/2\b/.test(navigator.userAgent);
}

// Only gestures that start on the computer button belong to the picker.
function usePullDown(){
  const start=useRef<{x:number;y:number}|null>(null);
  return {
    onTouchStart(e:React.TouchEvent<HTMLElement>){
      const touch=e.touches[0];
      start.current=e.touches.length===1 && touch ? {x:touch.clientX,y:touch.clientY} : null;
    },
    onTouchEnd(e:React.TouchEvent<HTMLElement>){
      const first=start.current, touch=e.changedTouches[0];
      start.current=null;
      if(first && touch && !e.touches.length && touch.clientY-first.y>=30 &&
        Math.abs(touch.clientX-first.x)<24) e.currentTarget.click();
    },
    onTouchCancel(){start.current=null;}
  };
}
export function ComputerMenu({
  zh,
  name,
  saveName,
}: {
  zh: boolean;
  name?: string;
  saveName?: (name: string) => Promise<void>;
}) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const online = useContext(ComputerOnline);
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const label =
    (name && name !== "My Vaenyx" ? name : "") ||
    (local ? t("This PC", "本机") : short(location.origin));
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState(read);
  const [edit, setEdit] = useState<"rename" | "add" | Shortcut | null>(null);
  const [title, setTitle] = useState("");
  const [url, setURL] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const native = isPhoneWorkspace();
  const pull=usePullDown();
  const theme = document.documentElement.dataset.theme;
  const hint =
    navigator.userAgent.includes("VaenyxThemes/1") &&
    theme &&
    /^[a-z]{1,20}$/.test(theme)
      ? "&theme=" + theme
      : "";
  const switchText = t("Switch Computer", "切换电脑");
  const status =
    online == null
      ? t("Checking", "检查中")
      : online
        ? t("Online", "在线")
        : t("Unreachable", "暂时无法连接");
  const face = (
    <>
      <i data-online={String(online)} aria-label={status} />
      <b dir="auto" data-pc-name={name}>{label}</b>
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="m3 6 5 5 5-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    </>
  );
  const description = label + " · " + status + " · " + switchText;
  // The installed companion keeps the list outside the remote web view.
  // Use its existing trusted menu, never expose its other hosts to this page.
  if (native)
    return (
      <a
        className="pc-trigger phone-connection-link"
        {...pull}
        aria-label={description}
        title={description}
        href={"/?phone-connection=1" + hint}
        onClick={(event) => {
          const href = event.currentTarget.href;
          if (!canLeave(zh, () => location.assign(href)))
            event.preventDefault();
        }}
      >
        {face}
      </a>
    );
  function begin(next: typeof edit) {
    setEdit(next);
    setError("");
    setSaved(false);
    setTitle(
      next === "rename"
        ? label
        : next && typeof next === "object"
          ? next.name
          : "",
    );
    setURL("");
  }
  function store(next: Shortcut[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      begin(null);
      setSaved(true);
    } catch {
      setError(t("Browser storage is unavailable.", "浏览器无法保存。"));
    }
  }
  const rename = t("Rename", "重命名");
  const add = t("+ Add Computer", "+ 添加电脑");
  return (
    <>
      <button
        {...pull}
        aria-label={description}
        title={description}
        type="button"
        className="pc-trigger"
        popoverTarget={id}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const p = panel.current;
          if (p) {
            p.style.setProperty("--pc-left", Math.round(box.left) + "px");
            p.style.setProperty("--pc-top", Math.round(box.bottom + 6) + "px");
          }
          setItems(read());
          begin(null);
        }}
      >
        {face}
      </button>
      <div
        popover="auto"
        id={id}
        ref={panel}
        className="pc-list"
        aria-label={switchText}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" && edit) {
            e.preventDefault();
            begin(null);
          }
        }}
      >
        <div className="pc-row">
          <div>
            <b dir="auto">{label}</b>
            <span>
              {status} · v{build}
            </span>
            <span>{location.host}</span>
          </div>
          {saveName && !edit && (
            <button className="pc-rename" type="button" onClick={() => begin("rename")}>
              {rename}
            </button>
          )}
        </div>
        {!edit && (
          <>
            {items.map((item) => (
              <div className="pc-row" key={item.origin}>
                <a
                  href={item.origin + "/"}
                  rel="noreferrer"
                  onClick={(event) => {
                    const href = event.currentTarget.href;
                    if (!canLeave(zh, () => location.assign(href)))
                      event.preventDefault();
                  }}
                >
                  <b dir="auto">{item.name || short(item.origin)} ›</b>
                  <span>{new URL(item.origin).host}</span>
                </a>
                <button type="button" onClick={() => begin(item)}>
                  {t("Edit", "编辑")}
                </button>
              </div>
            ))}
            <button
              className="pc-add"
              type="button"
              onClick={() => begin("add")}
            >
              {add}
            </button>
          </>
        )}
        {edit && (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              setError("");
              if (edit === "rename") {
                if (!title.trim() || !saveName) return;
                setBusy(true);
                try {
                  await saveName(title.trim());
                  begin(null);
                  setSaved(true);
                } catch {
                  setError(
                    t("Name not saved. Try again.", "未能保存名称，请重试。"),
                  );
                } finally {
                  setBusy(false);
                }
                return;
              }
              const origin = edit === "add" ? address(url) : edit.origin;
              if (!origin) {
                setError(
                  t(
                    "Use the HTTPS address from Phone Access.",
                    "请使用「手机访问」中的 HTTPS 地址。",
                  ),
                );
                return;
              }
              if (
                origin === location.origin ||
                (edit === "add" && items.some((x) => x.origin === origin))
              ) {
                setError(t("Already on this list.", "这台电脑已在列表中。"));
                return;
              }
              store([
                ...items.filter((x) => x.origin !== origin),
                { origin, name: title.trim() },
              ]);
            }}
          >
            {edit === "add" && (
              <label>
                {t("Phone Access Address", "手机访问地址")}
                <input
                  type="url"
                  required
                  autoComplete="off"
                  placeholder="https://pc.example.ts.net"
                  value={url}
                  onChange={(e) => setURL(e.target.value)}
                />
              </label>
            )}
            <label>
              {edit === "rename"
                ? t("Computer Name", "电脑名称")
                : t("Shortcut Name", "快捷名称")}
              <input
                autoComplete="off"
                required={edit === "rename"}
                maxLength={edit === "rename" ? 100 : 48}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {edit === "rename" ? (
              <span>{t("This name appears on signed-in phones.", "已登录的手机会显示此名称。")}</span>
            ) : (
              <span>
                {t(
                  "Only this browser. Check the address before signing in.",
                  "仅保存在此浏览器。登录前请核对地址。",
                )}
              </span>
            )}
            <div className="pc-actions">
              {typeof edit === "object" && (
                <button
                  type="button"
                  onClick={() =>
                    store(items.filter((x) => x.origin !== edit.origin))
                  }
                >
                  {t("Remove Shortcut", "移除快捷方式")}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => begin(null)}>
                {t("Cancel", "取消")}
              </button>
              <button
                type="submit"
                disabled={busy || (edit === "rename" && !title.trim())}
              >
                {busy ? "…" : t("Save", "保存")}
              </button>
            </div>
          </form>
        )}
        {error && <span role="alert">{error}</span>}
        {saved && <span role="status">{t("Saved", "已保存")}</span>}
      </div>
    </>
  );
}
