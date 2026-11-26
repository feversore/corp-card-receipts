# 휴대폰 테스트 빌드

앱 첫 화면은 기존 소유자 전용 Sites를 엽니다. 최초 실행 시 Sites 소유자 인증이 먼저 나타날 수 있습니다. 회사 로그인·비용청구는 앱 안의 별도 WebView 두 개가 실행합니다. 회사 계정은 휴대폰에서 회사 HTTPS 주소로 입력합니다. 앱 화면에 입력한 비밀번호를 사진 인식 API나 Sites 서버로 전송하지 않습니다. Android는 Android Keystore로 저장 값을 암호화하고 iOS는 기기 전용 Keychain을 사용합니다. 사진과 처리 중인 작업은 해당 기기의 앱 저장소에 유지됩니다.

## Android

Android 9 이상에서 비공개 사이트 첫 화면의 ‘안드로이드 테스트 앱 다운로드’를 선택합니다. 배포한 APK는 TC용 서명본입니다. 자체 재빌드 시 Java JDK, Android SDK Platform 35와 Build Tools 35, zip이 필요합니다. ANDROID_HOME, RECEIPT_KEYSTORE, RECEIPT_SIGN_PASSWORD를 배포 환경에 설정하고 저장소 루트에서 아래 명령을 실행합니다. 같은 앱을 업데이트할 때는 같은 서명 키를 사용합니다.

    bash mobile/android/build.sh
    npm run build

## iOS

Mac의 Xcode에서 mobile/ios/Receipts.xcodeproj를 열고 Receipts 타깃의 Signing & Capabilities에서 사용할 Apple 개발 팀을 선택합니다. 연결한 아이폰을 대상으로 Run하면 기기 테스트 빌드를 설치합니다. TestFlight 배포에는 팀의 배포 서명과 App Store Connect 권한이 필요합니다. 시뮬레이터 빌드는 아래 명령을 사용합니다.

    xcodebuild -project mobile/ios/Receipts.xcodeproj -scheme Receipts -sdk iphonesimulator -configuration Debug build CODE_SIGNING_ALLOWED=NO

## 등록과 복구

앱이 실제 로그인 후 사번과 이름을 확인하면 처음 한 번 카드 앞·뒤 네 자리를 받습니다. 사진 인식과 목록 생성은 비용청구 쓰기와 분리됩니다. 직원이 목록에서 등록을 누르면 사용월 예산을 선택하고 영수증별 행을 작성합니다. Sites의 월별 잠금에는 사용월과 임의 작업 ID만 저장합니다. 직원명·비밀번호·영수증 사진을 잠금 서비스로 전송하지 않습니다.

각 행의 자동 세액과 카드 적용을 확인한 뒤 별도 조회 화면에서 기존 내역이 바뀌었는지 확인합니다. 앱은 저장 시도를 먼저 기록하고 한 번 저장합니다. 재조회한 행·건수·합계가 모두 맞으면 잠금을 해제하고 완료를 표시합니다. 저장 여부가 모호하거나 일부만 확인되면 중복 저장을 막고 재조회만 수행합니다. 이 상태에서 앱 데이터 삭제나 재설치를 하면 기기의 재조회 기록을 잃으므로, 원래 기기에서 결과를 확인합니다. 기기를 분실한 미확정 작업은 관리자가 실제 청구를 대조한 뒤 월 잠금을 복구해야 합니다.

## 검증 범위

기존 Node 테스트와 함께 tests/device.test.js가 휴대폰 공통 코드를 격리된 브라우저에서 실행합니다. 이 테스트는 회사 사이트 주소에 대한 요청을 합성 화면으로 가로채 로그인, 카드 설정, 달력 입력, 저장 후 응답 유실, 중복 없는 재조회를 검증합니다. RECEIPT_TEST_CHROMIUM에 설치된 Chromium 경로를 지정하면 브라우저 테스트를 함께 실행합니다. 운영 인트라넷의 저장 확인 메시지, 저장된 행 번호, iOS·Android 인증 세션 및 촬영은 실기기 인수 대상입니다. 저장 대상과 무관하거나 확인할 수 없는 대화상자는 승인하지 않습니다.
