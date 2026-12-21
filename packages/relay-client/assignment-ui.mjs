// Render inside the calling app. No business rules or labels enter the test prompt.
export function renderAssignments({
  box,
  relay,
  state,
  t,
  render,
  button,
  active,
  expanded,
  expand,
}) {
  const doc = box.ownerDocument;
  function el(parent, tag, text) {
    const n = doc.createElement(tag);
    if (text) n.textContent = text;
    parent.append(n);
    return n;
  }
  const style = (node, css) => Object.assign(node.style, css);
  const action = (parent, name, fn) => {
    const b = button(name, fn);
    parent.append(b);
    style(b, {
      minHeight: "44px",
      paddingInline: "12px",
      cursor: "pointer",
      maxWidth: "100%",
    });
    return b;
  };
  const kind = {
    text_analysis: t("文字", "text"),
    structured_output: t("结构化输出", "structured output"),
    vision_analysis: t("图片", "image"),
    document_analysis: t("PDF", "PDF"),
    web_search: t("联网搜索", "web search"),
  };
  const [main, ...jobs] = state.jobs;
  const name = (row) => row.label || t("这个 App 的默认模型", "App Default");
  const model = (row) => row.model || t("未配置", "Not configured");
  const follow = (row) =>
    row.id === "default"
      ? t("跟随 Vaenyx", "Follow Vaenyx")
      : t("跟随 App 默认", "Follow App Default");
  function line(parent) {
    const group = el(parent, "div");
    style(group, {
      display: "flex",
      alignItems: "center",
      flexWrap: "wrap",
      gap: "8px",
      marginBlock: "6px",
    });
    return group;
  }
  const editor = el(box, "div");
  let open = null;
  async function edit(row, target) {
    const models = await relay.models();
    if (!active()) return;
    editor.replaceChildren();
    target.append(editor);
    if (open) open.setAttribute("aria-expanded", "false");
    open = target.querySelector("button[aria-expanded]");
    open.setAttribute("aria-expanded", "true");
    const form = line(editor);
    const select = el(form, "select");
    style(select, {
      maxWidth: "100%",
      minHeight: "44px",
      flex: "1 1 145px",
      minWidth: "0",
    });
    select.setAttribute("aria-label", name(row));
    const prompt = el(select, "option", t("选择模型", "Choose Model"));
    prompt.value = "";
    prompt.disabled = true;
    prompt.selected = true;
    for (const [i, item] of models.entries()) {
      const caption = [
        item.label || item.model,
        item.selectable ? "" : item.reason || t("不可用", "Unavailable"),
      ]
        .filter(Boolean)
        .join(" · ");
      const option = el(select, "option", caption);
      option.value = String(i);
      option.disabled = !item.selectable;
      if (
        item.selectable &&
        item.model === row.model &&
        item.engine === row.engine
      )
        option.selected = true;
    }
    const hint = el(editor, "small");
    const result = el(editor, "div");
    result.setAttribute("role", "status");
    const actions = line(editor);
    const test = action(form, t("测试", "Test"), async () => {
      const choice = models[Number(select.value)];
      if (!select.value || !choice?.selectable) return;
      result.textContent = "";
      actions.replaceChildren();
      let proof;
      try {
        proof = await relay.test(choice, row.id);
      } catch (error) {
        if (active()) await render();
        throw error;
      }
      if (!active() || !target.contains(editor)) return;
      result.textContent = t("测试通过", "Test passed") + " · " + proof.model;
      if (
        row.follows &&
        proof.model === row.model &&
        (!row.effort || proof.effort === row.effort)
      )
        action(actions, t("保持跟随", "Keep Following"), render);
      action(
        actions,
        row.id === "default"
          ? t("设为 App 默认", "Set App Default")
          : t("用于此项", "Assign To This Task"),
        async () => {
          await proof.apply();
          expand(row.id !== "default" || expanded);
          await render();
        },
      );
    });
    function changed() {
      actions.replaceChildren();
      result.textContent = "";
      test.disabled = !select.value;
      const source = select.value ? models[Number(select.value)] : null;
      hint.textContent =
        kind[row.capability] +
        " · " +
        (source?.notice ||
          state.notice ||
          t(
            "消耗订阅额度。留存与训练政策未核实，内容可能用于训练，请查阅供应商说明。",
            "Uses subscription allowance. Retention and training unverified. Check provider terms.",
          ));
    }
    select.onchange = changed;
    changed();
    action(editor, t("取消", "Cancel"), () => {
      editor.remove();
      open.setAttribute("aria-expanded", "false");
      open.focus();
    });
    select.focus();
  }
  function rowFor(parent, row) {
    const block = el(parent, "div");
    style(block, {
      borderTop: "1px solid color-mix(in srgb, currentColor 16%, transparent)",
      paddingBlock: "8px",
      overflowWrap: "anywhere",
    });
    el(block, "strong", name(row));
    const group = line(block);
    const desc = el(
      group,
      "span",
      (row.follows ? follow(row) + " · " : "") + model(row),
    );
    style(desc, { flex: "1 1 155px", minWidth: "0" });
    const toggle = action(group, t("更换", "Change"), () => edit(row, block));
    toggle.setAttribute("aria-label", t("更换", "Change") + " · " + name(row));
    toggle.setAttribute("aria-expanded", "false");
    if (!row.follows)
      action(group, follow(row), async () => {
        await relay.choose(null, row.id);
        await render();
      });
    if (row.model) {
      const testCurrent = action(group, t("测试", "Test"), async () => {
        try {
          await relay.test(row, row.id);
        } finally {
          if (active()) await render();
        }
      });
      testCurrent.setAttribute(
        "aria-label",
        t("测试", "Test") + " · " + name(row),
      );
    }
    if (row.lastTest)
      el(
        block,
        "small",
        (row.lastTest.ok
          ? t("上次通过", "Last passed")
          : t("上次失败", "Last failed") + " · " + row.lastTest.reason) +
          " · " +
          kind[row.capability] +
          (Number.isFinite(Date.parse(row.lastTest.testedAt))
            ? " · " + new Date(row.lastTest.testedAt).toLocaleString()
            : ""),
      );
    else if (row.source === "app" && row.capability !== "text_analysis")
      el(block, "small", t("请先测试此功能", "Test this task first"));
  }
  el(box, "h3", t("1 · 分配 AI", "1 · Assign AI"));
  el(
    box,
    "small",
    t(
      "测试会消耗自己的订阅额度。内容可能留存或用于训练，请查阅供应商政策。",
      "Tests use your subscription. Check provider policies on retention and training.",
    ),
  );
  rowFor(box, main);
  if (jobs.length) {
    const details = el(box, "details");
    details.open =
      expanded ||
      jobs.some(
        (row) =>
          !row.follows ||
          (row.source === "app" &&
            row.capability !== "text_analysis" &&
            !row.lastTest?.ok),
      );
    details.ontoggle = () => expand(details.open);
    const summary = el(
      details,
      "summary",
      t("按功能选模型", "Choose Models By Task") + " (" + jobs.length + ")",
    );
    style(summary, { cursor: "pointer", lineHeight: "44px" });
    for (const row of jobs) rowFor(details, row);
  }
  el(box, "h3", t("2 · 连接 AI", "2 · Connect AI"));
  el(box, "p", t("已连接", "Connected") + " · " + (state.profile || "Vaenyx"));
  el(
    box,
    "p",
    state.notice ||
      t(
        "使用已授权订阅，消耗订阅额度。",
        "Uses your approved subscription allowance.",
      ),
  );
}
