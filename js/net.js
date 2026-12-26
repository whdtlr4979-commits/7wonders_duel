// 온라인 대전: 별도 서버 없이 공개 MQTT 중계 서버 여러 곳을 동시에 사용한다.
// - 방장이 규칙 엔진을 돌리고, 손님은 행동을 보내고 상태를 받는다.
// - 모든 메시지는 방 코드에서 만든 키로 암호화한다(AES-GCM). 중계 서버는 내용을 볼 수 없다.
// - 유실/재접속은 짧은 주기의 신호와 seq 비교로 복구한다.
const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const BEAT = 3000;
const AWAY = 11000;

const enc = new TextEncoder();
const dec = new TextDecoder();

export const makeCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => LETTERS[b % LETTERS.length]).join('');
export const cleanCode = (t) => (t || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const uid = () => [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(36)).join('');

async function secrets(code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ancient-rivals/v1'), iterations: 150000 }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = 'ancient-rivals/v1/' + [...bits.slice(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { key, topic };
}

/**
 * 방 채널을 연다. role: 'host' | 'guest'
 * onMessage(msg, from), onStatus({ link, peer }) — link: 중계 연결 수, peer: 상대 접속 여부
 */
export async function openRoom({ code, role, id, onMessage, onStatus, beat }) {
  const { default: mqtt } = await import('../vendor/mqtt.esm.js');
  const { key, topic } = await secrets(code);
  const custom = new URLSearchParams(location.search).get('broker'); // 직접 운영하는 중계 서버를 쓸 때
  const urls = custom ? custom.split(',') : BROKERS;
  const seen = new Set();
  let lastPeer = 0;
  let shown = '';
  let closed = false;

  const clients = urls.map((url) => {
    const c = mqtt.connect(url, { clientId: 'ar_' + uid(), clean: true, keepalive: 30, reconnectPeriod: 2500, connectTimeout: 9000, protocolVersion: 4 });
    c.on('connect', () => c.subscribe(topic, { qos: 0 }, () => { pulse(); status(); }));
    c.on('close', status);
    c.on('error', () => {}); // 한 곳이 막혀도 나머지로 계속 진행
    c.on('message', (_t, data) => receive(data));
    return c;
  });

  function status() {
    if (closed) return;
    const st = { link: clients.filter((c) => c.connected).length, peer: Date.now() - lastPeer < AWAY };
    const k = JSON.stringify(st);
    if (k !== shown) { shown = k; onStatus?.(st); }
  }

  async function receive(data) {
    let env;
    try {
      const buf = new Uint8Array(data);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
      env = JSON.parse(dec.decode(plain));
    } catch { return; } // 우리 방의 메시지가 아님
    if (closed || env.role === role || seen.has(env.n)) return;
    seen.add(env.n);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    if (onMessage(env.m, env.id) !== false) lastPeer = Date.now();
    status();
  }

  async function send(m) {
    if (closed) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ n: uid(), id, role, m }))));
    const out = new Uint8Array(12 + body.length);
    out.set(iv);
    out.set(body, 12);
    for (const c of clients) if (c.connected) c.publish(topic, out, { qos: 0 });
  }

  const pulse = () => { const m = beat(); if (m) send(m); };
  const timer = setInterval(() => { pulse(); status(); }, BEAT);
  const wake = () => { if (!document.hidden) pulse(); };
  document.addEventListener('visibilitychange', wake);

  return {
    send,
    close() {
      closed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      clients.forEach((c) => c.end(true));
    },
  };
}
