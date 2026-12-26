# 7대 불가사의 : 대결

브라우저에서 바로 하는 2인 문명 대결 카드 게임입니다. 빌드 과정이 없는 정적 사이트라 GitHub Pages에 그대로 올릴 수 있습니다.

- **온라인 대결**: 방을 만들고 초대 링크를 보내면 시작됩니다. 새로고침하거나 연결이 끊겨도 이어집니다.
- **컴퓨터와 연습**, **한 기기로 둘이서**

## GitHub Pages로 배포

저장소의 Settings → Pages → Build and deployment에서 Source를 `Deploy from a branch`로, 브랜치와 `/ (root)`를 골라 저장합니다.

## 로컬 실행과 테스트

```bash
npm start   # http://localhost:8080
npm test    # 규칙 엔진 테스트
```

## 구조

| 경로 | 내용 |
|---|---|
| `js/engine.js` | 규칙 엔진 (화면·네트워크와 분리) |
| `js/ai.js` | 연습용 컴퓨터 |
| `js/net.js` | 온라인 연결 |
| `js/view.js`, `js/main.js` | 화면과 진행 |
| `js/data.js`, `assets/` | `tools/build_assets.py`가 에셋 팩에서 생성 |

## 온라인 연결 방식

정적 호스팅에는 서버가 없어서 공개 MQTT 중계 서버 세 곳(EMQX, HiveMQ, Mosquitto)을 동시에 씁니다. 메시지는 방 코드로 암호화되고, 한 곳만 살아 있어도 게임이 진행됩니다. 규칙 처리는 방장의 브라우저가 맡으므로 방장 쪽 탭이 열려 있어야 합니다. 무료 공개 서버라 가용성이 보장되지는 않습니다. 직접 운영하는 서버를 쓰려면 `js/net.js`의 `BROKERS`를 바꾸거나 주소에 `?broker=wss://…`를 붙입니다.

## 라이선스 참고

- 글꼴 Hahmlet: SIL OFL 1.1 (`assets/fonts/OFL.txt`)
- MQTT.js: MIT (`vendor/mqtt-LICENSE.md`)
