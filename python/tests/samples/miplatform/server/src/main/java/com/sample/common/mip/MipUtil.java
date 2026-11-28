package com.sample.common.mip;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

import javax.servlet.http.HttpServletResponse;

import com.tobesoft.platform.PlatformRequest;
import com.tobesoft.platform.PlatformResponse;
import com.tobesoft.platform.data.ColumnInfo;
import com.tobesoft.platform.data.Dataset;
import com.tobesoft.platform.data.DatasetList;
import com.tobesoft.platform.data.VariableList;

/**
 * MiPlatform Dataset <-> Java Collection 변환 유틸 (Java 1.6)
 * 모든 Controller / JSP 는 이 클래스를 통해 요청 수신 / 응답 송신을 한다.
 */
public class MipUtil {

    public static final String CHARSET  = "euc-kr";
    public static final String ROW_TYPE = "_ROW_TYPE";   // insert / update / delete

    private MipUtil() {}

    /** 조회조건 Dataset 의 0번째 행을 Map 으로 변환 + 공통 변수(userId) 추가 */
    public static Map<String, Object> getParam(PlatformRequest req, String dsName) {
        Map<String, Object> param = new HashMap<String, Object>();
        Dataset ds = req.getDatasetList().getDataset(dsName);
        if (ds != null && ds.getRowCount() > 0) {
            for (int c = 0; c < ds.getColumnCount(); c++) {
                String colId = ds.getColumnID(c);
                param.put(colId, ds.getColumnAsString(0, colId));
            }
        }
        param.put("userId", getUserId(req));
        return param;
    }

    public static String getUserId(PlatformRequest req) {
        VariableList vl = req.getVariableList();
        return vl.getValueAsString("userId");
    }

    /**
     * 저장용 Dataset 을 List<Map> 으로 변환한다.
     * - 삭제행이 먼저 오도록 구성 (FK / 중복키 문제 회피)
     * - 각 Map 에 _ROW_TYPE(insert/update/delete) 와 userId 를 넣어준다.
     */
    public static List<Map<String, Object>> getSaveList(PlatformRequest req, String dsName) {
        List<Map<String, Object>> list = new ArrayList<Map<String, Object>>();
        Dataset ds = req.getDatasetList().getDataset(dsName);
        if (ds == null) return list;

        String userId = getUserId(req);

        // 삭제행
        for (int r = 0; r < ds.getDeleteRowCount(); r++) {
            Map<String, Object> row = new HashMap<String, Object>();
            for (int c = 0; c < ds.getColumnCount(); c++) {
                String colId = ds.getColumnID(c);
                row.put(colId, ds.getDeleteColumn(r, colId).getString());
            }
            row.put(ROW_TYPE, "delete");
            row.put("userId", userId);
            list.add(row);
        }

        // 추가 / 수정행
        for (int r = 0; r < ds.getRowCount(); r++) {
            String status = ds.getRowStatus(r);
            if (!"insert".equals(status) && !"update".equals(status)) continue;

            Map<String, Object> row = new HashMap<String, Object>();
            for (int c = 0; c < ds.getColumnCount(); c++) {
                String colId = ds.getColumnID(c);
                row.put(colId, ds.getColumnAsString(r, colId));
            }
            row.put(ROW_TYPE, status);
            row.put("userId", userId);
            list.add(row);
        }
        return list;
    }

    /** List<Map> -> Dataset (컬럼은 첫 행 기준, 모두 STRING) */
    public static Dataset toDataset(String dsName, List<Map<String, Object>> list) {
        Dataset ds = new Dataset(dsName);
        if (list == null || list.isEmpty()) return ds;

        Map<String, Object> first = list.get(0);
        for (Iterator<String> it = first.keySet().iterator(); it.hasNext();) {
            ds.addColumn(it.next(), ColumnInfo.CY_COLINFO_STRING, 255);
        }
        for (int i = 0; i < list.size(); i++) {
            Map<String, Object> m = list.get(i);
            int row = ds.appendRow();
            for (Iterator<String> it = first.keySet().iterator(); it.hasNext();) {
                String key = it.next();
                Object val = m.get(key);
                ds.setColumn(row, key, val == null ? "" : String.valueOf(val));
            }
        }
        return ds;
    }

    /** 정상 응답 */
    public static void sendData(HttpServletResponse res, DatasetList dl) throws Exception {
        send(res, dl, 0, "SUCCESS");
    }

    /** 오류 응답 (클라이언트 콜백의 errCode / errMsg 로 전달됨) */
    public static void sendError(HttpServletResponse res, Exception e) {
        try {
            send(res, new DatasetList(), -1, e.getMessage());
        } catch (Exception ignore) {
            // 응답 불가
        }
    }

    private static void send(HttpServletResponse res, DatasetList dl, int code, String msg) throws Exception {
        VariableList vl = new VariableList();
        vl.add("ErrorCode", code);
        vl.add("ErrorMsg", msg);

        PlatformResponse pRes = new PlatformResponse(res, PlatformRequest.XML, CHARSET);
        pRes.sendData(vl, dl);
    }
}
