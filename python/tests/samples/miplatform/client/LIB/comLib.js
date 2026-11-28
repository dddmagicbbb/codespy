/*******************************************************************
 * 공통 라이브러리 (LIB::comLib.js)
 * - 모든 화면은 Transaction() 을 직접 호출하지 않고 gfn_Transaction() 을 사용
 * - 메뉴 간 이동은 gfn_OpenMenu() 를 사용 (메뉴ID -> 화면URL 은 gds_menu 에서 조회)
 *******************************************************************/

var G_USER_ID = "ADMIN";

/* 메뉴ID -> 화면 URL 매핑 (실제 시스템에서는 로그인 시 TB_MENU 조회 결과를 사용) */
function gfn_GetMenuUrl(menuId)
{
	if (menuId == "M0101") return "CUS::CUS0010.xml";
	if (menuId == "M0201") return "ORD::ORD0010.xml";
	return "";
}

/*------------------------------------------------------------------
 * 공통 트랜잭션
 *   svcId    : 서비스 ID (콜백에서 구분용)
 *   svcUrl   : 서비스 상대 URL (SVC:: prefix 가 붙음)
 *   inDs     : "서버DS=클라이언트DS" 형식
 *   outDs    : "클라이언트DS=서버DS" 형식
 *   args     : 추가 변수 "a=1 b=2"
 *   callback : 콜백 함수명
 *------------------------------------------------------------------*/
function gfn_Transaction(svcId, svcUrl, inDs, outDs, args, callback)
{
	var strArgs = "userId=" + quote(G_USER_ID);
	if (length(args) > 0) strArgs += " " + args;

	Transaction(svcId, "SVC::" + svcUrl, inDs, outDs, strArgs, callback);
}

/* 다른 메뉴 화면 열기 (MDI) */
function gfn_OpenMenu(menuId, args)
{
	var url = gfn_GetMenuUrl(menuId);
	if (length(url) == 0) {
		Alert("메뉴 정보가 없습니다. [" + menuId + "]");
		return;
	}
	Open(url, args);
}

/* 필수값 체크 */
function gfn_CheckRequired(ds, colId, colNm)
{
	var i;
	for (i = 0; i < ds.rowcount; i++) {
		if (ds.GetRowType(i) == "delete") continue;
		if (length(ds.GetColumn(i, colId)) == 0) {
			Alert(colNm + " 은(는) 필수 입력입니다. (" + (i + 1) + "행)");
			ds.row = i;
			return false;
		}
	}
	return true;
}
