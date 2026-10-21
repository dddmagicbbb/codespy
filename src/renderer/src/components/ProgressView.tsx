import { useState, useEffect, useRef } from 'react'
import type { AppSettings, AnalysisResult } from '../App'

// ── 단계 정의 ────────────────────────────────────────────────────────────────
const STEPS = [
  { key: 'SCAN',   label: '파일 스캔',          logPrefix: '[STEP 1' },
  { key: 'JAVA',   label: 'Java SQL 파싱',       logPrefix: '[STEP 2' },
  { key: 'JSP',    label: 'JSP URL 추출',        logPrefix: '[JSP]'   },
  { key: 'CTRL',   label: 'Controller 파싱',     logPrefix: '[CTRL]'  },
  { key: 'CHAIN',  label: '의존성 체인 연결',    logPrefix: '[STEP 5' },
]

interface Props {
  settings: AppSettings
  cacheOnly?: boolean
  onComplete: (result: AnalysisResult) => void
  onCancel: () => void
}

type RunState = 'running' | 'success' | 'error'

// stdout 버퍼에서 __CODESPY_JSON_START__ ~ __CODESPY_JSON_END__ 사이 JSON 추출
function extractJson(buf: string): AnalysisResult | null {
  const start = buf.indexOf('__CODESPY_JSON_START__')
  const end   = buf.indexOf('__CODESPY_JSON_END__')
  if (start < 0 || end < 0) return null
  try {
    const raw = buf.slice(start + '__CODESPY_JSON_START__'.length, end).trim()
    return JSON.parse(raw) as AnalysisResult
  } catch {
    return null
  }
}

// 진행 중인 단계 인덱스를 로그라인으로 추정
function detectStep(line: string): number {
  for (let i = STEPS.length - 1; i >= 0; i--) {
    if (line.includes(STEPS[i].logPrefix)) return i
  }
  return -1
}

// [PARSE] 75% (150/200) ... → 숫자 추출
function extractPct(line: string): number | null {
  const m = line.match(/(\d{1,3})%/)
  return m ? parseInt(m[1], 10) : null
}

export default function ProgressView({ settings, cacheOnly = false, onComplete, onCancel }: Props) {
  const [logs, setLogs]           = useState<string[]>([])
  const [runState, setRunState]   = useState<RunState>('running')
  const [stepIdx, setStepIdx]     = useState<number>(0)
  const [stepPct, setStepPct]     = useState<number>(0)
  const logEndRef                 = useRef<HTMLDivElement>(null)
  const rawBuf                    = useRef<string>('')

  const addLog = (chunk: string) => {
    rawBuf.current += chunk
    setLogs(prev => [...prev, chunk])

    // 현재 단계 & 진행률 파악
    const lines = chunk.split('\n')
    for (const line of lines) {
      const si = detectStep(line)
      if (si >= 0) setStepIdx(si)
      const pct = extractPct(line)
      if (pct !== null) setStepPct(pct)
    }
  }

  useEffect(() => {
    const args = cacheOnly
      ? ['--source', settings.sourceFolder, '--phase', 'load']
      : [
          '--source',     settings.sourceFolder,
          '--ollama-url', settings.ollamaUrl,
          '--model',      settings.ollamaModel || 'none',
          '--phase',      '3',
        ]

    const removeOut = window.electronAPI.onPythonStdout(addLog)
    const removeErr = window.electronAPI.onPythonStderr(d => addLog(`[STDERR] ${d}`))

    window.electronAPI.runPython(args)
      .then(() => {
        setRunState('success')
        setStepIdx(STEPS.length - 1)
        setStepPct(100)
        addLog(cacheOnly ? '\n✓ 캐시 로드 완료.\n' : '\n✓ Phase 3 분석 완료.\n')

        const parsed = extractJson(rawBuf.current)
        if (parsed) {
          setTimeout(() => onComplete(parsed), 1200)
        } else {
          setTimeout(() => onComplete({ phase: 3, status: 'SUCCESS', chain: { summary: {}, endpoints: [], unmatched_jsp_urls: [], unmatched_controllers: [] } } as AnalysisResult), 1200)
        }
      })
      .catch((err: Error) => {
        setRunState('error')
        addLog(`\n✗ 오류 발생:\n${err.message}\n`)
      })

    return () => { removeOut(); removeErr() }
  }, [])

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs])

  const handleCancel = async () => {
    await window.electronAPI.killPython()
    onCancel()
  }

  // 전체 진행률: 단계 * (100/STEPS.length) + 단계 내 진행률 / STEPS.length
  const overallPct = runState === 'success'
    ? 100
    : Math.min(99, Math.round((stepIdx / STEPS.length) * 100 + stepPct / STEPS.length))

  const stateColor = runState === 'running' ? 'text-blue-400'
    : runState === 'success'                ? 'text-emerald-400'
    :                                         'text-red-400'

  return (
    <div className="flex flex-col h-full p-6 gap-4 bg-slate-900">

      {/* ── 헤더 ── */}
      <div className="flex items-start justify-between shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {runState === 'running' && (
              <span className="w-3 h-3 border-2 border-blue-500 border-t-transparent rounded-full animate-spin shrink-0" />
            )}
            {runState === 'success' && <span className="text-emerald-400 text-lg">✓</span>}
            {runState === 'error'   && <span className="text-red-400   text-lg">✗</span>}
            <h2 className={`text-lg font-semibold ${stateColor}`}>
              {runState === 'running'
                ? (cacheOnly ? '캐시에서 결과 로드 중...' : 'Phase 3 분석 진행 중...')
                : runState === 'success' ? '완료 — 결과 화면으로 이동합니다'
                : '오류 발생'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 truncate max-w-2xl ml-5">
            {settings.sourceFolder}
          </p>
        </div>

        {runState === 'running' ? (
          <button
            id="btn-cancel-analysis"
            onClick={handleCancel}
            className="shrink-0 px-3 py-1.5 text-xs bg-red-900/40 hover:bg-red-800/50 text-red-400 hover:text-red-300 border border-red-700/40 rounded-lg transition-colors"
          >
            중단
          </button>
        ) : (
          <button
            id="btn-back-to-settings"
            onClick={onCancel}
            className="shrink-0 px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition-colors"
          >
            설정으로 돌아가기
          </button>
        )}
      </div>

      {/* ── 단계 진행 바 ── */}
      <div className="shrink-0 bg-slate-800/60 rounded-xl border border-slate-700/50 p-4">
        {/* 전체 진행률 */}
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-slate-400 font-medium">전체 진행률</span>
          <span className="text-xs font-mono text-slate-300">{overallPct}%</span>
        </div>
        <div className="h-2 bg-slate-700 rounded-full overflow-hidden mb-4">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              runState === 'success' ? 'bg-emerald-500'
              : runState === 'error' ? 'bg-red-500'
              : 'bg-blue-500'
            }`}
            style={{ width: `${overallPct}%` }}
          />
        </div>

        {/* 단계별 타임라인 */}
        <div className="flex items-center gap-0">
          {STEPS.map((step, i) => {
            const done    = i < stepIdx || runState === 'success'
            const current = i === stepIdx && runState === 'running'
            const error   = i === stepIdx && runState === 'error'
            return (
              <div key={step.key} className="flex items-center flex-1 min-w-0">
                <div className="flex flex-col items-center flex-1 min-w-0">
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all ${
                    done    ? 'bg-emerald-500 text-white'
                    : error   ? 'bg-red-500 text-white'
                    : current ? 'bg-blue-500 text-white ring-2 ring-blue-400/50 animate-pulse'
                    :           'bg-slate-700 text-slate-500'
                  }`}>
                    {done ? '✓' : error ? '✗' : i + 1}
                  </div>
                  <span className={`text-[10px] mt-1 text-center leading-tight truncate max-w-full px-1 ${
                    done || current ? 'text-slate-300' : 'text-slate-600'
                  }`}>
                    {step.label}
                  </span>
                </div>
                {i < STEPS.length - 1 && (
                  <div className={`h-px w-4 shrink-0 -mt-4 transition-colors ${
                    done ? 'bg-emerald-500' : 'bg-slate-700'
                  }`} />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── 로그 터미널 ── */}
      <div className="flex-1 bg-slate-950 rounded-xl border border-slate-700 overflow-hidden flex flex-col min-h-0">
        <div className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 border-b border-slate-700 shrink-0">
          <span className="w-3 h-3 rounded-full bg-red-500/60" />
          <span className="w-3 h-3 rounded-full bg-amber-500/60" />
          <span className="w-3 h-3 rounded-full bg-emerald-500/60" />
          <span className="ml-2 text-xs text-slate-500 font-mono">{cacheOnly ? 'codespy_engine — cache load' : 'codespy_engine — phase 3 stdout'}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4 font-mono text-xs text-slate-300 leading-5">
          {logs.length === 0 ? (
            <span className="text-slate-600">Python 엔진 초기화 중...</span>
          ) : (
            logs.map((chunk, i) => {
              // 로그 색상 구분
              const color = chunk.includes('[ERROR]') || chunk.includes('[STDERR]')  ? 'text-red-400'
                : chunk.includes('[WARN]')   ? 'text-amber-400'
                : chunk.includes('[INFO]') || chunk.includes('✓')  ? 'text-emerald-400'
                : chunk.includes('[STEP') || chunk.includes('CODESPY') ? 'text-blue-300'
                : 'text-slate-300'
              return (
                <span key={i} className={`whitespace-pre-wrap ${color}`}>
                  {chunk}
                </span>
              )
            })
          )}
          <div ref={logEndRef} />
        </div>
      </div>

      {/* ── 하단 상태 바 ── */}
      <div className="flex items-center gap-3 shrink-0 text-xs text-slate-500">
        <div className="flex-1 h-px bg-slate-800" />
        <span>
          {runState === 'running'
            ? (cacheOnly ? '캐시 로드 중...' : `${STEPS[stepIdx]?.label ?? ''} 처리 중...`)
            : runState === 'success'
            ? '완료 — 결과 화면으로 자동 이동합니다'
            : 'Python이 PATH에 설치되어 있는지 확인하세요'}
        </span>
      </div>
    </div>
  )
}
