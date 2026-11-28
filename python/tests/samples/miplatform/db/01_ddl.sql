-- =====================================================================
-- MiPlatform 샘플 시스템 DDL (Oracle 12c)
-- 메뉴 1: 고객관리(CUS0010)  -> TB_CUST
-- 메뉴 2: 주문관리(ORD0010)  -> TB_ORDER (TB_CUST 참조, TB_CUST.LAST_ORDER_DT 갱신)
-- 공통   : TB_CODE(공통코드), TB_MENU(메뉴)
-- =====================================================================

-- 공통코드
CREATE TABLE TB_CODE (
    GRP_CD      VARCHAR2(20)   NOT NULL,
    CODE        VARCHAR2(20)   NOT NULL,
    CODE_NM     VARCHAR2(100)  NOT NULL,
    SORT_SEQ    NUMBER(3)      DEFAULT 0,
    USE_YN      CHAR(1)        DEFAULT 'Y',
    CONSTRAINT PK_TB_CODE PRIMARY KEY (GRP_CD, CODE)
);

-- 메뉴 (메뉴ID -> 화면 URL 매핑 : 화면 기준 분석의 시작점)
CREATE TABLE TB_MENU (
    MENU_ID     VARCHAR2(10)   NOT NULL,
    MENU_NM     VARCHAR2(100)  NOT NULL,
    UP_MENU_ID  VARCHAR2(10),
    FORM_URL    VARCHAR2(200),            -- 예: CUS::CUS0010.xml
    SORT_SEQ    NUMBER(3)      DEFAULT 0,
    USE_YN      CHAR(1)        DEFAULT 'Y',
    CONSTRAINT PK_TB_MENU PRIMARY KEY (MENU_ID)
);

-- 고객
CREATE SEQUENCE SEQ_CUST START WITH 1 INCREMENT BY 1 NOCACHE;

CREATE TABLE TB_CUST (
    CUST_ID        VARCHAR2(10)   NOT NULL,   -- 'C' || LPAD(SEQ_CUST.NEXTVAL,5,'0')
    CUST_NM        VARCHAR2(100)  NOT NULL,
    GRADE_CD       VARCHAR2(20),              -- TB_CODE.GRP_CD='CUST_GRADE'
    TEL_NO         VARCHAR2(20),
    USE_YN         CHAR(1)        DEFAULT 'Y',
    LAST_ORDER_DT  VARCHAR2(8),               -- 주문관리 화면 저장 시 갱신됨
    REG_ID         VARCHAR2(20),
    REG_DT         DATE           DEFAULT SYSDATE,
    UPD_ID         VARCHAR2(20),
    UPD_DT         DATE,
    CONSTRAINT PK_TB_CUST PRIMARY KEY (CUST_ID)
);

-- 주문
CREATE SEQUENCE SEQ_ORDER START WITH 1 INCREMENT BY 1 NOCACHE;

CREATE TABLE TB_ORDER (
    ORDER_NO     NUMBER(10)     NOT NULL,
    CUST_ID      VARCHAR2(10)   NOT NULL,
    ORDER_DT     VARCHAR2(8)    NOT NULL,
    ITEM_NM      VARCHAR2(200)  NOT NULL,
    QTY          NUMBER(10)     DEFAULT 0,
    UNIT_PRICE   NUMBER(15)     DEFAULT 0,
    ORDER_AMT    NUMBER(15)     DEFAULT 0,
    STATUS_CD    VARCHAR2(20)   DEFAULT '10', -- TB_CODE.GRP_CD='ORDER_STATUS'
    REMARK       VARCHAR2(500),
    REG_ID       VARCHAR2(20),
    REG_DT       DATE           DEFAULT SYSDATE,
    UPD_ID       VARCHAR2(20),
    UPD_DT       DATE,
    CONSTRAINT PK_TB_ORDER PRIMARY KEY (ORDER_NO),
    CONSTRAINT FK_TB_ORDER_CUST FOREIGN KEY (CUST_ID) REFERENCES TB_CUST (CUST_ID)
);

CREATE INDEX IX_TB_ORDER_01 ON TB_ORDER (CUST_ID, ORDER_DT);
