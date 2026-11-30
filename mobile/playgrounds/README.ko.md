# 파이언넷 비용청구 · iPad 개발과 iPhone 테스트

## iPad에서 시작하기

파일 앱에서 배포 ZIP을 눌러 압축을 풀고 `Receipts-iPad-v3.swiftpm`을 Swift Playgrounds로 연다. 상단 ▶︎ 버튼으로 별도 앱 창을 실행한다. 이 프로젝트에는 전체 소스와 회사 아이콘이 들어 있다. 최초 실행에 코드 복사나 개발자 팀 선택은 필요하지 않다.

1. 회사 인트라넷에 접속 가능한 네트워크에서 아이디와 비밀번호를 입력하고 로그인한다. 실제 직원 정보가 확인되면 카드 등록 화면이 열린다.
2. 카드 앞과 뒤 네 자리를 차례로 입력한다. 등록 버튼이 활성화되는지, 외장 키보드로 지우기·재입력이 되는지 확인한다. 외장 키보드를 분리한 뒤 화면 키보드로도 확인한다. 뒤 번호가 0으로 시작하는 카드는 설정 화면에서 0이 보이는지 확인한다.
3. 중식대 옆 ＋에서 카메라·사진·파일을 각각 열어 본다. 사진 화면에서 삭제·추가를 확인하고 앱을 다시 열어 등록 홈과 항목별 복귀를 확인한다. 이미 카드 설정을 마친 기기는 등록 홈에서 설정 → 카드 수정을 열 수 있다.
4. 판독을 처음 시도할 때 기기 코드가 나오면 기존 관리자 화면에서 승인한다. 이 빌드는 결제 상태를 확인하기 전이므로 실제 영수증 판독 요청을 보내지 않는다.

## 수정할 파일

| 파일 | 역할 |
| --- | --- |
| `ReceiptPlayground.swift` | SwiftUI 앱 시작점과 이 빌드의 판독 허용 기한 |
| `AccountEntry.swift` | 로그인, 카드 앞뒤 네 자리, 키보드 포커스 및 입력 |
| `ReceiptController.swift` | 앱 화면과 인트라넷 화면 연결, Keychain, 기기 세션, 카메라 권한 |
| `ReceiptImagePicker.swift` | 사진 보관함 및 파일 가져오기 |
| `ReceiptDriver.swift` | Android 배포본과 같은 인트라넷 동작 및 설정을 불러옴 |
| `Client/index.html` | 휴대폰에 포함된 세 화면, 판독·등록·복구, 4:5 카메라 |
| `Client/intranet.js`, `Client/pionworld.json` | 배포 APK의 인트라넷 처리 코드와 화면 필드 정의 |
| `Package.swift`, `Assets.xcassets` | 앱 이름, 권한, 아이콘과 패키지 구성 |

## 비용과 iPhone 설치

`ReceiptCreditWindow.verifiedUntil`의 초기값은 `nil`이다. 승인된 기기라도 현재 빌드에서는 유료 판독 요청을 보내지 않는다. 이 값은 배포본 단위의 차단 장치다. API 잔액·실제 한도·자동 결제 상태를 조회하거나 금액 한도를 집행하지 않는다. 실제 판독 테스트는 기존 Personal 조직의 최신 잔액, 만료 시각과 추가 결제 없이 사용할 수 있는 범위를 확인한 뒤 진행한다.

이미 이용 가능한 Apple Developer Program 팀이 있으면 iPad의 앱 설정에서 팀과 번들 식별자를 확인하고 App Store Connect에 업로드한다. 처리된 빌드를 TestFlight 내부 테스트 그룹에 추가하고 iPhone 16 Pro에서 TestFlight 초대를 수락한다. 팀이 없다면 신규 멤버십에는 연회비가 발생한다. Apple의 개인 기기 무료 서명 경로에는 Mac의 Xcode가 필요하다.

- [iPad에서 앱 실행](https://support.apple.com/ko-kr/guide/playgrounds-ipad/itc650868b1f/ipados)
- [iPad에서 App Store Connect에 업로드](https://support.apple.com/ko-kr/guide/playgrounds-ipad/itc65b2d9a15/ipados)
- [Apple Developer 멤버십 비교](https://developer.apple.com/kr/programs/)
- [TestFlight 내부 테스터 추가](https://developer.apple.com/kr/help/app-store-connect/test-a-beta-version/add-internal-testers/)

## 구현 기준과 검증

GitHub main `8e34de4`의 iOS 소스와 과거 전달본 `Receipts-iPad-v2.swiftpm`을 확인했다. 공통 로직 기준은 실제 배포 성공을 확인한 Sites v41 소스 `8e745fd`이다. 해당 소스 작업본의 배포용 APK와 iOS 패키지에서 인트라넷 처리 코드·화면 설정의 SHA-256이 일치했다. 이미 직원 휴대폰에 설치된 APK의 버전은 기기에서 별도로 확인해야 한다.

저장소 루트에서 Chromium 실행 경로를 `RECEIPT_TEST_CHROMIUM`에 지정하고 다음 명령을 실행한다.

```sh
node --test tests/ios-playgrounds.test.js
```

자동 테스트는 가상 직원, 카메라 영상, 영수증 응답을 사용한다. iPad 키보드, Apple SDK 빌드, iPhone 실물 촬영·인식·비용청구는 실기기 인수 항목이다. 인트라넷 저장 검증은 사용자가 이력에서 직접 등록을 선택한 실제 청구 건으로 진행한다.
