"""WebSquare/JSP → Controller → Service → MyBatis/인라인 SQL 체인 연결 로직."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .jsp_parser import JspUrlResult
    from .controller_parser import ControllerResult, ControllerMethod
    from .java_analyzer import ServiceMethodResult, SqlResult


# ── 데이터 모델 ──────────────────────────────────────────────────────────────────

@dataclass
class ServiceInfo:
    bean_name: str
    method_name: str
    sql_patterns: list[dict] = field(default_factory=list)  # SqlResult.to_dict()

    def to_dict(self) -> dict:
        return {
            'bean_name': self.bean_name,
            'method_name': self.method_name,
            'sql_patterns': self.sql_patterns,
        }


@dataclass
class Endpoint:
    url: str
    http_methods: list[str]
    controller_class: str
    controller_method: str
    controller_file: str
    jsp_refs: list[dict] = field(default_factory=list)    # {file, source_type, line_no}
    services: list[ServiceInfo] = field(default_factory=list)

    @property
    def tables(self) -> list[str]:
        seen: set[str] = set()
        result = []
        for svc in self.services:
            for sql in svc.sql_patterns:
                for t in sql.get('tables', []):
                    if t not in seen:
                        seen.add(t)
                        result.append(t)
        return result

    def to_dict(self) -> dict:
        return {
            'url': self.url,
            'http_methods': self.http_methods,
            'controller_class': self.controller_class,
            'controller_method': self.controller_method,
            'controller_file': self.controller_file,
            'jsp_refs': self.jsp_refs,
            'services': [s.to_dict() for s in self.services],
            'tables': self.tables,
        }


@dataclass
class ChainResult:
    endpoints: list[Endpoint] = field(default_factory=list)
    unmatched_jsp_urls: list[dict] = field(default_factory=list)
    unmatched_controllers: list[dict] = field(default_factory=list)

    def summary(self) -> dict:
        all_tables: set[str] = set()
        for ep in self.endpoints:
            all_tables.update(ep.tables)
        return {
            'total_endpoints': len(self.endpoints),
            'endpoints_with_sql': sum(
            1 for ep in self.endpoints
            if any(s.sql_patterns for s in ep.services)
        ),
            'unique_tables': len(all_tables),
            'unmatched_jsp_urls': len(self.unmatched_jsp_urls),
            'unmatched_controllers': len(self.unmatched_controllers),
        }

    def to_dict(self) -> dict:
        return {
            'summary': self.summary(),
            'endpoints': [ep.to_dict() for ep in self.endpoints],
            'unmatched_jsp_urls': self.unmatched_jsp_urls,
            'unmatched_controllers': self.unmatched_controllers,
        }


# ── URL 정규화 ────────────────────────────────────────────────────────────────

_PATH_VAR_RE = re.compile(r'\{[^}]+\}')
_QUERY_STRING_RE = re.compile(r'\?.*$')
_CONTEXT_PATH_RE = re.compile(r'^\$\{[^}]+\}')  # ${pageContext.request.contextPath}


def _normalize_url(url: str) -> str:
    """URL을 비교 가능한 형태로 정규화합니다."""
    url = _CONTEXT_PATH_RE.sub('', url).strip()
    url = _QUERY_STRING_RE.sub('', url)
    url = url.rstrip('/')
    url = _PATH_VAR_RE.sub('*', url)
    if url and not url.startswith('/'):
        url = '/' + url
    return url or '/'


def _single_match(n_jsp: str, n_ctrl: str) -> bool:
    """정규화된 두 URL이 일치하는지 확인합니다 (와일드카드·확장자 무시 포함)."""
    if n_jsp == n_ctrl:
        return True
    # 패스 변수 와일드카드: {id} → *
    ctrl_pattern = re.escape(n_ctrl).replace(r'\*', '[^/]+')
    if re.fullmatch(ctrl_pattern, n_jsp):
        return True
    # 확장자 무시: .do / .action / .html / .jsp
    if re.sub(r'\.\w+$', '', n_jsp) == re.sub(r'\.\w+$', '', n_ctrl):
        return True
    return False


def _url_matches(jsp_url: str, controller_url: str) -> bool:
    """JSP/WebSquare URL이 Controller 패턴과 일치하는지 확인합니다.

    컨텍스트 패스 제거 폴백 포함:
      /appname/user/list.do → /user/list.do (첫 번째 세그먼트 제거 후 재시도)
    """
    n_jsp  = _normalize_url(jsp_url)
    n_ctrl = _normalize_url(controller_url)

    if _single_match(n_jsp, n_ctrl):
        return True

    # 컨텍스트 패스 1단계 제거 폴백
    segments = [s for s in n_jsp.split('/') if s]
    if len(segments) > 1:
        stripped = '/' + '/'.join(segments[1:])
        if _single_match(stripped, n_ctrl):
            return True

    return False


# ── 서비스 인덱스 구축 ────────────────────────────────────────────────────────

def _find_service_sqls(
    bean_name: str,
    method_name: str,
    service_results: list,
) -> list[dict]:
    """bean_name.method_name에 해당하는 인라인 SQL 패턴 목록을 반환합니다."""
    candidates = []
    for svc in service_results:
        class_name = svc.service_class or ''
        if class_name.lower() == bean_name.lower() or \
           (class_name and class_name[0].lower() + class_name[1:] == bean_name):
            if svc.service_method == method_name and svc.sql_patterns:
                candidates = [sql.to_dict() for sql in svc.sql_patterns]
                break
        if bean_name.lower() in class_name.lower() or class_name.lower() in bean_name.lower():
            if svc.service_method == method_name and svc.sql_patterns:
                candidates = [sql.to_dict() for sql in svc.sql_patterns]
    return candidates


# Service 빈 이름 → Mapper/DAO 빈 이름 변환 접미사 쌍
_SVC_TO_MAPPER: list[tuple[str, str]] = [
    ('ServiceImpl', 'Mapper'), ('ServiceImpl', 'DAO'), ('ServiceImpl', 'Dao'),
    ('Service',     'Mapper'), ('Service',     'DAO'), ('Service',     'Dao'),
    ('Svc',         'Mapper'), ('Svc',         'DAO'), ('Svc',         'Dao'),
    ('Bo',          'Mapper'), ('Bo',          'DAO'), ('BO',          'Mapper'),
    ('Manager',     'Mapper'), ('Manager',     'DAO'),
    ('Helper',      'Mapper'), ('Helper',      'DAO'),
]


def _derive_mapper_names(bean_name: str) -> list[str]:
    """Service/BO 계열 빈 이름에서 Mapper/DAO 후보 이름 목록을 생성합니다."""
    candidates: list[str] = []
    bn_lower = bean_name.lower()
    for svc_suf, map_suf in _SVC_TO_MAPPER:
        if bn_lower.endswith(svc_suf.lower()):
            base = bean_name[:len(bean_name) - len(svc_suf)]
            if not base:
                continue
            candidates.append(base[0].lower() + base[1:] + map_suf)   # camelCase
            candidates.append(base[0].upper() + base[1:] + map_suf)   # PascalCase
    return candidates


def _find_via_service_impl(
    svc_bean: str,
    svc_method: str,
    service_impl_map: dict,
    mybatis_index: dict,
) -> list[dict]:
    """Service 구현체를 통해 Mapper SQL을 2단계로 탐색합니다.

    예: empService.saveSpEmp → EmpServiceImpl.saveSpEmp
        → [insertEmpWqBatch, deleteEmpWqBatch, updateEmpWq] → 3개 SQL 모두 반환
    """
    bn_lower = svc_bean.lower()
    candidates = [
        bn_lower + 'impl',  # empservice → empserviceimpl
        bn_lower,           # empservice
    ]
    for cand in candidates:
        impl_methods = service_impl_map.get(cand)
        if impl_methods is None:
            continue
        all_hits: list[dict] = []
        for mapper_bean, mapper_method in impl_methods.get(svc_method, []):
            all_hits.extend(_find_mybatis_sqls(mapper_bean, mapper_method, mybatis_index))
        if all_hits:
            return all_hits
    return []


def _find_mybatis_sqls(
    bean_name: str,
    method_name: str,
    mybatis_index: dict,  # dict[str, list[MyBatisSql]]
) -> list[dict]:
    """MyBatis 인덱스에서 bean_name.method_name에 해당하는 SQL을 검색합니다.

    탐색 키 우선순위:
    1. BeanName.methodName   (userMapper.selectList / UserMapper.selectList)
    2. 파생 Mapper/DAO 이름  (userService → userMapper.selectList)
    3. methodName 단독       (마지막 폴백)
    """
    direct = [
        f'{bean_name}.{method_name}',
        f'{bean_name[0].upper() + bean_name[1:]}.{method_name}',
    ]
    derived  = [f'{mn}.{method_name}' for mn in _derive_mapper_names(bean_name)]
    fallback = [method_name]

    for key in direct + derived + fallback:
        if not key:
            continue
        hits = mybatis_index.get(key)
        if hits:
            return [hits[0].to_dict()]
    return []


# ── 체인 연결 ─────────────────────────────────────────────────────────────────

def build_chain(
    jsp_urls: list,              # list[JspUrlResult | WebSquareUrlResult]
    controller_results: list,    # list[ControllerResult]
    service_results: list,       # list[ServiceMethodResult]
    mybatis_index: dict | None = None,    # dict[str, list[MyBatisSql]] from build_mybatis_index()
    service_impl_map: dict | None = None, # {class_lower: {method: [(bean, method)]}}
    anyframe_caller_map: dict | None = None,  # {class_lower: {method: [query_id]}}
    anyframe_index: dict | None = None,       # {query_id: AnyframeSql}
) -> ChainResult:
    """WebSquare/JSP URL → Controller → Service/Mapper → SQL 체인을 구성합니다.

    mybatis_index가 제공되면 MyBatis XML SQL을 우선 연결하고,
    없으면 인라인 SQL(JdbcTemplate)로 폴백합니다.
    service_impl_map이 제공되면 Service 구현체를 통한 2단계 매퍼 탐색을 수행합니다.
    """
    _mybatis      = mybatis_index or {}
    _svc_impl     = service_impl_map or {}
    _af_callers   = anyframe_caller_map or {}   # {class_lower: {method: [query_id]}}
    _af_index     = anyframe_index or {}        # {query_id: AnyframeSql}
    chain = ChainResult()

    # 컨트롤러 메서드를 정규화 URL로 인덱싱
    ctrl_method_index: list[tuple[str, object, object]] = []
    for ctrl in controller_results:
        for method in ctrl.methods:
            norm = _normalize_url(method.url_pattern)
            ctrl_method_index.append((norm, ctrl, method))

    def _find_anyframe_sqls(bean_name: str, svc_method: str) -> list[dict]:
        """Anyframe queryService 호출 맵에서 SQL을 탐색합니다."""
        if not _af_index:
            return []
        for key in (bean_name.lower(), bean_name.lower() + 'impl'):
            methods = _af_callers.get(key)
            if methods is None:
                continue
            qids = methods.get(svc_method, [])
            hits = []
            for qid in qids:
                sql = _af_index.get(qid)
                if sql:
                    hits.append(sql.to_dict())
            if hits:
                return hits
        return []

    def _resolve_service_sqls(bean_name: str, svc_method: str) -> list[dict]:
        """MyBatis → Anyframe → 2단계 서비스 구현체 → 인라인 SQL 순으로 SQL을 탐색합니다."""
        if _mybatis:
            hits = _find_mybatis_sqls(bean_name, svc_method, _mybatis)
            if hits:
                return hits
            if _svc_impl:
                hits = _find_via_service_impl(bean_name, svc_method, _svc_impl, _mybatis)
                if hits:
                    return hits
        # Anyframe queryService 폴백
        hits = _find_anyframe_sqls(bean_name, svc_method)
        if hits:
            return hits
        # JDBC 인라인 SQL 폴백
        return _find_service_sqls(bean_name, svc_method, service_results)

    def _build_services(ctrl_method) -> list[ServiceInfo]:
        return [
            ServiceInfo(
                bean_name=bean_name,
                method_name=svc_method,
                sql_patterns=_resolve_service_sqls(bean_name, svc_method),
            )
            for bean_name, svc_method in ctrl_method.service_calls
        ]

    # JSP / WebSquare URL → 컨트롤러 매핑
    matched_ctrl_keys: set[tuple[str, str]] = set()
    key_to_endpoint: dict[tuple[str, str], Endpoint] = {}

    for url_ref in jsp_urls:
        best_endpoint: Endpoint | None = None
        for _norm_ctrl, _ctrl, ctrl_method in ctrl_method_index:
            if not _url_matches(url_ref.url, ctrl_method.url_pattern):
                continue

            ep_key = (ctrl_method.class_name, ctrl_method.method_name)
            if ep_key in key_to_endpoint:
                best_endpoint = key_to_endpoint[ep_key]
            else:
                best_endpoint = Endpoint(
                    url=ctrl_method.url_pattern,
                    http_methods=ctrl_method.http_methods,
                    controller_class=ctrl_method.class_name,
                    controller_method=ctrl_method.method_name,
                    controller_file=ctrl_method.source_file,
                    services=_build_services(ctrl_method),
                )
                chain.endpoints.append(best_endpoint)
                key_to_endpoint[ep_key] = best_endpoint
                matched_ctrl_keys.add(ep_key)

            best_endpoint.jsp_refs.append({
                'file': url_ref.file_path,
                'source_type': url_ref.source_type,
                'http_method': url_ref.http_method,
                'line_no': url_ref.line_no,
            })
            break
        else:
            chain.unmatched_jsp_urls.append({
                'url': url_ref.url,
                'source_type': url_ref.source_type,
                'http_method': url_ref.http_method,
                'file': url_ref.file_path,
                'line_no': url_ref.line_no,
            })

    # URL 참조 없는 컨트롤러 처리
    for _norm_ctrl, _ctrl, ctrl_method in ctrl_method_index:
        ep_key = (ctrl_method.class_name, ctrl_method.method_name)
        if ep_key not in matched_ctrl_keys:
            endpoint = Endpoint(
                url=ctrl_method.url_pattern,
                http_methods=ctrl_method.http_methods,
                controller_class=ctrl_method.class_name,
                controller_method=ctrl_method.method_name,
                controller_file=ctrl_method.source_file,
                services=_build_services(ctrl_method),
            )
            chain.endpoints.append(endpoint)
            chain.unmatched_controllers.append({
                'url': ctrl_method.url_pattern,
                'class': ctrl_method.class_name,
                'method': ctrl_method.method_name,
                'file': ctrl_method.source_file,
            })

    return chain
