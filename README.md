# CODESPY — Legacy System Analyzer v1.0.0

> 레거시 Java 시스템(JSP → Spring MVC → Service → Oracle DB)의 전체 의존성 체인을 자동으로 분석하는 데스크탑 도구입니다.

**내담씨앤씨 ICT사업부**

---

## 주요 기능

| 기능 | 설명 |
|------|------|
| **Java 인라인 SQL 파싱** | Service 소스 내 패턴 1~7 전체 탐지 (String 할당, 연결, StringBuilder, 동적 분기, 상수 참조, JdbcTemplate, 메서드 분리) |
| **JSP URL 추출** | form action, $.ajax, fetch, JSTL `<c:url>`, href, JS 네비게이션 |
| **Controller 파싱** | @GetMapping/@PostMapping 등 5종 어노테이션, 서비스 호출 탐지 |
| **의존성 체인** | JSP → Controller → Service → SQL 전체 경로 자동 연결 |
| **플로우 차트** | React Flow 기반 시각적 의존성 그래프 |
| **AI SQL 분석** | Ollama 로컬 LLM으로 SQL 목적·리스크·최적화 스트리밍 분석 |
| **Excel Export** | 엔드포인트/SQL/테이블/미매핑 4개 시트 xlsx 저장 |
| **SQLite 캐시** | 재분석 없이 이전 결과 즉시 조회 |

---

## 설치 방법

### 사용자 설치 (Windows EXE)

1. [Releases](../../releases) 에서 최신 `CODESPY-Setup-x.x.x.exe` 다운로드
2. 설치 마법사 실행 (기본 설치 경로: `C:\Program Files\CODESPY`)
3. 바탕화면 단축아이콘 또는 시작 메뉴의 **CODESPY** 실행

> **AI 분석 기능 사용 시:** [Ollama](https://ollama.ai) 설치 후 원하는 모델을 다운로드하세요.
> ```
> ollama pull qwen2.5:14b
> ```

### 개발 환경 설정

**사전 요건:**
- Node.js 18+
- Python 3.11+
- Git

```bash
# 1. 저장소 클론
git clone <repository-url>
cd ND_260426_01

# 2. Node 패키지 설치
npm install

# 3. Python 의존성 설치
pip install -r python/requirements.txt

# 4. 개발 서버 실행
npm run dev
```

---

## 사용 방법

### 1. 분석 설정

앱 실행 후 **설정** 탭에서:

1. **소스 폴더** — 분석할 레거시 프로젝트의 루트 폴더 선택 (JSP, Java, WEB-INF 포함 루트)
2. **Ollama URL** — 기본값 `http://localhost:11434` 유지 (Ollama 미사용 시 무시)
3. **Ollama 모델** — 설치된 모델 자동 조회, 드롭다운에서 선택
4. **분석 시작** 버튼 클릭

### 2. 분석 진행

진행 화면에서 5단계 분석 상태를 실시간으로 확인할 수 있습니다:

| 단계 | 내용 |
|------|------|
| 파일 스캔 | .java / .jsp 파일 목록 수집 |
| Java SQL 파싱 | Service 인라인 SQL 추출 (패턴 1~7) |
| JSP URL 추출 | 모든 JSP에서 URL 참조 수집 |
| Controller 파싱 | @RequestMapping 계열 어노테이션 파싱 |
| 의존성 체인 연결 | JSP → Controller → Service → SQL 매핑 |

### 3. 결과 탐색

분석 완료 후 4개 탭으로 결과를 확인합니다:

#### 엔드포인트 탭
- 좌측 목록에서 URL 선택 → 우측에 상세 정보 표시
- **검색창**: URL, 테이블명, SQL 키워드로 실시간 필터
- 각 SQL 카드의 **AI 버튼**: Ollama로 SQL 목적·리스크·최적화 분석

#### 테이블 역추적 탭
- 특정 DB 테이블을 사용하는 모든 엔드포인트를 역방향으로 조회

#### 플로우 차트 탭
- 엔드포인트를 선택하면 JSP → Controller → Service → SQL 노드 그래프 시각화
- 확대/축소, 미니맵 지원

#### 미매핑 탭
- Controller가 없는 JSP URL 목록
- JSP에서 참조되지 않는 Controller 목록

### 4. Excel 내보내기

헤더의 **📊 Excel** 버튼 클릭 → 4개 시트 xlsx 파일 자동 저장:

| 시트 | 내용 |
|------|------|
| 엔드포인트 | URL, HTTP 메서드, Controller, SQL 수, 관련 테이블 |
| SQL 목록 | 전체 SQL 전문, DML 유형, 패턴, 파싱 상태 |
| 테이블 역추적 | 테이블별 사용 엔드포인트 목록 |
| 미매핑 목록 | Controller 미연결 JSP URL, JSP 미참조 Controller |

---

## 개발자 가이드

### 프로젝트 구조

```
ND_260426_01/
├── src/
│   ├── main/index.ts           — Electron 메인 프로세스 (IPC, Python 실행)
│   ├── preload/index.ts        — contextBridge (electronAPI)
│   └── renderer/src/
│       ├── App.tsx             — 루트 컴포넌트 (설정/진행/결과 뷰 전환)
│       ├── components/
│       │   ├── SettingsPanel.tsx   — 분석 설정 UI
│       │   ├── ProgressView.tsx    — 실시간 진행 상태
│       │   ├── ResultView.tsx      — 결과 4탭 메인
│       │   ├── FlowView.tsx        — React Flow 의존성 차트
│       │   └── AiPanel.tsx         — Ollama AI 분석 모달
│       └── utils/
│           └── ExcelExport.ts      — xlsx 내보내기
└── python/
    ├── main.py                 — CLI 진입점 (--phase 1/2/3)
    ├── engine/
    │   ├── java_analyzer.py    — 패턴 1~7 Java AST 파서
    │   ├── processor.py        — 병렬 배치 프로세서 (ThreadPoolExecutor)
    │   ├── sql_meta.py         — SQL 메타데이터 추출
    │   ├── jsp_parser.py       — JSP URL 추출
    │   ├── controller_parser.py— Spring MVC Controller 파서
    │   ├── chain_builder.py    — 의존성 체인 연결
    │   └── cache.py            — SQLite 결과 캐시
    └── tests/                  — 91개 pytest 테스트
        ├── test_extractor.py   — Phase 2 단위 테스트 (30개)
        ├── test_phase3.py      — Phase 3 단위 테스트 (39개)
        └── test_e2e.py         — E2E 통합 테스트 (22개)
```

### 빌드

```bash
# 개발 서버
npm run dev

# 프로덕션 Electron 빌드
npm run build

# Python EXE 번들 (PyInstaller)
# — python/ 폴더에서 실행
build_engine.bat

# Windows NSIS 설치 파일 (python/dist/codespy_engine.exe 빌드 후)
npm run dist:win
```

### 테스트

```bash
# 전체 테스트 (91개)
cd python && python -m pytest tests/ -v

# Phase별 테스트
python -m pytest tests/test_extractor.py -v   # Phase 2 (30개)
python -m pytest tests/test_phase3.py -v      # Phase 3 (39개)
python -m pytest tests/test_e2e.py -v         # E2E (22개)
```

### CLI 직접 실행

```bash
# Phase 1 — 파일 스캔
python python/main.py --source C:\path\to\project --phase 1

# Phase 2 — Java SQL 파싱
python python/main.py --source C:\path\to\project --phase 2

# Phase 3 — 전체 의존성 체인
python python/main.py --source C:\path\to\project --phase 3

# Ollama 모델 지정
python python/main.py --source C:\path\to\project --phase 3 \
  --ollama-url http://localhost:11434 --model qwen2.5:14b
```

---

## 지원 환경

| 항목 | 최소 | 권장 |
|------|------|------|
| OS | Windows 10 64-bit | Windows 11 64-bit |
| RAM | 8 GB | 16 GB+ |
| 저장공간 | 500 MB (앱) | 10 GB+ (Ollama 모델 포함) |
| Java 소스 버전 | Java 8 | Java 8 ~ 17 |
| Spring 버전 | Spring 3.x | Spring 3.x ~ 5.x |
| Ollama (선택) | v0.3.0+ | 최신 버전 |

---

## 알려진 제한사항

| 상황 | 처리 방식 |
|------|----------|
| 10 MB 이상 Java 파일 | 자동 스킵 + `[FILE_TOO_BIG]` 기록 |
| EUC-KR 인코딩 파일 | chardet 자동 감지 후 처리 |
| Java 9+ 문법 일부 | javalang 0.13.0 한계, regex 폴백 처리 |
| iBatis/MyBatis XML SQL | 현재 버전 미지원 (v1.2 예정) |
| 30초 이상 처리 파일 | 타임아웃 스킵 + `[TIMEOUT]` 기록 |
| Ollama 미실행 | AI 분석 비활성화, 정적 분석만 동작 |

---

*CODESPY v1.0.0 — 내담씨앤씨 ICT사업부*
