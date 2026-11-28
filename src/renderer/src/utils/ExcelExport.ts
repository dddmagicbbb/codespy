import * as XLSX from 'xlsx'
import type { AnalysisResult } from '../App'
import { triggerText, type Workflow } from './mipWorkflow'

function autoWidth(ws: XLSX.WorkSheet, rows: string[][]): void {
  const colWidths: number[] = []
  for (const row of rows) {
    row.forEach((cell, i) => {
      const len = Math.min(String(cell ?? '').length + 2, 60)
      if (!colWidths[i] || colWidths[i] < len) colWidths[i] = len
    })
  }
  ws['!cols'] = colWidths.map(w => ({ wch: w }))
}

function addSheet(wb: XLSX.WorkBook, name: string, rows: string[][]): void {
  const ws = XLSX.utils.aoa_to_sheet(rows)
  autoWidth(ws, rows)
  XLSX.utils.book_append_sheet(wb, ws, name)
}

function getExcelFilename(sourceDir?: string): string {
  const folderName = (sourceDir ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop() ?? 'unknown'
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const key  = `codespy_dl_seq_${folderName}_${date}`
  const seq  = (parseInt(localStorage.getItem(key) ?? '0') + 1)
  localStorage.setItem(key, String(seq))
  return `CODESPY_분석결과_${folderName}_${date}_${String(seq).padStart(2, '0')}`
}

export function exportToExcel(result: AnalysisResult): void {
  const wb = XLSX.utils.book_new()
  const chain = result.chain
  const endpoints = chain.endpoints ?? []

  // ── 시트 1: 엔드포인트 목록 ───────────────────────────────────────────────
  const epHeader = ['URL', 'HTTP 메서드', 'Controller 클래스', 'Controller 메서드', 'JSP 참조수', '서비스 수', 'SQL 수', '관련 테이블', 'Controller 파일']
  const epRows: string[][] = [epHeader]
  for (const ep of endpoints) {
    const sqlCount = ep.services.reduce((a, s) => a + (s.sql_patterns?.length ?? 0), 0)
    epRows.push([
      ep.url ?? '',
      (ep.http_methods ?? []).join(', '),
      ep.controller_class ?? '',
      ep.controller_method ?? '',
      String(ep.jsp_refs?.length ?? 0),
      String(ep.services?.length ?? 0),
      String(sqlCount),
      (ep.tables ?? []).join(', '),
      ep.controller_file ?? '',
    ])
  }
  addSheet(wb, '엔드포인트', epRows)

  // ── 시트 2: SQL 목록 ──────────────────────────────────────────────────────
  const sqlHeader = ['엔드포인트 URL', '서비스', '메서드', 'DML 유형', 'SQL 패턴', 'JDBC 호출', '동적 여부', '관련 테이블', '파싱 상태', 'SQL 전문']
  const sqlRows: string[][] = [sqlHeader]
  for (const ep of endpoints) {
    for (const svc of ep.services ?? []) {
      for (const sql of svc.sql_patterns ?? []) {
        const s = sql as Record<string, unknown>
        sqlRows.push([
          ep.url ?? '',
          svc.bean_name ?? '',
          svc.method_name ?? '',
          (s.dml_type as string) ?? '',
          (s.pattern_type as string) ?? '',
          (s.jdbc_call as string) ?? '',
          (s.is_dynamic as boolean) ? 'Y' : 'N',
          ((s.tables as string[]) ?? []).join(', '),
          (s.parse_status as string) ?? '',
          ((s.raw_sql as string) ?? '').replace(/\s+/g, ' ').slice(0, 500),
        ])
      }
    }
  }
  addSheet(wb, 'SQL 목록', sqlRows)

  // ── 시트 3: 테이블 역추적 ─────────────────────────────────────────────────
  const tableMap: Record<string, string[]> = {}
  for (const ep of endpoints) {
    for (const t of ep.tables ?? []) {
      if (!tableMap[t]) tableMap[t] = []
      tableMap[t].push(ep.url ?? '')
    }
  }
  const tableHeader = ['테이블명', '사용 엔드포인트 수', '사용 엔드포인트 URL 목록']
  const tableRows: string[][] = [tableHeader]
  for (const [table, urls] of Object.entries(tableMap).sort(([a], [b]) => a.localeCompare(b))) {
    tableRows.push([table, String(urls.length), urls.join('\n')])
  }
  addSheet(wb, '테이블 역추적', tableRows)

  // ── 시트 4: 미매핑 / 파싱 실패 ───────────────────────────────────────────
  const unmatchHeader = ['구분', 'URL', 'HTTP 메서드', '출처 유형', '파일', '라인']
  const unmatchRows: string[][] = [unmatchHeader]
  for (const u of chain.unmatched_jsp_urls ?? []) {
    const um = u as Record<string, string | number>
    unmatchRows.push([
      'JSP-미매핑',
      String(um.url ?? ''),
      String(um.http_method ?? ''),
      String(um.source_type ?? ''),
      String(um.file ?? ''),
      String(um.line_no ?? ''),
    ])
  }
  for (const c of chain.unmatched_controllers ?? []) {
    const um = c as Record<string, string>
    unmatchRows.push([
      'Controller-미참조',
      String(um.url ?? ''),
      '',
      '',
      String(um.file ?? ''),
      '',
    ])
  }
  addSheet(wb, '미매핑 목록', unmatchRows)

  // ── 시트 5: 파일 연결 맵 (플로우 체인 전체) ──────────────────────────────
  // 소스파일 → URL → Controller → Service → SQL → 테이블을 한 행에 펼침
  const chainHeader = [
    '소스 파일', '소스 유형', '소스 라인',
    'URL', 'HTTP 메서드',
    'Controller 파일', 'Controller 클래스', 'Controller 메서드',
    'Service Bean', 'Service 메서드',
    'MyBatis 파일', 'SQL ID', 'DML 유형', 'SQL 요약',
    '관련 테이블',
  ]
  const chainRows: string[][] = [chainHeader]

  for (const ep of endpoints) {
    const refs = (ep.jsp_refs ?? []) as { source_type: string; file: string; line_no: number }[]
    const httpMethods = (ep.http_methods ?? []).join(', ')

    // service × sql 조합 목록 생성
    type SqlEntry = { svcBean: string; svcMethod: string; mybatisFile: string; sqlId: string; dml: string; sqlSummary: string; tables: string }
    const sqlEntries: SqlEntry[] = []
    for (const svc of ep.services ?? []) {
      if ((svc.sql_patterns ?? []).length === 0) {
        sqlEntries.push({
          svcBean: svc.bean_name ?? '',
          svcMethod: svc.method_name ?? '',
          mybatisFile: '', sqlId: '', dml: '', sqlSummary: '', tables: '',
        })
      } else {
        for (const sql of svc.sql_patterns) {
          const s = sql as Record<string, unknown>
          const rawSql = ((s.raw_sql as string) ?? '').replace(/\s+/g, ' ').trim()
          const srcFile = (s.source_file as string) ?? ''
          sqlEntries.push({
            svcBean: svc.bean_name ?? '',
            svcMethod: svc.method_name ?? '',
            mybatisFile: srcFile.replace(/\\/g, '/').split('/').pop() ?? srcFile,
            sqlId: (s.sql_id as string) ?? '',
            dml: (s.dml_type as string) ?? rawSql.split(' ')[0] ?? '',
            sqlSummary: rawSql.slice(0, 200),
            tables: ((s.tables as string[]) ?? []).join(', '),
          })
        }
      }
    }

    // sql 항목이 없으면 Controller 행만
    if (sqlEntries.length === 0) {
      const srcRows = refs.length > 0 ? refs : [null]
      for (const ref of srcRows) {
        chainRows.push([
          ref ? ref.file : '',
          ref ? ref.source_type : '',
          ref ? String(ref.line_no) : '',
          ep.url ?? '',
          httpMethods,
          ep.controller_file ?? '',
          ep.controller_class ?? '',
          ep.controller_method ?? '',
          '', '', '', '', '', '', '',
        ])
      }
      continue
    }

    // 소스파일 × sql 항목 조합
    const srcList = refs.length > 0 ? refs : [null]
    for (const ref of srcList) {
      for (const se of sqlEntries) {
        chainRows.push([
          ref ? ref.file : '',
          ref ? ref.source_type : '',
          ref ? String(ref.line_no) : '',
          ep.url ?? '',
          httpMethods,
          ep.controller_file ?? '',
          ep.controller_class ?? '',
          ep.controller_method ?? '',
          se.svcBean,
          se.svcMethod,
          se.mybatisFile,
          se.sqlId,
          se.dml,
          se.sqlSummary,
          se.tables,
        ])
      }
    }
  }
  addSheet(wb, '파일 연결 맵', chainRows)

  // ── 시트 6: WebSquare 화면 정의 (screens이 있을 때만) ─────────────────────
  const screens = result.websquare_screens ?? []
  if (screens.length > 0) {
    // 6a: WebSquare 화면 개요 + 버튼 연결
    const wsHeader = [
      '화면 파일', '화면 유형', '파일 경로',
      'Submission ID', '호출 URL', 'HTTP 메서드', '송신 데이터', '수신 데이터',
      '매핑 Controller 클래스', '매핑 Controller 메서드', '매핑 Controller 파일',
    ]
    const wsRows: string[][] = [wsHeader]

    // endpoint URL → ep 매핑
    const epMap: Record<string, typeof endpoints[number]> = {}
    for (const ep of endpoints) epMap[ep.url] = ep

    for (const sc of screens) {
      if (sc.submissions.length === 0) {
        wsRows.push([
          sc.file_name, sc.screen_type, sc.file_path,
          '', '', '', '', '', '', '', '',
        ])
        continue
      }
      for (const sub of sc.submissions) {
        const ep = epMap[sub.action_url]
        wsRows.push([
          sc.file_name,
          sc.screen_type,
          sc.file_path,
          sub.sub_id,
          sub.action_url,
          sub.method,
          sub.ref_data,
          sub.target_data,
          ep?.controller_class ?? '',
          ep?.controller_method ?? '',
          ep?.controller_file ?? '',
        ])
      }
    }
    addSheet(wb, 'WebSquare 화면 연결', wsRows)

    // 6b: WebSquare DataList 컬럼 정의
    const dlHeader = ['화면 파일', '화면 유형', 'DataList ID', '컬럼 순번', '컬럼 ID', '컬럼명(한글)', '데이터 타입']
    const dlRows: string[][] = [dlHeader]
    for (const sc of screens) {
      for (const dl of sc.data_lists) {
        if (dl.columns.length === 0) {
          dlRows.push([sc.file_name, sc.screen_type, dl.id, '', '', '', ''])
          continue
        }
        dl.columns.forEach((col, idx) => {
          dlRows.push([
            sc.file_name,
            sc.screen_type,
            dl.id,
            String(idx + 1),
            col.id,
            col.name ?? '',
            col.data_type ?? '',
          ])
        })
      }
    }
    if (dlRows.length > 1) addSheet(wb, 'WebSquare 컬럼 정의', dlRows)
  }

  // ── 시트 7: MiPlatform 화면 기준 추적 ─────────────────────────────────────
  const mip = result.miplatform
  if (mip && mip.screens.length > 0) {
    const trHeader = ['화면 ID', '화면명', '메뉴 ID', '이벤트 → 함수', 'svcId', 'URL', '구분', '서버 진입점', 'SQL ID', '호출 경로', '테이블(CRUD)']
    const trRows: string[][] = [trHeader]
    for (const sc of mip.screens) {
      for (const tx of sc.transactions) {
        const trig = tx.triggers.length > 0
          ? tx.triggers.map(t => `${t.comp_id}.${t.event} → ${t.path.join(' → ')}`).join('\n')
          : `${tx.fn_name} (이벤트 없음)`
        const sqls = tx.server.sqls ?? []
        const base = [sc.screen_id, sc.title, sc.menu_id, trig, tx.svc_id, tx.url, tx.is_save ? '저장' : '조회',
          tx.server.kind === 'UNRESOLVED' ? `(추적 실패: ${tx.server.reason ?? ''})` : (tx.server.entry ?? '')]
        if (sqls.length === 0) {
          trRows.push([...base, '', '', ''])
          continue
        }
        for (const q of sqls) {
          trRows.push([...base, q.sql_id, q.path.join(' > '),
            Object.entries(q.table_ops).map(([t, o]) => `${t}(${o})`).join(', ')])
        }
      }
    }
    addSheet(wb, 'MiP 화면 추적', trRows)

    const mx = mip.crud_matrix
    const mxRows: string[][] = [['화면 ID', '화면명', ...mx.tables]]
    for (const r of mx.rows) mxRows.push([r.screen_id, r.title, ...mx.tables.map(t => r.cells[t] ?? '')])
    addSheet(wb, 'MiP CRUD 매트릭스', mxRows)

    const lkRows: string[][] = [['From', '이벤트 → 함수', '방식', '메뉴 ID', 'To', '전달 변수']]
    for (const l of mip.links) {
      lkRows.push([
        l.from_screen,
        `${l.trigger ? `${l.trigger.comp_id}.${l.trigger.event} → ` : ''}${l.path.join(' → ')}`,
        `${l.via.length > 0 ? `${l.via.join(' → ')} → ` : ''}${l.method}`,
        l.menu_id,
        l.target_screen || l.target_url,
        l.args.join(', '),
      ])
    }
    addSheet(wb, 'MiP 화면 연계', lkRows)

    const mnRows: string[][] = [['메뉴 ID', '메뉴명', '화면 URL', '실제 파일']]
    for (const m of mip.menus) mnRows.push([m.menu_id, m.menu_name, m.screen_url, m.file])
    addSheet(wb, 'MiP 메뉴', mnRows)
  }

  // ── 다운로드 ──────────────────────────────────────────────────────────────
  XLSX.writeFile(wb, `${getExcelFilename(result.source_dir)}.xlsx`)
}

// ── MiPlatform 메뉴 기준 workflow 내보내기 ────────────────────────────────────
export function exportWorkflowToExcel(wf: Workflow, sourceDir?: string): void {
  const wb = XLSX.utils.book_new()
  const roleLabel: Record<string, string> = { start: '지정 메뉴', linked: '연계 화면', outside: '지정 외 메뉴' }

  const stepRows: string[][] = [['시작 메뉴', '메뉴명', '단계', '화면 ID', '화면명', '구분', '이전 화면', '이벤트 → 함수', '방식', '전달 변수', 'svcId', '조회/저장', '서버 진입점', '테이블(CRUD)']]
  for (const chain of wf.chains) {
    for (const st of chain.steps) {
      const base = [
        chain.pick.menu_id, chain.pick.menu_name, String(st.depth + 1),
        st.screen.screen_id, st.screen.title, roleLabel[st.role],
        st.via?.from ?? '', st.via ? triggerText(st.via.link) : '', st.via?.link.method ?? '',
        st.via?.link.args.join(', ') ?? '',
      ]
      if (st.screen.transactions.length === 0) {
        stepRows.push([...base, '', '', '', ''])
        continue
      }
      for (const t of st.screen.transactions) {
        stepRows.push([...base, t.svc_id, t.is_save ? '저장' : '조회', t.server.entry ?? t.url,
          Object.entries(t.crud).map(([tb, o]) => `${tb}(${o})`).join(', ')])
      }
    }
  }
  addSheet(wb, 'workflow 단계', stepRows)

  const navRows: string[][] = [['From', '이벤트 → 함수', '방식', '메뉴 ID', 'To', '전달 변수']]
  for (const e of wf.navEdges) {
    navRows.push([e.from, triggerText(e.link), e.link.method, e.link.menu_id, e.to, e.link.args.join(', ')])
  }
  addSheet(wb, '화면 이동', navRows)

  const ids = wf.nodes.map(n => n.screen.screen_id)
  const crudRows: string[][] = [['테이블', ...ids]]
  for (const t of wf.tables) crudRows.push([t.table, ...ids.map(id => t.ops[id] ?? '')])
  addSheet(wb, '화면×테이블 CRUD', crudRows)

  const dataRows: string[][] = [['쓰는 화면', '테이블', '작업', '영향 받는 화면(조회)']]
  for (const d of wf.dataEdges) dataRows.push([d.from, d.table, d.write, d.to])
  addSheet(wb, '데이터 연계', dataRows)

  XLSX.writeFile(wb, `${getExcelFilename(sourceDir)}_workflow.xlsx`)
}
