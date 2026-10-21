import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Endpoint, AppSettings } from '../App'
import SqlPopup from './SqlPopup'
import { EndpointFlowCanvas } from './FlowView'
import SpecPanel from './SpecPanel'

interface Props {
  ep:       Endpoint
  settings: AppSettings
  onClose:  () => void
}

type PopupTab = 'detail' | 'flow' | 'spec'

// ── 헬퍼 ─────────────────────────────────────────────────────────────────────
function httpColor(methods: string[]): string {
  if (methods.includes('GET'))    return 'bg-sky-900/60 text-sky-300'
  if (methods.includes('POST'))   return 'bg-violet-900/60 text-violet-300'
  if (methods.includes('PUT'))    return 'bg-amber-900/60 text-amber-300'
  if (methods.includes('DELETE')) return 'bg-red-900/60 text-red-300'
  return 'bg-slate-800 text-slate-400'
}

function dmlColor(dml: string): string {
  switch ((dml ?? '').toUpperCase()) {
    case 'SELECT': return 'bg-blue-900/60 text-blue-300 border-blue-700/50'
    case 'INSERT': return 'bg-emerald-900/60 text-emerald-300 border-emerald-700/50'
    case 'UPDATE': return 'bg-amber-900/60 text-amber-300 border-amber-700/50'
    case 'DELETE': return 'bg-red-900/60 text-red-300 border-red-700/50'
    default:       return 'bg-slate-800 text-slate-400 border-slate-700'
  }
}

// source_type 배지
function SourceTypeBadge({ type }: { type?: string }) {
  if (!type) return null
  const label =
    type === 'MyBatis'  ? 'MyBatis'      :
    type === 'Anyframe' ? 'queryService' :
    type === 'JDBC'     ? 'in Java'      : type
  const cls =
    type === 'MyBatis'  ? 'bg-violet-900/50 text-violet-300 border-violet-700/40' :
    type === 'Anyframe' ? 'bg-teal-900/50 text-teal-300 border-teal-700/40'       :
    type === 'JDBC'     ? 'bg-orange-900/50 text-orange-300 border-orange-700/40' :
                          'bg-slate-800/60 text-slate-400 border-slate-700/40'
  return (
    <span className={`text-[9px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${cls}`}>
      {label}
    </span>
  )
}

// ── SQL 행 (🔍 버튼 → SqlPopup) ───────────────────────────────────────────
function SqlRow({ sql }: { sql: Record<string, unknown> }) {
  const [sqlOpen, setSqlOpen] = useState(false)
  const raw          = (sql.raw_sql as string) ?? ''
  const dmlType      = (sql.dml_type as string) ?? raw.trim().split(/\s+/)[0]?.toUpperCase() ?? 'SQL'
  const tables       = (sql.tables as string[]) ?? []
  const isDynamic    = (sql.is_dynamic as boolean) ?? false
  const sourceType   = (sql.source_type as string) ?? ''
  const params       = (sql.params as string[]) ?? []
  const dynamicLogic = (sql.dynamic_logic as string) ?? ''

  return (
    <>
      <div className="rounded-lg border border-slate-700/40 bg-slate-900/60 group hover:bg-slate-800/60 transition-colors">
        <div className="flex items-center gap-2 px-2.5 py-1.5">
          <SourceTypeBadge type={sourceType} />
          <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${dmlColor(dmlType)}`}>
            {dmlType}
          </span>
          {isDynamic && (
            <span className="text-[10px] bg-amber-900/40 text-amber-400 border border-amber-700/40 px-1.5 py-0.5 rounded shrink-0">
              동적
            </span>
          )}
          <span className="text-xs font-mono text-slate-300 truncate flex-1">
            {(sql.sql_id as string) || raw.slice(0, 60)}
            {!sql.sql_id && raw.length > 60 ? '…' : ''}
          </span>
          {tables.slice(0, 3).map(t => (
            <span key={t} className="text-[10px] px-1.5 py-0.5 bg-indigo-900/40 text-indigo-300 border border-indigo-700/40 rounded font-mono shrink-0 hidden sm:inline">
              {t}
            </span>
          ))}
          <button
            onClick={() => setSqlOpen(true)}
            title="쿼리 전체 보기"
            className="text-[10px] px-2 py-0.5 bg-slate-700/60 text-slate-300 border border-slate-600/40 rounded hover:bg-slate-600/60 transition-colors shrink-0 opacity-0 group-hover:opacity-100"
          >
            🔍
          </button>
        </div>
        {/* params / dynamic_logic 보조 정보 */}
        {(params.length > 0 || dynamicLogic) && (
          <div className="px-2.5 pb-1.5 flex flex-wrap gap-1.5 border-t border-slate-700/30 pt-1">
            {params.length > 0 && (
              <span className="text-[9px] text-slate-500">
                파라미터:&nbsp;
                <span className="font-mono text-slate-400">{params.join(', ')}</span>
              </span>
            )}
            {dynamicLogic && (
              <span className="text-[9px] text-amber-600 truncate max-w-xs" title={dynamicLogic}>
                조건: {dynamicLogic}
              </span>
            )}
          </div>
        )}
      </div>

      {sqlOpen && (
        <SqlPopup
          sqlId={(sql.sql_id as string) ?? ''}
          dmlType={dmlType}
          rawSql={raw}
          tables={tables}
          sourceFile={(sql.source_file as string) ?? ''}
          isDynamic={isDynamic}
          patternType={(sql.pattern_type as string) ?? undefined}
          onClose={() => setSqlOpen(false)}
        />
      )}
    </>
  )
}

// ── 탭 버튼 ───────────────────────────────────────────────────────────────────
function PopupTabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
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

// ── 메인 팝업 ─────────────────────────────────────────────────────────────────
export default function EndpointPopup({ ep, settings, onClose }: Props) {
  const backdropRef = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<PopupTab>('detail')
  const allTables   = ep.tables ?? []
  const totalSql    = ep.services.reduce((a, s) => a + s.sql_patterns.length, 0)
  const fileName    = ep.controller_file?.replace(/\\/g, '/').split('/').pop() ?? ''

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return createPortal(
    <div
      ref={backdropRef}
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <div className="relative w-full max-w-3xl h-[88vh] flex flex-col bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden">

        {/* ── 헤더 ── */}
        <div className="flex items-center gap-2 px-5 py-3 bg-slate-800/80 border-b border-slate-700/50 shrink-0">
          <div className="flex gap-1 shrink-0">
            {ep.http_methods.map(m => (
              <span key={m} className={`text-xs px-2 py-0.5 rounded font-bold ${httpColor([m])}`}>{m}</span>
            ))}
          </div>
          <span className="text-sm font-mono text-white font-semibold flex-1 truncate">{ep.url}</span>
          <span className="text-[11px] text-slate-500 shrink-0">{totalSql} SQL</span>
          <button
            onClick={onClose}
            className="ml-2 text-slate-500 hover:text-slate-200 text-lg leading-none transition-colors shrink-0"
            title="닫기 (Esc)"
          >
            ✕
          </button>
        </div>

        {/* ── 탭 바 ── */}
        <div className="flex gap-1 px-4 bg-slate-800/50 border-b border-slate-700/50 shrink-0">
          <PopupTabBtn active={tab === 'detail'} onClick={() => setTab('detail')}>분석 결과</PopupTabBtn>
          <PopupTabBtn active={tab === 'flow'}   onClick={() => setTab('flow')}>⚡ 플로우 차트</PopupTabBtn>
          <PopupTabBtn active={tab === 'spec'}   onClick={() => setTab('spec')}>🤖 프로그램 사양서</PopupTabBtn>
        </div>

        {/* ── 탭 콘텐츠 ── */}
        <div className="flex-1 min-h-0 overflow-hidden">

          {/* 분석 결과 */}
          {tab === 'detail' && (
            <div className="h-full overflow-y-auto px-5 py-4 space-y-5">

              {/* 컨트롤러 정보 */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-400 bg-slate-800/40 rounded-lg px-4 py-3">
                <div>
                  <span className="text-slate-600">Controller&nbsp;</span>
                  <span className="font-mono">{ep.controller_class}.{ep.controller_method}()</span>
                </div>
                <div>
                  <span className="text-slate-600">JSP refs&nbsp;</span>
                  {ep.jsp_refs?.length ?? 0}개
                </div>
                <div className="col-span-2 truncate">
                  <span className="text-slate-600">파일&nbsp;</span>
                  <span className="font-mono text-[11px]" title={ep.controller_file}>{fileName}</span>
                </div>
              </div>

              {/* 관련 테이블 */}
              {allTables.length > 0 && (
                <div>
                  <p className="text-xs text-slate-500 font-medium mb-2">💾 관련 테이블 ({allTables.length})</p>
                  <div className="flex flex-wrap gap-1.5">
                    {allTables.map(t => (
                      <span key={t} className="text-xs px-2 py-0.5 bg-indigo-900/30 text-indigo-300 border border-indigo-700/40 rounded font-mono">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 서비스 → SQL */}
              {ep.services.length > 0 ? (
                <div className="space-y-4">
                  {ep.services.map((svc, si) => (
                    <div key={si}>
                      <p className="text-xs text-slate-500 font-medium mb-2">
                        🔗 {svc.bean_name}.{svc.method_name}()
                        <span className="ml-2 text-slate-600">({svc.sql_patterns.length} SQL)</span>
                      </p>
                      <div className="space-y-1.5">
                        {svc.sql_patterns.length > 0
                          ? svc.sql_patterns.map((sql, qi) => (
                              <SqlRow key={qi} sql={sql as Record<string, unknown>} />
                            ))
                          : <p className="text-xs text-slate-600 pl-2">SQL 없음</p>
                        }
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-600 text-center py-4">연결된 SQL 없음</p>
              )}

              {/* JSP 참조 */}
              {ep.jsp_refs && ep.jsp_refs.length > 0 && (
                <div>
                  <p className="text-xs text-slate-500 font-medium mb-2">🏷️ JSP / WebSquare 참조 ({ep.jsp_refs.length})</p>
                  <div className="space-y-1">
                    {ep.jsp_refs.map((ref, ri) => {
                      const r = ref as { source_type: string; file: string; line_no: number }
                      return (
                        <div key={ri} className="flex items-center gap-2 text-xs text-slate-500 bg-slate-800/40 rounded px-2 py-1">
                          <span className="text-[10px] bg-slate-700 px-1.5 py-0.5 rounded text-slate-400 shrink-0">
                            {r.source_type}
                          </span>
                          <span className="font-mono text-slate-400 truncate flex-1" title={r.file}>{r.file}</span>
                          <span className="text-slate-600 shrink-0">L{r.line_no}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 플로우 차트 */}
          {tab === 'flow' && (
            <div className="h-full">
              <EndpointFlowCanvas
                key={`popup-${ep.controller_class}::${ep.controller_method}`}
                ep={ep}
              />
            </div>
          )}

          {/* 프로그램 사양서 */}
          {tab === 'spec' && (
            <div className="h-full overflow-hidden">
              <SpecPanel ep={ep} settings={settings} />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
