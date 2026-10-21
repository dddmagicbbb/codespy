import { useState, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type { Endpoint } from '../App'

interface Props {
  ep:       Endpoint
  children: React.ReactNode
}

function httpColor(methods: string[]): string {
  if (methods.includes('GET'))    return 'bg-sky-900/60 text-sky-300'
  if (methods.includes('POST'))   return 'bg-violet-900/60 text-violet-300'
  if (methods.includes('PUT'))    return 'bg-amber-900/60 text-amber-300'
  if (methods.includes('DELETE')) return 'bg-red-900/60 text-red-300'
  return 'bg-slate-800 text-slate-400'
}

function dmlColor(dml: string): string {
  switch ((dml ?? '').toUpperCase()) {
    case 'SELECT': return 'text-blue-400'
    case 'INSERT': return 'text-emerald-400'
    case 'UPDATE': return 'text-amber-400'
    case 'DELETE': return 'text-red-400'
    default:       return 'text-slate-400'
  }
}

/** 엔드포인트 호버 툴팁 — Portal로 렌더링하여 overflow 클리핑 방지 */
export default function EpTooltip({ ep, children }: Props) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const triggerRef    = useRef<HTMLDivElement>(null)
  const timerRef      = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback(() => {
    timerRef.current = setTimeout(() => {
      if (!triggerRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      // 오른쪽 공간이 충분하면 오른쪽, 아니면 왼쪽
      const x = rect.right + 8 + 280 > window.innerWidth
        ? rect.left - 288
        : rect.right + 8
      const y = Math.min(rect.top, window.innerHeight - 220)
      setPos({ x, y })
    }, 180)
  }, [])

  const hide = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    setPos(null)
  }, [])

  const sqlCount = ep.services.reduce((a, s) => a + s.sql_patterns.length, 0)

  // SQL 목록 (최대 5개)
  const sqlRows: { dml: string; id: string; tables: string[] }[] = []
  for (const svc of ep.services) {
    for (const sql of svc.sql_patterns) {
      const s = sql as Record<string, unknown>
      sqlRows.push({
        dml:    (s.dml_type as string) ?? '',
        id:     (s.sql_id   as string) ?? '',
        tables: (s.tables   as string[]) ?? [],
      })
      if (sqlRows.length >= 5) break
    }
    if (sqlRows.length >= 5) break
  }

  return (
    <>
      <div ref={triggerRef} onMouseEnter={show} onMouseLeave={hide}>
        {children}
      </div>

      {pos && createPortal(
        <div
          onMouseEnter={show}
          onMouseLeave={hide}
          style={{ position: 'fixed', top: pos.y, left: pos.x, zIndex: 9999 }}
          className="w-72 bg-slate-800 border border-slate-600/60 rounded-xl shadow-2xl p-3 space-y-2.5 pointer-events-none"
        >
          {/* URL + HTTP */}
          <div className="flex items-start gap-2">
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 mt-0.5 ${httpColor(ep.http_methods)}`}>
              {ep.http_methods[0] ?? '?'}
            </span>
            <span className="text-xs font-mono text-white font-semibold leading-tight break-all">{ep.url}</span>
          </div>

          {/* 컨트롤러 */}
          <p className="text-[11px] text-slate-400 font-mono truncate">
            {ep.controller_class}.{ep.controller_method}()
          </p>

          {/* 테이블 */}
          {(ep.tables ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1">
              {ep.tables.map(t => (
                <span key={t} className="text-[10px] px-1.5 py-0.5 bg-indigo-900/50 text-indigo-300 border border-indigo-700/40 rounded font-mono">
                  {t}
                </span>
              ))}
            </div>
          )}

          {/* SQL 목록 */}
          {sqlRows.length > 0 && (
            <div className="space-y-0.5 border-t border-slate-700/50 pt-2">
              {sqlRows.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5 text-[10px]">
                  <span className={`font-bold w-14 shrink-0 ${dmlColor(s.dml)}`}>{s.dml}</span>
                  <span className="text-slate-400 truncate flex-1 font-mono">{s.id || '(unnamed)'}</span>
                </div>
              ))}
              {sqlCount > 5 && (
                <p className="text-[10px] text-slate-600">+{sqlCount - 5}건 더...</p>
              )}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  )
}
