import { useEffect, useRef, useState, useCallback } from "react";
import type { ForgeList, ForgeRequest, ForgePage } from "@vaenyx/contracts";
import { workspace, problem } from "./forge-api";

export type Target = { pid: string; tid: string };
type Write = Exclude<ForgeRequest, { op: "list" | "page" }>;
const keyOf = ({ pid, tid }: Target) => pid + "/" + tid;
const empty = { pid: "", tid: "" };
export function useForge(active: boolean, zh: boolean) {
  const t = useCallback((en: string, cn: string) => (zh ? cn : en), [zh]);
  const [data, setData] = useState<ForgeList | null>(null);
  const [target, setTarget] = useState<Target>(empty);
  const [history, setHistory] = useState<{
    key: string;
    page: ForgePage;
  } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [state, setState] = useState<
    "checking" | "ready" | "offline" | "denied"
  >("checking");
  const [notice, setNotice] = useState("");
  const [connection, setConnection] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [pageError, setPageError] = useState("");
  const [loading, setLoading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [rechecking, waitForCheck] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [revision, setRevision] = useState(0);
  const saving = useRef(false);
  const selected = useRef(target);
  const following = useRef<{ job: string; key: string } | null>(null);
  const pageNumber = useRef(0);
  const lastJob = useRef("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const choose = useCallback((item: Target) => {
    selected.current = item;
    pageNumber.current++;
    setTarget(item);
    setPageError("");
    setHistory(null);
    setLoading(false);
    following.current = null;
  }, []);
  const reload = useCallback(() => {
    setRefresh((r) => r + 1);
  }, []);
  const deny = useCallback(() => {
    setData(null);
    setDrafts({});
    setState("denied");
    choose(empty);
    setNotice("");
  }, [choose]);

  useEffect(() => {
    if (!active) {
      setData(null);
      setHistory(null);
      setState("checking");
      setConnection("");
      return;
    }
    let dead = false;
    let timer: number | undefined;
    const controller = new AbortController();
    async function sync() {
      if (dead || document.hidden) return;
      let delay = 0;
      try {
        const list = await workspace({ op: "list" }, controller.signal);
        if (dead) return;
        const { job, projects } = list;
        if (!saving.current) waitForCheck(false);
        setData(list);
        setState("ready");
        setConnection("");
        const current = selected.current;
        const project = projects.find((p) => p.id === current.pid);
        if (
          following.current &&
          following.current.job === job?.id &&
          job.tid &&
          following.current.key === keyOf(current) &&
          job.pid === current.pid &&
          project?.threads.some((row) => row.id === job.tid)
        ) {
          choose({ pid: job.pid, tid: job.tid });
        } else if (
          !project ||
          (current.tid &&
            !project.threads.some((row) => row.id === current.tid) &&
            !(job?.busy && job.pid === current.pid && job.tid === current.tid))
        ) {
          if (current.pid) choose(empty);
        }
        if (job && !job.busy && job.tid && job.id !== lastJob.current) {
          lastJob.current = job.id;
          if (job.pid === current.pid && job.tid === current.tid)
            setRevision((r) => r + 1);
        }
        delay =
          list.busy || job?.busy || list.approval || following.current
            ? 1500
            : 12000;
      } catch (error) {
        if (dead) return;
        setConnection(problem(error, t));
        if (error instanceof Error && error.message === "denied") deny();
        else setState("offline");
      } finally {
        if (!dead && delay) timer = window.setTimeout(sync, delay);
      }
    }
    const resume = () => {
      if (!document.hidden) reload();
    };
    document.addEventListener("visibilitychange", resume);
    void sync();
    return () => {
      dead = true;
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [active, refresh, t, choose, deny, reload]);

  const key = keyOf(target);
  const project = data?.projects.find((p) => p.id === target.pid);
  const thread = project?.threads.find((row) => row.id === target.tid);
  const page = history?.key === key ? history.page : null;
  const read = useCallback(
    async (before?: string) => {
      if (!active || !target.tid) return;
      const n = ++pageNumber.current;
      setLoading(true);
      setPageError("");
      try {
        const chunk = await workspace({
          op: "page",
          ...target,
          ...(before ? { before } : {}),
        });
        if (n !== pageNumber.current || !mounted.current) return;
        setHistory((old) => {
          if (!before || !old || old.key !== key) return { key, page: chunk };
          const ids = new Set(old.page.items.map((row) => row.id));
          return {
            key,
            page: {
              older: chunk.older,
              items: [
                ...chunk.items.filter((i) => !ids.has(i.id)),
                ...old.page.items,
              ],
            },
          };
        });
      } catch (error) {
        if (n !== pageNumber.current || !mounted.current) return;
        if (error instanceof Error && error.message === "denied") {
          deny();
          setConnection(problem(error, t));
        } else setPageError(problem(error, t));
      } finally {
        if (n === pageNumber.current) setLoading(false);
      }
    },
    [active, key, target, t, deny],
  );
  useEffect(() => {
    if (state === "ready" && thread) void read();
    return () => {
      pageNumber.current++;
    };
  }, [read, revision, state, !!thread]);
  const job = data?.job;
  const working = !!job?.busy;
  const inJob =
    working &&
    job.pid === target.pid &&
    (job.tid === target.tid || following.current?.job === job.id);
  const draftKey = inJob ? "job/" + job.id : key;
  const draft = drafts[draftKey] ?? "";
  function edit(text: string) {
    setDrafts((d) => ({ ...d, [draftKey]: text }));
  }
  async function act(action: Write) {
    if (!active || saving.current || rechecking || unknown || state !== "ready")
      return;
    saving.current = true;
    waitForCheck(true);
    setWriting(true);
    setNotice("");
    try {
      const ack = await workspace(action);
      if (!mounted.current) return;
      if (action.op === "start" && "job" in ack) {
        if (key === keyOf(selected.current))
          following.current = { key, job: ack.job };
        setNotice(t("Task submitted.", "任务已提交。"));
      } else if (action.op === "approve")
        setNotice(
          action.allow
            ? t("Approved once.", "已批准本次操作。")
            : t("Declined.", "已拒绝。"),
        );
      else
        setNotice(
          action.op === "stop"
            ? t("Stop requested.", "已请求停止。")
            : t("Instruction sent.", "补充指令已发送。"),
        );
      if (action.op === "start" || action.op === "steer")
        setDrafts((d) =>
          d[draftKey] === action.text ? { ...d, [draftKey]: "" } : d,
        );
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof Error && error.message === "denied") {
        deny();
        setConnection(problem(error, t));
        return;
      }
      if (
        !(error instanceof Error) ||
        ![
          "busy",
          "stale",
          "invalid",
          "missing",
          "too_large",
          "duplicate",
        ].includes(error.message)
      )
        setUnknown(true);
      setNotice(problem(error, t, true));
    } finally {
      saving.current = false;
      setWriting(false);
      reload();
    }
  }
  return {
    state,
    data,
    project,
    thread,
    job,
    working,
    inJob,
    target,
    choose,
    active,
    notice,
    connection,
    writing,
    rechecking,
    act,
    draft,
    hasDraft: Object.values(drafts).some((text) => !!text),
    edit,
    t,
    page,
    read,
    loading,
    pageError,
    unknown,
    reload: () => {
      reload();
      setRevision((r) => r + 1);
    },
    reviewed: () => {
      setUnknown(false);
      setNotice("");
      reload();
    },
  };
}
