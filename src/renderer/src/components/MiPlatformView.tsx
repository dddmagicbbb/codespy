import { useState, useMemo, useCallback } from 'react'
import type {
  AnalysisResult, MipScreen, MipTransaction, MipTraceNode, MipSql, MipLink,
} from '../App'
import SqlPopup from './SqlPopup'
import HelpPopup, { HelpButton } from './HelpPopup'
import MipWorkflowView from './MipWorkflowView'

interface Props {
  result: AnalysisResult
}

type Mode = 'screens' | 'workflow' | 'matrix' | 'links'
type DetailTab = 'trace' | 'events' | 'links' | 'datasets' | 'functions'

// ── 리사이즈 훅 ───────────────────────────────────────────────────────────────
function useResizePanel(defaultW: number, min = 180, max = 520) {
  const [width, setWidth] = useState(defaultW)
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    const onMove = (ev: MouseEvent) => setWidth(Math.max(min, Math.min(max, startW + ev.clientX - startX)))
    const onUp   = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [width, min, max])
  return { panelWidth: width, dividerProps: { onMouseDown } }
}

function Divider({ onMouseDown }: { onMouseDown: (e: React.MouseEvent) => void }) {
  return (
    <div
      onMouseDown={onMouseDown}
      className="w-1.5 shrink-0 cursor-col-resize group flex items-center justify-center hover:bg-blue-500/15 transition-colors"
      style={{ borderRight: '1px solid rgba(100,116,139,0.3)' }}
    >
      <div className="w-0.5 h-8 rounded-full bg-slate-700 group-hover:bg-blue-500/60 transition-colors" />
    </div>
  )
}

function SubTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
        active ? 'border-blue-500 text-white' : 'border-transparent text-slate-500 hover:text-slate-300'
      }`}
    >
      {children}
    </button>
  )
}

function Empty({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-slate-600 gap-2 py-16">
      <span className="text-3xl opacity-30">{icon}</span>
      <p className="text-sm">{text}</p>
    </div>
  )
}

// ── CRUD 배지 ─────────────────────────────────────────────────────────────────
const OP_STYLE: Record<string, string> = {
  C: 'bg-emerald-900/60 text-emerald-300',
  R: 'bg-sky-900/60 text-sky-300',
  U: 'bg-amber-900/60 text-amber-300',
  D: 'bg-rose-900/60 text-rose-300',
}

function CrudOps({ ops }: { ops: string }) {
  return (
    <span className="inline-flex gap-0.5">
      {ops.split('').map(op => (
        <span key={op} className={`text-[9px] w-4 text-center rounded font-bold ${OP_STYLE[op] ?? 'bg-slate-700 text-slate-400'}`}>
          {op}
        </span>
      ))}
    </span>
  )
}

function CrudChips({ crud }: { crud: Record<string, string> }) {
  const entries = Object.entries(crud).sort(([a], [b]) => a.localeCompare(b))
  if (entries.length === 0) return <span className="text-[10px] text-slate-600">테이블 없음</span>
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([t, ops]) => (
        <span key={t} className="inline-flex items-center gap-1 bg-slate-900/60 border border-slate-700/50 rounded px-1.5 py-0.5">
          <span className="text-[10px] font-mono text-slate-300">{t}</span>
          <CrudOps ops={ops} />
        </span>
      ))}
    </div>
  )
}

const LAYER_STYLE: Record<string, string> = {
  Controller: 'bg-violet-900/60 text-violet-300',
  Service:    'bg-blue-900/60 text-blue-300',
  DAO:        'bg-teal-900/60 text-teal-300',
  JSP:        'bg-orange-900/60 text-orange-300',
  Class:      'bg-slate-700 text-slate-300',
}

function shortPath(p: string): string {
  return p.replace(/\\/g, '/').split('/').slice(-3).join('/')
}

// ── 서버 추적 트리 ─────────────────────────────────────────────────────────────
function TraceTree({ node, depth, onSql }: { node: MipTraceNode; depth: number; onSql: (s: Omit<MipSql, 'path'>) => void }) {
  return (
    <div style={{ marginLeft: depth === 0 ? 0 : 14 }} className={depth > 0 ? 'border-l border-slate-700/60 pl-2' : ''}>
      <div className="flex items-center gap-1.5 py-0.5" title={`${node.file}:${node.line_no}`}>
        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${LAYER_STYLE[node.layer] ?? LAYER_STYLE.Class}`}>
          {node.layer}
        </span>
        <span className="text-[11px] font-mono text-slate-200 truncate">
          {node.class_name}{node.method ? `.${node.method}()` : ''}
        </span>
        <span className="text-[9px] text-slate-600 font-mono shrink-0">:{node.line_no}</span>
      </div>
      {node.sqls.map((s, i) => (
        <button
          key={i}
          onClick={() => onSql(s)}
          className="ml-4 my-0.5 w-[calc(100%-1rem)] flex items-center gap-2 text-left bg-slate-900/50 hover:bg-slate-900 border border-slate-700/40 rounded px-2 py-1 transition-colors"
        >
          <span className="text-[9px] px-1 py-0.5 rounded bg-slate-700 text-slate-300 font-bold shrink-0">{s.dml_type || 'SQL'}</span>
          <span className={`text-[10px] font-mono truncate ${s.found ? 'text-emerald-300' : 'text-amber-400'}`}>
            {s.sql_id}{s.found ? '' : '  (매퍼에서 찾지 못함)'}
          </span>
          <span className="ml-auto shrink-0"><CrudChips crud={s.table_ops} /></span>
        </button>
      ))}
      {node.children.map((c, i) => <TraceTree key={i} node={c} depth={depth + 1} onSql={onSql} />)}
    </div>
  )
}

// ── 트랜잭션 카드 ─────────────────────────────────────────────────────────────
function TransactionCard({ tx, onSql }: { tx: MipTransaction; onSql: (s: Omit<MipSql, 'path'>) => void }) {
  const serverDs = tx.server.server_datasets ?? []
  const dsWarn = (name: string) => serverDs.length > 0 && !serverDs.includes(name)

  return (
    <div className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-3 space-y-2.5">
      {/* 헤더 */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] px-1.5 py-0.5 bg-slate-700 text-slate-300 rounded font-mono shrink-0">{tx.svc_id}</span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
          tx.is_save ? 'bg-rose-900/50 text-rose-300' : 'bg-sky-900/50 text-sky-300'
        }`}>
          {tx.is_save ? '저장' : '조회'}
        </span>
        <span className="text-xs font-mono text-white truncate flex-1" title={tx.full_url}>{tx.url}</span>
        {tx.via.length > 0 && (
          <span className="text-[10px] text-slate-500 shrink-0">via {tx.via.join(' → ')}</span>
        )}
      </div>

      {/* 호출 경로 */}
      <div className="space-y-0.5">
        {tx.triggers.length > 0 ? tx.triggers.map((t, i) => (
          <div key={i} className="text-[10px] font-mono text-slate-400 flex items-center gap-1 flex-wrap">
            <span className="text-amber-300">{t.comp_id}</span>
            <span className="text-slate-600">.{t.event}</span>
            {t.path.map((p, j) => (
              <span key={j} className="flex items-center gap-1"><span className="text-slate-600">→</span>{p}()</span>
            ))}
          </div>
        )) : (
          <div className="text-[10px] font-mono text-slate-500">{tx.fn_name}() — 이벤트 바인딩 없음 (콜백 등에서 호출)</div>
        )}
      </div>

      {/* Dataset 매핑 */}
      {(tx.in_datasets.length > 0 || tx.out_datasets.length > 0) && (
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div className="bg-slate-900/40 rounded px-2 py-1.5">
            <p className="text-slate-600 mb-0.5">송신 (클라이언트 → 서버)</p>
            {tx.in_datasets.length === 0 && <p className="text-slate-700">-</p>}
            {tx.in_datasets.map((d, i) => (
              <p key={i} className="font-mono text-slate-300">
                {d.client} → <span className={dsWarn(d.server) ? 'text-amber-400' : ''}>{d.server}</span>
                {d.updated_only && <span className="ml-1 text-rose-300">:U 변경분</span>}
              </p>
            ))}
          </div>
          <div className="bg-slate-900/40 rounded px-2 py-1.5">
            <p className="text-slate-600 mb-0.5">수신 (서버 → 클라이언트)</p>
            {tx.out_datasets.length === 0 && <p className="text-slate-700">-</p>}
            {tx.out_datasets.map((d, i) => (
              <p key={i} className="font-mono text-slate-300">
                {d.client} ← <span className={dsWarn(d.server) ? 'text-amber-400' : ''}>{d.server}</span>
                {d.client !== d.server && <span className="ml-1 text-slate-500">(이름 다름)</span>}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* 서버 추적 */}
      {tx.server.kind === 'UNRESOLVED' ? (
        <div className="bg-amber-900/20 border border-amber-700/40 rounded-lg px-3 py-2 text-[10px] text-amber-300">
          ⚠ 서버 추적 실패 — {tx.server.reason}
        </div>
      ) : (
        <div className="bg-slate-900/30 border border-slate-700/40 rounded-lg px-2.5 py-2">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] text-emerald-400">✓ {tx.server.kind === 'JSP' ? 'JSP 직접 호출' : 'Spring Controller'}</span>
            <span className="text-[10px] text-slate-500 font-mono">{tx.server.url_pattern}</span>
            {serverDs.length > 0 && (
              <span className="ml-auto text-[10px] text-slate-600 font-mono">서버 DS: {serverDs.join(', ')}</span>
            )}
          </div>
          {tx.server.tree && <TraceTree node={tx.server.tree} depth={0} onSql={onSql} />}
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-[10px] text-slate-600 shrink-0">테이블</span>
        <CrudChips crud={tx.crud} />
      </div>
    </div>
  )
}

// ── 이벤트 탭 ─────────────────────────────────────────────────────────────────
function EventsTab({ screen }: { screen: MipScreen }) {
  if (screen.event_bindings.length === 0) return <Empty icon="⚡" text="이벤트 바인딩 없음" />
  return (
    <div className="p-4">
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-slate-500 text-left border-b border-slate-700/50">
            <th className="py-1.5 pr-2 font-medium">컴포넌트</th>
            <th className="py-1.5 pr-2 font-medium">이벤트</th>
            <th className="py-1.5 pr-2 font-medium">핸들러</th>
            <th className="py-1.5 font-medium">도달하는 서비스 / 화면</th>
          </tr>
        </thead>
        <tbody>
          {screen.event_bindings.map((b, i) => {
            const txs = screen.transactions.filter(t =>
              t.triggers.some(tr => tr.comp_id === b.comp_id && tr.event === b.event))
            const links = screen.links.filter(l => l.trigger?.comp_id === b.comp_id && l.trigger?.event === b.event)
            return (
              <tr key={i} className="border-b border-slate-800 align-top">
                <td className="py-1.5 pr-2 font-mono text-amber-300">
                  {b.comp_id}<span className="text-slate-600 ml-1">{b.comp_type}</span>
                </td>
                <td className="py-1.5 pr-2 font-mono text-slate-400">{b.event}</td>
                <td className={`py-1.5 pr-2 font-mono ${b.handler_found === false ? 'text-rose-400' : 'text-slate-300'}`}>
                  {b.handler}{b.handler_found === false && ' (함수 없음)'}
                </td>
                <td className="py-1.5 space-y-0.5">
                  {txs.map((t, j) => (
                    <div key={j} className="font-mono text-slate-300">
                      <span className={t.is_save ? 'text-rose-300' : 'text-sky-300'}>{t.svc_id}</span>
                      <span className="text-slate-600"> · {t.url}</span>
                    </div>
                  ))}
                  {links.map((l, j) => (
                    <div key={j} className="font-mono text-violet-300">
                      {l.method} → {l.target_screen || l.target_url}
                    </div>
                  ))}
                  {txs.length === 0 && links.length === 0 && <span className="text-slate-700">화면 내 처리</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ── 화면 연계 탭 ──────────────────────────────────────────────────────────────
function LinkRow({ l, from, onSelect }: { l: MipLink; from?: string; onSelect: (id: string) => void }) {
  const target = from ?? l.target_screen
  return (
    <div className="bg-slate-800/60 rounded-lg border border-slate-700/50 px-3 py-2 space-y-1">
      <div className="flex items-center gap-2">
        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
          l.method === 'Dialog' ? 'bg-violet-900/60 text-violet-300' : 'bg-blue-900/60 text-blue-300'
        }`}>{l.method === 'Dialog' ? 'Dialog (팝업)' : 'Open (MDI)'}</span>
        {target ? (
          <button onClick={() => onSelect(target)} className="text-xs font-mono text-white hover:text-blue-300 underline-offset-2 hover:underline">
            {target}
          </button>
        ) : (
          <span className="text-xs font-mono text-amber-400">{l.target_url} (화면 못 찾음)</span>
        )}
        {l.menu_id && <span className="text-[10px] text-slate-500">메뉴 {l.menu_id}</span>}
      </div>
      <div className="text-[10px] font-mono text-slate-400">
        {l.trigger ? `${l.trigger.comp_id}.${l.trigger.event} → ` : ''}{l.path.join(' → ')}()
        {l.via.length > 0 && <span className="text-slate-600"> via {l.via.join(' → ')}</span>}
      </div>
      {l.args.length > 0 && (
        <div className="text-[10px] text-slate-500">전달 변수: <span className="font-mono text-slate-300">{l.args.join(', ')}</span></div>
      )}
    </div>
  )
}

function LinksTab({ screen, incoming, onSelect }: {
  screen: MipScreen
  incoming: (MipLink & { from_screen: string })[]
  onSelect: (id: string) => void
}) {
  if (screen.links.length === 0 && incoming.length === 0) return <Empty icon="🔗" text="화면 연계 없음" />
  return (
    <div className="p-4 space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-300">이 화면에서 여는 화면 ({screen.links.length})</p>
        {screen.links.map((l, i) => <LinkRow key={i} l={l} onSelect={onSelect} />)}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-300">이 화면을 여는 화면 ({incoming.length})</p>
        {incoming.map((l, i) => <LinkRow key={i} l={l} from={l.from_screen} onSelect={onSelect} />)}
      </div>
    </div>
  )
}

// ── 데이터셋 / 함수 탭 ────────────────────────────────────────────────────────
function DatasetsTab({ screen }: { screen: MipScreen }) {
  if (screen.datasets.length === 0) return <Empty icon="🗂️" text="Dataset 없음" />
  return (
    <div className="p-4 grid grid-cols-2 gap-3">
      {screen.datasets.map(ds => {
        const bound = screen.components.filter(c => c.bind_dataset === ds.id).map(c => c.comp_id)
        return (
          <div key={ds.id} className="bg-slate-800/60 rounded-xl border border-slate-700/50 p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-xs font-mono text-white">{ds.id}</span>
              {bound.length > 0 && <span className="text-[10px] text-slate-500">← {bound.join(', ')}</span>}
            </div>
            {ds.columns.length === 0 ? <p className="text-[10px] text-slate-600">컬럼 정의 없음</p> : (
              <div className="space-y-0.5">
                {ds.columns.map(c => (
                  <div key={c.id} className="flex text-[10px] font-mono">
                    <span className="text-slate-300 flex-1">{c.id}</span>
                    <span className="text-slate-500 w-16">{c.type}</span>
                    <span className="text-slate-600 w-8 text-right">{c.size}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function FunctionsTab({ screen }: { screen: MipScreen }) {
  return (
    <div className="p-4 space-y-3">
      {screen.includes.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-slate-300">#include</p>
          {screen.includes.map((inc, i) => (
            <div key={i} className="text-[10px] font-mono">
              <span className="text-slate-300">{inc.include}</span>
              <span className={inc.file ? 'text-slate-500' : 'text-amber-400'}>
                {' → '}{inc.file ? shortPath(inc.file) : '파일 못 찾음'}
              </span>
            </div>
          ))}
        </div>
      )}
      <div>
        <p className="text-xs font-semibold text-slate-300 mb-1">스크립트 함수 ({screen.functions.length})</p>
        <table className="w-full text-[11px]">
          <tbody>
            {screen.functions.map(f => (
              <tr key={f.name} className="border-b border-slate-800">
                <td className="py-1 pr-2 font-mono text-slate-200">{f.name}({f.params.join(', ')})</td>
                <td className="py-1 pr-2 font-mono text-slate-500">{f.calls.length > 0 ? `→ ${f.calls.join(', ')}` : ''}</td>
                <td className="py-1 text-right font-mono text-slate-600">:{f.line_no}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── 화면 상세 ─────────────────────────────────────────────────────────────────
function ScreenDetail({ screen, incoming, onSelect, onSql }: {
  screen: MipScreen
  incoming: (MipLink & { from_screen: string })[]
  onSelect: (id: string) => void
  onSql: (s: Omit<MipSql, 'path'>) => void
}) {
  const [tab, setTab] = useState<DetailTab>('trace')
  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3 border-b border-slate-700/50 space-y-1.5 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-bold text-white">{screen.title || screen.screen_id}</h2>
          <span className="text-[11px] font-mono text-slate-400">{screen.screen_id}</span>
          {screen.menu_id && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-900/50 text-blue-300">
              메뉴 {screen.menu_id}{screen.menu_name ? ` · ${screen.menu_name}` : ''}
            </span>
          )}
          {screen.is_popup && <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-900/50 text-violet-300">팝업</span>}
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="font-mono text-slate-400">{screen.screen_url}</span>
          <span className="font-mono truncate" title={screen.file_path}>{shortPath(screen.file_path)}</span>
        </div>
        <CrudChips crud={screen.crud} />
      </div>
      <div className="flex gap-1 px-4 border-b border-slate-700/50 shrink-0">
        <SubTab active={tab === 'trace'}     onClick={() => setTab('trace')}>서비스 추적 ({screen.transactions.length})</SubTab>
        <SubTab active={tab === 'events'}    onClick={() => setTab('events')}>이벤트 ({screen.event_bindings.length})</SubTab>
        <SubTab active={tab === 'links'}     onClick={() => setTab('links')}>화면 연계 ({screen.links.length + incoming.length})</SubTab>
        <SubTab active={tab === 'datasets'}  onClick={() => setTab('datasets')}>Dataset ({screen.datasets.length})</SubTab>
        <SubTab active={tab === 'functions'} onClick={() => setTab('functions')}>스크립트 ({screen.functions.length})</SubTab>
      </div>
      <div className="flex-1 overflow-y-auto">
        {tab === 'trace' && (
          screen.transactions.length === 0 ? <Empty icon="🔌" text="서버 호출 없음" /> : (
            <div className="p-4 space-y-3">
              {screen.transactions.map((tx, i) => <TransactionCard key={i} tx={tx} onSql={onSql} />)}
            </div>
          )
        )}
        {tab === 'events'    && <EventsTab screen={screen} />}
        {tab === 'links'     && <LinksTab screen={screen} incoming={incoming} onSelect={onSelect} />}
        {tab === 'datasets'  && <DatasetsTab screen={screen} />}
        {tab === 'functions' && <FunctionsTab screen={screen} />}
      </div>
    </div>
  )
}

// ── CRUD 매트릭스 ─────────────────────────────────────────────────────────────
function MatrixView({ result, onSelect }: { result: AnalysisResult; onSelect: (id: string) => void }) {
  const mip = result.miplatform!
  const { tables, rows } = mip.crud_matrix
  const screenById = Object.fromEntries(mip.screens.map(s => [s.screen_id, s]))
  if (tables.length === 0) return <Empty icon="📋" text="추적된 테이블 없음" />
  return (
    <div className="p-5 overflow-auto h-full">
      <table className="text-xs border-collapse">
        <thead>
          <tr>
            <th className="sticky left-0 bg-slate-900 text-left px-3 py-2 text-slate-400 font-medium border-b border-slate-700">화면</th>
            {tables.map(t => (
              <th key={t} className="px-3 py-2 text-slate-300 font-mono font-medium border-b border-slate-700 whitespace-nowrap">{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.screen_id} className="hover:bg-slate-800/50 cursor-pointer" onClick={() => onSelect(r.screen_id)}>
              <td className="sticky left-0 bg-slate-900 px-3 py-2 border-b border-slate-800 whitespace-nowrap">
                <span className="font-mono text-white">{r.screen_id}</span>
                <span className="ml-2 text-slate-400">{r.title}</span>
                {screenById[r.screen_id]?.is_popup && <span className="ml-1.5 text-[9px] text-violet-300">팝업</span>}
              </td>
              {tables.map(t => (
                <td key={t} className="px-3 py-2 border-b border-slate-800 text-center">
                  {r.cells[t] ? <CrudOps ops={r.cells[t]} /> : <span className="text-slate-800">·</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-600 mt-3">
        C 등록 · R 조회 · U 수정 · D 삭제 — 화면에서 호출하는 모든 서비스의 SQL 을 합친 결과입니다. 행을 누르면 화면 상세로 이동합니다.
      </p>
    </div>
  )
}

// ── 화면 연계 · 메뉴 ──────────────────────────────────────────────────────────
function LinksView({ result, onSelect }: { result: AnalysisResult; onSelect: (id: string) => void }) {
  const mip = result.miplatform!
  return (
    <div className="p-5 overflow-auto h-full space-y-6">
      <section>
        <p className="text-xs font-semibold text-slate-300 mb-2">메뉴 → 화면 ({mip.menus.length})</p>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-slate-500 text-left border-b border-slate-700/50">
              <th className="py-1.5 pr-3 font-medium">메뉴 ID</th>
              <th className="py-1.5 pr-3 font-medium">메뉴명</th>
              <th className="py-1.5 pr-3 font-medium">화면 URL</th>
              <th className="py-1.5 font-medium">실제 파일</th>
            </tr>
          </thead>
          <tbody>
            {mip.menus.map(m => (
              <tr key={m.menu_id} className="border-b border-slate-800">
                <td className="py-1.5 pr-3 font-mono text-blue-300">{m.menu_id}</td>
                <td className="py-1.5 pr-3 text-slate-300">{m.menu_name || '-'}</td>
                <td className="py-1.5 pr-3 font-mono text-slate-300">{m.screen_url}</td>
                <td className={`py-1.5 font-mono ${m.file ? 'text-slate-500' : 'text-amber-400'}`}>
                  {m.file ? shortPath(m.file) : '파일 없음'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <p className="text-xs font-semibold text-slate-300 mb-2">화면 간 연계 ({mip.links.length})</p>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-slate-500 text-left border-b border-slate-700/50">
              <th className="py-1.5 pr-3 font-medium">From</th>
              <th className="py-1.5 pr-3 font-medium">이벤트 → 함수</th>
              <th className="py-1.5 pr-3 font-medium">방식</th>
              <th className="py-1.5 pr-3 font-medium">To</th>
              <th className="py-1.5 font-medium">전달 변수</th>
            </tr>
          </thead>
          <tbody>
            {mip.links.map((l, i) => (
              <tr key={i} className="border-b border-slate-800">
                <td className="py-1.5 pr-3">
                  <button onClick={() => onSelect(l.from_screen)} className="font-mono text-white hover:text-blue-300">{l.from_screen}</button>
                </td>
                <td className="py-1.5 pr-3 font-mono text-slate-400">
                  {l.trigger ? `${l.trigger.comp_id}.${l.trigger.event} → ` : ''}{l.path.join(' → ')}
                </td>
                <td className="py-1.5 pr-3 font-mono text-slate-300">
                  {l.via.length > 0 ? `${l.via.join(' → ')} → ` : ''}{l.method}
                  {l.menu_id && <span className="text-slate-500"> ({l.menu_id})</span>}
                </td>
                <td className="py-1.5 pr-3">
                  {l.target_screen
                    ? <button onClick={() => onSelect(l.target_screen)} className="font-mono text-white hover:text-blue-300">{l.target_screen}</button>
                    : <span className="font-mono text-amber-400">{l.target_url}</span>}
                </td>
                <td className="py-1.5 font-mono text-slate-300">{l.args.join(', ') || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {mip.unresolved.length > 0 && (
        <section>
          <p className="text-xs font-semibold text-amber-400 mb-2">해석하지 못한 항목 ({mip.unresolved.length})</p>
          <div className="space-y-1">
            {mip.unresolved.map((u, i) => (
              <div key={i} className="text-[11px] font-mono text-slate-400">
                <span className="text-amber-300">{u.screen}</span> [{u.type}] {u.value}
                {u.reason && <span className="text-slate-600"> — {u.reason}</span>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// ── 메인 ──────────────────────────────────────────────────────────────────────
export default function MiPlatformView({ result }: Props) {
  const mip = result.miplatform
  const screens = mip?.screens ?? []
  const [mode, setMode]         = useState<Mode>('screens')
  const [selectedId, setSelectedId] = useState<string>(screens[0]?.screen_id ?? '')
  const [search, setSearch]     = useState('')
  const [sql, setSql]           = useState<Omit<MipSql, 'path'> | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const { panelWidth: listW, dividerProps: divider } = useResizePanel(240)

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    if (!q) return screens
    return screens.filter(s =>
      s.screen_id.toLowerCase().includes(q) ||
      s.title.toLowerCase().includes(q) ||
      s.menu_id.toLowerCase().includes(q) ||
      Object.keys(s.crud).some(t => t.toLowerCase().includes(q)) ||
      s.transactions.some(t => t.url.toLowerCase().includes(q) || t.svc_id.toLowerCase().includes(q))
    )
  }, [screens, search])

  if (!mip || screens.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-3">
        <span className="text-5xl opacity-20">🧩</span>
        <p className="text-sm">MiPlatform 화면 파일이 없습니다</p>
        <p className="text-xs text-slate-700">&lt;Window&gt;&lt;Form Id=...&gt; 형식의 MiPlatform XML 과 TypeDefinition.xml 을 분석합니다</p>
      </div>
    )
  }

  const selected = screens.find(s => s.screen_id === selectedId) ?? null
  const incoming = mip.links.filter(l => l.target_screen === selectedId)
  const selectScreen = (id: string) => { setSelectedId(id); setMode('screens') }
  const menuScreens  = filtered.filter(s => s.menu_id)
  const otherScreens = filtered.filter(s => !s.menu_id)

  const renderItem = (s: MipScreen) => {
    const traced = s.transactions.filter(t => t.server.kind !== 'UNRESOLVED').length
    return (
      <button
        key={s.file_path}
        onClick={() => setSelectedId(s.screen_id)}
        className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-all border ${
          selectedId === s.screen_id
            ? 'bg-blue-900/30 border-blue-600/40 text-white'
            : 'border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[11px] shrink-0">{s.screen_id}</span>
          <span className="truncate flex-1 text-[11px]">{s.title}</span>
          {s.is_popup && <span className="text-[9px] text-violet-300 shrink-0">팝업</span>}
        </div>
        <div className="flex items-center gap-2 mt-1">
          {s.menu_id && <span className="text-[9px] text-blue-300 font-mono">{s.menu_id}</span>}
          <span className={`text-[9px] px-1 py-0.5 rounded ${
            traced === s.transactions.length ? 'bg-emerald-900/40 text-emerald-400' : 'bg-amber-900/40 text-amber-400'
          }`}>
            {traced}/{s.transactions.length} 추적
          </span>
          <span className="text-[9px] text-slate-600">{Object.keys(s.crud).length} 테이블</span>
        </div>
      </button>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {/* 모드 전환 */}
      <div className="flex items-center gap-1 px-4 py-2 border-b border-slate-700/50 shrink-0">
        {([
          ['screens', '화면별 추적'],
          ['workflow', '메뉴 기준 workflow'],
          ['matrix',  '화면 × 테이블 CRUD'],
          ['links',   '메뉴 · 화면 연계'],
        ] as [Mode, string][]).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setMode(k)}
            className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
              mode === k ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3 text-[10px] text-slate-500">
          <span>화면 {mip.summary.screens}</span>
          <span>메뉴 {mip.summary.menus}</span>
          <span>트랜잭션 {mip.summary.traced_transactions}/{mip.summary.transactions} 추적</span>
          <span>연계 {mip.summary.links}</span>
          {mip.unresolved.length > 0 && <span className="text-amber-400">해석 실패 {mip.unresolved.length}</span>}
          <HelpButton onClick={() => setHelpOpen(true)} />
        </div>
      </div>
      {helpOpen && <HelpPopup topic="miplatform" onClose={() => setHelpOpen(false)} />}

      <div className="flex-1 min-h-0">
        {mode === 'workflow' && <MipWorkflowView result={result} onSelect={selectScreen} />}
        {mode === 'matrix' && <MatrixView result={result} onSelect={selectScreen} />}
        {mode === 'links'  && <LinksView result={result} onSelect={selectScreen} />}
        {mode === 'screens' && (
          <div className="flex h-full">
            <div className="shrink-0 flex flex-col" style={{ width: listW }}>
              <div className="p-3 border-b border-slate-700/50">
                <div className="flex items-center gap-2 bg-slate-800/60 rounded-lg px-2 py-1.5">
                  <span className="text-slate-500 text-xs">🔍</span>
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="화면 · 메뉴 · URL · 테이블 검색..."
                    className="flex-1 bg-transparent text-xs text-slate-300 placeholder-slate-600 outline-none min-w-0"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                {menuScreens.length > 0 && <p className="text-[10px] text-slate-600 px-1 pt-1">메뉴 화면</p>}
                {menuScreens.map(renderItem)}
                {otherScreens.length > 0 && <p className="text-[10px] text-slate-600 px-1 pt-2">팝업 · 기타 화면</p>}
                {otherScreens.map(renderItem)}
                {filtered.length === 0 && <p className="text-xs text-slate-600 p-2">검색 결과 없음</p>}
              </div>
            </div>
            <Divider onMouseDown={divider.onMouseDown} />
            <div className="flex-1 min-w-0 overflow-hidden">
              {selected
                ? <ScreenDetail key={selected.screen_id} screen={selected} incoming={incoming} onSelect={selectScreen} onSql={setSql} />
                : <Empty icon="🧩" text="좌측에서 화면을 선택하세요" />}
            </div>
          </div>
        )}
      </div>

      {sql && (
        <SqlPopup
          sqlId={sql.sql_id}
          dmlType={sql.dml_type}
          rawSql={sql.raw_sql || '(매퍼 XML 에서 SQL 을 찾지 못했습니다)'}
          tables={sql.tables}
          sourceFile={`${sql.source_file}:${sql.line_no}`}
          isDynamic={false}
          patternType={sql.source_type === 'INLINE' ? 'INLINE_SQL' : 'MYBATIS_XML'}
          onClose={() => setSql(null)}
        />
      )}
    </div>
  )
}
