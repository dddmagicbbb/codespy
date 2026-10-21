import { useState, useEffect, useCallback } from 'react'
import type { AppSettings } from '../App'
import HelpPopup, { HelpButton } from './HelpPopup'

interface Props {
  settings: AppSettings
  onSettingsChange: (s: AppSettings) => void
  onStartAnalysis: () => void
}

type OllamaStatus = 'idle' | 'checking' | 'online' | 'offline'

export default function SettingsPanel({ settings, onSettingsChange, onStartAnalysis }: Props) {
  const [models, setModels] = useState<string[]>([])
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus>('idle')
  const [helpOpen, setHelpOpen] = useState(false)

  const fetchModels = useCallback(async (url: string) => {
    setOllamaStatus('checking')
    try {
      const res = await fetch(`${url}/api/tags`, {
        signal: AbortSignal.timeout(3000)
      })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const data = await res.json()
      const list: string[] = (data.models ?? []).map((m: { name: string }) => m.name)
      setModels(list)
      setOllamaStatus('online')
      // 현재 선택 모델이 목록에 없으면 첫 번째로 자동 선택
      if (list.length > 0 && !list.includes(settings.ollamaModel)) {
        onSettingsChange({ ...settings, ollamaUrl: url, ollamaModel: list[0] })
      }
    } catch {
      setModels([])
      setOllamaStatus('offline')
    }
  }, [settings, onSettingsChange])

  useEffect(() => {
    fetchModels(settings.ollamaUrl)
  }, []) // 최초 마운트 시 1회

  const handleSelectFolder = async () => {
    const folder = await window.electronAPI.openFolder()
    if (folder) onSettingsChange({ ...settings, sourceFolder: folder })
  }

  const handleUrlBlur = () => fetchModels(settings.ollamaUrl)

  const canStart = settings.sourceFolder.trim().length > 0

  return (
    <div className="h-full overflow-y-auto flex justify-center p-8">
      <div className="w-full max-w-2xl space-y-6">

        {/* 섹션 헤더 */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">분석 설정</h2>
            <p className="text-sm text-slate-400 mt-0.5">
              레거시 Java 프로젝트 소스 루트와 AI 옵션을 설정한 뒤 분석을 시작하세요.
            </p>
          </div>
          <HelpButton onClick={() => setHelpOpen(true)} />
        </div>
        {helpOpen && <HelpPopup topic="settings" onClose={() => setHelpOpen(false)} />}

        {/* 소스 폴더 */}
        <section className="bg-slate-800 rounded-xl p-5 border border-slate-700">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
            소스 루트 폴더
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={settings.sourceFolder}
              placeholder="분석할 Java 프로젝트 루트 폴더..."
              onClick={handleSelectFolder}
              className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-3 py-2.5 text-sm text-slate-300 placeholder-slate-500 cursor-pointer focus:outline-none focus:border-blue-500 transition-colors"
            />
            <button
              onClick={handleSelectFolder}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              폴더 선택
            </button>
          </div>
          {settings.sourceFolder && (
            <p className="mt-2 text-xs text-emerald-400 truncate">
              ✓ {settings.sourceFolder}
            </p>
          )}
        </section>

        {/* Ollama 설정 */}
        <section className="bg-slate-800 rounded-xl p-5 border border-slate-700">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Ollama AI 설정
            </h3>
            <OllamaStatusBadge status={ollamaStatus} onRetry={() => fetchModels(settings.ollamaUrl)} />
          </div>

          <div className="space-y-3">
            {/* Ollama URL */}
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">서버 URL</label>
              <input
                type="text"
                value={settings.ollamaUrl}
                onChange={(e) => onSettingsChange({ ...settings, ollamaUrl: e.target.value })}
                onBlur={handleUrlBlur}
                placeholder="http://localhost:11434"
                className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2.5 text-sm text-slate-300 focus:outline-none focus:border-blue-500 transition-colors"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                다른 PC 연결 시 IP 입력 예: <span className="text-slate-400 font-mono">http://192.168.1.100:11434</span>
              </p>
            </div>

            {/* 모델 드롭다운 */}
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">LLM 모델</label>
              {ollamaStatus === 'checking' ? (
                <div className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2.5 text-sm text-slate-500 flex items-center gap-2">
                  <span className="w-3 h-3 border-2 border-slate-500 border-t-blue-400 rounded-full animate-spin" />
                  모델 목록 조회 중...
                </div>
              ) : models.length > 0 ? (
                <select
                  value={settings.ollamaModel}
                  onChange={(e) => onSettingsChange({ ...settings, ollamaModel: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2.5 text-sm text-slate-300 focus:outline-none focus:border-blue-500 transition-colors"
                >
                  {models.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <div className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2.5 text-sm text-slate-500">
                  {ollamaStatus === 'offline' || ollamaStatus === 'idle'
                    ? 'Ollama 미연결 — AI 분석 기능 비활성화'
                    : '사용 가능한 모델 없음'}
                </div>
              )}
            </div>

            {ollamaStatus === 'offline' && (
              <div className="bg-amber-950/40 border border-amber-700/40 rounded-lg px-4 py-3 text-xs text-amber-300 leading-relaxed space-y-1.5">
                <p>Ollama에 연결할 수 없어 AI 분석 기능이 비활성화됩니다.</p>
                <p className="text-amber-400/70">
                  다른 PC의 Ollama 연결 시 해당 PC에서 아래 설정 필요:
                </p>
                <ul className="text-amber-400/60 space-y-0.5 pl-2">
                  <li>• 환경변수 <span className="font-mono">OLLAMA_HOST=0.0.0.0</span> 설정 후 Ollama 재시작</li>
                  <li>• 방화벽에서 포트 <span className="font-mono">11434</span> 허용</li>
                </ul>
              </div>
            )}

            {ollamaStatus === 'online' && models.length > 0 && (
              <div className="bg-emerald-950/40 border border-emerald-700/40 rounded-lg px-4 py-3 text-xs text-emerald-300">
                권장 모델: qwen2.5:14b · llama3.1:8b · mistral:7b
              </div>
            )}
          </div>
        </section>

        {/* 분석 옵션 (향후 확장) */}
        <section className="bg-slate-800 rounded-xl p-5 border border-slate-700">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">분석 옵션</h3>
          <div className="space-y-2">
            {[
              { label: 'Java Service 인라인 SQL 파싱 (패턴 1~4)', checked: true, disabled: false },
              { label: '상수 클래스 SQL 인덱싱 (패턴 5)', checked: true, disabled: false },
              { label: 'JdbcTemplate 호출 탐지 (패턴 6)', checked: true, disabled: false },
              { label: '메서드 분리 SQL 조합 (패턴 7 — Phase 2)', checked: false, disabled: true },
              { label: 'AI SQL 의미 분석 (Ollama 필요)', checked: ollamaStatus === 'online', disabled: ollamaStatus !== 'online' }
            ].map(({ label, checked, disabled }) => (
              <label key={label} className={`flex items-center gap-2.5 text-sm ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-default'}`}>
                <input
                  type="checkbox"
                  defaultChecked={checked}
                  disabled={disabled}
                  className="w-4 h-4 rounded accent-blue-500"
                  readOnly
                />
                <span className="text-slate-300">{label}</span>
                {disabled && <span className="text-xs text-slate-500 ml-1">(비활성)</span>}
              </label>
            ))}
          </div>
        </section>

        {/* 분석 시작 */}
        <div className="flex flex-col items-end gap-2">
          <button
            onClick={onStartAnalysis}
            disabled={!canStart}
            className="px-8 py-3 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-colors text-sm"
          >
            분석 시작 →
          </button>
          {!canStart && (
            <p className="text-xs text-slate-500">소스 루트 폴더를 선택하면 분석을 시작할 수 있습니다.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function OllamaStatusBadge({ status, onRetry }: { status: OllamaStatus; onRetry: () => void }) {
  const badges: Record<OllamaStatus, JSX.Element> = {
    idle: <span className="text-xs text-slate-500">미확인</span>,
    checking: (
      <span className="flex items-center gap-1.5 text-xs text-slate-400">
        <span className="w-2 h-2 rounded-full bg-slate-400 animate-pulse" />
        확인 중
      </span>
    ),
    online: (
      <span className="flex items-center gap-1.5 text-xs text-emerald-400">
        <span className="w-2 h-2 rounded-full bg-emerald-400" />
        연결됨
      </span>
    ),
    offline: (
      <button onClick={onRetry} className="flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 transition-colors">
        <span className="w-2 h-2 rounded-full bg-amber-400" />
        오프라인 — 재시도
      </button>
    )
  }
  return badges[status]
}
