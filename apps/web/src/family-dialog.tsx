import { useEffect, useRef, type ReactNode } from "react";

export function FamilyDialog({
  title,
  close,
  zh,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  zh: boolean;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="family-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" disabled={busy} onClick={close}>
          {busy ? (zh ? "保存中…" : "Saving…") : zh ? "关闭" : "Close"}
        </button>
      </header>
      {children}
    </dialog>
  );
}
