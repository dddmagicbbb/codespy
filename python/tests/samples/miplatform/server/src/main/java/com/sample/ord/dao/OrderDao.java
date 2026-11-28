package com.sample.ord.dao;

import java.util.List;
import java.util.Map;

import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;

@Repository("orderDao")
public class OrderDao {

    @Autowired
    private SqlSessionTemplate sqlSession;

    public List<Map<String, Object>> selectOrderList(Map<String, Object> param) {
        return sqlSession.selectList("order.selectOrderList", param);
    }

    public String selectOrderStatus(Map<String, Object> param) {
        return (String) sqlSession.selectOne("order.selectOrderStatus", param);
    }

    /** 고객관리 삭제 시 호출됨 (CustServiceImpl) */
    public int selectOrderCountByCust(Map<String, Object> param) {
        Integer cnt = (Integer) sqlSession.selectOne("order.selectOrderCountByCust", param);
        return cnt == null ? 0 : cnt.intValue();
    }

    public int insertOrder(Map<String, Object> param) {
        return sqlSession.insert("order.insertOrder", param);
    }

    public int updateOrder(Map<String, Object> param) {
        return sqlSession.update("order.updateOrder", param);
    }

    public int deleteOrder(Map<String, Object> param) {
        return sqlSession.delete("order.deleteOrder", param);
    }
}
