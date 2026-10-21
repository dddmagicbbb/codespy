import { useState, useMemo, useCallback } from 'react'
import type { AnalysisResult, AppSettings, Endpoint } from '../App'
import EndpointPopup from './EndpointPopup'

function useResizePanel(defaultW: number, min = 160, max = 480) {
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

interface Props {
  result:   AnalysisResult
  settings: AppSettings
}

type RiskLevel = 'HIGH' | 'MEDIUM' | 'LOW'

function getOperations(ep: Endpoint, table: string): Set<string> {
  const ops = new Set<string>()
  for (const svc of ep.services) {
    for (const sql of svc.sql_patterns) {
      const tables = (sql as Record<string, unknown>).tables as string[] ?? []
      if (!tables.includes(table)) continue
      const raw = ((sql as Record<string, unknown>).raw_sql as string ?? '').trim().toUpperCase()
      if (raw.startsWith('SELECT'))      ops.add('SELECT')
      else if (raw.startsWith('INSERT')) ops.add('INSERT')
      else if (raw.startsWith('UPDATE')) ops.add('UPDATE')
      else if (raw.startsWith('DELETE')) ops.add('DELETE')
    }
  }
  return ops
}

function calcRisk(ops: Set<string>): RiskLevel {
  if (ops.has('DELETE') || ops.has('UPDATE')) return 'HIGH'
  if (ops.has('INSERT')) return 'MEDIUM'
  return 'LOW'
}

function riskColor(risk: RiskLevel): string {
  if (risk === 'HIGH')   return 'bg-red-900/60 text-red-300 border-red-700/50'
  if (risk === 'MEDIUM') return 'bg-amber-900/60 text-amber-300 border-amber-700/50'
  return 'bg-blue-900/60 text-blue-300 border-blue-700/50'
}

function opColor(op: string): string {
  if (op === 'SELECT') return 'bg-blue-900/60 text-blue-300'
  if (op === 'INSERT') return 'bg-emerald-900/60 text-emerald-300'
  if (op === 'UPDATE') return 'bg-amber-900/60 text-amber-300'
  if (op === 'DELETE') return 'bg-red-900/60 text-red-300'
  return 'bg-slate-800 text-slate-400'
}

const RISK_ORDER: Record<RiskLevel, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 }

export default function ImpactView({ result, settings }: Props) {
  const [search, setSearch]     = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [popupEp, setPopupEp]   = useState<Endpoint | null>(null)
  const { panelWidth: impListW, dividerProps: impDivider } = useResizePanel(224)

  const tableImpactMap = useMemo(() => {
    const map: Record<string, { ep: Endpoint; ops: Set<string> }[]> = {}
    for (const ep of result.chain.endpoints) {
      for (const table of ep.tables ?? []) {
        const ops = getOperations(ep, table)
        if (!map[table]) map[table] = []
        map[table].push({ ep, ops })
      }
    }
    return map
  }, [result])

  const tables = useMemo(() =>
    Object.keys(tableImpactMap)
      .filter(t => t.toLowerCase().includes(search.toLowerCase()))
      .sort(),
    [tableImpactMap, search]
  )

  const impacts = selected ? (tableImpactMap[selected] ?? []) : []
  const highCount   = impacts.filter(i => calcRisk(i.ops) === 'HIGH').length
  const medCount    = impacts.filter(i => calcRisk(i.ops) === 'MEDIUM').length
  const sorted      = [...impacts].sort((a, b) => RISK_ORDER[calcRisk(a.ops)] - RISK_ORDER[calcRisk(b.ops)])

  return (
    <div className="flex h-full">
      {/* 테이블 목록 */}
      <div className="shrink-0 border-r border-slate-700/50 flex flex-col" style={{ width: impListW }}>
        <div className="p-3 border-b border-slate-700/50 space-y-2">
          <p className="text-xs font-semibold text-slate-300">⚡ 영향도 분석서</p>
          <div className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2 py-1.5">
            <span className="text-slate-500 text-xs">🔍</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="테이블 검색..."
              className="flex-1 bg-transparent text-xs text-slate-300 placeholder-slate-600 outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {tables.map(t => {
            const items = tableImpactMap[t] ?? []
            const hasDel   = items.some(i => i.ops.has('DELETE'))
            const hasWrite = items.some(i => i.ops.has('INSERT') || i.ops.has('UPDATE') || i.ops.has('DELETE'))
            return (
              <button
                key={t}
                onClick={() => setSelected(t)}
                className={`w-full text-left px-2 py-1.5 rounded text-xs font-mono transition-colors flex items-center gap-1 ${
                  selected === t
                    ? 'bg-red-900/30 text-red-200 border border-red-700/40'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200 border border-transparent'
                }`}
              >
                <span className="truncate flex-1">{t}</span>
                {hasDel   && <span className="text-[9px] text-red-400 shrink-0">●</span>}
                {!hasDel && hasWrite && <span className="text-[9px] text-amber-400 shrink-0">●</span>}
              </button>
            )
          })}
          {tables.length === 0 && <p className="text-xs text-slate-600 p-2">테이블 없음</p>}
        </div>
      </div>

      <Divider onMouseDown={impDivider.onMouseDown} />

      {/* 상세 패널 */}
      <div className="flex-1 overflow-y-auto p-5">
        {selected ? (
          <div className="space-y-4">
            {/* 요약 헤더 */}
            <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
              <p className="text-sm font-mono font-bold text-white mb-3">💾 {selected}</p>
              <div className="flex gap-4">
                <div className="text-center">
                  <p className="text-lg font-bold text-white">{impacts.length}</p>
                  <p className="text-[10px] text-slate-500">영향 엔드포인트</p>
                </div>
                {highCount > 0 && (
                  <div className="text-center">
                    <p className="text-lg font-bold text-red-400">{highCount}</p>
                    <p className="text-[10px] text-slate-500">HIGH 위험</p>
                  </div>
                )}
                {medCount > 0 && (
                  <div className="text-center">
                    <p className="text-lg font-bold text-amber-400">{medCount}</p>
                    <p className="text-[10px] text-slate-500">MEDIUM 위험</p>
                  </div>
                )}
              </div>
            </div>

            {/* 직접 영향 엔드포인트 */}
            <div>
              <p className="text-xs font-semibold text-slate-400 mb-2">직접 영향 엔드포인트 — 클릭하면 상세 정보</p>
              <div className="space-y-2">
                {sorted.map(({ ep, ops }, i) => {
                  const risk = calcRisk(ops)
                  const refs = (ep.jsp_refs ?? []) as { source_type: string; file: string; line_no: number }[]
                  return (
                      <button
                        key={i}
                        onClick={() => setPopupEp(ep)}
                        className="w-full text-left bg-slate-800/50 rounded-lg border border-slate-700/50 p-3 hover:bg-slate-700/50 hover:border-slate-600/50 transition-all group"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] px-2 py-0.5 rounded border font-bold shrink-0 ${riskColor(risk)}`}>
                            {risk}
                          </span>
                          {Array.from(ops).sort().map(op => (
                            <span key={op} className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${opColor(op)}`}>
                              {op}
                            </span>
                          ))}
                          <span className="text-xs font-mono text-slate-200 flex-1 min-w-0 truncate">{ep.url}</span>
                          <span className="text-[10px] text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            상세보기 →
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-1 ml-0.5 text-left">
                          {ep.controller_class}.{ep.controller_method}()
                        </p>

                        {refs.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-700/40">
                            <p className="text-[10px] text-slate-600 mb-1">
                              간접 영향 화면 ({refs.length})
                            </p>
                            <div className="space-y-0.5 max-h-24 overflow-y-auto">
                              {refs.map((ref, ri) => (
                                <div key={ri} className="flex items-center gap-1.5 text-[10px] text-slate-500">
                                  <span className="bg-slate-700 px-1 py-0.5 rounded text-slate-400 shrink-0 text-[9px]">
                                    {ref.source_type}
                                  </span>
                                  <span className="font-mono truncate" title={ref.file}>
                                    {ref.file.split(/[\\/]/).pop()}
                                  </span>
                                  <span className="text-slate-700 ml-auto shrink-0">L{ref.line_no}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </button>
                  )
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-3">
            <span className="text-5xl opacity-20">⚡</span>
            <p className="text-sm">좌측에서 테이블을 선택하세요</p>
            <p className="text-xs text-slate-700">영향 받는 엔드포인트와 화면을 분석합니다</p>
          </div>
        )}
      </div>

      {popupEp && (
        <EndpointPopup ep={popupEp} settings={settings} onClose={() => setPopupEp(null)} />
      )}
    </div>
  )
}
