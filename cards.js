// Womp: every card and how it looks. Shared by the game (index.html, game.js) and the card design page (design.html).
// Three decks share one card list; each card names the decks it is in (eds):
//   classic   94: numbers 0-12 (N copies of N, one 0), Plus 2-10 and Double, Chill, Hat trick, Lifeline x3
//   vengeance 108: numbers 0-13 with Zilch 0, Black cat 7, Clover 13; Minus 2-10 and Halve; Nudge, Switch, Snatch, Toss, Flurry x2
//   mixed     120: the vengeance deck plus the classic Plus cards and Double, and Chill, Hat trick, Lifeline x2
export const EDITIONS = {
  classic: {name: 'Classic', txt: 'Numbers 0 to 12, Plus cards, Chill, Hat trick and Lifeline.'},
  vengeance: {name: 'Vengeance', txt: 'Numbers 0 to 13 with three specials, Minus cards and five take-that actions.'},
  mixed: {name: 'Both mixed', txt: 'The Vengeance deck plus the Classic Plus cards, Double, Chill, Hat trick and Lifeline.'}
};

export const ACTS = {
  nudge: {name: 'Nudge', rule: 'Pick a player. They flip one more card, then they must stop.'},
  switch: {name: 'Switch', rule: "Swap two face-up cards: one of yours for someone else's, or between two other players."},
  snatch: {name: 'Snatch', rule: "Take one face-up card from another player's line into yours."},
  toss: {name: 'Toss', rule: 'Pick a player and one card in their line. It goes to the discard pile.'},
  flurry: {name: 'Flurry', rule: 'Pick a player. They flip four cards, one after another.'},
  chill: {name: 'Chill', rule: 'Pick a player still flipping. They stop now and keep their points.'},
  hattrick: {name: 'Hat trick', rule: 'Pick a player still flipping. They flip three cards, one after another.'},
  lifeline: {name: 'Lifeline', rule: 'Keep it. The next time a repeat would bust you, throw both away and play on. One each.'}
};
export const SPECIAL = {
  zilch: {name: 'Zilch', rule: "Your round scores 0 unless you make a Full Seven, and you can't stop."},
  cat: {name: 'Black cat', rule: 'When it joins your line, every other number and score card there goes. It never busts you.'},
  clover: {name: 'Clover', rule: 'You may hold one other 13 with it. A third 13 busts you.'}
};

export const CARDS = (() => {
  const d = [], C = 'classic', V = 'vengeance', M = 'mixed';
  const add = (c, ...eds) => d.push({...c, eds});
  add({t: 'n', v: 0, sp: 'zilch'}, V, M);
  add({t: 'n', v: 0, sp: ''}, C);
  for (let v = 1; v <= 13; v++) for (let i = 0; i < v; i++) {
    const sp = i ? '' : v === 7 ? 'cat' : v === 13 ? 'clover' : '';
    sp || v === 13 ? add({t: 'n', v, sp}, V, M) : add({t: 'n', v, sp}, C, V, M);
  }
  add({t: 'n', v: 7, sp: ''}, C); // classic has seven plain 7s, vengeance six and the cat
  [2, 4, 6, 8, 10].forEach(x => add({t: 'm', v: -x}, V, M));
  add({t: 'm', v: 'half'}, V, M);
  [2, 4, 6, 8, 10].forEach(x => add({t: 'm', v: x}, C, M));
  add({t: 'm', v: 'x2'}, C, M);
  ['nudge', 'switch', 'snatch', 'toss', 'flurry'].forEach(a => { add({t: 'a', v: a}, V, M); add({t: 'a', v: a}, V, M); });
  ['chill', 'hattrick', 'lifeline'].forEach(a => { add({t: 'a', v: a}, C, M); add({t: 'a', v: a}, C, M); add({t: 'a', v: a}, C); });
  return d.map((c, id) => Object.freeze({id, ...c}));
})();
export const deckOf = ed => CARDS.filter(c => c.eds.includes(ed)).map(c => c.id);

// one hue per number, round the colour wheel; the Clover is green whatever its number says
export const hue = c => c.sp === 'clover' ? 145 : Math.round((18 + c.v * 27.7) % 360);
const MODS = {half: ['½', 'Halve', 'Halve your number total, rounded down.'], x2: ['×2', 'Double', 'Double your number total.']};
const mod = v => MODS[v] || (v < 0 ? ['−' + -v, 'Minus', `Take ${-v} off your score.`] : ['+' + v, 'Plus', `Add ${v} to your score. Not doubled.`]);
export const label = c => c.t === 'n' ? (c.sp ? `${SPECIAL[c.sp].name} ${c.v}` : `${c.v}`) : c.t === 'm' ? (MODS[c.v] ? mod(c.v)[1] : `${mod(c.v)[1]} ${Math.abs(c.v)}`) : ACTS[c.v].name;
export const rule = c => c.t === 'n' ? (c.sp ? SPECIAL[c.sp].rule : `${c.v || 1} in the deck.`) : c.t === 'm' ? mod(c.v)[2] : ACTS[c.v].rule;

const ART = {
  '': '<span class="disc"></span>',
  zilch: '<span class="disc"></span>',
  cat: '<svg class="disc art" viewBox="0 0 100 100" aria-hidden="true"><path d="M16 44 19 6 43 25Q50 23 57 25L81 6 84 44Q92 58 87 72 78 94 50 94 22 94 13 72 8 58 16 44Z" fill="#1d1a2b"/><path d="M24 19 26 34 35 28ZM76 19 74 34 65 28Z" fill="#ff5fa2"/></svg>',
  clover: '<svg class="disc art" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 74Q50 88 62 97" stroke="#23803d" stroke-width="7" fill="none" stroke-linecap="round"/><g fill="#2f9a4a" transform="rotate(45 50 47)"><circle cx="50" cy="26" r="20"/><circle cx="71" cy="47" r="20"/><circle cx="50" cy="68" r="20"/><circle cx="29" cy="47" r="20"/><circle cx="50" cy="47" r="19"/></g></svg>'
};
const ICON = {
  nudge: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  switch: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>',
  snatch: '<path d="M3 12h10M9 8l4 4-4 4"/><rect x="15" y="4" width="6" height="16" rx="2"/>',
  toss: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  flurry: '<rect x="2" y="9" width="8" height="12" rx="1.5"/><path d="M6 6.5h6.5a1.5 1.5 0 0 1 1.5 1.5v10M10 4h6.5A1.5 1.5 0 0 1 18 5.5v10M14 1.5h6.5A1.5 1.5 0 0 1 22 3v10"/>',
  chill: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 3.5l3 2 3-2M9 20.5l3-2 3 2M4 11.5l2.5-1.5-.3-3.4M20 12.5l-2.5 1.5.3 3.4M4 12.5l2.5 1.5-.3 3.4M20 11.5l-2.5-1.5.3-3.4"/>',
  hattrick: '<rect x="1.5" y="7" width="7" height="11" rx="1.5" transform="rotate(-12 5 12.5)"/><rect x="8.5" y="5" width="7" height="11" rx="1.5"/><rect x="15.5" y="7" width="7" height="11" rx="1.5" transform="rotate(12 19 12.5)"/>',
  lifeline: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M18.4 5.6l-3.6 3.6M5.6 18.4l3.6-3.6M18.4 18.4l-3.6-3.6"/>'
};
const CLASSIC_ACT = new Set(['chill', 'hattrick', 'lifeline']);

export function face(c) {
  if (c.t === 'n') {
    const big = `<b class="big${c.v > 9 ? ' w2' : ''}${c.v === 6 || c.v === 9 ? ' u' : ''}">${c.v}</b>`;
    return `<div class="fc num ${c.sp}${c.v === 0 && !c.sp ? ' zero' : ''}" style="--h:${hue(c)}"><i class="ix">${c.v}</i>${ART[c.sp]}${big}<span class="pips">${'<i></i>'.repeat(c.v || 1)}</span>${c.sp ? `<em class="tag">${SPECIAL[c.sp].name}</em>` : ''}</div>`;
  }
  if (c.t === 'm') {
    const [t, name] = mod(c.v);
    return `<div class="fc mod ${typeof c.v === 'number' && c.v > 0 || c.v === 'x2' ? 'plus' : 'minus'}"><i class="ix">${t}</i><span class="disc"></span><b class="big${t.length > 2 ? ' w2' : ''}">${t}</b><em class="tag">${name}</em></div>`;
  }
  return `<div class="fc act${CLASSIC_ACT.has(c.v) ? ' cl' : ''}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[c.v]}</svg><em class="tag">${ACTS[c.v].name}</em></div>`;
}
export const back = '<div class="bk"><span class="wm">Womp</span></div>';
// up: face showing; add or remove the class "up" to flip it
export const card = (c, up = true, cls = '') =>
  `<div class="card ${up ? 'up' : ''} ${cls}" data-id="${c.id}" role="img" aria-label="${label(c)}"><div class="in">${face(c)}${back}</div></div>`;
export const backCard = (cls = '') => `<div class="card ${cls}" role="img" aria-label="Face-down card"><div class="in">${back}</div></div>`;
