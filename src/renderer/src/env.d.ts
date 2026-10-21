/// <reference types="vite/client" />

interface HistoryEntry {
  source_dir: string
  folder_name: string
  analyzed_at: string
  summary: { total_endpoints: number; endpoints_with_sql: number; unique_tables: number }
  mybatis_sql_count: number
  websquare_url_count: number
  jsp_url_count: number
  controller_count: number
}

interface ElectronAPI {
  openFolder: () => Promise<string | null>
  runPython: (args: string[]) => Promise<string>
  killPython: () => Promise<void>
  onPythonStdout: (callback: (data: string) => void) => () => void
  onPythonStderr: (callback: (data: string) => void) => () => void
  historyGetAll: () => Promise<HistoryEntry[]>
  historyAdd: (entry: HistoryEntry) => Promise<void>
  historyRemove: (source_dir: string) => Promise<void>
  saveResult: (jsonStr: string, defaultName: string) => Promise<boolean>
  openResult: () => Promise<string | null>
}

interface Window {
  electronAPI: ElectronAPI
}
