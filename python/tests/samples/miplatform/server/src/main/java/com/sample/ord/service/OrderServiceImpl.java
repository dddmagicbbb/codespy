package com.sample.ord.service;

import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.sample.common.mip.MipUtil;
import com.sample.cus.dao.CustDao;
import com.sample.ord.dao.OrderDao;

@Service("orderService")
public class OrderServiceImpl implements OrderService {

    @Autowired
    private OrderDao orderDao;

    /** 주문 저장 후 고객의 최근주문일 갱신 (모듈 간 의존 : ORD -> CUS) */
    @Autowired
    private CustDao custDao;

    public List<Map<String, Object>> selectOrderList(Map<String, Object> param) throws Exception {
        return orderDao.selectOrderList(param);
    }

    @Transactional(rollbackFor = Exception.class)
    public void saveOrderList(List<Map<String, Object>> list) throws Exception {
        Set<String> custIds = new HashSet<String>();
        String userId = null;

        for (int i = 0; i < list.size(); i++) {
            Map<String, Object> row = list.get(i);
            String rowType = (String) row.get(MipUtil.ROW_TYPE);
            userId = (String) row.get("userId");

            if ("insert".equals(rowType)) {
                orderDao.insertOrder(row);
            } else if ("update".equals(rowType)) {
                orderDao.updateOrder(row);
            } else if ("delete".equals(rowType)) {
                String status = orderDao.selectOrderStatus(row);
                if (!"10".equals(status)) {
                    throw new Exception("접수 상태의 주문만 삭제할 수 있습니다. [" + row.get("ORDER_NO") + "]");
                }
                orderDao.deleteOrder(row);
            }
            custIds.add((String) row.get("CUST_ID"));
        }

        // 변경된 고객의 최근 주문일 재계산
        for (Iterator<String> it = custIds.iterator(); it.hasNext();) {
            Map<String, Object> p = new HashMap<String, Object>();
            p.put("CUST_ID", it.next());
            p.put("userId", userId);
            custDao.updateLastOrderDt(p);
        }
    }
}
