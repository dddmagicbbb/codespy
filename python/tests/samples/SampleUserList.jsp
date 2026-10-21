<%@ page language="java" contentType="text/html; charset=UTF-8" %>
<%@ taglib prefix="c" uri="http://java.sun.com/jsp/jstl/core" %>
<%@ taglib prefix="spring" uri="http://www.springframework.org/tags" %>
<!DOCTYPE html>
<html>
<head>
    <title>사용자 목록</title>
</head>
<body>

<%-- 일반 form action --%>
<form id="searchForm" action="/user/list" method="get">
    <input type="text" name="keyword" />
    <button type="submit">검색</button>
</form>

<%-- POST form --%>
<form action="/user/save" method="post">
    <input type="text" name="userNm" />
    <button type="submit">저장</button>
</form>

<%-- JSTL URL --%>
<a href="<c:url value='/user/detail'/>?userId=${userId}">상세보기</a>

<%-- spring:url --%>
<spring:url value="/user/edit" var="editUrl"/>
<a href="${editUrl}">수정</a>

<%-- href 절대경로 --%>
<a href="/user/delete?userId=${userId}">삭제</a>

<script>
// $.ajax 호출
function searchUser() {
    $.ajax({
        url: '/user/search',
        type: 'POST',
        data: { keyword: $('#keyword').val() },
        success: function(data) {
            console.log(data);
        }
    });
}

// $.get 호출
function loadUser(id) {
    $.get('/user/load', { userId: id }, function(data) {
        console.log(data);
    });
}

// $.post 호출
function deleteUser(id) {
    $.post('/user/delete', { userId: id });
}

// location.href 네비게이션
function goToOrder() {
    location.href = '/order/list';
}

// fetch API
function updateUser() {
    fetch('/user/update', {
        method: 'PUT',
        body: JSON.stringify({ userNm: 'test' })
    });
}
</script>

</body>
</html>
