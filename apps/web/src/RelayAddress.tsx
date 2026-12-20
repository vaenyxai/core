import { useEffect, useState, type ReactNode } from "react";

export function RelayAddress({
  zh,
  qr,
}: {
  zh: boolean;
  qr: (address: string) => ReactNode;
}) {
  const [address, setAddress] = useState<string | null>();
  const [setup, setSetup] = useState<{ state: string; local: boolean }>();
  function show(value: {
    address: string | null;
    state: string;
    local: boolean;
  }) {
    setSetup(value);
    setAddress(value.address || null);
  }
  async function enable() {
    setAddress(undefined);
    try {
      const result = await fetch("/v1/app-profiles/relay-address", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "x-vaenyx-action": "1", "content-type": "application/json" },
        body: "{}",
      });
      if (!result.ok) throw Error();
      show(await result.json());
    } catch {
      show({ address: null, state: "unavailable", local: false });
    }
  }
  const [copy, setCopy] = useState<"done" | "manual" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void fetch("/v1/app-profiles/relay-address", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) =>
        response.ok
          ? await response.json()
          : { address: null, state: "unavailable", local: false },
      )
      .then((value) => {
        if (active) show(value);
      })
      .catch(() => {
        if (active) setAddress(null);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopy("done");
    } catch {
      setCopy("manual");
    }
  }
  return (
    <section>
      <h3 className="door-subhead">
        {zh ? "连接我的其他 App" : "Connect My Other Apps"}
      </h3>
      <p>
        {zh
          ? "在两台设备上登录同一个 Tailscale 私网。在 App 里点「连接 Vaenyx」，填入这台电脑的地址，再批准一次。每个账号单独连接。"
          : "Use the same private Tailscale network on both devices. Choose Connect Vaenyx in your app, enter this address and approve once per account."}
      </p>
      {address ? (
        <>
          <div className="door-address">
            <code style={{ overflowWrap: "anywhere" }}>{address}</code>
            <button
              className="door-copy"
              type="button"
              onClick={() => void copyAddress()}
            >
              {copy === "done"
                ? zh
                  ? "地址已复制"
                  : "Address Copied"
                : zh
                  ? "复制地址"
                  : "Copy Address"}
            </button>
          </div>
          {copy === "manual" && (
            <p role="status">
              {zh
                ? "请长按上面的地址复制。"
                : "Select the address above to copy it."}
            </p>
          )}
          <details>
            <summary>{zh ? "显示地址二维码" : "Show Address QR Code"}</summary>
            {qr(address)}
            <p>
              {zh
                ? "二维码只含地址。请在支持扫码的 App 内扫描。"
                : "Scan inside a compatible app. This code contains only the address."}
            </p>
          </details>
        </>
      ) : address === undefined ? (
        <p role="status">
          {zh ? "正在查找本机地址…" : "Finding This Computer…"}
        </p>
      ) : (
        <div>
          <p>
            {setup?.state === "install" || setup?.state === "login"
              ? zh
                ? "先在电脑的「手机访问」里安装并登录 Tailscale。无需开启公网手机通道。"
                : "Install Tailscale and sign in under Phone Access. You can leave public phone access off."
              : setup?.state === "setup"
                ? zh
                  ? "在运行 Vaenyx 的电脑上启用私网地址。同一私网中有访问权限的设备就能打开登录页。不会开放公网。"
                  : "Enable access on the Vaenyx computer. Permitted devices on your private network will reach the sign-in page. Public access stays off."
                : setup?.state === "occupied"
                  ? zh
                    ? "Tailscale 已有其他服务配置，为避免覆盖，请先检查 Serve 的转发目标。"
                    : "A different Serve configuration is present. Check its target before continuing."
                  : zh
                    ? "未能确认私网地址。请检查 Tailscale 是否已登录并允许 HTTPS。"
                    : "Check your Tailscale connection and HTTPS settings."}
          </p>
          {setup?.state === "setup" && setup.local && (
            <button
              type="button"
              className="door-copy"
              onClick={() => void enable()}
            >
              {zh ? "启用私网连接" : "Enable Private Access"}
            </button>
          )}
          <button
            type="button"
            className="door-copy"
            onClick={() => {
              setAddress(undefined);
              setAttempt((n) => n + 1);
            }}
          >
            {zh ? "重新检查" : "Check Again"}
          </button>
        </div>
      )}
    </section>
  );
}
