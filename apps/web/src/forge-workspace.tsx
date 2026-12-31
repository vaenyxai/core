import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, Preview } from "./forge-preview";
import { showErrorToast } from "./toast";
import "./forge.css";
import { LiveForge } from "./forge-live";
import { useForge } from "./use-forge";

type Thread = { id: number; project: string; notes: string[]; draft: string };
type Panel = "projects" | "chat" | "preview";

function Switch({ forge, change, zh }: { forge: boolean; change: () => void; zh: boolean }) {
  return (
    <div className="forge-switch" role="group" aria-label={zh ? "工作空间" : "Workspace"}>
      <button type="button" aria-pressed={!forge} onClick={forge ? change : undefined}>
        <Icon name="chat" />
        Vaenyx
      </button>
      <button type="button" aria-pressed={forge} onClick={forge ? undefined : change}>
        <Icon name="forge" />
        Forge
      </button>
    </div>
  );
}

export function ForgeEntry({ zh, blocked, computer }: { zh: boolean; blocked: boolean; computer?: React.ReactNode }) {
  const [opened, setOpened] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [planning, setPlanning] = useState(false);
  const live = useForge(opened && !blocked, zh);
  const available = live.data && live.state !== "denied";
  const coding = available && (!planning || !!live.data?.approval);
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<Panel>("chat");
  const close = () => {
    setOpened(false);
    if (history.state?.forgeWorkspace) history.back();
  };
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el || !opened) return;
    el.showModal();
    const style = document.documentElement.style;
    const old = style.overflow;
    style.overflow = "hidden";
    const back = () => setOpened(false);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
      style.overflow = old;
      el.close();
    };
  }, [opened]);
  useEffect(() => {
    if (blocked && opened) close();
  }, [blocked, opened]);
  function enter() {
    if (
      document.querySelector(
        '[data-dictating="true"],.family-talk-toggle[aria-pressed="true"],.mic-record-group,.mic-progress',
      )
    ) {
      showErrorToast(zh ? "请先结束听写或连续对话。" : "Finish voice input or end hands-free chat first.");
      return;
    }
    if (!history.state?.forgeWorkspace) history.pushState({ forgeWorkspace: true }, "");
    setPlanning(false);
    setMounted(true);
    setOpened(true);
  }
  return (
    <>
      {!blocked && (
        <div className="forge-entry">
          {!opened && computer}
          <Switch forge={false} change={enter} zh={zh} />
        </div>
      )}
      {mounted && (
        <dialog
          className="forge-shell"
          ref={dialog}
          aria-label="Forge"
          onKeyDown={(e) => e.stopPropagation()}
          onCancel={(e) => {
            e.preventDefault();
            if (!coding && panel !== "chat") setPanel("chat");
            else close();
          }}
        >
          <div className="forge-bar" data-forge-draft={live.hasDraft} >
            {opened && computer}
            <Switch forge change={close} zh={zh} />
            <small>{coding ? live.state === "ready" ? "Forge " + live.data?.version : live.t("Disconnected","未连接") : live.t("Planning Only","规划模式")}</small>
          </div>
          <div className="fg-content">
            {coding && <LiveForge s={live} notes={() => {setPanel("chat");setPlanning(true);}} />}
            {!coding && <div className="fg-offline">
              <small role="status">{live.connection || (available ? live.t("Planning notes stay on this page.","规划草稿仅在本页保存。") : live.state === "checking" ? live.t("Checking Forge…","正在检查 Forge…") : live.t("Engine disconnected","引擎未连接"))}</small>
              <button className="forge-outline" onClick={() => { setPlanning(false);live.reload(); }}>{available ? live.t("Back to Coding","返回编程") : live.t("Reconnect","重新连接")}</button>
            </div>}
            <div className="fg-planning" hidden={!!coding}>
              <Workspace zh={zh} panel={panel} view={setPanel} />
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}

// Session-only scratchpad. No repository access, shared history or model calls.
function Workspace({ zh, panel, view }: { zh: boolean; panel: Panel; view: (panel: Panel) => void }) {
  const [threads, setThreads] = useState<Thread[]>([{ id: 0, project: "", notes: [], draft: "" }]);
  const [selected, select] = useState(0);
  const [collapsed, collapse] = useState(false);
  const [changes, setChanges] = useState(false);
  const [creating, create] = useState(false);
  const [name, setName] = useState("");
  const [copied, setCopied] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const projectName = useRef<HTMLInputElement>(null);
  const thread = threads.find((t) => t.id === selected)!;
  useLayoutEffect(() => {
    if (panel === "preview")
      document
        .querySelector<HTMLElement>(".forge-inspector .forge-tabs button, .forge-inspector .forge-back")
        ?.focus();
  }, [panel]);
  const sample = zh ? "示例项目" : "Sample Project";
  const project = thread.project || sample;
  const projects = Array.from(new Set(threads.map((t) => t.project)));
  const title = (t: Thread) =>
    t.id === 0
      ? zh
        ? "移动端导航"
        : "Mobile Navigation"
      : t.notes[0]?.slice(0, 48) || (zh ? "新对话 " : "New Chat ") + t.id;
  const content = [project, ...thread.notes, thread.draft.trim()].filter(Boolean).join("\n\n");
  const dirty = threads.length > 1 || !!name || !!threads[0]?.notes.length || !!threads[0]?.draft;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useLayoutEffect(() => {
    if (creating) projectName.current?.focus();
  }, [creating]);
  useLayoutEffect(() => {
    const el = timeline.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selected, thread.notes.length]);
  function open(id: number) {
    select(id);
    view("chat");
    create(false);
    setName("");
    setCopied("");
  }
  function addThread(next: string) {
    const id = threads.length;
    setThreads([...threads, { id, project: next, notes: [], draft: "" }]);
    open(id);
  }
  useLayoutEffect(() => {
    if (selected > 0 && window.matchMedia("(min-width: 801px)").matches) input.current?.focus();
  }, [selected]);
  function edit(draft: string, notes = thread.notes) {
    setCopied("");
    setThreads(threads.map((t) => (t.id === selected ? { ...t, draft, notes } : t)));
  }
  function save() {
    if (!thread.draft.trim()) return;
    edit("", [...thread.notes, thread.draft.trim()]);
    input.current?.focus();
  }
  const duplicate = [...projects, "Sample Project", "示例项目"].some(
    (p) => p.toLowerCase() === name.trim().toLowerCase(),
  );
  const addProject = zh ? "新建项目" : "New Project";
  const newChat = zh ? "新对话" : "New Chat";
  const togglePreview = () => {
    if (window.matchMedia("(max-width: 1000px)").matches) view("preview");
    else {
      view("chat");
      collapse(!collapsed);
    }
  };
  const inspect = selected === 0 ? (zh ? "示例预览" : "Sample Preview") : zh ? "需求摘要" : "Project Notes";
  const back = (
    <button className="forge-back" aria-label={zh ? "返回对话" : "Back to Chat"} onClick={() => view("chat")}>
      <Icon name="close" />
    </button>
  );
  const list = zh ? "项目" : "Projects";
  return (
    <div className="forge-body" data-forge-draft={dirty} data-panel={panel} data-collapsed={collapsed}>
      <aside className="forge-projects">
        {back}
        <button className="forge-outline" onClick={() => addThread(thread.project)}>
          <Icon name="add" />
          {newChat}
        </button>
        <div className="forge-row">
          <strong>{list}</strong>
          <button aria-label={addProject} title={addProject} onClick={() => create(true)}>
            <Icon name="add" />
          </button>
        </div>
        {creating && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !duplicate) {
                addThread(name.trim());
                setName("");
              }
            }}
          >
            <input
              maxLength={60}
              ref={projectName}
              value={name}
              placeholder={zh ? "项目名称" : "Project Name"}
              aria-label={zh ? "项目名称" : "Project Name"}
              onChange={(e) => setName(e.target.value)}
            />
            {duplicate && <small role="alert">{zh ? "项目名已存在" : "Name already in use"}</small>}
            <div className="forge-row">
              <button disabled={!name.trim() || duplicate} className="forge-solid">
                {zh ? "创建" : "Create"}
              </button>
              <button
                type="button"
                onClick={() => {
                  create(false);
                  setName("");
                }}
              >
                {zh ? "取消" : "Cancel"}
              </button>
            </div>
          </form>
        )}
        {projects.map((p) => (
          <div className="forge-tree" key={p}>
            <button onClick={() => open(threads.find((t) => t.project === p)!.id)}>
              <Icon name="folder" />
              <strong>{p || sample}</strong>
            </button>
            {threads
              .filter((t) => t.project === p)
              .map((t) => (
                <button
                  key={t.id}
                  aria-current={t.id === selected ? "page" : undefined}
                  onClick={() => open(t.id)}
                >
                  <Icon name="chat" />
                  <span>{title(t)}</span>
                </button>
              ))}
          </div>
        ))}
        <small>
          {zh
            ? "仅保留在当前页面。刷新或退出前请复制需要的内容。"
            : "This page only. Copy your notes before reloading or signing out."}
        </small>
      </aside>
      <section className="forge-center">
        <div className="forge-heading">
          <button className="forge-mobile" aria-label={list} onClick={() => view("projects")}>
            <Icon name="folder" />
          </button>
          <span>{project}</span>
          <b>/</b>
          <strong>{title(thread)}</strong>
          <button title={inspect} aria-label={inspect} onClick={togglePreview}>
            <Icon name="preview" />
          </button>
        </div>
        <div className="forge-timeline" ref={timeline}>
          {selected === 0 && (
            <div className="forge-bubble">
              {zh ? "让手机底部导航更容易点按。" : "Make the bottom navigation easier to use on mobile."}
            </div>
          )}
          <div className="forge-name">
            <Icon name="forge" />
            Forge
          </div>
          {selected === 0 ? (
            <>
              <h2>{zh ? "先看看设计效果" : "Explore the Design"}</h2>
              <p>
                {zh
                  ? "这是一个示例。切换调整前后，比较按钮大小和文字标签。"
                  : "Compare the original navigation with larger buttons and visible labels in this example."}
              </p>
              <button
                className="forge-outline"
                onClick={() => {
                  collapse(false);
                  setChanges(false);
                  view("preview");
                }}
              >
                <Icon name="preview" />
                {zh ? "打开示例预览" : "Open Sample Preview"}
              </button>
            </>
          ) : (
            <h2>{zh ? "整理你的开发需求" : "Plan Your Changes"}</h2>
          )}
          <p className="forge-note">
            {zh
              ? "规划草稿仅保留在本页，不会发送给编程引擎。"
              : "Planning notes stay on this page and are never sent to the coding engine."}
          </p>
          {thread.notes.map((n, i) => (
            <div className="forge-bubble" key={i}>
              {n}
            </div>
          ))}
        </div>
        <div className="forge-composer">
          <textarea
            ref={input}
            aria-label={zh ? "开发需求" : "Project Notes"}
            maxLength={20000}
            value={thread.draft}
            onChange={(e) => edit(e.target.value)}
            placeholder={zh ? "写下你想开发或修改的内容…" : "Describe what you want to build or change…"}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                save();
              }
            }}
          />
          <div className="forge-row">
            <button
              disabled={!thread.notes.length && !thread.draft.trim()}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(content);
                  setCopied(content);
                } catch {
                  setCopied("error");
                }
              }}
            >
              <Icon name="copy" />
              {copied === content ? (zh ? "已复制" : "Copied") : zh ? "复制需求" : "Copy Notes"}
            </button>
            <button className="forge-solid" disabled={!thread.draft.trim()} onClick={save}>
              {zh ? "添加草稿" : "Add Note"}
              <Icon name="send" />
            </button>
          </div>
          {copied === "error" && (
            <small role="alert">
              {zh ? "无法复制，请手动选择文字。" : "Clipboard unavailable. Select the text to copy it."}
            </small>
          )}
        </div>
        <small className="forge-caption">
          {zh ? "临时草稿 · 刷新或退出前请复制" : "Temporary drafts · Copy before reloading or signing out"}
        </small>
      </section>
      <aside className="forge-inspector">
        {back}
        {selected === 0 ? (
          <Preview zh={zh} changes={changes} setChanges={setChanges} />
        ) : (
          <div className="forge-summary">
            <strong>{zh ? "需求摘要" : "Project Notes"}</strong>
            <p>
              {thread.notes.length} {zh ? "条草稿" : "notes"}
            </p>
            {thread.notes.map((n, i) => (
              <p key={i}>
                {i + 1}. {n.slice(0, 120)}
                {n.length > 120 ? "…" : ""}
              </p>
            ))}
            <small>
              {zh
                ? "接入编程引擎后，这里将显示项目预览和改动。"
                : "Project previews and changes require a coding engine."}
            </small>
          </div>
        )}
      </aside>
    </div>
  );
}
