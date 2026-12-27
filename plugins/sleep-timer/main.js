const { el, on, say, pause, clock } = vespereel;
let until = 0, atEnd = false; const out = el('p'); const row = el('div', { className: 'row' }); document.body.append(out, row);
const set = (min) => { until = min ? Date.now() + min * 60000 : 0; atEnd = false; draw(); };
const choices = [[15, '15 min'], [30, '30 min'], [60, '1 hour']].map(([m, l]) => el('button', { type: 'button', onclick: () => { set(m); say(`Pausing in ${l}`); } }, l));
const end = el('button', { type: 'button', onclick: () => { until = 0; atEnd = !atEnd; draw(); } }, 'At the end'); const off = el('button', { type: 'button', onclick: () => set(0) }, 'Turn off'); row.append(...choices, end, off);
function draw() { const left = (until - Date.now()) / 1000; out.textContent = atEnd ? 'Pausing at the end of this one.' : until ? `Pausing in ${clock(Math.max(0, left))}` : 'Choose when to pause.'; end.setAttribute('aria-pressed', atEnd); off.hidden = !until && !atEnd; }
setInterval(() => { if (until && Date.now() >= until) { set(0); pause(); say('Good night. Paused by the sleep timer.'); } if (until) draw(); }, 1000);
let stopping = false; on('time', async (t) => { if (!atEnd || stopping) return; const s = await vespereel.state(); if (s.duration && s.duration - t < 1.2) { stopping = true; atEnd = false; draw(); await pause(); say('Paused by the sleep timer.'); stopping = false; } }); draw();
