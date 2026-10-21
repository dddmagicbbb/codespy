package com.example.service;

import com.example.sql.SqlConstants;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.Map;

/**
 * 샘플 OrderService
 * 패턴 5 (상수 클래스 참조) + 패턴 7 (메서드 분리 조합)
 */
@Service
public class SampleOrderService {

    private JdbcTemplate jdbcTemplate;

    // ── 패턴 5: static final 상수 참조 ──────────────────────────────────
    public List<Map<String, Object>> getUserList() {
        return jdbcTemplate.queryForList(SqlConstants.SELECT_USER_LIST);
    }

    public int insertLog(String msg, String regId) {
        return jdbcTemplate.update(SqlConstants.INSERT_LOG, msg, regId);
    }

    // ── 패턴 7: private 메서드 WHERE 조각 조합 ─────────────────────────
    public List<Map<String, Object>> getOrderList(String orderNo, String status) {
        String baseSql = "SELECT ORDER_NO, ITEM_CD, QTY, STATUS FROM TB_ORDER ";
        String whereSql = buildOrderWhere(orderNo, status);
        String sql = baseSql + whereSql + " ORDER BY ORD_DT DESC ";
        return jdbcTemplate.queryForList(sql);
    }

    private String buildOrderWhere(String orderNo, String status) {
        StringBuilder where = new StringBuilder(" WHERE 1=1 ");
        if (orderNo != null) {
            where.append(" AND ORDER_NO = ? ");
        }
        if (status != null) {
            where.append(" AND STATUS = ? ");
        }
        return where.toString();
    }

    // ── 패턴 4 + 패턴 7 혼합 ────────────────────────────────────────────
    public List<Map<String, Object>> searchOrders(String itemCd) {
        StringBuilder sql = new StringBuilder();
        sql.append("SELECT A.ORDER_NO, B.ITEM_NM FROM TB_ORDER A ");
        sql.append("  JOIN TB_ITEM B ON A.ITEM_CD = B.ITEM_CD WHERE 1=1 ");
        if (itemCd != null) {
            sql.append(" AND A.ITEM_CD = ? ");
        }
        return jdbcTemplate.queryForList(sql.toString());
    }
}
