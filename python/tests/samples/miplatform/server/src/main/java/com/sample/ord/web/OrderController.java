package com.sample.ord.web;

import java.util.List;
import java.util.Map;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import org.apache.log4j.Logger;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;

import com.sample.common.mip.MipUtil;
import com.sample.ord.service.OrderService;
import com.tobesoft.platform.PlatformRequest;
import com.tobesoft.platform.data.DatasetList;

/**
 * 주문관리 (ORD0010)
 */
@Controller
@RequestMapping("/ord")
public class OrderController {

    private static final Logger log = Logger.getLogger(OrderController.class);

    @Autowired
    private OrderService orderService;

    /** 주문 목록 조회 : ORD0010.fn_Search */
    @RequestMapping("/selectOrderList.do")
    public void selectOrderList(HttpServletRequest request, HttpServletResponse response) {
        try {
            PlatformRequest req = new PlatformRequest(request, MipUtil.CHARSET);
            req.receiveData();

            Map<String, Object> param = MipUtil.getParam(req, "ds_search");
            List<Map<String, Object>> list = orderService.selectOrderList(param);

            DatasetList dl = new DatasetList();
            dl.addDataset(MipUtil.toDataset("ds_list", list));
            MipUtil.sendData(response, dl);
        } catch (Exception e) {
            log.error("selectOrderList", e);
            MipUtil.sendError(response, e);
        }
    }

    /** 주문 저장(C/U/D) : ORD0010.btn_save_OnClick */
    @RequestMapping("/saveOrderList.do")
    public void saveOrderList(HttpServletRequest request, HttpServletResponse response) {
        try {
            PlatformRequest req = new PlatformRequest(request, MipUtil.CHARSET);
            req.receiveData();

            List<Map<String, Object>> list = MipUtil.getSaveList(req, "ds_list");
            orderService.saveOrderList(list);

            MipUtil.sendData(response, new DatasetList());
        } catch (Exception e) {
            log.error("saveOrderList", e);
            MipUtil.sendError(response, e);
        }
    }
}
