# 3. Vercel 배포

Hobby(무료) 요금제로 배포합니다. 이 앱은 Vercel 함수 2개(`/api/rpc`, `/api/cron`)만 쓰므로 Hobby 한도(함수 12개) 안입니다.

## 3-1. 프로젝트 가져오기

1. 이 저장소를 GitHub에 올립니다.
2. https://vercel.com/new → 저장소 **Import**.
3. Framework Preset은 **Vite**로 자동 인식됩니다. 빌드 명령·출력 폴더는 `vercel.json`에 있으니 그대로 둡니다.
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Node.js 버전: 20 이상(프로젝트 Settings → General)

## 3-2. 환경변수

Settings → **Environment Variables**에 아래를 넣습니다. Production과 Preview 모두 체크하세요.

| 이름 | 값 | 공개 여부 |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | 웹 앱 apiKey | 공개 가능 |
| `VITE_FIREBASE_AUTH_DOMAIN` | `프로젝트ID.firebaseapp.com` | 공개 가능 |
| `VITE_FIREBASE_DATABASE_URL` | Realtime Database 주소 | 공개 가능 |
| `VITE_FIREBASE_PROJECT_ID` | 프로젝트 ID | 공개 가능 |
| `VITE_FIREBASE_APP_ID` | 웹 앱 appId | 공개 가능 |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | 서비스 계정 JSON의 base64 | **비밀** |
| `FIREBASE_DATABASE_URL` | Realtime Database 주소 | 서버 전용 |
| `FIREBASE_PROJECT_ID` | 프로젝트 ID | 서버 전용 |
| `CRON_SECRET` | 아무 긴 임의 문자열(예: 비밀번호 생성기 32자) | **비밀** |
| `TEACHER_EMAIL_ALLOWLIST` | (선택) 선생님 이메일 허용 목록 | 서버 전용 |

`VITE_USE_EMULATORS`는 Vercel에 넣지 않습니다.

환경변수를 바꾼 뒤에는 **Deployments → 최신 배포 → Redeploy**를 해야 반영됩니다.
(`VITE_` 값은 빌드할 때 화면 코드에 들어가기 때문입니다.)

## 3-3. 함수 지역

`vercel.json`에 `"regions": ["sin1"]`(싱가포르)이 들어 있습니다. Firebase DB(asia-southeast1)와 같은 곳이라
카드 판정 왕복 시간이 짧습니다. Hobby 요금제에서도 지역 1개 지정은 무료입니다.

## 3-4. 오래된 방 자동 정리 (Cron)

`vercel.json`의 Cron이 **매일 18:00 UTC(한국 새벽 3시)** 에 `/api/cron`을 호출해,
만료 시각(마지막 게임 시작 후 24시간)이 지난 방과 관련 데이터를 지웁니다.

- Vercel이 `Authorization: Bearer <CRON_SECRET>` 헤더를 자동으로 붙여 호출합니다. `CRON_SECRET`이 없으면 Cron 요청은 거부됩니다.
- Hobby 요금제는 Cron을 하루 1회까지만 허용하므로 이 설정이 한도 안입니다.
- 선생님이 수업 후 "방 삭제"를 누르면 그 자리에서 바로 지워집니다.

## 3-5. 배포 후 확인

1. `https://<프로젝트>.vercel.app/teacher`에서 로그인 → 방 만들기.
2. 휴대폰으로 QR을 찍어 학생으로 참여.
3. Firebase Authentication → 승인된 도메인에 Vercel 주소가 있는지 확인(Google 로그인 오류 `auth/unauthorized-domain`이 나면 여기 문제).
4. 방을 만들었는데 "서비스 계정 환경변수가 없습니다" 같은 오류가 나면 서비스 계정 환경변수와 Redeploy 여부를 확인합니다.
   Vercel → 프로젝트 → **Logs**에서 `/api/rpc` 오류 메시지를 볼 수 있습니다.

## 3-6. CLI로 배포하고 싶다면

```bash
npx vercel link
```

```bash
npx vercel env pull .env.local
```

```bash
npx vercel --prod
```
