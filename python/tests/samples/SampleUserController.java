package com.sample.controller;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;
import com.sample.service.UserService;
import com.sample.service.OrderService;

@Controller
@RequestMapping("/user")
public class SampleUserController {

    private UserService userService;
    private OrderService orderService;

    /** 사용자 목록 조회 — GET /user/list */
    @GetMapping("/list")
    public String getUserList(@RequestParam(required=false) String keyword) {
        userService.getUserList();
        return "user/list";
    }

    /** 사용자 저장 — POST /user/save */
    @PostMapping("/save")
    @ResponseBody
    public String saveUser(@RequestBody String body) {
        userService.insertUser(body);
        return "ok";
    }

    /** 사용자 상세 — GET /user/detail */
    @GetMapping("/detail")
    public String getDetail(@RequestParam String userId) {
        userService.getUserById(userId);
        return "user/detail";
    }

    /** 사용자 검색 — POST /user/search */
    @RequestMapping(value = "/search", method = { RequestMethod.GET, RequestMethod.POST })
    @ResponseBody
    public String searchUser(@RequestParam String keyword) {
        userService.searchUsers(keyword, null, null);
        return "{}";
    }

    /** 사용자 삭제 — POST /user/delete */
    @PostMapping("/delete")
    @ResponseBody
    public String deleteUser(@RequestParam String userId) {
        userService.deleteUser(userId);
        orderService.getOrderList();
        return "ok";
    }

    /** 사용자 수정 — PUT /user/update */
    @PutMapping("/update")
    @ResponseBody
    public String updateUser(@RequestBody String body) {
        userService.updateUserName("id", "nm");
        return "ok";
    }
}
