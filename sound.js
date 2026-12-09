// Womp sounds. Card flip, slide and the Full Seven cheer are files (sounds/CREDITS.txt).
// Womp womp is made here: two falling notes of a muted trombone, the "w" being the mute opening (a low-pass sweep).
const AC = window.AudioContext || window.webkitAudioContext;
let ac = null;
const buf = {};
export const snd = {on: true};

// iOS starts audio only inside a tap
export function unlock() {
  if (!AC) return;
  if (!ac) {
    ac = new AC();
    ['flip', 'win', 'slide'].forEach(k => fetch(`sounds/${k}.mp3`).then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).then(x => { buf[k] = x; }).catch(() => {}));
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
}
['pointerdown', 'touchend', 'keydown'].forEach(t => addEventListener(t, unlock));

export function play(k, ms = 0, v = 1) {
  if (!snd.on || !ac || !buf[k]) return;
  const s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = buf[k];
  g.gain.value = v;
  s.connect(g).connect(ac.destination);
  s.start(ac.currentTime + ms / 1000);
}

function horn(t, f0, f1, dur, out) {
  const lp = ac.createBiquadFilter(), g = ac.createGain(), vib = ac.createOscillator(), vg = ac.createGain();
  lp.type = 'lowpass';
  lp.Q.value = 5;
  lp.frequency.setValueAtTime(280, t);
  lp.frequency.exponentialRampToValueAtTime(1500, t + 0.09);
  lp.frequency.exponentialRampToValueAtTime(360, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
  g.gain.setValueAtTime(0.5, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  vib.frequency.value = 6;
  vg.gain.setValueAtTime(0, t);
  vg.gain.linearRampToValueAtTime(f0 * 0.03, t + dur);
  vib.connect(vg);
  [['sawtooth', 0], ['square', -10]].forEach(([type, det]) => {
    const o = ac.createOscillator();
    o.type = type;
    o.detune.value = det;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    vg.connect(o.frequency);
    o.connect(lp);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
  lp.connect(g).connect(out);
  vib.start(t);
  vib.stop(t + dur + 0.05);
}
export function womp(ms = 0) {
  if (!snd.on || !ac) return;
  const t = ac.currentTime + ms / 1000 + 0.02, out = ac.createGain();
  out.gain.value = 0.5;
  out.connect(ac.destination);
  horn(t, 196, 188, 0.34, out);
  horn(t + 0.42, 165, 131, 0.95, out);
}
