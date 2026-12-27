# Writing a plugin

A plugin is a folder in `plugins/` with two files. `plugins/sleep-timer` is a good one to copy.

`plugin.json`

```json
{ "id": "my-plugin", "name": "My plugin", "version": "1.0.0", "author": "You",
  "description": "One sentence about what it does.", "can": ["read", "control"] }
```

`main.js` fills the page it runs in, and talks to the player through `vespereel`:

```js
const { el, on, seek, state } = vespereel;
document.body.append(el('button', { type: 'button', onclick: () => seek(0) }, 'Start again'));
on('open', (now) => console.log(now.title));
```

| `can` | Allows |
| --- | --- |
| `read` | `state()`, and the events `time`, `state`, `open`, `ended` |
| `control` | `play()`, `pause()`, `seek(s)`, `speed(x)`, `loop({a, b})`, `say(text)` |
| `text` | `lines()`, and the events `line` and `lines` |

Always available: `load()`, `save(data)`, `export(name, text)`, `clock(seconds)`, `el(tag, props, ...children)`.

Plugins run in a locked frame. They have no internet, no files and no access to the app or to each other. Styles come from `_kit.css`, so a plugin follows the theme by itself.

Run `npm run catalog` after a change. It writes the checksums the app checks before it installs anything.
