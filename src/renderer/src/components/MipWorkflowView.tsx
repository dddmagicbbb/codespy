import { useMemo, useState } from 'react'
import {
  ReactFlow, Background, Controls, Handle, Position, BackgroundVariant, MarkerType,
  type Node, type BuiltInEdge,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { AnalysisResult, MipScreen } from '../App'
import {
  buildWorkflow, menuPicks, parseMenuList, triggerText,
  type MenuPick, type NodeRole, type Workflow,
} from '../utils/mipWorkflow'
import { exportWorkflowToExcel } from '../utils/ExcelExport'

interface Props {
  result:   AnalysisResult
  onSelect: (screenId: string) => void
}

type Tab = 'diagram' | 'steps' | 'data'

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
        <span key={op} className={`text-[9px] w-4 text-center rounded font-bold ${OP_STYLE[op] ?? 'bg-slate-700 text-slate-400'}`}>{op}</span>
      ))}
    </span>
  )
}

const ROLE_LABEL: Record<NodeRole, string> = { start: '지정 메뉴', linked: '연계 화면', outside: '지정 외 메뉴' }
const ROLE_STYLE: Record<NodeRole, string> = {
  start:   'bg-blue-900/50 text-blue-300',
  linked:  'bg-violet-900/50 text-violet-300',
  outside: 'bg-slate-700 text-slate-400',
}

function RoleBadge({ role }: { role: NodeRole }) {
  return <span className={`text-[9px] px-1.5 py-0.5 rounded shrink-0 ${ROLE_STYLE[role]}`}>{ROLE_LABEL[role]}</span>
}

// ── 흐름도 노드 ───────────────────────────────────────────────────────────────
interface ScreenNodeData { screen: MipScreen; role: NodeRole; [key: string]: unknown }

function ScreenNode({ data }: { data: ScreenNodeData }) {
  const { screen, role } = data
  const border = role === 'start' ? 'border-blue-500/70' : role === 'linked' ? 'border-violet-500/60' : 'border-slate-600 border-dashed'
  return (
    <div className={`rounded-lg bg-slate-800 border-2 ${border} px-3 py-2 w-[230px] shadow-lg`}>
      <Handle id="nav-in" type="target" position={Position.Left} className="!bg-slate-500" />
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-mono font-bold text-white">{screen.screen_id}</span>
        <span className="text-[11px] text-slate-300 truncate flex-1">{screen.title}</span>
      </div>
      <div className="flex items-center gap-1.5 mt-1">
        <RoleBadge role={role} />
        {screen.menu_id && <span className="text-[9px] font-mono text-blue-300">{screen.menu_id}</span>}
        {screen.is_popup && <span className="text-[9px] text-violet-300">팝업</span>}
        <span className="text-[9px] text-slate-500 ml-auto">서비스 {screen.transactions.length}</span>
      </div>
      <div className="flex flex-wrap gap-1 mt-1.5">
        {Object.entries(screen.crud).sort(([a], [b]) => a.localeCompare(b)).map(([t, ops]) => (
          <span key={t} className="inline-flex items-center gap-0.5 text-[9px] font-mono text-slate-400">
            {t}<CrudOps ops={ops} />
          </span>
        ))}
      </div>
      <Handle id="nav-out" type="source" position={Position.Right} className="!bg-slate-500" />
      <Handle id="data-out" type="source" position={Position.Bottom} style={{ left: '35%' }} className="!bg-amber-500" />
      <Handle id="data-in" type="target" position={Position.Bottom} style={{ left: '65%' }} className="!bg-amber-500" />
    </div>
  )
}

const nodeTypes = { screen: ScreenNode }

function Diagram({ wf, showData, onSelect }: { wf: Workflow; showData: boolean; onSelect: (id: string) => void }) {
  const { nodes, edges } = useMemo(() => {
    // 화면 이동 방향으로 왼쪽 → 오른쪽 단계 배치.
    // 다른 화면에서 들어오는 이동이 없는 지정 메뉴가 출발점, 모두 들어오는 이동이 있으면 첫 메뉴가 출발점
    const ordered = wf.chains.flatMap(c => c.steps.map(s => s.screen.screen_id))
    const incoming = new Set(wf.navEdges.filter(e => e.from !== e.to).map(e => e.to))
    const starts = wf.nodes.filter(n => n.role === 'start').map(n => n.screen.screen_id)
    const roots = starts.filter(id => !incoming.has(id))
    const level: Record<string, number> = {}
    const queue = (roots.length > 0 ? roots : starts.slice(0, 1)).map(id => { level[id] = 0; return id })
    while (queue.length > 0) {
      const id = queue.shift()!
      for (const e of wf.navEdges) {
        if (e.from === id && level[e.to] === undefined) { level[e.to] = level[id] + 1; queue.push(e.to) }
      }
    }
    for (const n of wf.nodes) if (level[n.screen.screen_id] === undefined) level[n.screen.screen_id] = 0

    const rowOf: Record<number, number> = {}
    const nodeList = [...wf.nodes].sort((a, b) => ordered.indexOf(a.screen.screen_id) - ordered.indexOf(b.screen.screen_id))
    const nodes: Node[] = nodeList.map(n => {
      const lv = level[n.screen.screen_id]
      const row = rowOf[lv] ?? 0
      rowOf[lv] = row + 1
      return {
        id: n.screen.screen_id,
        type: 'screen',
        position: { x: lv * 560, y: row * 200 },
        data: { screen: n.screen, role: n.role },
      }
    })
    // 같은 화면 쌍·같은 방식의 이동은 한 선으로 합치고 이벤트를 이어 붙인다 (btn_order / gr_list 더블클릭)
    const navPairs = new Map<string, { from: string; to: string; method: string; triggers: string[]; args: string[] }>()
    for (const e of wf.navEdges) {
      const key = `${e.from}>${e.to}>${e.link.method}`
      if (!navPairs.has(key)) navPairs.set(key, { from: e.from, to: e.to, method: e.link.method, triggers: [], args: e.link.args })
      navPairs.get(key)!.triggers.push(e.link.trigger ? `${e.link.trigger.comp_id}.${e.link.trigger.event}` : e.link.fn_name)
    }
    const edges: BuiltInEdge[] = [...navPairs.values()].map((e, i) => {
      const color = e.method === 'Dialog' ? '#a78bfa' : '#60a5fa'
      return {
        id: `nav-${i}`,
        source: e.from,
        target: e.to,
        sourceHandle: 'nav-out',
        targetHandle: 'nav-in',
        label: `${e.triggers.join(' / ')} · ${e.method}` + (e.args.length > 0 ? ` (${e.args.join(', ')})` : ''),
        style: { stroke: color, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        labelStyle: { fill: '#cbd5e1', fontSize: 10 },
        labelBgStyle: { fill: '#0f172a' },
      }
    })
    if (showData) {
      // 화면 쌍마다 한 줄로 묶고, 노드 아래쪽 연결점으로 돌려 화면 이동 선과 겹치지 않게 한다
      const pairs = new Map<string, { from: string; to: string; tables: string[] }>()
      for (const d of wf.dataEdges) {
        const key = `${d.from}>${d.to}`
        if (!pairs.has(key)) pairs.set(key, { from: d.from, to: d.to, tables: [] })
        pairs.get(key)!.tables.push(`${d.table}(${d.write})`)
      }
      ;[...pairs.values()].forEach((d, i) => edges.push({
        id: `data-${i}`,
        source: d.from,
        target: d.to,
        sourceHandle: 'data-out',
        targetHandle: 'data-in',
        type: 'smoothstep',
        pathOptions: { offset: 24 + i * 26, borderRadius: 6 },   // 선마다 아래로 한 칸씩 내려 겹치지 않게
        label: `${d.from} 저장: ${d.tables.join(', ')} → ${d.to} 조회`,
        animated: true,
        style: { stroke: '#f59e0b', strokeDasharray: '5 4', strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#f59e0b' },
        labelStyle: { fill: '#fbbf24', fontSize: 10 },
        labelBgStyle: { fill: '#0f172a' },
      }))
    }
    return { nodes, edges }
  }, [wf, showData])

  return (
    <div className="h-full relative">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeDoubleClick={(_, n) => onSelect(n.id)}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        minZoom={0.2}
        maxZoom={2}
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#334155" />
        <Controls />
      </ReactFlow>
      <div className="absolute left-3 bottom-3 bg-slate-900/90 border border-slate-700 rounded-lg px-3 py-2 text-[10px] text-slate-400 space-y-0.5">
        <div><span className="text-blue-400">━</span> Open (MDI 화면)　<span className="text-violet-400">━</span> Dialog (팝업)</div>
        {showData && <div><span className="text-amber-400">┅</span> 데이터 연계: 쓰는 화면 → 같은 테이블을 읽는 화면</div>}
        <div>노드를 두 번 누르면 화면 상세로 이동</div>
      </div>
    </div>
  )
}

// ── 단계별 workflow ───────────────────────────────────────────────────────────
function Steps({ wf, onSelect }: { wf: Workflow; onSelect: (id: string) => void }) {
  return (
    <div className="p-5 space-y-5 overflow-auto h-full">
      {wf.chains.map(chain => (
        <section key={chain.pick.menu_id + chain.pick.screen_id}>
          <p className="text-xs font-semibold text-slate-200 mb-2">
            <span className="font-mono text-blue-300">{chain.pick.menu_id}</span> {chain.pick.menu_name}
            <span className="text-slate-500 font-normal"> — 도달 화면 {chain.steps.length}개</span>
          </p>
          <div className="space-y-1.5">
            {chain.steps.map((st, i) => (
              <div key={i} style={{ marginLeft: st.depth * 24 }}
                   className="bg-slate-800/60 border border-slate-700/50 rounded-lg px-3 py-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] text-slate-500 w-10 shrink-0">단계 {st.depth + 1}</span>
                  <button onClick={() => onSelect(st.screen.screen_id)} className="text-xs font-mono font-bold text-white hover:text-blue-300">
                    {st.screen.screen_id}
                  </button>
                  <span className="text-xs text-slate-300">{st.screen.title}</span>
                  <RoleBadge role={st.role} />
                  {st.via && (
                    <span className="text-[10px] font-mono text-slate-500">
                      ← {st.via.from} · {triggerText(st.via.link)} · {st.via.link.method}
                      {st.via.link.args.length > 0 && <span className="text-slate-400"> ({st.via.link.args.join(', ')})</span>}
                    </span>
                  )}
                </div>
                {st.screen.transactions.length > 0 && (
                  <div className="mt-1.5 pl-12 space-y-0.5">
                    {st.screen.transactions.map((t, j) => (
                      <div key={j} className="flex items-center gap-2 text-[10px] font-mono">
                        <span className={`w-8 shrink-0 ${t.is_save ? 'text-rose-300' : 'text-sky-300'}`}>{t.is_save ? '저장' : '조회'}</span>
                        <span className="text-slate-300 w-32 shrink-0 truncate">{t.svc_id}</span>
                        <span className="text-slate-500 truncate flex-1">{t.server.entry ?? t.url}</span>
                        <span className="flex gap-1.5 shrink-0">
                          {Object.entries(t.crud).map(([tb, ops]) => (
                            <span key={tb} className="inline-flex items-center gap-0.5 text-slate-400">{tb}<CrudOps ops={ops} /></span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

// ── 데이터 연계 ───────────────────────────────────────────────────────────────
function DataLinks({ wf, onSelect }: { wf: Workflow; onSelect: (id: string) => void }) {
  const screenIds = wf.nodes.map(n => n.screen.screen_id)
  return (
    <div className="p-5 space-y-6 overflow-auto h-full">
      <section>
        <p className="text-xs font-semibold text-slate-200 mb-2">workflow 화면 × 테이블 CRUD</p>
        <table className="text-xs border-collapse">
          <thead>
            <tr>
              <th className="text-left px-3 py-1.5 text-slate-400 font-medium border-b border-slate-700">테이블</th>
              {screenIds.map(id => (
                <th key={id} className="px-3 py-1.5 font-mono text-slate-300 font-medium border-b border-slate-700">
                  <button onClick={() => onSelect(id)} className="hover:text-blue-300">{id}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {wf.tables.map(t => (
              <tr key={t.table}>
                <td className="px-3 py-1.5 font-mono text-slate-200 border-b border-slate-800">{t.table}</td>
                {screenIds.map(id => (
                  <td key={id} className="px-3 py-1.5 text-center border-b border-slate-800">
                    {t.ops[id] ? <CrudOps ops={t.ops[id]} /> : <span className="text-slate-800">·</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <p className="text-xs font-semibold text-slate-200 mb-1">화면 간 데이터 연계 ({wf.dataEdges.length})</p>
        <p className="text-[10px] text-slate-500 mb-2">한 화면이 등록·수정·삭제한 테이블을 다른 화면이 조회하면, 앞 화면의 저장 결과가 뒤 화면에 보입니다.</p>
        {wf.dataEdges.length === 0 ? <p className="text-[11px] text-slate-600">없음</p> : (
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-slate-500 text-left border-b border-slate-700/50">
                <th className="py-1.5 pr-3 font-medium">쓰는 화면</th>
                <th className="py-1.5 pr-3 font-medium">테이블</th>
                <th className="py-1.5 pr-3 font-medium">작업</th>
                <th className="py-1.5 font-medium">영향 받는 화면 (조회)</th>
              </tr>
            </thead>
            <tbody>
              {wf.dataEdges.map((d, i) => (
                <tr key={i} className="border-b border-slate-800">
                  <td className="py-1.5 pr-3 font-mono text-white">{d.from}</td>
                  <td className="py-1.5 pr-3 font-mono text-amber-300">{d.table}</td>
                  <td className="py-1.5 pr-3"><CrudOps ops={d.write} /></td>
                  <td className="py-1.5 font-mono text-white">{d.to}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// ── 메인 ──────────────────────────────────────────────────────────────────────
export default function MipWorkflowView({ result, onSelect }: Props) {
  const mip = result.miplatform!
  const allPicks = useMemo(() => menuPicks(mip), [mip])
  const [picks, setPicks]           = useState<MenuPick[]>(allPicks)
  const [listText, setListText]     = useState('')
  const [unresolved, setUnresolved] = useState<string[]>([])
  const [followOutside, setFollowOutside] = useState(false)
  const [showData, setShowData]     = useState(true)
  const [tab, setTab]               = useState<Tab>('diagram')

  const wf = useMemo(() => buildWorkflow(mip, picks, followOutside), [mip, picks, followOutside])
  // 붙여넣은 목록에만 있는 항목(메뉴 없는 화면 등)도 체크 목록에 보여 준다
  const listed = [...allPicks, ...picks.filter(p => !allPicks.some(a => a.menu_id === p.menu_id && a.screen_id === p.screen_id))]
  const isOn = (p: MenuPick) => picks.some(x => x.menu_id === p.menu_id && x.screen_id === p.screen_id)
  const toggle = (p: MenuPick) =>
    setPicks(prev => isOn(p) ? prev.filter(x => !(x.menu_id === p.menu_id && x.screen_id === p.screen_id)) : [...prev, p])

  const applyList = () => {
    const parsed = parseMenuList(listText, mip)
    setPicks(parsed.picks)
    setUnresolved(parsed.unresolved)
  }

  return (
    <div className="flex h-full">
      {/* 좌측: 메뉴 지정 */}
      <div className="w-[280px] shrink-0 border-r border-slate-700/50 flex flex-col overflow-y-auto">
        <div className="p-3 space-y-2 border-b border-slate-700/50">
          <div className="flex items-center">
            <p className="text-xs font-semibold text-slate-300">지정 메뉴 ({picks.length})</p>
            <button onClick={() => setPicks(allPicks)} className="ml-auto text-[10px] text-slate-400 hover:text-white px-1.5">전체</button>
            <button onClick={() => setPicks([])} className="text-[10px] text-slate-400 hover:text-white px-1.5">해제</button>
          </div>
          <div className="space-y-0.5">
            {listed.map(p => (
              <label key={p.menu_id + p.screen_id} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-800/60 cursor-pointer">
                <input type="checkbox" checked={isOn(p)} onChange={() => toggle(p)} className="accent-blue-500" />
                <span className="text-[11px] font-mono text-blue-300 w-12 shrink-0">{p.menu_id || '-'}</span>
                <span className="text-[11px] text-slate-300 truncate flex-1">{p.menu_name}</span>
                <span className={`text-[10px] font-mono ${p.screen_id ? 'text-slate-500' : 'text-amber-400'}`}>{p.screen_id || '화면 없음'}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="p-3 space-y-2 border-b border-slate-700/50">
          <p className="text-xs font-semibold text-slate-300">메뉴 목록 붙여넣기</p>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            한 줄에 메뉴 하나. 메뉴 ID·메뉴명·화면 ID·화면 URL 중 아무거나 됩니다.
            Excel 에서 열을 복사해 붙여도 됩니다.
          </p>
          <textarea
            value={listText}
            onChange={e => setListText(e.target.value)}
            rows={5}
            placeholder={'M0101\t고객관리\nM0201\t주문관리'}
            className="w-full bg-slate-800/60 border border-slate-700/50 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-300 placeholder-slate-600 outline-none focus:border-blue-600/60"
          />
          <button
            onClick={applyList}
            disabled={!listText.trim()}
            className="w-full py-1.5 text-xs rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 text-white transition-colors"
          >
            목록 적용
          </button>
          {unresolved.length > 0 && (
            <div className="text-[10px] text-amber-400 space-y-0.5">
              <p>찾지 못한 줄 {unresolved.length}개</p>
              {unresolved.map((u, i) => <p key={i} className="font-mono truncate">· {u}</p>)}
            </div>
          )}
        </div>

        <div className="p-3 space-y-1.5">
          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input type="checkbox" checked={followOutside} onChange={e => setFollowOutside(e.target.checked)} className="accent-blue-500" />
            지정하지 않은 메뉴 화면까지 따라가기
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input type="checkbox" checked={showData} onChange={e => setShowData(e.target.checked)} className="accent-blue-500" />
            흐름도에 데이터 연계 표시
          </label>
        </div>
      </div>

      {/* 우측: 결과 */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center gap-1 px-4 border-b border-slate-700/50 shrink-0">
          {([['diagram', '흐름도'], ['steps', '단계별 workflow'], ['data', '데이터 연계']] as [Tab, string][]).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                tab === k ? 'border-blue-500 text-white' : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto text-[10px] text-slate-500">
            화면 {wf.nodes.length} · 화면 이동 {wf.navEdges.length} · 데이터 연계 {wf.dataEdges.length}
            {wf.missing.length > 0 && <span className="text-amber-400"> · 화면 없는 메뉴 {wf.missing.length}</span>}
          </span>
          <button
            onClick={() => exportWorkflowToExcel(wf, result.source_dir)}
            disabled={wf.nodes.length === 0}
            className="ml-3 my-1.5 px-3 py-1 text-xs bg-emerald-900/40 hover:bg-emerald-800/50 disabled:opacity-40 text-emerald-400 border border-emerald-700/40 rounded-lg transition-colors"
          >
            📊 Excel
          </button>
        </div>
        <div className="flex-1 min-h-0">
          {wf.nodes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-600 gap-2">
              <span className="text-4xl opacity-20">🧭</span>
              <p className="text-sm">좌측에서 메뉴를 지정하세요</p>
            </div>
          ) : (
            <>
              {tab === 'diagram' && <Diagram wf={wf} showData={showData} onSelect={onSelect} />}
              {tab === 'steps'   && <Steps wf={wf} onSelect={onSelect} />}
              {tab === 'data'    && <DataLinks wf={wf} onSelect={onSelect} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
