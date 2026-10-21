"""pytest 단위 테스트 — Phase 3: JSP 파서 / Controller 파서 / 체인 연결 / 캐시."""

import os
import sys
import tempfile

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)

from engine.jsp_parser import parse_jsp, parse_jsp_files, JspUrlResult
from engine.controller_parser import parse_controller_file, parse_controller_files
from engine.chain_builder import build_chain, _normalize_url, _url_matches
from engine import cache

SAMPLES = os.path.join(os.path.dirname(__file__), 'samples')
JSP_FILE  = os.path.join(SAMPLES, 'SampleUserList.jsp')
CTRL_FILE = os.path.join(SAMPLES, 'SampleUserController.java')
USER_SVC  = os.path.join(SAMPLES, 'SampleUserService.java')
ORDER_SVC = os.path.join(SAMPLES, 'SampleOrderService.java')


# ── JSP 파서 ─────────────────────────────────────────────────────────────────

class TestJspParser:

    def _results(self) -> list[JspUrlResult]:
        with open(JSP_FILE, encoding='utf-8') as f:
            src = f.read()
        return parse_jsp(JSP_FILE, src)

    def test_form_action_get(self):
        results = self._results()
        urls = [r.url for r in results]
        assert '/user/list' in urls

    def test_form_action_post(self):
        results = self._results()
        post_forms = [r for r in results if r.url == '/user/save' and r.source_type == 'FORM_ACTION']
        assert post_forms, "/user/save POST form이 추출되어야 합니다"
        assert post_forms[0].http_method == 'POST'

    def test_jstl_url(self):
        results = self._results()
        jstl = [r for r in results if r.source_type == 'JSTL_URL']
        jstl_urls = [r.url for r in jstl]
        assert '/user/detail' in jstl_urls

    def test_href(self):
        results = self._results()
        hrefs = [r for r in results if r.source_type == 'HREF']
        urls = [r.url for r in hrefs]
        assert any('/user/delete' in u for u in urls)

    def test_ajax_obj(self):
        results = self._results()
        ajax = [r for r in results if r.source_type == 'AJAX' and r.url == '/user/search']
        assert ajax, "$.ajax url='/user/search' 가 추출되어야 합니다"
        assert ajax[0].http_method == 'POST'

    def test_ajax_call_get(self):
        results = self._results()
        ajax = [r for r in results if r.url == '/user/load' and r.source_type == 'AJAX']
        assert ajax, "$.get '/user/load' 가 추출되어야 합니다"
        assert ajax[0].http_method == 'GET'

    def test_ajax_call_post(self):
        results = self._results()
        ajax = [r for r in results if r.url == '/user/delete' and r.source_type == 'AJAX']
        assert ajax, "$.post '/user/delete' 가 추출되어야 합니다"
        assert ajax[0].http_method == 'POST'

    def test_js_nav(self):
        results = self._results()
        nav = [r for r in results if r.source_type == 'JS_NAV']
        urls = [r.url for r in nav]
        assert '/order/list' in urls

    def test_fetch(self):
        results = self._results()
        fetch = [r for r in results if r.source_type == 'FETCH']
        assert fetch, "fetch('/user/update', ...) 가 추출되어야 합니다"
        assert fetch[0].http_method == 'PUT'

    def test_line_numbers(self):
        results = self._results()
        for r in results:
            assert r.line_no >= 1, f"line_no는 1 이상이어야 합니다: {r}"

    def test_skip_external_urls(self):
        results = self._results()
        for r in results:
            assert not r.url.startswith('http'), f"외부 URL이 포함되어서는 안 됩니다: {r.url}"
            assert not r.url.startswith('javascript:'), f"javascript: URL이 포함되어서는 안 됩니다"

    def test_parse_jsp_files_batch(self):
        results = parse_jsp_files([JSP_FILE])
        assert len(results) > 0


# ── Controller 파서 ──────────────────────────────────────────────────────────

class TestControllerParser:

    def _result(self):
        return parse_controller_file(CTRL_FILE)

    def test_controller_detected(self):
        result = self._result()
        assert result is not None, "SampleUserController.java가 Controller로 인식되어야 합니다"

    def test_class_name(self):
        result = self._result()
        assert result.class_name == 'SampleUserController'

    def test_base_url(self):
        result = self._result()
        assert result.base_url == '/user'

    def test_get_mapping(self):
        result = self._result()
        assert result is not None
        methods_dict = {m.method_name: m for m in result.methods}
        assert 'getUserList' in methods_dict
        gul = methods_dict['getUserList']
        assert 'GET' in gul.http_methods
        assert '/user/list' in gul.url_pattern

    def test_post_mapping(self):
        result = self._result()
        assert result is not None
        methods_dict = {m.method_name: m for m in result.methods}
        assert 'saveUser' in methods_dict
        su = methods_dict['saveUser']
        assert 'POST' in su.http_methods

    def test_put_mapping(self):
        result = self._result()
        assert result is not None
        methods_dict = {m.method_name: m for m in result.methods}
        assert 'updateUser' in methods_dict
        uu = methods_dict['updateUser']
        assert 'PUT' in uu.http_methods

    def test_request_mapping_multi_method(self):
        result = self._result()
        assert result is not None
        methods_dict = {m.method_name: m for m in result.methods}
        assert 'searchUser' in methods_dict
        su = methods_dict['searchUser']
        assert len(su.http_methods) >= 1

    def test_service_calls_detected(self):
        result = self._result()
        assert result is not None
        methods_dict = {m.method_name: m for m in result.methods}
        gul = methods_dict.get('getUserList')
        assert gul is not None
        beans = [b for b, _ in gul.service_calls]
        assert any('userService' in b.lower() or 'user' in b.lower() for b in beans), \
            f"userService 호출이 감지되어야 합니다. 실제: {gul.service_calls}"

    def test_non_controller_returns_none(self):
        result = parse_controller_file(USER_SVC)
        assert result is None, "서비스 파일은 Controller로 인식되어서는 안 됩니다"

    def test_parse_controller_files_batch(self):
        results = parse_controller_files([CTRL_FILE, USER_SVC])
        assert len(results) == 1
        assert results[0].class_name == 'SampleUserController'


# ── URL 정규화 / 매칭 ──────────────────────────────────────────────────────────

class TestUrlMatching:

    def test_exact_match(self):
        assert _url_matches('/user/list', '/user/list')

    def test_extension_ignored(self):
        assert _url_matches('/user/list.do', '/user/list')

    def test_trailing_slash_ignored(self):
        assert _normalize_url('/user/list/') == '/user/list'

    def test_path_variable(self):
        assert _url_matches('/user/123', '/user/{userId}')

    def test_context_path_stripped(self):
        url = '${pageContext.request.contextPath}/user/list'
        assert _normalize_url(url) == '/user/list'

    def test_query_string_stripped(self):
        assert _normalize_url('/user/list?page=1') == '/user/list'

    def test_no_match(self):
        assert not _url_matches('/order/list', '/user/list')


# ── 체인 연결 ─────────────────────────────────────────────────────────────────

class TestChainBuilder:

    def _build(self):
        from engine.processor import process_directory
        from engine.java_analyzer import analyze_java_file

        java_files = [USER_SVC, ORDER_SVC]
        java_result = process_directory(java_files)

        jsp_urls = parse_jsp_files([JSP_FILE])
        ctrl_results = parse_controller_files([CTRL_FILE])
        chain = build_chain(jsp_urls, ctrl_results, java_result.service_results)
        return chain

    def test_endpoints_built(self):
        chain = self._build()
        assert len(chain.endpoints) > 0, "엔드포인트가 생성되어야 합니다"

    def test_jsp_url_linked_to_endpoint(self):
        chain = self._build()
        # /user/list JSP form action → /user/list GET Controller
        matched = [ep for ep in chain.endpoints if 'list' in ep.url]
        assert matched, "/user/list 엔드포인트가 체인에 포함되어야 합니다"

    def test_endpoint_has_controller_info(self):
        chain = self._build()
        for ep in chain.endpoints:
            assert ep.controller_class, "controller_class가 있어야 합니다"
            assert ep.controller_method, "controller_method가 있어야 합니다"
            assert ep.url, "url이 있어야 합니다"

    def test_summary_keys(self):
        chain = self._build()
        s = chain.summary()
        assert 'total_endpoints' in s
        assert 'endpoints_with_sql' in s
        assert 'unique_tables' in s
        assert 'unmatched_jsp_urls' in s
        assert 'unmatched_controllers' in s

    def test_to_dict_serializable(self):
        import json
        chain = self._build()
        d = chain.to_dict()
        json.dumps(d)  # 직렬화 오류 없어야 함


# ── SQLite 캐시 ───────────────────────────────────────────────────────────────

class TestCache:

    def test_save_and_load(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            data = {'phase': 3, 'status': 'SUCCESS', 'data': [1, 2, 3]}
            cache.save_result(tmpdir, 3, data)
            loaded = cache.load_result(tmpdir, 3)
            assert loaded is not None
            assert loaded['phase'] == 3
            assert loaded['data'] == [1, 2, 3]
            assert '_cached_at' in loaded

    def test_load_missing(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            result = cache.load_result(tmpdir, 3)
            assert result is None

    def test_overwrite(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cache.save_result(tmpdir, 3, {'v': 1})
            cache.save_result(tmpdir, 3, {'v': 2})
            loaded = cache.load_result(tmpdir, 3)
            assert loaded['v'] == 2

    def test_invalidate(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cache.save_result(tmpdir, 3, {'v': 1})
            cache.invalidate(tmpdir, 3)
            assert cache.load_result(tmpdir, 3) is None

    def test_phase_isolation(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cache.save_result(tmpdir, 2, {'v': 'phase2'})
            cache.save_result(tmpdir, 3, {'v': 'phase3'})
            p2 = cache.load_result(tmpdir, 2)
            p3 = cache.load_result(tmpdir, 3)
            assert p2['v'] == 'phase2'
            assert p3['v'] == 'phase3'
