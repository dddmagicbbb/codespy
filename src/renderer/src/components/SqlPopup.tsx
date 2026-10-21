import { useEffect, useRef, useState } from 'react'

interface Props {
  sqlId:      string
  dmlType:    string
  rawSql:     string
  tables:     string[]
  sourceFile: string
  isDynamic:  boolean
  patternType?: string
  onClose:    () => void
}

// ── SQL 포매터 ─────────────────────────────────────────────────────────────────
function formatSql(raw: string): string {
  return raw
    .replace(/\bSELECT\b/gi,                          '\nSELECT')
    .replace(/\bFROM\b/gi,                             '\nFROM')
    .replace(/\bWHERE\b/gi,                            '\nWHERE')
    .replace(/\bLEFT\s+(?:OUTER\s+)?JOIN\b/gi,         '\nLEFT JOIN')
    .replace(/\bRIGHT\s+(?:OUTER\s+)?JOIN\b/gi,        '\nRIGHT JOIN')
    .replace(/\bINNER\s+JOIN\b/gi,                     '\nINNER JOIN')
    .replace(/\bFULL\s+(?:OUTER\s+)?JOIN\b/gi,         '\nFULL JOIN')
    .replace(/\bCROSS\s+JOIN\b/gi,                     '\nCROSS JOIN')
    .replace(/\bJOIN\b/gi,                             '\nJOIN')
    .replace(/\bON\b/gi,                               '\n  ON')
    .replace(/\bAND\b/gi,                              '\n  AND')
    .replace(/\bOR\b/gi,                               '\n  OR')
    .replace(/\bGROUP\s+BY\b/gi,                       '\nGROUP BY')
    .replace(/\bORDER\s+BY\b/gi,                       '\nORDER BY')
    .replace(/\bHAVING\b/gi,                           '\nHAVING')
    .replace(/\bUNION(?:\s+ALL)?\b/gi, m =>            `\n${m.toUpperCase()}\n`)
    .replace(/\bINSERT\s+INTO\b/gi,                    '\nINSERT INTO')
    .replace(/\bINSERT\b/gi,                           '\nINSERT')
    .replace(/\bVALUES\b/gi,                           '\nVALUES')
    .replace(/\bUPDATE\b/gi,                           '\nUPDATE')
    .replace(/\bSET\b/gi,                              '\nSET')
    .replace(/\bDELETE\s+FROM\b/gi,                    '\nDELETE FROM')
    .replace(/\bDELETE\b/gi,                           '\nDELETE')
    .replace(/\bMERGE\b/gi,                            '\nMERGE')
    .replace(/\n{3,}/g, '\n')
    .trim()
}

// ── SQL 구문 강조 ──────────────────────────────────────────────────────────────
const KEYWORD_SET = new Set([
  'SELECT','DISTINCT','FROM','WHERE','JOIN','ON','AND','OR','NOT',
  'LEFT','RIGHT','INNER','OUTER','FULL','CROSS',
  'GROUP','ORDER','BY','HAVING','UNION','ALL',
  'INSERT','INTO','VALUES','UPDATE','SET','DELETE','MERGE','TRUNCATE',
  'AS','IN','EXISTS','BETWEEN','LIKE','IS','NULL','CASE','WHEN','THEN','ELSE','END',
  'WITH','LIMIT','OFFSET','FETCH','ROWS','ONLY','ROWNUM','TOP',
  'COUNT','SUM','AVG','MAX','MIN','NVL','COALESCE','DECODE',
  'CREATE','ALTER','DROP','TABLE','VIEW','INDEX','DEFAULT',
])

type Tok = { kind: 'kw' | 'param' | 'str' | 'num' | 'plain'; text: string }

function tokenize(sql: string): Tok[] {
  // 순서가 중요: 긴 패턴을 앞에
  const re = /('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|--[^\n]*|\/\*[\s\S]*?\*\/|#\{[^}]+\}|\$\{[^}]+\}|\?|[0-9]+(?:\.[0-9]+)?|[A-Za-z_][A-Za-z0-9_]*|[\s\S])/g
  const tokens: Tok[] = []
  for (const m of sql.matchAll(re)) {
    const t = m[0]
    if (t.startsWith("'") || t.startsWith('"'))
      tokens.push({ kind: 'str', text: t })
    else if (t.startsWith('--') || t.startsWith('/*'))
      tokens.push({ kind: 'plain', text: t })
    else if (t.startsWith('#{') || t.startsWith('${') || t === '?')
      tokens.push({ kind: 'param', text: t })
    else if (/^[0-9]/.test(t))
      tokens.push({ kind: 'num', text: t })
    else if (KEYWORD_SET.has(t.toUpperCase()))
      tokens.push({ kind: 'kw', text: t })
    else
      tokens.push({ kind: 'plain', text: t })
  }
  return tokens
}

function HighlightedSql({ sql }: { sql: string }) {
  const tokens = tokenize(formatSql(sql))
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.kind === 'kw')    return <span key={i} className="text-sky-300 font-semibold">{tok.text}</span>
        if (tok.kind === 'param') return <span key={i} className="text-amber-300">{tok.text}</span>
        if (tok.kind === 'str')   return <span key={i} className="text-emerald-400">{tok.text}</span>
        if (tok.kind === 'num')   return <span key={i} className="text-orange-300">{tok.text}</span>
        return <span key={i} className="text-slate-200">{tok.text}</span>
      })}
    </>
  )
}

// ── DML 배지 색상 ──────────────────────────────────────────────────────────────
function dmlColor(dml: string): string {
  switch (dml.toUpperCase()) {
    case 'SELECT': return 'bg-blue-900/70 text-blue-300 border-blue-700/50'
    case 'INSERT': return 'bg-emerald-900/70 text-emerald-300 border-emerald-700/50'
    case 'UPDATE': return 'bg-amber-900/70 text-amber-300 border-amber-700/50'
    case 'DELETE': return 'bg-red-900/70 text-red-300 border-red-700/50'
    default:       return 'bg-slate-800 text-slate-400 border-slate-700'
  }
}

// ── 메인 팝업 ─────────────────────────────────────────────────────────────────
export default function SqlPopup({
  sqlId, dmlType, rawSql, tables, sourceFile, isDynamic, patternType, onClose
}: Props) {
  const [copied, setCopied] = useState(false)
  const [copyFormatted, setCopyFormatted] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  // Esc 키 닫기
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const handleCopy = async (text: string, formatted: boolean) => {
    try {
      await navigator.clipboard.writeText(text)
      if (formatted) setCopyFormatted(true)
      else setCopied(true)
      setTimeout(() => { setCopied(false); setCopyFormatted(false) }, 1800)
    } catch {
      // fallback
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      if (formatted) setCopyFormatted(true)
      else setCopied(true)
      setTimeout(() => { setCopied(false); setCopyFormatted(false) }, 1800)
    }
  }

  const fileName = sourceFile.replace(/\\/g, '/').split('/').pop() ?? sourceFile
  const formattedSql = formatSql(rawSql)

  return (
    <div
      ref={backdropRef}
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="relative w-full max-w-3xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden">

        {/* ── 헤더 ── */}
        <div className="flex items-center gap-3 px-5 py-3.5 bg-slate-800/80 border-b border-slate-700/50 shrink-0">
          <span className={`text-xs px-2 py-0.5 rounded border font-bold shrink-0 ${dmlColor(dmlType)}`}>
            {dmlType}
          </span>
          {isDynamic && (
            <span className="text-xs bg-amber-900/40 text-amber-400 border border-amber-700/40 px-2 py-0.5 rounded shrink-0">
              동적 SQL
            </span>
          )}
          <span className="text-sm font-mono text-slate-200 font-semibold flex-1 truncate">
            {sqlId || '(unnamed)'}
          </span>
          <span className="text-[11px] text-slate-500 shrink-0 font-mono">{fileName}</span>
          <button
            onClick={onClose}
            className="ml-2 text-slate-500 hover:text-slate-200 text-lg leading-none transition-colors shrink-0"
            title="닫기 (Esc)"
          >
            ✕
          </button>
        </div>

        {/* ── SQL 본문 ── */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">

          {/* 복사 버튼 */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {tables.map(t => (
                <span key={t} className="text-xs px-2 py-0.5 bg-indigo-900/40 text-indigo-300 border border-indigo-700/40 rounded font-mono">
                  {t}
                </span>
              ))}
              {tables.length === 0 && (
                <span className="text-xs text-slate-600">테이블 미감지</span>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => handleCopy(rawSql, false)}
                className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                  copied
                    ? 'bg-emerald-900/60 text-emerald-300 border-emerald-700/50'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {copied ? '✓ 복사됨' : '📋 원본 복사'}
              </button>
              <button
                onClick={() => handleCopy(formattedSql, true)}
                className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                  copyFormatted
                    ? 'bg-emerald-900/60 text-emerald-300 border-emerald-700/50'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {copyFormatted ? '✓ 복사됨' : '📋 포맷 복사'}
              </button>
            </div>
          </div>

          {/* SQL 코드 블록 */}
          <div className="relative rounded-xl bg-slate-950 border border-slate-700/40 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 bg-slate-800/60 border-b border-slate-700/30">
              <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">SQL</span>
              {patternType && (
                <span className="text-[10px] text-slate-600 font-mono">{patternType}</span>
              )}
            </div>
            <pre className="px-4 py-4 text-[12px] leading-6 font-mono overflow-x-auto whitespace-pre select-text">
              <HighlightedSql sql={rawSql} />
            </pre>
          </div>

          {/* 메타 정보 */}
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-500 border-t border-slate-800 pt-3">
            <span><span className="text-slate-600">SQL ID</span>&nbsp;&nbsp;{sqlId || '-'}</span>
            <span><span className="text-slate-600">소스</span>&nbsp;&nbsp;<span className="font-mono text-slate-400">{fileName}</span></span>
            {patternType && (
              <span><span className="text-slate-600">패턴</span>&nbsp;&nbsp;{patternType}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
