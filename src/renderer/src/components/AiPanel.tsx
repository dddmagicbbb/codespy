import { useState, useRef, useEffect } from 'react'

interface AiAnalysis {
  purpose?: string
  tables_desc?: Record<string, string>
  risks?: string[]
  optimization?: string[]
  dynamic_risk?: string
}

interface Props {
  sql: string
  context: string
  ollamaUrl: string
  ollamaModel: string
  onClose: () => void
}

const SYSTEM_PROMPT = `당신은 Oracle SQL 전문가입니다.
주어진 SQL을 분석하여 반드시 아래 JSON 형식으로만 응답하세요.
다른 텍스트는 절대 포함하지 마세요.

{
  "purpose": "SQL의 비즈니스 목적 (1~2문장)",
  "tables_desc": { "테이블명": "테이블 역할 설명" },
  "risks": ["리스크 항목 1", "리스크 항목 2"],
  "optimization": ["최적화 권고 1", "최적화 권고 2"],
  "dynamic_risk": "동적 SQL의 경우 주의사항 (없으면 null)"
}`

export default function AiPanel({ sql, context, ollamaUrl, ollamaModel, onClose }: Props) {
  const [streaming, setStreaming] = useState(false)
  const [rawText, setRawText]     = useState('')
  const [analysis, setAnalysis]   = useState<AiAnalysis | null>(null)
  const [error, setError]         = useState<string | null>(null)
  const abortRef                  = useRef<AbortController | null>(null)

  const run = async () => {
    if (!ollamaModel || ollamaModel === 'none') {
      setError('설정에서 Ollama 모델을 선택해주세요.')
      return
    }
    setStreaming(true)
    setRawText('')
    setAnalysis(null)
    setError(null)

    const ctrl = new AbortController()
    abortRef.current = ctrl

    const userPrompt = JSON.stringify({
      sql: sql.slice(0, 2000),
      context,
      is_dynamic: sql.includes('[CONDITIONAL]'),
    }, null, 2)

    try {
      const res = await fetch(`${ollamaUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: ollamaModel,
          system: SYSTEM_PROMPT,
          prompt: userPrompt,
          stream: true,
          options: { temperature: 0.1, num_predict: 512 },
        }),
        signal: ctrl.signal,
      })

      if (!res.ok) {
        throw new Error(`Ollama 응답 오류: ${res.status} ${res.statusText}`)
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error('스트림을 읽을 수 없습니다.')

      const decoder = new TextDecoder()
      let accumulated = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split('\n').filter(Boolean)
        for (const line of lines) {
          try {
            const obj = JSON.parse(line)
            if (obj.response) {
              accumulated += obj.response
              setRawText(accumulated)
            }
          } catch { /* 불완전한 JSON 라인 무시 */ }
        }
      }

      // JSON 파싱 시도
      const jsonMatch = accumulated.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]) as AiAnalysis
          setAnalysis(parsed)
        } catch {
          // 파싱 실패 시 rawText 그대로 표시
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError(`분석 실패: ${(e as Error).message}`)
      }
    } finally {
      setStreaming(false)
    }
  }

  const stop = () => {
    abortRef.current?.abort()
    setStreaming(false)
  }

  // 마운트 시 자동 실행
  useEffect(() => { run() }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">

        {/* 헤더 */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-700/50 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-violet-600/30 border border-violet-500/40 flex items-center justify-center text-xs text-violet-300">
            AI
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">SQL AI 분석</p>
            <p className="text-[10px] text-slate-500 truncate">{context}</p>
          </div>
          <div className="flex gap-2 shrink-0">
            {streaming ? (
              <button id="btn-ai-stop" onClick={stop}
                className="px-2.5 py-1 text-xs bg-red-900/40 text-red-400 border border-red-700/40 rounded-lg hover:bg-red-800/50 transition-colors">
                중단
              </button>
            ) : (
              <button id="btn-ai-retry" onClick={run}
                className="px-2.5 py-1 text-xs bg-violet-900/40 text-violet-400 border border-violet-700/40 rounded-lg hover:bg-violet-800/50 transition-colors">
                재분석
              </button>
            )}
            <button id="btn-ai-close" onClick={onClose}
              className="px-2.5 py-1 text-xs bg-slate-700 text-slate-300 rounded-lg hover:bg-slate-600 transition-colors">
              닫기
            </button>
          </div>
        </div>

        {/* SQL 미리보기 */}
        <div className="px-5 py-3 border-b border-slate-700/50 shrink-0 bg-slate-950/50">
          <pre className="text-[11px] text-emerald-300 font-mono whitespace-pre-wrap line-clamp-4 overflow-hidden">
            {sql.slice(0, 300)}{sql.length > 300 ? '\n...' : ''}
          </pre>
        </div>

        {/* 결과 */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="bg-red-900/30 border border-red-700/40 rounded-lg p-3 text-sm text-red-300">{error}</div>
          )}

          {streaming && !analysis && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-violet-400">
                <span className="w-3 h-3 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                {ollamaModel} 분석 중...
              </div>
              <pre className="text-[11px] text-slate-400 font-mono whitespace-pre-wrap bg-slate-800/40 rounded-lg p-3 max-h-40 overflow-y-auto">
                {rawText || '응답 대기 중...'}
              </pre>
            </div>
          )}

          {analysis && (
            <div className="space-y-4">
              {/* 목적 */}
              {analysis.purpose && (
                <div className="bg-slate-800/50 rounded-xl border border-slate-700/50 p-4">
                  <p className="text-[10px] text-slate-500 font-medium mb-1.5">📌 SQL 목적</p>
                  <p className="text-sm text-slate-200 leading-relaxed">{analysis.purpose}</p>
                </div>
              )}

              {/* 테이블 설명 */}
              {analysis.tables_desc && Object.keys(analysis.tables_desc).length > 0 && (
                <div className="bg-slate-800/50 rounded-xl border border-slate-700/50 p-4">
                  <p className="text-[10px] text-slate-500 font-medium mb-2">💾 테이블 역할</p>
                  <div className="space-y-1.5">
                    {Object.entries(analysis.tables_desc).map(([t, d]) => (
                      <div key={t} className="flex gap-3">
                        <span className="text-xs font-mono text-indigo-300 shrink-0 w-36 truncate">{t}</span>
                        <span className="text-xs text-slate-400">{d}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 리스크 */}
              {analysis.risks && analysis.risks.length > 0 && (
                <div className="bg-red-900/20 rounded-xl border border-red-700/30 p-4">
                  <p className="text-[10px] text-red-400 font-medium mb-2">⚠️ 리스크</p>
                  <ul className="space-y-1">
                    {analysis.risks.map((r, i) => (
                      <li key={i} className="text-xs text-red-300 flex gap-2">
                        <span className="text-red-500 shrink-0">•</span>
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 최적화 권고 */}
              {analysis.optimization && analysis.optimization.length > 0 && (
                <div className="bg-emerald-900/20 rounded-xl border border-emerald-700/30 p-4">
                  <p className="text-[10px] text-emerald-400 font-medium mb-2">✨ 최적화 권고</p>
                  <ul className="space-y-1">
                    {analysis.optimization.map((o, i) => (
                      <li key={i} className="text-xs text-emerald-300 flex gap-2">
                        <span className="text-emerald-500 shrink-0">→</span>
                        {o}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 동적 SQL 주의사항 */}
              {analysis.dynamic_risk && analysis.dynamic_risk !== 'null' && (
                <div className="bg-amber-900/20 rounded-xl border border-amber-700/30 p-4">
                  <p className="text-[10px] text-amber-400 font-medium mb-1.5">🔀 동적 SQL 주의</p>
                  <p className="text-xs text-amber-300">{analysis.dynamic_risk}</p>
                </div>
              )}

              {/* 모델 정보 */}
              <p className="text-[10px] text-slate-600 text-right">
                분석 모델: {ollamaModel}
              </p>
            </div>
          )}

          {/* Ollama 미실행 안내 */}
          {!streaming && !analysis && !error && (
            <div className="flex flex-col items-center justify-center py-8 text-slate-600 gap-3">
              <span className="text-3xl">🤖</span>
              <p className="text-sm">분석을 시작하려면 재분석 버튼을 누르세요.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
