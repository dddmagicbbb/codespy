<%@ page contentType="text/xml; charset=euc-kr" pageEncoding="UTF-8" %>
<%@ page import="java.sql.*" %>
<%@ page import="javax.sql.DataSource" %>
<%@ page import="org.springframework.web.context.support.WebApplicationContextUtils" %>
<%@ page import="com.tobesoft.platform.*" %>
<%@ page import="com.tobesoft.platform.data.*" %>
<%@ page import="com.sample.common.mip.MipUtil" %>
<%
/*******************************************************************
 * 공통코드 조회 (JSP 직접 호출 방식 - 레거시 패턴)
 * 호출 : CUS0010.fn_SelectCode, ORD0010.fn_SelectCode
 * 입력 : ds_codeParam (GRP_CD)
 * 출력 : ds_code (CODE, CODE_NM)
 * ※ Controller/Service/DAO 를 거치지 않고 JSP 안에 SQL 이 직접 존재
 *******************************************************************/
Connection conn = null;
PreparedStatement pstmt = null;
ResultSet rs = null;

try {
    PlatformRequest req = new PlatformRequest(request, MipUtil.CHARSET);
    req.receiveData();

    Dataset dsParam = req.getDatasetList().getDataset("ds_codeParam");
    String grpCd = dsParam.getColumnAsString(0, "GRP_CD");

    DataSource dataSource = (DataSource) WebApplicationContextUtils
            .getRequiredWebApplicationContext(application).getBean("dataSource");
    conn = dataSource.getConnection();

    String sql = "SELECT CODE, CODE_NM "
               + "  FROM TB_CODE "
               + " WHERE GRP_CD = ? "
               + "   AND USE_YN = 'Y' "
               + " ORDER BY SORT_SEQ";
    pstmt = conn.prepareStatement(sql);
    pstmt.setString(1, grpCd);
    rs = pstmt.executeQuery();

    Dataset dsCode = new Dataset("ds_code");
    dsCode.addColumn("CODE",    ColumnInfo.CY_COLINFO_STRING, 20);
    dsCode.addColumn("CODE_NM", ColumnInfo.CY_COLINFO_STRING, 100);
    while (rs.next()) {
        int row = dsCode.appendRow();
        dsCode.setColumn(row, "CODE",    rs.getString("CODE"));
        dsCode.setColumn(row, "CODE_NM", rs.getString("CODE_NM"));
    }

    DatasetList dl = new DatasetList();
    dl.addDataset(dsCode);

    out.clear();
    MipUtil.sendData(response, dl);
} catch (Exception e) {
    out.clear();
    MipUtil.sendError(response, e);
} finally {
    if (rs != null)    try { rs.close(); }    catch (Exception ignore) {}
    if (pstmt != null) try { pstmt.close(); } catch (Exception ignore) {}
    if (conn != null)  try { conn.close(); }  catch (Exception ignore) {}
}
%>
