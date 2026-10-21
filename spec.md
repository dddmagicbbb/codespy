# CODESPY — 시스템 사양서

> 버전: 1.0.0 | 작성일: 2026-04-28 | 대상: Legacy Java 프로젝트 분석 도구

---

## 1. 제품 개요

**CODESPY**는 WebSquare/JSP 프론트엔드 + Spring(Anyframe) 백엔드 + MyBatis XML 기반의 레거시 Java 프로젝트 소스코드를 정적 분석하여, URL → Controller → Service → SQL 의존성 체인을 자동으로 추출하고 시각화하는 데스크톱 분석 도구입니다.

### 주요 목적

- 레거시 시스템의 **엔드포인트–DB 테이블 연관 관계** 자동 추출
- **프로그램 사양서 AI 자동 생성** (Ollama LLM 연동)
- 분석 결과 **Excel 내보내기** 및 **이력 관리**

---

## 2. 기술 스택

### 프론트엔드 (Electron 앱)

| 구분 | 기술 | 버전 |
|------|------|------|
| 런타임 | Electron | 28.x |
| UI 프레임워크 | React | 18.x |
| 언어 | TypeScript | 5.x |
| 빌드 도구 | electron-vite | 2.x |
| 스타일링 | Tailwind CSS | 3.x |
| 플로우 차트 | @xyflow/react | 12.x |
| Excel 내보내기 | xlsx | 0.18.x |
| 패키징 | electron-builder | 24.x (NSIS) |

### 백엔드 (Python 분석 엔진)

| 구분 | 기술 | 버전 |
|------|------|------|
| 언어 | Python | 3.13.x |
| Java AST 파싱 | javalang | - |
| SQL 파싱 | sqlparse | - |
| 인코딩 탐지 | chardet | - |
| DB 캐시 | SQLite3 (내장) | - |
| 배포 포맷 | PyInstaller 단일 EXE | 6.x |

### AI 연동

| 구분 | 내용 |
|------|------|
| LLM 서버 | Ollama (로컬, http://localhost:11434) |
| API | /api/generate (스트리밍) |
| 권장 모델 | qwen2.5:14b, llama3.1:8b, mistral:7b |
| 인터넷 불필요 | 완전 오프라인 동작 |

---

## 3. 시스템 아키텍처

```
┌─────────────────────────────────────────────────────────────┐
│  Electron 앱 (Renderer Process)                             │
│                                                             │
│  SettingsPanel ─┐                                           │
│  HistoryPanel  ─┤──→  App.tsx (상태 관리)                   │
│  ProgressView  ─┤       │                                   │
│  ResultView    ─┘       │                                   │
│    ├─ EndpointDetail    │                                   │
│    │    ├─ AiPanel      │                                   │
│    │    └─ SpecPanel ───┼──→ Ollama API (로컬 HTTP)         │
│    ├─ TableView         │                                   │
│    ├─ FlowView          │                                   │
│    └─ UnmatchedView     │                                   │
└──────────────────────── │ ───────────────────────────────────┘
                          │ IPC (contextBridge)
┌──────────────────────── │ ───────────────────────────────────┐
│  Electron Main Process  │                                   │
│                         │                                   │
│  ipcMain.handle:        │                                   │
│  - dialog:openFolder    │                                   │
│  - python:run  ─────────┼──→ codespy_engine.exe (subprocess)│
│  - python:kill          │       │                           │
│  - python:stdout/stderr │       │ stdout 스트리밍            │
│  - history:getAll/add/  │       ▼                           │
│    remove  ─────────────┼──→ codespy_history.json           │
└─────────────────────────┼───────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────┐
│  Python 분석 엔진 (codespy_engine.exe)                      │
│                                                             │
│  main.py                                                    │
│  ├─ Phase 1: 파일 스캔 + 인코딩 추정                        │
│  ├─ Phase 2: Java 인라인 SQL 파서                           │
│  ├─ Phase 3: 전체 분석 (WebSquare/JSP+Controller+MyBatis)   │
│  └─ Phase load: SQLite 캐시 즉시 로드                       │
│                                                             │
│  engine/                                                    │
│  ├─ websquare_parser.py  (WebSquare XML URL 추출)           │
│  ├─ jsp_parser.py        (JSP URL 추출)                     │
│  ├─ controller_parser.py (Spring @RequestMapping 파싱)      │
│  ├─ mybatis_parser.py    (MyBatis XML SQL 추출)             │
│  ├─ chain_builder.py     (URL→Controller→SQL 체인 연결)     │
│  ├─ java_analyzer.py     (Java 인라인 SQL 분석)             │
│  ├─ processor.py         (병렬 처리 오케스트레이터)          │
│  ├─ sql_meta.py          (SQL 테이블/컬럼 메타 추출)        │
│  ├─ cache.py             (SQLite 캐시 read/write)           │
│  └─ utils.py             (파일 읽기 유틸)                   │
│                                                             │
│  캐시: {source_dir}/.codespy/cache.db (SQLite)             │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. 분석 대상 아키텍처

```
WebSquare XML / JSP
      │  URL 호출 (w2.Ajax.call, w2.Form.submit, service=, url= 등)
      ▼
Spring Controller (@Controller, @RequestMapping, @GetMapping, @PostMapping)
  ※ Anyframe 프레임워크 호환 (표준 Spring 어노테이션 사용)
      │  서비스 의존성 (@Autowired bean.method() 호출)
      ▼
Service / Mapper (Spring Bean)
      │
      ▼
MyBatis XML Mapper
  ├─ <select>, <insert>, <update>, <delete>
  ├─ 동적 SQL: <if>, <foreach>, <choose>, <trim>, <where>, <set>
  └─ 파라미터: #{param}, ${param} → ? 치환
      │
      ▼
Oracle DB (테이블 추출)
```

---

## 5. 화면 구성 및 기능

### 5.1 헤더 / 네비게이션 (`App.tsx`)

| 탭 | 설명 |
|----|------|
| 설정 | 소스 폴더 선택, Ollama 설정, 분석 시작 |
| 분석 이력 | 이전 분석 결과 목록 조회/재분석/삭제 |
| 결과 보기 | 분석 완료 후 활성화, 엔드포인트 수 배지 표시 |

### 5.2 설정 패널 (`SettingsPanel.tsx`)

- **소스 루트 폴더** 선택 (OS 폴더 선택 다이얼로그)
- **Ollama 서버 URL** 입력 (기본값: http://localhost:11434)
- **LLM 모델 선택** — Ollama 연결 시 자동으로 모델 목록 조회
- Ollama 연결 상태 표시 (idle / checking / online / offline)
- 분석 옵션 체크박스 표시 (현재 UI 전용, 고정값)
- **분석 시작** 버튼 (소스 폴더 선택 시 활성화)

### 5.3 진행 뷰 (`ProgressView.tsx`)

- `cacheOnly=false` (일반 분석): `--phase 3` 인수로 Python 엔진 실행
- `cacheOnly=true` (캐시 조회): `--phase load` 인수로 캐시 즉시 로드
- 실시간 stdout 스트리밍 로그 터미널 표시 (색상 구분)
- 5단계 진행 타임라인: 파일 스캔 → Java SQL 파싱 → JSP URL 추출 → Controller 파싱 → 의존성 체인 연결
- 전체 진행률 바 (%)
- **중단** 버튼 (Python 프로세스 SIGTERM)
- 분석 완료 시 1.2초 후 결과 뷰 자동 전환

### 5.4 결과 뷰 (`ResultView.tsx`)

#### 서브 탭

| 탭 | 내용 |
|----|------|
| 엔드포인트 | URL 목록 + 엔드포인트 상세 패널 |
| 테이블 역추적 | 테이블별 연결 엔드포인트 조회 |
| 플로우 차트 | URL → Controller → Service → Table 시각화 |
| 미매핑 | Controller 미매핑 JSP URL, JSP 미참조 Controller 목록 |

#### 요약 수치 (헤더)

- 엔드포인트 수 / SQL 포함 수 / DB 테이블 수 / 미매핑 URL 수

#### 엔드포인트 탭

- 좌측: URL 목록 (HTTP 메서드 배지, SQL 건수 표시, 검색 필터)
- 우측: 선택된 엔드포인트 상세 패널 — **서브탭 2개**
  - **분석 결과**: URL, Controller 정보, DB 테이블, 서비스별 SQL 카드, JSP 참조
  - **프로그램 사양서**: AI로 사양서 생성 (SpecPanel)

#### SQL 카드 (`SqlCard`)

- DML 타입 배지 (SELECT/INSERT/UPDATE/DELETE 색상 구분)
- 동적 SQL 배지
- SQL 미리보기 (접기/펼치기)
- 관련 테이블 배지
- **AI 분석 버튼** → `AiPanel` 모달 팝업

#### Excel 내보내기

- 헤더 우측 **📊 Excel** 버튼
- `ExcelExport.ts` 유틸을 통해 분석 결과 전체를 `.xlsx`로 다운로드

### 5.5 분석 이력 패널 (`HistoryPanel.tsx`)

- 최대 30개 프로젝트 이력 저장 (Electron `userData`/`codespy_history.json`)
- 이력 카드 표시 항목: 폴더명, 분석 일시, 엔드포인트 수, 테이블 수, MyBatis SQL 수, WebSquare URL 수, JSP URL 수
- **조회** 버튼: 재분석 없이 캐시에서 즉시 결과 로드 (`--phase load`)
- **재분석** 버튼: 해당 폴더로 전체 분석 재실행 (`--phase 3`)
- **삭제(휴지통)** 버튼: 이력에서 제거

### 5.6 AI SQL 분석 패널 (`AiPanel.tsx`)

- 모달 팝업 형태
- 입력: SQL 원문, 컨텍스트 (Controller.method / URL)
- Ollama `/api/generate` 스트리밍 호출
- 응답 JSON 구조:

```json
{
  "purpose": "SQL의 비즈니스 목적",
  "tables_desc": { "테이블명": "역할 설명" },
  "risks": ["리스크 항목"],
  "optimization": ["최적화 권고"],
  "dynamic_risk": "동적 SQL 주의사항 또는 null"
}
```

- 스트리밍 중 원문 실시간 표시 → 완료 후 구조화된 카드 렌더링
- **재분석** / **중단** / **닫기** 버튼

### 5.7 프로그램 사양서 AI 생성 (`SpecPanel.tsx`)

- 엔드포인트 상세 패널의 "프로그램 사양서" 서브탭에 내장
- 입력 데이터 (엔드포인트 전체 정보를 JSON으로 전달):
  - URL, HTTP 메서드, Controller 클래스/메서드/파일
  - 연관 테이블 목록
  - 서비스 목록 (bean.method)
  - SQL 패턴 목록 (DML 타입, 테이블, SQL 원문 최대 400자)
  - JSP 참조 파일 목록
- Ollama `/api/generate` 스트리밍 호출
- 응답 JSON 구조:

```json
{
  "program_name": "프로그램 기능명",
  "function_summary": "기능 개요 2~3문장",
  "input_params": [
    { "name": "파라미터명", "type": "타입", "description": "설명" }
  ],
  "processing_steps": ["1단계: ...", "2단계: ..."],
  "db_operations": [
    { "table": "테이블명", "operation": "SELECT|INSERT|UPDATE|DELETE", "description": "설명" }
  ],
  "output_format": "응답 형식 설명",
  "notes": ["특이사항 또는 주의사항"]
}
```

- **복사** 버튼: 텍스트 형식으로 클립보드 복사
- **재생성** 버튼: AI 재호출
- 엔드포인트 변경 시 자동 초기화

---

## 6. Python 엔진 모듈 상세

### 6.1 `websquare_parser.py` — WebSquare URL 추출

| 패턴 | source_type | HTTP |
|------|-------------|------|
| `w2.Ajax.call("/url", ...)` | WEBSQUARE_AJAX | POST |
| `w2.exec("/url", ...)` | WEBSQUARE_EXEC | POST |
| `w2.Form.submit(id, "/url")` | WEBSQUARE_FORM | POST |
| `w2.DataList.load(id, "/url")` | WEBSQUARE_DATA | GET |
| `service="/url"` 속성 | WEBSQUARE_SERVICE | POST |
| `url="/url"` 속성 | WEBSQUARE_URL | GET |

- WebSquare 파일 판별: `xmlns:w2=`, `<w2:`, `w2.Ajax.` 등 존재 여부
- 정적 리소스 (.css/.js/.png 등) 및 외부 URL 자동 제외
- 중복 URL 제거 (url + source_type 키)

### 6.2 `mybatis_parser.py` — MyBatis XML SQL 추출

**`MyBatisSql` 데이터 클래스:**

| 필드 | 설명 |
|------|------|
| namespace | mapper namespace (패키지.클래스명) |
| sql_id | id 속성값 |
| full_id | namespace.sql_id |
| dml_type | SELECT / INSERT / UPDATE / DELETE |
| raw_sql | 동적 태그 제거 후 SQL 텍스트 |
| is_dynamic | `<if>`, `<foreach>` 등 동적 태그 포함 여부 |
| tables | 추출된 테이블명 목록 |
| source_file | 원본 XML 파일 경로 |
| line_no | XML 내 줄 번호 |

**동적 SQL 처리:**
- `<if>`, `<foreach>`, `<choose>`, `<when>`, `<otherwise>`, `<trim>`, `<where>`, `<set>` 태그 제거 (내용 유지)
- `<include refid="..."/>` 공백 치환
- `CDATA` 섹션 언랩
- `#{param}`, `${param}` → `?` 치환

**`build_mybatis_index()` — 다층 키 인덱스:**

| 키 형태 | 예시 |
|---------|------|
| full_id | `com.example.mapper.UserMapper.selectList` |
| SimpleClass.method | `UserMapper.selectList` |
| camelBean.method | `userMapper.selectList` |
| method_only | `selectList` (마지막 폴백) |

### 6.3 `chain_builder.py` — 의존성 체인 연결

**`build_chain()` 처리 흐름:**

1. Controller 메서드를 정규화 URL로 인덱싱
2. WebSquare/JSP URL 각각을 Controller URL 패턴과 매칭
3. 매칭된 Controller의 `service_calls` 목록에서 SQL 탐색
   - MyBatis 인덱스 우선 탐색 → 없으면 인라인 SQL 폴백
4. 매칭되지 않은 URL → `unmatched_jsp_urls`
5. URL 참조 없는 Controller → `unmatched_controllers`

**URL 매칭 규칙:**
- 정규화 후 정확 일치
- `{pathVariable}` → `*` 와일드카드 매칭
- 확장자 무시 (`.do`, `.action`, `.html`, `.jsp`)
- `${pageContext.request.contextPath}` 접두어 제거

### 6.4 `cache.py` — SQLite 캐시

- 캐시 위치: `{source_dir}/.codespy/cache.db`
- 테이블: `analysis_cache (source_dir, phase, analyzed_at, result_json)`
- PRIMARY KEY: `(source_dir, phase)`
- `save_result()` → INSERT OR REPLACE
- `load_result()` → 결과 JSON + `_cached_at` 타임스탬프 반환
- `invalidate()` → 특정 phase 또는 전체 삭제

---

## 7. IPC 인터페이스

### Electron Main ↔ Renderer (preload/index.ts)

| 채널 | 방향 | 설명 |
|------|------|------|
| `dialog:openFolder` | invoke | OS 폴더 선택 다이얼로그, 경로 반환 |
| `python:run` | invoke | Python 엔진 실행, stdout 전체 반환 |
| `python:kill` | invoke | 실행 중 Python 프로세스 SIGTERM |
| `python:stdout` | on (push) | Python stdout 실시간 청크 스트리밍 |
| `python:stderr` | on (push) | Python stderr 실시간 청크 스트리밍 |
| `history:getAll` | invoke | 이력 전체 조회 (최대 30개) |
| `history:add` | invoke | 이력 추가/갱신 (source_dir 기준 upsert) |
| `history:remove` | invoke | 이력 단건 삭제 |

### Python 엔진 실행 인수

```
codespy_engine.exe
  --source   <소스 루트 경로>        (필수)
  --phase    3 | load               (기본값: 1)
  --ollama-url <URL>                (기본값: http://localhost:11434)
  --model    <모델명>               (기본값: none)
```

### JSON 출력 마커

Python 엔진은 최종 결과를 아래 마커로 감싸 stdout에 출력합니다. Electron은 이 마커 사이의 JSON을 파싱합니다.

```
__CODESPY_JSON_START__
{ ...분석 결과 JSON... }
__CODESPY_JSON_END__
```

---

## 8. 데이터 모델

### `AnalysisResult` (Phase 3 출력)

```typescript
{
  phase: 3
  status: "SUCCESS"
  source_dir: string
  elapsed_seconds: number
  architecture: string
  jsp_url_count: number
  websquare_url_count: number
  mybatis_sql_count: number
  mybatis_xml_files: number
  controller_count: number
  chain: {
    summary: {
      total_endpoints: number
      endpoints_with_sql: number
      unique_tables: number
      unmatched_jsp_urls: number
      unmatched_controllers: number
    }
    endpoints: Endpoint[]
    unmatched_jsp_urls: UnmatchedUrl[]
    unmatched_controllers: UnmatchedController[]
  }
}
```

### `Endpoint`

```typescript
{
  url: string
  http_methods: string[]
  controller_class: string
  controller_method: string
  controller_file: string
  tables: string[]
  jsp_refs: { file: string; source_type: string; http_method: string; line_no: number }[]
  services: {
    bean_name: string
    method_name: string
    sql_patterns: SqlPattern[]
  }[]
}
```

### `HistoryEntry`

```typescript
{
  source_dir: string
  folder_name: string
  analyzed_at: string           // ISO 8601
  summary: {
    total_endpoints: number
    endpoints_with_sql: number
    unique_tables: number
  }
  mybatis_sql_count: number
  websquare_url_count: number
  jsp_url_count: number
  controller_count: number
}
```

---

## 9. 빌드 및 배포

### 빌드 절차

```
# 1. Python 엔진 → 단일 EXE 빌드
cd python
python -m PyInstaller codespy_engine.spec --clean
# → python/dist/codespy_engine.exe (약 9 MB)

# 2. Electron 앱 + 인스톨러 빌드
npm run dist:win
# → release/CODESPY Setup 1.0.0.exe (약 85 MB)
```

### 배포 파일

| 파일 | 크기 | 용도 |
|------|------|------|
| `release/CODESPY Setup 1.0.0.exe` | ~85 MB | 최종 배포 인스톨러 |

### 인스톨러 설정 (NSIS)

- 설치 방식: 사용자 단위 (perMachine: false)
- 설치 경로 변경 허용
- 바탕화면 + 시작 메뉴 바로가기 생성
- 한국어 UI (`language: "1042"`)
- 기존 버전과 공존 설치 불가 (동일 AppId: `com.naedam.codespy`)

### 런타임 요구사항

| 항목 | 요구사항 |
|------|---------|
| OS | Windows 10/11 x64 |
| 인터넷 | 불필요 (완전 오프라인 동작) |
| Ollama | 로컬 설치 권장 (AI 기능 사용 시) |
| Python | 불필요 (EXE에 내장) |

---

## 10. 파일 구조

```
ND_260426_01/
├─ src/
│   ├─ main/
│   │   └─ index.ts              Electron 메인 프로세스 (IPC, Python 실행, 이력 관리)
│   ├─ preload/
│   │   └─ index.ts              contextBridge API 노출
│   └─ renderer/src/
│       ├─ App.tsx               루트 컴포넌트, 뷰 상태 관리
│       ├─ env.d.ts              window.electronAPI 타입 선언
│       ├─ components/
│       │   ├─ SettingsPanel.tsx 설정 화면
│       │   ├─ ProgressView.tsx  분석 진행 화면 (스트리밍 로그)
│       │   ├─ ResultView.tsx    결과 화면 (엔드포인트/테이블/플로우/미매핑)
│       │   ├─ HistoryPanel.tsx  분석 이력 목록
│       │   ├─ AiPanel.tsx       SQL AI 분석 모달
│       │   ├─ SpecPanel.tsx     프로그램 사양서 AI 생성
│       │   └─ FlowView.tsx      플로우 차트 (@xyflow/react)
│       └─ utils/
│           └─ ExcelExport.ts    Excel 내보내기 유틸
├─ python/
│   ├─ main.py                   엔진 진입점 (Phase 1/2/3/load)
│   ├─ requirements.txt          Python 의존성
│   ├─ codespy_engine.spec       PyInstaller 빌드 설정
│   ├─ engine/
│   │   ├─ websquare_parser.py   WebSquare XML URL 추출
│   │   ├─ jsp_parser.py         JSP URL 추출
│   │   ├─ controller_parser.py  Spring Controller 파싱
│   │   ├─ mybatis_parser.py     MyBatis XML SQL 파싱
│   │   ├─ chain_builder.py      URL→SQL 의존성 체인 연결
│   │   ├─ java_analyzer.py      Java 인라인 SQL 분석
│   │   ├─ processor.py          병렬 처리
│   │   ├─ sql_meta.py           SQL 테이블/컬럼 메타 추출
│   │   ├─ cache.py              SQLite 캐시
│   │   └─ utils.py              파일 읽기 유틸
│   └─ tests/
│       └─ test_websquare_mybatis.py  단위 테스트 (48개)
├─ release/
│   └─ CODESPY Setup 1.0.0.exe   최종 배포 인스톨러
└─ spec.md                        본 문서
```
