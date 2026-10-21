import { useState, useMemo, useCallback } from 'react'
import type {
  AnalysisResult, AppSettings, Endpoint,
  WsScreen, WsEventFlow,
} from '../App'
import EndpointPopup from './EndpointPopup'
import HelpPopup, { HelpButton } from './HelpPopup'

interface Props {
  result:   AnalysisResult
  settings: AppSettings
}

// ── 리사이즈 훅 ───────────────────────────────────────────────────────────────
function useResizePanel(defaultW: number, min = 160, max = 560) {
  const [width, setWidth] = useState(defaultW)
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    const onMove = (ev: MouseEvent) => setWidth(Math.max(min, Math.min(max, startW + ev.clientX - startX)))
    const onUp   = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [width, min, max])
  return { panelWidth: width, dividerProps: { onMouseDown } }
}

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

// ── SubTab 버튼 ───────────────────────────────────────────────────────────────
function SubTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
        active
          ? 'border-blue-500 text-white'
          : 'border-transparent text-slate-500 hover:text-slate-300'
      }`}
    >
      {children}
    </button>
  )
}

// ── HTTP 메서드 배지 ───────────────────────────────────────────────────────────
function MethodBadge({ method }: { method: string }) {
  const cls = method === 'GET'
    ? 'bg-sky-900/60 text-sky-300'
    : method === 'POST'
    ? 'bg-violet-900/60 text-violet-300'
    : 'bg-slate-800 text-slate-400'
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${cls}`}>
      {method}
    </span>
  )
}

// ── 서버 연결 탭 ──────────────────────────────────────────────────────────────
function SubmissionsTab({
  screen, endpointMap, onClickEp,
}: {
  screen: WsScreen
  endpointMap: Record<string, Endpoint>
  onClickEp: (ep: Endpoint) => void
}) {
  if (screen.submissions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2 py-16">
        <span className="text-3xl opacity-30">🔌</span>
        <p className="text-sm">서버 연결 없음</p>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4">
      {screen.submissions.map((sub, i) => {
        const ep = endpointMap[sub.action_url]
        return (
          <div key={i} className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-3 space-y-2">
            {/* submission ID + method + URL */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] px-1.5 py-0.5 bg-slate-700 text-slate-400 rounded font-mono shrink-0">
                #{sub.sub_id}
              </span>
              <MethodBadge method={sub.method} />
              <span className="text-xs font-mono text-white flex-1 truncate">{sub.action_url}</span>
            </div>

            {/* data binding */}
            {(sub.ref_data || sub.target_data) && (
              <div className="flex gap-4 text-[10px] text-slate-500 pl-1">
                {sub.ref_data    && <span>송신: <span className="text-slate-400 font-mono">{sub.ref_data}</span></span>}
                {sub.target_data && <span>수신: <span className="text-slate-400 font-mono">{sub.target_data}</span></span>}
              </div>
            )}

            {/* 연결된 endpoint */}
            {ep ? (
              <button
                onClick={() => onClickEp(ep)}
                className="w-full text-left bg-emerald-900/20 border border-emerald-700/40 rounded-lg px-3 py-2 hover:bg-emerald-900/30 transition-all group"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-emerald-400 shrink-0">✓ 연결됨</span>
                  <span className="text-xs font-mono text-emerald-300 flex-1 truncate">{ep.controller_class}.{ep.controller_method}()</span>
                  <span className="text-[10px] text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">상세보기 →</span>
                </div>
              </button>
            ) : (
              <div className="bg-slate-900/40 border border-slate-700/30 rounded-lg px-3 py-2">
                <span className="text-[10px] text-slate-600">⚠ 매핑된 Controller 없음</span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── 이벤트 흐름 탭 ────────────────────────────────────────────────────────────
function EventFlowTab({
  screen, endpointMap, onClickEp,
}: {
  screen: WsScreen
  endpointMap: Record<string, Endpoint>
  onClickEp: (ep: Endpoint) => void
}) {
  // submission 없이 JS만 있는 버튼도 표시
  const allBtns = screen.components.filter(c => c.comp_type === 'button' && c.comp_id)
  const flowMap: Record<string, WsEventFlow[]> = {}
  for (const f of screen.event_flows) {
    if (!flowMap[f.trigger_id]) flowMap[f.trigger_id] = []
    flowMap[f.trigger_id].push(f)
  }

  if (allBtns.length === 0 && screen.event_flows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2 py-16">
        <span className="text-3xl opacity-30">⚡</span>
        <p className="text-sm">이벤트 정의 없음</p>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4">
      {allBtns.map((btn, i) => {
        const flows = flowMap[btn.comp_id] ?? []
        const hasSubmission = flows.length > 0
        return (
          <div key={i} className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
            {/* 버튼 행 */}
            <div className="flex items-center gap-2 px-3 py-2.5 bg-slate-800/40">
              <span className="text-[10px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded font-mono shrink-0">BTN</span>
              <span className="text-sm font-medium text-white shrink-0">{btn.label || btn.comp_id}</span>
              {btn.label && btn.label !== btn.comp_id && (
                <span className="text-[10px] text-slate-600 font-mono">({btn.comp_id})</span>
              )}
              {btn.on_click && (
                <span className="text-[10px] text-slate-500 ml-auto font-mono truncate">{btn.on_click}</span>
              )}
            </div>

            {hasSubmission ? (
              <div className="px-3 pb-3 pt-1 space-y-1.5">
                {flows.map((flow, fi) => {
                  const ep = endpointMap[flow.url]
                  return (
                    <div key={fi} className="flex items-center gap-2 flex-wrap">
                      {/* 화살표 */}
                      <span className="text-slate-600 text-xs shrink-0">→</span>
                      {/* submission ID */}
                      <span className="text-[10px] bg-indigo-900/40 text-indigo-300 px-1.5 py-0.5 rounded font-mono shrink-0">
                        {flow.submission_id}
                      </span>
                      {/* method + URL */}
                      <MethodBadge method={flow.method} />
                      <span className="text-xs font-mono text-slate-300 flex-1 truncate min-w-0">{flow.url}</span>
                      {/* endpoint 연결 */}
                      {ep ? (
                        <button
                          onClick={() => onClickEp(ep)}
                          className="text-[10px] px-2 py-0.5 bg-emerald-900/30 text-emerald-400 border border-emerald-700/40 rounded hover:bg-emerald-900/50 transition-colors shrink-0"
                        >
                          ✓ {ep.controller_method}()
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-600 shrink-0">미매핑</span>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              btn.on_click && (
                <div className="px-3 pb-2.5 pt-0.5">
                  <span className="text-[10px] text-slate-600">→ 로컬 동작 (서버 호출 없음)</span>
                </div>
              )
            )}
          </div>
        )
      })}

      {/* submission 없이 흐름만 있는 경우 (버튼 목록에 없는 submission) */}
      {screen.event_flows
        .filter(f => !allBtns.some(b => b.comp_id === f.trigger_id))
        .map((flow, i) => (
          <div key={`extra-${i}`} className="bg-slate-800/60 rounded-xl border border-amber-700/30 overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2.5">
              <span className="text-[10px] bg-amber-900/40 text-amber-400 px-2 py-0.5 rounded font-mono shrink-0">EVT</span>
              <span className="text-xs text-slate-300 shrink-0">{flow.trigger_label || flow.trigger_id}</span>
              <span className="text-slate-600 text-xs">→</span>
              <span className="text-[10px] font-mono text-indigo-300 shrink-0">{flow.submission_id}</span>
              <MethodBadge method={flow.method} />
              <span className="text-xs font-mono text-slate-400 flex-1 truncate">{flow.url}</span>
            </div>
          </div>
        ))}
    </div>
  )
}

// ── 데이터 구조 탭 ────────────────────────────────────────────────────────────
function DataListTab({ screen }: { screen: WsScreen }) {
  if (screen.data_lists.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2 py-16">
        <span className="text-3xl opacity-30">💾</span>
        <p className="text-sm">DataList 없음</p>
      </div>
    )
  }
  return (
    <div className="space-y-4 p-4">
      {screen.data_lists.map((dl, i) => (
        <div key={i} className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/50">
            <span className="text-xs font-mono font-bold text-indigo-300">💾 {dl.id}</span>
            <span className="text-[10px] text-slate-600 ml-2">{dl.columns.length}개 컬럼</span>
          </div>
          {dl.columns.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700/40">
                  <th className="text-left px-4 py-1.5 text-slate-500 font-medium w-40">ID</th>
                  <th className="text-left px-4 py-1.5 text-slate-500 font-medium">한글명</th>
                  <th className="text-left px-4 py-1.5 text-slate-500 font-medium w-24">타입</th>
                </tr>
              </thead>
              <tbody>
                {dl.columns.map((col, ci) => (
                  <tr key={ci} className="border-b border-slate-700/20 hover:bg-slate-800/40">
                    <td className="px-4 py-1.5 font-mono text-slate-300">{col.id}</td>
                    <td className="px-4 py-1.5 text-slate-400">{col.name || '-'}</td>
                    <td className="px-4 py-1.5">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                        col.data_type === 'number' ? 'bg-amber-900/40 text-amber-400' :
                        col.data_type === 'date'   ? 'bg-purple-900/40 text-purple-400' :
                        'bg-slate-700 text-slate-400'
                      }`}>
                        {col.data_type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-slate-600 px-4 py-3">컬럼 정보 없음</p>
          )}
        </div>
      ))}
    </div>
  )
}

// ── 컴포넌트 탭 ───────────────────────────────────────────────────────────────
function ComponentsTab({ screen }: { screen: WsScreen }) {
  const btns  = screen.components.filter(c => c.comp_type === 'button')
  const grids = screen.components.filter(c => c.comp_type === 'gridView')

  return (
    <div className="space-y-4 p-4">
      {btns.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-400 mb-2">🔘 버튼 ({btns.length})</p>
          <div className="space-y-1.5">
            {btns.map((btn, i) => (
              <div key={i} className="flex items-center gap-2 bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-700/40">
                <span className="text-sm">{btn.label || btn.comp_id}</span>
                {btn.label && btn.label !== btn.comp_id && (
                  <span className="text-[10px] text-slate-600 font-mono">id: {btn.comp_id}</span>
                )}
                {btn.on_click && (
                  <span className="text-[10px] text-slate-500 font-mono ml-auto">{btn.on_click}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {grids.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-400 mb-2">📋 그리드 ({grids.length})</p>
          <div className="space-y-3">
            {grids.map((gv, i) => {
              const headers = (gv as unknown as { grid_headers?: string[] }).grid_headers ?? []
              return (
                <div key={i} className="bg-slate-800/50 rounded-xl border border-slate-700/40 overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 bg-slate-800/70 border-b border-slate-700/40">
                    <span className="text-xs font-mono font-bold text-blue-300">{gv.comp_id}</span>
                    {gv.data_list && (
                      <span className="text-[10px] text-indigo-400 font-mono">← {gv.data_list}</span>
                    )}
                    {gv.label && (
                      <span className="text-[10px] text-slate-500 ml-auto">{gv.label}</span>
                    )}
                  </div>
                  {headers.filter(Boolean).length > 0 && (
                    <div className="flex flex-wrap gap-1 p-2">
                      {headers.filter(Boolean).map((h, hi) => (
                        <span key={hi} className="text-[10px] px-2 py-0.5 bg-slate-700 text-slate-300 rounded font-mono">
                          {h}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {btns.length === 0 && grids.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-slate-600 gap-2">
          <span className="text-3xl opacity-30">🧩</span>
          <p className="text-sm">컴포넌트 없음</p>
        </div>
      )}
    </div>
  )
}

// ── 화면 정의서 탭 ────────────────────────────────────────────────────────────
function ScreenDefinitionTab({
  screen, endpointMap, onClickEp,
}: {
  screen: WsScreen
  endpointMap: Record<string, Endpoint>
  onClickEp: (ep: Endpoint) => void
}) {
  const btns  = screen.components.filter(c => c.comp_type === 'button')
  const grids = screen.components.filter(c => c.comp_type === 'gridView')

  // 버튼 → 이벤트 흐름 매핑
  const flowMap: Record<string, WsEventFlow[]> = {}
  for (const f of screen.event_flows) {
    if (!flowMap[f.trigger_id]) flowMap[f.trigger_id] = []
    flowMap[f.trigger_id].push(f)
  }

  const SectionTitle = ({ children }: { children: React.ReactNode }) => (
    <div className="flex items-center gap-2 mb-3">
      <div className="w-1 h-4 rounded-full bg-blue-500 shrink-0" />
      <p className="text-xs font-bold text-slate-200 tracking-wide">{children}</p>
    </div>
  )

  return (
    <div className="p-5 space-y-6 overflow-y-auto h-full">

      {/* ① 화면 기본 정보 */}
      <section>
        <SectionTitle>화면 기본 정보</SectionTitle>
        <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full text-xs">
            <tbody>
              {[
                ['화면 명',     screen.screen_title || '-'],
                ['화면 파일',   screen.file_name],
                ['화면 유형',   screen.screen_type],
                ['파일 경로',   screen.file_path],
                ['서버 호출',   `${screen.submissions.length}건`],
                ['DataList',  `${screen.data_lists.length}개`],
                ['버튼',        `${btns.length}개`],
                ['그리드',      `${grids.length}개`],
              ].map(([label, value]) => (
                <tr key={label} className="border-b border-slate-700/30 last:border-0">
                  <td className="px-4 py-2 text-slate-500 w-28 shrink-0 font-medium">{label}</td>
                  <td className="px-4 py-2 text-slate-300 font-mono break-all">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ② 버튼 기능 정의 */}
      {btns.length > 0 && (
        <section>
          <SectionTitle>버튼 기능 정의</SectionTitle>
          <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-700/50 bg-slate-800/80">
                  <th className="text-left px-4 py-2 text-slate-500 font-medium w-20">버튼명</th>
                  <th className="text-left px-4 py-2 text-slate-500 font-medium w-24">ID</th>
                  <th className="text-left px-4 py-2 text-slate-500 font-medium">호출 URL / 동작</th>
                  <th className="text-left px-4 py-2 text-slate-500 font-medium">연결 Controller</th>
                </tr>
              </thead>
              <tbody>
                {btns.map((btn, i) => {
                  const flows = flowMap[btn.comp_id] ?? []
                  return (
                    <tr key={i} className="border-b border-slate-700/20 last:border-0 hover:bg-slate-800/40">
                      <td className="px-4 py-2 text-white font-medium">{btn.label || btn.comp_id}</td>
                      <td className="px-4 py-2 text-slate-500 font-mono text-[10px]">{btn.comp_id}</td>
                      <td className="px-4 py-2">
                        {flows.length > 0 ? (
                          <div className="space-y-0.5">
                            {flows.map((f, fi) => (
                              <div key={fi} className="flex items-center gap-1.5">
                                <MethodBadge method={f.method} />
                                <span className="font-mono text-slate-300 truncate">{f.url}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-600">로컬 동작</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {flows.length > 0 ? (
                          <div className="space-y-0.5">
                            {flows.map((f, fi) => {
                              const ep = endpointMap[f.url]
                              return ep ? (
                                <button
                                  key={fi}
                                  onClick={() => onClickEp(ep)}
                                  className="text-[10px] text-emerald-400 hover:text-emerald-300 text-left truncate block max-w-[160px]"
                                >
                                  {ep.controller_class}.{ep.controller_method}()
                                </button>
                              ) : (
                                <span key={fi} className="text-[10px] text-slate-600">미매핑</span>
                              )
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-700">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ③ 그리드 구조 */}
      {grids.length > 0 && (
        <section>
          <SectionTitle>그리드 구조</SectionTitle>
          <div className="space-y-3">
            {grids.map((gv, i) => {
              const headers = (gv as unknown as { grid_headers?: string[] }).grid_headers ?? []
              // 연결된 DataList 컬럼 찾기
              const dl = screen.data_lists.find(d => d.id === gv.data_list)
              return (
                <div key={i} className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
                  <div className="flex items-center gap-3 px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/50">
                    <span className="text-xs font-bold text-blue-300 font-mono">{gv.comp_id}</span>
                    {gv.data_list && (
                      <span className="text-[10px] text-indigo-400 font-mono">DataList: {gv.data_list}</span>
                    )}
                    {gv.label && <span className="text-[10px] text-slate-500">{gv.label}</span>}
                  </div>
                  {dl && dl.columns.length > 0 ? (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-700/30 bg-slate-900/30">
                          <th className="text-left px-4 py-1.5 text-slate-600 font-medium">#</th>
                          <th className="text-left px-4 py-1.5 text-slate-600 font-medium">컬럼 ID</th>
                          <th className="text-left px-4 py-1.5 text-slate-600 font-medium">헤더명</th>
                          <th className="text-left px-4 py-1.5 text-slate-600 font-medium">타입</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dl.columns.map((col, ci) => (
                          <tr key={ci} className="border-b border-slate-700/20 last:border-0 hover:bg-slate-800/30">
                            <td className="px-4 py-1.5 text-slate-600">{ci + 1}</td>
                            <td className="px-4 py-1.5 font-mono text-slate-300">{col.id}</td>
                            <td className="px-4 py-1.5 text-slate-400">{col.name || headers[ci] || '-'}</td>
                            <td className="px-4 py-1.5">
                              <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                col.data_type === 'number' ? 'bg-amber-900/40 text-amber-400' :
                                col.data_type === 'date'   ? 'bg-purple-900/40 text-purple-400' :
                                'bg-slate-700 text-slate-400'
                              }`}>{col.data_type}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : headers.filter(Boolean).length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 p-3">
                      {headers.filter(Boolean).map((h, hi) => (
                        <span key={hi} className="text-[10px] px-2 py-0.5 bg-slate-700 text-slate-300 rounded font-mono">{h}</span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-600 px-4 py-2">컬럼 정보 없음</p>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* ④ 서버 연결 상세 */}
      {screen.submissions.length > 0 && (
        <section>
          <SectionTitle>서버 연결 상세</SectionTitle>
          <div className="space-y-3">
            {screen.submissions.map((sub, i) => {
              const ep = endpointMap[sub.action_url]
              const totalSql = ep ? ep.services.reduce((a, s) => a + s.sql_patterns.length, 0) : 0
              return (
                <div key={i} className="bg-slate-800/60 rounded-xl border border-slate-700/50 overflow-hidden">
                  {/* submission 헤더 */}
                  <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-800/80 border-b border-slate-700/40">
                    <span className="text-[10px] px-1.5 py-0.5 bg-slate-700 text-slate-400 rounded font-mono">#{sub.sub_id}</span>
                    <MethodBadge method={sub.method} />
                    <span className="text-xs font-mono text-white flex-1 truncate">{sub.action_url}</span>
                    {ep && <span className="text-[10px] text-emerald-500 shrink-0">✓ 매핑</span>}
                  </div>
                  <table className="w-full text-xs">
                    <tbody>
                      {sub.ref_data && (
                        <tr className="border-b border-slate-700/20">
                          <td className="px-4 py-1.5 text-slate-500 w-28">송신 데이터</td>
                          <td className="px-4 py-1.5 font-mono text-slate-300">{sub.ref_data}</td>
                        </tr>
                      )}
                      {sub.target_data && (
                        <tr className="border-b border-slate-700/20">
                          <td className="px-4 py-1.5 text-slate-500">수신 데이터</td>
                          <td className="px-4 py-1.5 font-mono text-slate-300">{sub.target_data}</td>
                        </tr>
                      )}
                      {ep && (
                        <>
                          <tr className="border-b border-slate-700/20">
                            <td className="px-4 py-1.5 text-slate-500">Controller</td>
                            <td className="px-4 py-1.5 font-mono text-slate-300">
                              <button onClick={() => onClickEp(ep)} className="text-emerald-400 hover:text-emerald-300 text-left">
                                {ep.controller_class}.{ep.controller_method}()
                              </button>
                            </td>
                          </tr>
                          {ep.services.length > 0 && (
                            <tr className="border-b border-slate-700/20">
                              <td className="px-4 py-1.5 text-slate-500">Service</td>
                              <td className="px-4 py-1.5 font-mono text-slate-300">
                                {ep.services.map((s, si) => (
                                  <span key={si} className="text-slate-400">{s.bean_name}.{s.method_name}()</span>
                                )).reduce((a: React.ReactNode[], b, idx) => idx === 0 ? [b] : [...a, <span key={`sep-${idx}`} className="text-slate-600">, </span>, b], [])}
                              </td>
                            </tr>
                          )}
                          {totalSql > 0 && (
                            <tr className="border-b border-slate-700/20">
                              <td className="px-4 py-1.5 text-slate-500">SQL</td>
                              <td className="px-4 py-1.5">
                                <div className="flex flex-wrap gap-1">
                                  {ep.services.flatMap(s => s.sql_patterns).slice(0, 5).map((sql, qi) => {
                                    const s = sql as Record<string, unknown>
                                    const dml = (s.dml_type as string) || (s.raw_sql as string || '').trim().split(/\s+/)[0]?.toUpperCase() || 'SQL'
                                    const id  = (s.sql_id as string) || ''
                                    const dmlCls =
                                      dml === 'SELECT' ? 'bg-blue-900/40 text-blue-300' :
                                      dml === 'INSERT' ? 'bg-emerald-900/40 text-emerald-300' :
                                      dml === 'UPDATE' ? 'bg-amber-900/40 text-amber-300' :
                                      dml === 'DELETE' ? 'bg-red-900/40 text-red-300' :
                                      'bg-slate-700 text-slate-400'
                                    return (
                                      <span key={qi} className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${dmlCls}`}>
                                        {dml}{id ? ` · ${id}` : ''}
                                      </span>
                                    )
                                  })}
                                  {totalSql > 5 && <span className="text-[10px] text-slate-600">+{totalSql - 5}건</span>}
                                </div>
                              </td>
                            </tr>
                          )}
                          {(ep.tables ?? []).length > 0 && (
                            <tr>
                              <td className="px-4 py-1.5 text-slate-500">관련 테이블</td>
                              <td className="px-4 py-1.5">
                                <div className="flex flex-wrap gap-1">
                                  {ep.tables.map(t => (
                                    <span key={t} className="text-[10px] px-1.5 py-0.5 bg-indigo-900/40 text-indigo-300 border border-indigo-700/30 rounded font-mono">{t}</span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      )}
                      {!ep && (
                        <tr>
                          <td colSpan={2} className="px-4 py-2 text-[10px] text-slate-600">⚠ 매핑된 Controller 없음</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

// ── 화면 상세 패널 ────────────────────────────────────────────────────────────
type ScreenTab = 'definition' | 'events' | 'server' | 'data' | 'components'

function ScreenDetail({
  screen, endpointMap, onClickEp,
}: {
  screen: WsScreen
  endpointMap: Record<string, Endpoint>
  onClickEp: (ep: Endpoint) => void
}) {
  const [tab, setTab] = useState<ScreenTab>('definition')
  const btnCount  = screen.components.filter(c => c.comp_type === 'button').length
  const gridCount = screen.components.filter(c => c.comp_type === 'gridView').length
  const linkedCount = screen.submissions.filter(s => !!endpointMap[s.action_url]).length

  return (
    <div className="flex flex-col h-full">
      {/* 파일 헤더 */}
      <div className="px-5 py-3.5 bg-slate-800/50 border-b border-slate-700/50 shrink-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-base">🖥️</span>
          {screen.screen_title
            ? <span className="text-sm font-bold text-white">{screen.screen_title}</span>
            : <span className="text-sm font-bold text-slate-400">({screen.file_name})</span>
          }
          <span className="text-[10px] px-1.5 py-0.5 bg-slate-700 text-slate-400 rounded ml-1">{screen.screen_type}</span>
        </div>
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-[10px] text-slate-500 font-mono">{screen.file_name}</span>
        </div>
        {/* 통계 */}
        <div className="flex gap-4 mt-1.5">
          <div className="text-center">
            <p className="text-base font-bold text-violet-400">{screen.submissions.length}</p>
            <p className="text-[10px] text-slate-600">서버 호출</p>
          </div>
          <div className="text-center">
            <p className="text-base font-bold text-emerald-400">{linkedCount}</p>
            <p className="text-[10px] text-slate-600">매핑 완료</p>
          </div>
          <div className="text-center">
            <p className="text-base font-bold text-sky-400">{btnCount}</p>
            <p className="text-[10px] text-slate-600">버튼</p>
          </div>
          <div className="text-center">
            <p className="text-base font-bold text-indigo-400">{screen.data_lists.length}</p>
            <p className="text-[10px] text-slate-600">DataList</p>
          </div>
          {gridCount > 0 && (
            <div className="text-center">
              <p className="text-base font-bold text-blue-400">{gridCount}</p>
              <p className="text-[10px] text-slate-600">그리드</p>
            </div>
          )}
        </div>
      </div>

      {/* 서브탭 */}
      <div className="flex gap-1 px-4 bg-slate-800/30 border-b border-slate-700/50 shrink-0 overflow-x-auto">
        <SubTab active={tab === 'definition'} onClick={() => setTab('definition')}>📋 화면 정의서</SubTab>
        <SubTab active={tab === 'events'}     onClick={() => setTab('events')}>⚡ 이벤트 흐름</SubTab>
        <SubTab active={tab === 'server'}     onClick={() => setTab('server')}>🔌 서버 연결</SubTab>
        <SubTab active={tab === 'data'}       onClick={() => setTab('data')}>💾 데이터 구조</SubTab>
        <SubTab active={tab === 'components'} onClick={() => setTab('components')}>🧩 UI 컴포넌트</SubTab>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'definition' && <ScreenDefinitionTab screen={screen} endpointMap={endpointMap} onClickEp={onClickEp} />}
        {tab === 'events'     && <EventFlowTab        screen={screen} endpointMap={endpointMap} onClickEp={onClickEp} />}
        {tab === 'server'     && <SubmissionsTab      screen={screen} endpointMap={endpointMap} onClickEp={onClickEp} />}
        {tab === 'data'       && <DataListTab         screen={screen} />}
        {tab === 'components' && <ComponentsTab       screen={screen} />}
      </div>
    </div>
  )
}

// ── 메인 WebSquareView ────────────────────────────────────────────────────────
export default function WebSquareView({ result, settings }: Props) {
  const screens = result.websquare_screens ?? []
  const [selected, setSelected] = useState<WsScreen | null>(screens[0] ?? null)
  const [search,   setSearch]   = useState('')
  const [popupEp,  setPopupEp]  = useState<Endpoint | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const { panelWidth: listW, dividerProps: divider } = useResizePanel(224)

  // URL → Endpoint 매핑 (경로 정규화 후 매핑)
  const endpointMap = useMemo(() => {
    const map: Record<string, Endpoint> = {}
    for (const ep of result.chain.endpoints) {
      map[ep.url] = ep
    }
    return map
  }, [result])

  const filtered = useMemo(() =>
    screens.filter(s => s.file_name.toLowerCase().includes(search.toLowerCase())),
    [screens, search]
  )

  if (screens.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-3">
        <span className="text-5xl opacity-20">🖥️</span>
        <p className="text-sm">WebSquare XML 파일이 없습니다</p>
        <p className="text-xs text-slate-700">xmlns:w2 / xf:submission 을 포함한 XML 파일을 분석합니다</p>
      </div>
    )
  }

  return (
    <div className="flex h-full">
      {/* 좌측 파일 목록 */}
      <div className="shrink-0 border-r border-slate-700/50 flex flex-col" style={{ width: listW }}>
        <div className="p-3 border-b border-slate-700/50 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-300">🖥️ WebSquare 화면 ({screens.length})</p>
            <HelpButton onClick={() => setHelpOpen(true)} />
          </div>
          {helpOpen && <HelpPopup topic="websquare" onClose={() => setHelpOpen(false)} />}
          <div className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2 py-1.5">
            <span className="text-slate-500 text-xs">🔍</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="파일명 검색..."
              className="flex-1 bg-transparent text-xs text-slate-300 placeholder-slate-600 outline-none min-w-0"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {filtered.map((sc, i) => {
            const linked = sc.submissions.filter(s => !!endpointMap[s.action_url]).length
            const total  = sc.submissions.length
            const isSelected = selected?.file_path === sc.file_path
            return (
              <button
                key={i}
                onClick={() => setSelected(sc)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-all border ${
                  isSelected
                    ? 'bg-blue-900/30 border-blue-600/40 text-white'
                    : 'border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-sm shrink-0">🖥️</span>
                  <span className="truncate flex-1 text-[11px]">
                    {sc.screen_title || sc.file_name}
                  </span>
                </div>
                {sc.screen_title && (
                  <div className="pl-6 text-[10px] text-slate-600 font-mono truncate mt-0.5">{sc.file_name}</div>
                )}
                <div className="flex items-center gap-2 mt-1 pl-5">
                  {total > 0 && (
                    <span className={`text-[9px] px-1 py-0.5 rounded ${
                      linked === total
                        ? 'bg-emerald-900/40 text-emerald-400'
                        : linked > 0
                        ? 'bg-amber-900/40 text-amber-400'
                        : 'bg-slate-700 text-slate-500'
                    }`}>
                      {linked}/{total} 연결
                    </span>
                  )}
                  <span className="text-[9px] text-slate-600">{sc.components.filter(c=>c.comp_type==='button').length} 버튼</span>
                </div>
              </button>
            )
          })}
          {filtered.length === 0 && (
            <p className="text-xs text-slate-600 p-2">검색 결과 없음</p>
          )}
        </div>
      </div>

      <Divider onMouseDown={divider.onMouseDown} />

      {/* 우측 상세 */}
      <div className="flex-1 min-w-0 overflow-hidden">
        {selected ? (
          <ScreenDetail
            screen={selected}
            endpointMap={endpointMap}
            onClickEp={ep => setPopupEp(ep)}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2">
            <span className="text-4xl opacity-20">🖥️</span>
            <p className="text-sm">좌측에서 화면 파일을 선택하세요</p>
          </div>
        )}
      </div>

      {popupEp && (
        <EndpointPopup ep={popupEp} settings={settings} onClose={() => setPopupEp(null)} />
      )}
    </div>
  )
}
