# CODESPY — Legacy System Analyzer
## 제품 요구사항 정의서 (PRD) v1.1.0

> **문서 구분:** 제품 요구사항 정의서 (PRD)  
> **버전:** v1.1.0 — Java Service 인라인 SQL 파서 강화판  
> **변경 이력:** v1.0.0 → v1.1.0: Java Service 인라인 SQL 파싱 섹션 전면 확장  
> **작성일:** 2025년 4월  
> **작성 조직:** 내담씨앤씨 ICT사업부

---

## 목차

1. [프로젝트 개요](#1-프로젝트-개요)
2. [Java Service 인라인 SQL 파싱 상세 스펙](#2-java-service-인라인-sql-파싱-상세-스펙)
3. [전체 시스템 아키텍처](#3-전체-시스템-아키텍처)
4. [핵심 기능 요구사항](#4-핵심-기능-요구사항)
5. [데이터 모델](#5-데이터-모델)
6. [AI 분석 (Ollama 연동)](#6-ai-분석-ollama-연동)
7. [단계별 개발 계획](#7-단계별-개발-계획)
8. [비기능 요구사항 & 리스크](#8-비기능-요구사항--리스크)
9. [릴리즈 마일스톤](#9-릴리즈-마일스톤)

---

## 1. 프로젝트 개요

### 1.1 배경 및 목적

레거시 엔터프라이즈 시스템의 가장 일반적인 패턴은 **JSP → Spring MVC Controller → Service → Oracle DB** 구조이며, 특히 다음과 같은 특성을 갖습니다.

- SQL 쿼리가 iBatis/MyBatis XML 매퍼가 아닌 **Java Service 소스 코드 내부에 문자열로 직접 작성**되어 있음
- `String` 변수, `StringBuilder`, `StringBuffer`, 문자열 리터럴 연결(`+`) 등 **다양한 패턴으로 SQL이 분산**
- `JdbcTemplate`, `NamedParameterJdbcTemplate` 등 Spring JDBC를 통해 SQL을 실행
- 조건에 따라 SQL이 동적으로 조립되는 `if/for` 기반 **동적 쿼리** 존재

이런 구조에서는 아래 문제가 지속적으로 발생합니다.

- 엔드포인트별 영향 범위(JSP → Controller → Service → DB) 파악 불가
- 특정 DB 테이블·컬럼 사용 위치 추적 불가
- 리팩토링·마이그레이션 시 누락/오류 발생
- 신규 개발자 온보딩 시 시스템 구조 이해에 수주 이상 소요

**CODESPY**는 이러한 구조를 AST(추상 구문 트리) 파싱 + 정규식 혼합 분석으로 정확하게 추출하고, Ollama 로컬 AI를 통해 쿼리 의미를 해석하여 **엔드포인트 단위 전체 분석 맵**을 자동 생성합니다.

> 💡 **핵심 전제**  
> SQL은 iBatis/MyBatis XML이 아닌 **Java Service 소스 코드(.java) 내에 인라인 문자열**로 존재한다.  
> 이것이 CODESPY 파서의 **1순위 분석 대상**이다.

### 1.2 제품 비전

> *"레거시 Java 시스템의 블랙박스를 투명하게 만든다.  
> 분석 폴더를 지정하면 엔드포인트부터 DB 테이블·쿼리까지 전체 맵을 자동으로 생성한다."*

### 1.3 타겟 사용자

| 사용자 유형 | 주요 Pain Point | CODESPY 제공 가치 |
|------------|----------------|-----------------|
| 시스템 분석가 | Service 소스마다 흩어진 SQL을 수작업 수집 | 자동으로 Service 메서드 → SQL 전체 추출 |
| 개발 리더 | 특정 테이블 변경 시 영향 Service 파악 불가 | 테이블명 검색 → 전체 사용 Service·URL 역추적 |
| 아키텍트 | 마이그레이션 시 인라인 SQL 목록화 불가 | 전체 SQL 목록 + 테이블·컬럼 Excel 일괄 추출 |
| 신규 개발자 | URL 하나를 이해하려면 소스 10개 추적 | 엔드포인트 클릭 → JSP~SQL 전체 플로우 즉시 확인 |

---

## 2. Java Service 인라인 SQL 파싱 상세 스펙

> ⚠️ **이 섹션은 v1.1.0의 핵심 추가 내용입니다.**  
> Java Service 소스 코드 내에 존재하는 모든 SQL 패턴을 빠짐없이 탐지하고 재조합하는 파서 요구사항을 정의합니다.

### 2.1 탐지 대상 SQL 작성 패턴 분류

> ⚠️ **파서 구현 핵심 원칙**  
> 레거시 코드에는 아래 7가지 패턴이 혼재한다. 파서는 하나의 메서드 내에서 **복수 패턴이 동시에 사용**될 수 있음을 전제로 설계해야 한다.  
> 파싱 실패(Best-effort 불가) 케이스는 반드시 **"미파싱 목록"으로 별도 리포트**해야 한다.

---

#### 패턴 1 — String 변수 단순 할당

가장 단순한 형태. `String` 변수에 SQL 전체를 한 번에 할당합니다.

```java
// 탐지 대상 예시
String sql = "SELECT USER_ID, USER_NM, EMAIL FROM TB_USER WHERE USE_YN = 'Y'";
String query = "UPDATE TB_USER SET USER_NM = ? WHERE USER_ID = ?";
String deleteSql = "DELETE FROM TB_ORDER WHERE ORDER_NO = ? AND STATUS = 'CANCEL'";
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | Java AST `StringLiteralExpr` 노드에서 `SELECT/INSERT/UPDATE/DELETE` 키워드 감지 |
| 변수명 패턴 | `sql`, `query`, `strSql`, `sqlStr`, `qry`, `strQuery` 등 관례적 네이밍 포함 |
| 주의사항 | SQL 키워드 대소문자 혼용 (`select`, `Select`, `SELECT`) 모두 탐지 |

---

#### 패턴 2 — String 문자열 연결 연산자(+) 분산

SQL이 여러 줄에 걸쳐 `+` 연산자로 분리된 가장 일반적인 레거시 패턴입니다.

```java
String sql = "SELECT A.ORDER_NO, A.ITEM_CD, B.ITEM_NM "
           + "  FROM TB_ORDER A "
           + "  JOIN TB_ITEM B ON A.ITEM_CD = B.ITEM_CD "
           + " WHERE A.USE_YN = 'Y' "
           + "   AND A.ORD_DT >= ? ";
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | AST `BinaryExpr(+)` 노드를 재귀적으로 순회하여 모든 `StringLiteralExpr` 수집 후 concat |
| 재조합 전략 | 좌측 피연산자 → 우측 피연산자 순서로 DFS 탐색, 빈 문자열 제거 후 공백 정규화 |
| 주의사항 | 변수 중간 삽입(`"+userParam+"`)은 파라미터 바인딩으로 처리, SQL 구조 파싱에서 제외 |

---

#### 패턴 3 — StringBuilder / StringBuffer append() 체인

`StringBuilder` 또는 `StringBuffer`를 사용하여 `append()`로 SQL을 조립하는 패턴입니다.

```java
StringBuilder sb = new StringBuilder();
sb.append("SELECT DEPT_CD, DEPT_NM, USE_YN ");
sb.append("  FROM TB_DEPT ");
sb.append(" WHERE PARENT_CD = ? ");
sb.append("   AND USE_YN = 'Y' ");
sb.append(" ORDER BY SORT_ORD ");
String sql = sb.toString();
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | AST `MethodCallExpr`에서 `scope=StringBuilder\|StringBuffer` & `method=append` 탐지 |
| 변수 추적 | `new StringBuilder()` 할당 변수명을 추적, 동일 변수의 `append()` 호출 순서대로 수집 |
| toString() 감지 | `sb.toString()` 또는 `sb.toString().trim()` 호출 시 SQL 조합 완료로 확정 |
| 메서드 체인 | `sb.append(...).append(...)` 형태도 동일하게 처리 |

---

#### 패턴 4 — 조건 분기 동적 SQL (if / 삼항 연산자)

비즈니스 조건에 따라 WHERE 절이 동적으로 변하는 패턴입니다. 레거시 코드에서 **가장 복잡한 케이스**입니다.

```java
StringBuilder sql = new StringBuilder();
sql.append("SELECT * FROM TB_PRODUCT WHERE 1=1 ");

if (param.getProdNm() != null && !param.getProdNm().isEmpty()) {
    sql.append("  AND PROD_NM LIKE ? ");
}
if ("Y".equals(param.getUseYn())) {
    sql.append("  AND USE_YN = 'Y' ");
} else {
    sql.append("  AND USE_YN = 'N' ");
}
sql.append(" ORDER BY REG_DT DESC ");
```

| 항목 | 내용 |
|------|------|
| 탐지 전략 | 모든 분기(`if/else/삼항`)의 `append()` 내용을 ALL 수집 → SQL 구조 전체 파악 (Union 방식) |
| 동적 조건 마킹 | 조건 분기 내부의 SQL 조각은 `[CONDITIONAL]` 태그로 마킹하여 분석 결과에 표시 |
| for 루프 | `for` 내부 `append()`는 반복 패턴으로 마킹, IN절 동적 생성으로 해석 |
| 출력 형태 | 베이스 SQL + 조건부 조각 목록으로 분리 저장 |

---

#### 패턴 5 — 상수 클래스 / 상수 변수 참조

SQL을 상수(`static final String`)로 별도 클래스나 인터페이스에 정의하고 참조하는 패턴입니다.

```java
// SqlConstants.java 또는 UserSql.java 등 상수 클래스
public interface UserSql {
    String SELECT_USER_LIST =
        "SELECT USER_ID, USER_NM, DEPT_CD FROM TB_USER WHERE USE_YN = 'Y'";
    String INSERT_USER =
        "INSERT INTO TB_USER (USER_ID, USER_NM, REG_ID) VALUES (?, ?, ?)";
}

// Service에서 참조
jdbcTemplate.query(UserSql.SELECT_USER_LIST, rowMapper);
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | `FieldDeclaration`에서 `static final String` + SQL 키워드 감지 → 상수 맵 구축 |
| 참조 추적 | Service 소스의 `NameExpr` / `FieldAccessExpr`에서 상수 참조 감지 → 상수 맵으로 SQL 치환 |
| 스캔 범위 | 분석 대상 폴더 전체의 `.java` 파일에서 SQL 상수 사전 수집 후 인덱싱 |

---

#### 패턴 6 — JdbcTemplate 계열 SQL 실행 호출

Spring의 `JdbcTemplate`, `NamedParameterJdbcTemplate`을 통해 SQL을 실행하는 호출 패턴입니다. SQL 추출의 **최종 확인 지점**으로 활용됩니다.

```java
// 탐지 대상 메서드 전체 목록
jdbcTemplate.query(sql, rowMapper, params);
jdbcTemplate.queryForList(sql, params);
jdbcTemplate.queryForObject(sql, rowMapper, params);
jdbcTemplate.queryForMap(sql, params);
jdbcTemplate.update(sql, params);
jdbcTemplate.batchUpdate(sql, batchArgs);
jdbcTemplate.execute(sql);

namedJdbc.query(sql, paramMap, rowMapper);
namedJdbc.queryForList(sql, paramMap);
namedJdbc.update(sql, paramMap);

simpleJdbc.query(sql, params);  // SimpleJdbcTemplate (레거시)
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | AST `MethodCallExpr`에서 scope 타입이 JdbcTemplate 계열인 `query/update/execute` 감지 |
| SQL 인수 추출 | 첫 번째 인수(sql 변수 or 리터럴)를 역추적하여 패턴 1~5로 조합된 SQL과 매핑 |
| SQL 유형 분류 | 호출 메서드명으로 DML 유형 자동 분류 (`query→SELECT`, `update→INSERT/UPDATE/DELETE`) |
| 파라미터 타입 | `?` 바인딩(JdbcTemplate) vs `:name` 바인딩(NamedParameterJdbcTemplate) 구분 표시 |

---

#### 패턴 7 — 메서드 간 SQL 조각 전달 (분리 조합)

SQL의 일부(WHERE 절, ORDER BY 절 등)를 별도 `private` 메서드에서 생성하여 반환하는 분리 패턴입니다.

```java
public List<Map> getUserList(UserParam param) {
    String baseSql = "SELECT * FROM TB_USER ";
    String whereSql = buildWhere(param);  // 메서드 호출로 WHERE 조립
    String sql = baseSql + whereSql + " ORDER BY REG_DT DESC ";
    return jdbcTemplate.queryForList(sql);
}

private String buildWhere(UserParam param) {
    StringBuilder where = new StringBuilder(" WHERE 1=1 ");
    if (param.getUserId() != null) where.append(" AND USER_ID = ? ");
    return where.toString();
}
```

| 항목 | 내용 |
|------|------|
| 탐지 방법 | SQL 변수 할당 우측에 `MethodCallExpr`가 존재할 경우 해당 메서드 AST를 재귀 분석 |
| 재귀 깊이 | 최대 5 depth까지 추적 (무한 순환 방지용 방문 집합 관리) |
| 조합 결과 | 베이스 SQL + 서브메서드 SQL 조각을 순서대로 Merge하여 완전한 SQL 재구성 |
| 한계 명시 | 동적 파라미터 의존 분기는 Best-effort로 전체 경로 수집 후 `[DYNAMIC]` 마킹 |

---

### 2.2 인라인 SQL 추출 파이프라인 (처리 흐름)

Java Service 파일 하나에 대한 전체 SQL 추출 처리 순서입니다.

| 단계 | 처리 내용 | 출력 |
|------|----------|------|
| Step 1 — AST 파싱 | `javalang`으로 `.java` 파일 전체 파싱 → 메서드 목록 추출 | `MethodDeclaration` 목록 |
| Step 2 — 상수 사전 수집 | 패턴 5: `static final String` SQL 상수를 전역 인덱스에 등록 | 상수명 → SQL 문자열 Map |
| Step 3 — Jdbc 호출 탐지 | 패턴 6: JdbcTemplate 계열 메서드 호출 위치 식별 | 호출 위치 + SQL 인수명 |
| Step 4 — SQL 변수 역추적 | 인수명으로 패턴 1~5 중 해당하는 패턴 식별 및 SQL 재조합 | Raw SQL 문자열 (Best-effort) |
| Step 5 — 동적 조각 수집 | 패턴 4·7: 조건 분기 내 `append()` 전체 수집 | SQL 조각 목록 + `[CONDITIONAL]` 마킹 |
| Step 6 — SQL 파싱 | `sqlparse`로 테이블명·컬럼명·DML 유형 추출 | 구조화된 SQL 메타데이터 |
| Step 7 — 결과 저장 | 메서드 단위로 JSON 직렬화 | `endpoint_id → sql[]` 매핑 |

### 2.3 파싱 한계 및 처리 방침

> ⚠️ **파싱 불가 케이스 — 반드시 별도 리포트**  
> 아래 케이스는 정적 분석으로 SQL 완전 복원이 불가능합니다. 파서는 중단하지 않고 해당 항목을 "미파싱 목록"에 기록합니다.

| 케이스 | 설명 | 처리 방침 |
|--------|------|----------|
| 외부 Properties/XML 파일 참조 | SQL을 `.properties` 또는 외부 XML에서 로드 | 파일 경로 기록 + 수동 확인 권고 |
| 런타임 동적 조합 | DB에서 SQL 템플릿을 조회하여 사용 | `[RUNTIME_DYNAMIC]` 마킹 |
| 암호화/인코딩 SQL | Base64 디코딩 후 SQL 사용 패턴 | `[ENCODED_SQL]` 마킹 |
| 반사 호출 (Reflection) | `Class.forName`으로 동적 메서드 호출 | `[REFLECTION]` 마킹 |
| Native Query (JPA 혼용) | `@Query` 어노테이션의 `nativeQuery=true` | 별도 JPA 파서 탐지 (v1.2 예정) |

### 2.4 파서 구현 우선순위 및 커버리지 목표

| 패턴 | 구현 우선순위 | 목표 커버리지 | 구현 난이도 |
|------|-------------|-------------|-----------|
| 패턴 1 — String 단순 할당 | P0 (필수) | 98%+ | 낮음 |
| 패턴 2 — 문자열 + 연결 | P0 (필수) | 95%+ | 낮음 |
| 패턴 3 — StringBuilder append() | P0 (필수) | 95%+ | 낮음 |
| 패턴 4 — 조건 분기 동적 SQL | P0 (필수) | 85%+ (전체 경로 수집 기준) | 높음 |
| 패턴 5 — 상수 클래스 참조 | P1 (권장) | 90%+ | 중간 |
| 패턴 6 — JdbcTemplate 호출 탐지 | P0 (필수) | 98%+ | 낮음 |
| 패턴 7 — 메서드 분리 조합 | P1 (권장) | 80%+ (depth 3 이내) | 높음 |

---

## 3. 전체 시스템 아키텍처

### 3.1 구성 레이어

| 레이어 | 구성 요소 | 역할 |
|--------|----------|------|
| UI Layer | Electron + React + Tailwind CSS | 폴더 선택, 진행 상태, 결과 시각화, Export |
| Analysis Engine | Python 3.11 (javalang + sqlparse + regex) | JSP·Java 파싱, SQL 추출, 의존성 그래프 구성 |
| AI Layer | Ollama REST API (localhost:11434) | SQL 의미 분석, 리스크 추론, 요약 설명 생성 |
| Storage | SQLite (로컬 캐시) | 분석 결과 캐시, 재분석 없이 재조회 |

### 3.2 기술 스택

| 영역 | 기술 | 선택 이유 |
|------|------|----------|
| 데스크탑 런타임 | Electron v28+ | Windows EXE 배포, 로컬 파일시스템 접근 |
| 프론트엔드 | React 18 + Vite + Tailwind CSS | 빠른 UI 개발, 컴포넌트 재사용 |
| Java 파싱 | javalang (Python 라이브러리) | Java 8 호환 AST 파서 |
| SQL 파싱 | sqlparse + 자체 정규식 | Oracle SQL DML 테이블·컬럼 추출 |
| JSP 파싱 | BeautifulSoup4 + regex | HTML/JSTL URL 추출 |
| AI 연동 | Ollama REST API | 로컬 LLM, 외부 전송 없음 |
| 그래프 시각화 | React Flow | 인터랙티브 의존성 노드 맵 |
| 리포트 | xlsx + jsPDF | Excel·PDF Export |
| 패키징 | electron-builder + PyInstaller | Windows NSIS EXE 단일 배포 |

### 3.3 시스템 요구사항

| 항목 | 최소 사양 | 권장 사양 |
|------|----------|----------|
| OS | Windows 10 64-bit | Windows 11 64-bit |
| RAM | 8GB | 16GB+ |
| 저장공간 | 2GB (앱 포함) | 10GB+ (Ollama 모델 포함) |
| Ollama | v0.3.0+ | 최신 버전 |
| LLM 모델 | llama3.1:8b 이상 | qwen2.5:14b 이상 권장 |

---

## 4. 핵심 기능 요구사항

### 4.1 기능 목록

| # | 기능명 | 설명 | 우선순위 |
|---|--------|------|--------|
| F-01 | 분석 폴더 설정 | 소스 루트 폴더 지정 (JSP/Java/WEB-INF) | P0 |
| F-02 | Ollama 모델 선택 | 로컬 설치 모델 자동 조회 및 선택 | P0 |
| F-03 | JSP 파서 | form action / AJAX URL / JSTL 경로 추출 | P0 |
| F-04 | Controller 파서 | `@RequestMapping` 계열 URL → 메서드 매핑 | P0 |
| F-05 | Service 인라인 SQL 파서 | 패턴 1~7 전체 탐지 및 SQL 재조합 | P0 |
| F-06 | SQL 구조 분석기 | 테이블·컬럼·DML 유형 추출 (Oracle 방언) | P0 |
| F-07 | 상수 SQL 인덱서 | `static final` SQL 상수 전역 수집 및 참조 치환 | P1 |
| F-08 | 엔드포인트 맵 | URL→JSP→Controller→Service→SQL 전체 트리 | P0 |
| F-09 | DB 테이블 역추적 | 테이블별 사용 URL·Service·쿼리 역방향 조회 | P1 |
| F-10 | 미파싱 목록 리포트 | 파싱 불가 케이스 별도 목록 제공 | P1 |
| F-11 | AI 쿼리 분석 | Ollama로 쿼리 의미·리스크·최적화 분석 | P1 |
| F-12 | 검색 & 필터 | URL·테이블·컬럼·SQL 키워드 실시간 검색 | P1 |
| F-13 | Excel Export | 엔드포인트/SQL/테이블/미파싱 4개 시트 저장 | P1 |
| F-14 | PDF 리포트 | 엔드포인트별 요약 PDF 생성 | P2 |
| F-15 | EXE 단일 배포 | Windows NSIS 설치 파일 | P0 |

### 4.2 JSP 파서 상세 스펙

- `<form>` 태그의 `action`, `method` 속성 추출
- jQuery `$.ajax` / `$.get` / `$.post` / `fetch` API URL 추출
- `<jsp:include>` 및 `<%@ include file="..." %>` 경로 추출
- JSTL `<c:url>` 값 추출

### 4.3 Controller 파서 상세 스펙

- `@Controller`, `@RestController` 클래스 탐지
- `@RequestMapping`, `@GetMapping`, `@PostMapping`, `@PutMapping`, `@DeleteMapping` URL 패턴 추출
- 메서드명 → Service 호출명 매핑
- 파라미터 타입 추출 (`ModelAndView`, `ResponseEntity` 등)

---

## 5. 데이터 모델

### 5.1 Service SQL 추출 결과 스키마

```json
{
  "service_class": "UserService",
  "service_method": "getUserList",
  "sql_patterns": [
    {
      "pattern_type": "STRINGBUILDER_APPEND",
      "jdbc_call": "jdbcTemplate.queryForList",
      "dml_type": "SELECT",
      "raw_sql": "SELECT USER_ID, USER_NM FROM TB_USER WHERE 1=1 AND USE_YN='Y'",
      "is_dynamic": true,
      "dynamic_fragments": [
        {
          "condition": "param.getUserId() != null",
          "sql": " AND USER_ID = ?"
        }
      ],
      "tables": ["TB_USER"],
      "columns": ["USER_ID", "USER_NM"],
      "where_columns": ["USE_YN", "USER_ID"],
      "parse_status": "SUCCESS",
      "source_file": "src/main/java/com/example/UserService.java",
      "source_line": 142
    }
  ]
}
```

> `parse_status` 값: `SUCCESS` | `PARTIAL` | `FAILED`

### 5.2 엔드포인트 전체 체인 스키마

```json
{
  "endpoint_id": "EP-0042",
  "url": "/user/list.do",
  "http_method": "POST",
  "jsp_files": ["WEB-INF/views/user/userList.jsp"],
  "controller": {
    "class": "UserController",
    "method": "list",
    "file_line": 55
  },
  "services": [
    {
      "class": "UserService",
      "method": "getUserList",
      "sql_count": 2,
      "tables": ["TB_USER", "TB_DEPT"],
      "parse_failures": 0
    }
  ],
  "all_tables": ["TB_USER", "TB_DEPT"],
  "all_sqls": ["SELECT ...", "SELECT ..."],
  "has_dynamic_sql": true,
  "parse_coverage": "95%"
}
```

---

## 6. AI 분석 (Ollama 연동)

### 6.1 모델 선택 UI

- 앱 시작 시 Ollama REST API (`GET /api/tags`) 호출하여 설치된 모델 목록 자동 조회
- 드롭다운에서 모델 선택 (권장: `qwen2.5:14b`, `llama3.1:8b`, `mistral:7b` 등)
- Ollama 미실행 시 "AI 기능 비활성화" 알림 → 정적 분석 전용 모드로 자동 전환

### 6.2 SQL 분석 프롬프트 구조

**시스템 프롬프트:**
```
당신은 Oracle SQL 전문가입니다.
주어진 SQL을 분석하여 반드시 아래 JSON 형식으로만 응답하세요.
```

**사용자 프롬프트 (입력):**
```json
{
  "sql": "SELECT USER_ID, USER_NM FROM TB_USER WHERE USE_YN='Y'",
  "context": "UserService.getUserList() / 엔드포인트: /user/list.do",
  "is_dynamic": true
}
```

**기대 응답 구조:**
```json
{
  "purpose": "사용자 목록 조회 (활성 사용자만)",
  "tables_desc": {
    "TB_USER": "사용자 기본 정보 테이블"
  },
  "risks": [
    "USE_YN 인덱스 미존재 시 풀스캔 가능성"
  ],
  "optimization": [
    "USE_YN, USER_ID 복합 인덱스 권고"
  ],
  "dynamic_risk": "동적 조건 누락 시 전체 조회 가능"
}
```

---

## 7. 단계별 개발 계획

### Phase 1 — 기반 구조 구축 (Week 1~2)

**목표:** Electron 앱 뼈대, 폴더 선택 UI, Python subprocess 연동, EXE 빌드 PoC

| 태스크 ID | 작업 내용 | 완료 조건 |
|---------|---------|---------|
| P1-01 | Electron + React + Vite 프로젝트 초기화 | `npm run dev` 정상 실행 |
| P1-02 | IPC 채널 설계 (메인 ↔ 렌더러) | `ipcMain/ipcRenderer` 통신 PoC |
| P1-03 | 설정 화면 UI (폴더 선택, Ollama URL, 모델 드롭다운) | 폴더 경로 state 저장 확인 |
| P1-04 | Python subprocess 호출 유틸리티 | stdout 스트리밍 수신 확인 |
| P1-05 | Ollama REST API 연동 (모델 목록 조회) | 드롭다운 정상 표시 |
| P1-06 | electron-builder NSIS EXE 기본 빌드 | Windows EXE 설치 및 실행 확인 |

---

### Phase 2 — Java Service 인라인 SQL 파서 (Week 3~5)

> 🔑 **이 Phase가 프로젝트 핵심입니다.**

**목표:** 패턴 1~7 전체 구현 및 단위 테스트 완료

| 태스크 ID | 작업 내용 | 완료 조건 |
|---------|---------|---------|
| P2-01 | javalang AST 파서 기반 구축 + 메서드 목록 추출 | `MethodDeclaration` 파싱 정상 동작 |
| P2-02 | 패턴 1: String 단순 할당 SQL 추출 | 샘플 10개 정확도 98%+ |
| P2-03 | 패턴 2: 문자열 + 연결 재조합 (DFS BinaryExpr) | 분산 SQL 재조합 정확도 95%+ |
| P2-04 | 패턴 3: StringBuilder/Buffer append() 체인 추출 | 메서드 체인 포함 정상 처리 |
| P2-05 | 패턴 4: if/else 조건 분기 동적 SQL 전체 경로 수집 | `[CONDITIONAL]` 마킹 정상 출력 |
| P2-06 | 패턴 5: static final 상수 SQL 전역 인덱스 구축 | 참조 치환 정상 동작 |
| P2-07 | 패턴 6: JdbcTemplate 계열 호출 탐지 (10종) | SQL 인수 역추적 정상 매핑 |
| P2-08 | 패턴 7: private 메서드 SQL 분리 조합 (재귀 5depth) | depth 3 이내 재조합 80%+ |
| P2-09 | 파싱 불가 케이스 감지 및 미파싱 목록 JSON 출력 | 4종 `[마킹]` 정상 출력 |
| P2-10 | pytest 단위 테스트 스위트 (샘플 레거시 코드 기반) | 커버리지 75%+ |

---

### Phase 3 — JSP·Controller 파서 & 의존성 트리 (Week 6~7)

**목표:** JSP/Controller 파싱 + Phase 2 결과와 체인 연결, 엔드포인트 트리 완성

| 태스크 ID | 작업 내용 | 완료 조건 |
|---------|---------|---------|
| P3-01 | JSP 파서: form action / jQuery AJAX URL / JSTL 추출 | URL 추출 정확도 90%+ |
| P3-02 | Controller 파서: `@RequestMapping` 계열 URL→메서드 매핑 | 어노테이션 5종 정상 처리 |
| P3-03 | JSP → Controller → Service → SQL 체인 연결 로직 | 전체 체인 JSON 출력 확인 |
| P3-04 | SQLite 분석 결과 캐시 저장/로드 | 재분석 없이 이전 결과 로드 확인 |
| P3-05 | 엔드포인트 목록 UI (좌측 트리 + 우측 상세 패널) | 트리 클릭 → 상세 전환 확인 |
| P3-06 | 실시간 분석 진행 상태 화면 (프로그레스 바) | 파일명 + % 표시 정상 동작 |

---

### Phase 4 — 시각화 & AI 분석 패널 (Week 8~9)

**목표:** React Flow 플로우 차트, DB 테이블 역추적 뷰, Ollama AI 분석 패널 구현

| 태스크 ID | 작업 내용 | 완료 조건 |
|---------|---------|---------|
| P4-01 | React Flow 플로우 차트 (JSP→Controller→Service→SQL 노드) | 노드 그래프 정상 렌더링 |
| P4-02 | 노드 클릭 → 소스 파일 + 라인 표시 패널 | 해당 소스 하이라이트 표시 |
| P4-03 | DB 테이블 뷰 (테이블 선택 → 사용 URL·Service 역추적) | 역추적 목록 정상 표시 |
| P4-04 | 미파싱 목록 전용 뷰 (파싱 실패 케이스 상세 표시) | 4종 마킹 케이스 구분 표시 |
| P4-05 | Ollama 스트리밍 SQL 분석 패널 | SSE 스트리밍 실시간 출력 |
| P4-06 | 검색/필터 (URL·테이블·컬럼·SQL 키워드) | 실시간 필터 정상 동작 |
| P4-07 | Excel Export (엔드포인트/SQL/테이블/미파싱 4개 시트) | xlsx 정상 다운로드 |

---

### Phase 5 — 품질·성능·EXE 패키징 (Week 10~11)

**목표:** 대용량 프로젝트 성능 최적화, Windows EXE 단일 배포 파일 완성

| 태스크 ID | 작업 내용 | 완료 조건 |
|---------|---------|---------|
| P5-01 | Python PyInstaller 번들 EXE 빌드 | subprocess 정상 실행 |
| P5-02 | electron-builder NSIS 최종 설치 파일 구성 | 단일 EXE 설치 확인 |
| P5-03 | 1만+ 파일 성능 테스트 | 분석 시간 30분 이내 |
| P5-04 | 파서 예외 처리 강화 (인코딩/구문 오류 파일 스킵) | 오류 파일 스킵 + 로그 기록 |
| P5-05 | 통합 E2E 테스트 (실제 레거시 샘플 프로젝트 5종) | 주요 시나리오 전부 통과 |
| P5-06 | 사용자 설치 가이드 및 README 작성 | 문서 완성 |
| P5-07 | v1.0.0 GA 릴리즈 빌드 및 배포 | GitHub Releases EXE 업로드 |

---

## 8. 비기능 요구사항 & 리스크

### 8.1 비기능 요구사항

| 구분 | 요구사항 | 측정 기준 |
|------|---------|---------|
| 성능 | 1,000개 Java 파일 분석 | 5분 이내 |
| 성능 | 10,000개 Java 파일 분석 | 30분 이내 |
| 정확도 | 인라인 SQL 파싱 커버리지 (패턴 1~3) | 95%+ (샘플 100개 기준) |
| 정확도 | 동적 SQL 전체 경로 수집 (패턴 4) | 85%+ (전체 경로 수집 기준) |
| 보안 | 소스코드 외부 전송 없음 | Ollama 로컬 전용, 네트워크 차단 |
| 안정성 | 파싱 오류 내성 | 단일 파일 실패 시 전체 중단 없음 |
| 호환성 | Java 버전 | Java 8 ~ Java 17 소스 문법 지원 |
| 호환성 | Spring 버전 | Spring 3.x ~ 5.x 어노테이션 지원 |

### 8.2 리스크 및 대응 전략

| 리스크 | 영향도 | 대응 방안 |
|--------|--------|---------|
| 레거시 코드 인코딩 혼용 (EUC-KR/UTF-8) | 파싱 실패 | `chardet`으로 인코딩 자동 감지 후 파싱 |
| SQL 분산 패턴이 7가지 외 추가 존재 | 파싱 누락 | 미파싱 파일 목록 리포트 + 수동 확인 가이드 제공 |
| javalang Java 9+ 문법 미지원 | AST 파싱 실패 | 대상 프로젝트 Java 버전 사전 확인, fallback Regex 처리 |
| Ollama 미설치/미실행 | AI 기능 불가 | Offline 정적 분석 전용 모드 자동 전환 |
| 동일 변수명 재사용으로 SQL 역추적 오류 | SQL 매핑 오류 | Scope 기반 변수 수명 추적으로 보완 |
| 대형 프로젝트 (5만+ 파일) 성능 저하 | 분석 지연 | 증분 분석 캐시 + 백그라운드 워커 병렬화 |
| 사내 보안 정책으로 EXE 실행 차단 | 배포 불가 | IT 관리자용 코드 서명 인증서 적용 가이드 제공 |

---

## 9. 릴리즈 마일스톤

| 마일스톤 | 버전 | 기간 | 포함 기능 |
|---------|------|------|---------|
| MVP | v0.1.0 | Week 1~5 | 인라인 SQL 파서(패턴 1~4) + 엔드포인트 텍스트 목록 + EXE |
| Alpha | v0.5.0 | Week 6~7 | 전체 체인 연결 + 검색 UI + 미파싱 목록 |
| Beta | v0.8.0 | Week 8~9 | React Flow 그래프 + Ollama AI + Excel Export |
| RC | v0.9.0 | Week 10 | 성능 최적화 + 패턴 5·7 추가 |
| GA | v1.0.0 | Week 11 | 최종 EXE 패키징 + 문서화 릴리즈 |

---

*CODESPY PRD v1.1.0 | 내담씨앤씨 ICT사업부 | 2025.04*