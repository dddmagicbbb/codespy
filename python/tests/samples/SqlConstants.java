package com.example.sql;

/**
 * SQL 상수 클래스 — 패턴 5 테스트 대상
 */
public interface SqlConstants {

    // 단순 상수
    String SELECT_USER_LIST =
        "SELECT USER_ID, USER_NM, EMAIL, DEPT_CD FROM TB_USER WHERE USE_YN = 'Y'";

    String INSERT_LOG =
        "INSERT INTO TB_LOG (LOG_ID, MSG, REG_ID, REG_DT) VALUES (SEQ_LOG.NEXTVAL, ?, ?, SYSDATE)";

    String UPDATE_USER_STATUS =
        "UPDATE TB_USER SET STATUS_CD = ?, UPD_DT = SYSDATE WHERE USER_ID = ?";

    String DELETE_TEMP =
        "DELETE FROM TB_TEMP WHERE REG_DT < SYSDATE - 7";

    // + 연결 상수
    String SELECT_ORDER_DETAIL =
        "SELECT A.ORDER_NO, A.ITEM_CD, B.ITEM_NM, A.QTY, A.UNIT_PRICE "
        + "  FROM TB_ORDER A "
        + "  JOIN TB_ITEM B ON A.ITEM_CD = B.ITEM_CD "
        + " WHERE A.USE_YN = 'Y'";
}
