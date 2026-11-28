import { useState } from 'react'
import SettingsPanel from './components/SettingsPanel'
import ProgressView from './components/ProgressView'
import ResultView from './components/ResultView'
import HistoryPanel from './components/HistoryPanel'

// ── 공유 타입 정의 ────────────────────────────────────────────────────────────
export type AppView = 'settings' | 'analyzing' | 'result' | 'history'

export interface AppSettings {
  sourceFolder: string
  ollamaUrl: string
  ollamaModel: string
}

export interface ServiceInfo {
  bean_name: string
  method_name: string
  sql_patterns: Record<string, unknown>[]
}

export interface Endpoint {
  url: string
  http_methods: string[]
  controller_class: string
  controller_method: string
  controller_file: string
  jsp_refs: Record<string, unknown>[]
  services: ServiceInfo[]
  tables: string[]
}

// ── WebSquare 화면 분석 타입 ──────────────────────────────────────────────────

export interface WsColumn {
  id: string
  name: string
  data_type: string
}

export interface WsDataList {
  id: string
  columns: WsColumn[]
}

export interface WsSubmission {
  sub_id:      string
  action_url:  string
  method:      string
  ref_data:    string
  target_data: string
}

export interface WsComponent {
  comp_type:    string   // 'button' | 'gridView'
  comp_id:      string
  label:        string
  data_list:    string
  on_click:     string
  grid_headers?: string[]
}

export interface WsEventHandler {
  fn_name:          string
  submission_calls: string[]
  raw_code:         string
}

export interface WsEventFlow {
  trigger_id:    string
  trigger_label: string
  fn_name:       string
  submission_id: string
  url:           string
  method:        string
}

export interface WsScreen {
  file_path:      string
  file_name:      string
  screen_title:   string
  screen_type:    string
  submissions:    WsSubmission[]
  data_lists:     WsDataList[]
  components:     WsComponent[]
  event_handlers: WsEventHandler[]
  event_flows:    WsEventFlow[]
}

// ── MiPlatform 화면 기준 분석 타입 ────────────────────────────────────────────

export interface MipSql {
  sql_id:      string
  source_type: string                  // 'MyBatis' | 'INLINE'
  dml_type:    string
  tables:      string[]
  table_ops:   Record<string, string>  // { TB_CUST: 'U', TB_ORDER: 'R' }
  raw_sql:     string
  source_file: string
  line_no:     number
  call:        string
  found:       boolean
  path:        string[]                // Controller.method > ServiceImpl.method > Dao.method
}

export interface MipTraceNode {
  layer:      string                   // Controller | Service | DAO | JSP | Class
  class_name: string
  method:     string
  file:       string
  line_no:    number
  children:   MipTraceNode[]
  sqls:       Omit<MipSql, 'path'>[]
}

export interface MipServer {
  kind:             'CONTROLLER' | 'JSP' | 'UNRESOLVED'
  reason?:          string
  entry?:           string
  entry_file?:      string
  url_pattern?:     string
  server_datasets?: string[]
  tree?:            MipTraceNode
  sqls?:            MipSql[]
}

export interface MipDsMapping {
  client:       string
  server:       string
  updated_only: boolean
}

export interface MipTrigger {
  comp_id:   string
  comp_type: string
  event:     string
  handler:   string
  path:      string[]
}

export interface MipTransaction {
  svc_id:        string
  url:           string
  full_url:      string
  server_path:   string
  url_resolved:  boolean
  in_datasets:   MipDsMapping[]
  out_datasets:  MipDsMapping[]
  args:          string
  callback:      string
  is_save:       boolean
  via:           string[]
  fn_name:       string
  line_no:       number
  triggers:      MipTrigger[]
  server:        MipServer
  crud:          Record<string, string>
}

export interface MipLink {
  method:        'Open' | 'Dialog'
  target_url:    string
  target_file:   string
  target_screen: string
  menu_id:       string
  args:          string[]
  via:           string[]
  fn_name:       string
  path:          string[]
  trigger:       Omit<MipTrigger, 'path'> | null
  line_no:       number
}

export interface MipScreen {
  screen_id:   string
  title:       string
  file_path:   string
  file_name:   string
  screen_url:  string
  menu_id:     string
  menu_name:   string
  is_popup:    boolean
  includes:    { include: string; file: string }[]
  datasets:    { id: string; columns: { id: string; type: string; size: string }[] }[]
  components:  { comp_type: string; comp_id: string; label: string; bind_dataset: string; grid_headers: string[]; line_no: number }[]
  event_bindings: { comp_id: string; comp_type: string; event: string; handler: string; line_no: number; handler_found?: boolean }[]
  functions:   { name: string; params: string[]; line_no: number; calls: string[] }[]
  transactions: MipTransaction[]
  links:       MipLink[]
  crud:        Record<string, string>
}

export interface MipResult {
  prefixes: { id: string; type: string; url: string; dir: string; typedef_dir: string }[]
  menus:    { menu_id: string; menu_name: string; screen_url: string; file: string; sources: string[] }[]
  screens:  MipScreen[]
  links:    (MipLink & { from_screen: string })[]
  crud_matrix: {
    tables: string[]
    rows:   { screen_id: string; title: string; cells: Record<string, string> }[]
  }
  unresolved: { screen: string; type: string; value: string; reason?: string }[]
  summary: Record<string, number>
}

export interface AnalysisResult {
  phase: number
  status: string
  source_dir?: string
  elapsed_seconds?: number
  java_summary?: Record<string, number>
  jsp_url_count?: number
  websquare_url_count?: number
  mybatis_sql_count?: number
  controller_count?: number
  websquare_screens?: WsScreen[]
  miplatform_url_count?: number
  miplatform?: MipResult | null
  chain: {
    summary: Record<string, number>
    endpoints: Endpoint[]
    unmatched_jsp_urls: Record<string, unknown>[]
    unmatched_controllers: Record<string, unknown>[]
  }
}

// ─────────────────────────────────────────────────────────────────────────────
export default function App() {
  const [view, setView]           = useState<AppView>('settings')
  const [settings, setSettings]   = useState<AppSettings>({
    sourceFolder: '',
    ollamaUrl:    'http://localhost:11434',
    ollamaModel:  '',
  })
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  // 이력 캐시 로드 시 사용 — ProgressView에 "load" 모드 전달
  const [loadingFromCache, setLoadingFromCache] = useState(false)

  const handleAnalysisComplete = async (result: AnalysisResult) => {
    setAnalysisResult(result)
    setView('result')

    // 분석 완료 시 이력에 저장
    if (result.status === 'SUCCESS' && result.source_dir) {
      const folder_name = result.source_dir.replace(/\\/g, '/').split('/').pop() ?? result.source_dir
      const entry: HistoryEntry = {
        source_dir:          result.source_dir,
        folder_name,
        analyzed_at:         new Date().toISOString(),
        summary: {
          total_endpoints:    result.chain.summary['total_endpoints']    ?? 0,
          endpoints_with_sql: result.chain.summary['endpoints_with_sql'] ?? 0,
          unique_tables:      result.chain.summary['unique_tables']       ?? 0,
        },
        mybatis_sql_count:   result.mybatis_sql_count   ?? 0,
        websquare_url_count: result.websquare_url_count ?? 0,
        jsp_url_count:       result.jsp_url_count       ?? 0,
        controller_count:    result.controller_count    ?? 0,
      }
      await window.electronAPI.historyAdd(entry)
    }
  }

  const handleLoadFromHistory = (entry: HistoryEntry) => {
    setSettings(prev => ({ ...prev, sourceFolder: entry.source_dir }))
    setLoadingFromCache(true)
    setView('analyzing')
  }

  const handleReanalyze = (sourceDir: string) => {
    setSettings(prev => ({ ...prev, sourceFolder: sourceDir }))
    setLoadingFromCache(false)
    setView('analyzing')
  }

  // 분석 결과 + AI 사양서(localStorage) → .codespy 파일로 저장
  const handleSaveResult = async () => {
    if (!analysisResult) return
    const specs: Record<string, unknown> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith('codespy_spec_')) {
        try { specs[key] = JSON.parse(localStorage.getItem(key) ?? '') } catch { /* skip */ }
      }
    }
    const folderName = (analysisResult.source_dir ?? '')
      .replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? 'result'
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const defaultName = `codespy_result_${folderName}_${today}.codespy`
    const payload = JSON.stringify({ version: '1.0', saved_at: new Date().toISOString(), result: analysisResult, specs }, null, 2)
    await window.electronAPI.saveResult(payload, defaultName)
  }

  // .codespy 파일 열기 → 결과 복원
  const handleOpenResult = async () => {
    const raw = await window.electronAPI.openResult()
    if (!raw) return
    try {
      const payload = JSON.parse(raw) as { version: string; result: AnalysisResult; specs?: Record<string, unknown> }
      // AI 사양서 localStorage 복원
      if (payload.specs) {
        for (const [key, val] of Object.entries(payload.specs)) {
          try { localStorage.setItem(key, JSON.stringify(val)) } catch { /* skip */ }
        }
      }
      setAnalysisResult(payload.result)
      setView('result')
    } catch {
      alert('파일을 읽을 수 없습니다. 올바른 CODESPY 결과 파일인지 확인하세요.')
    }
  }

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-100">

      {/* ── 헤더 ── */}
      <header className="flex items-center px-6 py-3 bg-slate-800 border-b border-slate-700 shrink-0 select-none">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-bold text-xs text-white tracking-tight">
            CS
          </div>
          <div>
            <h1 className="text-sm font-bold text-white tracking-widest uppercase">CODESPY</h1>
            <p className="text-xs text-slate-400 leading-none">Legacy System Analyzer v1.0.0</p>
          </div>
        </div>

        {/* 탭 네비게이션 */}
        <nav className="ml-8 flex gap-1">
          <NavTab id="nav-settings" active={view === 'settings'} onClick={() => setView('settings')}>
            설정
          </NavTab>
          <NavTab id="nav-history" active={view === 'history'} onClick={() => setView('history')}>
            분석 이력
          </NavTab>
          <NavTab
            id="nav-result"
            active={view === 'result'}
            onClick={() => analysisResult && setView('result')}
            disabled={!analysisResult}
            title={analysisResult ? '분석 결과 보기' : '분석을 먼저 실행하세요'}
          >
            결과 보기
            {analysisResult && (
              <span className="ml-1.5 text-[9px] bg-blue-600 text-white px-1 py-0.5 rounded">
                {analysisResult.chain.endpoints.length}
              </span>
            )}
          </NavTab>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {view === 'analyzing' && (
            <span className="text-[10px] text-blue-400 animate-pulse">
              {loadingFromCache ? '● 캐시 로드 중' : '● Phase 3 실행 중'}
            </span>
          )}
          <button
            onClick={handleOpenResult}
            title="저장된 .codespy 파일을 열어 결과를 복원합니다"
            className="px-3 py-1 text-xs rounded-md font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-700 transition-colors"
          >
            결과 열기
          </button>
          {analysisResult && (
            <button
              onClick={handleSaveResult}
              title="현재 분석 결과를 .codespy 파일로 저장합니다"
              className="px-3 py-1 text-xs rounded-md font-medium text-emerald-400 hover:text-emerald-300 hover:bg-slate-700 transition-colors"
            >
              결과 저장
            </button>
          )}
          <span className="text-xs text-slate-600">내담씨앤씨 ICT사업부</span>
        </div>
      </header>

      {/* ── 메인 컨텐츠 ── */}
      <main className="flex-1 overflow-hidden">
        {view === 'settings' && (
          <SettingsPanel
            settings={settings}
            onSettingsChange={setSettings}
            onStartAnalysis={() => { setLoadingFromCache(false); setView('analyzing') }}
          />
        )}

        {view === 'history' && (
          <HistoryPanel
            onLoad={handleLoadFromHistory}
            onReanalyze={handleReanalyze}
          />
        )}

        {view === 'analyzing' && (
          <ProgressView
            settings={settings}
            cacheOnly={loadingFromCache}
            onComplete={(result) => { setLoadingFromCache(false); handleAnalysisComplete(result) }}
            onCancel={() => { setLoadingFromCache(false); setView('settings') }}
          />
        )}

        {view === 'result' && analysisResult && (
          <ResultView
            result={analysisResult}
            settings={settings}
            onBack={() => setView('settings')}
          />
        )}
      </main>
    </div>
  )
}

function NavTab({
  id, active, disabled, title, onClick, children
}: {
  id?: string
  active: boolean
  disabled?: boolean
  title?: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      id={id}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
        active
          ? 'bg-slate-700 text-white'
          : disabled
            ? 'text-slate-600 cursor-not-allowed'
            : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
    </button>
  )
}
