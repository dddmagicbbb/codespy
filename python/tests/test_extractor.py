"""pytest 단위 테스트 — Java Service 인라인 SQL 파서 (패턴 1~7)."""

import os
import sys

import pytest

# 프로젝트 루트를 sys.path에 추가
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)

from engine.java_analyzer import analyze_java_file, _collect_class_constants
from engine.processor import build_constants_index
from engine.sql_meta import analyze_sql
from engine.utils import looks_like_sql

SAMPLES = os.path.join(os.path.dirname(__file__), 'samples')
USER_SVC = os.path.join(SAMPLES, 'SampleUserService.java')
ORDER_SVC = os.path.join(SAMPLES, 'SampleOrderService.java')
SQL_CONST = os.path.join(SAMPLES, 'SqlConstants.java')


# ── 유틸 ─────────────────────────────────────────────────────────────────────

def get_method_results(file_path, method_name, constants_map=None):
    results, failures = analyze_java_file(file_path, constants_map or {})
    for r in results:
        if r.service_method == method_name and r.sql_patterns:
            return r.sql_patterns
    return []


# ── looks_like_sql ────────────────────────────────────────────────────────────

class TestLooksLikeSql:
    def test_select(self):
        assert looks_like_sql("SELECT USER_ID FROM TB_USER WHERE USE_YN='Y'")

    def test_insert(self):
        assert looks_like_sql("INSERT INTO TB_USER VALUES (?, ?, SYSDATE)")

    def test_update(self):
        assert looks_like_sql("UPDATE TB_USER SET USER_NM=? WHERE USER_ID=?")

    def test_not_sql(self):
        assert not looks_like_sql("hello world")
        assert not looks_like_sql("")
        assert not looks_like_sql("   ")

    def test_short(self):
        assert not looks_like_sql("SELECT")  # 너무 짧음


# ── SQL 메타 분석 ─────────────────────────────────────────────────────────────

class TestSqlMeta:
    def test_select_dml_type(self):
        dml, tables, cols, where = analyze_sql(
            "SELECT USER_ID, USER_NM FROM TB_USER WHERE USER_ID = ?"
        )
        assert dml == 'SELECT'

    def test_table_extraction(self):
        _, tables, _, _ = analyze_sql(
            "SELECT A.USER_ID FROM TB_USER A LEFT JOIN TB_DEPT B ON A.DEPT_CD = B.DEPT_CD"
        )
        assert 'TB_USER' in tables
        assert 'TB_DEPT' in tables

    def test_column_extraction(self):
        _, _, cols, _ = analyze_sql(
            "SELECT USER_ID, USER_NM, EMAIL FROM TB_USER WHERE USE_YN='Y'"
        )
        assert 'USER_ID' in cols
        assert 'USER_NM' in cols
        assert 'EMAIL' in cols

    def test_where_column_extraction(self):
        _, _, _, where = analyze_sql(
            "SELECT * FROM TB_USER WHERE USER_ID = ? AND USE_YN = 'Y'"
        )
        assert 'USER_ID' in where
        assert 'USE_YN' in where

    def test_insert(self):
        dml, tables, _, _ = analyze_sql(
            "INSERT INTO TB_USER (USER_ID, USER_NM) VALUES (?, ?)"
        )
        assert dml == 'INSERT'
        assert 'TB_USER' in tables

    def test_update(self):
        dml, tables, _, where = analyze_sql(
            "UPDATE TB_USER SET USER_NM = ? WHERE USER_ID = ?"
        )
        assert dml == 'UPDATE'
        assert 'TB_USER' in tables
        assert 'USER_ID' in where


# ── 패턴 5: 상수 인덱서 ──────────────────────────────────────────────────────

class TestConstantsIndex:
    def test_build_constants_index(self):
        consts = build_constants_index([SQL_CONST])
        assert 'SELECT_USER_LIST' in consts
        assert 'INSERT_LOG' in consts
        assert 'SELECT_ORDER_DETAIL' in consts

    def test_sql_content(self):
        consts = build_constants_index([SQL_CONST])
        sql = consts.get('SELECT_USER_LIST', '')
        assert 'TB_USER' in sql
        assert 'SELECT' in sql.upper()

    def test_full_key(self):
        consts = build_constants_index([SQL_CONST])
        assert 'SqlConstants.SELECT_USER_LIST' in consts

    def test_concat_constant(self):
        consts = build_constants_index([SQL_CONST])
        sql = consts.get('SELECT_ORDER_DETAIL', '')
        assert 'TB_ORDER' in sql
        assert 'TB_ITEM' in sql


# ── 패턴 1: String 단순 할당 ─────────────────────────────────────────────────

class TestPattern1:
    def test_get_user_by_id(self):
        patterns = get_method_results(USER_SVC, 'getUserById')
        assert patterns, "getUserById에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert sql.dml_type == 'SELECT'
        assert 'TB_USER' in sql.tables
        assert sql.pattern_type == 'STRING_ASSIGN'

    def test_count_user(self):
        patterns = get_method_results(USER_SVC, 'countUser')
        assert patterns
        assert patterns[0].dml_type == 'SELECT'
        assert 'TB_USER' in patterns[0].tables


# ── 패턴 2: String + 연결 ─────────────────────────────────────────────────────

class TestPattern2:
    def test_get_user_list(self):
        patterns = get_method_results(USER_SVC, 'getUserList')
        assert patterns, "getUserList에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert sql.pattern_type == 'STRING_CONCAT'
        assert 'TB_USER' in sql.tables
        assert 'TB_DEPT' in sql.tables
        assert sql.dml_type == 'SELECT'

    def test_update_user_name(self):
        patterns = get_method_results(USER_SVC, 'updateUserName')
        assert patterns
        sql = patterns[0]
        assert sql.dml_type == 'UPDATE'
        assert 'TB_USER' in sql.tables


# ── 패턴 3: StringBuilder append() ───────────────────────────────────────────

class TestPattern3:
    def test_get_dept_list(self):
        patterns = get_method_results(USER_SVC, 'getDeptList')
        assert patterns, "getDeptList에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert sql.pattern_type == 'STRINGBUILDER_APPEND'
        assert 'TB_DEPT' in sql.tables
        assert sql.dml_type == 'SELECT'

    def test_stringbuffer_chain(self):
        patterns = get_method_results(USER_SVC, 'getRoleList')
        assert patterns, "getRoleList (StringBuffer 체인)에서 SQL이 추출되지 않았습니다"
        assert 'TB_ROLE' in patterns[0].tables


# ── 패턴 4: 조건 분기 동적 SQL ────────────────────────────────────────────────

class TestPattern4:
    def test_search_users_dynamic(self):
        patterns = get_method_results(USER_SVC, 'searchUsers')
        assert patterns, "searchUsers에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert sql.is_dynamic, "동적 SQL로 마킹되어야 합니다"
        assert 'TB_USER' in sql.tables
        # [CONDITIONAL] 조각이 포함되어야 함
        assert sql.dynamic_fragments, "동적 조각이 있어야 합니다"

    def test_dynamic_fragments_content(self):
        patterns = get_method_results(USER_SVC, 'searchUsers')
        assert patterns
        frags = patterns[0].dynamic_fragments
        frag_sqls = ' '.join(f.sql for f in frags)
        # 조건 분기 내 SQL 조각이 포함되어야 함
        assert any('USER_ID' in f.sql or 'DEPT_CD' in f.sql or 'USE_YN' in f.sql for f in frags)


# ── 패턴 5: 상수 클래스 참조 ─────────────────────────────────────────────────

class TestPattern5:
    def test_constant_ref_resolved(self):
        consts = build_constants_index([SQL_CONST])
        patterns = get_method_results(ORDER_SVC, 'getUserList', consts)
        assert patterns, "getUserList (상수 참조)에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert 'TB_USER' in sql.tables
        assert sql.pattern_type == 'CONSTANT_REF'

    def test_insert_constant(self):
        consts = build_constants_index([SQL_CONST])
        patterns = get_method_results(ORDER_SVC, 'insertLog', consts)
        assert patterns
        assert patterns[0].dml_type == 'INSERT'


# ── 패턴 7: 메서드 분리 조합 ─────────────────────────────────────────────────

class TestPattern7:
    def test_method_separated_sql(self):
        patterns = get_method_results(ORDER_SVC, 'getOrderList')
        assert patterns, "getOrderList (메서드 분리)에서 SQL이 추출되지 않았습니다"
        sql = patterns[0]
        assert 'TB_ORDER' in sql.tables
        assert sql.dml_type == 'SELECT'


# ── 전체 파일 분석 통합 테스트 ───────────────────────────────────────────────

class TestIntegration:
    def test_user_service_total_sql(self):
        results, failures = analyze_java_file(USER_SVC, {})
        total_sql = sum(len(r.sql_patterns) for r in results)
        assert total_sql >= 5, f"최소 5개 SQL 기대, 실제: {total_sql}"

    def test_no_critical_failures(self):
        _, failures = analyze_java_file(USER_SVC, {})
        critical = [f for f in failures if f.reason in ('SYNTAX_ERROR', 'ENCODING_ERROR')]
        assert not critical, f"치명적 파싱 오류: {critical}"

    def test_parse_status(self):
        results, _ = analyze_java_file(USER_SVC, {})
        for r in results:
            for sql in r.sql_patterns:
                assert sql.parse_status in ('SUCCESS', 'PARTIAL', 'FAILED')

    def test_all_samples_parseable(self):
        for fname in ('SampleUserService.java', 'SampleOrderService.java', 'SqlConstants.java'):
            fpath = os.path.join(SAMPLES, fname)
            results, failures = analyze_java_file(fpath, {})
            syntax_failures = [f for f in failures if f.reason == 'SYNTAX_ERROR']
            assert not syntax_failures, f"{fname}: 구문 오류 발생 — {syntax_failures}"
