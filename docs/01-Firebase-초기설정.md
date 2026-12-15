# 1. Firebase 초기 설정

무료 요금제(Spark)로 충분합니다. **결제 수단을 등록하거나 Blaze로 올릴 필요가 없습니다.**

## 1-1. 프로젝트 만들기

1. https://console.firebase.google.com 에서 **프로젝트 추가**를 누릅니다.
2. 이름 예: `honorific-memory`. Google 애널리틱스는 꺼도 됩니다.
3. 만들어지면 왼쪽 위 톱니바퀴 → **프로젝트 설정**에서 **프로젝트 ID**를 확인해 둡니다.

## 1-2. 웹 앱 등록 (브라우저용 설정값)

1. 프로젝트 설정 → 일반 → **내 앱** → 웹(`</>`) 아이콘.
2. 앱 닉네임 입력, Firebase 호스팅은 체크하지 않습니다(호스팅은 Vercel 사용).
3. 표시되는 `firebaseConfig`에서 아래 값을 `.env.local`(로컬) 및 Vercel 환경변수에 넣습니다.

| firebaseConfig | 환경변수 |
| --- | --- |
| apiKey | `VITE_FIREBASE_API_KEY` |
| authDomain | `VITE_FIREBASE_AUTH_DOMAIN` |
| databaseURL | `VITE_FIREBASE_DATABASE_URL` (1-3에서 DB를 만든 뒤 생김) |
| projectId | `VITE_FIREBASE_PROJECT_ID` |
| appId | `VITE_FIREBASE_APP_ID` |

이 값들은 브라우저에 공개되어도 되는 값입니다. 데이터 보호는 보안 규칙과 서버 API가 합니다.

## 1-3. Realtime Database 만들기

1. 왼쪽 메뉴 **빌드 → Realtime Database → 데이터베이스 만들기**.
2. 위치: **싱가포르(asia-southeast1)** 를 고릅니다. 한국에서 가장 가깝고, Vercel 함수 지역(`sin1`)과 같은 곳입니다.
3. 보안 규칙 시작 모드: **잠금 모드**로 시작합니다. (테스트 모드 = 전체 공개이므로 쓰지 않습니다.)
4. 만들어진 주소(예: `https://honorific-memory-default-rtdb.asia-southeast1.firebasedatabase.app`)를
   `VITE_FIREBASE_DATABASE_URL`과 `FIREBASE_DATABASE_URL` 두 곳에 똑같이 넣습니다.

## 1-4. 보안 규칙 올리기

저장소의 `database.rules.json`이 실제 규칙입니다. 둘 중 한 방법을 씁니다.

**방법 A. 콘솔에 붙여넣기**

Realtime Database → **규칙** 탭 → 내용을 모두 지우고 `database.rules.json` 내용을 붙여넣기 → **게시**.

**방법 B. Firebase CLI**

```bash
npx firebase login
```

```bash
npx firebase deploy --only database --project <프로젝트ID>
```

규칙을 바꾼 뒤에는 꼭 다시 게시하세요. 규칙의 요약은 [06-보안-데이터구조-요금.md](06-보안-데이터구조-요금.md)에 있습니다.

## 1-5. 서비스 계정 키 (서버 전용 비밀값)

Vercel 함수가 Admin SDK로 트랜잭션을 하려면 서비스 계정 키가 필요합니다.

1. 프로젝트 설정 → **서비스 계정** 탭 → Firebase Admin SDK → **새 비공개 키 생성** → JSON 파일 다운로드.
2. 파일을 base64 한 줄로 바꿉니다.

macOS / Linux:

```bash
base64 -i service-account.json | tr -d '\n'
```

Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("service-account.json"))
```

3. 나온 긴 문자열을 Vercel 환경변수 `FIREBASE_SERVICE_ACCOUNT_BASE64`에 넣습니다.
4. `FIREBASE_PROJECT_ID`에 프로젝트 ID를 넣습니다.

> **주의**
> - JSON 키 파일을 프로젝트 폴더에 두거나 GitHub에 올리지 마세요. `.gitignore`가 `service-account*.json`,
>   `*-firebase-adminsdk-*.json`, `.env*`를 막고 있지만, 가장 안전한 방법은 다운로드 폴더에서 바로 변환하고 파일을 지우는 것입니다.
> - 이 값에는 절대 `VITE_` 접두사를 붙이지 마세요. `VITE_`가 붙은 값은 브라우저 코드에 그대로 들어갑니다.
> - 키가 노출되었다면 서비스 계정 탭에서 해당 키를 삭제(폐기)하고 새로 만드세요.

## 1-6. 확인

- Realtime Database → 데이터 탭이 비어 있는 것이 정상입니다. 방을 만들면 `rooms`, `roomCodes` 등이 생깁니다.
- 규칙 탭 → **규칙 플레이그라운드**에서 비로그인 상태로 `/` 읽기를 시뮬레이션하면 **거부**되어야 합니다.
