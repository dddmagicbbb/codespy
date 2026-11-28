# 화면 기준 분석 정답지 (Expected Trace)

분석 프로그램을 만든 뒤, 이 샘플 소스를 넣었을 때 아래 결과가 나오면 정상입니다.

## 1. 메뉴 → 화면

| 메뉴ID | 메뉴명 | 화면 URL | 실제 파일 |
|---|---|---|---|
| M0101 | 고객관리 | CUS::CUS0010.xml | client/CUS/CUS0010.xml |
| M0201 | 주문관리 | ORD::ORD0010.xml | client/ORD/ORD0010.xml |
| (없음) | 고객선택 팝업 | CUS::CUSP010.xml | client/CUS/CUSP010.xml |

## 2. 화면 간 연계

| From | 이벤트 → 함수 | 방식 | To | 전달 변수 |
|---|---|---|---|---|
| CUS0010 | btn_order.OnClick → fn_OpenOrder | gfn_OpenMenu("M0201") → Open | ORD0010 | pCustId, pCustNm |
| CUS0010 | gr_list.OnCellDblClick → fn_OpenOrder | gfn_OpenMenu("M0201") → Open | ORD0010 | pCustId, pCustNm |
| ORD0010 | btn_custPop.OnClick | Dialog | CUSP010 | pCustNm (반환: "ID\|NM") |

## 3. 화면 → 서비스 → SQL 추적

| 화면 | 이벤트/함수 | svcId | URL | 서버 진입점 | Service | DAO | SQL ID | 테이블(CRUD) |
|---|---|---|---|---|---|---|---|---|
| CUS0010 | OnLoadCompleted → fn_SelectCode | selectCode | jsp/com/selectCodeList.jsp | selectCodeList.jsp (JSP 내 SQL) | - | - | (inline SQL) | TB_CODE(R) |
| CUS0010 | btn_search → fn_Search | selectCustList | cus/selectCustList.do | CustController.selectCustList | CustServiceImpl.selectCustList | CustDao.selectCustList | cust.selectCustList | TB_CUST(R), TB_ORDER(R) |
| CUS0010 | btn_save_OnClick | saveCustList | cus/saveCustList.do | CustController.saveCustList | CustServiceImpl.saveCustList | CustDao.insertCust / updateCust / deleteCust | cust.insertCust / updateCust / deleteCust | TB_CUST(C,U,D) |
| 〃 | 〃 (삭제 시) | 〃 | 〃 | 〃 | 〃 | OrderDao.selectOrderCountByCust | order.selectOrderCountByCust | TB_ORDER(R) |
| CUSP010 | fn_Search | selectCustList | cus/selectCustList.do | (CUS0010 과 동일 - 서비스 재사용) | | | cust.selectCustList | TB_CUST(R), TB_ORDER(R) |
| ORD0010 | OnLoadCompleted → fn_SelectCode | selectCode | jsp/com/selectCodeList.jsp | selectCodeList.jsp | - | - | (inline SQL) | TB_CODE(R) |
| ORD0010 | btn_search → fn_Search | selectOrderList | ord/selectOrderList.do | OrderController.selectOrderList (클래스 @RequestMapping("/ord") + 메서드) | OrderServiceImpl.selectOrderList | OrderDao.selectOrderList | order.selectOrderList | TB_ORDER(R), TB_CUST(R) |
| ORD0010 | btn_save_OnClick | saveOrderList | ord/saveOrderList.do | OrderController.saveOrderList | OrderServiceImpl.saveOrderList | OrderDao.insertOrder / updateOrder / deleteOrder / selectOrderStatus | order.insertOrder / updateOrder / deleteOrder / selectOrderStatus | TB_ORDER(C,R,U,D) |
| 〃 | 〃 | 〃 | 〃 | 〃 | 〃 | CustDao.updateLastOrderDt | cust.updateLastOrderDt | TB_CUST(U), TB_ORDER(R) |

## 4. 화면 × 테이블 CRUD 매트릭스

| 화면 | TB_CODE | TB_CUST | TB_ORDER |
|---|---|---|---|
| CUS0010 고객관리 | R | CRUD | R |
| CUSP010 고객선택 | | R | R |
| ORD0010 주문관리 | R | **RU** (최근주문일 갱신) | CRUD |

## 5. 분석기가 처리해야 하는 함정 포인트

1. **래퍼 함수**: `Transaction()` 을 직접 쓰지 않고 `gfn_Transaction()` 을 거침 → URL 에 `SVC::` 를 붙이는 규칙을 `comLib.js` 에서 읽어야 함
2. **#include**: `#include "LIB::comLib.js";` → TypeDefinition 의 Prefix 로 실제 경로 해석
3. **간접 호출**: 이벤트 → 함수 → 함수 (`btn_search_OnClick → fn_Search`)
4. **Dataset 매핑 이름 다름**: `"ds_grade=ds_code"` (클라이언트 ds_grade ← 서버 ds_code)
5. **:U 접미사**: `"ds_list=ds_list:U"` → 변경분만 전송 = 저장 트랜잭션 판별 기준
6. **메뉴ID 간접 참조**: `gfn_OpenMenu("M0201")` → `gfn_GetMenuUrl()` / TB_MENU 로 실제 화면 해석
7. **Dialog / Open** 구분 (팝업 vs MDI 화면)
8. **RequestMapping 결합**: 클래스 레벨 `/ord` + 메서드 레벨 `/selectOrderList.do`
9. **Controller 와 JSP 혼재**: `*.do` 는 Spring, `*.jsp` 는 JSP 직접 실행 (JSP 안에 SQL 문자열)
10. **인터페이스 → 구현체**: `CustService` → `CustServiceImpl` (@Service 이름 / implements 로 해석)
11. **모듈 간 의존**: `OrderServiceImpl → CustDao`, `CustServiceImpl → OrderDao`
12. **SQL ID 문자열 호출**: `sqlSession.selectList("cust.selectCustList")` → mapper namespace + id
13. **서브쿼리 / JOIN 안의 테이블**: `selectCustList` 의 스칼라 서브쿼리에 있는 TB_ORDER 도 R 로 잡아야 함
14. **인코딩**: 클라이언트 파일은 EUC-KR, 서버 파일은 UTF-8
