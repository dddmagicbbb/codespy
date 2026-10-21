import { useState, useMemo } from 'react'
import type { AnalysisResult, Endpoint } from '../App'

interface Props {
  result: AnalysisResult
}

interface CrudSet { C: boolean; R: boolean; U: boolean; D: boolean }

function getCrud(ep: Endpoint, table: string): CrudSet {
  const crud: CrudSet = { C: false, R: false, U: false, D: false }
  for (const svc of ep.services) {
    for (const sql of svc.sql_patterns) {
      const tables = (sql as Record<string, unknown>).tables as string[] ?? []
      if (!tables.includes(table)) continue
      const raw = ((sql as Record<string, unknown>).raw_sql as string ?? '').trim().toUpperCase()
      if (raw.startsWith('SELECT'))      crud.R = true
      else if (raw.startsWith('INSERT')) crud.C = true
      else if (raw.startsWith('UPDATE')) crud.U = true
      else if (raw.startsWith('DELETE')) crud.D = true
    }
  }
  return crud
}

function hasCrud(crud: CrudSet): boolean {
  return crud.C || crud.R || crud.U || crud.D
}

function CrudCell({ crud }: { crud: CrudSet }) {
  if (!hasCrud(crud)) return <span className="text-slate-800 select-none">·</span>
  return (
    <div className="flex gap-0.5 justify-center flex-wrap">
      {crud.C && <span className="text-[9px] px-1 py-0 bg-emerald-900/60 text-emerald-400 rounded font-bold leading-tight">C</span>}
      {crud.R && <span className="text-[9px] px-1 py-0 bg-blue-900/60 text-blue-400 rounded font-bold leading-tight">R</span>}
      {crud.U && <span className="text-[9px] px-1 py-0 bg-amber-900/60 text-amber-400 rounded font-bold leading-tight">U</span>}
      {crud.D && <span className="text-[9px] px-1 py-0 bg-red-900/60 text-red-400 rounded font-bold leading-tight">D</span>}
    </div>
  )
}

export default function LineageView({ result }: Props) {
  const [tableFilter, setTableFilter] = useState('')
  const [epFilter, setEpFilter]       = useState('')

  const endpoints = result.chain.endpoints

  const allTables = useMemo(() => {
    const s = new Set<string>()
    for (const ep of endpoints) for (const t of ep.tables ?? []) s.add(t)
    return Array.from(s).sort()
  }, [endpoints])

  const filteredTables = useMemo(() =>
    allTables.filter(t => t.toLowerCase().includes(tableFilter.toLowerCase())),
    [allTables, tableFilter]
  )

  const filteredEndpoints = useMemo(() =>
    endpoints.filter(ep =>
      ep.url.toLowerCase().includes(epFilter.toLowerCase()) ||
      ep.controller_method.toLowerCase().includes(epFilter.toLowerCase())
    ),
    [endpoints, epFilter]
  )

  // Summary: master tables (any INSERT), read-only tables, write-heavy endpoints
  const masterTables = useMemo(() =>
    allTables.filter(t => endpoints.some(ep => getCrud(ep, t).C)),
    [allTables, endpoints]
  )

  const readOnlyTables = useMemo(() =>
    allTables.filter(t => endpoints.every(ep => {
      const c = getCrud(ep, t)
      return !c.C && !c.U && !c.D
    })),
    [allTables, endpoints]
  )

  const writeHeavy = useMemo(() =>
    endpoints
      .map(ep => {
        const wc = ep.services.reduce((acc, svc) =>
          acc + svc.sql_patterns.filter(sql => {
            const raw = ((sql as Record<string, unknown>).raw_sql as string ?? '').trim().toUpperCase()
            return raw.startsWith('INSERT') || raw.startsWith('UPDATE') || raw.startsWith('DELETE')
          }).length,
          0
        )
        return { ep, wc }
      })
      .filter(x => x.wc > 0)
      .sort((a, b) => b.wc - a.wc)
      .slice(0, 5),
    [endpoints]
  )

  return (
    <div className="flex flex-col h-full">
      {/* 요약 카드 */}
      <div className="flex gap-3 px-5 pt-4 pb-3 border-b border-slate-700/50 shrink-0 flex-wrap">
        <div className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2 text-center min-w-[80px]">
          <p className="text-base font-bold text-white">{allTables.length}</p>
          <p className="text-[10px] text-slate-500">전체 테이블</p>
        </div>
        <div className="bg-emerald-900/20 rounded-lg border border-emerald-700/30 px-3 py-2 text-center min-w-[80px]">
          <p className="text-base font-bold text-emerald-400">{masterTables.length}</p>
          <p className="text-[10px] text-slate-500">마스터 테이블</p>
          <p className="text-[9px] text-slate-600">(INSERT 있음)</p>
        </div>
        <div className="bg-blue-900/20 rounded-lg border border-blue-700/30 px-3 py-2 text-center min-w-[80px]">
          <p className="text-base font-bold text-blue-400">{readOnlyTables.length}</p>
          <p className="text-[10px] text-slate-500">읽기 전용</p>
          <p className="text-[9px] text-slate-600">(SELECT만)</p>
        </div>
        {writeHeavy.length > 0 && (
          <div className="bg-amber-900/20 rounded-lg border border-amber-700/30 px-3 py-2 flex-1 min-w-0">
            <p className="text-[10px] text-amber-400 font-medium mb-1">
              🔥 쓰기 집중 엔드포인트 Top {writeHeavy.length}
            </p>
            {writeHeavy.map(({ ep, wc }, i) => (
              <div key={i} className="flex items-center gap-2 text-[10px]">
                <span className="text-slate-600 shrink-0">{i + 1}.</span>
                <span className="font-mono text-slate-300 flex-1 truncate min-w-0">{ep.url}</span>
                <span className="text-amber-500 shrink-0">{wc} 쓰기</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 범례 + 필터 */}
      <div className="flex items-center gap-4 px-5 py-2 border-b border-slate-700/50 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[9px] px-1 py-0 bg-emerald-900/60 text-emerald-400 rounded font-bold">C</span>
          <span className="text-[10px] text-slate-500">Create</span>
          <span className="text-[9px] px-1 py-0 bg-blue-900/60 text-blue-400 rounded font-bold">R</span>
          <span className="text-[10px] text-slate-500">Read</span>
          <span className="text-[9px] px-1 py-0 bg-amber-900/60 text-amber-400 rounded font-bold">U</span>
          <span className="text-[10px] text-slate-500">Update</span>
          <span className="text-[9px] px-1 py-0 bg-red-900/60 text-red-400 rounded font-bold">D</span>
          <span className="text-[10px] text-slate-500">Delete</span>
        </div>
        <div className="flex gap-2 ml-auto">
          <div className="flex items-center gap-1.5 bg-slate-800/60 rounded-lg px-2 py-1">
            <span className="text-slate-500 text-[10px]">🔍</span>
            <input
              type="text"
              value={tableFilter}
              onChange={e => setTableFilter(e.target.value)}
              placeholder="테이블 필터..."
              className="bg-transparent text-[11px] text-slate-300 placeholder-slate-600 outline-none w-28"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-slate-800/60 rounded-lg px-2 py-1">
            <span className="text-slate-500 text-[10px]">🔍</span>
            <input
              type="text"
              value={epFilter}
              onChange={e => setEpFilter(e.target.value)}
              placeholder="엔드포인트 필터..."
              className="bg-transparent text-[11px] text-slate-300 placeholder-slate-600 outline-none w-32"
            />
          </div>
        </div>
      </div>

      {/* CRUD 매트릭스 */}
      <div className="flex-1 overflow-auto">
        {filteredTables.length === 0 || filteredEndpoints.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2">
            <span className="text-3xl opacity-30">📊</span>
            <p className="text-sm">데이터 없음</p>
          </div>
        ) : (
          <table className="text-[11px] border-collapse" style={{ minWidth: '100%' }}>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 bg-slate-900 text-left px-3 py-1.5 text-slate-400 font-medium w-40 min-w-[160px] border-b border-r border-slate-700/50">
                  테이블 ╲ 엔드포인트
                </th>
                {filteredEndpoints.map((ep, i) => (
                  <th
                    key={i}
                    className="sticky top-0 z-10 bg-slate-900 px-2 py-1.5 text-center text-slate-500 font-normal min-w-[80px] max-w-[100px] border-b border-slate-700/40"
                    title={`${ep.url}\n${ep.controller_class}.${ep.controller_method}()`}
                  >
                    <div className="overflow-hidden max-w-[90px]">
                      <span className="block truncate text-[9px] leading-tight" title={ep.url}>
                        {ep.url.split('/').filter(Boolean).pop() || ep.url}
                      </span>
                      <span className="block truncate text-[8px] text-slate-700 leading-tight">
                        {ep.controller_method}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredTables.map((table, ti) => (
                <tr key={ti} className={ti % 2 === 0 ? '' : 'bg-slate-800/20'}>
                  <td
                    className="sticky left-0 z-10 bg-slate-900 px-3 py-1 font-mono text-slate-300 border-r border-slate-700/50 min-w-[160px] max-w-[200px] truncate"
                    title={table}
                    style={{ background: ti % 2 === 0 ? '#0f172a' : '#111827' }}
                  >
                    {table}
                  </td>
                  {filteredEndpoints.map((ep, ei) => {
                    const crud = getCrud(ep, table)
                    return (
                      <td key={ei} className="px-1 py-1 text-center border-b border-slate-800/60">
                        <CrudCell crud={crud} />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
