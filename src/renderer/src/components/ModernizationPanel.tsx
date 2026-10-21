import { useState, useEffect, useMemo, useRef } from 'react'
import type { AnalysisResult, AppSettings } from '../App'

interface Props {
  result: AnalysisResult
  settings: AppSettings
}

interface TechDebt {
  issue: string
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  recommendation: string
}

interface RoadmapPhase {
  phase: string
  title: string
  actions: string[]
}

interface ModernizationGuide {
  overall_assessment: string
  technical_debt: TechDebt[]
  modernization_roadmap: RoadmapPhase[]
  quick_wins: string[]
  risks: string[]
}

const SYSTEM_PROMPT = `당신은 Java/Spring 레거시 시스템 현대화 전문가입니다.
주어진 시스템 분석 데이터를 바탕으로 현대화 가이드를 작성하세요.
반드시 아래 JSON 형식으로만 응답하고, 다른 텍스트는 절대 포함하지 마세요.

{
  "overall_assessment": "시스템 전체 평가 (2~3문장)",
  "technical_debt": [
    { "issue": "기술 부채 항목", "severity": "HIGH|MEDIUM|LOW", "recommendation": "개선 방안" }
  ],
  "modernization_roadmap": [
    { "phase": "Phase 1", "title": "단계 제목", "actions": ["액션1", "액션2"] }
  ],
  "quick_wins": ["즉시 개선 가능한 항목"],
  "risks": ["현대화 시 주의사항 또는 위험 요소"]
}`

function makeKey(sourceFolder: string): string {
  const raw = `modernization_${sourceFolder}`
  return `codespy_modern_${raw.replace(/[^\w]/g, '_')}`
}

function loadSaved(key: string): ModernizationGuide | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as ModernizationGuide) : null
  } catch { return null }
}

function save(key: string, guide: ModernizationGuide): void {
  try { localStorage.setItem(key, JSON.stringify(guide)) } catch { /* ignore */ }
}

function remove(key: string): void {
  try { localStorage.removeItem(key) } catch { /* ignore */ }
}

function severityColor(s: string): string {
  if (s === 'HIGH')   return 'bg-red-900/60 text-red-300 border-red-700/50'
  if (s === 'MEDIUM') return 'bg-amber-900/60 text-amber-300 border-amber-700/50'
  return 'bg-blue-900/60 text-blue-300 border-blue-700/50'
}

export default function ModernizationPanel({ result, settings }: Props) {
  const [guide, setGuide]       = useState<ModernizationGuide | null>(null)
  const [status, setStatus]     = useState<'idle' | 'generating' | 'done' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [streaming, setStreaming] = useState('')
  const [fromCache, setFromCache] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const cacheKey = useMemo(() => makeKey(settings.sourceFolder), [settings.sourceFolder])
  const endpoints = result.chain.endpoints

  const allTables = useMemo(() => {
    const s = new Set<string>()
    for (const ep of endpoints) for (const t of ep.tables ?? []) s.add(t)
    return Array.from(s)
  }, [endpoints])

  const dynamicSqlCount = useMemo(() =>
    endpoints.reduce((acc, ep) =>
      acc + ep.services.reduce((a2, svc) =>
        a2 + svc.sql_patterns.filter(sql => (sql as Record<string, unknown>).is_dynamic === true).length,
        0
      ), 0
    ),
    [endpoints]
  )

  const writeEndpoints = useMemo(() =>
    endpoints.filter(ep =>
      ep.services.some(svc =>
        svc.sql_patterns.some(sql => {
          const raw = ((sql as Record<string, unknown>).raw_sql as string ?? '').trim().toUpperCase()
          return raw.startsWith('INSERT') || raw.startsWith('UPDATE') || raw.startsWith('DELETE')
        })
      )
    ).length,
    [endpoints]
  )

  const hotspots = useMemo(() =>
    endpoints
      .map(ep => ({
        ep,
        sqlCount:   ep.services.reduce((a, s) => a + s.sql_patterns.length, 0),
        tableCount: ep.tables?.length ?? 0,
      }))
      .filter(x => x.sqlCount > 0)
      .sort((a, b) => b.sqlCount - a.sqlCount)
      .slice(0, 10),
    [endpoints]
  )

  useEffect(() => {
    const saved = loadSaved(cacheKey)
    if (saved) {
      setGuide(saved)
      setStatus('done')
      setFromCache(true)
    } else {
      setGuide(null)
      setStatus('idle')
      setFromCache(false)
    }
  }, [cacheKey])

  const buildPrompt = (): string => {
    const summary = result.chain.summary ?? {}
    return JSON.stringify({
      source_dir:           result.source_dir ?? '',
      total_endpoints:      summary.total_endpoints      ?? endpoints.length,
      endpoints_with_sql:   summary.endpoints_with_sql   ?? 0,
      unique_tables:        summary.unique_tables         ?? allTables.length,
      unmatched_urls:       summary.unmatched_jsp_urls    ?? 0,
      dynamic_sql_count:    dynamicSqlCount,
      write_endpoints:      writeEndpoints,
      mybatis_sql_count:    result.mybatis_sql_count      ?? 0,
      hotspot_endpoints:    hotspots.slice(0, 5).map(h => ({
        url:         h.ep.url,
        sql_count:   h.sqlCount,
        table_count: h.tableCount,
      })),
      top_tables: allTables.slice(0, 20),
    })
  }

  const generate = async () => {
    setStatus('generating')
    setStreaming('')
    setErrorMsg('')
    abortRef.current = new AbortController()

    try {
      const res = await fetch(`${settings.ollamaUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model:  settings.ollamaModel || 'llama3',
          prompt: buildPrompt(),
          system: SYSTEM_PROMPT,
          stream: true,
        }),
        signal: abortRef.current.signal,
      })

      if (!res.ok)  throw new Error(`HTTP ${res.status}`)
      if (!res.body) throw new Error('No response body')

      const reader  = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer    = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        for (const line of chunk.split('\n')) {
          if (!line.trim()) continue
          try {
            const obj = JSON.parse(line)
            if (obj.response) { buffer += obj.response; setStreaming(buffer) }
          } catch { /* ignore */ }
        }
      }

      const jsonMatch = buffer.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('JSON 파싱 실패')
      const parsed = JSON.parse(jsonMatch[0]) as ModernizationGuide
      setGuide(parsed)
      save(cacheKey, parsed)
      setStatus('done')
      setFromCache(false)
    } catch (e: unknown) {
      if ((e as Error).name === 'AbortError') {
        setStatus('idle')
      } else {
        setErrorMsg((e as Error).message ?? 'Unknown error')
        setStatus('error')
      }
    } finally {
      setStreaming('')
    }
  }

  const regenerate = () => {
    remove(cacheKey)
    setGuide(null)
    setFromCache(false)
    generate()
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* 시스템 메트릭스 대시보드 */}
      <div className="px-5 pt-4 pb-3 border-b border-slate-700/50 shrink-0">
        <p className="text-xs font-semibold text-slate-300 mb-3">📊 시스템 현황</p>
        <div className="grid grid-cols-4 gap-3 mb-3">
          <div className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2 text-center">
            <p className="text-lg font-bold text-blue-400">{endpoints.length}</p>
            <p className="text-[10px] text-slate-500">엔드포인트</p>
          </div>
          <div className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2 text-center">
            <p className="text-lg font-bold text-indigo-400">{allTables.length}</p>
            <p className="text-[10px] text-slate-500">DB 테이블</p>
          </div>
          <div className="bg-amber-900/20 rounded-lg border border-amber-700/30 px-3 py-2 text-center">
            <p className="text-lg font-bold text-amber-400">{dynamicSqlCount}</p>
            <p className="text-[10px] text-slate-500">동적 SQL</p>
          </div>
          <div className="bg-red-900/20 rounded-lg border border-red-700/30 px-3 py-2 text-center">
            <p className="text-lg font-bold text-red-400">{writeEndpoints}</p>
            <p className="text-[10px] text-slate-500">쓰기 엔드포인트</p>
          </div>
        </div>

        {hotspots.length > 0 && (
          <div>
            <p className="text-[10px] font-medium text-slate-400 mb-1.5">🔥 복잡도 상위 엔드포인트</p>
            <div className="space-y-0.5">
              {hotspots.slice(0, 5).map(({ ep, sqlCount, tableCount }, i) => (
                <div key={i} className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-600 w-4 text-right shrink-0">{i + 1}.</span>
                  <span className="font-mono text-slate-300 flex-1 truncate min-w-0">{ep.url}</span>
                  <span className="text-slate-500 shrink-0">{sqlCount} SQL</span>
                  <span className="text-slate-600 shrink-0">{tableCount} 테이블</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* AI 현대화 가이드 */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="flex items-center gap-2 mb-4">
          <p className="text-xs font-semibold text-slate-300">🤖 AI 현대화 가이드</p>
          {fromCache && (
            <span className="text-[10px] px-2 py-0.5 bg-emerald-900/30 text-emerald-400 border border-emerald-700/30 rounded">
              ✓ 저장됨
            </span>
          )}
          <div className="ml-auto flex gap-2">
            {status === 'idle' && (
              <button
                onClick={generate}
                className="px-3 py-1.5 text-xs bg-violet-900/40 hover:bg-violet-800/50 text-violet-400 border border-violet-700/40 rounded-lg transition-colors"
              >
                🤖 AI 분석 시작
              </button>
            )}
            {status === 'done' && (
              <button
                onClick={regenerate}
                className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 border border-slate-600 rounded-lg transition-colors"
              >
                재생성
              </button>
            )}
            {status === 'generating' && (
              <button
                onClick={() => { abortRef.current?.abort(); setStatus('idle') }}
                className="px-3 py-1.5 text-xs bg-red-900/40 hover:bg-red-800/50 text-red-400 border border-red-700/40 rounded-lg transition-colors"
              >
                중지
              </button>
            )}
          </div>
        </div>

        {status === 'idle' && (
          <div className="flex flex-col items-center justify-center py-16 text-slate-600 gap-3">
            <span className="text-4xl opacity-20">🤖</span>
            <p className="text-sm">AI 분석을 시작하면 현대화 로드맵을 생성합니다</p>
            <p className="text-xs text-slate-700">Ollama 모델이 시스템 전체를 분석하여 개선 방향을 제시합니다</p>
          </div>
        )}

        {status === 'generating' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2 h-2 bg-violet-400 rounded-full animate-pulse" />
              <span className="text-xs text-violet-400">AI 분석 중...</span>
            </div>
            {streaming && (
              <pre className="text-[10px] text-slate-500 bg-slate-800/40 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-48">
                {streaming}
              </pre>
            )}
          </div>
        )}

        {status === 'error' && (
          <div className="bg-red-900/20 border border-red-700/40 rounded-lg p-4 text-sm text-red-300">
            <p className="font-medium mb-1">오류 발생</p>
            <p className="text-xs text-red-400">{errorMsg}</p>
            <button
              onClick={generate}
              className="mt-3 px-3 py-1.5 text-xs bg-red-900/40 hover:bg-red-800/50 text-red-300 border border-red-700/40 rounded-lg transition-colors"
            >
              재시도
            </button>
          </div>
        )}

        {status === 'done' && guide && (
          <div className="space-y-5">
            {/* 전체 평가 */}
            <div className="bg-slate-800/50 rounded-xl border border-slate-700/50 p-4">
              <p className="text-[10px] text-slate-500 mb-1.5">종합 평가</p>
              <p className="text-sm text-slate-200 leading-relaxed">{guide.overall_assessment}</p>
            </div>

            {/* 기술 부채 */}
            {guide.technical_debt?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">⚠️ 기술 부채 ({guide.technical_debt.length}건)</p>
                <div className="space-y-2">
                  {guide.technical_debt.map((debt, i) => (
                    <div key={i} className="bg-slate-800/40 rounded-lg border border-slate-700/40 p-3">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${severityColor(debt.severity)}`}>
                          {debt.severity}
                        </span>
                        <span className="text-xs text-slate-200 font-medium">{debt.issue}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{debt.recommendation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 현대화 로드맵 */}
            {guide.modernization_roadmap?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">🗺️ 현대화 로드맵</p>
                <div className="space-y-3">
                  {guide.modernization_roadmap.map((ph, i) => (
                    <div key={i} className="bg-slate-800/40 rounded-lg border border-slate-700/40 p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-[10px] px-2 py-0.5 bg-violet-900/50 text-violet-300 border border-violet-700/40 rounded font-bold shrink-0">
                          {ph.phase}
                        </span>
                        <span className="text-xs text-slate-200 font-medium">{ph.title}</span>
                      </div>
                      <ul className="space-y-1">
                        {ph.actions?.map((action, j) => (
                          <li key={j} className="flex items-start gap-1.5 text-[11px] text-slate-400">
                            <span className="text-violet-600 shrink-0 mt-0.5">•</span>
                            {action}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Wins + Risks 나란히 */}
            <div className="grid grid-cols-2 gap-3">
              {guide.quick_wins?.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-2">⚡ 즉시 개선 가능</p>
                  <div className="bg-emerald-900/20 rounded-lg border border-emerald-700/30 p-3 h-full">
                    <ul className="space-y-1.5">
                      {guide.quick_wins.map((win, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-[11px] text-emerald-300">
                          <span className="text-emerald-500 shrink-0 mt-0.5">✓</span>
                          {win}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              {guide.risks?.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-400 mb-2">⚠️ 위험 요소</p>
                  <div className="bg-red-900/10 rounded-lg border border-red-700/20 p-3 h-full">
                    <ul className="space-y-1.5">
                      {guide.risks.map((risk, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-[11px] text-red-300">
                          <span className="text-red-500 shrink-0 mt-0.5">!</span>
                          {risk}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
