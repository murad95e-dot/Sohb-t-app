
require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const nodemailer = require('nodemailer');
const { Server } = require('socket.io');

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, 'config.json');
const DB_PATH = path.join(ROOT, 'data', 'db.json');
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'public', 'uploads'), { recursive: true });

function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch (e) { return {}; }
}
function writeConfig(c) { fs.writeFileSync(CONFIG_PATH, JSON.stringify(c, null, 2)); }

let cfg = readConfig();
if (!cfg.secret) { cfg.secret = crypto.randomBytes(24).toString('hex'); writeConfig(cfg); }
const SECRET = cfg.secret;

let db;
function loadDb() {
  try { db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
  catch (e) { db = { users: [], chats: [], messages: [], statuses: [], support: [] }; }
}
function saveDb() { fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2)); }
loadDb();

const nid = () => crypto.randomBytes(8).toString('hex');
const now = () => Date.now();

function sign(uid) {
  const p = Buffer.from(uid).toString('base64url');
  const s = crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
  return p + '.' + s;
}
function verifyToken(t) {
  if (!t || typeof t !== 'string') return null;
  const parts = t.split('.');
  if (parts.length !== 2) return null;
  const exp = crypto.createHmac('sha256', SECRET).update(parts[0]).digest('base64url');
  if (exp !== parts[1]) return null;
  return Buffer.from(parts[0], 'base64url').toString();
}

async function sendMail(to, subject, text) {
  const c = readConfig();
  const user = c.gmailUser || process.env.GMAIL_USER;
  const pass = c.gmailPass || process.env.GMAIL_PASS;
  if (!user || !pass) return { sent: false };
  const t = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
  await t.sendMail({ from: 'Sohbet <' + user + '>', to, subject, text });
  return { sent: true };
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 3e7 });
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const storage = multer.diskStorage({
  destination: (req, f, cb) => cb(null, path.join(ROOT, 'public', 'uploads')),
  filename: (req, f, cb) => {
    const ext = path.extname(f.originalname || '') || '';
    cb(null, nid() + ext);
  }
});
const upload = multer({ storage, limits: { fileSize: 40 * 1024 * 1024 } });

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, avatar: u.avatar || '', about: u.about || '' };
}
function auth(req, res, next) {
  const uid = verifyToken((req.headers.authorization || '').replace('Bearer ', ''));
  const u = db.users.find(x => x.id === uid);
  if (!u) return res.status(401).json({ error: 'Giriş lazımdır' });
  req.user = u;
  next();
}
function authAdmin(req, res, next) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  if (t !== sign('admin')) return res.status(401).json({ error: 'Admin girişi lazımdır' });
  next();
}
function chatFor(c, uid) {
  if (c.type === 'direct') return c.members.includes(uid);
  return c.members.includes(uid);
}

app.get('/api/status', (req, res) => {
  const c = readConfig();
  res.json({ configured: !!(c.gmailUser && c.gmailPass) });
});
app.post('/api/setup', (req, res) => {
  const { gmailUser, gmailPass } = req.body || {};
  if (!gmailUser || !gmailPass) return res.status(400).json({ error: 'Hər iki sahə lazımdır' });
  cfg = readConfig();
  cfg.gmailUser = gmailUser;
  cfg.gmailPass = String(gmailPass).replace(/\s+/g, '');
  writeConfig(cfg);
  res.json({ ok: true });
});

app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ error: 'Bütün sahələri doldurun' });
    if (String(password).length < 6) return res.status(400).json({ error: 'Şifrə ən azı 6 simvol olmalıdır' });
    const mail = String(email).trim().toLowerCase();
    if (db.users.find(u => u.email === mail && u.verified)) return res.status(400).json({ error: 'Bu e-poçt artıq qeydiyyatdadır' });
    let u = db.users.find(x => x.email === mail);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (u) {
      if (u.verified) return res.status(400).json({ error: 'Bu e-poçt artıq qeydiyyatdadır' });
      u.name = name; u.passHash = bcrypt.hashSync(password, 8);
    } else {
      u = { id: nid(), name, email: mail, passHash: bcrypt.hashSync(password, 8), avatar: '', about: '', verified: false, createdAt: now() };
      db.users.push(u);
    }
    u.code = code; u.codeExp = now() + 10 * 60 * 1000;
    saveDb();
    let r = { sent: false };
    try { r = await sendMail(mail, 'Sohbet - təsdiq kodu', 'Təsdiq kodunuz: ' + code + '\n\nKod 10 dəqiqə qüvvədədir.'); }
    catch (e) { console.error('Mail xətası:', e.message); }
    res.json({ ok: true, mailSent: r.sent, demoCode: r.sent ? null : code });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/verify', (req, res) => {
  const { email, code } = req.body || {};
  const u = db.users.find(x => x.email === String(email || '').trim().toLowerCase());
  if (!u) return res.status(400).json({ error: 'İstifadəçi tapılmadı' });
  if (!u.code || u.code !== String(code).trim()) return res.status(400).json({ error: 'Kod yanlışdır' });
  if (u.codeExp < now()) return res.status(400).json({ error: 'Kodun vaxtı bitib' });
  u.verified = true; u.code = null; u.codeExp = null; saveDb();
  res.json({ token: sign(u.id), user: publicUser(u) });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.users.find(x => x.email === String(email || '').trim().toLowerCase());
  if (!u || !bcrypt.compareSync(password || '', u.passHash)) return res.status(400).json({ error: 'E-poçt və ya şifrə yanlışdır' });
  if (!u.verified) return res.status(400).json({ error: 'Hesab təsdiqlənməyib' });
  res.json({ token: sign(u.id), user: publicUser(u) });
});

app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)));

app.post('/api/profile', auth, upload.single('avatar'), (req, res) => {
  if (req.body.name) req.user.name = req.body.name;
  if (req.body.about !== undefined) req.user.about = req.body.about;
  if (req.file) req.user.avatar = '/uploads/' + req.file.filename;
  saveDb();
  res.json(publicUser(req.user));
});

app.get('/api/users', auth, (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  res.json(db.users.filter(u => u.verified && u.id !== req.user.id && (!q || u.name.toLowerCase().includes(q) || u.email.includes(q))).map(publicUser));
});

function chatSummary(c, uid) {
  const other = c.type === 'direct' ? db.users.find(u => u.id === c.members.find(m => m !== uid)) : null;
  const last = db.messages.filter(m => m.chatId === c.id).slice(-1)[0] || null;
  return {
    id: c.id, type: c.type,
    name: c.type === 'group' ? c.name : (other ? other.name : 'Söhbət'),
    avatar: c.type === 'group' ? '' : (other ? other.avatar : ''),
    members: c.members.map(id => publicUser(db.users.find(u => u.id === id))),
    last: last ? { type: last.type, text: last.text, from: last.from, at: last.createdAt } : null
  };
}

app.get('/api/chats', auth, (req, res) => {
  const list = db.chats.filter(c => c.members.includes(req.user.id)).map(c => chatSummary(c, req.user.id));
  list.sort((a, b) => ((b.last && b.last.at) || 0) - ((a.last && a.last.at) || 0));
  res.json(list);
});

app.post('/api/chats/direct', auth, (req, res) => {
  const mail = String(req.body.email || '').trim().toLowerCase();
  const other = db.users.find(u => u.email === mail && u.verified);
  if (!other) return res.status(404).json({ error: 'Bu e-poçtla istifadəçi yoxdur' });
  if (other.id === req.user.id) return res.status(400).json({ error: 'Özünlə söhbət yaratmaq olmaz' });
  let c = db.chats.find(x => x.type === 'direct' && x.members.length === 2 && x.members.includes(req.user.id) && x.members.includes(other.id));
  if (!c) {
    c = { id: nid(), type: 'direct', members: [req.user.id, other.id], createdAt: now() };
    db.chats.push(c); saveDb();
  }
  res.json(chatSummary(c, req.user.id));
});

app.post('/api/chats/group', auth, (req, res) => {
  const { name, members } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Qrup adı lazımdır' });
  const ids = Array.isArray(members) ? members.filter(id => db.users.find(u => u.id === id)) : [];
  const c = { id: nid(), type: 'group', name, members: Array.from(new Set([req.user.id, ...ids])), createdBy: req.user.id, createdAt: now() };
  db.chats.push(c); saveDb();
  res.json(chatSummary(c, req.user.id));
});

app.get('/api/messages/:chatId', auth, (req, res) => {
  const c = db.chats.find(x => x.id === req.params.chatId);
  if (!c || !c.members.includes(req.user.id)) return res.status(403).json({ error: 'İcazə yoxdur' });
  res.json(db.messages.filter(m => m.chatId === c.id).map(m => ({ ...m, user: publicUser(db.users.find(u => u.id === m.from)) })));
});

app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Fayl yoxdur' });
  res.json({ url: '/uploads/' + req.file.filename, name: req.file.originalname, mime: req.file.mimetype, size: req.file.size });
});

app.post('/api/status', auth, upload.single('file'), (req, res) => {
  const s = { id: nid(), userId: req.user.id, text: req.body.text || '', file: req.file ? '/uploads/' + req.file.filename : '', createdAt: now() };
  db.statuses.push(s); saveDb();
  io.emit('status:new', statusOut(s));
  res.json(statusOut(s));
});
function statusOut(s) {
  const u = db.users.find(x => x.id === s.userId);
  return { ...s, user: publicUser(u) };
}
app.get('/api/statuses', auth, (req, res) => {
  const cut = now() - 24 * 3600 * 1000;
  db.statuses = db.statuses.filter(s => s.createdAt > cut);
  saveDb();
  res.json(db.statuses.map(statusOut).reverse());
});

app.get('/api/support', auth, (req, res) => {
  res.json(db.support.filter(m => m.userId === req.user.id));
});
app.post('/api/support', auth, (req, res) => {
  const m = { id: nid(), userId: req.user.id, from: 'user', text: String(req.body.text || ''), createdAt: now() };
  db.support.push(m); saveDb();
  io.to('admins').emit('support:new', m);
  res.json(m);
});

app.post('/api/admin/login', (req, res) => {
  const c = readConfig();
  const u = c.adminUser || process.env.ADMIN_USER || 'admin';
  const p = c.adminPass || process.env.ADMIN_PASS || 'admin123';
  if (req.body.user !== u || req.body.pass !== p) return res.status(400).json({ error: 'Yanlış admin məlumatı' });
  res.json({ token: sign('admin') });
});
app.get('/api/admin/support', authAdmin, (req, res) => {
  const grouped = {};
  for (const m of db.support) {
    const u = db.users.find(x => x.id === m.userId);
    if (!grouped[m.userId]) grouped[m.userId] = { userId: m.userId, user: publicUser(u), messages: [], unread: 0 };
    grouped[m.userId].messages.push(m);
  }
  res.json(Object.values(grouped));
});
app.post('/api/admin/reply', authAdmin, (req, res) => {
  const m = { id: nid(), userId: req.body.userId, from: 'admin', text: String(req.body.text || ''), createdAt: now() };
  db.support.push(m); saveDb();
  io.to('u:' + m.userId).emit('support:reply', m);
  res.json(m);
});

io.use((socket, next) => {
  const uid = verifyToken(socket.handshake.auth && socket.handshake.auth.token);
  if (!uid) return next(new Error('auth'));
  socket.userId = uid;
  next();
});

io.on('connection', socket => {
  if (socket.userId === 'admin') socket.join('admins');
  else socket.join('u:' + socket.userId);

  socket.on('message', (data, ack) => {
    const c = db.chats.find(x => x.id === data.chatId);
    if (!c || !c.members.includes(socket.userId)) return;
    const m = {
      id: nid(), chatId: c.id, from: socket.userId, type: data.type || 'text',
      text: data.text || '', file: data.file || '', fileName: data.fileName || '',
      lat: data.lat, lng: data.lng, duration: data.duration || 0,
      contact: data.contact || null, createdAt: now()
    };
    db.messages.push(m);
    if (db.messages.length > 20000) db.messages = db.messages.slice(-20000);
    saveDb();
    const out = { ...m, user: publicUser(db.users.find(u => u.id === m.from)) };
    c.members.forEach(id => io.to('u:' + id).emit('message', out));
    if (ack) ack(out);
  });

  socket.on('typing', data => {
    const c = db.chats.find(x => x.id === data.chatId);
    if (!c) return;
    c.members.filter(id => id !== socket.userId).forEach(id => io.to('u:' + id).emit('typing', { chatId: c.id, userId: socket.userId }));
  });

  socket.on('live', data => {
    const c = db.chats.find(x => x.id === data.chatId);
    if (!c) return;
    c.members.filter(id => id !== socket.userId).forEach(id => io.to('u:' + id).emit('live', { chatId: c.id, from: socket.userId, lat: data.lat, lng: data.lng }));
  });

  socket.on('call', data => {
    io.to('u:' + data.to).emit('call', { ...data, from: socket.userId });
  });

  socket.on('disconnect', () => {});
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server: http://localhost:' + PORT));
