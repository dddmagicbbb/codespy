package com.sample.ord.service;

import java.util.List;
import java.util.Map;

public interface OrderService {

    List<Map<String, Object>> selectOrderList(Map<String, Object> param) throws Exception;

    void saveOrderList(List<Map<String, Object>> list) throws Exception;
}
