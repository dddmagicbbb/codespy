package com.sample.cus.service;

import java.util.List;
import java.util.Map;

public interface CustService {

    List<Map<String, Object>> selectCustList(Map<String, Object> param) throws Exception;

    void saveCustList(List<Map<String, Object>> list) throws Exception;
}
