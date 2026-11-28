import { useEffect } from 'react'
import { createPortal } from 'react-dom'

// ── 도움말 콘텐츠 정의 ────────────────────────────────────────────────────────

export type HelpTopic =
  | 'settings'
  | 'progress'
  | 'endpoints'
  | 'tables'
  | 'impact'
  | 'lineage'
  | 'modernize'
  | 'flow'
  | 'unmatched'
  | 'websquare'
  | 'miplatform'

interface HelpSection {
  icon:  string
  title: string
  items: string[]
}

interface HelpContent {
  title:    string
  summary:  string
  sections: HelpSection[]
}

const HELP: Record<HelpTopic, HelpContent> = {

  settings: {
    title:   '분석 설정 화면',
    summary: '레거시 Java 프로젝트를 분석하기 위한 소스 폴더와 AI 옵션을 설정합니다.',
    sections: [
      {
        icon: '📁', title: '소스 루트 폴더',
        items: [
          '분석할 Java 프로젝트의 최상위 폴더를 선택합니다.',
          '선택한 폴더 하위의 .java / .xml / .jsp / WebSquare XML 파일이 자동으로 스캔됩니다.',
          '폴더를 선택하지 않으면 분석 시작 버튼이 비활성화됩니다.',
        ],
      },
      {
        icon: '🤖', title: 'Ollama AI 설정',
        items: [
          'Ollama가 로컬에서 실행 중이어야 AI SQL 분석 기능을 사용할 수 있습니다.',
          '연결 확인 버튼으로 Ollama 서버 상태를 확인하세요.',
          '모델 목록이 나타나면 분석에 사용할 LLM 모델을 선택합니다.',
          'Ollama가 없어도 소스 코드 분석은 정상 동작합니다.',
        ],
      },
      {
        icon: '⚙️', title: '분석 기능 안내',
        items: [
          '패턴 1~6: Java Service 인라인 SQL, JdbcTemplate, StringBuilder 조합 탐지',
          '패턴 7: private 헬퍼 메서드에 분산된 SQL 조각을 재귀 추적(최대 5 depth)',
          'MyBatis XML Mapper SQL 파싱 및 네임스페이스 인덱싱',
          'Anyframe queryService + Velocity 템플릿 SQL 파싱',
          'WebSquare submission URL → Controller → SQL 전체 체인 연결',
        ],
      },
    ],
  },

  progress: {
    title:   '분석 진행 화면',
    summary: '선택한 소스 폴더를 단계별로 분석합니다. 분석이 완료되면 자동으로 결과 화면으로 이동합니다.',
    sections: [
      {
        icon: '📋', title: '분석 단계',
        items: [
          'STEP 1 — 파일 스캔: .java / .xml / .jsp 파일 목록 수집',
          'STEP 2 — URL 추출: WebSquare XML / JSP 에서 서버 호출 URL 추출',
          'STEP 3 — Controller 파싱: @RequestMapping URL 패턴 및 서비스 호출 추출',
          'STEP 4 — SQL 파싱: MyBatis XML / Anyframe XML / JDBC 인라인 SQL 분석',
          'STEP 5 — 체인 연결: 화면 → Controller → Service → SQL 전체 연결',
        ],
      },
      {
        icon: '💡', title: '참고 사항',
        items: [
          '동일 소스 폴더는 SQLite 캐시에 저장되어 재분석 시 빠르게 로드됩니다.',
          '분석 중 취소 버튼을 누르면 Python 엔진 프로세스가 즉시 종료됩니다.',
          '대규모 프로젝트(파일 수천 개)는 수 분이 소요될 수 있습니다.',
        ],
      },
    ],
  },

  endpoints: {
    title:   '엔드포인트 탭',
    summary: 'WebSquare/JSP 화면에서 Controller를 거쳐 SQL까지 연결된 전체 API 엔드포인트 목록입니다.',
    sections: [
      {
        icon: '🔍', title: '검색 및 필터',
        items: [
          '상단 검색창에 URL, Controller명, 테이블명을 입력하면 실시간으로 필터링됩니다.',
          'HTTP 메서드(GET/POST/PUT/DELETE) 배지로 요청 유형을 구분합니다.',
        ],
      },
      {
        icon: '⚡', title: '엔드포인트 카드',
        items: [
          '카드 클릭 → 팝업으로 분석 결과 상세(SQL 목록, 테이블, JSP 참조) 확인',
          '팝업 내 탭: 분석 결과 / 플로우 차트 / 🤖 프로그램 사양서',
          '🔍 버튼: SQL 전문 팝업 (raw SQL, 파라미터, 테이블 정보)',
          'AI 버튼: Ollama로 SQL 목적·리스크·최적화 AI 분석 (Ollama 필요)',
        ],
      },
      {
        icon: '📊', title: 'Excel 내보내기',
        items: [
          '우측 상단 📊 Excel 버튼으로 분석 결과 전체를 xlsx로 다운로드합니다.',
          '파일명 형식: CODESPY_분석결과_{폴더명}_{날짜}_{순번}.xlsx',
          '포함 시트: 엔드포인트 목록 / SQL 목록 / 파일 연결 맵 / 미매핑 URL / WebSquare 컬럼 정의',
        ],
      },
    ],
  },

  tables: {
    title:   '테이블 역추적 탭',
    summary: 'DB 테이블을 기준으로 어떤 엔드포인트에서 사용되는지 역방향으로 추적합니다.',
    sections: [
      {
        icon: '🗄️', title: '테이블 목록',
        items: [
          '좌측 목록에서 테이블명을 선택하면 해당 테이블을 사용하는 엔드포인트가 우측에 표시됩니다.',
          'C/R/U/D 배지로 각 엔드포인트의 CRUD 연산 종류를 한눈에 확인합니다.',
        ],
      },
      {
        icon: '💡', title: '활용 방법',
        items: [
          '특정 테이블 변경 시 영향받는 화면·API를 즉시 파악할 수 있습니다.',
          '테이블별 READ/WRITE 빈도를 파악해 성능 튜닝 대상을 선별합니다.',
        ],
      },
    ],
  },

  impact: {
    title:   '영향도 분석 탭',
    summary: '테이블을 선택하면 해당 테이블에 접근하는 모든 엔드포인트와 CRUD 연산을 시각화합니다.',
    sections: [
      {
        icon: '⚡', title: '사용 방법',
        items: [
          '좌측에서 테이블을 선택하면 우측에 연결된 엔드포인트 목록이 표시됩니다.',
          '리스크 점수: DELETE·UPDATE를 포함한 엔드포인트일수록 높게 산정됩니다.',
          '엔드포인트 클릭 → 상세 팝업으로 이동합니다.',
        ],
      },
      {
        icon: '💡', title: '활용 방법',
        items: [
          '테이블 스키마 변경 전 영향도를 사전 파악하는 데 사용합니다.',
          '데이터 삭제·수정 가능한 API 목록을 감사(Audit) 목적으로 검토합니다.',
        ],
      },
    ],
  },

  lineage: {
    title:   '데이터 계보 탭',
    summary: '테이블 단위로 INSERT/UPDATE/DELETE 연산을 수행하는 엔드포인트를 계보 형태로 표시합니다.',
    sections: [
      {
        icon: '📊', title: '계보 차트 보는 법',
        items: [
          '좌측 테이블 선택 → 해당 테이블에 쓰기(C/U/D) 연산을 하는 엔드포인트가 표시됩니다.',
          'CRUD 배지로 각 엔드포인트의 데이터 변경 유형을 구분합니다.',
        ],
      },
      {
        icon: '💡', title: '활용 방법',
        items: [
          '데이터 흐름 파악: 어느 API가 데이터를 생성·수정·삭제하는지 확인합니다.',
          '레거시 시스템 재구성 시 데이터 소유권(Ownership)을 파악하는 데 활용합니다.',
        ],
      },
    ],
  },

  modernize: {
    title:   '현대화 가이드 탭',
    summary: 'AI가 레거시 시스템의 구조를 분석하고 마이크로서비스 전환·현대화 방향을 제안합니다.',
    sections: [
      {
        icon: '🤖', title: 'AI 분석 실행',
        items: [
          'Ollama가 실행 중이고 모델이 설정된 경우에만 분석 버튼이 활성화됩니다.',
          '전체 엔드포인트·테이블 통계를 Ollama에 전송해 현대화 권고안을 생성합니다.',
          '분석은 수십 초 ~ 수 분 소요될 수 있으며 중단 버튼으로 취소 가능합니다.',
        ],
      },
      {
        icon: '📋', title: '결과 항목',
        items: [
          '도메인 분리 제안: 비즈니스 도메인별 마이크로서비스 경계 제안',
          '기술 부채: 동적 SQL, 높은 복잡도, 중복 패턴 등 리스크 항목',
          '우선순위 권고: 리팩토링 순서와 단계적 전환 계획',
        ],
      },
    ],
  },

  flow: {
    title:   '플로우 차트 탭',
    summary: '전체 엔드포인트를 대상으로 화면 → Controller → Service → SQL 흐름을 노드 그래프로 시각화합니다.',
    sections: [
      {
        icon: '⚡', title: '차트 조작',
        items: [
          '마우스 휠: 확대/축소 / 드래그: 화면 이동',
          '노드 클릭: 해당 엔드포인트 상세 팝업',
          '우측 하단 Controls로 전체 맞춤 / 확대 / 축소',
          'MiniMap으로 전체 구조를 한눈에 파악',
        ],
      },
      {
        icon: '🎨', title: '노드 색상 의미',
        items: [
          '보라색: WebSquare / JSP 화면 (입력)',
          '파란색: Controller (API 엔드포인트)',
          '초록색: Service / Mapper (비즈니스 로직)',
          '주황색·빨간색: SQL (SELECT/INSERT/UPDATE/DELETE)',
        ],
      },
    ],
  },

  unmatched: {
    title:   '미매핑 탭',
    summary: '화면에서 호출하지만 Controller가 없거나, Controller가 있지만 화면 참조가 없는 항목 목록입니다.',
    sections: [
      {
        icon: '🔶', title: '미매핑 URL',
        items: [
          'WebSquare/JSP에서 호출하는 URL이지만 대응하는 @RequestMapping이 없는 경우입니다.',
          '삭제된 API, 오타, 또는 외부 서비스 호출일 수 있습니다.',
        ],
      },
      {
        icon: '🔷', title: '미매핑 Controller',
        items: [
          '@RequestMapping이 있지만 어떤 화면에서도 호출되지 않는 Controller 메서드입니다.',
          '미사용 API(Dead code) 후보이거나, 직접 URL로 접근하는 배치·관리 API일 수 있습니다.',
        ],
      },
    ],
  },

  websquare: {
    title:   'WebSquare 화면 탭',
    summary: 'WebSquare XML UI 파일의 화면 구조와 서버 연동 정보를 분석합니다.',
    sections: [
      {
        icon: '🖥️', title: '화면 목록',
        items: [
          '좌측에서 화면을 선택하면 우측에 상세 정보가 표시됩니다.',
          '검색창으로 화면 명 또는 파일명을 필터링합니다.',
          '서버 호출 수 / 매핑 완료 수를 배지로 표시합니다.',
        ],
      },
      {
        icon: '📋', title: '화면 상세 탭',
        items: [
          '화면 정의서: 화면 명·기본 정보·버튼 기능·DataList 컬럼·서버 연동 목록',
          '이벤트 흐름: 버튼 클릭 → JS 함수 → submission → URL 연결 시각화',
          '서버 연동: submission별 action URL / HTTP 메서드 / 데이터 매핑',
          'DataList: 그리드·데이터맵 컬럼 구조',
          '컴포넌트: 버튼·그리드 목록 및 속성',
        ],
      },
      {
        icon: '🔗', title: '엔드포인트 연결',
        items: [
          '서버 연동 탭에서 매핑된 엔드포인트 클릭 → SQL 분석 팝업으로 이동합니다.',
          '매핑 미완료(주황) 항목은 Controller가 분석되지 않은 URL입니다.',
        ],
      },
    ],
  },
  miplatform: {
    title:   'MiPlatform 화면 탭',
    summary: 'MiPlatform 화면(XML)을 시작점으로 메뉴 → 화면 → 이벤트 → 서비스 → SQL → 테이블까지 추적합니다.',
    sections: [
      {
        icon: '🧩', title: '해석 규칙',
        items: [
          'TypeDefinition.xml 의 Prefix 로 "CUS::CUS0010.xml", "SVC::cus/x.do" 를 실제 파일·URL 로 바꿉니다.',
          '#include "LIB::comLib.js" 의 공통 함수를 읽어 gfn_Transaction 같은 래퍼가 Transaction 을 어떻게 부르는지 자동으로 알아냅니다.',
          '메뉴 ID 는 공통 라이브러리의 if (menuId == "M0101") return "..." 형식과 *.sql 의 TB_MENU INSERT 문에서 찾습니다.',
          '"ds_list=ds_list:U" 처럼 :U 가 붙은 송신 Dataset 이 있으면 저장 트랜잭션으로 봅니다.',
        ],
      },
      {
        icon: '🔎', title: '화면별 추적',
        items: [
          '서비스 추적: 이벤트 → 함수 경로, Dataset 매핑, Controller(또는 JSP) → Service → DAO → SQL ID 트리',
          '필드 타입과 implements / @Service 이름으로 구현체를 찾아, 모듈을 건너는 호출(OrderServiceImpl → CustDao)도 따라갑니다.',
          '*.jsp 직접 호출은 JSP 스크립틀릿 안의 SQL 문자열을 찾습니다.',
          'SQL 을 누르면 전문을 볼 수 있습니다. 주황색 Dataset 이름은 서버 코드에서 보이지 않는 이름입니다.',
        ],
      },
      {
        icon: '🧭', title: '메뉴 기준 workflow',
        items: [
          '좌측에서 메뉴를 체크하거나, 메뉴 목록(메뉴 ID·메뉴명·화면 ID·화면 URL 중 아무 열)을 붙여 넣고 [목록 적용]을 누릅니다.',
          '지정한 메뉴 화면에서 시작해 Open / Dialog 로 이어지는 화면을 단계별로 따라갑니다. 지정하지 않은 메뉴 화면은 점선으로 표시하고 거기서 멈춥니다 (옵션으로 계속 따라가기 가능).',
          '데이터 연계(주황 점선): 한 화면이 등록·수정·삭제한 테이블을 다른 화면이 조회하는 관계입니다.',
          '흐름도 노드를 두 번 누르면 화면 상세로 이동하고, [Excel] 로 단계·이동·CRUD·데이터 연계를 내보냅니다.',
        ],
      },
      {
        icon: '📋', title: 'CRUD 매트릭스 · 화면 연계',
        items: [
          'DML 대상 테이블은 C/U/D, 서브쿼리·JOIN 테이블은 R 로 셉니다.',
          'Open(MDI) / Dialog(팝업) 연계와 전달 변수를 보여 줍니다. 정적으로 풀지 못한 URL 은 "해석 실패"에 모입니다.',
        ],
      },
    ],
  },
}

// ── 팝업 컴포넌트 ─────────────────────────────────────────────────────────────

interface Props {
  topic:   HelpTopic
  onClose: () => void
}

export default function HelpPopup({ topic, onClose }: Props) {
  const help = HELP[topic]

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return createPortal(
    <div
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-xl max-h-[85vh] flex flex-col bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden">

        {/* 헤더 */}
        <div className="flex items-center gap-3 px-5 py-4 bg-slate-800/80 border-b border-slate-700/50 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-sm font-bold text-blue-300">
            ?
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-white">{help.title}</p>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{help.summary}</p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 text-lg leading-none transition-colors shrink-0 ml-2"
            title="닫기 (Esc)"
          >
            ✕
          </button>
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {help.sections.map(sec => (
            <div key={sec.title}>
              <div className="flex items-center gap-2 mb-2.5">
                <span className="text-base">{sec.icon}</span>
                <p className="text-xs font-bold text-slate-200">{sec.title}</p>
              </div>
              <ul className="space-y-1.5 pl-1">
                {sec.items.map((item, i) => (
                  <li key={i} className="flex gap-2 text-xs text-slate-400 leading-relaxed">
                    <span className="text-slate-600 shrink-0 mt-0.5">•</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* 푸터 */}
        <div className="px-5 py-3 bg-slate-800/40 border-t border-slate-700/30 shrink-0">
          <p className="text-[10px] text-slate-600 text-center">Esc 또는 바깥 영역 클릭으로 닫기</p>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── 도움말 버튼 (공통 컴포넌트) ──────────────────────────────────────────────

export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title="사용법 도움말"
      className="w-6 h-6 rounded-full border border-slate-600 bg-slate-800 text-slate-400 hover:text-white hover:border-blue-500 hover:bg-blue-900/30 transition-colors text-xs font-bold flex items-center justify-center shrink-0"
    >
      ?
    </button>
  )
}
