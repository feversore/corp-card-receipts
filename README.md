# 법인카드 영수증 처리

[앱](https://corp-card-receipts-demo.feversore.chatgpt.site/) · [구현 상태·실행 방법](docs/implementation-status.ko.md) · [개발 인계](docs/development-handoff.ko.md) · [상세 요건](docs/requirements.ko.md) · [최종 16개 화면 시안](docs/receipt-final-review.webp)

모바일에서 영수증을 촬영·선택하고, 인식한 목록에서 직원이 인트라넷 등록을 실행합니다. 업로드는 목록 생성까지 수행하며 비용청구 쓰기는 실행하지 않습니다.

**현재는 화면·서버 코드 구현 및 실연동 설정 대기 상태입니다. 실제 사용 완료 상태가 아닙니다.** 회사 계정으로 실제 로그인해 비용청구의 메뉴·예산·입력칸을 확인하고 기본 설정에 반영했습니다. 현재 Sites에 자동화 서버를 배포·연결해야 하며 실청구 저장·재조회는 인수 검증 대상으로 남아 있습니다. 외부 AI는 Azure F0 연결부를 제공하며 키·무료 등급·사진 전송 허용이 설정되기 전에는 활성화하지 않습니다. 서버가 없을 때 모의 로그인이나 모의 청구 성공을 표시하지 않습니다.

## 실행

Node.js 24 이상에서 다음 순서로 실행합니다.

    npm ci
    npm run check
    npm test
    npm run build
    npm run dev

개발 화면은 http://localhost:3000, 시험용 UI는 /qa-ui.html 입니다. 시험용 페이지는 합성 이미지와 모의 연결을 사용하며 회사에 접속하지 않습니다. 운영은 .env.example을 참고해 설정한 뒤 node --env-file=.env server/index.js 로 실행합니다. 휴대폰 카메라 사용에는 HTTPS가 필요합니다.

## 구성

- dist/app.js, style.css, local.js: 모바일 UI와 직원별 사진 묶음.
- dist/rules.js: 카드·필수값·중복·기간·저장 결과 대조.
- server/service.js, store.js: 암호화 데이터와 영속 등록 작업.
- server/intranet.js: 실제 화면을 조작하는 Playwright 연결부. server/pionworld.json에서 확인된 메뉴·입력칸을 읽습니다.
- server/azure.js: 무료 범위 확인 후 사용하는 외부 이미지 인식 연결부.
- server/site-proxy.js: Sites의 기존 인증 경계를 유지하는 API 중계.

기존 데모의 model.js·mock-intranet.js 등은 이전 규칙 테스트 참고용이며 운영 경로에 포함하지 않습니다. 환경변수, 테스트 결과와 남은 개발 항목은 [구현 인계](docs/implementation-status.ko.md)에 기록했습니다.
