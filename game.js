// Womp: rules engine and computer players. No DOM here, so check.mjs plays whole games in Node.
// S is plain JSON. playGame(S, io) runs it: io.ask(S, q) gets a person's answer (a promise), io.show(S, ev) animates an event
// (may return a promise), io.save(S) stores a snapshot. Snapshots are taken only at clean points (round start, before a
// hit-or-stop), so a reloaded game resumes from there; the deck order is saved, so the same cards come.
import {CARDS, deckOf} from './cards.js';

export const WIN = 200, BONUS = 15;
const C = id => CARDS[id];

function rand(S) { // mulberry32, state kept in S so a saved game shuffles the same way
  let t = S.rs = (S.rs + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(S, a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(S) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// players: [{name, bot: null | 'easy' | 'normal'}]; ed: 'classic' | 'vengeance' | 'mixed' (cards.js EDITIONS)
export function newGame(players, seed = Date.now(), ed = 'vengeance') {
  const S = {ed, rs: seed | 0, pl: players.map(p => ({name: p.name, bot: p.bot || null, score: 0, line: [], st: 'in', last: 0})),
    deck: [], disc: [], limbo: [], dealer: 0, turn: 0, di: 0, round: 1, phase: 'deal', seven: null, over: null, hist: []};
  S.deck = shuffle(S, deckOf(ed));
  S.total = S.deck.length;
  S.dealer = Math.floor(rand(S) * players.length);
  return S;
}

// ---- reading the table
export const nums = line => line.map(C).filter(c => c.t === 'n');
export const distinct = line => new Set(nums(line).map(c => c.v)).size;
export const hasZilch = P => P.line.some(i => C(i).sp === 'zilch');
export const hasLifeline = P => P.line.some(i => C(i).v === 'lifeline');
export function busts(line, c) {
  if (c.t !== 'n' || c.sp === 'cat') return false;
  const ns = nums(line), same = ns.filter(x => x.v === c.v).length;
  if (!same) return false;
  // the Clover lets one other 13 in
  return !(c.v === 13 && same === 1 && (c.sp === 'clover' || ns.some(x => x.sp === 'clover')));
}
// numbers, then Double, then Halve, then Plus and Minus cards (not below 0), then +15 for a Full Seven;
// Zilch makes it 0 unless Full Seven
export function lineScore(line, seven) {
  let s = nums(line).reduce((a, c) => a + c.v, 0);
  const mods = line.map(C).filter(c => c.t === 'm');
  if (mods.some(c => c.v === 'x2')) s *= 2;
  if (mods.some(c => c.v === 'half')) s = Math.floor(s / 2);
  s = Math.max(0, s + mods.reduce((a, c) => a + (typeof c.v === 'number' ? c.v : 0), 0));
  if (seven) return s + BONUS;
  return line.some(i => C(i).sp === 'zilch') ? 0 : s;
}
export const roundScore = (S, i) => S.pl[i].st === 'bust' ? 0 : lineScore(S.pl[i].line, S.seven === i);
export const alive = S => S.pl.map((P, i) => i).filter(i => S.pl[i].st !== 'bust');
const flipping = S => S.pl.map((P, i) => i).filter(i => S.pl[i].st === 'in');
const owner = (S, id) => S.pl.findIndex(P => P.line.includes(id));
const done = S => S.phase === 'end' || S.phase === 'over';

// ---- what a person or a computer player is asked
// {k:'hit', p, opts:['hit','stop']} · {k:'give', p, id, opts:[player]} for Minus, Halve, Nudge, Flurry, Chill, Hat trick, a spare Lifeline
// {k:'card', p, id, step, opts:[card id]} for Snatch, Toss and both picks of Switch
async function ask(S, io, q) {
  for (;;) {
    let a;
    if (S.pl[q.p].bot) { await io.show(S, {k: 'think', p: q.p, q}); a = bot(S, q); } else a = await io.ask(S, q);
    if (q.opts.includes(a)) return a;
  }
}

function draw(S, io) {
  if (!S.deck.length && S.disc.length) {
    S.deck = shuffle(S, S.disc);
    S.disc = [];
    io.show(S, {k: 'reshuffle'});
  }
  return S.deck.length ? S.deck.pop() : null;
}

// a card joins player p's line (drawn, snatched or switched): the Black cat clears the line, a repeat busts unless a
// Lifeline takes it, seven numbers end the round
async function receive(S, io, p, id) {
  const P = S.pl[p], c = C(id);
  if (c.sp === 'cat') {
    const gone = P.line.filter(i => C(i).t !== 'a'); // a Lifeline stays
    S.disc.push(...gone);
    P.line = [...P.line.filter(i => C(i).t === 'a'), id];
    return io.show(S, {k: 'cat', p, id, gone});
  }
  if (busts(P.line, c) && hasLifeline(P)) {
    const l = P.line.find(i => C(i).v === 'lifeline');
    P.line.splice(P.line.indexOf(l), 1);
    S.disc.push(l, id);
    return io.show(S, {k: 'saved', p, id, l});
  }
  const bust = busts(P.line, c);
  P.line.push(id);
  if (bust) { P.st = 'bust'; return io.show(S, {k: 'bust', p, id}); }
  if (c.t === 'n' && distinct(P.line) >= 7 && S.seven == null) { S.seven = p; S.phase = 'end'; return io.show(S, {k: 'seven', p}); }
}

// player p flips the top card; inside a Flurry or Hat trick, score and action cards wait in held until the flips are done
// (a Lifeline is kept at once, so it can save a bust in the same run)
async function flip(S, io, p, held) {
  const id = draw(S, io);
  if (id == null) { S.phase = 'end'; return; } // every card is on the table: rare, the round just ends
  S.limbo.push(id); // in the air until it lands
  await io.show(S, {k: 'flip', p, id});
  const c = C(id);
  if (c.t === 'n') { unlimbo(S, id); return receive(S, io, p, id); }
  if (held && c.v !== 'lifeline') held.push(id); else await resolve(S, io, p, id);
}
const unlimbo = (S, id) => S.limbo.splice(S.limbo.indexOf(id), 1);
const toDisc = (S, id) => { unlimbo(S, id); S.disc.push(id); };

// p uses a score card or an action they flipped. Plus and Double stay with p; Minus and Halve p may give to anyone still
// in the round. Vengeance actions reach anyone still in the round, Classic ones (Chill, Hat trick) only players still flipping.
async function resolve(S, io, p, id) {
  const c = C(id);
  if (done(S) || S.pl[p].st === 'bust') return toDisc(S, id);
  if (c.t === 'm') {
    const keep = c.v === 'x2' || c.v > 0;
    const t = keep ? p : await ask(S, io, {k: 'give', p, id, opts: alive(S)});
    unlimbo(S, id);
    S.pl[t].line.push(id);
    return io.show(S, {k: 'give', p, t, id});
  }
  const cardsOf = ps => ps.flatMap(i => S.pl[i].line.filter(x => C(x).t !== 'a')); // a Lifeline can't be taken
  if (c.v === 'lifeline') {
    if (!hasLifeline(S.pl[p])) { unlimbo(S, id); S.pl[p].line.push(id); return io.show(S, {k: 'give', p, t: p, id}); }
    const opts = flipping(S).filter(i => i !== p && !hasLifeline(S.pl[i]));
    if (!opts.length) { toDisc(S, id); return io.show(S, {k: 'fizzle', p, id}); }
    const t = await ask(S, io, {k: 'give', p, id, opts});
    unlimbo(S, id);
    S.pl[t].line.push(id);
    return io.show(S, {k: 'give', p, t, id});
  }
  if (c.v === 'nudge' || c.v === 'flurry' || c.v === 'chill' || c.v === 'hattrick') {
    const opts = c.v === 'chill' || c.v === 'hattrick' ? flipping(S) : alive(S);
    if (!opts.length) { toDisc(S, id); return io.show(S, {k: 'fizzle', p, id}); }
    const t = await ask(S, io, {k: 'give', p, id, opts});
    toDisc(S, id);
    await io.show(S, {k: 'act', p, t, id});
    if (c.v === 'chill') { S.pl[t].st = 'stop'; return io.show(S, {k: 'stop', p: t, chilled: true}); }
    if (c.v === 'nudge') {
      await flip(S, io, t);
      if (S.pl[t].st === 'in') { S.pl[t].st = 'stop'; await io.show(S, {k: 'stop', p: t, nudged: true}); }
      return;
    }
    const held = [];
    for (let n = 0, k = c.v === 'flurry' ? 4 : 3; n < k && !done(S) && S.pl[t].st !== 'bust'; n++) await flip(S, io, t, held);
    for (const h of held) await resolve(S, io, t, h); // resolve() throws them away if t busted or the round ended
    return;
  }
  if (c.v === 'snatch') {
    const opts = cardsOf(alive(S).filter(i => i !== p));
    toDisc(S, id);
    if (!opts.length) return io.show(S, {k: 'fizzle', p, id});
    const x = await ask(S, io, {k: 'card', p, id, opts}), from = owner(S, x);
    S.pl[from].line.splice(S.pl[from].line.indexOf(x), 1);
    S.limbo.push(x);
    await io.show(S, {k: 'snatch', p, from, id: x});
    unlimbo(S, x);
    return receive(S, io, p, x);
  }
  if (c.v === 'toss') {
    const opts = cardsOf(alive(S));
    toDisc(S, id);
    if (!opts.length) return io.show(S, {k: 'fizzle', p, id});
    const x = await ask(S, io, {k: 'card', p, id, opts}), from = owner(S, x);
    S.pl[from].line.splice(S.pl[from].line.indexOf(x), 1);
    S.disc.push(x);
    return io.show(S, {k: 'toss', p, from, id: x});
  }
  // switch: two cards from two different players still in the round
  const holders = alive(S).filter(i => cardsOf([i]).length);
  toDisc(S, id);
  if (holders.length < 2) return io.show(S, {k: 'fizzle', p, id});
  const a = await ask(S, io, {k: 'card', p, id, step: 1, opts: cardsOf(holders)}), pa = owner(S, a);
  const b = await ask(S, io, {k: 'card', p, id, step: 2, first: a, opts: cardsOf(holders.filter(i => i !== pa))}), pb = owner(S, b);
  S.pl[pa].line.splice(S.pl[pa].line.indexOf(a), 1);
  S.pl[pb].line.splice(S.pl[pb].line.indexOf(b), 1);
  S.limbo.push(a, b);
  await io.show(S, {k: 'switch', p, a, b, pa, pb});
  unlimbo(S, b);
  await receive(S, io, pa, b);
  unlimbo(S, a);
  await receive(S, io, pb, a);
}

export async function playGame(S, io) {
  while (!S.over) {
    const n = S.pl.length;
    if (S.phase === 'deal') {
      if (S.di === 0) { io.save(S); await io.show(S, {k: 'round', r: S.round, dealer: S.dealer}); }
      for (; S.di < n && !done(S); S.di++) {
        const p = (S.dealer + 1 + S.di) % n;
        if (S.pl[p].st === 'in') await flip(S, io, p);
      }
      if (!done(S)) { S.phase = 'play'; S.turn = (S.dealer + 1) % n; }
    }
    while (S.phase === 'play') {
      let p = S.turn, k = 0;
      while (S.pl[p].st !== 'in' && k++ < n) p = (p + 1) % n;
      if (S.pl[p].st !== 'in') { S.phase = 'end'; break; }
      S.turn = p;
      io.save(S);
      const a = await ask(S, io, {k: 'hit', p, opts: hasZilch(S.pl[p]) ? ['hit'] : ['hit', 'stop']});
      if (a === 'stop') { S.pl[p].st = 'stop'; await io.show(S, {k: 'stop', p}); } else await flip(S, io, p);
      S.turn = (p + 1) % n;
    }
    if (S.phase === 'end') await endRound(S, io);
  }
  io.save(S);
}

async function endRound(S, io) {
  const rs = S.pl.map((P, i) => roundScore(S, i));
  S.pl.forEach((P, i) => { P.score += rs[i]; P.last = rs[i]; });
  S.hist.push(rs);
  await io.show(S, {k: 'end', rs, seven: S.seven});
  S.pl.forEach(P => { S.disc.push(...P.line); P.line = []; P.st = 'in'; });
  S.disc.push(...S.limbo.splice(0));
  const top = Math.max(...S.pl.map(P => P.score)), win = S.pl.map((P, i) => i).filter(i => S.pl[i].score === top);
  if (top >= WIN && win.length === 1) { // a tie at the top plays another round
    S.over = {win};
    S.phase = 'over';
    return io.show(S, {k: 'over', win: S.over.win});
  }
  S.seven = null;
  S.round++;
  S.dealer = (S.dealer + 1) % S.pl.length;
  S.di = 0;
  S.phase = 'deal';
}

// ---- computer players
// odds that p's next flip busts them, from the cards not yet seen (the draw pile)
export function bustOdds(S, p) {
  const line = S.pl[p].line;
  if (!S.deck.length) return 0;
  return S.deck.filter(id => busts(line, C(id))).length / S.deck.length;
}
function bot(S, q) {
  const me = q.p, P = S.pl[me], lvl = P.bot;
  const others = q.opts.filter(i => i !== me);
  // the rival most worth hurting: highest score plus what is in front of them
  const lead = list => list.slice().sort((a, b) => (S.pl[b].score + roundScore(S, b)) - (S.pl[a].score + roundScore(S, a)))[0];
  if (q.k === 'hit') {
    if (q.opts.length === 1) return 'hit';
    const now = roundScore(S, me), odds = bustOdds(S, me) * (hasLifeline(P) ? 0.3 : 1);
    if (P.score + now >= WIN && now > 0) return 'stop';
    if (lvl === 'easy') return now < 18 ? 'hit' : 'stop';
    return odds < (now < 15 ? 0.45 : now < 30 ? 0.3 : 0.2) ? 'hit' : 'stop';
  }
  const c = C(q.id);
  if (q.k === 'give') {
    if (c.t === 'm') return others.length ? lead(others) : me; // Minus and Halve go to the leader
    if (c.v === 'lifeline') return others.sort((a, b) => S.pl[a].score - S.pl[b].score)[0]; // a spare one helps the last player
    if (c.v === 'chill') { // bank a good line of your own, else freeze the rival with the weakest line
      if (q.opts.includes(me) && roundScore(S, me) >= 25) return me;
      return others.length ? others.sort((a, b) => roundScore(S, a) - roundScore(S, b) || S.pl[b].score - S.pl[a].score)[0] : me;
    }
    const flipping = others.filter(i => S.pl[i].st === 'in' || c.v === 'flurry');
    if (c.v === 'nudge') {
      // stop yourself on a good line, else push a leader who has stopped into one more risky flip
      if (S.pl[me].st === 'in' && roundScore(S, me) >= 20) return me;
      const stopped = others.filter(i => S.pl[i].st === 'stop');
      return stopped.length ? lead(stopped) : others.length ? lead(others) : me;
    }
    return flipping.length ? flipping.sort((a, b) => bustOdds(S, b) - bustOdds(S, a))[0] : me; // Flurry, Hat trick: whoever is likeliest to bust
  }
  // card picks
  const val = id => { const x = C(id); return x.t === 'n' ? x.v : x.v === 'half' ? -20 : x.v; };
  const mine = id => P.line.includes(id);
  if (c.v === 'snatch') {
    const safe = q.opts.filter(id => C(id).t === 'n' && !busts(P.line, C(id)) && C(id).sp !== 'zilch' && C(id).sp !== 'cat');
    return safe.length ? safe.sort((a, b) => val(b) - val(a))[0] : q.opts.sort((a, b) => val(b) - val(a))[0];
  }
  if (c.v === 'toss') {
    const bad = q.opts.filter(id => mine(id) && (C(id).t === 'm' || C(id).sp === 'zilch'));
    if (bad.length) return bad[0];
    const theirs = q.opts.filter(id => !mine(id));
    return (theirs.length ? theirs : q.opts).sort((a, b) => val(b) - val(a))[0];
  }
  // switch: give away my worst card for a rival's best one that doesn't bust me
  if (q.step === 1) {
    const my = q.opts.filter(mine).sort((a, b) => val(a) - val(b));
    return lvl !== 'easy' && my.length ? my[0] : q.opts[0];
  }
  const rest = P.line.filter(id => id !== q.first);
  const good = q.opts.filter(id => !busts(rest, C(id)));
  return (good.length ? good : q.opts).sort((a, b) => val(b) - val(a))[0];
}
