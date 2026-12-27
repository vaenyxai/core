import { useEffect, useState, useRef } from "react";
import type { AppProfile } from "@vaenyx/contracts";
import { fetchAppProfiles } from "./api";
import { showSavedToast } from "./toast.js";

type List = { legacy: string[]; tested: string[] };
export type Code = { code: string; expires: number };
export async function owner<T>(
  body?: unknown,
  suffix = "",
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch("/v1/app-profiles/pair" + suffix, {
    cache: "no-store",
    signal,
    redirect: "error",
    credentials: "same-origin",
    ...(body
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-vaenyx-action": "1",
          },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}

export function useRelayApps(zh: boolean, enabled: boolean) {
  const [data, setData] = useState<List>();
  const [apps, setApps] = useState<AppProfile[]>([]);
  const [pending, setPending] = useState<Code>();
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const requested = useRef(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (status !== "done") return;
    const reset = window.setTimeout(() => setStatus("idle"), 2200);
    return () => window.clearTimeout(reset);
  }, [status]);
  useEffect(() => {
    let active = true,
      inFlight = false;
    let timer: number | undefined;
    const controller = new AbortController();
    async function load() {
      if (inFlight) return;
      inFlight = true;
      const request = new AbortController();
      const cancel = () => request.abort();
      const timeout = window.setTimeout(cancel, 15000);
      controller.signal.addEventListener("abort", cancel);
      const signal = request.signal;
      try {
        const [info, all] = await Promise.all([
          owner<List>(undefined, "", signal),
          fetchAppProfiles(signal),
        ]);
        if (!active) return;
        const connected = all.filter((p) => p.kind === "relay");
        setApps(connected);
        setData(info);
        setFailed(false);
        if (requested.current) setStatus("done");
        if (
          pending &&
          connected.some(
            (p) =>
              !info.legacy.includes(p.id) &&
              !apps.some((old) => old.id === p.id),
          )
        ) {
          setPending(undefined);
          showSavedToast(zh ? "App 已连接" : "App connected");
          return;
        }
      } catch {
        if (active) {
          setFailed(true);
          setStatus("idle");
        }
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        inFlight = false;
        if (active) {
          requested.current = false;
          setLoading(false);
        }
      }
      if (active && pending) timer = window.setTimeout(() => void load(), 3000);
    }
    void load();
    const onFocus = () => {
      if (!pending) void load();
    };
    window.addEventListener("focus", onFocus);
    const expiry = pending
      ? window.setTimeout(
          () => setPending(undefined),
          Math.max(0, pending.expires - Date.now()),
        )
      : undefined;
    return () => {
      window.removeEventListener("focus", onFocus);
      active = false;
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [revision, pending, zh]);
  useEffect(() => {
    if (!enabled) setPending(undefined);
  }, [enabled]);

  function reload(manual = false) {
    if (manual) {
      requested.current = true;
      setStatus("loading");
      setFailed(false);
    }
    refresh((n) => n + 1);
  }
  return {
    data,
    apps,
    setApps,
    pending,
    setPending,
    reload,
    failed,
    status,
    loading,
  };
}
