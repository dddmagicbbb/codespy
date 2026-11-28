#!/usr/bin/env python3
"""CODESPY Analysis Engine — Phase 1: 파일 스캔 | Phase 2: Java SQL 파서"""

import argparse
import json
import os
import sys
import time

# Windows CMD/PowerShell의 cp949 기본 인코딩 문제 방지
# Electron subprocess는 UTF-8로 읽으므로 stdout을 UTF-8로 강제 설정
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def log(msg: str) -> None:
    print(msg, flush=True)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="CODESPY Analysis Engine")
    parser.add_argument("--source", required=True, help="소스 루트 디렉토리 경로")
    parser.add_argument("--ollama-url", default="http://localhost:11434", help="Ollama API URL")
    parser.add_argument("--model", default="none", help="Ollama 모델 이름")
    parser.add_argument("--phase", default="1", help="분석 단계 (1~5)")
    return parser.parse_args()


def scan_files(source_dir: str, extensions: list[str]) -> list[str]:
    """소스 디렉토리를 재귀적으로 탐색하여 특정 확장자 파일 목록을 반환합니다."""
    result = []
    for root, _, files in os.walk(source_dir):
        for f in files:
            if any(f.endswith(ext) for ext in extensions):
                result.append(os.path.join(root, f))
    return result


def estimate_encoding_mix(java_files: list[str]) -> dict[str, int]:
    """파일 인코딩 분포를 추정합니다 (상위 50개 샘플)."""
    try:
        import chardet
    except ImportError:
        return {"chardet_not_installed": 1}

    counts: dict[str, int] = {}
    for path in java_files[:50]:
        try:
            with open(path, "rb") as f:
                raw = f.read(4096)
            detected = chardet.detect(raw)
            enc = (detected.get("encoding") or "unknown").lower()
            # 대표 레이블로 통일
            if "utf" in enc:
                label = "UTF-8"
            elif "euc" in enc or "949" in enc:
                label = "EUC-KR"
            elif "cp1252" in enc or "windows" in enc:
                label = "CP1252"
            else:
                label = enc.upper() or "UNKNOWN"
            counts[label] = counts.get(label, 0) + 1
        except Exception:
            counts["READ_ERROR"] = counts.get("READ_ERROR", 0) + 1
    return counts


def quick_scan_jdbc_calls(java_files: list[str]) -> dict[str, int]:
    """정규식으로 JdbcTemplate 계열 호출 수를 빠르게 집계합니다 (Phase 2 대비 예비 통계)."""
    import re

    jdbc_pattern = re.compile(
        r"\b(jdbcTemplate|namedJdbc|namedParameterJdbcTemplate|simpleJdbc)"
        r"\s*\.\s*(query|queryForList|queryForObject|queryForMap|update|batchUpdate|execute)\s*\(",
        re.IGNORECASE,
    )
    total = 0
    files_with_jdbc = 0

    for path in java_files:
        try:
            # 인코딩 오류 허용 모드로 읽기
            with open(path, "r", encoding="utf-8", errors="replace") as f:
                content = f.read()
            matches = jdbc_pattern.findall(content)
            if matches:
                total += len(matches)
                files_with_jdbc += 1
        except Exception:
            continue

    return {"total_calls": total, "files_with_jdbc": files_with_jdbc}


def run_phase1(args: argparse.Namespace) -> None:
    source_dir = os.path.abspath(args.source)

    if not os.path.isdir(source_dir):
        log(f"[ERROR] 소스 폴더를 찾을 수 없습니다: {source_dir}")
        sys.exit(1)

    log("=" * 60)
    log("  CODESPY Analysis Engine — Phase 1 PoC")
    log("=" * 60)
    log(f"[INFO] 소스 폴더  : {source_dir}")
    log(f"[INFO] Ollama URL  : {args.ollama_url}")
    log(f"[INFO] 모델        : {args.model}")
    log("")

    # ── Step 1: 파일 스캔 ─────────────────────────────────────────────────────
    log("[STEP 1/4] 파일 스캔 중...")
    t0 = time.perf_counter()

    java_files = scan_files(source_dir, [".java"])
    jsp_files = scan_files(source_dir, [".jsp"])
    xml_files = scan_files(source_dir, [".xml"])
    prop_files = scan_files(source_dir, [".properties"])

    elapsed_scan = time.perf_counter() - t0
    log(f"[STEP 1/4] 완료 ({elapsed_scan:.2f}s)")
    log(f"           .java       : {len(java_files):>6,}개")
    log(f"           .jsp        : {len(jsp_files):>6,}개")
    log(f"           .xml        : {len(xml_files):>6,}개")
    log(f"           .properties : {len(prop_files):>6,}개")
    log("")

    # ── Step 2: 인코딩 추정 ──────────────────────────────────────────────────
    log("[STEP 2/4] 인코딩 분포 추정 중... (상위 50개 샘플)")
    enc_dist = estimate_encoding_mix(java_files)
    for enc, cnt in enc_dist.items():
        log(f"           {enc:<12}: {cnt}개")
    log("")

    # ── Step 3: XML 파일 분류 예비 탐지 ──────────────────────────────────────
    log("[STEP 3/4] XML 파일 분류 중 (WebSquare / MyBatis / 기타)...")
    t1 = time.perf_counter()
    ws_count, mybatis_count = 0, 0
    for fp in xml_files[:200]:  # 상위 200개 샘플
        try:
            with open(fp, "r", encoding="utf-8", errors="replace") as f:
                snippet = f.read(2048)
            if "xmlns:w2" in snippet or "w2.Ajax" in snippet or "<w2:" in snippet:
                ws_count += 1
            elif "<mapper " in snippet or "mybatis" in snippet.lower():
                mybatis_count += 1
        except Exception:
            pass
    elapsed_xml = time.perf_counter() - t1
    log(f"[STEP 3/4] 완료 ({elapsed_xml:.2f}s) (샘플 최대 200개)")
    log(f"           WebSquare XML 감지 : {ws_count:>6,}개")
    log(f"           MyBatis Mapper XML : {mybatis_count:>6,}개")
    log("")
    jdbc_stats = quick_scan_jdbc_calls(java_files)

    # ── Step 4: 결과 JSON 출력 ───────────────────────────────────────────────
    log("[STEP 4/4] 결과 직렬화...")

    result = {
        "phase": 1,
        "status": "SUCCESS",
        "source_dir": source_dir,
        "scan": {
            "java_files": len(java_files),
            "jsp_files": len(jsp_files),
            "xml_files": len(xml_files),
            "properties_files": len(prop_files),
        },
        "encoding_distribution": enc_dist,
        "jdbc_preview": jdbc_stats,
        "java_file_preview": [
            os.path.relpath(p, source_dir).replace("\\", "/") for p in java_files[:10]
        ],
        "jsp_file_preview": [
            os.path.relpath(p, source_dir).replace("\\", "/") for p in jsp_files[:10]
        ],
    }

    log("")
    log("── JSON RESULT ─────────────────────────────────────────────")
    log(json.dumps(result, ensure_ascii=False, indent=2))
    log("────────────────────────────────────────────────────────────")
    log("")
    log("[CODESPY] Phase 1 PoC 완료.")
    log(f"          다음 단계: Phase 2 — Java Service 인라인 SQL 파서 구현")


def run_phase2(args: argparse.Namespace) -> None:
    """Phase 2: Java Service 인라인 SQL 파서 (패턴 1~7)."""
    source_dir = os.path.abspath(args.source)

    if not os.path.isdir(source_dir):
        log(f"[ERROR] 소스 폴더를 찾을 수 없습니다: {source_dir}")
        sys.exit(1)

    # engine 패키지 임포트
    sys.path.insert(0, os.path.dirname(__file__))
    try:
        from engine.processor import process_directory
        import javalang  # noqa: F401
    except ImportError as e:
        log(f"[ERROR] 의존성 누락: {e}")
        log("       pip install -r requirements.txt 를 실행하세요.")
        sys.exit(1)

    log("=" * 60)
    log("  CODESPY Analysis Engine — Phase 2: Java SQL 파서")
    log("=" * 60)
    log(f"[INFO] 소스 폴더  : {source_dir}")
    log(f"[INFO] Ollama URL  : {args.ollama_url}")
    log(f"[INFO] 모델        : {args.model}")
    log("")

    # Step 1: 파일 스캔
    log("[STEP 1/3] Java 파일 스캔 중...")
    t0 = time.perf_counter()
    java_files = scan_files(source_dir, [".java"])
    log(f"[STEP 1/3] 완료 ({time.perf_counter()-t0:.2f}s) — .java {len(java_files):,}개")
    log("")

    if not java_files:
        log("[WARN] .java 파일이 없습니다. 분석할 대상이 없습니다.")
        log(json.dumps({"phase": 2, "status": "NO_FILES"}, ensure_ascii=False))
        return

    # Step 2: SQL 추출
    log("[STEP 2/3] SQL 파싱 중 (상수 인덱싱 + 메서드 분석)...")

    processed_count = [0]

    def on_progress(file_path: str, idx: int, total: int) -> None:
        rel = os.path.relpath(file_path, source_dir).replace("\\", "/")
        pct = int(idx / total * 100)
        log(f"[PARSE] {pct:3d}% ({idx}/{total}) {rel}")
        processed_count[0] = idx

    t1 = time.perf_counter()
    result = process_directory(java_files, on_progress=on_progress)
    elapsed = time.perf_counter() - t1

    log(f"[STEP 2/3] 완료 ({elapsed:.2f}s)")
    log("")

    # Step 3: 결과 직렬화
    log("[STEP 3/3] 결과 직렬화...")
    summary = result.summary()

    output = {
        "phase": 2,
        "status": "SUCCESS",
        "source_dir": source_dir,
        "elapsed_seconds": round(elapsed, 2),
        "summary": summary,
        "service_results": [
            r.to_dict()
            for r in result.service_results
            if r.sql_patterns  # SQL이 있는 메서드만 포함
        ],
        "parse_failures": [f.to_dict() for f in result.parse_failures],
    }

    log("")
    log("── JSON RESULT ─────────────────────────────────────────────")
    log(json.dumps(output, ensure_ascii=False, indent=2))
    log("────────────────────────────────────────────────────────────")
    log("")
    log(f"[CODESPY] Phase 2 완료.")
    log(f"          파일 처리: {summary['files_processed']:,}개")
    log(f"          SQL 추출: {summary['sql_extracted']:,}건")
    log(f"          테이블 감지: {summary['tables_found']:,}개")
    log(f"          파싱 실패: {summary['parse_failures']:,}건")
    log(f"          다음 단계: Phase 3 — JSP/Controller 파서 & 의존성 트리")


def log_json(data: dict) -> None:
    """JSON 결과를 마커로 감싸서 출력합니다 (Electron이 파싱할 수 있도록)."""
    log("__CODESPY_JSON_START__")
    log(json.dumps(data, ensure_ascii=False, indent=2))
    log("__CODESPY_JSON_END__")


def run_phase3(args: argparse.Namespace) -> None:
    """Phase 3: WebSquare/JSP + MyBatis + Controller 파서 + 의존성 체인 + SQLite 캐시."""
    source_dir = os.path.abspath(args.source)

    if not os.path.isdir(source_dir):
        log(f"[ERROR] 소스 폴더를 찾을 수 없습니다: {source_dir}")
        sys.exit(1)

    sys.path.insert(0, os.path.dirname(__file__))
    try:
        from engine.jsp_parser import parse_jsp_files
        from engine.websquare_parser import (
            parse_websquare_files, parse_websquare_screens, is_websquare_file,
        )
        from engine.mybatis_parser import (
            parse_mybatis_files, parse_mapper_java_files,
            build_mybatis_index, is_mybatis_file,
        )
        from engine.anyframe_parser import (
            parse_anyframe_files, build_anyframe_index,
            parse_anyframe_callers, is_anyframe_file,
        )
        from engine.controller_parser import parse_controller_file, parse_service_impl_files
        from engine.chain_builder import build_chain
        from engine.miplatform_parser import analyze_miplatform, is_miplatform_file
        from engine import cache
    except ImportError as e:
        log(f"[ERROR] 의존성 누락: {e}")
        log("       pip install -r requirements.txt 를 실행하세요.")
        sys.exit(1)

    log("=" * 60)
    log("  CODESPY Analysis Engine — Phase 3: 의존성 체인")
    log("  아키텍처: WebSquare/MiPlatform/JSP → Controller → Service → MyBatis")
    log("=" * 60)
    log(f"[INFO] 소스 폴더  : {source_dir}")
    log("")

    # ── Step 1: 파일 스캔 ─────────────────────────────────────────────────────
    log("[STEP 1/5] 파일 스캔 중...")
    t0 = time.perf_counter()
    java_files = scan_files(source_dir, [".java"])
    jsp_files  = scan_files(source_dir, [".jsp"])
    xml_files  = scan_files(source_dir, [".xml"])
    js_files   = scan_files(source_dir, [".js"])
    sql_files  = scan_files(source_dir, [".sql"])
    log(
        f"[STEP 1/5] 완료 ({time.perf_counter()-t0:.2f}s) — "
        f".java {len(java_files):,}개 / .jsp {len(jsp_files):,}개 / .xml {len(xml_files):,}개"
    )
    log("")

    # ── Step 2: WebSquare XML + JSP URL 추출 ──────────────────────────────────
    log("[STEP 2/5] WebSquare XML + JSP URL 추출 중...")
    t2 = time.perf_counter()

    # XML 파일을 MiPlatform / WebSquare / MyBatis / Anyframe 으로 분류
    mip_xml_files: list[str] = []
    ws_xml_files: list[str] = []
    mybatis_xml_files: list[str] = []
    anyframe_xml_files: list[str] = []
    for fp in xml_files:
        try:
            from engine.utils import read_file_safe
            snippet = read_file_safe(fp)[:4096]
            if is_miplatform_file(snippet):
                mip_xml_files.append(fp)
            elif is_websquare_file(snippet):
                ws_xml_files.append(fp)
            elif is_mybatis_file(snippet):
                mybatis_xml_files.append(fp)
            elif is_anyframe_file(snippet):
                anyframe_xml_files.append(fp)
        except Exception:
            pass

    # WebSquare URL 추출
    ws_results = parse_websquare_files(ws_xml_files)
    log(f"           WebSquare XML {len(ws_xml_files):,}개 → URL {len(ws_results):,}건")

    # WebSquare 화면 구조 분석 (xf:submission, DataList, 컴포넌트, 이벤트 흐름)
    ws_screens = parse_websquare_screens(ws_xml_files)
    log(f"           화면 구조 분석: {len(ws_screens):,}개 화면")

    # JSP URL 추출
    jsp_results = []
    for i, fp in enumerate(jsp_files):
        pct = int((i + 1) / max(len(jsp_files), 1) * 100)
        if pct % 20 == 0 or i == 0:
            rel = os.path.relpath(fp, source_dir).replace("\\", "/")
            log(f"[JSP]  {pct:3d}% ({i+1}/{len(jsp_files)}) {rel}")
        try:
            batch = parse_jsp_files([fp])
            jsp_results.extend(batch)
        except Exception:
            pass

    # WebSquare + JSP URL 통합
    all_url_refs = list(ws_results) + list(jsp_results)
    log(
        f"[STEP 2/5] 완료 ({time.perf_counter()-t2:.2f}s) — "
        f"JSP URL {len(jsp_results):,}건 + WebSquare URL {len(ws_results):,}건 = {len(all_url_refs):,}건"
    )
    log("")

    # ── Step 3: Controller 파싱 (Spring / Anyframe @RequestMapping 계열) ──────
    log("[STEP 3/5] Controller 파싱 중 (Spring/Anyframe)...")
    t3 = time.perf_counter()

    ctrl_results = []
    for i, fp in enumerate(java_files):
        pct = int((i + 1) / max(len(java_files), 1) * 100)
        if pct % 10 == 0:
            rel = os.path.relpath(fp, source_dir).replace("\\", "/")
            log(f"[CTRL] {pct:3d}% ({i+1}/{len(java_files)}) {rel}")
        try:
            r = parse_controller_file(fp)
            if r:
                ctrl_results.append(r)
        except Exception:
            pass

    log(f"[STEP 3/5] 완료 ({time.perf_counter()-t3:.2f}s) — Controller {len(ctrl_results):,}개")
    log("")

    # ── Step 3b: Service 구현체 파싱 (Controller→Service→Mapper 2단계 체인) ──────
    log("[STEP 3b] Service 구현체 파싱 중 (@Service 클래스 메서드별 매퍼 호출 추출)...")
    t3b = time.perf_counter()
    svc_impl_map = parse_service_impl_files(java_files)
    log(
        f"[STEP 3b] 완료 ({time.perf_counter()-t3b:.2f}s) — "
        f"Service 구현체 {len(svc_impl_map):,}개 클래스"
    )
    log("")

    # ── Step 4: MyBatis XML SQL 파싱 ──────────────────────────────────────────
    log(f"[STEP 4/5] MyBatis XML Mapper SQL 파싱 중... ({len(mybatis_xml_files):,}개 파일)")
    t4 = time.perf_counter()

    mybatis_sqls = parse_mybatis_files(mybatis_xml_files)

    # @Mapper Java 어노테이션 SQL 추가 (@Select/@Insert/@Update/@Delete)
    mapper_ann_sqls = parse_mapper_java_files(java_files)
    if mapper_ann_sqls:
        log(f"           @Mapper 어노테이션 SQL {len(mapper_ann_sqls):,}건 추가")
        mybatis_sqls.extend(mapper_ann_sqls)

    mybatis_idx  = build_mybatis_index(mybatis_sqls)

    # MyBatis SQL 요약
    mybatis_table_set: set[str] = set()
    for sql in mybatis_sqls:
        mybatis_table_set.update(sql.tables)

    log(
        f"[STEP 4/5] 완료 ({time.perf_counter()-t4:.2f}s) — "
        f"SQL {len(mybatis_sqls):,}건 / 테이블 {len(mybatis_table_set):,}개"
    )
    log("")

    # ── Step 4b: Anyframe queryService + Velocity XML 파싱 ───────────────────
    log(f"[STEP 4b] Anyframe *-queries.xml 파싱 중... ({len(anyframe_xml_files):,}개 파일)")
    t4b = time.perf_counter()
    anyframe_sqls    = parse_anyframe_files(anyframe_xml_files)
    anyframe_idx     = build_anyframe_index(anyframe_sqls)
    anyframe_callers = parse_anyframe_callers(java_files)
    log(
        f"[STEP 4b] 완료 ({time.perf_counter()-t4b:.2f}s) — "
        f"Anyframe SQL {len(anyframe_sqls):,}건 / queryService 호출 클래스 {len(anyframe_callers):,}개"
    )
    log("")

    # ── Step 4c: JDBC 인라인 SQL (PreparedStatement / JdbcTemplate) 파싱 ─────
    log("[STEP 4c] JDBC 인라인 SQL 파싱 중 (PreparedStatement / JdbcTemplate)...")
    t4c = time.perf_counter()
    jdbc_service_results: list = []
    if java_files:
        try:
            from engine.processor import process_directory
            jdbc_result = process_directory(java_files)
            jdbc_service_results = jdbc_result.service_results
        except Exception as e:
            log(f"[WARN] JDBC 인라인 SQL 파싱 실패: {e}")
    log(
        f"[STEP 4c] 완료 ({time.perf_counter()-t4c:.2f}s) — "
        f"JDBC 인라인 SQL 메서드 {len(jdbc_service_results):,}개"
    )
    log("")

    # ── Step 4d: MiPlatform 화면 기준 분석 (메뉴 → 화면 → 이벤트 → 서비스 → SQL) ─
    miplatform_result = None
    miplatform_url_refs: list = []
    if mip_xml_files:
        log(f"[STEP 4d] MiPlatform 화면 분석 중... (XML {len(mip_xml_files):,}개)")
        t4d = time.perf_counter()
        try:
            from engine.websquare_parser import WebSquareUrlResult
            miplatform_result = analyze_miplatform(
                source_dir=source_dir,
                xml_files=mip_xml_files,
                js_files=js_files,
                sql_files=sql_files,
                java_files=java_files,
                jsp_files=jsp_files,
                controller_results=ctrl_results,
                mybatis_index=mybatis_idx,
            )
            # *.do 트랜잭션은 엔드포인트 체인에도 화면 참조로 연결 (*.jsp 직접 호출은 MiPlatform 탭에서 표시)
            for scr in (miplatform_result or {}).get('screens', []):
                for tx in scr['transactions']:
                    if tx['server_path'] and not tx['server_path'].lower().endswith('.jsp'):
                        miplatform_url_refs.append(WebSquareUrlResult(
                            file_path=scr['file_path'],
                            url=tx['server_path'],
                            source_type='MIPLATFORM_TRANSACTION',
                            http_method='POST',
                            line_no=tx['line_no'],
                        ))
        except Exception as e:
            log(f"[WARN] MiPlatform 분석 실패: {e}")
        if miplatform_result:
            ms = miplatform_result['summary']
            log(
                f"[STEP 4d] 완료 ({time.perf_counter()-t4d:.2f}s) — "
                f"화면 {ms['screens']:,}개 / 메뉴 {ms['menus']:,}개 / "
                f"트랜잭션 {ms['transactions']:,}건 (서버 추적 {ms['traced_transactions']:,}건) / "
                f"화면 연계 {ms['links']:,}건"
            )
        log("")

    # ── Step 5: 체인 연결 ─────────────────────────────────────────────────────
    log("[STEP 5/5] 의존성 체인 연결 중...")
    t5 = time.perf_counter()
    chain = build_chain(
        all_url_refs + miplatform_url_refs,
        ctrl_results,
        jdbc_service_results,    # JDBC 인라인 SQL (MyBatis/Anyframe 미매핑 시 폴백)
        mybatis_index=mybatis_idx,
        service_impl_map=svc_impl_map,
        anyframe_caller_map=anyframe_callers,
        anyframe_index=anyframe_idx,
    )
    log(f"[STEP 5/5] 완료 ({time.perf_counter()-t5:.2f}s)")
    log("")

    total_elapsed = time.perf_counter() - t0
    output = {
        "phase": 3,
        "status": "SUCCESS",
        "source_dir": source_dir,
        "elapsed_seconds": round(total_elapsed, 2),
        "architecture": (
            "MiPlatform/JSP + Controller + Service + DAO + MyBatis XML" if miplatform_result
            else "WebSquare/JSP + Controller + Service + MyBatis XML"
        ),
        "jsp_url_count": len(jsp_results),
        "websquare_url_count": len(ws_results),
        "miplatform_url_count": len(miplatform_url_refs),
        "mybatis_sql_count":   len(mybatis_sqls),
        "mybatis_xml_files":   len(mybatis_xml_files),
        "anyframe_sql_count":  len(anyframe_sqls),
        "anyframe_xml_files":  len(anyframe_xml_files),
        "controller_count":    len(ctrl_results),
        "chain": chain.to_dict(),
        "websquare_screens": ws_screens,
        "miplatform": miplatform_result,
    }

    # SQLite 캐시 저장
    try:
        cache.save_result(source_dir, 3, output)
        log("[INFO] 분석 결과가 캐시에 저장되었습니다.")
    except Exception as e:
        log(f"[WARN] 캐시 저장 실패: {e}")

    log_json(output)

    summary = chain.summary()
    log(f"[CODESPY] Phase 3 완료.")
    log(f"          엔드포인트: {summary['total_endpoints']:,}개")
    log(f"          SQL 포함 엔드포인트: {summary['endpoints_with_sql']:,}개")
    log(f"          관련 테이블: {summary['unique_tables']:,}개")
    log(f"          MyBatis SQL: {len(mybatis_sqls):,}건 / WebSquare URL: {len(ws_results):,}건")
    log(f"          ※ Java 인라인 SQL 분석 제외 (MyBatis XML만 사용)")


def run_phase_load(args: argparse.Namespace) -> None:
    """캐시된 Phase 3 분석 결과를 즉시 로드합니다 (재분석 없음)."""
    source_dir = os.path.abspath(args.source)

    if not os.path.isdir(source_dir):
        log(f"[ERROR] 소스 폴더를 찾을 수 없습니다: {source_dir}")
        sys.exit(1)

    sys.path.insert(0, os.path.dirname(__file__))
    try:
        from engine import cache
    except ImportError as e:
        log(f"[ERROR] 의존성 누락: {e}")
        sys.exit(1)

    log("[INFO] 캐시에서 분석 결과 로드 중...")
    result = cache.load_result(source_dir, 3)

    if result is None:
        log("[ERROR] 캐시된 분석 결과가 없습니다. 먼저 분석을 실행하세요.")
        sys.exit(1)

    log("[CODESPY] 캐시 로드 완료.")
    log_json(result)


def main() -> None:
    args = parse_args()

    phase = args.phase.strip()
    if phase == "1":
        run_phase1(args)
    elif phase == "2":
        run_phase2(args)
    elif phase == "3":
        run_phase3(args)
    elif phase == "load":
        run_phase_load(args)
    else:
        log(f"[ERROR] 아직 구현되지 않은 Phase입니다: {phase}")
        sys.exit(1)


if __name__ == "__main__":
    main()
