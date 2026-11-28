"""pytest — MiPlatform 화면 기준 분석 (samples/miplatform/analysis/expected_trace.md 정답지 기준)."""

import os
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)

from main import scan_files
from engine.controller_parser import parse_controller_files
from engine.mybatis_parser import parse_mybatis_files, build_mybatis_index
from engine.miplatform_parser import (
    analyze_miplatform, parse_ds_mapping, read_text, is_miplatform_form,
)
from engine.sql_meta import table_crud, merge_crud

SAMPLE = os.path.join(os.path.dirname(__file__), 'samples', 'miplatform')


@pytest.fixture(scope='module')
def result() -> dict:
    java = scan_files(SAMPLE, ['.java'])
    xml = scan_files(SAMPLE, ['.xml'])
    return analyze_miplatform(
        source_dir=SAMPLE,
        xml_files=xml,
        js_files=scan_files(SAMPLE, ['.js']),
        sql_files=scan_files(SAMPLE, ['.sql']),
        java_files=java,
        jsp_files=scan_files(SAMPLE, ['.jsp']),
        controller_results=parse_controller_files(java),
        mybatis_index=build_mybatis_index(parse_mybatis_files(xml)),
    )


def _screen(result: dict, screen_id: str) -> dict:
    return next(s for s in result['screens'] if s['screen_id'] == screen_id)


def _tx(screen: dict, svc_id: str) -> dict:
    return next(t for t in screen['transactions'] if t['svc_id'] == svc_id)


def _sql_ids(tx: dict) -> set[str]:
    return {s['sql_id'] for s in tx['server']['sqls']}


# ── 기본 유틸 ─────────────────────────────────────────────────────────────────

class TestBasics:
    def test_euc_kr_form_is_decoded(self):
        text = read_text(os.path.join(SAMPLE, 'client', 'CUS', 'CUS0010.xml'))
        assert '고객관리' in text
        assert is_miplatform_form(text)

    def test_ds_mapping_in_with_update_flag(self):
        assert parse_ds_mapping('ds_list=ds_list:U', 'in') == [
            {'server': 'ds_list', 'client': 'ds_list', 'updated_only': True},
        ]

    def test_ds_mapping_out_different_names(self):
        assert parse_ds_mapping('ds_grade=ds_code', 'out') == [
            {'client': 'ds_grade', 'server': 'ds_code', 'updated_only': False},
        ]

    def test_table_crud_update_with_subquery(self):
        sql = 'UPDATE TB_CUST C SET C.X = (SELECT MAX(O.D) FROM TB_ORDER O) WHERE C.ID = ?'
        assert table_crud(sql, 'UPDATE', ['TB_CUST', 'TB_ORDER']) == {'TB_CUST': 'U', 'TB_ORDER': 'R'}

    def test_merge_crud_order(self):
        assert merge_crud('RU', 'C') == 'CRU'


# ── 1. 메뉴 → 화면 ────────────────────────────────────────────────────────────

class TestMenus:
    def test_menu_screen_mapping(self, result):
        menus = {m['menu_id']: m for m in result['menus']}
        assert menus['M0101']['screen_url'] == 'CUS::CUS0010.xml'
        assert menus['M0101']['menu_name'] == '고객관리'
        assert menus['M0201']['screen_url'] == 'ORD::ORD0010.xml'
        assert menus['M0201']['file'].endswith(os.path.join('client', 'ORD', 'ORD0010.xml'))

    def test_screens_and_popup(self, result):
        assert {s['screen_id'] for s in result['screens']} == {'CUS0010', 'CUSP010', 'ORD0010'}
        assert _screen(result, 'CUS0010')['menu_id'] == 'M0101'
        popup = _screen(result, 'CUSP010')
        assert popup['menu_id'] == ''
        assert popup['is_popup'] is True
        assert popup['screen_url'] == 'CUS::CUSP010.xml'


# ── 2. 화면 간 연계 ───────────────────────────────────────────────────────────

class TestLinks:
    def test_open_menu_from_button_and_grid(self, result):
        links = _screen(result, 'CUS0010')['links']
        triggers = {l['trigger']['comp_id'] for l in links}
        assert triggers == {'btn_order', 'gr_list'}
        for l in links:
            assert l['method'] == 'Open'
            assert l['menu_id'] == 'M0201'
            assert l['target_screen'] == 'ORD0010'
            assert l['args'] == ['pCustId', 'pCustNm']
            assert l['path'][-1] == 'fn_OpenOrder'
            assert l['via'] == ['gfn_OpenMenu']

    def test_dialog_popup(self, result):
        links = _screen(result, 'ORD0010')['links']
        assert len(links) == 1
        assert links[0]['method'] == 'Dialog'
        assert links[0]['target_screen'] == 'CUSP010'
        assert links[0]['args'] == ['pCustNm']
        assert links[0]['trigger']['comp_id'] == 'btn_custPop'


# ── 3. 화면 → 서비스 → SQL ────────────────────────────────────────────────────

class TestTrace:
    def test_wrapper_and_prefix_resolved(self, result):
        tx = _tx(_screen(result, 'CUS0010'), 'selectCustList')
        assert tx['url'] == 'SVC::cus/selectCustList.do'
        assert tx['full_url'] == 'http://localhost:8080/sample/cus/selectCustList.do'
        assert tx['via'] == ['gfn_Transaction']

    def test_indirect_event_path(self, result):
        tx = _tx(_screen(result, 'CUS0010'), 'selectCustList')
        paths = {(t['comp_id'], tuple(t['path'])) for t in tx['triggers']}
        assert ('btn_search', ('btn_search_OnClick', 'fn_Search')) in paths
        assert ('CUS0010', ('CUS0010_OnLoadCompleted', 'fn_Search')) in paths

    def test_select_cust_list(self, result):
        tx = _tx(_screen(result, 'CUS0010'), 'selectCustList')
        assert tx['server']['entry'] == 'CustController.selectCustList'
        assert _sql_ids(tx) == {'cust.selectCustList'}
        # 스칼라 서브쿼리 안의 TB_ORDER 도 R
        assert tx['crud'] == {'TB_CUST': 'R', 'TB_ORDER': 'R'}

    def test_save_cust_list_crosses_module(self, result):
        tx = _tx(_screen(result, 'CUS0010'), 'saveCustList')
        assert tx['is_save'] is True
        assert _sql_ids(tx) == {
            'cust.insertCust', 'cust.updateCust', 'cust.deleteCust', 'order.selectOrderCountByCust',
        }
        sql = next(s for s in tx['server']['sqls'] if s['sql_id'] == 'order.selectOrderCountByCust')
        assert sql['path'] == [
            'CustController.saveCustList', 'CustServiceImpl.saveCustList', 'OrderDao.selectOrderCountByCust',
        ]

    def test_jsp_direct_call_inline_sql(self, result):
        tx = _tx(_screen(result, 'CUS0010'), 'selectCode')
        assert tx['server']['kind'] == 'JSP'
        assert tx['server']['entry'] == 'selectCodeList.jsp'
        assert tx['crud'] == {'TB_CODE': 'R'}
        assert tx['out_datasets'] == [{'client': 'ds_grade', 'server': 'ds_code', 'updated_only': False}]
        assert 'ds_code' in tx['server']['server_datasets']

    def test_popup_reuses_service(self, result):
        tx = _tx(_screen(result, 'CUSP010'), 'selectCustList')
        assert tx['server']['entry'] == 'CustController.selectCustList'

    def test_class_level_request_mapping(self, result):
        tx = _tx(_screen(result, 'ORD0010'), 'selectOrderList')
        assert tx['server']['entry'] == 'OrderController.selectOrderList'
        assert tx['server']['url_pattern'] == '/ord/selectOrderList.do'
        assert tx['crud'] == {'TB_ORDER': 'R', 'TB_CUST': 'R'}

    def test_save_order_list_updates_cust(self, result):
        tx = _tx(_screen(result, 'ORD0010'), 'saveOrderList')
        assert _sql_ids(tx) == {
            'order.insertOrder', 'order.updateOrder', 'order.deleteOrder',
            'order.selectOrderStatus', 'cust.updateLastOrderDt',
        }
        assert tx['crud'] == {'TB_ORDER': 'CRUD', 'TB_CUST': 'U'}

    def test_all_transactions_traced(self, result):
        assert result['summary']['transactions'] == 7
        assert result['summary']['traced_transactions'] == 7
        assert result['unresolved'] == []


# ── 4. 화면 × 테이블 CRUD 매트릭스 ────────────────────────────────────────────

class TestCrudMatrix:
    def test_matrix_matches_expected(self, result):
        rows = {r['screen_id']: r['cells'] for r in result['crud_matrix']['rows']}
        assert rows['CUS0010'] == {'TB_CODE': 'R', 'TB_CUST': 'CRUD', 'TB_ORDER': 'R'}
        assert rows['CUSP010'] == {'TB_CUST': 'R', 'TB_ORDER': 'R'}
        assert rows['ORD0010'] == {'TB_CODE': 'R', 'TB_CUST': 'RU', 'TB_ORDER': 'CRUD'}
        assert result['crud_matrix']['tables'] == ['TB_CODE', 'TB_CUST', 'TB_ORDER']
