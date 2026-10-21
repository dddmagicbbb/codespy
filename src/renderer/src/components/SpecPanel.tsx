import { useState, useRef, useEffect, useMemo } from 'react'
import type { Endpoint, AppSettings } from '../App'

// ── AI 응답 구조 ──────────────────────────────────────────────────────────────
interface ProgramSpec {
  program_name: string
  function_summary: string
  input_params: { name: string; type: string; description: string }[]
  processing_steps: string[]
  db_operations: { table: string; operation: string; description: string }[]
  output_format: string
  notes: string[]
}

interface Props {
  ep: Endpoint
  settings: AppSettings
}

const SYSTEM_PROMPT = `당신은 Java/Spring 레거시 웹 애플리케이션 분석 전문가입니다.
주어진 엔드포인트 정보를 바탕으로 프로그램 사양서를 작성하세요.
반드시 아래 JSON 형식으로만 응답하고, 다른 텍스트는 절대 포함하지 마세요.

{
  "program_name": "프로그램 기능명 (한글, 간결하게)",
  "function_summary": "이 엔드포인트의 비즈니스 기능 요약 (2~3문장)",
  "input_params": [
    { "name": "파라미터명", "type": "데이터타입", "description": "역할 설명" }
  ],
  "processing_steps": [
    "1단계: 처리 내용",
    "2단계: 처리 내용"
  ],
  "db_operations": [
    { "table": "테이블명", "operation": "SELECT|INSERT|UPDATE|DELETE", "description": "처리 내용" }
  ],
  "output_format": "응답 형식 및 데이터 구조 설명",
  "notes": ["특이사항 또는 주의사항"]
}`

// ── localStorage 키 ───────────────────────────────────────────────────────────
function makeKey(sourceFolder: string, ep: Endpoint): string {
  const raw = `${sourceFolder}::${ep.controller_class}::${ep.controller_method}`
  return `codespy_spec_${raw.replace(/[^\w]/g, '_')}`
}

function loadSaved(key: string): ProgramSpec | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as ProgramSpec) : null
  } catch {
    return null
  }
}

function saveToDisk(key: string, spec: ProgramSpec): void {
  try { localStorage.setItem(key, JSON.stringify(spec)) } catch { /* 저장 공간 부족 시 무시 */ }
}

function removeFromDisk(key: string): void {
  try { localStorage.removeItem(key) } catch { /* 무시 */ }
}

// ── 프롬프트 구성 ─────────────────────────────────────────────────────────────
function buildPrompt(ep: Endpoint): string {
  const sqls = ep.services.flatMap(svc =>
    svc.sql_patterns.map(sql => ({
      service: `${svc.bean_name}.${svc.method_name}()`,
      dml: ((sql as Record<string, unknown>).raw_sql as string ?? '').trim().split(/\s+/)[0]?.toUpperCase(),
      tables: (sql as Record<string, unknown>).tables as string[] ?? [],
      sql: ((sql as Record<string, unknown>).raw_sql as string ?? '').slice(0, 400),
      pattern_type: (sql as Record<string, unknown>).pattern_type as string ?? '',
    }))
  )

  return JSON.stringify({
    url: ep.url,
    http_methods: ep.http_methods,
    controller: `${ep.controller_class}.${ep.controller_method}()`,
    file: ep.controller_file,
    tables: ep.tables ?? [],
    services: ep.services.map(s => `${s.bean_name}.${s.method_name}()`),
    sql_count: sqls.length,
    sqls,
    jsp_refs: (ep.jsp_refs ?? []).slice(0, 5).map(r => (r as Record<string, unknown>).file),
  }, null, 2)
}

function dmlBadge(op: string) {
  const colors: Record<string, string> = {
    SELECT: 'bg-blue-900/50 text-blue-300 border-blue-700/40',
    INSERT: 'bg-emerald-900/50 text-emerald-300 border-emerald-700/40',
    UPDATE: 'bg-amber-900/50 text-amber-300 border-amber-700/40',
    DELETE: 'bg-red-900/50 text-red-300 border-red-700/40',
  }
  return colors[op.toUpperCase()] ?? 'bg-slate-700 text-slate-300 border-slate-600'
}

// ── 메인 컴포넌트 ─────────────────────────────────────────────────────────────
export default function SpecPanel({ ep, settings }: Props) {
  const cacheKey = useMemo(
    () => makeKey(settings.sourceFolder, ep),
    [settings.sourceFolder, ep.controller_class, ep.controller_method]
  )

  const [status, setStatus]   = useState<'idle' | 'loading' | 'done' | 'error'>('idle')
  const [spec, setSpec]       = useState<ProgramSpec | null>(null)
  const [rawText, setRawText] = useState('')
  const [error, setError]     = useState<string | null>(null)
  const abortRef              = useRef<AbortController | null>(null)

  // 엔드포인트(또는 캐시키) 변경 시 → 저장된 사양서 먼저 로드
  useEffect(() => {
    abortRef.current?.abort()
    setRawText('')
    setError(null)

    const saved = loadSaved(cacheKey)
    if (saved) {
      setSpec(saved)
      setStatus('done')
    } else {
      setSpec(null)
      setStatus('idle')
    }
  }, [cacheKey])

  const generate = async () => {
    if (!settings.ollamaModel || settings.ollamaModel === 'none') {
      setError('설정에서 Ollama 모델을 선택해주세요.')
      setStatus('error')
      return
    }

    setStatus('loading')
    setRawText('')
    setError(null)

    const ctrl = new AbortController()
    abortRef.current = ctrl

    try {
      const res = await fetch(`${settings.ollamaUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: settings.ollamaModel,
          system: SYSTEM_PROMPT,
          prompt: buildPrompt(ep),
          stream: true,
          options: { temperature: 0.2, num_predict: 1024 },
        }),
        signal: ctrl.signal,
      })

      if (!res.ok) throw new Error(`Ollama 오류: ${res.status} ${res.statusText}`)

      const reader = res.body?.getReader()
      if (!reader) throw new Error('스트림을 읽을 수 없습니다.')

      const decoder = new TextDecoder()
      let accumulated = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const lines = decoder.decode(value, { stream: true }).split('\n').filter(Boolean)
        for (const line of lines) {
          try {
            const obj = JSON.parse(line)
            if (obj.response) { accumulated += obj.response; setRawText(accumulated) }
          } catch { /* 불완전한 JSON 라인 무시 */ }
        }
      }

      const match = accumulated.match(/\{[\s\S]*\}/)
      if (match) {
        const parsed = JSON.parse(match[0]) as ProgramSpec
        setSpec(parsed)
        setStatus('done')
        saveToDisk(cacheKey, parsed)   // 자동 저장
      } else {
        throw new Error('AI 응답에서 JSON을 파싱할 수 없습니다.')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError((e as Error).message)
        setStatus('error')
      }
    }
  }

  const regenerate = () => {
    removeFromDisk(cacheKey)
    setSpec(null)
    generate()
  }

  const stop = () => {
    abortRef.current?.abort()
    setStatus('idle')
  }

  const copyToClipboard = () => {
    if (!spec) return
    navigator.clipboard.writeText(formatSpecAsText(spec, ep)).catch(() => {})
  }

  // ── 렌더링 ────────────────────────────────────────────────────────────────
  if (status === 'idle' || (status === 'error' && !spec)) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 py-12">
        {error && (
          <div className="bg-red-900/30 border border-red-700/40 rounded-lg px-4 py-2 text-xs text-red-300 max-w-sm text-center">
            {error}
          </div>
        )}
        <div className="w-12 h-12 rounded-2xl bg-violet-900/30 border border-violet-700/40 flex items-center justify-center text-violet-400 text-lg">
          AI
        </div>
        <div className="text-center">
          <p className="text-sm text-slate-300 font-medium mb-1">프로그램 사양서 AI 생성</p>
          <p className="text-xs text-slate-500">엔드포인트 정보를 분석하여 사양서를 자동 작성합니다</p>
        </div>
        <button
          onClick={generate}
          className="px-5 py-2 bg-violet-700 hover:bg-violet-600 text-white text-sm font-medium rounded-lg transition-colors"
        >
          사양서 생성
        </button>
        <p className="text-[10px] text-slate-600">모델: {settings.ollamaModel || '(미설정)'}</p>
      </div>
    )
  }

  if (status === 'loading') {
    return (
      <div className="flex flex-col h-full p-4 gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-3 h-3 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs text-violet-400">{settings.ollamaModel} 생성 중...</span>
          <button
            onClick={stop}
            className="ml-auto px-2.5 py-1 text-xs bg-red-900/40 text-red-400 border border-red-700/40 rounded-lg hover:bg-red-800/50 transition-colors"
          >
            중단
          </button>
        </div>
        <div className="flex-1 bg-slate-950 rounded-xl border border-slate-700/50 p-3 overflow-y-auto">
          <pre className="text-[11px] text-slate-400 font-mono whitespace-pre-wrap leading-5">
            {rawText || '응답 대기 중...'}
          </pre>
        </div>
      </div>
    )
  }

  if (!spec) return null

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* 툴바 */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-700/50 shrink-0 bg-slate-800/40">
        <span className="text-xs text-violet-400 font-medium">AI 생성 사양서</span>
        <span className="text-[10px] text-slate-600">— {settings.ollamaModel}</span>
        {/* 저장됨 표시 */}
        <span className="text-[10px] text-emerald-500 flex items-center gap-1">
          <span>✓</span> 저장됨
        </span>
        <div className="ml-auto flex gap-1.5">
          <button
            onClick={copyToClipboard}
            className="px-2.5 py-1 text-[10px] bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition-colors"
          >
            복사
          </button>
          <button
            onClick={regenerate}
            title="저장된 사양서를 삭제하고 AI로 재생성합니다"
            className="px-2.5 py-1 text-[10px] bg-violet-900/40 hover:bg-violet-800/50 text-violet-400 border border-violet-700/40 rounded-lg transition-colors"
          >
            재생성
          </button>
        </div>
      </div>

      <div className="flex-1 p-4 space-y-3 overflow-y-auto">

        {/* 프로그램명 + 기능 요약 */}
        <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
          <p className="text-base font-bold text-white mb-1">{spec.program_name}</p>
          <p className="text-xs text-slate-400 leading-relaxed">{spec.function_summary}</p>
        </div>

        {/* 입력 파라미터 */}
        {spec.input_params?.length > 0 && (
          <Section title="입력 파라미터" icon="📥">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] text-slate-600 border-b border-slate-700/50">
                  <th className="text-left pb-1.5 font-medium w-1/4">파라미터</th>
                  <th className="text-left pb-1.5 font-medium w-1/4">타입</th>
                  <th className="text-left pb-1.5 font-medium">설명</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/30">
                {spec.input_params.map((p, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-mono text-sky-300">{p.name}</td>
                    <td className="py-1.5 text-amber-300/80">{p.type}</td>
                    <td className="py-1.5 text-slate-400">{p.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {/* 처리 로직 */}
        {spec.processing_steps?.length > 0 && (
          <Section title="처리 로직" icon="⚙️">
            <ol className="space-y-1.5">
              {spec.processing_steps.map((step, i) => (
                <li key={i} className="flex gap-2.5 text-xs text-slate-400">
                  <span className="w-5 h-5 rounded-full bg-slate-700 text-slate-300 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{step.replace(/^\d+단계[:：\s]*/, '')}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {/* DB 처리 */}
        {spec.db_operations?.length > 0 && (
          <Section title="DB 처리" icon="💾">
            <div className="space-y-2">
              {spec.db_operations.map((op, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded border font-bold shrink-0 ${dmlBadge(op.operation)}`}>
                    {op.operation}
                  </span>
                  <span className="text-xs font-mono text-indigo-300 shrink-0 mt-0.5">{op.table}</span>
                  <span className="text-xs text-slate-500">{op.description}</span>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* 출력 형식 */}
        {spec.output_format && (
          <Section title="출력 형식" icon="📤">
            <p className="text-xs text-slate-400 leading-relaxed">{spec.output_format}</p>
          </Section>
        )}

        {/* 특이사항 */}
        {spec.notes?.length > 0 && spec.notes.some(n => n) && (
          <Section title="특이사항 / 주의사항" icon="⚠️" accent="amber">
            <ul className="space-y-1">
              {spec.notes.filter(Boolean).map((note, i) => (
                <li key={i} className="flex gap-2 text-xs text-amber-300/80">
                  <span className="text-amber-500 shrink-0">•</span>
                  {note}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </div>
  )
}

// ── 섹션 래퍼 ─────────────────────────────────────────────────────────────────
function Section({
  title, icon, accent = 'slate', children
}: {
  title: string
  icon: string
  accent?: 'slate' | 'amber'
  children: React.ReactNode
}) {
  const border = accent === 'amber' ? 'border-amber-700/30 bg-amber-900/10' : 'border-slate-700/50 bg-slate-800/40'
  return (
    <div className={`rounded-xl border p-4 ${border}`}>
      <p className="text-[10px] text-slate-500 font-medium mb-2.5">{icon} {title}</p>
      {children}
    </div>
  )
}

// ── 클립보드 텍스트 포맷 ──────────────────────────────────────────────────────
function formatSpecAsText(spec: ProgramSpec, ep: Endpoint): string {
  const lines: string[] = [
    `■ 프로그램 사양서`,
    ``,
    `프로그램명: ${spec.program_name}`,
    `URL: ${ep.url}  [${ep.http_methods.join(', ')}]`,
    `Controller: ${ep.controller_class}.${ep.controller_method}()`,
    ``,
    `【기능 요약】`,
    spec.function_summary,
    ``,
  ]

  if (spec.input_params?.length > 0) {
    lines.push(`【입력 파라미터】`)
    for (const p of spec.input_params) lines.push(`  - ${p.name} (${p.type}): ${p.description}`)
    lines.push(``)
  }

  if (spec.processing_steps?.length > 0) {
    lines.push(`【처리 로직】`)
    spec.processing_steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s.replace(/^\d+단계[:：\s]*/, '')}`))
    lines.push(``)
  }

  if (spec.db_operations?.length > 0) {
    lines.push(`【DB 처리】`)
    for (const op of spec.db_operations) lines.push(`  - [${op.operation}] ${op.table}: ${op.description}`)
    lines.push(``)
  }

  if (spec.output_format) {
    lines.push(`【출력 형식】`)
    lines.push(`  ${spec.output_format}`)
    lines.push(``)
  }

  if (spec.notes?.length > 0) {
    lines.push(`【특이사항】`)
    for (const n of spec.notes.filter(Boolean)) lines.push(`  • ${n}`)
  }

  return lines.join('\n')
}
