# 대회 파인더 (전부 무료)

구성: 앱(PWA, GitHub Pages) + 자동 검색(GitHub Actions) + 검색 API(Tavily) + 정보 추출 AI(Gemini) + 알림(ntfy)

## 설정 순서 (약 20분)

### 1. GitHub 저장소 만들기
1. github.com 가입/로그인 → New repository → 이름 `contest-finder`, **Public** 선택.
2. 이 폴더의 모든 파일을 저장소에 올리기 (웹에서 "Add file → Upload files"로 폴더 전체 드래그).
   `.github` 폴더는 숨김 폴더라서 안 보일 수 있어요. 압축을 풀고 올릴 때 꼭 포함됐는지 확인하세요.

### 2. 앱 주소 열기 (GitHub Pages)
Settings → Pages → Source: `Deploy from a branch` → Branch: `main` / `(root)` → Save.
1~2분 뒤 `https://<내아이디>.github.io/contest-finder/` 주소가 생겨요.

### 3. 무료 API 키 받기
- **Tavily** (웹 검색): tavily.com 가입 → API Key 복사. 매달 무료 크레딧이 있어요.
- **Gemini** (정보 추출): aistudio.google.com → Get API key. 무료 구간에 사용량 제한이 있어요.
  모델 이름이 바뀌어 오류가 나면 저장소 Variables에 `GEMINI_MODEL`을 추가하고 AI Studio에 표시된 무료 모델명을 넣으세요(기본값은 `gemini-2.5-flash`).

### 4. 알림 받기 (ntfy)
1. 폰에 **ntfy** 앱 설치(안드로이드/iOS 모두 있음).
2. 남이 추측하기 어려운 주제 이름을 정하세요. 예: `contest-jiseop-8f3k2x`
3. 앱에서 `+` → 그 이름으로 구독.

### 5. 저장소에 키 등록
저장소 Settings → Secrets and variables → Actions
- **Secrets** 탭 → New repository secret 3개: `TAVILY_API_KEY`, `GEMINI_API_KEY`, `NTFY_TOPIC`(위에서 정한 이름)
- **Variables** 탭 → New repository variable: `PREFS_JSON`
  값은 앱 ⚙️ 설정에서 저장하면 나오는 JSON을 복사해서 붙여 넣기.
  (예: `{"fields":["공학/로봇","우주/항공"],"age":"16","countries":["Global","한국"]}`)

### 6. 첫 실행
저장소 Actions 탭 → "대회 자동 검색" → Run workflow. 몇 분 뒤 `data/contests.json`이 채워지고 앱에 대회가 보여요.
이후엔 매일 한국시간 07:00, 19:00에 자동으로 돌아가요.

### 7. 폰/컴퓨터에 앱으로 설치
- **안드로이드:** Chrome으로 앱 주소 접속 → 메뉴 → "앱 설치" (또는 홈 화면에 추가).
- **아이폰:** Safari로 접속 → 공유 버튼 → "홈 화면에 추가".
- **컴퓨터:** Chrome/Edge 주소창 오른쪽의 설치 아이콘.

## 알아둘 점
- 정보는 AI가 뽑은 것이라 틀릴 수 있어요. 신청 전에 항상 원문을 확인하세요.
- 저장소가 Public이라 수집된 대회 목록은 누구나 볼 수 있어요. API 키, 알림 주제, 관심사 설정은 Secrets/Variables라 공개되지 않아요.
- 저장소에 60일 넘게 활동이 없으면 GitHub이 예약 실행을 멈출 수 있어요. 멈추면 Actions 탭에서 다시 켜면 돼요.
- 무료 한도와 정책은 바뀔 수 있어요.
