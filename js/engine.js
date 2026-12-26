// 규칙 엔진: DOM/네트워크를 모르는 순수 로직.
// 상태는 JSON 직렬화가 가능한 평범한 객체이고 apply()가 제자리에서 바꾼다.
import { CARDS, WONDERS, PROGRESS } from './data.js';

export const RESOURCES = ['wood', 'clay', 'stone', 'glass', 'papyrus'];
export const RES_KO = { wood: '나무', clay: '흙', stone: '돌', glass: '유리', papyrus: '파피루스' };
export const CARD = Object.fromEntries(CARDS.map((c) => [c.id, c]));
export const WONDER = Object.fromEntries(WONDERS.map((w) => [w.id, w]));
export const TOKEN = Object.fromEntries(PROGRESS.map((p) => [p.id, p]));

const CAPITAL = 9;
const LOOT = [{ at: 3, coins: 2 }, { at: 6, coins: 5 }];
// [카드 수, 앞면 여부] — 위(먼 쪽)에서 아래(가까운 쪽) 순서
const ROWS = {
  1: [[2, 1], [3, 0], [4, 1], [5, 0], [6, 1]],
  2: [[6, 1], [5, 0], [4, 1], [3, 0], [2, 1]],
  3: [[2, 1], [3, 0], [4, 1], [2, 0, 2], [4, 1], [3, 0], [2, 1]],
};

export const other = (p) => 1 - p;
export const clone = (s) => JSON.parse(JSON.stringify(s));

function secureRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ───────── 준비 ───────── */

export function newGame({ names = ['플레이어 1', '플레이어 2'], first, rps = false, rng = secureRandom } = {}) {
  const tokens = shuffle(PROGRESS.map((p) => p.id), rng);
  const decks = {};
  for (const age of [1, 2, 3]) {
    const pool = shuffle(CARDS.filter((c) => c.age === age).map((c) => c.id), rng).slice(3);
    const guilds = age === 3 ? shuffle(CARDS.filter((c) => c.color === 'purple').map((c) => c.id), rng).slice(0, 3) : [];
    decks[age] = shuffle([...pool, ...guilds], rng);
  }
  const s = {
    phase: 'rps', // rps → draft → play → over
    age: 0,
    turn: null,
    first: null,
    rps: { picks: [null, null], rounds: [] }, // 선 정하기 가위바위보
    wonderPool: shuffle(WONDERS.map((w) => w.id), rng).slice(0, 8),
    draft: { offer: [], step: 0 },
    decks,
    layout: [],
    board: tokens.slice(0, 5),
    boxed: tokens.slice(5),
    pawn: 0, // 양수 = 0번 플레이어가 우세
    loot: [[true, true], [true, true]], // loot[p] = p가 약탈'당하는' 쪽 토큰 (-2, -5)
    discard: [],
    pending: [], // 선택 대기열. 맨 앞을 먼저 해결한다
    extra: false,
    players: names.map((name) => ({ name, coins: 7, cards: [], wonders: [], tokens: [] })),
    winner: null, // 0 | 1 | 'draw'
    victory: null, // military | science | points | resign
    log: [],
    seq: 0,
    last: null,
  };
  if (!rps) beginDraft(s, first ?? (rng() < 0.5 ? 0 : 1));
  return s;
}

function beginDraft(s, start) {
  s.phase = 'draft';
  s.turn = s.first = start;
  s.draft.offer = s.wonderPool.slice(0, 4);
  note(s, start, '선 플레이어로 결정되었습니다');
}

export const HANDS = ['scissors', 'rock', 'paper'];
export const HAND_KO = { scissors: '가위', rock: '바위', paper: '보' };

/** 가위바위보. 차례 없이 각자 한 번씩 내고, 둘 다 내면 공개한다. 받아들였으면 true. */
export function throwHand(s, p, hand, round = s.rps?.rounds.length) {
  if (s.phase !== 'rps' || s.rps.picks[p] || !HANDS.includes(hand) || round !== s.rps.rounds.length) return false;
  s.seq++;
  s.rps.picks[p] = hand;
  if (s.rps.picks.every(Boolean)) {
    const hands = s.rps.picks;
    const d = (HANDS.indexOf(hands[0]) - HANDS.indexOf(hands[1]) + 3) % 3;
    const winner = d === 0 ? null : d === 1 ? 0 : 1;
    s.rps.rounds.push({ hands, winner });
    s.rps.picks = [null, null];
    note(s, null, `가위바위보: ${s.players.map((x, i) => `${x.name} ${HAND_KO[hands[i]]}`).join(', ')}${winner === null ? ' (비김)' : ''}`);
    if (winner !== null) beginDraft(s, winner);
  }
  return true;
}

function note(s, p, t) {
  s.log.push({ p, t, a: s.age });
}

function dealAge(s, age) {
  s.age = age;
  const deck = s.decks[age];
  s.decks[age] = [];
  s.layout = [];
  let k = 0;
  ROWS[age].forEach(([n, up, half = 1], row) => {
    for (let i = 0; i < n; i++) {
      const id = deck[k++];
      s.layout.push({
        id, row, x: (2 * i - (n - 1)) * half, up: !!up, gone: false,
        guild: CARD[id].color === 'purple', // 조합 카드는 뒷면이 달라 엎어져 있어도 구별된다
      });
    }
  });
}

/* ───────── 조회 ───────── */

export function isOpen(s, i) {
  const c = s.layout[i];
  return !!c && !c.gone && !s.layout.some((d) => !d.gone && d.row === c.row + 1 && Math.abs(d.x - c.x) === 1);
}

export const has = (s, p, token) => s.players[p].tokens.includes('progress_' + token);
export const countColor = (s, p, ...colors) => s.players[p].cards.filter((id) => colors.includes(CARD[id].color)).length;
export const builtWonders = (s, p) => s.players[p].wonders.filter((w) => w.built).length;

export function production(s, p) {
  const fixed = Object.fromEntries(RESOURCES.map((r) => [r, 0]));
  const choices = [];
  for (const id of s.players[p].cards) {
    const fx = CARD[id].fx;
    if (fx.type === 'resource') for (const r in fx.resources) fixed[r] += fx.resources[r];
    if (fx.type === 'resource_choice') choices.push(fx.options);
  }
  for (const w of s.players[p].wonders) {
    const c = WONDER[w.id].effects.resourceChoice;
    if (w.built && c) choices.push(c);
  }
  return { fixed, choices };
}

/** 자원 1개를 은행에서 살 때의 가격. 상대의 갈색·회색 생산량만 반영된다. */
export function tradePrice(s, p, res) {
  const discounted = s.players[p].cards.some((id) => {
    const fx = CARD[id].fx;
    return fx.type === 'trade_discount' && fx.resources.includes(res);
  });
  return discounted ? 1 : 2 + production(s, other(p)).fixed[res];
}

/** 필요한 자원을 가장 싸게 마련하는 방법을 찾는다. */
function cheapest(s, p, need, waive) {
  const { fixed, choices } = production(s, p);
  const price = Object.fromEntries(RESOURCES.map((r) => [r, tradePrice(s, p, r)]));
  const lack = {};
  for (const r of RESOURCES) lack[r] = Math.max(0, (need[r] || 0) - fixed[r]);
  let best = null;
  const walk = (k) => {
    if (k < choices.length) {
      let used = false;
      for (const r of choices[k]) {
        if (lack[r] > 0) {
          used = true;
          lack[r]--;
          walk(k + 1);
          lack[r]++;
        }
      }
      if (!used) walk(k + 1);
      return;
    }
    const units = RESOURCES.flatMap((r) => Array(lack[r]).fill(r)).sort((a, b) => price[b] - price[a]);
    const buy = units.slice(waive);
    const trade = buy.reduce((sum, r) => sum + price[r], 0);
    if (!best || trade < best.trade) best = { trade, buy, waived: units.slice(0, waive) };
  };
  walk(0);
  return best;
}

export function cardCost(s, p, id) {
  const c = CARD[id];
  if (c.from && s.players[p].cards.some((o) => CARD[o].to === c.from)) {
    return { total: 0, coins: 0, trade: 0, buy: [], waived: [], chain: true, ok: true };
  }
  const t = cheapest(s, p, c.res, c.color === 'blue' && has(s, p, 'masonry') ? 2 : 0);
  const total = c.coins + t.trade;
  return { total, coins: c.coins, ...t, chain: false, ok: total <= s.players[p].coins };
}

export function wonderCost(s, p, id) {
  const t = cheapest(s, p, WONDER[id].cost, has(s, p, 'architecture') ? 2 : 0);
  return { total: t.trade, coins: 0, ...t, chain: false, ok: t.trade <= s.players[p].coins };
}

export const discardValue = (s, p) => 2 + countColor(s, p, 'yellow');

export function scienceSymbols(s, p) {
  const m = {};
  for (const id of s.players[p].cards) if (CARD[id].fx.symbol) m[CARD[id].fx.symbol] = (m[CARD[id].fx.symbol] || 0) + 1;
  if (has(s, p, 'law')) m.scales = 1;
  return m;
}

/** p의 관점에서 본 군사 우위 (양수 = 우세) */
export const military = (s, p) => (p === 0 ? s.pawn : -s.pawn);

/** 지금 결정을 내려야 하는 플레이어 */
export const actor = (s) => (s.phase === 'over' || s.phase === 'rps' ? null : s.pending.length ? s.pending[0].p : s.turn);

export function legalActions(s) {
  if (s.phase === 'over' || s.phase === 'rps') return [];
  if (s.phase === 'draft') return s.draft.offer.map((id) => ({ type: 'draft', id }));
  const q = s.pending[0];
  if (q) return q.options.map((id) => ({ type: 'choose', id }));
  const p = s.turn;
  const out = [];
  const wonders = s.players[p].wonders.filter((w) => !w.built && wonderCost(s, p, w.id).ok);
  s.layout.forEach((c, i) => {
    if (!isOpen(s, i)) return;
    if (cardCost(s, p, c.id).ok) out.push({ type: 'build', i });
    out.push({ type: 'discard', i });
    for (const w of wonders) out.push({ type: 'wonder', i, id: w.id });
  });
  return out;
}

const same = (a, b) => a.type === b.type && a.i === b.i && a.id === b.id;
export const isLegal = (s, a) => !!a && legalActions(s).some((l) => same(l, a));

/* ───────── 진행 ───────── */

export function apply(s, a, rng = secureRandom) {
  if (!isLegal(s, a)) throw new Error('지금은 할 수 없는 행동입니다');
  const p = actor(s);
  s.seq++;
  s.last = { p, ...a };
  if (a.type === 'draft') return draftPick(s, p, a.id);
  if (a.type === 'choose') choose(s, p, a.id);
  else playCard(s, p, a, rng);
  settle(s);
  return s;
}

function draftPick(s, p, id) {
  const take = (q, w) => {
    s.players[q].wonders.push({ id: w, built: false, with: null });
    s.draft.offer = s.draft.offer.filter((x) => x !== w);
    note(s, q, `불가사의 [${WONDER[w].name}] 선택`);
  };
  take(p, id);
  // 선 1 · 후 2 · 선 1, 둘째 묶음은 순서를 뒤집는다. 묶음의 마지막 한 장은 자동으로 넘어간다.
  const order = [0, 1, 1, 0, 1, 0, 0, 1].map((k) => (k ? other(s.first) : s.first));
  s.draft.step++;
  if (s.draft.offer.length === 1) take(order[s.draft.step++], s.draft.offer[0]);
  if (s.draft.step === 4) s.draft.offer = s.wonderPool.slice(4);
  if (s.draft.step === 8) {
    s.phase = 'play';
    s.turn = s.first;
    dealAge(s, 1);
    return s;
  }
  s.turn = order[s.draft.step];
  return s;
}

function playCard(s, p, a, rng) {
  const slot = s.layout[a.i];
  const me = s.players[p];
  const card = CARD[slot.id];
  slot.gone = true;
  if (a.type === 'discard') {
    const v = discardValue(s, p);
    me.coins += v;
    s.discard.push(card.id);
    note(s, p, `[${card.name}] 버리고 ${v}코인 획득`);
    return;
  }
  if (a.type === 'build') {
    const cost = cardCost(s, p, card.id);
    pay(s, p, cost);
    note(s, p, `[${card.name}] 건설 (${cost.chain ? '무료 연계' : cost.total ? cost.total + '코인' : '무료'})`);
    if (cost.chain && has(s, p, 'urbanism')) {
      me.coins += 4;
      note(s, p, '도시공학: 4코인 획득');
    }
    gainCard(s, p, card);
    return;
  }
  const cost = wonderCost(s, p, a.id);
  pay(s, p, cost);
  const w = me.wonders.find((x) => x.id === a.id);
  w.built = true;
  w.with = slot.guild ? 'guild' : 'age' + s.age;
  note(s, p, `불가사의 [${WONDER[a.id].name}] 건설 (${cost.total ? cost.total + '코인' : '무료'})`);
  if (builtWonders(s, 0) + builtWonders(s, 1) === 7) {
    s.players.forEach((pl, q) => {
      for (const x of pl.wonders) if (!x.built) note(s, q, `불가사의 7개 완성 — [${WONDER[x.id].name}] 제외`);
      pl.wonders = pl.wonders.filter((x) => x.built);
    });
  }
  gainWonder(s, p, a.id, rng);
}

function pay(s, p, cost) {
  s.players[p].coins -= cost.total;
  if (cost.trade && has(s, other(p), 'economy')) {
    s.players[other(p)].coins += cost.trade;
    note(s, other(p), `경제학: 교역 대금 ${cost.trade}코인 획득`);
  }
}

function lose(s, p, n) {
  s.players[p].coins = Math.max(0, s.players[p].coins - n);
}

const most = (s, ...colors) => Math.max(countColor(s, 0, ...colors), countColor(s, 1, ...colors));

function gainCard(s, p, card) {
  const me = s.players[p];
  const fx = card.fx;
  me.cards.push(card.id);
  let coins = 0;
  if (fx.type === 'coins') coins = fx.coins;
  if (fx.type === 'coins_per_card_and_vp') coins = fx.coinsPer * countColor(s, p, fx.target);
  if (fx.type === 'coins_per_wonder_and_vp') coins = fx.coinsPer * builtWonders(s, p);
  if (fx.type === 'guild_majority') coins = fx.coinsPer * most(s, ...fx.targets);
  if (coins) {
    me.coins += coins;
    note(s, p, `${coins}코인 획득`);
  }
  if (fx.type === 'military') advance(s, p, fx.shields + (has(s, p, 'strategy') ? 1 : 0));
  if (fx.symbol) {
    if (checkScience(s, p)) return;
    if (scienceSymbols(s, p)[fx.symbol] === 2 && s.board.length) {
      s.pending.push({ p, kind: 'progress', options: [...s.board] });
    }
  }
}

function gainWonder(s, p, id, rng) {
  const fx = WONDER[id].effects;
  const foe = other(p);
  if (fx.coins) s.players[p].coins += fx.coins;
  if (fx.opponentLoseCoins) lose(s, foe, fx.opponentLoseCoins);
  if (fx.extraTurn || has(s, p, 'theology')) s.extra = true;
  if (fx.shields) advance(s, p, fx.shields);
  if (s.phase === 'over') return;
  if (fx.destroyOpponentCard) {
    const options = s.players[foe].cards.filter((c) => CARD[c].color === fx.destroyOpponentCard);
    if (options.length) s.pending.push({ p, kind: 'destroy', color: fx.destroyOpponentCard, options });
  }
  if (fx.pickDiscardedProgressToken) {
    s.pending.push({ p, kind: 'library', options: shuffle(s.boxed, rng).slice(0, fx.pickDiscardedProgressToken) });
  }
  if (fx.buildFromDiscardFree && s.discard.length) {
    s.pending.push({ p, kind: 'mausoleum', options: [...s.discard] });
  }
}

function advance(s, p, shields) {
  const dir = p === 0 ? 1 : -1;
  const foe = other(p);
  for (let k = 0; k < shields; k++) {
    s.pawn += dir;
    const pos = military(s, p);
    LOOT.forEach((l, i) => {
      if (pos === l.at && s.loot[foe][i]) {
        s.loot[foe][i] = false;
        lose(s, foe, l.coins);
        note(s, p, `약탈! 상대가 ${l.coins}코인을 잃음`);
      }
    });
    if (pos >= CAPITAL) return finish(s, p, 'military');
  }
}

function checkScience(s, p) {
  if (Object.keys(scienceSymbols(s, p)).length < 6) return false;
  finish(s, p, 'science');
  return true;
}

function choose(s, p, id) {
  const q = s.pending.shift();
  if (q.kind === 'progress' || q.kind === 'library') {
    if (q.kind === 'progress') s.board = s.board.filter((t) => t !== id);
    else s.boxed = s.boxed.filter((t) => t !== id);
    const t = TOKEN[id];
    s.players[p].tokens.push(id);
    note(s, p, `진보 토큰 [${t.name}] 획득`);
    if (t.effect.coins) s.players[p].coins += t.effect.coins;
    if (t.effect.scienceSymbol) checkScience(s, p);
  } else if (q.kind === 'destroy') {
    const foe = s.players[other(p)];
    foe.cards.splice(foe.cards.indexOf(id), 1);
    s.discard.push(id);
    note(s, p, `상대의 [${CARD[id].name}] 파괴`);
  } else if (q.kind === 'mausoleum') {
    s.discard.splice(s.discard.indexOf(id), 1);
    note(s, p, `버린 카드에서 [${CARD[id].name}] 무료 건설`);
    gainCard(s, p, CARD[id]);
  } else if (q.kind === 'start') {
    s.turn = Number(id);
    note(s, p, `${s.age}시대의 선 플레이어로 ${s.players[s.turn].name} 지정`);
  }
  s.resolved = q.kind;
}

/** 행동과 모든 선택이 끝났으면 차례를 넘긴다. */
function settle(s) {
  const kind = s.resolved;
  delete s.resolved;
  if (s.phase === 'over' || s.pending.length || kind === 'start') return;
  s.layout.forEach((c, i) => {
    if (!c.gone && !c.up && isOpen(s, i)) c.up = true;
  });
  const p = s.turn;
  if (s.layout.every((c) => c.gone)) {
    s.extra = false;
    if (s.age === 3) return finish(s, null, 'points');
    dealAge(s, s.age + 1);
    note(s, null, `${s.age}시대가 시작됩니다`);
    // 군사력이 약한 쪽이 선을 정한다. 동률이면 직전 시대의 마지막 행동자가 정한다.
    const chooser = s.pawn === 0 ? p : s.pawn > 0 ? 1 : 0;
    s.turn = chooser;
    s.pending.push({ p: chooser, kind: 'start', options: ['0', '1'] });
    return;
  }
  if (s.extra) {
    s.extra = false;
    note(s, p, '한 번 더 차례를 진행합니다');
    return;
  }
  s.turn = other(p);
}

/* ───────── 점수 ───────── */

export function score(s, p) {
  const me = s.players[p];
  const r = { military: 0, blue: 0, green: 0, yellow: 0, purple: 0, wonders: 0, progress: 0, coins: Math.floor(me.coins / 3) };
  const m = military(s, p);
  if (m >= 1) r.military = m >= 6 ? 10 : m >= 3 ? 5 : 2;
  for (const id of me.cards) {
    const { color, fx } = CARD[id];
    if (color === 'purple') {
      if (fx.type === 'guild_majority') r.purple += fx.vpPer * most(s, ...fx.targets);
      if (fx.type === 'guild_majority_wonders') r.purple += fx.vpPer * Math.max(builtWonders(s, 0), builtWonders(s, 1));
      if (fx.type === 'guild_majority_coins') r.purple += Math.floor(Math.max(s.players[0].coins, s.players[1].coins) / fx.coinsUnit);
    } else if (fx.vp) r[color] += fx.vp;
  }
  for (const w of me.wonders) if (w.built) r.wonders += WONDER[w.id].effects.vp || 0;
  for (const t of me.tokens) {
    const e = TOKEN[t].effect;
    r.progress += (e.vp || 0) + (e.vpPerProgressToken || 0) * me.tokens.length;
  }
  r.total = Object.values(r).reduce((a, b) => a + b, 0);
  return r;
}

function finish(s, winner, how) {
  s.phase = 'over';
  s.victory = how;
  s.pending = [];
  s.extra = false;
  if (how === 'points') {
    const [a, b] = [score(s, 0), score(s, 1)];
    const d = a.total - b.total || a.blue - b.blue;
    winner = d > 0 ? 0 : d < 0 ? 1 : 'draw';
  }
  s.winner = winner;
  const label = { military: '군사 승리', science: '과학 승리', points: '점수 승리', resign: '기권승' }[how];
  note(s, winner === 'draw' ? null : winner, winner === 'draw' ? '무승부!' : label + '!');
}

export function resign(s, p) {
  if (s.phase === 'over') return;
  s.seq++;
  s.last = { p, type: 'resign' };
  finish(s, other(p), 'resign');
}

/* ───────── 비공개 정보 ───────── */

/** 상대에게 보낼 상태: 아직 공개되지 않은 정보는 지운다. */
export function publicView(s) {
  const v = clone(s);
  v.decks = {};
  v.boxed = [];
  if (v.phase === 'rps') {
    v.wonderPool = [];
    if (v.rps.picks[0]) v.rps.picks[0] = 'hidden'; // 방장이 냈다는 사실만 알린다
  }
  if (v.phase === 'draft' && v.draft.step < 4) v.wonderPool = v.wonderPool.slice(0, 4);
  for (const c of v.layout) if (!c.up) c.id = null;
  return v;
}
