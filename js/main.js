import { newGame, apply, isLegal, actor, publicView, resign, other, isOpen, throwHand, HANDS } from './engine.js';
import { CARDS, WONDERS } from './data.js';
import { pickAction } from './ai.js';
import { openRoom, makeCode, cleanCode } from './net.js';
import * as V from './view.js';

const $ = (q, el = document) => el.querySelector(q);
const app = $('#app');
const modal = $('#modal');
const peekBox = $('#peek');
const SAVE = 'ancient-rivals';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(`${SAVE}:${k}`)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(`${SAVE}:${k}`, JSON.stringify(v)); } catch { /* 사생활 보호 모드 */ } },
  del(k) { try { localStorage.removeItem(`${SAVE}:${k}`); } catch { /* 무시 */ } },
};
const tab = {
  get: () => { try { return sessionStorage.getItem(SAVE); } catch { return null; } },
  set: (v) => { try { v ? sessionStorage.setItem(SAVE, v) : sessionStorage.removeItem(SAVE); } catch { /* 무시 */ } },
};
const myId = store.get('id') || Math.random().toString(36).slice(2) + Date.now().toString(36);
store.set('id', myId);

/* ───────── 세션 ─────────
 * mode: online | ai | local,  role: host | guest (online)
 * g: 현재 상태(손님은 공개 정보만 담긴 사본), gid: 판 번호 */
let S = null;

const seat = () => (S.mode === 'online' && S.role === 'guest' ? 1 : 0);
const mine = () => S.mode === 'local' || actor(S.g) === seat();
const canAct = () => S.g.phase !== 'over' && mine() && !S.inflight;

function persist() {
  if (!S) return;
  const { mode, role, code, g, gid, name, guest } = S;
  if (g?.phase === 'over' && mode !== 'online') store.del('session');
  else store.set('session', { mode, role, code, gid, name, guest, g: role === 'guest' ? null : g });
}

function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 2600);
}

function act(a) {
  if (!S?.g || !canAct() || !isLegal(S.g, a)) return;
  closeModal();
  if (S.role === 'guest') {
    S.inflight = { seq: S.g.seq, gid: S.gid, a };
    S.room.send(beat());
    render();
    return;
  }
  apply(S.g, a);
  changed();
}

/** 가위바위보에서 이 화면이 지금 낼 수 있는 자리 */
const handSeat = () => (S.mode === 'local' ? (S.g.rps.picks[0] ? 1 : 0) : seat());

function playHand(hand) {
  if (S?.g?.phase !== 'rps' || S.inflight || S.reveal) return;
  if (S.role === 'guest') {
    if (S.g.rps.picks[1]) return;
    S.inflight = { seq: S.g.seq, gid: S.gid, a: { type: 'rps', hand, round: S.g.rps.rounds.length } };
    S.room?.send(beat());
    return render();
  }
  if (!throwHand(S.g, handSeat(), hand)) return;
  if (S.mode === 'ai') throwHand(S.g, 1, HANDS[Math.floor(Math.random() * 3)]);
  changed();
}

/** 새로 공개된 가위바위보 결과를 잠깐 보여 준다. */
function checkReveal() {
  const n = S.g.rps?.rounds.length || 0;
  S.seen ??= n; // 새로고침으로 돌아온 판은 지난 결과를 다시 보여 주지 않는다
  if (S.g.phase === 'over') { S.reveal = null; return; }
  if (n <= S.seen) return;
  S.seen = n;
  const at = S;
  const mark = (S.reveal = { round: n - 1 });
  setTimeout(() => {
    if (S !== at || S.reveal !== mark) return;
    S.reveal = null;
    render();
    botTurn();
  }, 2400);
}

function changed() {
  persist();
  if (S.role === 'host') pushState();
  render();
  botTurn();
}

function botTurn() {
  if (S?.mode !== 'ai' || S.reveal || S.g.phase === 'over' || actor(S.g) !== 1) return;
  const at = S;
  clearTimeout(botTurn.t);
  botTurn.t = setTimeout(() => {
    if (S !== at || actor(S.g) !== 1) return;
    apply(S.g, pickAction(S.g));
    changed();
  }, S.g.phase === 'draft' ? 700 : 1300);
}

function startOffline(mode, name) {
  S = { mode, name, gid: 1, seen: 0, g: newGame({ rps: true, names: mode === 'ai' ? [name || '플레이어', '컴퓨터'] : ['플레이어 1', '플레이어 2'] }) };
  tab.set('1');
  changed();
}

/* ───────── 온라인 ───────── */

function pushState() {
  if (S.guest && S.g) S.room?.send({ t: 'state', to: S.guest.id, gid: S.gid, s: publicView(S.g), again: S.again });
}

/** 주기 신호. 손님은 보류 중인 행동을 함께 실어 보내 유실에 대비한다. */
function beat() {
  if (!S) return null;
  if (S.role === 'host') return { t: 'beat', to: S.guest?.id, gid: S.gid, seq: S.g?.seq, again: S.again };
  return { t: 'hi', name: S.name, gid: S.gid, seq: S.g?.seq, act: S.inflight, again: S.again };
}

async function online(role, code, name, saved = {}) {
  const me = { mode: 'online', role, code, name, gid: saved.gid || 0, g: saved.g || null, guest: saved.guest || null, again: 0, peerAgain: 0, status: { link: 0, peer: false } };
  S = me;
  tab.set('1');
  persist();
  render();
  try {
    const room = await openRoom({
      code, role, id: myId, beat,
      onMessage: (m, from) => (S === me ? (role === 'host' ? hostGets(m, from) : guestGets(m)) : false),
      onStatus: (st) => { if (S === me) { S.status = st; render(); } },
    });
    if (S !== me) return room.close();
    S.room = room;
    S.room.send(beat());
  } catch (e) {
    console.error(e);
    toast('온라인 연결 모듈을 불러오지 못했습니다');
  }
}

function hostGets(m, from) {
  if (m.t !== 'hi') return false;
  if (S.guest && S.guest.id !== from) { S.room.send({ t: 'full', to: from }); return false; }
  if (!S.guest) {
    S.guest = { id: from, name: String(m.name || '손님').slice(0, 12) };
    toast(`${S.guest.name} 님이 들어왔습니다`);
    deal();
    return true;
  }
  if (m.act && m.act.gid === S.gid && S.g.phase !== 'over') {
    const { a } = m.act;
    if (a.type === 'resign') { resign(S.g, 1); changed(); return true; }
    // 동시에 내는 것이라 seq 대신 몇 번째 판인지로 확인한다
    if (a.type === 'rps') {
      if (throwHand(S.g, 1, a.hand, a.round)) { changed(); return true; }
    } else if (m.act.seq === S.g.seq && actor(S.g) === 1 && isLegal(S.g, a)) { apply(S.g, a); changed(); return true; }
  }
  if (m.gid === S.gid && m.again !== S.peerAgain) {
    S.peerAgain = m.again;
    if (rematch()) return true;
    render();
  }
  if (m.gid !== S.gid || m.seq !== S.g.seq) pushState();
  return true;
}

function guestGets(m) {
  if (m.to && m.to !== myId) return false;
  if (m.t === 'full') {
    leave();
    toast('이미 두 사람이 대결 중인 방입니다');
    return false;
  }
  if (!m.to) return false; // 방장이 아직 나를 등록하기 전
  if (m.t === 'state') {
    const fresh = m.gid !== S.gid;
    if (!fresh && S.g && m.s.seq < S.g.seq) return true; // 늦게 도착한 옛 상태
    if (fresh) { S.again = 0; S.seen = 0; S.reveal = null; closeModal(); }
    const hand = S.inflight?.a.type === 'rps' ? S.inflight.a : null;
    const unheard = hand && m.s.phase === 'rps' && m.s.rps.rounds.length === hand.round && !m.s.rps.picks[1]; // 내 손이 아직 도착하지 않음
    if (fresh || !S.g || (m.s.seq > S.g.seq && !unheard)) S.inflight = null;
    S.gid = m.gid;
    S.g = m.s;
    S.peerAgain = m.again;
    persist();
    render();
  } else if (m.t === 'beat' && m.gid === S.gid && m.again !== S.peerAgain) {
    S.peerAgain = m.again;
    render();
  }
  return true;
}

function deal() {
  S.gid++;
  S.again = S.peerAgain = S.seen = 0;
  S.reveal = null;
  S.g = newGame({ rps: true, names: [S.name, S.guest.name] });
  closeModal();
  changed();
}

function rematch() {
  if (S.role !== 'host' || S.again !== S.gid || S.peerAgain !== S.gid) return false;
  deal();
  return true;
}

function leave() {
  S?.room?.close();
  clearTimeout(botTurn.t);
  S = null;
  tab.set('');
  store.del('session');
  closeModal();
  if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
  render();
}

function resume() {
  const v = store.get('session');
  if (!v) return false;
  if (v.mode === 'online') online(v.role, v.code, v.name, v);
  else if (v.g) { S = v; tab.set('1'); render(); botTurn(); } else return false;
  return true;
}

const inviteLink = (code) => {
  const broker = new URLSearchParams(location.search).get('broker');
  return `${location.origin}${location.pathname}?room=${code}${broker ? `&broker=${encodeURIComponent(broker)}` : ''}`;
};

/* ───────── 화면 ───────── */

function setHTML(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

function render() {
  hidePeek();
  document.body.dataset.view = !S ? 'home' : S.g ? 'game' : 'wait';
  if (!S) return renderHome();
  if (!S.g) return renderWait();
  renderGame();
}

function renderHome() {
  const invite = cleanCode(new URLSearchParams(location.search).get('room'));
  const saved = store.get('session');
  app._game = false;
  setHTML(app, `<div class="home">
    <img class="hero" src="assets/art/wonder_colossus.webp" alt="">
    <div class="intro"><h1>7대 불가사의 : 대결</h1><p>두 도시, 세 시대, 일곱 개의 불가사의.<br>친구에게 링크를 보내면 바로 대결이 시작됩니다.</p></div>
    <form class="menu" autocomplete="off">
      <label>이름<input id="name" maxlength="12" placeholder="상대에게 보일 이름" value="${V.esc(store.get('name') || '')}"></label>
      ${invite.length === 8 ? `<p class="invited">초대받은 방 <b>${invite}</b></p><button class="btn main" data-ui="join" data-code="${invite}">대결 참가하기</button><button class="link" data-ui="noinvite" type="button">다른 방식으로 시작</button>` : `
      ${saved ? '<button class="btn main" type="button" data-ui="resume">진행 중인 대결 이어하기</button>' : ''}
      <button class="btn ${saved ? '' : 'main'}" type="button" data-ui="host">온라인 방 만들기</button>
      <div class="join"><input id="code" maxlength="8" placeholder="방 코드 8자리" aria-label="방 코드" autocapitalize="characters" spellcheck="false"><button class="btn" data-ui="join">참가</button></div>
      <div class="pair"><button class="btn quiet" type="button" data-ui="ai">컴퓨터와 연습</button><button class="btn quiet" type="button" data-ui="local">한 기기로 둘이서</button></div>`}
      <button class="link" type="button" data-ui="help">게임 방법</button>
    </form></div>`);
}

function renderWait() {
  app._game = false;
  const st = S.status.link ? (S.role === 'host' ? '상대를 기다리는 중입니다' : '방장의 응답을 기다리는 중입니다') : '중계 서버에 연결하는 중입니다';
  setHTML(app, `<div class="home"><img class="hero" src="assets/art/wonder_colossus.webp" alt="">
    <div class="menu wait"><h2>${S.role === 'host' ? '상대를 초대하세요' : '방에 들어가는 중'}</h2><p class="code">${S.code}</p>
    ${S.role === 'host' ? '<button class="btn main" data-ui="share">초대 링크 보내기</button>' : ''}
    <p class="state"><i class="${S.status.link ? 'on' : ''}"></i>${st}</p>
    <button class="link" data-ui="home">나가기</button></div></div>`);
}

function preload() {
  if (preload.done) return;
  preload.done = CARDS.map((c) => c.id).concat(WONDERS.map((w) => w.id)).map((id) => Object.assign(new Image(), { src: `assets/art/${id}.webp` }));
}

function buildGame() {
  preload();
  app._html = null;
  app.innerHTML = `<div class="game">
    <nav><strong>7대 불가사의 : 대결</strong><p id="turn" aria-live="polite"></p><span id="net"></span>
      <button data-ui="pile">버린 카드 <b id="pile"></b></button><button data-ui="log">기록</button><button data-ui="help">방법</button><button data-ui="quit">나가기</button></nav>
    <div id="left"></div><div id="right"></div>
    <div class="mid"><div class="track"><div id="board"></div><img id="pawn" src="assets/tokens/pieces/pawn_conflict.svg" alt="충돌 말"></div>
      <p id="last"></p><div id="stage"></div><button id="show" class="btn main" data-ui="show" hidden>선택 창 열기</button></div></div>`;
  app._game = true;
  app._age = null;
}

function status() {
  const g = S.g;
  if (g.phase === 'over') return g.winner === 'draw' ? '무승부로 끝났습니다' : `${g.players[g.winner].name} 승리`;
  if (g.phase === 'rps' || S.reveal) return '선 정하기';
  if (S.inflight) return '전송 중…';
  const p = actor(g);
  const who = S.mode === 'local' ? `${g.players[p].name} 차례` : p === seat() ? '내 차례' : `${g.players[p].name} 차례`;
  const kind = g.pending[0]?.kind;
  const what = { progress: '진보 토큰 고르는 중', library: '진보 토큰 고르는 중', mausoleum: '버린 카드 고르는 중', destroy: '파괴할 건물 고르는 중', start: '선 정하는 중' }[kind];
  return what ? `${who} · ${what}` : who;
}

function renderGame() {
  if (!app._game) buildGame();
  checkReveal();
  const g = S.g;
  const me = seat();
  const foe = other(me);
  const act_ = canAct() && !S.reveal && g.phase !== 'rps';
  $('#turn').textContent = status();
  $('#turn').classList.toggle('me', act_);
  document.title = act_ && S.mode === 'online' ? '● 내 차례 — 7대 불가사의 : 대결' : '7대 불가사의 : 대결';
  $('#pile').textContent = g.discard.length;
  setHTML($('#net'), S.mode === 'online' ? `<i class="${S.status.link && S.status.peer ? 'on' : ''}"></i>${!S.status.link ? '재연결 중' : S.status.peer ? S.code : '상대 기다리는 중'}` : '');
  setHTML($('#left'), V.panel(g, me, { left: true, you: S.mode !== 'local' }));
  setHTML($('#right'), V.panel(g, foe, { left: false, away: S.mode === 'online' && S.status.link > 0 && !S.status.peer }));
  setHTML($('#board'), V.board(g, me));
  $('#pawn').style.left = V.pawnLeft(g, me) + '%';
  const l = g.log.at(-1);
  setHTML($('#last'), l ? `${l.p === null ? '' : `<b>${V.esc(g.players[l.p].name)}</b> `}${V.esc(l.t)}` : '');
  renderStage(g, act_);
  autoModal(g, act_);
}

function renderStage(g, act_) {
  const el = $('#stage');
  if (g.phase === 'rps' || S.reveal) {
    app._age = null;
    el.className = '';
    const me = handSeat();
    const sent = S.mode === 'local' ? null : S.inflight?.a.hand || g.rps.picks[me];
    return setHTML(el, S.reveal ? V.rpsResult(g, S.reveal.round, seat())
      : V.rpsView(g, { p: me, sent, foeReady: S.mode !== 'local' && !!g.rps.picks[other(me)], secret: S.mode === 'local' }));
  }
  if (g.phase === 'draft') {
    app._age = null;
    el.className = '';
    return setHTML(el, V.draftView(g, act_));
  }
  if (!g.age) { el.className = ''; return setHTML(el, ''); } // 불가사의 선택 중 기권
  const tag = `${S.gid}/${g.age}`;
  if (app._age !== tag) {
    const first = app._age !== null || g.age > 1;
    app._age = tag;
    const { cols, rows, k } = V.GRID[g.age];
    el.className = 'pyramid';
    el.style.setProperty('--cols', cols);
    el.style.setProperty('--rows', rows);
    el.style.setProperty('--k', k);
    el._html = null;
    el.innerHTML = g.layout.map((c, i) => `<button class="slot" data-slot="${i}" style="--x:${c.x};--r:${c.row}"></button>`).join('');
    if (first) banner(`${'Ⅰ Ⅱ Ⅲ'.split(' ')[g.age - 1]}시대`);
  }
  const play = act_ && g.phase === 'play' && !g.pending.length;
  [...el.children].forEach((b, i) => {
    const v = V.slot(g, i, play);
    if (b._key !== v.key) {
      const flip = b._key === 'down' && v.key !== 'gone';
      b._key = v.key;
      if (v.key !== 'gone') b.innerHTML = v.html;
      b.classList.toggle('flip', flip);
    }
    b.className = `slot ${v.cls} ${b.classList.contains('flip') ? 'flip' : ''}`;
    b.disabled = v.key === 'gone';
    if (v.id) { b.dataset.peek = v.id; b.setAttribute('aria-label', b.querySelector('.nm')?.textContent || ''); } else { delete b.dataset.peek; b.setAttribute('aria-label', '엎어진 카드'); }
  });
}

function banner(t) {
  const b = document.createElement('div');
  b.className = 'banner';
  b.textContent = t;
  document.body.append(b);
  setTimeout(() => b.remove(), 1900);
}

/* ───────── 대화 상자 ───────── */

let hidden = null; // 사용자가 접어 둔 필수 선택 창

function openModal(html, kind) {
  hidePeek();
  modal._kind = kind;
  modal.className = 'on';
  setHTML(modal, html);
}
function closeModal() {
  modal.className = '';
  modal._kind = null;
  setHTML(modal, '');
}

function autoModal(g, act_) {
  let key = null;
  let html = '';
  if (g.phase === 'over') {
    key = `over/${S.gid}`;
    html = V.overSheet(g, seat(), { again: S.peerAgain === S.gid, waiting: S.mode === 'online' && S.again === S.gid });
  } else if (act_ && g.pending.length) {
    key = `pend/${S.gid}/${g.seq}`;
    html = V.choiceSheet(g);
  }
  $('#show').hidden = !(key && hidden === key);
  if (key && hidden !== key) return openModal(html, key);
  if (!key) hidden = null;
  if (modal._kind && /^(over|pend)/.test(modal._kind)) closeModal();
  if (modal._kind === 'play' && !act_) closeModal();
}

function ask(text, label, fn) {
  openModal(`<div class="sheet small"><p>${text}</p><div class="row"><button class="btn main" data-ui="yes">${label}</button><button class="btn" data-ui="close">취소</button></div></div>`, 'ask');
  ask.fn = fn;
}

function quit() {
  if (S.g.phase === 'over' || S.mode !== 'online') return S.g.phase === 'over' ? leave() : ask('대결을 끝내고 처음 화면으로 갈까요?', '끝내기', leave);
  ask('지금 나가면 기권으로 처리됩니다.', '기권하고 나가기', async () => {
    if (S.role === 'host') {
      resign(S.g, 0);
      pushState();
    } else {
      S.inflight = { seq: S.g.seq, gid: S.gid, a: { type: 'resign' } };
      S.room?.send(beat());
    }
    closeModal();
    await new Promise((r) => setTimeout(r, 500)); // 마지막 메시지가 나갈 시간
    leave();
  });
}

const UI = {
  help: () => openModal(V.HELP, 'help'),
  log: () => openModal(V.logSheet(S.g), 'log'),
  pile: () => openModal(V.pileSheet(S.g), 'pile'),
  close: () => { closeModal(); if (S?.g) render(); },
  hide: () => { hidden = modal._kind; closeModal(); render(); },
  show: () => { hidden = null; render(); },
  foe: () => document.body.classList.toggle('foe'),
  yes: () => ask.fn(),
  home: leave,
  quit,
  resume: () => { if (!resume()) { store.del('session'); render(); } },
  noinvite: () => { history.replaceState(null, '', location.pathname); render(); },
  ai: () => startOffline('ai', myName()),
  local: () => startOffline('local'),
  host: () => online('host', makeCode(), myName() || '방장'),
  join: (b) => {
    const code = b.dataset.code || cleanCode($('#code').value);
    if (code.length !== 8) return toast('방 코드 8자리를 입력하세요');
    const saved = store.get('session');
    // 내가 만든 방의 링크를 다시 연 경우
    if (saved?.mode === 'online' && saved.code === code) return resume();
    online('guest', code, myName() || '손님');
  },
  share: async () => {
    const url = inviteLink(S.code);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { return await navigator.share({ title: '7대 불가사의 : 대결', text: '문명 대결 한 판 어때요?', url }); } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('초대 링크를 복사했습니다'); } catch { prompt('이 링크를 상대에게 보내세요', url); }
  },
  again: () => {
    if (S.mode !== 'online') return startOffline(S.mode, S.name);
    S.again = S.gid;
    if (rematch()) return;
    S.room.send(beat());
    render();
  },
};

function myName() {
  const n = ($('#name')?.value || '').trim().slice(0, 12);
  store.set('name', n);
  return n;
}

/* ───────── 입력 ───────── */

document.addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('click', (e) => {
  if (e.target === modal && !/^(over|pend)/.test(modal._kind || '')) return UI.close();
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.ui) return UI[b.dataset.ui](b);
  if (b.dataset.hand) return playHand(b.dataset.hand);
  if (b.dataset.do) return act(JSON.parse(b.dataset.do));
  if (b.dataset.slot) {
    const i = +b.dataset.slot;
    if (canAct() && S.g.phase === 'play' && !S.g.pending.length && isOpen(S.g, i)) return openModal(V.playSheet(S.g, i), 'play');
  }
  if (b.dataset.peek && !hover.matches) openModal(`<div class="sheet peeked">${V.peek(b.dataset.peek)}<button class="btn" data-ui="close">닫기</button></div>`, 'peek');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modal._kind && !/^(over|pend)/.test(modal._kind)) UI.close();
});

// 마우스를 올리면 크게 보기
const hover = matchMedia('(hover: hover) and (pointer: fine)');
function hidePeek() { peekBox.className = ''; }
document.addEventListener('mouseover', (e) => {
  if (!hover.matches) return;
  const b = e.target.closest?.('[data-peek]');
  if (!b || modal._kind) return hidePeek();
  setHTML(peekBox, V.peek(b.dataset.peek));
  peekBox.className = 'on';
  const r = b.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = peekBox;
  const x = r.right + 12 + w < innerWidth ? r.right + 12 : r.left - 12 - w;
  peekBox.style.left = Math.max(8, x) + 'px';
  peekBox.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) + 'px';
});

if (!(tab.get() && resume())) render();
