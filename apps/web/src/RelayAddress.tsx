import { useEffect, useRef, useState, type ReactNode } from "react";
import { computerNumber } from "../../../packages/relay-client/computer-number.mjs";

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
    setCopy(null);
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
  const number = address && computerNumber(address);
  const [copiedNumber, setCopiedNumber] = useState(false);
  const numberDetails = useRef<HTMLDetailsElement>(null);
  async function copyAddress(asNumber = false) {
    const value = asNumber ? number : address;
    if (!value) return;
    setCopiedNumber(asNumber);
    try {
      await navigator.clipboard.writeText(value);
      setCopy("done");
    } catch {
      if (asNumber && numberDetails.current) {
        numberDetails.current.open = true;
      }
      setCopy("manual");
    }
  }
  return (
    <section className="ai-connect">
      <h3>{zh ? "用电脑号码连接" : "Connect With A Computer Number"}</h3>
      <ol>
        <li>{zh ? "两台电脑用同一个 Tailscale 账号登录，复制下方号码。" : "Sign in to Tailscale on both computers with the same account. Copy the number below."}</li>
        <li>{zh ? "在另一个 App 的 AI 设置里选「我的 Vaenyx」或「连接 Vaenyx」，粘贴号码，点「继续」。" : "In the other app’s AI settings, choose My Vaenyx or Connect Vaenyx. Paste the number and select Continue."}</li>
        <li>{zh ? "核对网站和账号末八位，点「批准并返回 App」。已有连接直接在 App 里选型号。" : "Check the site and last eight account characters. Approve and return to the app. Already connected? Choose models there."}</li>
      </ol>
      {address ? (
        <>
          {number && (
            <>
              <div className="door-address">
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void copyAddress(true)}
                >
                  {copy === "done" && copiedNumber
                    ? zh
                      ? "电脑号码已复制"
                      : "Computer Number Copied"
                    : zh
                      ? "复制电脑号码"
                      : "Copy Computer Number"}
                </button>
              </div>
              <details ref={numberDetails}>
                <summary>{zh ? "显示电脑号码" : "Show Computer Number"}</summary>
                <div className="door-address">
                  <strong
                    style={{
                      overflowWrap: "anywhere",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {number.match(/.{1,4}/g)?.join(" ")}
                  </strong>
                </div>
                <p>
                  {zh
                    ? "号码只代表地址，不是密码。请和地址一样妥善保管。"
                    : "This number encodes your address. Keep it private. Access still requires approval."}
                </p>
              </details>
            </>
          )}
          <details open={!number}>
            <summary>{zh ? "显示地址二维码" : "Show Address QR Code"}</summary>
            {qr(address)}
            <p>
              {zh
                ? "请在支持扫码的 App 中扫此地址。若 App 显示请求码，请用手机相机扫码确认。"
                : "Scan this address inside a compatible app. For a request QR on another screen, use your phone camera."}
            </p>
          </details>
          <details className="ai-address"><summary>{zh ? "使用完整地址" : "Use Full Address"}</summary>
          <div className="door-address">
            <code style={{ overflowWrap: "anywhere" }}>{address}</code>
            <button
              className="door-copy"
              type="button"
              onClick={() => void copyAddress()}
            >
              {copy === "done" && !copiedNumber
                ? zh
                  ? "地址已复制"
                  : "Address Copied"
                : zh
                  ? "复制地址"
                  : "Copy Address"}
            </button>
          </div>
          </details>
          {copy === "manual" && (
            <p role="status">
              {copiedNumber
                ? zh
                  ? "请选中上面的电脑号码，手动复制。"
                  : "Select the computer number above to copy it."
                : zh
                  ? "请选中上面的地址，手动复制。"
                  : "Select the address above to copy it."}
            </p>
          )}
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
              setCopy(null);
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
