// 스프레드시트 > 확장 프로그램 > Apps Script 에 붙여넣기
function sheet_(name) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function rows_(name) { const s = sheet_(name); return s.getLastRow() ? s.getDataRange().getValues() : []; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(m) { return json_({ ok: false, error: m }); }
function q_(v) { return "'" + v; } // 수식으로 처리되는 것을 막음
function hex_(bytes) { return bytes.map(b => (b & 255).toString(16).padStart(2, '0')).join(''); }
function hash_(salt, pw) {
  let h = salt + pw;
  for (let i = 0; i < 200; i++) h = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function sign_(body) {
  const p = PropertiesService.getScriptProperties();
  let key = p.getProperty('SECRET');
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('SECRET', key); }
  return hex_(Utilities.computeHmacSha256Signature(body, key, Utilities.Charset.UTF_8));
}
function token_(name) { const body = name + '|' + (Date.now() + 7 * 864e5); return body + '|' + sign_(body); }
function who_(token) {
  const a = String(token || '').split('|');
  return a.length === 3 && Number(a[1]) > Date.now() && sign_(a[0] + '|' + a[1]) === a[2] ? a[0] : null;
}
function limit_(key, max, sec) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key) || 0);
  if (n >= max) return true;
  c.put(key, String(n + 1), sec);
  return false;
}
function doGet() {
  const docs = {};
  rows_('docs').forEach(r => docs[r[0]] = { text: String(r[1]), rev: Number(r[2]), locked: r[4] === 'Y' });
  const posts = rows_('talk').map(r => ({ id: String(r[0]), doc: String(r[1]), topic: String(r[2]), name: String(r[3]), text: String(r[4]), time: Number(r[5]) }));
  return json_({ docs: docs, posts: posts });
}
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'signup' || d.action === 'login') return account_(d);
    if (d.action === 'post') return talk_(d);
    if (d.action === 'me') return json_({ ok: true, role: role_(who_(d.token)) });
    if (d.action === 'history') return json_({ ok: true, list: rows_('history').filter(r => String(r[0]) === d.title).map(r => ({ rev: Number(r[2]), text: String(r[1]), time: new Date(r[3]).getTime(), by: String(r[4] || '') })) });
    if (['users', 'setRole', 'protect', 'request', 'requests', 'resolve'].indexOf(d.action) >= 0) return manage_(d);
    return save_(d);
  } finally {
    lock.releaseLock();
  }
}
function account_(d) {
  const name = String(d.name || ''), pw = String(d.password || '');
  if (!/^[0-9A-Za-z가-힣_]{2,16}$/.test(name)) return fail_('닉네임은 2~16자의 한글, 영문, 숫자, _ 만 됩니다.');
  const user = rows_('users').find(r => String(r[0]).toLowerCase() === name.toLowerCase());
  if (d.action === 'signup') {
    if (name.toLowerCase() === ADMIN) return fail_('사용할 수 없는 닉네임입니다.');
    if (pw.length < 8 || pw.length > 64) return fail_('비밀번호는 8~64자여야 합니다.');
    if (user) return fail_('이미 있는 닉네임입니다.');
    if (limit_('signup', 20, 3600)) return fail_('가입이 잠시 제한됐습니다. 나중에 시도하세요.');
    const salt = Utilities.getUuid();
    sheet_('users').appendRow([q_(name), salt, hash_(salt, pw), new Date()]);
    return json_({ ok: true, name: name, token: token_(name), role: '' });
  }
  if (limit_('login:' + name.toLowerCase(), 10, 600)) return fail_('로그인 시도가 너무 많습니다. 10분 뒤에 시도하세요.');
  if (!user || hash_(String(user[1]), pw) !== String(user[2])) return fail_('닉네임 또는 비밀번호가 틀렸습니다.');
  return json_({ ok: true, name: String(user[0]), token: token_(String(user[0])), role: String(user[4] || '') });
}
function talk_(d) {
  const name = who_(d.token);
  if (!name) return fail_('다시 로그인하세요.');
  const text = String(d.text || '').trim(), topic = String(d.topic || '').trim(), doc = String(d.doc || '').trim();
  if (!text || text.length > 2000 || !topic || topic.length > 100 || doc.length > 200) return fail_('주제(100자)와 내용(2000자)을 확인하세요.');
  if (limit_('talk:' + name, 1, 10)) return fail_('10초 뒤에 다시 작성하세요.');
  const post = { id: String(d.id || Utilities.getUuid()).slice(0, 40), doc: doc, topic: topic, name: name, text: text, time: Date.now() };
  sheet_('talk').appendRow([q_(post.id), q_(doc), q_(topic), q_(name), q_(text), post.time]);
  return json_({ ok: true, post: post });
}
function save_(d) {
  const title = String(d.title || '').trim(), text = String(d.text);
  if (!title || title.length > 200) return fail_('제목을 확인하세요.');
  if (text.length > 49000) return fail_('문서가 너무 깁니다(49,000자 제한).');
  const own = title.match(/^(사용자|연습장):([^\/]+)/);
  const name = who_(d.token), role = role_(name);
  if (!name) return fail_('로그인해야 편집할 수 있습니다. 비로그인은 편집 요청을 이용하세요.');
  if (own) {
    if (name !== own[2] && role !== 'admin') return fail_('본인의 문서만 편집할 수 있습니다.');
  } else if (locked_(title) && !role) return fail_('보호된 문서입니다.');
  return write_(title, text, d.rev, name);
}
function write_(title, text, rev, by) {
  const rows = rows_('docs');
  let i = rows.findIndex(r => String(r[0]) === title);
  const cur = i < 0 ? 0 : Number(rows[i][2]);
  if (cur !== rev) return fail_('다른 사람이 먼저 수정했습니다. 내용을 복사하고 새로고침하세요.');
  if (i < 0) i = rows.length;
  const row = [q_(title), q_(text), cur + 1, new Date()];
  sheet_('docs').getRange(i + 1, 1, 1, 4).setValues([row]);
  sheet_('history').appendRow(row.concat([q_(by)]));
  return json_({ ok: true, rev: cur + 1 });
}

const ADMIN = 'lien';
function role_(name) {
  const u = name && rows_('users').find(r => String(r[0]) === name);
  return u ? String(u[4] || '') : '';
}
// 최초 1회: 스크립트 속성에 ADMIN_PASSWORD 를 넣고 편집기에서 이 함수를 실행
function setupAdmin() {
  const p = PropertiesService.getScriptProperties(), pw = p.getProperty('ADMIN_PASSWORD');
  if (!pw || pw.length < 8) throw new Error('스크립트 속성 ADMIN_PASSWORD(8자 이상)를 먼저 넣으세요.');
  const rows = rows_('users');
  let i = rows.findIndex(r => String(r[0]).toLowerCase() === ADMIN);
  if (i < 0) i = rows.length;
  const salt = Utilities.getUuid();
  sheet_('users').getRange(i + 1, 1, 1, 5).setValues([[ADMIN, salt, hash_(salt, pw), new Date(), 'admin']]);
  p.deleteProperty('ADMIN_PASSWORD');
}
function manage_(d) {
  const name = who_(d.token), role = role_(name);
  if (d.action === 'request') return request_(d, name);
  if (!name) return fail_('다시 로그인하세요.');
  if (d.action === 'protect') {
    if (!role) return fail_('관리자만 할 수 있습니다.');
    const i = rows_('docs').findIndex(r => String(r[0]) === d.title);
    if (i < 0) return fail_('없는 문서입니다.');
    sheet_('docs').getRange(i + 1, 5, 1, 1).setValues([[d.locked ? 'Y' : '']]);
    return json_({ ok: true });
  }
  if (d.action === 'users' || d.action === 'setRole') {
    if (role !== 'admin') return fail_('관리자만 할 수 있습니다.');
    const users = rows_('users');
    if (d.action === 'setRole') {
      const i = users.findIndex(r => String(r[0]) === d.name);
      if (i < 0 || String(users[i][4]) === 'admin') return fail_('바꿀 수 없는 계정입니다.');
      sheet_('users').getRange(i + 1, 5, 1, 1).setValues([[d.role === 'sub' ? 'sub' : '']]);
      return json_({ ok: true });
    }
    return json_({ ok: true, list: users.map(r => ({ name: String(r[0]), role: String(r[4] || ''), time: new Date(r[3]).getTime() })) });
  }
  const reqs = rows_('requests');
  if (d.action === 'requests') {
    return json_({ ok: true, list: reqs.map(r => ({ id: String(r[0]), title: String(r[1]), text: String(r[2]), rev: Number(r[3]), name: String(r[4]), note: String(r[5]), status: String(r[7]) }))
      });
  }
  const i = reqs.findIndex(r => String(r[0]) === d.id);
  if (i < 0 || String(reqs[i][7]) !== '대기') return fail_('이미 처리된 요청입니다.');
  if (!role && locked_(String(reqs[i][1]))) return fail_('보호된 문서의 요청은 관리자만 처리합니다.');
  if (d.accept) {
    const res = write_(String(reqs[i][1]), String(reqs[i][2]), Number(reqs[i][3]), String(reqs[i][4]) + ' (승인: ' + name + ')');
    const doc = rows_('docs').find(r => String(r[0]) === String(reqs[i][1]));
    if (!doc || String(doc[1]) !== String(reqs[i][2])) return res;
  }
  sheet_('requests').getRange(i + 1, 8, 1, 1).setValues([[d.accept ? '승인' : '거절']]);
  return json_({ ok: true });
}
function locked_(title) { return rows_('docs').some(r => String(r[0]) === title && r[4] === 'Y'); }
function request_(d, name) {
  if (name) return fail_('로그인 상태에서는 직접 편집하세요.');
  const title = String(d.title || '').trim(), text = String(d.text), note = String(d.note || '').slice(0, 200);
  if (!title || title.length > 200 || text.length > 49000 || /^(사용자|연습장):/.test(title)) return fail_('요청할 수 없는 문서입니다.');
  if (rows_('requests').filter(r => r[7] === '대기').length >= 100 || limit_('req', 10, 600)) return fail_('요청이 많습니다. 나중에 시도하세요.');
  sheet_('requests').appendRow([q_(Utilities.getUuid()), q_(title), q_(text), Number(d.rev), '비로그인', q_(note), new Date(), '대기']);
  return json_({ ok: true });
}
