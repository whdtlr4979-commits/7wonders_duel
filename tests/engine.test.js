import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { pickAction } from '../js/ai.js';

function rngOf(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** 드래프트를 끝낸 뒤 앞면 카드 구성을 원하는 대로 바꾼 상태 */
function table({ open = [], me = {}, foe = {}, wonders = [], age = 1, ...rest } = {}) {
  const s = E.newGame({ first: 0, rng: rngOf(1) });
  while (s.phase === 'draft') E.apply(s, E.legalActions(s)[0]);
  s.age = age;
  s.layout = open.map((id, i) => ({ id, row: 0, x: i * 4, up: true, gone: false, guild: false }));
  s.players[0].wonders = wonders.map((id) => ({ id, built: false, with: null }));
  Object.assign(s.players[0], me);
  Object.assign(s.players[1], foe);
  return Object.assign(s, rest);
}
const coins = (s) => s.players.map((p) => p.coins);
const build = (s, i = 0) => E.apply(s, { type: 'build', i });
const FILL = ['age1_theater', 'age1_altar'];

test('불가사의 선택 순서는 1-2-1, 2-1-2-1 반전', () => {
  const s = E.newGame({ first: 0, rng: rngOf(3) });
  const who = [];
  while (s.phase === 'draft') { who.push(E.actor(s)); E.apply(s, E.legalActions(s)[0]); }
  assert.deepEqual(who, [0, 1, 1, 1, 0, 0]);
  assert.deepEqual(s.players.map((p) => p.wonders.length), [4, 4]);
  assert.equal(s.turn, 0);
  assert.deepEqual(coins(s), [7, 7]);
});

test('시대별 카드 배치: 20장, 처음 열린 카드 수', () => {
  const s = table();
  for (const [age, open] of [[1, 6], [2, 2], [3, 2]]) {
    const g = E.newGame({ first: 0, rng: rngOf(age) });
    while (g.phase === 'draft') E.apply(g, E.legalActions(g)[0]);
    while (g.age < age && g.phase !== 'over') {
      const a = E.legalActions(g).find((x) => x.type !== 'build' && x.type !== 'wonder');
      E.apply(g, a);
    }
    assert.equal(g.layout.length, 20);
    assert.equal(g.layout.filter((_, i) => E.isOpen(g, i)).length, open);
    if (age === 3) assert.equal(g.layout.filter((c) => c.guild).length, 3);
  }
  assert.ok(s);
});

test('교역 가격: 룰북 예시 (요새 5코인 / 수도교 12코인)', () => {
  let s = table({ me: { cards: ['age2_shelf_quarry'] }, foe: { cards: ['age1_clay_pool'] } });
  assert.equal(E.cardCost(s, 0, 'age3_fortifications').total, 5);
  s = table({ foe: { cards: ['age2_shelf_quarry'] } });
  assert.equal(E.cardCost(s, 0, 'age2_aqueduct').total, 12);
  s = table({ foe: { cards: ['age1_glassworks'] } });
  assert.equal(E.cardCost(s, 0, 'age2_caravansery').total, 7);
});

test('저장고는 가격을 1로 고정하고, 노란 카드 생산은 교역가에 영향을 주지 않는다', () => {
  const s = table({ me: { cards: ['age1_stone_reserve'] }, foe: { cards: ['age2_shelf_quarry', 'age2_forum'] } });
  assert.equal(E.tradePrice(s, 0, 'stone'), 1);
  assert.equal(E.tradePrice(s, 0, 'glass'), 2);
});

test('선택 생산은 가장 비싼 자원에 배정된다', () => {
  const s = table({ me: { cards: ['age2_caravansery'] }, foe: { cards: ['age2_shelf_quarry'] } });
  // 말 사육소: 흙1 나무1 → 하나는 선택 생산, 하나는 2코인
  assert.equal(E.cardCost(s, 0, 'age2_horse_breeders').total, 2);
  // 연단: 돌1 나무1 → 4코인짜리 돌을 생산하고 나무만 구매
  assert.equal(E.cardCost(s, 0, 'age2_rostrum').total, 2);
});

test('석공술·건축술은 자원 2개를 면제한다', () => {
  const s = table({ me: { tokens: ['progress_masonry', 'progress_architecture'] } });
  assert.equal(E.cardCost(s, 0, 'age2_aqueduct').total, 2);
  assert.equal(E.cardCost(s, 0, 'age2_walls').total, 4);
  assert.equal(E.wonderCost(s, 0, 'wonder_pyramids').total, 4);
});

test('무료 연계와 도시공학', () => {
  const s = table({ open: ['age2_aqueduct', ...FILL], me: { cards: ['age1_baths'], tokens: ['progress_urbanism'] } });
  build(s);
  assert.equal(coins(s)[0], 11);
  assert.equal(E.actor(s), 1);
});

test('경제학은 교역 대금만 받는다', () => {
  const s = table({ open: ['age2_caravansery', ...FILL], foe: { tokens: ['progress_economy'] } });
  build(s); // 2코인 + 교역 4코인
  assert.deepEqual(coins(s), [1, 11]);
});

test('버리기는 2 + 노란 카드 수', () => {
  const s = table({ open: ['age1_theater', ...FILL], me: { cards: ['age1_tavern', 'age1_clay_reserve'] } });
  E.apply(s, { type: 'discard', i: 0 });
  assert.equal(coins(s)[0], 11);
  assert.deepEqual(s.discard, ['age1_theater']);
});

test('군사: 약탈은 한 번만, 전략은 붉은 건물에만, 수도 도달 시 승리', () => {
  const s = table({ open: ['age2_walls', 'age1_theater', 'age3_pretorium', ...FILL], me: { coins: 30, tokens: ['progress_strategy'] } });
  build(s);
  assert.equal(s.pawn, 3);
  assert.equal(coins(s)[1], 5);
  E.apply(s, { type: 'discard', i: 1 });
  build(s, 2);
  assert.equal(s.pawn, 7);
  assert.equal(coins(s)[1], 2);
  assert.equal(E.score(s, 0).military, 10);
  assert.equal(E.score(s, 1).military, 0);
  const t = table({ open: ['age3_pretorium', ...FILL], me: { coins: 9 }, pawn: 6 });
  build(t);
  assert.equal(t.winner, 0);
  assert.equal(t.victory, 'military');
  const w = table({ open: FILL, wonders: ['wonder_colossus'], me: { coins: 30, tokens: ['progress_strategy'] } });
  E.apply(w, { type: 'wonder', i: 0, id: 'wonder_colossus' });
  assert.equal(w.pawn, 2);
});

test('과학: 같은 기호 한 쌍이면 진보 토큰, 서로 다른 6개면 즉시 승리', () => {
  const s = table({ open: ['age2_dispensary', ...FILL], me: { cards: ['age1_pharmacist'] } });
  build(s);
  assert.equal(s.pending[0].kind, 'progress');
  assert.equal(E.actor(s), 0);
  const id = s.board[0];
  E.apply(s, { type: 'choose', id });
  assert.deepEqual(s.players[0].tokens, [id]);
  assert.equal(s.board.length, 4);
  assert.equal(E.actor(s), 1);
  const five = ['age1_workshop', 'age1_apothecary', 'age1_scriptorium', 'age1_pharmacist'];
  const w = table({ open: ['age3_university', ...FILL], me: { coins: 30, cards: five, tokens: ['progress_law'] } });
  build(w);
  assert.equal(w.victory, 'science');
  // 법학 토큰을 집는 순간에도 승리
  const l = table({ open: ['age2_library', ...FILL], me: { coins: 30, cards: [...five, 'age3_university'] }, board: ['progress_law', 'progress_economy'] });
  build(l);
  E.apply(l, { type: 'choose', id: 'progress_law' });
  assert.equal(l.victory, 'science');
});

test('불가사의: 추가 차례, 파괴, 묘당, 대도서관', () => {
  const rich = { coins: 60 };
  let s = table({ open: FILL, wonders: ['wonder_sphinx'], me: rich });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_sphinx' });
  assert.equal(E.actor(s), 0);
  s = table({ open: FILL, wonders: ['wonder_statue_of_zeus'], me: rich, foe: { cards: ['age1_quarry', 'age1_press'] } });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_statue_of_zeus' });
  assert.deepEqual(s.pending[0].options, ['age1_quarry']);
  E.apply(s, { type: 'choose', id: 'age1_quarry' });
  assert.deepEqual(s.discard, ['age1_quarry']);
  assert.equal(E.actor(s), 1);
  s = table({ open: FILL, wonders: ['wonder_mausoleum'], me: { ...rich, cards: ['age1_pharmacist'] }, discard: ['age2_dispensary'] });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_mausoleum' });
  E.apply(s, { type: 'choose', id: 'age2_dispensary' });
  assert.equal(s.pending[0].kind, 'progress'); // 무료 건설로도 한 쌍이 완성된다
  s = table({ open: FILL, wonders: ['wonder_great_library'], me: rich });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_great_library' });
  assert.equal(s.pending[0].options.length, 3);
  assert.ok(s.pending[0].options.every((t) => !s.board.includes(t)));
});

test('신학은 이후 불가사의에 추가 차례를 준다', () => {
  const s = table({ open: FILL, wonders: ['wonder_pyramids'], me: { coins: 60, tokens: ['progress_theology'] } });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_pyramids' });
  assert.equal(E.actor(s), 0);
});

test('불가사의는 모두 합쳐 7개까지', () => {
  const b = (id) => ({ id, built: true, with: 'age1' });
  const s = table({ open: FILL, me: { coins: 60 } });
  s.players[0].wonders = [b('wonder_sphinx'), b('wonder_piraeus'), { id: 'wonder_pyramids', built: false }];
  s.players[1].wonders = [b('wonder_colossus'), b('wonder_mausoleum'), b('wonder_appian_way'), b('wonder_circus_maximus'), { id: 'wonder_hanging_gardens', built: false }];
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_pyramids' });
  assert.equal(s.players[1].wonders.length, 4);
});

test('시대가 끝나면 추가 차례는 사라지고 군사 약세인 쪽이 선을 정한다', () => {
  const s = table({ open: ['age1_theater'], wonders: ['wonder_sphinx'], me: { coins: 60 }, pawn: 2 });
  E.apply(s, { type: 'wonder', i: 0, id: 'wonder_sphinx' });
  assert.equal(s.age, 2);
  assert.equal(s.pending[0].kind, 'start');
  assert.equal(E.actor(s), 1);
  E.apply(s, { type: 'choose', id: '0' });
  assert.equal(E.actor(s), 0);
  const t = table({ open: ['age1_theater'] });
  E.apply(t, { type: 'discard', i: 0 });
  assert.equal(E.actor(t), 0); // 동률이면 마지막 행동자
});

test('조합: 코인은 건설 시점, 점수는 종료 시점의 최다 도시 기준', () => {
  const s = table({ open: ['guild_shipowners', ...FILL], me: { coins: 60 }, foe: { cards: ['age1_quarry', 'age1_press', 'age1_clay_pool'] } });
  const cost = E.cardCost(s, 0, 'guild_shipowners').total;
  build(s);
  assert.equal(coins(s)[0], 60 - cost + 3);
  assert.equal(E.score(s, 0).purple, 3);
  s.players[0].cards.push('guild_moneylenders', 'guild_builders');
  s.players[0].coins = 10;
  s.players[1].coins = 14;
  s.players[1].wonders = [{ id: 'wonder_sphinx', built: true }];
  assert.equal(E.score(s, 0).purple, 3 + 4 + 2);
});

test('동점이면 파란 건물 점수로 가린다', () => {
  const end = (a, b) => {
    const s = table({ age: 3, open: ['age1_garrison'], me: { coins: 0, cards: a }, foe: { coins: 0, cards: b } });
    E.apply(s, { type: 'discard', i: 0 }); // 2코인 → 0점
    return s;
  };
  assert.equal(end(['age1_theater'], ['age3_academy']).winner, 0);
  assert.equal(end(['age1_theater'], ['age1_altar']).winner, 'draw');
});

test('publicView는 엎어진 카드·제외된 토큰·남은 덱을 숨긴다', () => {
  const s = E.newGame({ rng: rngOf(5) });
  assert.equal(E.publicView(s).wonderPool.length, 4);
  while (s.phase === 'draft') E.apply(s, E.legalActions(s)[0]);
  const v = E.publicView(s);
  assert.equal(v.layout.filter((c) => c.id === null).length, 8);
  assert.deepEqual([v.boxed, v.decks], [[], {}]);
  // 손님 화면에서도 가능한 행동 목록이 방장과 같아야 한다
  assert.deepEqual(E.legalActions(v), E.legalActions(s));
});

test('무작위 대국 2000판: 항상 끝나고 카드·코인이 어긋나지 않는다', () => {
  const how = {};
  for (let g = 0; g < 2000; g++) {
    const rng = rngOf(g);
    const s = E.newGame({ rng });
    let n = 0;
    while (s.phase !== 'over') {
      const acts = E.legalActions(s);
      assert.ok(acts.length > 0);
      E.apply(s, acts[Math.floor(rng() * acts.length)], rng);
      assert.ok(++n < 200);
      assert.ok(s.players.every((p) => p.coins >= 0 && Number.isInteger(p.coins)));
      if (s.phase === 'play' && !s.pending.length) assert.ok(s.layout.every((c, i) => !E.isOpen(s, i) || c.up));
      assert.ok(Math.abs(s.pawn) <= 9);
      const cards = [...s.discard, ...s.players.flatMap((p) => p.cards)];
      assert.equal(new Set(cards).size, cards.length);
    }
    how[s.victory] = (how[s.victory] || 0) + 1;
  }
  assert.ok(how.points && how.military && how.science, JSON.stringify(how));
});

test('컴퓨터는 무작위 상대를 압도한다', () => {
  let won = 0;
  for (let g = 0; g < 20; g++) {
    const rng = rngOf(g + 900);
    const s = E.newGame({ rng });
    while (s.phase !== 'over') {
      const acts = E.legalActions(s);
      const a = E.actor(s) === 0 ? pickAction(s) : acts[Math.floor(rng() * acts.length)];
      E.apply(s, a, rng);
    }
    if (s.winner === 0) won++;
  }
  assert.ok(won >= 18, `${won}/20`);
});

test('가위바위보: 승패 9가지, 비기면 다시, 이긴 쪽이 선', () => {
  const beats = { rock: 'scissors', scissors: 'paper', paper: 'rock' };
  for (const a of E.HANDS) for (const b of E.HANDS) {
    const s = E.newGame({ rps: true, rng: rngOf(1) });
    assert.equal(E.actor(s), null);
    assert.equal(E.throwHand(s, 1, b), true);
    assert.equal(E.throwHand(s, 1, a), false); // 한 번 내면 바꿀 수 없다
    assert.equal(s.rps.rounds.length, 0);
    E.throwHand(s, 0, a);
    if (a === b) {
      assert.equal(s.phase, 'rps');
      assert.deepEqual(s.rps.picks, [null, null]);
      assert.equal(E.throwHand(s, 1, b, 0), false); // 지난 판의 늦은 메시지는 무시
    } else {
      assert.equal(s.first, beats[a] === b ? 0 : 1);
      assert.equal(E.actor(s), s.first);
      assert.equal(s.draft.offer.length, 4);
    }
  }
});

test('가위바위보: 방장의 손은 상대에게 보이지 않는다', () => {
  const s = E.newGame({ rps: true, rng: rngOf(1) });
  E.throwHand(s, 0, 'rock');
  const v = E.publicView(s);
  assert.equal(v.rps.picks[0], 'hidden');
  assert.ok(!JSON.stringify(v).includes('rock'));
  assert.deepEqual(v.wonderPool, []);
});
