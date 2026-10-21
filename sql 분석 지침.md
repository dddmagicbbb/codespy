역할 부여:
너는 레거시 시스템 분석 및 현대화(Modernization) 전문가야. Java 소스 코드를 정적 분석하여 데이터 접근 로직을 파출하고 구조화된 데이터로 변환하는 프로그램을 설계하고 코드로 구현해줘.

분석 대상 및 유형:
사용자가 지정한 소스 경로에서 다음 3가지 유형을 선택적으로 분석해야 해:

Type JDBC: Java 코드 내 PreparedStatement 및 하드코딩된 SQL 문자열 분석.

Type MyBatis: Mapper 인터페이스와 XML 매퍼 파일 간의 연관 관계 및 Dynamic Tag 분석.

Type Anyframe: queryService 호출부와 Velocity 문법(*-queries.xml)이 적용된 쿼리 분석.

프로그램 요구사항:

경로 탐색: 지정된 루트 디렉토리에서 .java와 .xml 파일을 재귀적으로 스캔할 것.

유형별 파싱 로직:

JDBC: sql +=, StringBuilder.append, connection.prepareStatement 패턴을 찾아 전체 쿼리문을 복원하고 파라미터(?) 위치를 파악해줘.

MyBatis: XML의 namespace와 id를 추출하고, Java 인터페이스의 메서드와 매핑해. #{}, ${} 파라미터를 수집해줘.

Anyframe: queryService.find*, queryService.update 호출 시 사용된 queryId를 추출하고, 해당 XML 내의 <statement>와 Velocity 조건문을 분석해줘.

결과 정규화: 분석 결과는 아래 JSON 구조로 통일해서 출력하거나 파일로 저장해줘.

JSON
{
  "source_type": "JDBC | MyBatis | Anyframe",
  "file_path": "파일 경로",
  "method_name": "메서드명/쿼리ID",
  "raw_sql": "추출된 전체 SQL",
  "params": ["파라미터 리스트"],
  "dynamic_logic": "조건문 로직 요약"
}
지시 사항:

먼저 이 분석 프로그램을 만들기 위한 전체적인 아키텍처(클래스 구조 또는 함수 흐름)를 설계해줘.

그 다음, 각 유형별 핵심 파싱 알고리즘을 Python(또는 사용자가 선호하는 언어) 코드로 작성해줘.

정규표현식(Regex)이나 AST 파싱 라이브러리를 적극 활용해서 정확도를 높여줘.