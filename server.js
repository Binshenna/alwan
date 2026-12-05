// ألوان — لعبة ورق أونلاين مع شات (بدون أي مكتبات خارجية)
// التشغيل:  node server.js     ثم افتح  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');

// ───────────── خادم الملفات ─────────────
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac', '.opus': 'audio/ogg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ───────────── WebSocket مبسّط ─────────────
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const conn = { socket, alive: true, send: (obj) => sendFrame(socket, JSON.stringify(obj)) };
  let buf = Buffer.alloc(0);
  let fragments = [];
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 64 * 1024) return socket.destroy();
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let payload = buf.slice(off + (masked ? 4 : 0), need);
      if (masked) { const m = buf.slice(off, off + 4); payload = Buffer.from(payload.map((b, i) => b ^ m[i % 4])); }
      buf = buf.slice(need);
      if (op === 0x8) { socket.end(); return; }
      if (op === 0x9) { sendFrame(socket, payload, 0xA); continue; }
      if (op === 0xA) { conn.alive = true; continue; }
      if (op === 0x1 || op === 0x0) {
        fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8'); fragments = [];
          try { onMessage(conn, JSON.parse(text)); } catch (e) { /* رسالة غير صالحة */ }
        }
      }
    }
  });
  socket.on('close', () => onClose(conn));
  socket.on('error', () => {});
});

function sendFrame(socket, data, op = 0x1) {
  if (socket.destroyed) return;
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let header;
  if (payload.length < 126) header = Buffer.from([0x80 | op, payload.length]);
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | op; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x80 | op; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
  socket.write(Buffer.concat([header, payload]));
}

// ───────────── منطق اللعبة ─────────────
const COLORS = ['red', 'yellow', 'green', 'blue'];
const LIMITS = [200, 400];
const TURN_MS = Number(process.env.TURN_MS) || 25000;          // وقت كل دور
const OFFLINE_TURN_MS = 10000;  // وقت اللاعب الغير متصل
const BOT_NAMES = ['سالم 🤖', 'نورة 🤖', 'فهد 🤖', 'ريم 🤖', 'ماجد 🤖', 'هيا 🤖'];
const rooms = new Map(); // code -> room

function newDeck() {
  const d = []; let id = 0;
  for (const c of COLORS) {
    d.push({ id: id++, color: c, value: '0' });
    for (let n = 1; n <= 9; n++) for (let k = 0; k < 2; k++) d.push({ id: id++, color: c, value: String(n) });
    for (const v of ['skip', 'reverse', 'draw2']) for (let k = 0; k < 2; k++) d.push({ id: id++, color: c, value: v });
  }
  for (let k = 0; k < 4; k++) {
    d.push({ id: id++, color: 'wild', value: 'wild' });
    d.push({ id: id++, color: 'wild', value: 'wild4' });
    d.push({ id: id++, color: 'white', value: 'white' }); // البيضاء: تنزل أي وقت وتلغي +2 و +4
  }
  return shuffle(d);
}
function cardPoints(c) {
  if (c.value === 'white') return 50;
  if (c.value === 'wild' || c.value === 'wild4') return 40;
  if (c.value === 'skip' || c.value === 'reverse' || c.value === 'draw2') return 20;
  return Number(c.value);
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function rnd(a, b) { return a + Math.floor(Math.random() * (b - a)); }
function makeCode() { let c; do { c = String(crypto.randomInt(1000, 10000)); } while (rooms.has(c)); return c; }
function cleanName(n) { return String(n || '').trim().slice(0, 16) || 'لاعب'; }

function drawCards(room, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (room.deck.length === 0) {
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
      if (room.deck.length === 0) break;
    }
    out.push(room.deck.pop());
  }
  return out;
}

function canPlay(room, card) {
  // تكديس: على +2 تنزل +2 (أي لون) أو +4 — وعلى +4 تنزل +4 بس — والبيضاء تلغي الكل
  if (room.pendingDraw) {
    if (card.value === 'white' || card.value === 'wild4') return true;
    if (card.value === 'draw2') return room.pendingType === 'draw2';
    return false;
  }
  if (card.value === 'white') return true;
  const top = room.discard[room.discard.length - 1];
  if (card.color === 'wild') return true;
  return card.color === room.color || card.value === top.value;
}

const cur = (room) => room.order[room.turn];
function nextIndex(room, steps = 1) {
  const n = room.order.length;
  return ((room.turn + room.dir * steps) % n + n) % n;
}
function advance(room, steps = 1) {
  const prev = cur(room);
  if (prev) prev.calledUno = false;
  room.turn = nextIndex(room, steps);
  room.drawnId = null;
  room.turnSince = Date.now();
  room.botAt = Date.now() + rnd(900, 1900);
}
function event(room, e) { room.seq = (room.seq || 0) + 1; e.seq = room.seq; room.lastEvent = e; }

function startMatch(room) {
  for (const p of room.players) { p.score = 0; p.out = false; }
  room.matchOn = true; room.champion = null; room.round = 0;
  sys(room, '🏁 بدأت مباراة جديدة إلى ' + room.limit + ' نقطة — اللي يوصل ' + room.limit + ' يطلع برع');
  startRound(room);
}

function startRound(room) {
  room.order = room.players.filter(p => !p.out);
  room.deck = newDeck();
  room.discard = [];
  room.dir = 1;
  room.winner = null; room.roundResult = null;
  room.drawnId = null; room.pendingDraw = 0; room.pendingType = null; room.unoTarget = null;
  room.round++;
  for (const p of room.players) { p.hand = []; p.calledUno = false; }
  for (const p of room.order) p.hand = drawCards(room, 7);
  let first;
  do { first = room.deck.pop(); if (isNaN(first.value)) room.deck.unshift(first); } while (isNaN(first.value));
  room.discard.push(first);
  room.color = first.color;
  room.turn = crypto.randomInt(room.order.length);
  room.started = true;
  room.turnSince = Date.now();
  room.botAt = Date.now() + 2500;
  event(room, { type: 'deal' });
  sys(room, '🎴 الجولة ' + room.round + ' بدأت! أول دور: ' + cur(room).name);
}

function endRound(room, winner) {
  room.started = false;
  room.winner = winner ? winner.name : null;
  room.pendingDraw = 0; room.drawnId = null; room.unoTarget = null;
  if (winner) sys(room, '🏆 ' + winner.name + ' خلّص أوراقه وفاز بالجولة!');
  const result = [];
  for (const p of room.order) {
    if (!room.players.includes(p)) continue;
    const pts = p === winner ? 0 : p.hand.reduce((s, c) => s + cardPoints(c), 0);
    p.score += pts;
    const out = p.score >= room.limit;
    if (out) { p.out = true; sys(room, '❌ ' + p.name + ' وصل ' + p.score + ' نقطة وطلع برع'); }
    result.push({ name: p.name, points: pts, total: p.score, out });
  }
  result.sort((a, b) => a.total - b.total);
  room.roundResult = result;
  const alive = room.players.filter(p => !p.out);
  if (alive.length <= 1) {
    room.matchOn = false;
    room.champion = alive[0] ? alive[0].name : null;
    if (alive[0]) { alive[0].wins = (alive[0].wins || 0) + 1; sys(room, '👑 ' + alive[0].name + ' بطل المباراة!'); }
  }
  event(room, { type: 'end', by: winner && winner.id });
}

// أي لاعب ثاني يتحرك = خلصت فرصة «مسكتك» على اللي قبله
function closeUnoWindow(room, actor) {
  if (room.unoTarget && room.unoTarget !== actor.id) room.unoTarget = null;
}

function playCard(room, p, cardId, chosenColor) {
  if (cur(room) !== p) return 'مو دورك';
  const idx = p.hand.findIndex(c => c.id === cardId);
  if (idx < 0) return 'الورقة غير موجودة';
  const card = p.hand[idx];
  if (room.drawnId !== null && card.id !== room.drawnId) return 'تقدر تلعب الورقة اللي سحبتها بس، أو تمرر';
  if (!canPlay(room, card)) return 'ما تقدر تلعب هذي الورقة';
  if (card.color === 'wild' && !COLORS.includes(chosenColor)) return 'اختر لون';
  closeUnoWindow(room, p);
  p.hand.splice(idx, 1);
  room.discard.push(card);
  event(room, { type: 'play', by: p.id, card });

  if (card.value === 'white') {
    if (room.pendingDraw) sys(room, '🛡️ ' + p.name + ' لعب الورقة البيضاء وألغى سحب ' + room.pendingDraw);
    room.pendingDraw = 0; room.pendingType = null;
  } else {
    room.color = card.color === 'wild' ? chosenColor : card.color;
  }

  if (p.hand.length === 0) { endRound(room, p); return null; }
  if (p.hand.length === 1) {
    if (p.calledUno) sys(room, '📣 ' + p.name + ': ورقة وحدة!');
    else { room.unoTarget = p.id; room.unoSince = Date.now(); room.botCatchAt = Date.now() + rnd(1800, 4500); }
  }

  const n = room.order.length;
  switch (card.value) {
    case 'skip': advance(room, 2); break;
    case 'reverse': room.dir *= -1; advance(room, n === 2 ? 2 : 1); break;
    case 'draw2': case 'wild4': {
      const stacked = room.pendingDraw > 0;
      room.pendingDraw += card.value === 'draw2' ? 2 : 4;
      room.pendingType = card.value;
      if (stacked) sys(room, '🔥 ' + p.name + ' كدّس! اللي بعده عليه سحب ' + room.pendingDraw);
      advance(room, 1); break;
    }
    default: advance(room, 1);
  }
  return null;
}

function takePenalty(room, p) {
  const n = room.pendingDraw;
  p.hand.push(...drawCards(room, n));
  room.pendingDraw = 0; room.pendingType = null;
  event(room, { type: 'draw', by: p.id, n });
  sys(room, p.name + ' سحب ' + (n === 2 ? 'ورقتين' : n + ' أوراق'));
  advance(room, 1);
}

function drawTurn(room, p) {
  if (cur(room) !== p) return 'مو دورك';
  closeUnoWindow(room, p);
  if (room.pendingDraw) { takePenalty(room, p); return null; }
  if (room.drawnId !== null) return 'سحبت قبل، العب أو مرر';
  const [card] = drawCards(room, 1);
  if (!card) { advance(room); return null; }
  p.hand.push(card);
  event(room, { type: 'draw', by: p.id, n: 1 });
  if (canPlay(room, card)) { room.drawnId = card.id; room.botAt = Date.now() + rnd(700, 1300); }
  else advance(room);
  return null;
}

function passTurn(room, p) {
  if (cur(room) !== p) return 'مو دورك';
  if (room.drawnId === null) return 'لازم تسحب أول';
  advance(room);
  return null;
}

// «ورقة وحدة!»
function callUno(room, p) {
  if (!room.started) return null;
  if (room.unoTarget === p.id) {
    room.unoTarget = null;
    sys(room, '📣 ' + p.name + ': ورقة وحدة!');
    event(room, { type: 'uno', by: p.id });
    return null;
  }
  if (cur(room) === p && p.hand.length === 2) { p.calledUno = true; event(room, { type: 'uno', by: p.id }); return null; }
  return null;
}
// «مسكتك!»
function catchUno(room, p) {
  if (!room.started || !room.unoTarget || room.unoTarget === p.id) return null;
  const t = room.players.find(x => x.id === room.unoTarget);
  room.unoTarget = null;
  if (!t || t.hand.length !== 1) return null;
  t.hand.push(...drawCards(room, 2));
  event(room, { type: 'catch', by: p.id, target: t.id });
  sys(room, '🫵 ' + p.name + ' مسك ' + t.name + ' ما قال «ورقة وحدة!» — يسحب ورقتين');
  return null;
}

// ───────────── لاعب الكمبيوتر ─────────────
function botChooseColor(hand) {
  const cnt = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of hand) if (cnt[c.color] !== undefined) cnt[c.color] += 1 + cardPoints(c) / 20;
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : COLORS[rnd(0, 4)];
}
function botMove(room, p) {
  if (room.pendingDraw) {
    // البوت يكدّس أول (+2 ثم +4)، وإذا ما عنده يلعب البيضاء، وإلا يسحب
    const stack = p.hand.find(c => c.value === 'draw2' && canPlay(room, c)) || p.hand.find(c => c.value === 'wild4');
    if (stack) {
      if (p.hand.length === 2 && Math.random() < 0.85) p.calledUno = true;
      return playCard(room, p, stack.id, stack.value === 'wild4' ? botChooseColor(p.hand.filter(c => c !== stack)) : undefined);
    }
    const w = p.hand.find(c => c.value === 'white');
    if (w) return playCard(room, p, w.id);
    return takePenalty(room, p);
  }
  let options = p.hand.filter(c => (room.drawnId === null || c.id === room.drawnId) && canPlay(room, c));
  if (!options.length) {
    if (room.drawnId === null) return drawTurn(room, p);
    return passTurn(room, p);
  }
  const next = room.order[nextIndex(room)];
  const threat = next && next.hand.length <= 2;
  const rank = (c) => {
    if (c.value === 'white') return p.hand.length <= 2 ? 50 : -100;   // يحتفظ فيها للدفاع
    if (c.value === 'wild4') return threat ? 90 : -40;
    if (c.value === 'wild') return threat ? 20 : -30;
    if (['draw2', 'skip', 'reverse'].includes(c.value)) return threat ? 80 : 25;
    return cardPoints(c) + (c.color === room.color ? 2 : 0);          // يتخلص من الأرقام الكبيرة
  };
  options.sort((a, b) => rank(b) - rank(a));
  const card = options[0];
  if (p.hand.length === 2 && Math.random() < 0.85) p.calledUno = true;
  const rest = p.hand.filter(c => c !== card);
  return playCard(room, p, card.id, card.color === 'wild' ? botChooseColor(rest) : undefined);
}

function addBot(room) {
  const used = new Set(room.players.map(p => p.name));
  const name = BOT_NAMES.find(n => !used.has(n)) || ('كمبيوتر ' + room.players.length);
  room.players.push({ id: crypto.randomUUID().slice(0, 8), token: null, name, bot: true, conn: null, hand: [], score: 0, out: false });
  sys(room, '🤖 ' + name + ' دخل الغرفة');
}

// ───────────── البث ─────────────
function publicState(room, me) {
  const top = room.discard ? room.discard[room.discard.length - 1] : null;
  const turnP = room.started ? cur(room) : null;
  const limitMs = turnP && !turnP.bot && !turnP.conn ? OFFLINE_TURN_MS : TURN_MS;
  return {
    t: 'state',
    code: room.code, you: me.id,
    host: room.players[0] && room.players[0].id,
    limit: room.limit, matchOn: room.matchOn, round: room.round || 0,
    started: room.started, winner: room.winner, champion: room.champion, roundResult: room.roundResult,
    players: room.players.map(p => ({
      id: p.id, name: p.name, count: p.hand ? p.hand.length : 0, online: p.bot || !!p.conn, bot: !!p.bot,
      turn: p === turnP, wins: p.wins || 0, score: p.score || 0, out: !!p.out,
    })),
    order: room.started ? room.order.map(p => p.id) : [],
    hand: me.hand || [],
    top, color: room.color, dir: room.dir,
    deckCount: room.deck ? room.deck.length : 0,
    drawnId: room.drawnId, pendingDraw: room.pendingDraw || 0, pendingType: room.pendingType || null,
    myTurn: room.started && turnP === me,
    timeLeft: turnP ? Math.max(0, limitMs - (Date.now() - room.turnSince)) : 0, turnMs: limitMs,
    unoTarget: room.unoTarget || null, calledUno: !!me.calledUno,
    ev: room.lastEvent || null,
  };
}
function broadcast(room) { for (const p of room.players) if (p.conn) p.conn.send(publicState(room, p)); }
function sys(room, text) { pushChat(room, { sys: true, text }); }
function pushChat(room, msg) {
  msg.t = 'chat'; msg.time = Date.now();
  room.chat.push(msg); if (room.chat.length > 100) room.chat.shift();
  for (const p of room.players) if (p.conn) p.conn.send(msg);
}

// ───────────── الرسائل ─────────────
function onMessage(conn, m) {
  if (m.t === 'create' || m.t === 'join') {
    let room;
    if (m.t === 'create') {
      room = { code: makeCode(), players: [], chat: [], started: false, matchOn: false, limit: 200, order: [] };
      rooms.set(room.code, room);
      room._bots = Math.min(5, Math.max(0, Number(m.bots) || 0));
    } else {
      room = rooms.get(String(m.code || '').trim());
      if (!room) return conn.send({ t: 'error', msg: 'الغرفة غير موجودة' });
    }
    let p = m.token && room.players.find(x => x.token === m.token);
    if (p) {
      if (p.conn && p.conn !== conn) p.conn.socket.end();
      p.conn = conn;
    } else {
      if (room.matchOn) return conn.send({ t: 'error', msg: 'المباراة شغالة، انتظر المباراة الجاية' });
      if (room.players.length >= 6) return conn.send({ t: 'error', msg: 'الغرفة ممتلية (6 لاعبين)' });
      p = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name: cleanName(m.name), conn, hand: [], score: 0, out: false };
      // اللاعب الحقيقي يكون دايم قبل البوتات عشان المضيف يكون إنسان
      const firstBot = room.players.findIndex(x => x.bot);
      if (firstBot === 0) room.players.unshift(p); else room.players.push(p);
      sys(room, '👋 ' + p.name + ' دخل الغرفة');
    }
    if (room._bots) { for (let i = 0; i < room._bots; i++) addBot(room); room._bots = 0; }
    conn.room = room; conn.player = p;
    conn.send({ t: 'joined', code: room.code, token: p.token });
    conn.send({ t: 'history', chat: room.chat });
    return broadcast(room);
  }

  const room = conn.room, p = conn.player;
  if (!room || !p) return;
  let err = null;
  const isHost = room.players[0] === p;
  switch (m.t) {
    case 'limit':
      if (!isHost) err = 'المضيف بس يغيّر النقاط';
      else if (room.matchOn) err = 'ما تقدر تغيّر وسط المباراة';
      else if (LIMITS.includes(m.limit)) room.limit = m.limit;
      break;
    case 'addBot':
      if (!isHost) err = 'المضيف بس يضيف كمبيوتر';
      else if (room.matchOn) err = 'ما تقدر وسط المباراة';
      else if (room.players.length >= 6) err = 'الغرفة ممتلية';
      else addBot(room);
      break;
    case 'kick': {
      const t = room.players.find(x => x.id === m.id);
      if (!isHost) err = 'المضيف بس';
      else if (room.matchOn) err = 'ما تقدر وسط المباراة';
      else if (t && t !== p) {
        if (t.conn) t.conn.send({ t: 'kicked' });
        return removePlayer(room, t, true);
      }
      break;
    }
    case 'start':
      if (!isHost) err = 'المضيف بس يقدر يبدأ';
      else if (room.players.length < 2) err = 'تحتاج لاعبين على الأقل (أو ضيف كمبيوتر)';
      else if (room.started || room.matchOn) err = 'المباراة شغالة';
      else startMatch(room);
      break;
    case 'next':
      if (!isHost) err = 'المضيف بس يبدأ الجولة';
      else if (!room.matchOn || room.started) err = 'ما في جولة جاية';
      else startRound(room);
      break;
    case 'play': if (!room.started) return; err = playCard(room, p, m.id, m.color); break;
    case 'draw': if (!room.started) return; err = drawTurn(room, p); break;
    case 'pass': if (!room.started) return; err = passTurn(room, p); break;
    case 'uno': callUno(room, p); break;
    case 'catch': catchUno(room, p); break;
    case 'chat': {
      const text = String(m.text || '').trim().slice(0, 200);
      if (text) pushChat(room, { from: p.name, id: p.id, text });
      return;
    }
    case 'leave': return removePlayer(room, p, true);
    default: return;
  }
  if (err) conn.send({ t: 'error', msg: err });
  broadcast(room);
}

function removePlayer(room, p, announce) {
  const i = room.players.indexOf(p);
  if (i < 0) return;
  room.players.splice(i, 1);
  if (p.conn) { p.conn.room = null; p.conn.player = null; }
  if (announce) sys(room, '🚪 ' + p.name + ' طلع من الغرفة');
  // ما يبقى إلا بوتات؟ نقفل الغرفة
  if (!room.players.some(x => !x.bot)) { rooms.delete(room.code); return; }
  // المضيف لازم يكون إنسان
  const h = room.players.findIndex(x => !x.bot);
  if (h > 0) room.players.unshift(room.players.splice(h, 1)[0]);
  const oi = room.order.indexOf(p);
  if (room.started && oi >= 0) {
    const wasTurn = oi === room.turn;
    room.order.splice(oi, 1);
    if (room.order.length < 2) {
      endRound(room, room.order[0]);
    } else {
      if (oi < room.turn) room.turn--;
      room.turn = room.turn % room.order.length;
      if (wasTurn) { room.drawnId = null; room.pendingDraw = 0; room.pendingType = null; room.turnSince = Date.now(); room.botAt = Date.now() + 1200; }
    }
  } else if (room.matchOn && room.players.filter(x => !x.out).length <= 1) {
    room.matchOn = false;
    const last = room.players.find(x => !x.out);
    room.champion = last ? last.name : null;
    if (last) sys(room, '👑 ' + last.name + ' بطل المباراة!');
  }
  broadcast(room);
}

function onClose(conn) {
  const room = conn.room, p = conn.player;
  if (!room || !p || p.conn !== conn) return;
  p.conn = null; p.leftAt = Date.now();
  broadcast(room);
}

// ───────────── المؤقت + البوتات ─────────────
function timeoutTurn(room, c) {
  sys(room, '⏰ خلص وقت ' + c.name);
  if (room.pendingDraw) return takePenalty(room, c);
  if (room.drawnId === null) { c.hand.push(...drawCards(room, 1)); event(room, { type: 'draw', by: c.id, n: 1 }); }
  advance(room);
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const p of [...room.players]) if (!p.bot && !p.conn && now - p.leftAt > 5 * 60 * 1000) removePlayer(room, p, true);
    if (!rooms.has(room.code) || !room.started) continue;
    let changed = false;
    const c = cur(room);
    if (c && c.bot) {
      if (now >= room.botAt) { if (typeof botMove(room, c) === 'string') timeoutTurn(room, c); changed = true; }
    } else if (c) {
      const limit = c.conn ? TURN_MS : OFFLINE_TURN_MS;
      if (now - room.turnSince > limit) { timeoutTurn(room, c); changed = true; }
    }
    // بوت يمسك لاعب نسى يقول «ورقة وحدة!»
    if (room.started && room.unoTarget && now >= room.botCatchAt) {
      const catcher = room.order.find(x => x.bot && x.id !== room.unoTarget);
      if (catcher && Math.random() < 0.6) { catchUno(room, catcher); changed = true; }
      room.botCatchAt = Infinity;
    }
    if (changed) broadcast(room);
  }
}, 250);

// نبض عشان الاتصال ما ينقطع ورا البروكسي
setInterval(() => {
  for (const room of rooms.values()) for (const p of room.players) if (p.conn) sendFrame(p.conn.socket, Buffer.alloc(0), 0x9);
}, 25000);

server.listen(PORT, () => console.log('🎴 ألوان شغالة على http://localhost:' + PORT));
