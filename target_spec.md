프로젝트 구조 ( admin 관리 )
Frontend: Websquare
Backend: Spring Anyframe
Controller:  AdminController
Service Interface: adminService
Service Implementation:    dminServicelmp
Common DAO: commonDao 
Query Service: queryservice



스펙 정보 및 프레임원크 분석 결과
1.Websquare (xml)
    사용자 인증 관련 코드가 포함되어 있습니다
2. Controller (AdminController )
     selectGrpCodeList(0) 메서드가 정의되어 있습니다
    데이터베이스 연동을 위해 Service에게 요청을 전달합니다
3. Service Interface ( adminService  
    selectGrpCodeList() 메서드가 정의되어 있습니다
    데이터베이스 연동을 위해 DA0를 사용합니다
4. Service Implementation (dminServicelmpl
    selectGrpCodeList() 메서드가 구현되어 있습니다
   공통 DAO (commonDao)를 사용하여 데이터베이스 연동을 진행합니다
5. Common DAO ( commonDao
   쿼리 서비스 (queryservice)를 통해 쿼리 ID를 가져옵니다
   해당 쿼리 ID에 해당하는 쿼리를 수행하여 결과를 반환합니다
6. Query Service ( queryservice )
   id 로 연동을 위해 xml 파일 (mapping-query-admin.xml)에서 쿼리 ID를 검색합니다
