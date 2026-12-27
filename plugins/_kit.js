// Loaded before every plugin. Gives it one object to work with: `vespereel`.
(() => {
  let port, n = 0; const waiting = new Map(), hears = new Map(); let hello; const ready = new Promise((r) => { hello = r; });
  const paint = (t) => { for (const [k, v] of Object.entries(t)) document.documentElement.style.setProperty(`--${k}`, v); };
  addEventListener('message', (e) => {
    if (port || !e.data?.hello || !e.ports[0]) return; port = e.ports[0]; paint(e.data.theme);
    port.onmessage = ({ data: d }) => { if (d.re) { const w = waiting.get(d.re); waiting.delete(d.re); d.error ? w.bad(new Error(d.error)) : w.ok(d.value); } else { if (d.on === 'theme') paint(d.data); (hears.get(d.on) ?? []).forEach((f) => f(d.data)); } }; hello(e.data.state);
    new ResizeObserver(() => call('height', document.body.scrollHeight)).observe(document.body);
  });
  const call = async (name, ...args) => { await ready; return new Promise((ok, bad) => { waiting.set(++n, { ok, bad }); port.postMessage({ n, call: name, args }); }); };
  const api = { ready, on: (name, fn) => { hears.set(name, [...(hears.get(name) ?? []), fn]); },
    /** el('button', {onclick}, 'Text') */
    el: (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e ? (e[k] = v) : e.setAttribute(k, v); e.append(...kids.flat().filter((x) => x != null)); return e; },
    clock: (t) => { const s = Math.floor(t), p = (x) => String(x).padStart(2, '0'), H = Math.floor(s / 3600); return `${H ? `${H}:${p(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${p(s % 60)}`; } };
  for (const k of ['state', 'say', 'play', 'pause', 'seek', 'speed', 'loop', 'lines', 'load', 'save', 'export']) api[k] = (...a) => call(k, ...a);
  window.vespereel = Object.freeze(api);
})();
