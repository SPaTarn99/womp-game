// Room messages for Womp, relayed through a free public MQTT broker over secure WebSockets.
// It works on whatever network each phone has (4G/5G or Wi-Fi): every phone talks out to the broker,
// so carrier NAT doesn't matter, and there is no server of our own and no account.
// Messages are encrypted with a key made from the room code: the broker and anyone else on it see only noise.
// shortcut: public brokers promise nothing; if one is down we move on to the next. Run our own relay if they get flaky.
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const te = new TextEncoder(), td = new TextDecoder();
const str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
// an MQTT 3.1.1 packet: type byte, remaining length (7 bits a byte), body
function packet(type, body) {
  const head = [type];
  let n = body.length;
  do { const d = n % 128; n = Math.floor(n / 128); head.push(n ? d | 128 : d); } while (n);
  const u = new Uint8Array(head.length + body.length);
  u.set(head); u.set(body, head.length);
  return u;
}

// split received bytes into whole MQTT packets ({type, flags, body}); rest is the start of a packet still arriving
export function frames(buf) {
  const out = [];
  for (;;) {
    let len = 0, mul = 1, i = 1;
    for (;; i++) { if (i >= buf.length) return {out, rest: buf}; len += (buf[i] & 127) * mul; mul *= 128; if (!(buf[i] & 128)) break; }
    const end = i + 1 + len;
    if (buf.length < end) return {out, rest: buf};
    out.push({type: buf[0] >> 4, flags: buf[0] & 15, body: buf.subarray(i + 1, end)});
    buf = buf.subarray(end);
  }
}

// the room code makes both the topic and the key; PBKDF2 makes guessing codes from the topic slow
async function keys(code) {
  const base = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', salt: te.encode('womp-room-v1'), iterations: 100000, hash: 'SHA-256'}, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {key, topic: 'womp-game/' + [...bits.slice(32)].map(b => b.toString(16).padStart(2, '0')).join('')};
}

// on.msg(obj) for each message from another phone; on.status('connecting' | 'online' | 'offline')
export async function openRoom(code, on) {
  const {key, topic} = await keys(code);
  const cid = 'womp-' + Math.random().toString(36).slice(2, 12);
  let ws = null, ready = false, bi = 0, fails = 0, timer = 0, ping = 0, last = 0, closed = false, buf = new Uint8Array(0);
  let tx = Promise.resolve(), rx = Promise.resolve();
  const queue = [];

  function connect() {
    clearTimeout(timer); clearInterval(ping);
    if (closed) return;
    const w = ws = new WebSocket(BROKERS[bi], 'mqtt');
    w.binaryType = 'arraybuffer';
    ready = false; buf = new Uint8Array(0); last = Date.now();
    on.status('connecting');
    // clean session, keep-alive 30 s
    w.onopen = () => w.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str(cid)]));
    w.onmessage = e => { if (ws === w) { last = Date.now(); read(new Uint8Array(e.data)); } };
    w.onclose = w.onerror = () => {
      if (ws !== w) return;
      ws = null; clearInterval(ping);
      // a broker we never got into: try the next one
      if (!ready) { bi = (bi + 1) % BROKERS.length; fails++; } else fails = 0;
      ready = false;
      on.status('offline');
      if (!closed) timer = setTimeout(connect, Math.min(8000, 400 * 2 ** Math.min(fails, 5)));
    };
    // mobile networks drop idle sockets without a word: ping, and give up on a socket that has gone quiet
    ping = setInterval(() => {
      if (Date.now() - last > 40000) { w.close(); w.onclose(); return; }
      if (w.readyState === 1) w.send(new Uint8Array([0xc0, 0]));
    }, 15000);
  }

  function read(chunk) {
    const b = new Uint8Array(buf.length + chunk.length);
    b.set(buf); b.set(chunk, buf.length);
    const {out, rest} = frames(b);
    buf = rest;
    for (const {type, flags, body} of out) {
      if (type === 2) {
        if (body[1] !== 0) { ws.close(); return; }
        ws.send(packet(0x82, [0, 1, ...str(topic), 0])); // subscribe, QoS 0
      } else if (type === 9) {
        ready = true; fails = 0;
        on.status('online');
        while (queue.length) publish(queue.shift());
      } else if (type === 3) {
        const tl = (body[0] << 8) | body[1], skip = 2 + tl + ((flags >> 1) & 3 ? 2 : 0);
        const data = body.slice(skip);
        // decrypt in arrival order; anything that isn't ours fails the check and is dropped
        rx = rx.then(() => crypto.subtle.decrypt({name: 'AES-GCM', iv: data.slice(0, 12)}, key, data.slice(12)))
          .then(p => on.msg(JSON.parse(td.decode(p))), () => {});
      }
    }
  }

  function publish(u) {
    if (!ready || !ws || ws.readyState !== 1) { if (queue.length < 20) queue.push(u); return; }
    ws.send(packet(0x30, [...str(topic), ...u]));
  }

  const wake = () => { if (!closed && (!ws || Date.now() - last > 20000)) { if (ws) { const w = ws; ws = null; w.close(); } connect(); } };
  globalThis.document?.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  globalThis.addEventListener?.('online', wake);
  connect();

  return {
    send(obj) {
      tx = tx.then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const c = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, te.encode(JSON.stringify(obj))));
        const u = new Uint8Array(12 + c.length);
        u.set(iv); u.set(c, 12);
        publish(u);
      });
    },
    // the host may be on another broker: move on to the next one
    next() { bi = (bi + 1) % BROKERS.length; if (ws) { const w = ws; ws = null; w.close(); } connect(); },
    close() {
      closed = true; clearTimeout(timer); clearInterval(ping);
      if (ws && ws.readyState === 1) ws.send(new Uint8Array([0xe0, 0]));
      ws?.close(); ws = null;
    }
  };
}
