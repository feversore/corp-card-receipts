# 구현 인계 · 2026-11-26

개발 기준은 GitHub main의 2c550fed15dae32a11df7619ee719db186a00c75와 development-handoff.ko.md, requirements.ko.md, receipt-final-review.webp다.

**화면과 서버 처리 코드는 구현했으며 실제 인트라넷 연동은 설정 대기 상태다. 실사용 완료 또는 인수 완료가 아니다.** 현재 외부 AI 계정, 상시 실행 브라우저 서버, 인증 후 비용청구 화면의 검증된 선택자가 연결되지 않았다. 이를 연결하기 전에는 실제 로그인·청구가 성공한 것처럼 표시하지 않는다.

## 구현·연결 상태

| 구분 | 구현 | 현재 상태 |
|---|---|---|
| 모바일 화면 | 로그인, 카드 등록, 계정항목 선택, 두 첨부 메뉴, 사진 격자, 업로드, 읽기 전용 목록, 완료·오류·재인증, 설정·초기화 | 최종 16개 화면과 상태에 맞춰 교체 |
| 사진 | 기기 선택기, 원본 OCR, 동일 파일 해시, 직원별 IndexedDB, 초기화 세대 검사, 미인식 제거, 장애 시 보존 | 브라우저 기능 구현. iPhone·Android 실제 선택기는 후속 인수 대상 |
| 인증·보관 | 실제 로그인 결과의 직원 식별자 확인, HttpOnly 쿠키, Sites 사용자 연결, 직원별 자격증명·브라우저 상태 AES-256-GCM 암호화 | 서버 설정 전 비활성. 로그인 전 화면의 입력 요소만 직접 확인 |
| 인식 | 로컬 Tesseract 및 선택 가능한 Azure Document Intelligence v4 영수증 모델 연결부 | 기본값은 로컬 OCR. Azure 키·무료 등급·사진 전송 허용 미설정. 실물 인식률 개선 미검증 |
| 업무 규칙 | 앞자리·직원별 끝자리, 필수값·선택적 세액, 중복 확정·의심, 한국 날짜의 청구 기간 | 목록 생성과 서버 접수에서 적용 |
| 등록 서버 | 영속 작업, 동일 작업 재접수, 미확정 작업 보호, 행 준비·한 번 저장·재조회·합계 차이 비교 | Node 서버·Playwright 어댑터 구현. 실제 비용청구 DOM 연결 필요 |
| 저장 유실 | 저장 시도 기록 선행, 재시도 시 조회 우선, 확정된 일부 저장의 누락만 재시도 | 시험용 연결부로 확인. 실제 저장 완료 신호 확인 필요 |
| 완료 안내 | 검증 후 서버에서 안내 권한을 한 번만 발급, 앱 완료 팝업 | Web Push 구독·발송은 미구현. 허용되지 않은 푸시는 보내지 않음 |

운영 경로에서 예시 계정과 모의 등록으로의 대체 처리를 제거했다. 기존 model.js·mock-intranet.js·storage.js·views.js는 이전 테스트 참고용으로 저장소에 남아 있으며 운영 번들과 Node 정적 경로에서 제공하지 않는다. tests/server.test.js의 FixtureIntranet과 tests/qa-ui.js의 API·인식 결과는 테스트용 모의 연결이다.

## 구성과 실행

Sites에는 모바일 화면과 API 중계 Worker를 배포한다. 기존 Site ID·주소·소유자 전용 접근을 유지한다. Chromium 실행과 SQLite 작업 보관은 별도의 상시 실행 Node 서버가 담당한다. Sites 배포만으로 Node 프로세스가 운영되지는 않는다.

Node.js 24 이상에서:

    npm ci
    npm run check
    npm test
    npm run build
    npm run dev

기본 개발 주소는 http://localhost:3000 이다. /qa-ui.html 및 /qa-ui.html?width=320&text=200 에서는 매번 별도 임시 IndexedDB로 개발 UI 확인을 실행한다. 실제 회사에 접속하지 않는다. 이 경로는 운영 npm start 및 Sites에 포함되지 않는다.

운영 연결 순서:

1. .env.example을 참고해 환경변수를 설정한다. 실제 .env는 git에서 제외한다.
2. 서버에 npx playwright install --with-deps chromium 으로 Chromium을 설치한다.
3. server/intranet.selectors.example.json을 비공개 DATA_DIR에 복사하고 실제 인증된 화면에서 확인한 CSS 선택자를 채운다.
4. node --env-file=.env server/index.js 로 실행한다. HTTPS 역방향 프록시와 재시작 정책을 운영 환경에서 구성한다.
5. 하나의 로컬 데이터 볼륨에 프로세스 한 개만 실행한다. 여러 컨테이너·서버가 SQLite 볼륨을 공유하는 구성은 지원하지 않는다.

Dockerfile도 제공한다. 이번 환경에서 Docker 이미지 빌드·상시 운영은 실행하지 않았다. DATA_DIR 볼륨을 /app/var에 연결하고 Node 사용자에게 쓰기 권한을 부여한다. DB와 암호화 키를 잃으면 중복 방지 기록도 복원할 수 없으므로 각각 백업한다.

### 환경변수

| 이름 | 위치·용도 |
|---|---|
| APP_ORIGIN | Node. 정확한 앱 HTTPS origin. CSRF 검사 |
| DATA_DIR | Node. 비공개 로컬 영속 볼륨 |
| DATA_KEY | Node 비밀값. 무작위 32바이트의 base64. DB와 분리 보관 |
| INTRANET_SELECTORS_FILE | Node. 실환경 선택자 JSON 경로 |
| GATEWAY_KEY | Node 비밀값. Sites의 중계 키와 일치 |
| RECEIPT_SERVER_URL | Sites. 상시 실행 Node 서버의 HTTPS origin |
| RECEIPT_GATEWAY_KEY | Sites 비밀값. Node의 GATEWAY_KEY와 일치 |
| EXTERNAL_RECEIPTS_ALLOWED | Node. 외부 사진 전송 허용 확인 후에만 true |
| AZURE_F0_CONFIRMED | Node. 실제 리소스의 무료 F0 등급 확인 후에만 true |
| AZURE_DOCUMENT_ENDPOINT / AZURE_DOCUMENT_KEY | Node. Azure 리소스 주소 / 비밀 키 |
| AZURE_MONTHLY_PAGE_LIMIT | Node. 기본 450, 최대 500. 잘못된 값이면 요청 차단 |

회사 비밀번호는 실제 연결된 앱 화면에서 입력한다. 채팅·저장소·테스트 파일에 기록하지 않는다. 입력한 아이디 자체를 직원 신원으로 신뢰하지 않고 인증된 페이지의 직원 식별자·청구인을 확인한다.

## 남은 실제 화면 연결

직원용 접속 주소는 `http://world.pionnet.co.kr:8096/`다. 이 주소와 HTTPS 루트 모두 브라우저에서 `https://world.pionnet.co.kr:8096/index.jsp` 로그인 화면을 열었다. 앱은 HTTPS 루트에서 최초 로그인과 재로그인을 시작한다. 로그인 필드는 #login_id, #password이고 로그인 링크도 확인했다. 실제 자격증명 입력과 청구 저장은 하지 않았다.

인증 이후의 직원 식별자·청구인, 비용관리/비용청구 메뉴, 예산·기준월·부서, 청구 영역, 행의 영속 식별자, 입력·자동 계산 필드, 달력, 추가·저장, 청구 합계 위치를 직접 확인해야 한다. 예제 JSON의 null은 의도적인 미확인 값이다. 확인 전 verified는 false로 유지한다.

현재 달력 어댑터는 연·월 select와 날짜 버튼을 전제로 한다. 실제 달력이 다르면 연결부를 해당 구조에 맞게 변경해야 한다. 행의 안정적인 식별자 또는 문서 전체 행을 읽을 수 없는 구조 역시 연결부 보완 대상이다.

saveSettled는 단순한 성공 문구가 아니라 **이번 저장 시도가 서버에서 종료되었다고 판별할 수 있는 변경되는 처리 식별값**이어야 한다. 확인할 수 없으면 null을 유지한다. 전체 목표 행이 정확히 확인되면 완료할 수 있지만, 응답 유실 후 0건·일부 건만 보인다는 사실만으로 누락 행을 다시 저장하지 않는다. 첫 저장의 지연 처리와 재시도가 겹칠 수 있기 때문이다.

다른 PC의 수동 편집과 앱 저장 사이를 사내 화면이 잠금·버전으로 보호하는지도 확인해야 한다. 코드에서는 저장 직전 별도 조회와 저장 후 차이를 검사하지만 사내 시스템 자체의 동시 편집 보장까지 대신할 수 없다.

## 비용·보관

- 유료 서비스 가입이나 유료 AI 호출은 실행하지 않았다. 상시 서버 제공자는 미확정이다.
- 외부 인식은 두 허용 플래그와 키가 모두 있어야 활성화한다. Azure F0 전용 리소스를 사용하고 다른 앱의 사용량까지 포함한 실제 무료 잔여량을 확인해야 한다. 앱 카운터는 다른 앱의 호출을 알 수 없다. 유료 등급으로 자동 전환하는 코드는 없다.
- Azure에는 JPEG/PNG 한 이미지씩 4MB 이하로 요청한다. 월별 요청 수를 먼저 예약하며 한도 초과 시 사진을 기기에 보존한다. 응답 유실 요청은 같은 원본으로 자동 재전송하지 않는다. 완료 결과는 필요 필드만 보관하고 서비스의 결과 삭제 API를 요청한다.
- 로컬 OCR에서는 원본이 서버로 전송되지 않는다. Azure 사용 시에만 원본이 서버 메모리를 거쳐 해당 서비스로 전송된다. 서버 DB에는 사진·OCR 전문을 저장하지 않는다.
- 사진별 ‘다음 달 15일까지’ 자동 정리 정책은 제안 상태이므로 적용하지 않았다. 명시적 삭제·초기화·검증 완료 시 해당 사진을 정리하고, 다른 사용월의 대기 사진은 보존한다. 서버 완료 기록과 미확정 작업은 유지한다.
- 기존 데모 IndexedDB를 삭제하거나 회사 계정으로 자동 이관하지 않는다.

기술 근거: [Azure 영수증 모델](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/receipt?view=doc-intel-4.0.0), [Analyze API](https://learn.microsoft.com/en-us/rest/api/aiservices/document-models/analyze-document?view=rest-aiservices-v4.0%20(2024-11-30)), [Playwright 컨텍스트](https://playwright.dev/docs/api/class-browsercontext), [컨테이너 실행](https://playwright.dev/docs/docker).

## 개발 중 확인 결과

- npm run check 통과.
- 기존 Node 테스트 12개 + 서버 회귀 테스트 18개, 총 30개 통과.
- Chromium 개발 UI 확인 17항목 통과. 390 CSS px 및 320 CSS px·본문 200% 조합. 기기 에뮬레이터가 아닌 제한 너비 컨테이너로 수행했다.
- 메뉴 위치·닫기·Escape 초점, 7장 격자, 업로드/등록 분리, 미인식 제거, 빈 묶음 차단, 초기화 후 늦은 응답 차단을 확인했다.
- 이전 tests/mobile.html은 데모 계정·수기 수정·모의 등록 전용이므로 이번 운영 UI에는 적용하지 않았다. 기존 Node 규칙 테스트는 그대로 유지·실행했다.
- npm run build로 Sites Worker와 19개 정적 자산을 생성했다.
- 실제 로그인·청구 저장·재조회, 실물 AI 정확도, 무료 잔여량, Docker 운영, 실기기 카메라·보조기술은 확인하지 않았다.

정식 검증 시나리오와 실제 계정·실기기 인수 결과 문서는 작성하지 않았다. 요청된 별도 검증 대화창에서 이어간다. 실제 화면 연결과 서버 준비는 인수 전에 남아 있는 개발 작업이다.
