// Room logic shared by the Cloudflare Durable Object and the local test server.
// The relay is deliberately dumb: it passes messages between ONE teacher and many pupils,
// remembers the latest roster/state/question so late joiners can catch up, and stores nothing else.
// The teacher's Primary Hub is the only authority (it marks answers and keeps all scores locally).

const CACHE = ['roster', 'state', 'q'];
const STUDENT_TYPES = new Set(['join', 'ans', 'play', 'tap', 'leave', 'ping', 'claim']);
const MAX_STUDENTS = 120;
const MAX_BYTES = 16000; // pupils' messages
const MAX_TEACHER_BYTES = 900000; // teacher's picture frames (Cloudflare's limit is 1 MiB)

function send(ws, obj) { try { ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); } catch (e) { /* socket gone */ } }
const teachers = (room) => room.sockets().filter((w) => room.getAtt(w).role === 'teacher');
const students = (room) => room.sockets().filter((w) => room.getAtt(w).role === 'student');

export async function onConnect(room, ws, role, key) {
  if (role === 'teacher') {
    const stored = await room.get('tkey');
    if (stored && stored !== key) { send(ws, { t: 'err', code: 'badkey', msg: 'This class code belongs to another teacher session.' }); ws.close(4403, 'badkey'); return; }
    if (!stored) { if (!key || String(key).length < 12) { send(ws, { t: 'err', code: 'weakkey', msg: 'Teacher key too short.' }); ws.close(4400, 'weakkey'); return; } await room.put('tkey', String(key)); }
    teachers(room).forEach((w) => { if (w !== ws) { send(w, { t: 'err', code: 'replaced', msg: 'Another window took over this class.' }); try { w.close(4000, 'replaced'); } catch (e) {} } });
    room.setAtt(ws, { role: 'teacher' });
    send(ws, { t: 'hello', role: 'teacher', online: [...new Set(students(room).map((w) => room.getAtt(w).pid).filter(Boolean))] });
    students(room).forEach((w) => send(w, { t: 'teacher', online: true }));
    await room.touch();
    return;
  }
  const stored = await room.get('tkey');
  if (!stored) { send(ws, { t: 'err', code: 'noroom', msg: 'No class found with that code. Check the code on the board.' }); ws.close(4404, 'noroom'); return; }
  if (students(room).length >= MAX_STUDENTS) { send(ws, { t: 'err', code: 'full', msg: 'This class is full.' }); ws.close(4429, 'full'); return; }
  room.setAtt(ws, { role: 'student', pid: null, dev: '', n: 0, ts: 0 });
  send(ws, { t: 'hello', role: 'student', teacher: teachers(room).length > 0 });
  await replay(room, ws);
}

// Send the cached roster/state/question in the order the teacher sent them,
// so a stale question can never sit on top of a newer "wait" screen.
async function replay(room, ws) {
  const items = [];
  for (const k of CACHE) { const c = await room.get('c:' + k); if (c && c.msg) items.push(c); }
  items.sort((a, b) => a.at - b.at);
  for (const c of items) {
    const m = Object.assign({}, c.msg);
    if (m.t === 'q') {
      if (c.closed) m.closed = true;
      if (typeof m.secs === 'number' && m.secs > 0) {
        m.secs = Math.round(m.secs - (Date.now() - c.at) / 1000);
        m.late = true;
        if (m.secs <= 0) { m.secs = 0; m.closed = true; }
      }
    }
    send(ws, m);
  }
}

export async function onMessage(room, ws, text) {
  if (typeof text !== 'string' || text.length > MAX_TEACHER_BYTES) return;
  const att = room.getAtt(ws);
  if (att.role === 'student' && text.length > MAX_BYTES) return; // check before parsing
  let msg; try { msg = JSON.parse(text); } catch (e) { return; }
  if (!msg || typeof msg.t !== 'string') return;

  if (att.role === 'teacher') {
    const to = msg.to; delete msg.to;
    if (msg.t === 'bye') { for (const k of CACHE) await room.del('c:' + k); students(room).forEach((w) => send(w, msg)); return; }
    if (msg.t === 'clear') { for (const k of CACHE) await room.del('c:' + k); return; }
    if (CACHE.includes(msg.t) && (!to || to === 'all')) await room.put('c:' + msg.t, { msg, at: Date.now() });
    // Remember that the current question has closed, so reconnecting pupils don't get a "live" old question.
    if (msg.t === 'closeq') { const c = await room.get('c:q'); if (c && c.msg && c.msg.id === msg.id && !c.closed) { c.closed = true; await room.put('c:q', c); } }
    const out = JSON.stringify(msg); // serialise once, not once per iPad
    const all = !to || to === 'all';
    for (const w of students(room)) if (all || room.getAtt(w).pid === to) send(w, out);
    await room.touch();
    return;
  }

  if (att.role !== 'student' || !STUDENT_TYPES.has(msg.t)) return;
  const now = Date.now();
  if (now - (att.ts || 0) > 1000) { att.ts = now; att.n = 0; }
  if (++att.n > 30) { room.setAtt(ws, att); return; }

  if (msg.t === 'join') {
    const pid = String(msg.pid || '').slice(0, 40);
    if (!pid) { room.setAtt(ws, att); return; }
    const dev = String(msg.dev || '').slice(0, 30);
    // One iPad per emoji. The same iPad reconnecting replaces its old (dead) connection;
    // a different iPad is told the emoji is taken and is NOT attached to it, so it can't
    // receive that pupil's messages or answer as them.
    const holders = students(room).filter((w) => w !== ws && room.getAtt(w).pid === pid);
    const other = holders.find((w) => room.getAtt(w).dev !== dev);
    if (other) { room.setAtt(ws, att); send(ws, { t: 'no', to: pid, why: 'taken' }); return; }
    holders.forEach((w) => { const a = room.getAtt(w); a.pid = null; room.setAtt(w, a); send(w, { t: 'err', code: 'moved', msg: 'You joined on another tab or window.' }); try { w.close(4001, 'moved'); } catch (e) {} });
    att.pid = pid; att.dev = dev; room.setAtt(ws, att);
    teachers(room).forEach((w) => send(w, { t: 'join', pid, dev }));
    await replay(room, ws);
    return;
  }
  room.setAtt(ws, att);
  if (!att.pid) return;
  const clean = { t: msg.t, from: att.pid };
  if (msg.t === 'ans') { clean.id = msg.id; clean.choice = String(msg.choice == null ? '' : msg.choice).slice(0, 400); }
  else if (msg.t === 'tap') { clean.i = msg.i | 0; clean.n = msg.n | 0; if (msg.x != null) { clean.x = msg.x | 0; clean.y = msg.y | 0; } }
  const out = JSON.stringify(clean);
  teachers(room).forEach((w) => send(w, out));
}

export async function onClose(room, ws) {
  const att = room.getAtt(ws);
  if (att.role === 'student' && att.pid) {
    const still = students(room).some((w) => w !== ws && room.getAtt(w).pid === att.pid);
    if (!still) teachers(room).forEach((w) => send(w, { t: 'leave', pid: att.pid }));
  } else if (att.role === 'teacher') {
    const another = teachers(room).some((w) => w !== ws);
    if (!another) students(room).forEach((w) => send(w, { t: 'teacher', online: false }));
  }
}
