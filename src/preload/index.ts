import { contextBridge, ipcRenderer } from 'electron'

export interface HistoryEntry {
  source_dir: string
  folder_name: string
  analyzed_at: string
  summary: { total_endpoints: number; endpoints_with_sql: number; unique_tables: number }
  mybatis_sql_count: number
  websquare_url_count: number
  jsp_url_count: number
  controller_count: number
}

const electronAPI = {
  /** 폴더 선택 다이얼로그를 엽니다. 취소 시 null 반환 */
  openFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('dialog:openFolder'),

  /** Python 분석 엔진을 subprocess로 실행합니다 */
  runPython: (args: string[]): Promise<string> =>
    ipcRenderer.invoke('python:run', args),

  /** 실행 중인 Python 프로세스를 강제 종료합니다 */
  killPython: (): Promise<void> =>
    ipcRenderer.invoke('python:kill'),

  /** Python stdout 실시간 스트리밍 수신 — 반환값은 리스너 제거 함수 */
  onPythonStdout: (callback: (data: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: string): void => callback(data)
    ipcRenderer.on('python:stdout', handler)
    return () => ipcRenderer.removeListener('python:stdout', handler)
  },

  /** Python stderr 실시간 스트리밍 수신 — 반환값은 리스너 제거 함수 */
  onPythonStderr: (callback: (data: string) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, data: string): void => callback(data)
    ipcRenderer.on('python:stderr', handler)
    return () => ipcRenderer.removeListener('python:stderr', handler)
  },

  /** 분석 이력 전체 조회 */
  historyGetAll: (): Promise<HistoryEntry[]> =>
    ipcRenderer.invoke('history:getAll'),

  /** 분석 이력 항목 추가/갱신 */
  historyAdd: (entry: HistoryEntry): Promise<void> =>
    ipcRenderer.invoke('history:add', entry),

  /** 분석 이력 항목 삭제 */
  historyRemove: (source_dir: string): Promise<void> =>
    ipcRenderer.invoke('history:remove', source_dir),

  /** 분석 결과를 .codespy 파일로 저장. 취소 시 false 반환 */
  saveResult: (jsonStr: string, defaultName: string): Promise<boolean> =>
    ipcRenderer.invoke('result:save', jsonStr, defaultName),

  /** .codespy 파일을 열어 JSON 문자열 반환. 취소 시 null 반환 */
  openResult: (): Promise<string | null> =>
    ipcRenderer.invoke('result:open'),
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

export type ElectronAPI = typeof electronAPI
