package com.example.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.Map;

/**
 * 샘플 레거시 UserService
 * 패턴 1, 2, 3, 4, 6 포함
 */
@Service
public class SampleUserService {

    private JdbcTemplate jdbcTemplate;

    // ── 패턴 1: String 단순 할당 ─────────────────────────────────────────
    public Map<String, Object> getUserById(String userId) {
        String sql = "SELECT USER_ID, USER_NM, EMAIL FROM TB_USER WHERE USER_ID = ?";
        return jdbcTemplate.queryForMap(sql, userId);
    }

    // ── 패턴 1: queryForObject
    public int countUser() {
        String query = "SELECT COUNT(*) FROM TB_USER WHERE USE_YN = 'Y'";
        return jdbcTemplate.queryForObject(query, Integer.class);
    }

    // ── 패턴 2: String + 연결 ───────────────────────────────────────────
    public List<Map<String, Object>> getUserList() {
        String sql = "SELECT A.USER_ID, A.USER_NM, B.DEPT_NM "
                   + "  FROM TB_USER A "
                   + "  LEFT JOIN TB_DEPT B ON A.DEPT_CD = B.DEPT_CD "
                   + " WHERE A.USE_YN = 'Y' "
                   + " ORDER BY A.USER_NM";
        return jdbcTemplate.queryForList(sql);
    }

    // ── 패턴 2: update
    public int updateUserName(String userId, String userNm) {
        String sql = "UPDATE TB_USER "
                   + "   SET USER_NM = ?, UPD_DT = SYSDATE "
                   + " WHERE USER_ID = ?";
        return jdbcTemplate.update(sql, userNm, userId);
    }

    // ── 패턴 3: StringBuilder append() ──────────────────────────────────
    public List<Map<String, Object>> getDeptList(String parentCd) {
        StringBuilder sb = new StringBuilder();
        sb.append("SELECT DEPT_CD, DEPT_NM, USE_YN ");
        sb.append("  FROM TB_DEPT ");
        sb.append(" WHERE PARENT_CD = ? ");
        sb.append("   AND USE_YN = 'Y' ");
        sb.append(" ORDER BY SORT_ORD ");
        return jdbcTemplate.queryForList(sb.toString(), parentCd);
    }

    // ── 패턴 3: StringBuffer + 메서드 체인 ───────────────────────────────
    public List<Map<String, Object>> getRoleList() {
        StringBuffer sb = new StringBuffer();
        sb.append("SELECT ROLE_CD, ROLE_NM ").append("  FROM TB_ROLE ").append(" WHERE USE_YN = 'Y'");
        String sql = sb.toString();
        return jdbcTemplate.queryForList(sql);
    }

    // ── 패턴 4: 조건 분기 동적 SQL ──────────────────────────────────────
    public List<Map<String, Object>> searchUsers(String userId, String deptCd, String useYn) {
        StringBuilder sql = new StringBuilder();
        sql.append("SELECT USER_ID, USER_NM, DEPT_CD, USE_YN FROM TB_USER WHERE 1=1 ");

        if (userId != null && !userId.isEmpty()) {
            sql.append("  AND USER_ID LIKE ? ");
        }
        if (deptCd != null && !deptCd.isEmpty()) {
            sql.append("  AND DEPT_CD = ? ");
        }
        if ("Y".equals(useYn)) {
            sql.append("  AND USE_YN = 'Y' ");
        } else if ("N".equals(useYn)) {
            sql.append("  AND USE_YN = 'N' ");
        }
        sql.append(" ORDER BY REG_DT DESC ");

        return jdbcTemplate.queryForList(sql.toString());
    }

    // ── 패턴 6: batchUpdate ──────────────────────────────────────────────
    public int insertUser(String userId, String userNm, String deptCd) {
        String sql = "INSERT INTO TB_USER (USER_ID, USER_NM, DEPT_CD, USE_YN, REG_DT)"
                   + " VALUES (?, ?, ?, 'Y', SYSDATE)";
        return jdbcTemplate.update(sql, userId, userNm, deptCd);
    }
}
