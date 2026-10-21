import { app, BrowserWindow, ipcMain, dialog, shell, session } from 'electron'
import { join } from 'path'
import { spawn } from 'child_process'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { ChildProcessWithoutNullStreams } from 'child_process'

// ── 분석 이력 타입 ────────────────────────────────────────────────────────────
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

function historyPath(): string {
  return join(app.getPath('userData'), 'codespy_history.json')
}
function loadHistory(): HistoryEntry[] {
  try { return JSON.parse(readFileSync(historyPath(), 'utf-8')) } catch { return [] }
}
function saveHistory(entries: HistoryEntry[]): void {
  writeFileSync(historyPath(), JSON.stringify(entries, null, 2), 'utf-8')
}

let mainWindow: BrowserWindow | null = null
let pythonProcess: ChildProcessWithoutNullStreams | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: 'CODESPY — Legacy System Analyzer',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow!.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // electron-vite dev: ELECTRON_RENDERER_URL이 자동으로 설정됨
  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// ── IPC: 폴더 선택 다이얼로그 ────────────────────────────────────────────────────
ipcMain.handle('dialog:openFolder', async () => {
  if (!mainWindow) return null
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '소스 루트 폴더를 선택하세요 (JSP / Java / WEB-INF 포함 루트)'
  })
  return result.canceled ? null : result.filePaths[0]
})

// ── IPC: Python subprocess 실행 ──────────────────────────────────────────────────
ipcMain.handle('python:run', async (_event, args: string[]) => {
  return new Promise<string>((resolve, reject) => {
    const { executable, scriptPath } = getPythonConfig()
    const spawnArgs = scriptPath ? [scriptPath, ...args] : args

    pythonProcess = spawn(executable, spawnArgs) as ChildProcessWithoutNullStreams

    let output = ''
    let errorOutput = ''

    pythonProcess.stdout.on('data', (data: Buffer) => {
      const text = data.toString('utf8')
      output += text
      mainWindow?.webContents.send('python:stdout', text)
    })

    pythonProcess.stderr.on('data', (data: Buffer) => {
      const text = data.toString('utf8')
      errorOutput += text
      mainWindow?.webContents.send('python:stderr', text)
    })

    pythonProcess.on('close', (code) => {
      pythonProcess = null
      if (code === 0) {
        resolve(output)
      } else {
        reject(new Error(`Python 프로세스가 코드 ${code}로 종료되었습니다.\n${errorOutput}`))
      }
    })

    pythonProcess.on('error', (err) => {
      pythonProcess = null
      reject(new Error(`Python 프로세스 실행 실패: ${err.message}\n\n'python'이 PATH에 설정되어 있는지 확인하세요.`))
    })
  })
})

// ── IPC: 분석 이력 관리 ──────────────────────────────────────────────────────
ipcMain.handle('history:getAll', () => loadHistory())

ipcMain.handle('history:add', (_event, entry: HistoryEntry) => {
  const entries = loadHistory().filter(e => e.source_dir !== entry.source_dir)
  entries.unshift(entry)
  saveHistory(entries.slice(0, 30))
})

ipcMain.handle('history:remove', (_event, source_dir: string) => {
  saveHistory(loadHistory().filter(e => e.source_dir !== source_dir))
})

// ── IPC: 결과 파일 저장 ──────────────────────────────────────────────────────
ipcMain.handle('result:save', async (_event, jsonStr: string, defaultName: string) => {
  if (!mainWindow) return false
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '분석 결과 저장',
    defaultPath: defaultName,
    filters: [{ name: 'CODESPY 결과 파일', extensions: ['codespy'] }],
  })
  if (res.canceled || !res.filePath) return false
  writeFileSync(res.filePath, jsonStr, 'utf-8')
  return true
})

// ── IPC: 결과 파일 열기 ──────────────────────────────────────────────────────
ipcMain.handle('result:open', async () => {
  if (!mainWindow) return null
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '분석 결과 열기',
    filters: [{ name: 'CODESPY 결과 파일', extensions: ['codespy'] }],
    properties: ['openFile'],
  })
  if (res.canceled || res.filePaths.length === 0) return null
  return readFileSync(res.filePaths[0], 'utf-8')
})

// ── IPC: Python 프로세스 강제 종료 ──────────────────────────────────────────────
ipcMain.handle('python:kill', () => {
  if (pythonProcess) {
    pythonProcess.kill('SIGTERM')
    pythonProcess = null
  }
})

function getPythonConfig(): { executable: string; scriptPath: string | null } {
  if (app.isPackaged) {
    // 1순위: PyInstaller 단일 EXE (python/build_engine.bat으로 빌드)
    const bundledExe = join(process.resourcesPath, 'codespy_engine.exe')
    if (existsSync(bundledExe)) {
      return { executable: bundledExe, scriptPath: null }
    }
    // 2순위: 번들된 Python 소스 + 시스템 Python (EXE 미빌드 시 폴백)
    const bundledScript = join(process.resourcesPath, 'python', 'main.py')
    if (existsSync(bundledScript)) {
      return { executable: 'python', scriptPath: bundledScript }
    }
  }
  // 개발 환경: 소스트리의 main.py 직접 실행
  return {
    executable: 'python',
    scriptPath: join(__dirname, '../../python/main.py')
  }
}

app.whenReady().then(() => {
  // 원격 Ollama 서버 접근 시 CORS 차단 우회 — 모든 외부 응답에 허용 헤더 주입
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'access-control-allow-origin':  ['*'],
        'access-control-allow-methods': ['GET, POST, PUT, DELETE, OPTIONS'],
        'access-control-allow-headers': ['Content-Type, Authorization'],
      },
    })
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (pythonProcess) pythonProcess.kill('SIGTERM')
  if (process.platform !== 'darwin') app.quit()
})
