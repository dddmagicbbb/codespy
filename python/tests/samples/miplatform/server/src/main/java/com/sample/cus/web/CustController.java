package com.sample.cus.web;

import java.util.List;
import java.util.Map;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import org.apache.log4j.Logger;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;

import com.sample.common.mip.MipUtil;
import com.sample.cus.service.CustService;
import com.tobesoft.platform.PlatformRequest;
import com.tobesoft.platform.data.DatasetList;

/**
 * 고객관리 (CUS0010, CUSP010)
 */
@Controller
public class CustController {

    private static final Logger log = Logger.getLogger(CustController.class);

    @Autowired
    private CustService custService;

    /** 고객 목록 조회 : CUS0010.fn_Search, CUSP010.fn_Search */
    @RequestMapping("/cus/selectCustList.do")
    public void selectCustList(HttpServletRequest request, HttpServletResponse response) {
        try {
            PlatformRequest req = new PlatformRequest(request, MipUtil.CHARSET);
            req.receiveData();

            Map<String, Object> param = MipUtil.getParam(req, "ds_search");
            List<Map<String, Object>> list = custService.selectCustList(param);

            DatasetList dl = new DatasetList();
            dl.addDataset(MipUtil.toDataset("ds_list", list));
            MipUtil.sendData(response, dl);
        } catch (Exception e) {
            log.error("selectCustList", e);
            MipUtil.sendError(response, e);
        }
    }

    /** 고객 저장(C/U/D) : CUS0010.btn_save_OnClick */
    @RequestMapping("/cus/saveCustList.do")
    public void saveCustList(HttpServletRequest request, HttpServletResponse response) {
        try {
            PlatformRequest req = new PlatformRequest(request, MipUtil.CHARSET);
            req.receiveData();

            List<Map<String, Object>> list = MipUtil.getSaveList(req, "ds_list");
            custService.saveCustList(list);

            MipUtil.sendData(response, new DatasetList());
        } catch (Exception e) {
            log.error("saveCustList", e);
            MipUtil.sendError(response, e);
        }
    }
}
