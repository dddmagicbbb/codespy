package com.sample.cus.service;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.sample.common.mip.MipUtil;
import com.sample.cus.dao.CustDao;
import com.sample.ord.dao.OrderDao;

@Service("custService")
public class CustServiceImpl implements CustService {

    @Autowired
    private CustDao custDao;

    /** 고객 삭제 전 주문 존재 여부 확인용 (모듈 간 의존) */
    @Autowired
    private OrderDao orderDao;

    public List<Map<String, Object>> selectCustList(Map<String, Object> param) throws Exception {
        return custDao.selectCustList(param);
    }

    @Transactional(rollbackFor = Exception.class)
    public void saveCustList(List<Map<String, Object>> list) throws Exception {
        for (int i = 0; i < list.size(); i++) {
            Map<String, Object> row = list.get(i);
            String rowType = (String) row.get(MipUtil.ROW_TYPE);

            if ("insert".equals(rowType)) {
                custDao.insertCust(row);
            } else if ("update".equals(rowType)) {
                custDao.updateCust(row);
            } else if ("delete".equals(rowType)) {
                int orderCnt = orderDao.selectOrderCountByCust(row);
                if (orderCnt > 0) {
                    throw new Exception("주문 내역이 있는 고객은 삭제할 수 없습니다. [" + row.get("CUST_ID") + "]");
                }
                custDao.deleteCust(row);
            }
        }
    }
}
