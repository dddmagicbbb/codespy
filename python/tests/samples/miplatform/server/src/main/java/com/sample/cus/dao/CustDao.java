package com.sample.cus.dao;

import java.util.List;
import java.util.Map;

import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;

@Repository("custDao")
public class CustDao {

    @Autowired
    private SqlSessionTemplate sqlSession;

    public List<Map<String, Object>> selectCustList(Map<String, Object> param) {
        return sqlSession.selectList("cust.selectCustList", param);
    }

    public int insertCust(Map<String, Object> param) {
        return sqlSession.insert("cust.insertCust", param);
    }

    public int updateCust(Map<String, Object> param) {
        return sqlSession.update("cust.updateCust", param);
    }

    public int deleteCust(Map<String, Object> param) {
        return sqlSession.delete("cust.deleteCust", param);
    }

    /** 주문관리 저장 시 호출됨 (OrderServiceImpl) */
    public int updateLastOrderDt(Map<String, Object> param) {
        return sqlSession.update("cust.updateLastOrderDt", param);
    }
}
