/* global document, Node */
/* VAEF App Foundation 1.0.0: native layout templates, no service implementation. */
const views = {
  shell: `<div data-vaef-view="shell">
    <header class="vf-header">
      <button type="button" class="vf-button vf-button-icon vf-menu" data-vf-action="menu" aria-label="Menu">≡</button>
      <div class="vf-brand"><span class="vf-logo" data-vf-text="initial" aria-hidden="true"></span><div class="vf-brand-copy"><div class="vf-app-name" data-vf-text="appName"></div><button type="button" class="vf-version" data-vf-action="version" aria-label="What's New"><span data-vf-text="version"></span></button></div></div>
      <div class="vf-header-actions"><span class="vf-context" data-vf-text="context"></span><button type="button" class="vf-button" data-vf-action="account" aria-label="Account">Account</button><button type="button" class="vf-button" data-vf-action="sign-out" aria-label="Sign Out">↪ <span class="vf-signout-label">Sign Out</span></button></div>
    </header>
    <div class="vf-layout"><aside class="vf-sidebar"><nav class="vf-navigation" aria-label="Business Navigation" data-vf-slot="navigation"></nav><nav class="vf-navigation vf-sidebar-bottom" aria-label="Workspace Settings" data-vf-slot="secondary-navigation"></nav></aside><main class="vf-main" data-vf-slot="content"></main></div>
  </div>`,
  login: `<section data-vaef-view="login" class="vf-panel vf-signin" aria-label="Product Sign In">
    <h1>Sign In</h1><p class="vf-hint" data-vf-text="appName"></p>
    <div class="vf-providers"><button type="button" class="vf-button vf-login-primary" data-vf-action="microsoft">Continue With Microsoft</button><button type="button" class="vf-button vf-login-primary" data-vf-action="google">Continue With Google</button></div>
    <div class="vf-divider">Or</div>
    <form data-vf-action="send-code"><label class="vf-field" for="email"><span class="vf-label">Email</span><input class="vf-input" type="email" id="email" name="email" autocomplete="email" required></label><button type="submit" class="vf-button vf-button-primary vf-login-primary">Send Code</button></form>
    <div class="vf-status" role="status" aria-live="polite" data-vf-slot="status"></div><div class="vf-language" data-vf-slot="language"></div>
  </section>`,
  'email-code': `<section data-vaef-view="email-code" class="vf-panel vf-signin" aria-label="Email Verification">
    <h1>Check Your Email</h1><p class="vf-hint" data-vf-text="email"></p>
    <form data-vf-action="verify-code"><label class="vf-field" for="code"><span class="vf-label">Sign-In Code</span><input class="vf-input" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required></label><button type="submit" class="vf-button vf-button-primary vf-login-primary">Verify And Sign In</button></form>
    <div class="vf-code-actions"><button type="button" class="vf-button" data-vf-action="resend-code">Resend Code</button><button type="button" class="vf-button" data-vf-action="change-email">Change Email</button></div>
    <div class="vf-status" role="status" aria-live="polite" data-vf-slot="status"></div><div class="vf-language" data-vf-slot="language"></div>
  </section>`,
  'manage-dialog': `<dialog data-vaef-view="manage-dialog" aria-labelledby="dialog-title">
    <div class="vf-dialog-heading"><h2 id="dialog-title" data-vf-text="title"></h2><button type="button" class="vf-button vf-button-quiet vf-button-icon" data-vf-action="close" aria-label="Close">×</button></div>
    <form class="vf-dialog-body" data-vf-action="save"><div data-vf-slot="fields"></div><div class="vf-footer"><div class="vf-footer-start" data-vf-slot="footer-start"></div><div class="vf-footer-end"><button type="button" class="vf-button" data-vf-action="cancel">Cancel</button><button type="submit" class="vf-button vf-button-primary">Save Changes</button></div></div><div class="vf-status" role="status" aria-live="polite" data-vf-slot="status"></div></form>
  </dialog>`,
  'ai-settings': `<section data-vaef-view="ai-settings" class="vf-settings" aria-label="AI Settings">
    <div class="vf-page-heading"><h1>AI Settings</h1></div>
    <section class="vf-panel" aria-labelledby="assign-title"><h2 id="assign-title">1 · Assign AI</h2><label class="vf-field" for="main-model"><span class="vf-label">Main · Main Model</span><select class="vf-input" id="main-model" name="main-model" data-vf-slot="main-options"></select></label><div data-vf-slot="work-assignments"></div><div class="vf-footer"><div class="vf-footer-end"><button type="button" class="vf-button" data-vf-action="cancel-ai">Cancel</button><button type="button" class="vf-button vf-button-primary" data-vf-action="save-ai">Save Changes</button></div></div><div class="vf-status" role="status" aria-live="polite" data-vf-slot="assignment-status"></div></section>
    <section class="vf-panel" aria-labelledby="connect-title"><h2 id="connect-title">2 · Connect AI</h2><section class="vf-source-group" data-ai-source="vaenyx"><h3>1 · Vaenyx</h3><div data-vf-slot="vaenyx"></div></section><section class="vf-source-group" data-ai-source="api"><h3>2 · API</h3><div data-vf-slot="api"></div></section><section class="vf-source-group" data-ai-source="local"><h3>3 · Local Models</h3><div data-vf-slot="local"></div></section></section>
  </section>`
};

export function createView(kind, instanceId, values = {}) {
  if (!Object.hasOwn(views, kind)) throw new TypeError(`Unknown foundation view: ${kind}`);
  if (typeof instanceId !== 'string' || !/^[a-z][a-z0-9-]*$/i.test(instanceId)) throw new TypeError('A unique letter-led instance ID is required');
  if (document.getElementById(instanceId)) throw new Error(`Foundation instance already mounted: ${instanceId}`);
  const template = document.createElement('template');
  template.innerHTML = views[kind];
  const root = template.content.firstElementChild;
  root.id = instanceId;
  const ids = new Map();
  for (const element of root.querySelectorAll('[id]')) {
    ids.set(element.id, `${instanceId}-${element.id}`);
    element.id = ids.get(element.id);
  }
  for (const element of root.querySelectorAll('[for],[aria-labelledby],[aria-describedby],[aria-controls]')) {
    for (const attr of ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls']) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, element.getAttribute(attr).split(/\s+/).map(id => ids.get(id) || id).join(' '));
    }
  }
  for (const element of root.querySelectorAll('[data-vf-text]')) {
    const key = element.dataset.vfText;
    const value = key === 'initial' ? String(values.appName || '').slice(0, 1) : values[key];
    element.textContent = value == null ? '' : String(value);
  }
  if (kind === 'shell' && values.navigation === false) {
    root.dataset.navigation = 'none';
    root.querySelector('.vf-sidebar').hidden = true;
    root.querySelector('[data-vf-action="menu"]').hidden = true;
  }
  if (kind === 'shell' && values.accountControls === false) root.querySelector('.vf-header-actions').hidden = true;
  return root;
}

export function setSlot(root, name, content) {
  const slots = [...root.querySelectorAll('[data-vf-slot]')].filter(el => el.dataset.vfSlot === name && el.closest('[data-vaef-view]') === root);
  if (slots.length !== 1) throw new Error(`Expected one slot: ${name}`);
  const nodes = Array.isArray(content) ? content : [content];
  if (nodes.some(node => !(node instanceof Node))) throw new TypeError('Slots require native DOM nodes, not HTML strings');
  slots[0].replaceChildren(...nodes);
  return slots[0];
}

export function onAction(root, name, callback) {
  if (typeof callback !== 'function') throw new TypeError('An action callback is required');
  const handler = event => {
    const control = event.target.closest('[data-vf-action]');
    if (!control || !root.contains(control) || control.closest('[data-vaef-view]') !== root || control.dataset.vfAction !== name) return;
    if (event.type === 'click' && control.tagName === 'FORM') return;
    event.preventDefault();
    callback(event, root);
  };
  root.addEventListener('click', handler);
  root.addEventListener('submit', handler);
  return () => { root.removeEventListener('click', handler); root.removeEventListener('submit', handler); };
}
