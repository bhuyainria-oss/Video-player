// The page's side of the bridge. Errors are rebuilt here because Electron drops their codes on the way across.
window.vr = { on: bridge.on, pathOf: bridge.pathOf, platform: bridge.platform, call: async (name, ...args) => { const r = await bridge.ask(name, args); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.value; } };
