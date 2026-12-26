// 상태 → HTML 문자열
import { CARD, WONDER, TOKEN, RESOURCES, RES_KO, other, isOpen, production, tradePrice, cardCost, wonderCost, discardValue, scienceSymbols, military, actor, score, countColor, HANDS, HAND_KO } from './engine.js';

const A = 'assets/';
const img = (path, alt = '', cls = '') => `<img src="${A}${path}.svg" alt="${alt}"${cls ? ` class="${cls}"` : ''} draggable="false">`;
export const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const res = (r) => img('icons/resources/' + r, RES_KO[r]);
const sym = (n, alt = '') => img('icons/symbols/' + n, alt);
const wfx = (n, alt = '') => img('tokens/wonder_effects/' + n, alt);
const rep = (n, f) => Array.from({ length: n }, f).join('');
const units = (m) => Object.entries(m).map(([r, n]) => rep(n, () => res(r))).join('');
const either = (list) => list.map(res).join('<i>/</i>');
export const coinTag = (n) => `<span class="coins">${sym('coin', '코인')}<b>${n}</b></span>`;

export const COLORS = ['brown', 'grey', 'yellow', 'blue', 'green', 'red', 'purple'];
export const COLOR_KO = { brown: '원자재', grey: '공산품', yellow: '상업', blue: '시민', green: '과학', red: '군사', purple: '조합' };
export const SYMBOL_KO = { wheel: '바퀴', quill: '깃펜', mortar: '절구', pendulum: '수준기', sundial: '해시계', globe: '천구의', scales: '천칭' };

function cardFx(fx) {
  const vp = fx.vp ? sym('vp_' + fx.vp, `승점 ${fx.vp}`) : '';
  switch (fx.type) {
    case 'resource': return units(fx.resources);
    case 'resource_choice': return either(fx.options);
    case 'military': return rep(fx.shields, () => sym('shield', '방패'));
    case 'science': return img('icons/science/' + fx.symbol, SYMBOL_KO[fx.symbol]) + vp;
    case 'vp': return vp;
    case 'coins': return sym('coin_' + fx.coins, `${fx.coins}코인`);
    case 'trade_discount': return sym('discount_1', '1코인 고정') + fx.resources.map(res).join('');
    case 'coins_per_card_and_vp': return sym('card_mini_' + fx.target) + sym('coin_' + fx.coinsPer) + vp;
    case 'coins_per_wonder_and_vp': return sym('wonder') + sym('coin_' + fx.coinsPer) + vp;
    case 'guild_majority': return sym('arrows_both') + sym('card_mini_' + (fx.targets.length > 1 ? 'brown_grey' : fx.targets[0])) + sym('coin_1') + sym('vp_1');
    case 'guild_majority_wonders': return sym('arrows_both') + sym('wonder') + sym('vp_2');
    case 'guild_majority_coins': return sym('arrows_both') + sym('coin_3') + sym('vp_1');
  }
  return '';
}

export function cardFace(id) {
  const c = CARD[id];
  const cost = (c.from ? img('icons/chains/' + c.from, '무료 연계', 'chain') : '') + (c.coins ? sym('coin_' + c.coins, `${c.coins}코인`) : '') + units(c.res);
  return `<div class="card">
    <img class="art" src="${A}art/${id}.webp" alt="" draggable="false">${img('frames/frame_' + c.color, '', 'frame')}
    <div class="fx">${cardFx(c.fx)}</div>${c.to ? `<div class="to">${img('icons/chains/' + c.to, '연계 기호')}</div>` : ''}
    ${cost ? `<div class="cost">${cost}</div>` : ''}<div class="nm">${c.name}</div></div>`;
}
export const cardBack = (kind) => `<div class="card">${img('frames/back_' + kind, '뒷면', 'frame')}</div>`;

function wonderFx(e) {
  return (e.resourceChoice ? either(e.resourceChoice) : '')
    + (e.destroyOpponentCard ? wfx('destroy_' + e.destroyOpponentCard, '상대 카드 파괴') : '')
    + (e.pickDiscardedProgressToken ? wfx('pick_progress', '진보 토큰 선택') : '')
    + (e.buildFromDiscardFree ? wfx('build_discard', '버린 카드 건설') : '')
    + (e.coins ? (e.coins === 12 ? wfx('coin_12', '12코인') : sym('coin_' + e.coins, `${e.coins}코인`)) : '')
    + (e.opponentLoseCoins ? wfx('lose_coins_3', '상대 3코인 상실') : '')
    + rep(e.shields || 0, () => sym('shield', '방패'))
    + (e.extraTurn ? wfx('extra_turn', '한 번 더') : '')
    + (e.vp ? (e.vp === 9 ? wfx('vp_9', '승점 9') : sym('vp_' + e.vp, `승점 ${e.vp}`)) : '');
}

export function wonderFace(id) {
  const w = WONDER[id];
  return `<div class="wonder"><img class="art" src="${A}art/${id}.webp" alt="" draggable="false">${img('wonders/frame_wonder', '', 'frame')}
    <div class="cost">${units(w.cost)}</div><div class="fx">${wonderFx(w.effects)}</div><div class="nm">${w.name}</div></div>`;
}
export const tokenFace = (id) => img('tokens/progress/' + id, TOKEN[id].name);

/* ───────── 도시 패널 ───────── */

export function panel(s, p, { left, you, away }) {
  const me = s.players[p];
  const { fixed, choices } = production(s, p);
  const active = actor(s) === p;
  const raw = choices.filter((c) => c.includes('wood')).length;
  const mfg = choices.length - raw;
  const science = scienceSymbols(s, p);
  const slots = me.wonders.map((w) => `<button class="wslot ${w.built ? 'built' : ''}" data-peek="${w.id}" aria-label="${WONDER[w.id].name}${w.built ? ' (완성)' : ''}">
      ${w.built ? `<span class="under">${cardBack(w.with)}</span>` : ''}${wonderFace(w.id)}</button>`).join('');
  const early = s.phase === 'draft' || s.phase === 'rps';
  const empty = early ? rep(4 - me.wonders.length, () => `<div class="wslot"><div class="wonder">${img('wonders/back_wonder', '', 'frame')}</div></div>`) : '';
  const cols = COLORS.map((c) => {
    const ids = me.cards.filter((id) => CARD[id].color === c);
    return ids.length ? `<div class="col" style="--n:${ids.length}" title="${COLOR_KO[c]} ${ids.length}장">${ids.map((id, i) => `<button class="cc" style="--i:${i}" data-peek="${id}" aria-label="${CARD[id].name}">${cardFace(id)}</button>`).join('')}</div>` : '';
  }).join('');
  return `<section class="panel ${left ? 'left' : 'right'} ${active ? 'active' : ''}">
    <header><h2>${esc(me.name)}${you ? '<small>나</small>' : ''}${away ? '<small class="off">연결 끊김</small>' : ''}</h2>
      <span class="vp" title="지금까지의 승점">${sym('vp', '승점')}<b>${score(s, p).total}</b></span>${coinTag(me.coins)}${left ? '' : '<button class="more" data-ui="foe">도시 보기</button>'}</header>
    <ul class="res">${RESOURCES.map((r) => `<li class="${fixed[r] ? '' : 'zero'}" title="${RES_KO[r]} 생산 ${fixed[r]} · 살 때 개당 ${tradePrice(s, p, r)}코인">${res(r)}<b>${fixed[r]}</b><em>${tradePrice(s, p, r)}</em></li>`).join('')}
      ${raw ? `<li title="나무·흙·돌 중 1">${res('any_raw')}<b>${raw}</b></li>` : ''}${mfg ? `<li title="유리·파피루스 중 1">${res('any_mfg')}<b>${mfg}</b></li>` : ''}</ul>
    ${Object.keys(science).length || me.tokens.length ? `<div class="marks">
      ${Object.entries(science).map(([k, n]) => `<span title="${SYMBOL_KO[k]}">${k === 'scales' ? img('tokens/progress/progress_law', '천칭') : img('icons/science/' + k, SYMBOL_KO[k])}${n > 1 ? `<b>${n}</b>` : ''}</span>`).join('')}
      ${Object.keys(science).length ? `<small>과학 ${Object.keys(science).length}/6</small>` : ''}
      <span class="toks">${me.tokens.map((t) => `<button data-peek="${t}" aria-label="${TOKEN[t].name}">${tokenFace(t)}</button>`).join('')}</span></div>` : ''}
    <div class="wonders">${slots}${empty}</div>
    <div class="city">${cols || (early ? '' : '<p class="none">아직 건설한 건물이 없습니다</p>')}</div>
  </section>`;
}

/* ───────── 군사 트랙 ───────── */

export function board(s, me) {
  const foe = other(me);
  const loot = [[me, 1, 312], [me, 0, 564], [foe, 0, 1236], [foe, 1, 1488]]
    .filter(([p, i]) => s.loot[p][i])
    .map(([, i, x]) => `<img class="loot" style="left:${x / 18}%" src="${A}tokens/military/token_military_${i ? 5 : 2}.svg" alt="약탈 ${i ? 5 : 2}코인">`).join('');
  return `${img('boards/board_military', '군사 트랙', 'bg')}${loot}
    <span class="cap l">${esc(s.players[me].name)}</span><span class="cap r">${esc(s.players[foe].name)}</span>
    ${s.board.map((t) => `<button class="prog" data-peek="${t}" style="left:${(560 + 170 * slotOf(s, t)) / 18}%" aria-label="진보 토큰 ${TOKEN[t].name}">${tokenFace(t)}</button>`).join('')}`;
}
const slots = new Map(); // 토큰이 하나 빠져도 나머지는 제자리를 지킨다
function slotOf(s, t) {
  if (s.board.length === 5) { slots.clear(); s.board.forEach((x, i) => slots.set(x, i)); }
  if (!slots.has(t)) {
    const used = new Set(slots.values());
    slots.set(t, [0, 1, 2, 3, 4].find((i) => !used.has(i)) ?? 0);
  }
  return slots.get(t);
}
export const pawnLeft = (s, me) => (900 + military(s, me) * 84) / 18;

/* ───────── 카드 배치 ───────── */

export const GRID = { 1: { cols: 6, rows: 5, k: 0.48 }, 2: { cols: 6, rows: 5, k: 0.48 }, 3: { cols: 4, rows: 7, k: 0.4 } };

export function slot(s, i, canAct) {
  const c = s.layout[i];
  if (c.gone) return { key: 'gone', html: '', cls: 'gone' };
  if (!c.up) return { key: 'down', html: cardBack(c.guild ? 'guild' : 'age' + s.age), cls: 'down' };
  const open = isOpen(s, i);
  let badge = '';
  let ok = false;
  if (open && canAct) {
    const cost = cardCost(s, s.turn, c.id);
    ok = cost.ok;
    badge = `<span class="tag ${ok ? '' : 'no'}">${cost.chain ? '연계 무료' : cost.total ? sym('coin') + cost.total : '무료'}</span>`;
  }
  return { key: `${c.id}|${open}|${canAct}|${badge}`, html: cardFace(c.id) + badge, cls: `${open ? 'open' : 'shut'} ${ok ? 'ok' : ''}`, id: c.id, open };
}

/* ───────── 대화 상자 ───────── */

function costLine(cost) {
  if (cost.chain) return '연계 기호가 있어 무료';
  const parts = [];
  if (cost.coins) parts.push(`건설비 ${cost.coins}`);
  if (cost.trade) parts.push(`교역 ${cost.trade} (${Object.entries(cost.buy.reduce((m, r) => ({ ...m, [r]: (m[r] || 0) + 1 }), {})).map(([r, n]) => `${RES_KO[r]} ${n}`).join(', ')})`);
  if (cost.waived.length) parts.push(`자원 ${cost.waived.length}개 면제`);
  return parts.join(' + ') || '필요한 자원을 모두 생산 중';
}

export function playSheet(s, i) {
  const p = s.turn;
  const c = CARD[s.layout[i].id];
  const me = s.players[p];
  const cost = cardCost(s, p, c.id);
  const price = (k) => `<span class="price ${k.ok ? '' : 'no'}">${k.total ? coinTag(k.total) : '무료'}</span>`;
  const short = (k) => (k.ok ? costLine(k) : `${k.total - me.coins}코인 부족 · ${costLine(k)}`);
  const todo = me.wonders.filter((w) => !w.built);
  return `<div class="sheet play"><div class="big">${cardFace(c.id)}<p>${c.fx.summaryKo}</p></div>
    <div class="acts"><h3>${c.name}</h3>
      <button class="act main" data-do='${JSON.stringify({ type: 'build', i })}' ${cost.ok ? '' : 'disabled'}><b>건설하기</b>${price(cost)}<small>${short(cost)}</small></button>
      <button class="act" data-do='${JSON.stringify({ type: 'discard', i })}'><b>버리고 코인 받기</b><span class="price gain">+${coinTag(discardValue(s, p))}</span><small>기본 2 + 내 상업 건물 ${countColor(s, p, 'yellow')}장</small></button>
      ${todo.length ? `<h4>이 카드를 밑에 넣고 불가사의 건설</h4><div class="wpick">${todo.map((w) => {
        const k = wonderCost(s, p, w.id);
        return `<button data-do='${JSON.stringify({ type: 'wonder', i, id: w.id })}' ${k.ok ? '' : 'disabled'} title="${WONDER[w.id].summaryKo}">${wonderFace(w.id)}${price(k)}<small>${short(k)}</small></button>`;
      }).join('')}</div>` : ''}
    </div></div>`;
}

const ASK = {
  progress: ['진보 토큰 선택', '같은 과학 기호 한 쌍을 모았습니다. 하나를 고르세요.'],
  library: ['대도서관', '상자에서 꺼낸 진보 토큰 중 하나를 고르세요. 나머지는 돌아갑니다.'],
  mausoleum: ['마우솔레움', '버린 카드 한 장을 무료로 건설합니다.'],
  destroy: ['상대 건물 파괴', '버린 카드 더미로 보낼 상대 건물을 고르세요.'],
};

export function choiceSheet(s) {
  const q = s.pending[0];
  if (q.kind === 'start') {
    return `<div class="sheet"><h3>${s.age}시대의 선을 정하세요</h3><p>새 카드 배치를 살펴본 뒤 누가 먼저 시작할지 고릅니다.</p>
      <div class="row">${[q.p, other(q.p)].map((x) => `<button class="btn ${x === q.p ? 'main' : ''}" data-do='{"type":"choose","id":"${x}"}'>${esc(s.players[x].name)}${x === q.p ? ' (나)' : ''} 먼저</button>`).join('')}</div>
      <button class="link" data-ui="hide">게임판 보기</button></div>`;
  }
  const [title, text] = ASK[q.kind];
  const isToken = q.kind === 'progress' || q.kind === 'library';
  return `<div class="sheet"><h3>${title}</h3><p>${text}</p><div class="picks ${isToken ? 'tokens' : ''}">
    ${q.options.map((id) => `<button data-do='${JSON.stringify({ type: 'choose', id })}'>${isToken ? `${tokenFace(id)}<b>${TOKEN[id].name}</b><small>${TOKEN[id].summaryKo}</small>` : `${cardFace(id)}<small>${CARD[id].fx.summaryKo}</small>`}</button>`).join('')}
    </div><button class="link" data-ui="hide">게임판 보기</button></div>`;
}

export function draftView(s, canPick) {
  const p = actor(s);
  return `<div class="draft"><h3>불가사의 선택 <small>${s.draft.step < 4 ? 1 : 2} / 2</small></h3>
    <p>${canPick ? '가져올 불가사의를 고르세요' : `${esc(s.players[p].name)} 님이 고르는 중입니다`}</p>
    <div class="offer">${s.draft.offer.map((id) => `<button data-do='${JSON.stringify({ type: 'draft', id })}' ${canPick ? '' : 'disabled'}>${wonderFace(id)}<small>${WONDER[id].summaryKo}</small></button>`).join('')}</div></div>`;
}

const HAND_ICON = { scissors: '✌️', rock: '✊', paper: '🖐️' };

/** p: 지금 내야 하는 사람(없으면 null), sent: 이미 냈는지, foeReady: 상대가 냈는지 */
export function rpsView(s, { p, sent, foeReady, secret }) {
  const again = s.rps.rounds.length > 0;
  const text = sent ? '상대가 낼 때까지 기다리는 중입니다' : secret ? `${esc(s.players[p].name)} 님, 상대가 보지 않게 고르세요` : foeReady ? '상대는 이미 냈습니다' : '이긴 사람이 선이 됩니다';
  return `<div class="rps"><h3>${again ? '비겼습니다! 다시 한 번' : '가위바위보로 선 정하기'}</h3><p>${text}</p>
    <div class="hands">${HANDS.map((h) => `<button data-hand="${h}" class="${sent === h ? 'mine' : ''}" ${sent ? 'disabled' : ''}><span>${HAND_ICON[h]}</span><b>${HAND_KO[h]}</b></button>`).join('')}</div></div>`;
}

export function rpsResult(s, round, me) {
  const { hands, winner } = s.rps.rounds[round];
  return `<div class="rps"><h3>${winner === null ? '비겼습니다' : `${esc(s.players[winner].name)} 선!`}</h3>
    <div class="versus">${[me, other(me)].map((p) => `<div class="${winner === p ? 'win' : ''}"><span>${HAND_ICON[hands[p]]}</span><b>${HAND_KO[hands[p]]}</b><small>${esc(s.players[p].name)}</small></div>`).join('')}</div></div>`;
}

export function overSheet(s, me, { again, waiting }) {
  const how = {
    military: '충돌 말이 상대 수도에 도달했습니다',
    science: '서로 다른 과학 기호 6개를 모았습니다',
    points: '3시대가 끝나 승점을 비교했습니다',
    resign: '상대가 기권했습니다',
  }[s.victory];
  const sc = [score(s, me), score(s, other(me))];
  const rows = [['시민 건물', 'blue'], ['과학 건물', 'green'], ['상업 건물', 'yellow'], ['조합', 'purple'], ['불가사의', 'wonders'], ['진보 토큰', 'progress'], ['코인', 'coins'], ['군사', 'military']];
  return `<div class="sheet over"><h3>${s.winner === 'draw' ? '무승부' : `${esc(s.players[s.winner].name)} 승리`}</h3><p>${how}</p>
    <table><thead><tr><th></th><th>${esc(s.players[me].name)}</th><th>${esc(s.players[other(me)].name)}</th></tr></thead>
    <tbody>${rows.map(([t, k]) => `<tr><th>${t}</th><td>${sc[0][k]}</td><td>${sc[1][k]}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th>합계</th><td>${sc[0].total}</td><td>${sc[1].total}</td></tr></tfoot></table>
    <div class="row"><button class="btn main" data-ui="again" ${waiting ? 'disabled' : ''}>${waiting ? '상대를 기다리는 중…' : '다시 대결'}</button><button class="btn" data-ui="home">처음으로</button></div>
    ${again && !waiting ? '<p class="hint">상대가 다시 대결하기를 원합니다</p>' : ''}
    <button class="link" data-ui="hide">게임판 보기</button></div>`;
}

export function peek(id) {
  if (CARD[id]) return `${cardFace(id)}<p>${CARD[id].fx.summaryKo}</p>`;
  if (WONDER[id]) return `${wonderFace(id)}<p>${WONDER[id].summaryKo}</p>`;
  if (TOKEN[id]) return `<div class="ptok">${tokenFace(id)}</div><p><b>${TOKEN[id].name}</b><br>${TOKEN[id].summaryKo}</p>`;
  return '';
}

export function pileSheet(s) {
  return `<div class="sheet"><h3>버린 카드 ${s.discard.length}장</h3>${s.discard.length ? `<div class="picks">${s.discard.map((id) => `<div>${cardFace(id)}</div>`).join('')}</div>` : '<p>아직 버린 카드가 없습니다.</p>'}<button class="btn" data-ui="close">닫기</button></div>`;
}

export function logSheet(s) {
  return `<div class="sheet"><h3>진행 기록</h3><ol class="log">${s.log.map((l) => `<li>${l.p === null ? '' : `<b class="p${l.p}">${esc(s.players[l.p].name)}</b> `}${esc(l.t)}</li>`).reverse().join('')}</ol><button class="btn" data-ui="close">닫기</button></div>`;
}

export const HELP = `<div class="sheet help"><h3>게임 방법</h3>
  <p>세 시대 동안 카드를 번갈아 가져와 도시를 키웁니다. 아래 셋 중 하나를 먼저 이루면 이깁니다.</p>
  <ul><li><b>군사 승리</b> 방패로 충돌 말을 상대 수도까지 밀면 즉시 승리</li><li><b>과학 승리</b> 서로 다른 과학 기호 6개를 모으면 즉시 승리</li><li><b>점수 승리</b> 3시대가 끝났을 때 승점이 높으면 승리 (동점이면 시민 건물 점수 비교)</li></ul>
  <h4>선 정하기</h4>
  <p>가위바위보에서 이긴 사람이 불가사의를 먼저 고르고 1시대도 먼저 시작합니다.</p>
  <h4>내 차례에 할 일</h4>
  <p>다른 카드에 덮이지 않은 카드 하나를 골라 셋 중 하나를 합니다.</p>
  <ul><li><b>건설</b> 비용을 내고 내 도시에 둡니다.</li><li><b>버리기</b> 2코인에 내 노란 카드 수만큼 더 받습니다.</li><li><b>불가사의</b> 카드 대신 불가사의 비용을 내고 완성합니다. 두 사람이 합쳐 7개까지만 지을 수 있습니다.</li></ul>
  <h4>비용과 교역</h4>
  <ul><li>자원은 써도 없어지지 않습니다. 매 차례 다시 쓸 수 있습니다.</li><li>모자란 자원은 은행에서 삽니다. 개당 <b>2 + 상대가 갈색·회색 카드로 생산하는 그 자원의 수</b>만큼 듭니다. 패널의 자원 옆 작은 숫자가 지금 가격입니다.</li><li>카드에 적힌 흰 기호와 같은 기호를 가진 건물이 있으면 무료로 지을 수 있습니다.</li></ul>
  <h4>군사와 과학</h4>
  <ul><li>방패 하나당 충돌 말이 한 칸 움직입니다. 약탈 토큰이 있는 구역에 들어가면 상대가 코인을 잃습니다.</li><li>같은 과학 기호 두 개를 모으면 진보 토큰 하나를 가져옵니다.</li></ul>
  <h4>시대가 끝나면</h4>
  <p>군사에서 밀리는 쪽이 다음 시대의 선을 정합니다. 정확히 가운데라면 마지막에 행동한 사람이 정합니다.</p>
  <button class="btn" data-ui="close">닫기</button></div>`;
