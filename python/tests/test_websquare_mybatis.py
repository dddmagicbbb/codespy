"""pytest 단위 테스트 — WebSquare 파서 / MyBatis 파서 / 체인 통합."""

import os
import sys
import tempfile

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)

from engine.websquare_parser import parse_websquare_file, is_websquare_file, WebSquareUrlResult
from engine.mybatis_parser import (
    parse_mybatis_file, is_mybatis_file, build_mybatis_index, MyBatisSql,
)
from engine.chain_builder import build_chain


# ── 헬퍼 ──────────────────────────────────────────────────────────────────────

def _write(tmp: str, name: str, content: str) -> str:
    path = os.path.join(tmp, name)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    return path


# ── WebSquare 파서 테스트 ──────────────────────────────────────────────────────

WS_SAMPLE = """\
<?xml version="1.0" encoding="UTF-8"?>
<w2:document xmlns:w2="http://www.inswave.com/websquare">
<w2:script><![CDATA[
    function fnSearch() {
        w2.Ajax.call("/user/selectUserList.do", {param: ds_search}, fnCallback);
    }
    function fnSave() {
        w2.Form.submit("fm_user", "/user/saveUser.do");
    }
    function fnLoad() {
        w2.DataList.load("dl_user", "/user/loadData.do");
    }
    function fnExec() {
        w2.exec("/user/execAction.do", params);
    }
]]></w2:script>
<w2:dataList id="dl_dept" url="/dept/list.do" autoLoad="true"/>
<w2:trigger id="btn_delete" service="/user/deleteUser.do"/>
</w2:document>
"""

NON_WS_SAMPLE = """\
<?xml version="1.0" encoding="UTF-8"?>
<beans xmlns="http://www.springframework.org/schema/beans">
    <bean id="dataSource" class="org.apache.commons.dbcp.BasicDataSource"/>
</beans>
"""


class TestWebSquareDetect:

    def test_detects_websquare_file(self):
        assert is_websquare_file(WS_SAMPLE) is True

    def test_rejects_non_websquare(self):
        assert is_websquare_file(NON_WS_SAMPLE) is False

    def test_rejects_empty(self):
        assert is_websquare_file('') is False


class TestWebSquareParser:

    def setup_method(self):
        self.tmp = tempfile.mkdtemp()
        self.ws_path = _write(self.tmp, 'userList.xml', WS_SAMPLE)

    def test_returns_list(self):
        results = parse_websquare_file(self.ws_path)
        assert isinstance(results, list)

    def test_ajax_url_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/user/selectUserList.do' in urls

    def test_form_submit_url_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/user/saveUser.do' in urls

    def test_datalist_load_url_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/user/loadData.do' in urls

    def test_exec_url_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/user/execAction.do' in urls

    def test_url_attribute_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/dept/list.do' in urls

    def test_service_attribute_extracted(self):
        results = parse_websquare_file(self.ws_path)
        urls = [r.url for r in results]
        assert '/user/deleteUser.do' in urls

    def test_source_type_ajax(self):
        results = parse_websquare_file(self.ws_path)
        ajax_hits = [r for r in results if r.url == '/user/selectUserList.do']
        assert ajax_hits[0].source_type == 'WEBSQUARE_AJAX'

    def test_source_type_form(self):
        results = parse_websquare_file(self.ws_path)
        form_hits = [r for r in results if r.url == '/user/saveUser.do']
        assert form_hits[0].source_type == 'WEBSQUARE_FORM'

    def test_http_method_ajax_is_post(self):
        results = parse_websquare_file(self.ws_path)
        ajax_hits = [r for r in results if r.url == '/user/selectUserList.do']
        assert ajax_hits[0].http_method == 'POST'

    def test_http_method_datalist_is_get(self):
        results = parse_websquare_file(self.ws_path)
        dl_hits = [r for r in results if r.url == '/user/loadData.do']
        assert dl_hits[0].http_method == 'GET'

    def test_non_websquare_returns_empty(self):
        path = _write(self.tmp, 'spring.xml', NON_WS_SAMPLE)
        assert parse_websquare_file(path) == []

    def test_no_duplicate_urls(self):
        results = parse_websquare_file(self.ws_path)
        url_source_pairs = [(r.url, r.source_type) for r in results]
        assert len(url_source_pairs) == len(set(url_source_pairs))

    def test_line_number_positive(self):
        results = parse_websquare_file(self.ws_path)
        for r in results:
            assert r.line_no >= 1


# ── MyBatis 파서 테스트 ────────────────────────────────────────────────────────

MYBATIS_SAMPLE = """\
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN"
    "http://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="com.example.mapper.UserMapper">

    <sql id="userColumns">USER_ID, USER_NM, EMAIL, DEPT_CD</sql>

    <select id="selectUserById" parameterType="int" resultType="UserVO">
        SELECT USER_ID, USER_NM, EMAIL
        FROM TB_USER
        WHERE USER_ID = #{userId}
        AND DEL_YN = 'N'
    </select>

    <select id="selectUserList" resultType="UserVO">
        SELECT USER_ID, USER_NM FROM TB_USER
        WHERE 1=1
        <if test="userName != null and userName != ''">
            AND USER_NM LIKE '%' || #{userName} || '%'
        </if>
        ORDER BY USER_ID
    </select>

    <insert id="insertUser" parameterType="UserVO">
        INSERT INTO TB_USER (USER_ID, USER_NM, EMAIL)
        VALUES (#{userId}, #{userName}, #{email})
    </insert>

    <update id="updateUser" parameterType="UserVO">
        UPDATE TB_USER
        SET USER_NM = #{userName}, EMAIL = #{email}
        WHERE USER_ID = #{userId}
    </update>

    <delete id="deleteUser" parameterType="int">
        DELETE FROM TB_USER WHERE USER_ID = #{userId}
    </delete>

</mapper>
"""

NON_MYBATIS_SAMPLE = """\
<?xml version="1.0" encoding="UTF-8"?>
<web-app version="2.5">
    <servlet>
        <servlet-name>dispatcher</servlet-name>
    </servlet>
</web-app>
"""


class TestMyBatisDetect:

    def test_detects_mybatis_file(self):
        assert is_mybatis_file(MYBATIS_SAMPLE) is True

    def test_rejects_non_mybatis(self):
        assert is_mybatis_file(NON_MYBATIS_SAMPLE) is False

    def test_rejects_empty(self):
        assert is_mybatis_file('') is False


class TestMyBatisParser:

    def setup_method(self):
        self.tmp = tempfile.mkdtemp()
        self.mapper_path = _write(self.tmp, 'UserMapper.xml', MYBATIS_SAMPLE)

    def test_returns_list(self):
        results = parse_mybatis_file(self.mapper_path)
        assert isinstance(results, list)

    def test_extracts_five_sqls(self):
        results = parse_mybatis_file(self.mapper_path)
        assert len(results) == 5

    def test_namespace_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        assert all(r.namespace == 'com.example.mapper.UserMapper' for r in results)

    def test_select_id_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        ids = [r.sql_id for r in results]
        assert 'selectUserById' in ids
        assert 'selectUserList' in ids

    def test_insert_id_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        ids = [r.sql_id for r in results]
        assert 'insertUser' in ids

    def test_update_id_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        ids = [r.sql_id for r in results]
        assert 'updateUser' in ids

    def test_delete_id_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        ids = [r.sql_id for r in results]
        assert 'deleteUser' in ids

    def test_dml_type_select(self):
        results = parse_mybatis_file(self.mapper_path)
        selects = [r for r in results if r.sql_id == 'selectUserById']
        assert selects[0].dml_type == 'SELECT'

    def test_dml_type_insert(self):
        results = parse_mybatis_file(self.mapper_path)
        inserts = [r for r in results if r.sql_id == 'insertUser']
        assert inserts[0].dml_type == 'INSERT'

    def test_dml_type_update(self):
        results = parse_mybatis_file(self.mapper_path)
        updates = [r for r in results if r.sql_id == 'updateUser']
        assert updates[0].dml_type == 'UPDATE'

    def test_dml_type_delete(self):
        results = parse_mybatis_file(self.mapper_path)
        deletes = [r for r in results if r.sql_id == 'deleteUser']
        assert deletes[0].dml_type == 'DELETE'

    def test_full_id_format(self):
        results = parse_mybatis_file(self.mapper_path)
        full_ids = [r.full_id for r in results]
        assert 'com.example.mapper.UserMapper.selectUserById' in full_ids

    def test_table_extracted(self):
        results = parse_mybatis_file(self.mapper_path)
        select = next(r for r in results if r.sql_id == 'selectUserById')
        assert 'TB_USER' in select.tables

    def test_dynamic_sql_detected(self):
        results = parse_mybatis_file(self.mapper_path)
        dynamic = next(r for r in results if r.sql_id == 'selectUserList')
        assert dynamic.is_dynamic is True

    def test_non_dynamic_sql(self):
        results = parse_mybatis_file(self.mapper_path)
        static = next(r for r in results if r.sql_id == 'selectUserById')
        assert static.is_dynamic is False

    def test_mybatis_params_replaced_with_placeholder(self):
        results = parse_mybatis_file(self.mapper_path)
        select = next(r for r in results if r.sql_id == 'selectUserById')
        # #{userId} → ?로 치환되어야 함
        assert '#{' not in select.raw_sql

    def test_line_number_positive(self):
        results = parse_mybatis_file(self.mapper_path)
        for r in results:
            assert r.line_no >= 1

    def test_to_dict_has_required_keys(self):
        results = parse_mybatis_file(self.mapper_path)
        d = results[0].to_dict()
        for key in ('namespace', 'sql_id', 'full_id', 'dml_type', 'raw_sql',
                    'is_dynamic', 'tables', 'source_file', 'line_no',
                    'pattern_type', 'parse_status'):
            assert key in d, f"Missing key: {key}"

    def test_non_mybatis_returns_empty(self):
        path = _write(self.tmp, 'web.xml', NON_MYBATIS_SAMPLE)
        assert parse_mybatis_file(path) == []


class TestMyBatisIndex:

    def setup_method(self):
        self.tmp = tempfile.mkdtemp()
        path = _write(self.tmp, 'UserMapper.xml', MYBATIS_SAMPLE)
        sqls = parse_mybatis_file(path)
        self.index = build_mybatis_index(sqls)

    def test_full_id_in_index(self):
        assert 'com.example.mapper.UserMapper.selectUserById' in self.index

    def test_short_class_method_in_index(self):
        assert 'UserMapper.selectUserById' in self.index

    def test_camel_bean_in_index(self):
        assert 'userMapper.selectUserById' in self.index

    def test_method_only_in_index(self):
        assert 'selectUserById' in self.index

    def test_lookup_returns_mybatis_sql(self):
        hit = self.index['UserMapper.insertUser']
        assert hit[0].dml_type == 'INSERT'


# ── 체인 통합 테스트 (WebSquare + MyBatis) ────────────────────────────────────

class TestChainWithMyBatis:
    """WebSquare URL → Controller → Mapper → MyBatis SQL 체인 검증."""

    def _make_ws_url(self, url: str):
        from engine.websquare_parser import WebSquareUrlResult
        return WebSquareUrlResult(
            file_path='userList.xml', url=url,
            source_type='WEBSQUARE_AJAX', http_method='POST', line_no=5,
        )

    def _make_controller(self, url: str, bean: str, method: str):
        from engine.controller_parser import ControllerResult, ControllerMethod
        cm = ControllerMethod(
            class_name='UserController',
            method_name='getUser',
            url_pattern=url,
            http_methods=['POST'],
            service_calls=[(bean, method)],
            source_file='UserController.java',
            line_no=10,
        )
        return ControllerResult(
            source_file='UserController.java',
            class_name='UserController',
            base_url='',
            methods=[cm],
        )

    def test_mybatis_sql_linked_via_mapper(self):
        tmp = tempfile.mkdtemp()
        mapper_path = _write(tmp, 'UserMapper.xml', MYBATIS_SAMPLE)
        mybatis_sqls = parse_mybatis_file(mapper_path)
        mybatis_idx = build_mybatis_index(mybatis_sqls)

        ws_urls = [self._make_ws_url('/user/selectUserById.do')]
        ctrl = self._make_controller('/user/selectUserById.do', 'userMapper', 'selectUserById')

        chain = build_chain(ws_urls, [ctrl], [], mybatis_index=mybatis_idx)

        assert len(chain.endpoints) == 1
        ep = chain.endpoints[0]
        assert len(ep.services) == 1
        sql_list = ep.services[0].sql_patterns
        assert len(sql_list) == 1
        assert sql_list[0]['dml_type'] == 'SELECT'
        assert sql_list[0]['pattern_type'] == 'MYBATIS_XML'

    def test_mybatis_table_in_endpoint_tables(self):
        tmp = tempfile.mkdtemp()
        mapper_path = _write(tmp, 'UserMapper.xml', MYBATIS_SAMPLE)
        mybatis_sqls = parse_mybatis_file(mapper_path)
        mybatis_idx = build_mybatis_index(mybatis_sqls)

        ws_urls = [self._make_ws_url('/user/selectUserById.do')]
        ctrl = self._make_controller('/user/selectUserById.do', 'userMapper', 'selectUserById')

        chain = build_chain(ws_urls, [ctrl], [], mybatis_index=mybatis_idx)
        assert 'TB_USER' in chain.endpoints[0].tables

    def test_websquare_url_unmatched_when_no_controller(self):
        ws_urls = [self._make_ws_url('/no/controller.do')]
        chain = build_chain(ws_urls, [], [], mybatis_index={})
        assert len(chain.unmatched_jsp_urls) == 1
        assert chain.unmatched_jsp_urls[0]['source_type'] == 'WEBSQUARE_AJAX'

    def test_fallback_to_inline_sql_when_no_mybatis(self):
        """MyBatis 인덱스 없을 때 기존 인라인 SQL로 폴백되는지 검증."""
        from engine.java_analyzer import ServiceMethodResult, SqlResult
        sql = SqlResult(
            pattern_type='STRING_ASSIGN', jdbc_call='jdbc.query',
            dml_type='SELECT', raw_sql='SELECT * FROM TB_DEPT',
            is_dynamic=False, dynamic_fragments=[],
            tables=['TB_DEPT'], columns=[], where_columns=[],
            parse_status='SUCCESS', source_file='DeptService.java', source_line=10,
        )
        svc = ServiceMethodResult(
            service_class='DeptService', service_method='getDeptList',
            sql_patterns=[sql],
        )
        ws_urls = [self._make_ws_url('/dept/list.do')]
        ctrl = self._make_controller('/dept/list.do', 'deptService', 'getDeptList')

        chain = build_chain(ws_urls, [ctrl], [svc], mybatis_index=None)
        assert len(chain.endpoints[0].services[0].sql_patterns) == 1
        assert chain.endpoints[0].services[0].sql_patterns[0]['pattern_type'] == 'STRING_ASSIGN'
