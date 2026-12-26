// 연습용 컴퓨터 상대: 한 수 앞을 평가하고, 상대의 즉시 승리를 막는다.
import { CARDS } from './data.js';
import { CARD, WONDER, RESOURCES, apply, clone, legalActions, military, other, production, scienceSymbols, score, tradePrice, countColor, shuffle, actor } from './engine.js';

/** 컴퓨터가 엎어진 카드를 훔쳐보지 않도록, 모르는 카드를 임의의 후보로 바꾼다. */
function guess(s) {
  const g = clone(s);
  const known = new Set([...g.discard, ...g.players.flatMap((p) => p.cards), ...g.layout.filter((c) => c.up).map((c) => c.id)]);
  const rest = shuffle(CARDS.filter((c) => !known.has(c.id) && (c.age === g.age || (g.age === 3 && c.color === 'purple'))).map((c) => c.id), Math.random);
  for (const c of g.layout) {
    if (c.up || c.gone) continue;
    const i = rest.findIndex((id) => (CARD[id].color === 'purple') === c.guild);
    if (i >= 0) c.id = rest.splice(i, 1)[0];
  }
  return g;
}

function value(s, p) {
  if (s.phase === 'over') return s.winner === p ? 1e6 : s.winner === 'draw' ? 0 : -1e6;
  const left = 3 - s.age; // 남은 시대: 자원의 가치
  const side = (q) => {
    const sc = score(s, q);
    const { fixed, choices } = production(s, q);
    let v = sc.total - sc.military - sc.coins + Math.min(s.players[q].coins, 14) * 0.45 + Math.max(0, s.players[q].coins - 14) * 0.3;
    for (const r of RESOURCES) v += [0, 2.2, 3.4, 3.9][Math.min(3, fixed[r])] * (0.35 + left * 0.6);
    v += choices.length * (0.8 + left * 1.2);
    for (const r of RESOURCES) if (tradePrice(s, q, r) === 1) v += 0.8 * left + 0.2;
    const n = Object.keys(scienceSymbols(s, q)).length;
    v += [0, 1, 2.2, 4, 8, 16][n] ?? 0;
    v += s.players[q].cards.filter((id) => CARD[id].to).length * 0.7;
    v += countColor(s, q, 'yellow') * 0.3;
    v += s.players[q].tokens.length * 4;
    for (const w of s.players[q].wonders) if (w.built) v += 2;
    return v;
  };
  const m = military(s, p);
  return side(p) - side(other(p)) + Math.sign(m) * (Math.abs(m) * 1.1 + (Math.abs(m) >= 6 ? 6 : 0));
}

function losesNext(s, p) {
  if (s.phase !== 'play' || actor(s) === p) return false;
  return legalActions(s).some((a) => {
    if (a.type === 'discard') return false;
    const t = apply(clone(s), a, Math.random);
    return t.phase === 'over' && t.winner === other(p);
  });
}

export function pickAction(real) {
  const p = actor(real);
  const options = legalActions(real);
  if (options.length === 1) return options[0];
  if (real.phase === 'draft') {
    const worth = (id) => {
      const e = WONDER[id].effects;
      return (e.vp || 0) + (e.extraTurn ? 5 : 0) + (e.coins || 0) * 0.4 + (e.shields || 0) * 2 + (e.resourceChoice ? 3 : 0) + (e.pickDiscardedProgressToken ? 4 : 0) + Math.random() * 3;
    };
    return options.map((a) => [worth(a.id), a]).sort((a, b) => b[0] - a[0])[0][1];
  }
  const s = guess(real);
  const seen = legalActions(s);
  const ranked = (seen.length ? seen : options)
    .map((a) => {
      const t = apply(clone(s), a, Math.random);
      let v = value(t, p) + Math.random() * 0.6;
      if (t.phase === 'play' && t.turn === p && !t.pending.length) v += 4; // 추가 차례
      if (a.type === 'wonder') v += 1.5;
      return { a, v, t };
    })
    .sort((x, y) => y.v - x.v);
  return (ranked.find((r) => !losesNext(r.t, p)) || ranked[0]).a;
}
