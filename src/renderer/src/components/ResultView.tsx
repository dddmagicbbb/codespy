import { useState, useMemo, useCallback } from 'react'
import type { AnalysisResult, Endpoint, AppSettings } from '../App'
import FlowView, { EndpointFlowCanvas } from './FlowView'
import AiPanel from './AiPanel'
import SpecPanel from './SpecPanel'
import ImpactView from './ImpactView'
import LineageView from './LineageView'
import ModernizationPanel from './ModernizationPanel'
import WebSquareView from './WebSquareView'
import MiPlatformView from './MiPlatformView'
import SqlPopup from './SqlPopup'
import EndpointPopup from './EndpointPopup'
import { exportToExcel } from '../utils/ExcelExport'
import HelpPopup, { HelpButton, type HelpTopic } from './HelpPopup'

// ── 아이콘 ────────────────────────────────────────────────────────────────────
const Icon = {
  search:   '🔍', endpoint: '⚡', table: '🗄️', sql: '📄',
  warn:     '⚠️', ok: '✓',       chain: '🔗', unmatched: '🔶',
  collapse: '▾',  expand: '▸',   db: '💾',    tag: '🏷️',
  flow:     '⚡', ai: '🤖',      excel: '📊',
}

interface Props {
  result: AnalysisResult
  settings: AppSettings
  onBack: () => void
}

type MainTab = 'endpoints' | 'tables' | 'unmatched' | 'flow' | 'impact' | 'lineage' | 'modernize' | 'websquare' | 'miplatform'

// ── SQL DML 배지 색상 ─────────────────────────────────────────────────────────
function dmlColor(sql: string): string {
  const s = sql.trim().toUpperCase()
  if (s.startsWith('SELECT'))  return 'bg-blue-900/60 text-blue-300 border-blue-700/50'
  if (s.startsWith('INSERT'))  return 'bg-emerald-900/60 text-emerald-300 border-emerald-700/50'
  if (s.startsWith('UPDATE'))  return 'bg-amber-900/60 text-amber-300 border-amber-700/50'
  if (s.startsWith('DELETE'))  return 'bg-red-900/60 text-red-300 border-red-700/50'
  return 'bg-slate-800 text-slate-400 border-slate-700'
}

function dmlLabel(sql: string): string {
  return sql.trim().split(/\s+/)[0]?.toUpperCase() ?? 'SQL'
}

// ── HTTP 배지 ─────────────────────────────────────────────────────────────────
function httpColor(methods: string[]): string {
  if (methods.includes('GET'))    return 'bg-sky-900/60 text-sky-300'
  if (methods.includes('POST'))   return 'bg-violet-900/60 text-violet-300'
  if (methods.includes('PUT'))    return 'bg-amber-900/60 text-amber-300'
  if (methods.includes('DELETE')) return 'bg-red-900/60 text-red-300'
  return 'bg-slate-800 text-slate-400'
}

// ── SQL 카드 (AI 분석 버튼 포함) ──────────────────────────────────────────────
function SqlCard({
  sql, idx, context, settings
}: {
  sql: Record<string, unknown>
  idx: number
  context: string
  settings: AppSettings
}) {
  const [open, setOpen]         = useState(false)
  const [aiOpen, setAiOpen]     = useState(false)
  const [popupOpen, setPopupOpen] = useState(false)
  const raw       = (sql.raw_sql as string) ?? ''
  const tables    = (sql.tables as string[]) ?? []
  const isDynamic = sql.is_dynamic as boolean
  const sqlId     = (sql.sql_id as string) ?? ''
  const dmlType   = (sql.dml_type as string) ?? dmlLabel(raw)

  return (
    <>
      <div className="rounded-lg border border-slate-700/50 bg-slate-900/60 overflow-hidden">
        <button
          id={`sql-card-${idx}`}
          onClick={() => setOpen(o => !o)}
          className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-800/40 transition-colors"
        >
          <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${dmlColor(raw)}`}>
            {dmlLabel(raw)}
          </span>
          {isDynamic && (
            <span className="text-[10px] bg-amber-900/40 text-amber-400 border border-amber-700/40 px-1.5 py-0.5 rounded shrink-0">
              동적
            </span>
          )}
          <span className="text-xs font-mono text-slate-300 truncate flex-1">
            {raw.slice(0, 80)}{raw.length > 80 ? '...' : ''}
          </span>
          {/* 팝업 버튼 */}
          <button
            id={`btn-popup-${idx}`}
            onClick={e => { e.stopPropagation(); setPopupOpen(true) }}
            title="쿼리 전체 보기"
            className="text-[10px] px-2 py-0.5 bg-slate-700/60 text-slate-300 border border-slate-600/40 rounded hover:bg-slate-600/60 transition-colors shrink-0"
          >
            🔍
          </button>
          <button
            id={`btn-ai-${idx}`}
            onClick={e => { e.stopPropagation(); setAiOpen(true) }}
            title="AI 분석"
            className="text-[10px] px-2 py-0.5 bg-violet-900/40 text-violet-400 border border-violet-700/40 rounded hover:bg-violet-800/50 transition-colors shrink-0"
          >
            AI
          </button>
          <span className="text-slate-600 text-xs shrink-0">{open ? '▾' : '▸'}</span>
        </button>

        {open && (
          <div className="border-t border-slate-700/50 px-3 pb-3 pt-2 space-y-2">
            <pre className="text-[11px] bg-slate-950 rounded-lg p-3 overflow-x-auto text-emerald-300 leading-5 whitespace-pre-wrap select-text cursor-text">
              {raw || '(SQL 없음)'}
            </pre>
            {tables.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tables.map(t => (
                  <span key={t}
                    className="text-[10px] px-2 py-0.5 bg-indigo-900/40 text-indigo-300 border border-indigo-700/40 rounded font-mono select-text cursor-text">
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between">
              <div className="text-[10px] text-slate-500">
                패턴: {(sql.pattern_type as string) ?? '-'} &nbsp;|&nbsp;
                상태: {(sql.parse_status as string) ?? '-'} &nbsp;|&nbsp;
                호출: {(sql.jdbc_call as string) ?? '-'}
              </div>
              <button
                onClick={() => setPopupOpen(true)}
                className="text-[10px] px-2 py-0.5 bg-slate-700/60 text-slate-400 border border-slate-600/40 rounded hover:bg-slate-600/60 transition-colors"
              >
                🔍 전체 보기
              </button>
            </div>
          </div>
        )}
      </div>

      {popupOpen && (
        <SqlPopup
          sqlId={sqlId}
          dmlType={dmlType}
          rawSql={raw}
          tables={tables}
          sourceFile={(sql.source_file as string) ?? ''}
          isDynamic={isDynamic}
          patternType={(sql.pattern_type as string) ?? undefined}
          onClose={() => setPopupOpen(false)}
        />
      )}

      {aiOpen && (
        <AiPanel
          sql={raw}
          context={context}
          ollamaUrl={settings.ollamaUrl}
          ollamaModel={settings.ollamaModel}
          onClose={() => setAiOpen(false)}
        />
      )}
    </>
  )
}

// ── 엔드포인트 트리 아이템 ────────────────────────────────────────────────────
function EndpointItem({
  ep, selected, onClick
}: { ep: Endpoint; selected: boolean; onClick: () => void }) {
  const sqlCount = ep.services.reduce((a, s) => a + s.sql_patterns.length, 0)
  return (
    <button
      id={`ep-item-${ep.url.replace(/\W/g, '_')}`}
      onClick={onClick}
      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-all group ${
        selected
          ? 'bg-blue-900/40 border-blue-600/50 text-white'
          : 'border-transparent hover:bg-slate-800/60 hover:border-slate-700/50 text-slate-300'
      }`}
    >
      <div className="flex items-start gap-2">
        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 mt-0.5 ${httpColor(ep.http_methods)}`}>
          {ep.http_methods[0] ?? '?'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-mono truncate leading-tight">{ep.url}</p>
          <p className="text-[10px] text-slate-500 truncate mt-0.5">{ep.controller_class}</p>
        </div>
        <span className="text-[10px] text-slate-600 shrink-0 mt-0.5">{sqlCount ? `${sqlCount} SQL` : ''}</span>
      </div>
    </button>
  )
}

// ── 패널 리사이즈 훅 ─────────────────────────────────────────────────────────
function useResizePanel(defaultW: number, min = 160, max = 560) {
  const [width, setWidth] = useState(defaultW)
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    const onMove = (ev: MouseEvent) => {
      setWidth(Math.max(min, Math.min(max, startW + ev.clientX - startX)))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [width, min, max])
  return { panelWidth: width, dividerProps: { onMouseDown } }
}

// ── 리사이즈 구분선 ────────────────────────────────────────────────────────────
function Divider({ onMouseDown }: { onMouseDown: (e: React.MouseEvent) => void }) {
  return (
    <div
      onMouseDown={onMouseDown}
      className="w-1.5 shrink-0 cursor-col-resize group flex items-center justify-center hover:bg-blue-500/15 transition-colors"
      style={{ borderRight: '1px solid rgba(100,116,139,0.3)' }}
    >
      <div className="w-0.5 h-8 rounded-full bg-slate-700 group-hover:bg-blue-500/60 transition-colors" />
    </div>
  )
}

// ── 엔드포인트 상세 패널 ───────────────────────────────────────────────────────
type DetailTab = 'detail' | 'flow' | 'spec'

function EndpointDetail({ ep, settings }: { ep: Endpoint; settings: AppSettings }) {
  const [detailTab, setDetailTab] = useState<DetailTab>('detail')
  const allTables = ep.tables ?? []
  const context = `${ep.controller_class}.${ep.controller_method}() / ${ep.url}`

  return (
    <div className="flex flex-col h-full">
      {/* 서브탭 */}
      <div className="flex gap-1 px-4 pt-3 pb-0 border-b border-slate-700/50 shrink-0">
        <SubTab active={detailTab === 'detail'} onClick={() => setDetailTab('detail')}>
          분석 결과
        </SubTab>
        <SubTab active={detailTab === 'flow'} onClick={() => setDetailTab('flow')}>
          ⚡ 플로우 차트
        </SubTab>
        <SubTab active={detailTab === 'spec'} onClick={() => setDetailTab('spec')}>
          🤖 프로그램 사양서
        </SubTab>
      </div>

      {detailTab === 'flow' && (
        <div className="flex-1 min-h-0">
          <EndpointFlowCanvas
            key={`${ep.controller_class}::${ep.controller_method}`}
            ep={ep}
          />
        </div>
      )}

      {detailTab === 'spec' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <SpecPanel ep={ep} settings={settings} />
        </div>
      )}

      {detailTab === 'detail' && (
    <div className="flex flex-col gap-4 p-5 overflow-y-auto flex-1 min-h-0">
      {/* URL 헤더 */}
      <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
        <div className="flex items-center gap-2 flex-wrap mb-2">
          {ep.http_methods.map(m => (
            <span key={m} className={`text-xs px-2 py-0.5 rounded font-bold ${httpColor([m])}`}>{m}</span>
          ))}
          <span className="text-sm font-mono text-white font-semibold">{ep.url}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-400 mt-2">
          <div><span className="text-slate-600">Controller</span>&nbsp;{ep.controller_class}.{ep.controller_method}()</div>
          <div><span className="text-slate-600">JSP refs</span>&nbsp;{ep.jsp_refs?.length ?? 0}개</div>
          <div className="col-span-2 truncate"><span className="text-slate-600">파일</span>&nbsp;
            <span className="font-mono text-slate-400 text-[11px] select-text cursor-text">{ep.controller_file}</span>
          </div>
        </div>
      </div>

      {/* 관련 DB 테이블 */}
      {allTables.length > 0 && (
        <div>
          <p className="text-xs text-slate-500 font-medium mb-2">{Icon.db} 관련 테이블 ({allTables.length})</p>
          <div className="flex flex-wrap gap-1.5">
            {allTables.map(t => (
              <span key={t}
                className="text-xs px-2 py-1 bg-indigo-900/30 text-indigo-300 border border-indigo-700/40 rounded-lg font-mono select-text cursor-text">
                {t}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 서비스 → SQL 목록 */}
      {ep.services.length > 0 ? (
        <div className="space-y-4">
          {ep.services.map((svc, si) => (
            <div key={si}>
              <p className="text-xs text-slate-500 font-medium mb-1.5">
                {Icon.chain} {svc.bean_name}.{svc.method_name}()
                <span className="ml-2 text-slate-600">({svc.sql_patterns.length} SQL)</span>
              </p>
              <div className="space-y-2">
                {svc.sql_patterns.length > 0
                  ? svc.sql_patterns.map((sql, qi) => (
                      <SqlCard
                        key={qi}
                        sql={sql as Record<string,unknown>}
                        idx={si * 100 + qi}
                        context={context}
                        settings={settings}
                      />
                    ))
                  : <p className="text-xs text-slate-600 pl-2">SQL 없음</p>
                }
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center flex-1 text-slate-600 gap-2 py-8">
          <span className="text-2xl">🔍</span>
          <p className="text-sm">연결된 서비스 SQL이 없습니다.</p>
        </div>
      )}

      {/* JSP 참조 목록 */}
      {ep.jsp_refs && ep.jsp_refs.length > 0 && (
        <div>
          <p className="text-xs text-slate-500 font-medium mb-2">{Icon.tag} JSP 참조</p>
          <div className="space-y-1">
            {ep.jsp_refs.map((ref, ri) => (
              <div key={ri} className="flex items-center gap-2 text-xs text-slate-500 bg-slate-800/40 rounded px-2 py-1">
                <span className="text-[10px] bg-slate-700 px-1.5 py-0.5 rounded text-slate-400">
                  {(ref as {source_type:string}).source_type}
                </span>
                <span className="font-mono text-slate-400 truncate select-text cursor-text">
                  {(ref as {file:string}).file}
                </span>
                <span className="ml-auto text-slate-600 shrink-0">L{(ref as {line_no:number}).line_no}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
      )}
    </div>
  )
}

// ── 서브탭 버튼 ───────────────────────────────────────────────────────────────
function SubTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
        active
          ? 'border-blue-500 text-white'
          : 'border-transparent text-slate-500 hover:text-slate-300'
      }`}
    >
      {children}
    </button>
  )
}

// ── 테이블 뷰 ─────────────────────────────────────────────────────────────────
function TableView({ result, settings }: { result: AnalysisResult; settings: AppSettings }) {
  const [selected, setSelected]   = useState<string | null>(null)
  const [search, setSearch]       = useState('')
  const [popupEp, setPopupEp]     = useState<Endpoint | null>(null)
  const { panelWidth: tblListW, dividerProps: tblDivider } = useResizePanel(224)

  const tableMap = useMemo(() => {
    const map: Record<string, Endpoint[]> = {}
    for (const ep of result.chain.endpoints) {
      for (const t of ep.tables ?? []) {
        if (!map[t]) map[t] = []
        map[t].push(ep)
      }
    }
    return map
  }, [result])

  const tables = useMemo(() =>
    Object.keys(tableMap).filter(t => t.toLowerCase().includes(search.toLowerCase())).sort(),
    [tableMap, search]
  )

  const selEps = selected ? tableMap[selected] ?? [] : []

  return (
    <div className="flex h-full">
      <div className="shrink-0 border-r border-slate-700/50 flex flex-col" style={{ width: tblListW }}>
        <div className="p-3 border-b border-slate-700/50">
          <div className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2 py-1.5">
            <span className="text-slate-500 text-xs">{Icon.search}</span>
            <input
              id="table-search"
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="테이블 검색..."
              className="flex-1 bg-transparent text-xs text-slate-300 placeholder-slate-600 outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {tables.map(t => (
            <button
              key={t}
              id={`table-item-${t}`}
              onClick={() => setSelected(t)}
              className={`w-full text-left px-2 py-1.5 rounded text-xs font-mono transition-colors ${
                selected === t
                  ? 'bg-indigo-900/50 text-indigo-200 border border-indigo-600/40'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t}
            </button>
          ))}
          {tables.length === 0 && (
            <p className="text-xs text-slate-600 p-2">테이블 없음</p>
          )}
        </div>
      </div>

      <Divider onMouseDown={tblDivider.onMouseDown} />

      <div className="flex-1 overflow-y-auto p-4">
        {selected ? (
          <>
            <p className="text-sm font-semibold text-white mb-1 font-mono">{selected}</p>
            <p className="text-xs text-slate-500 mb-4">{selEps.length}개 엔드포인트에서 사용 — 클릭하면 상세 정보</p>
            <div className="space-y-2">
              {selEps.map((ep, i) => (
                <button
                  key={i}
                  onClick={() => setPopupEp(ep)}
                  className="w-full text-left bg-slate-800/50 rounded-lg border border-slate-700/50 px-3 py-2.5 hover:bg-slate-700/50 hover:border-slate-600/50 transition-all group"
                >
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${httpColor(ep.http_methods)}`}>
                      {ep.http_methods[0]}
                    </span>
                    <span className="text-xs font-mono text-slate-200 flex-1 text-left truncate">{ep.url}</span>
                    <span className="text-[10px] text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      상세보기 →
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 ml-[42px] text-left">
                    {ep.controller_class}.{ep.controller_method}()
                  </p>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2">
            <span className="text-3xl">{Icon.db}</span>
            <p className="text-sm">좌측에서 테이블을 선택하세요</p>
          </div>
        )}
      </div>

      {popupEp && (
        <EndpointPopup ep={popupEp} settings={settings} onClose={() => setPopupEp(null)} />
      )}
    </div>
  )
}

// ── 미파싱 뷰 ─────────────────────────────────────────────────────────────────
function UnmatchedView({ result }: { result: AnalysisResult }) {
  const unmatchedJsp  = result.chain.unmatched_jsp_urls  ?? []
  const unmatchedCtrl = result.chain.unmatched_controllers ?? []

  return (
    <div className="p-5 space-y-6 overflow-y-auto h-full">
      <div>
        <p className="text-sm font-semibold text-amber-400 mb-3">
          {Icon.warn} Controller 미매핑 JSP URL ({unmatchedJsp.length}건)
        </p>
        {unmatchedJsp.length > 0 ? (
          <div className="space-y-1.5">
            {unmatchedJsp.map((u, i) => {
              const um = u as {url:string; source_type:string; http_method:string; file:string; line_no:number}
              return (
                <div key={i} className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${httpColor([um.http_method])}`}>
                      {um.http_method}
                    </span>
                    <span className="text-xs font-mono text-slate-200 select-text cursor-text">{um.url}</span>
                    <span className="text-[10px] text-slate-600 ml-auto shrink-0">{um.source_type}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 truncate select-text cursor-text">{um.file}:{um.line_no}</p>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-600 pl-2">없음</p>
        )}
      </div>

      <div>
        <p className="text-sm font-semibold text-slate-400 mb-3">
          {Icon.unmatched} JSP 미참조 Controller ({unmatchedCtrl.length}건)
        </p>
        {unmatchedCtrl.length > 0 ? (
          <div className="space-y-1.5">
            {unmatchedCtrl.map((c, i) => {
              const um = c as {url:string; class:string; method:string; file:string}
              return (
                <div key={i} className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-slate-200 select-text cursor-text">{um.url}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 select-text cursor-text">{um.class}.{um.method}()</p>
                  <p className="text-[10px] text-slate-600 truncate select-text cursor-text">{um.file}</p>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-600 pl-2">없음</p>
        )}
      </div>
    </div>
  )
}

// ── 메인 ResultView ───────────────────────────────────────────────────────────
export default function ResultView({ result, settings, onBack }: Props) {
  const [tab, setTab]         = useState<MainTab>('endpoints')
  const [search, setSearch]   = useState('')
  const [selectedEp, setSelectedEp] = useState<Endpoint | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const { panelWidth: epListW, dividerProps: epDivider } = useResizePanel(288)

  const summary = result.chain.summary ?? {}
  const endpoints = result.chain.endpoints ?? []

  const filteredEps = useMemo(() => {
    const q = search.toLowerCase().trim()
    if (!q) return endpoints
    return endpoints.filter(ep =>
      ep.url?.toLowerCase().includes(q) ||
      ep.controller_class?.toLowerCase().includes(q) ||
      ep.controller_method?.toLowerCase().includes(q) ||
      ep.tables?.some(t => t.toLowerCase().includes(q)) ||
      ep.services?.some(s =>
        s.sql_patterns?.some(sq =>
          ((sq as Record<string,unknown>).raw_sql as string)?.toLowerCase().includes(q)
        )
      )
    )
  }, [endpoints, search])

  const statCards = [
    { label: '엔드포인트', value: summary.total_endpoints ?? endpoints.length, color: 'text-blue-400' },
    { label: 'SQL 포함',   value: summary.endpoints_with_sql ?? '-',           color: 'text-emerald-400' },
    { label: 'DB 테이블',  value: summary.unique_tables ?? '-',                color: 'text-indigo-400' },
    { label: '미매핑 URL', value: summary.unmatched_jsp_urls ?? (result.chain.unmatched_jsp_urls?.length ?? 0), color: 'text-amber-400' },
  ]

  const handleExport = () => {
    try {
      exportToExcel(result)
    } catch (e) {
      console.error('Excel 내보내기 실패:', e)
    }
  }

  return (
    <div className="flex flex-col h-full bg-slate-900">

      {/* ── 소스 폴더 정보 바 ── */}
      {result.source_dir && (
        <div className="flex items-center gap-2 px-5 py-1.5 bg-slate-950/60 border-b border-slate-700/30 shrink-0">
          <span className="text-[10px] text-slate-600">분석 경로</span>
          <span className="text-[10px] text-slate-400 font-mono truncate" title={result.source_dir}>
            {result.source_dir}
          </span>
        </div>
      )}

      {/* ── 서브 헤더 ── */}
      <div className="flex items-center gap-3 px-5 py-3 bg-slate-800/70 border-b border-slate-700/50 shrink-0">
        {/* 탭 */}
        <div className="flex gap-1 flex-wrap">
          {([
            { key: 'endpoints',  label: `엔드포인트 (${endpoints.length})` },
            { key: 'tables',     label: '테이블 역추적' },
            { key: 'impact',     label: '⚡ 영향도 분석' },
            ...(result.miplatform?.screens?.length
              ? [{ key: 'miplatform', label: `🧩 MiPlatform (${result.miplatform.screens.length})` }]
              : []),
            { key: 'websquare',  label: `🖥️ WebSquare (${result.websquare_screens?.length ?? 0})` },
            { key: 'lineage',    label: '📊 데이터 계보' },
            { key: 'modernize',  label: '🤖 현대화 가이드' },
            { key: 'flow',       label: '플로우 차트' },
            { key: 'unmatched',  label: '미매핑' },
          ] as { key: MainTab; label: string }[]).map(t => (
            <button
              key={t.key}
              id={`tab-${t.key}`}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-colors ${
                tab === t.key
                  ? 'bg-slate-700 text-white border border-slate-600'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 요약 수치 */}
        <div className="flex gap-4 ml-auto">
          {statCards.map(s => (
            <div key={s.label} className="text-center">
              <p className={`text-base font-bold leading-none ${s.color}`}>{s.value}</p>
              <p className="text-[10px] text-slate-600 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Excel Export 버튼 */}
        <button
          id="btn-excel-export"
          onClick={handleExport}
          title="Excel 내보내기"
          className="ml-2 px-3 py-1.5 text-xs bg-emerald-900/40 hover:bg-emerald-800/50 text-emerald-400 border border-emerald-700/40 rounded-lg transition-colors shrink-0"
        >
          📊 Excel
        </button>

        <HelpButton onClick={() => setHelpOpen(true)} />

        <button
          id="btn-back-to-settings-result"
          onClick={onBack}
          className="ml-1 px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition-colors shrink-0"
        >
          ← 재분석
        </button>
      </div>

      {helpOpen && (
        <HelpPopup
          topic={tab as HelpTopic}
          onClose={() => setHelpOpen(false)}
        />
      )}

      {/* ── 탭 컨텐츠 ── */}
      <div className="flex-1 min-h-0 overflow-hidden">

        {/* ─ 엔드포인트 탭 ─ */}
        {tab === 'endpoints' && (
          <div className="flex h-full">
            {/* 좌측 목록 — 너비 조절 가능 */}
            <div className="shrink-0 flex flex-col overflow-hidden" style={{ width: epListW }}>
              <div className="p-3 border-b border-slate-700/50">
                <div className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2.5 py-1.5 border border-slate-700/40">
                  <span className="text-slate-500 text-xs">{Icon.search}</span>
                  <input
                    id="endpoint-search"
                    type="text"
                    value={search}
                    onChange={e => { setSearch(e.target.value); setSelectedEp(null) }}
                    placeholder="URL · 테이블 · SQL 검색..."
                    className="flex-1 bg-transparent text-xs text-slate-300 placeholder-slate-600 outline-none min-w-0"
                  />
                  {search && (
                    <button onClick={() => setSearch('')} className="text-slate-600 hover:text-slate-400 text-xs shrink-0">✕</button>
                  )}
                </div>
                {search && (
                  <p className="text-[10px] text-slate-600 mt-1 pl-1">{filteredEps.length}개 결과</p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {filteredEps.length > 0 ? filteredEps.map((ep, i) => (
                  <EndpointItem
                    key={i}
                    ep={ep}
                    selected={selectedEp?.url === ep.url && selectedEp?.controller_method === ep.controller_method}
                    onClick={() => setSelectedEp(ep)}
                  />
                )) : (
                  <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2 py-12">
                    <span className="text-2xl">{Icon.search}</span>
                    <p className="text-xs">검색 결과 없음</p>
                  </div>
                )}
              </div>
            </div>

            <Divider onMouseDown={epDivider.onMouseDown} />

            {/* 우측 상세 */}
            <div className="flex-1 min-w-0 overflow-hidden">
              {selectedEp ? (
                <EndpointDetail ep={selectedEp} settings={settings} />
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-3">
                  <span className="text-5xl opacity-30">{Icon.endpoint}</span>
                  <p className="text-sm">좌측 목록에서 엔드포인트를 선택하세요</p>
                  <p className="text-xs text-slate-700">
                    {Icon.endpoint} {endpoints.length}개 엔드포인트 /&nbsp;
                    {Icon.db} {summary.unique_tables ?? '?'}개 테이블
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ─ 테이블 역추적 탭 ─ */}
        {tab === 'tables' && <TableView result={result} settings={settings} />}

        {/* ─ 영향도 분석 탭 ─ */}
        {tab === 'impact' && <ImpactView result={result} settings={settings} />}

        {/* ─ 데이터 계보 탭 ─ */}
        {tab === 'lineage' && <LineageView result={result} />}

        {/* ─ 현대화 가이드 탭 ─ */}
        {tab === 'modernize' && <ModernizationPanel result={result} settings={settings} />}

        {/* ─ WebSquare 화면 탭 ─ */}
        {tab === 'websquare' && <WebSquareView result={result} settings={settings} />}

        {/* ─ MiPlatform 화면 탭 ─ */}
        {tab === 'miplatform' && <MiPlatformView result={result} />}

        {/* ─ 플로우 차트 탭 ─ */}
        {tab === 'flow' && <FlowView result={result} />}

        {/* ─ 미매핑 탭 ─ */}
        {tab === 'unmatched' && <UnmatchedView result={result} />}
      </div>
    </div>
  )
}
