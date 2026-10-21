import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type Connection,
  Handle,
  Position,
  BackgroundVariant,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { AnalysisResult, Endpoint } from '../App'

// ── 파일명 추출 헬퍼 ─────────────────────────────────────────────────────────
function basename(path: string): string {
  return path?.replace(/\\/g, '/').split('/').pop() ?? path ?? ''
}

// ── 커스텀 노드: JSP ──────────────────────────────────────────────────────────
function JspNode({ data }: { data: { label: string; file: string; count: number; sourceType: string } }) {
  const isWs = data.sourceType === 'WEBSQUARE'
  return (
    <div
      className="rounded-lg px-3 py-2 shadow-lg min-w-[160px] max-w-[220px]"
      style={{
        background: isWs ? 'rgba(67,20,95,0.80)' : 'rgba(120,45,0,0.80)',
        border: `1px solid ${isWs ? 'rgba(192,132,252,0.55)' : 'rgba(251,146,60,0.55)'}`,
      }}
    >
      <Handle type="source" position={Position.Right}
        style={{ background: isWs ? '#c084fc' : '#fb923c' }} />
      <div className="text-[9px] font-bold mb-0.5 uppercase tracking-wider"
        style={{ color: isWs ? '#c084fc' : '#fb923c' }}>
        {isWs ? 'WebSquare XML' : 'JSP'}
      </div>
      {/* 파일명 — 선택 가능 */}
      <div className="text-xs text-white font-medium truncate select-text cursor-text" title={data.file}>
        {data.label}
      </div>
      {data.count > 1 && (
        <div className="text-[9px] mt-0.5" style={{ color: isWs ? '#d8b4fe' : '#fdba74' }}>
          +{data.count - 1}개 더
        </div>
      )}
    </div>
  )
}

// ── 커스텀 노드: Controller ──────────────────────────────────────────────────
function ControllerNode({ data }: {
  data: { label: string; className: string; method: string; file: string }
}) {
  return (
    <div
      className="rounded-lg px-3 py-2 shadow-lg min-w-[180px] max-w-[240px]"
      style={{
        background: 'rgba(23,37,90,0.85)',
        border: '1px solid rgba(96,165,250,0.55)',
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: '#60a5fa' }} />
      <Handle type="source" position={Position.Right} style={{ background: '#60a5fa' }} />
      <div className="text-[9px] font-bold text-blue-400 mb-1 uppercase tracking-wider">Controller</div>
      {/* 메소드명 — 선택 가능 */}
      <div className="text-xs text-white font-semibold select-text cursor-text" title={data.method}>
        {data.method}()
      </div>
      {/* 클래스명 — 선택 가능 */}
      <div className="text-[10px] text-blue-300 truncate mt-0.5 select-text cursor-text" title={data.className}>
        {data.className}
      </div>
      {/* 파일명 — 선택 가능 */}
      <div className="text-[9px] text-blue-500/70 truncate mt-0.5 select-text cursor-text" title={data.file}>
        📁 {basename(data.file)}
      </div>
    </div>
  )
}

// ── 커스텀 노드: Service ─────────────────────────────────────────────────────
function ServiceNode({ data }: {
  data: { bean: string; method: string; sqlCount: number }
}) {
  return (
    <div
      className="rounded-lg px-3 py-2 shadow-lg min-w-[180px] max-w-[240px]"
      style={{
        background: 'rgba(46,16,101,0.85)',
        border: '1px solid rgba(167,139,250,0.55)',
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: '#a78bfa' }} />
      <Handle type="source" position={Position.Right} style={{ background: '#a78bfa' }} />
      <div className="text-[9px] font-bold text-violet-400 mb-1 uppercase tracking-wider">Service</div>
      {/* 메소드명 — 선택 가능 */}
      <div className="text-xs text-white font-semibold select-text cursor-text" title={data.method}>
        {data.method}()
      </div>
      {/* bean명 — 선택 가능 */}
      <div className="text-[10px] text-violet-300 truncate mt-0.5 select-text cursor-text" title={data.bean}>
        {data.bean}
      </div>
      {data.sqlCount > 0 && (
        <div className="text-[9px] text-violet-400 mt-1 font-medium">
          SQL {data.sqlCount}건
        </div>
      )}
    </div>
  )
}

// ── 커스텀 노드: MyBatis XML ─────────────────────────────────────────────────
function MyBatisNode({ data }: {
  data: {
    dml: string
    sqlId: string
    namespace: string
    file: string
    tables: string[]
    isDynamic: boolean
  }
}) {
  const dmlColors: Record<string, { bg: string; border: string; text: string; badge: string }> = {
    SELECT: { bg: 'rgba(6,78,59,0.80)',  border: 'rgba(52,211,153,0.50)',  text: '#6ee7b7', badge: '#065f46' },
    INSERT: { bg: 'rgba(20,83,45,0.80)', border: 'rgba(74,222,128,0.50)',  text: '#86efac', badge: '#14532d' },
    UPDATE: { bg: 'rgba(78,55,0,0.80)',  border: 'rgba(251,191,36,0.50)',  text: '#fcd34d', badge: '#78350f' },
    DELETE: { bg: 'rgba(69,10,10,0.80)', border: 'rgba(248,113,113,0.50)', text: '#fca5a5', badge: '#7f1d1d' },
  }
  const c = dmlColors[data.dml] ?? { bg: 'rgba(30,41,59,0.8)', border: 'rgba(100,116,139,0.5)', text: '#94a3b8', badge: '#334155' }

  return (
    <div
      className="rounded-lg px-3 py-2 shadow-lg min-w-[190px] max-w-[260px]"
      style={{ background: c.bg, border: `1px solid ${c.border}` }}
    >
      <Handle type="target" position={Position.Left} style={{ background: c.text }} />
      <div className="text-[9px] font-bold mb-1 uppercase tracking-wider" style={{ color: c.text }}>
        MyBatis XML
      </div>

      {/* DML 뱃지 + Dynamic */}
      <div className="flex items-center gap-1.5 mb-1">
        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ background: c.badge, color: '#f0fdf4' }}>
          {data.dml || 'SQL'}
        </span>
        {data.isDynamic && (
          <span className="text-[9px] text-amber-400 font-medium">동적</span>
        )}
      </div>

      {/* SQL ID — 선택 가능 */}
      <div className="text-xs text-white font-semibold truncate select-text cursor-text" title={data.sqlId} style={{ color: c.text }}>
        {data.sqlId}
      </div>

      {/* 파일명 — 선택 가능 */}
      <div className="text-[9px] truncate mt-0.5 select-text cursor-text" style={{ color: c.text, opacity: 0.7 }} title={data.file}>
        📄 {basename(data.file)}
      </div>

      {/* 관련 테이블 */}
      {data.tables.length > 0 && (
        <div className="flex flex-wrap gap-0.5 mt-1.5">
          {data.tables.slice(0, 3).map(t => (
            <span key={t}
              className="text-[8px] px-1 rounded select-text cursor-text"
              style={{ background: 'rgba(0,0,0,0.35)', color: c.text }}>
              {t}
            </span>
          ))}
          {data.tables.length > 3 && (
            <span className="text-[8px]" style={{ color: c.text, opacity: 0.6 }}>+{data.tables.length - 3}</span>
          )}
        </div>
      )}
    </div>
  )
}

const nodeTypes = {
  jsp: JspNode,
  controller: ControllerNode,
  service: ServiceNode,
  mybatis: MyBatisNode,
}

// ── 노드/엣지 생성 ─────────────────────────────────────────────────────────────

function buildGraph(ep: Endpoint): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = []
  const edges: Edge[] = []

  const LANE_X = { jsp: 0, controller: 260, service: 540, mybatis: 820 }
  const NODE_H = 100
  const GAP    = 20

  // ── Lane 1: JSP / WebSquare XML ───────────────────────────────────────────
  const jspRefs = ep.jsp_refs ?? []
  const uniqueFiles = Array.from(
    new Map(jspRefs.map(r => [(r as { file: string }).file, r])).values()
  )

  // source_type 판별 (첫 번째 ref 기준)
  const firstRef = uniqueJspRefs(jspRefs)[0] ?? null
  const sourceType = firstRef ? (firstRef as { source_type?: string }).source_type ?? '' : ''
  const isWs = sourceType === 'WEBSQUARE'

  const jspFile = (firstRef as { file?: string })?.file ?? ''
  const jspLabel = jspFile ? basename(jspFile) : '(참조 없음)'

  const jspId = 'jsp-0'
  nodes.push({
    id: jspId,
    type: 'jsp',
    position: { x: LANE_X.jsp, y: 0 },
    data: {
      label: jspLabel,
      file: jspFile,
      count: uniqueFiles.length,
      sourceType: isWs ? 'WEBSQUARE' : 'JSP',
    },
  })

  // ── Lane 2: Controller ────────────────────────────────────────────────────
  const ctrlId = 'ctrl-0'
  nodes.push({
    id: ctrlId,
    type: 'controller',
    position: { x: LANE_X.controller, y: 0 },
    data: {
      label: ep.controller_method,
      className: ep.controller_class,
      method: ep.controller_method,
      file: ep.controller_file ?? '',
    },
  })
  edges.push({
    id: 'e-jsp-ctrl',
    source: jspId,
    target: ctrlId,
    animated: true,
    style: { stroke: isWs ? '#c084fc' : '#fb923c', strokeWidth: 1.5 },
    label: ep.url,
    labelStyle: { fill: '#94a3b8', fontSize: 9 },
    labelBgStyle: { fill: 'rgba(15,23,42,0.8)' },
  })

  // ── Lane 3: Service + Lane 4: MyBatis XML ────────────────────────────────
  const services = ep.services ?? []
  let svcY = 0

  for (let si = 0; si < services.length; si++) {
    const svc = services[si]
    const svcId = `svc-${si}`
    const sqls = svc.sql_patterns ?? []

    nodes.push({
      id: svcId,
      type: 'service',
      position: { x: LANE_X.service, y: svcY },
      data: { bean: svc.bean_name, method: svc.method_name, sqlCount: sqls.length },
    })
    edges.push({
      id: `e-ctrl-svc-${si}`,
      source: ctrlId,
      target: svcId,
      animated: true,
      style: { stroke: '#818cf8', strokeWidth: 1.5 },
    })

    // MyBatis XML 노드
    let mybatisY = svcY
    for (let qi = 0; qi < sqls.length; qi++) {
      const sql = sqls[qi] as Record<string, unknown>
      const sqlId = `mybatis-${si}-${qi}`
      const dml   = (sql.dml_type as string) ?? ''
      const sqlStmtId = (sql.sql_id as string) ?? (sql.full_id as string) ?? '(unknown)'
      const ns    = (sql.namespace as string) ?? ''
      const file  = (sql.source_file as string) ?? ''
      const tables = (sql.tables as string[]) ?? []
      const isDyn = !!(sql.is_dynamic)

      nodes.push({
        id: sqlId,
        type: 'mybatis',
        position: { x: LANE_X.mybatis, y: mybatisY },
        data: {
          dml,
          sqlId: sqlStmtId,
          namespace: ns,
          file,
          tables,
          isDynamic: isDyn,
        },
      })
      edges.push({
        id: `e-svc-mybatis-${si}-${qi}`,
        source: svcId,
        target: sqlId,
        style: { stroke: '#6b7280', strokeWidth: 1 },
      })
      mybatisY += NODE_H + GAP
    }

    svcY = Math.max(svcY + NODE_H + GAP, mybatisY)
  }

  // 서비스 없으면 컨트롤러는 중앙 유지
  if (services.length === 0) {
    nodes[1].position.y = 0
  }

  return { nodes, edges }
}

function uniqueJspRefs(refs: Record<string, unknown>[]): Record<string, unknown>[] {
  const seen = new Set<string>()
  return refs.filter(r => {
    const f = (r as { file?: string }).file ?? ''
    if (seen.has(f)) return false
    seen.add(f)
    return true
  })
}

// ── 엔드포인트 선택 목록 ───────────────────────────────────────────────────────

function EndpointSelector({
  endpoints,
  selected,
  onSelect,
}: {
  endpoints: Endpoint[]
  selected: Endpoint | null
  onSelect: (ep: Endpoint) => void
}) {
  const [search, setSearch] = useState('')
  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return q
      ? endpoints.filter(ep =>
          ep.url?.toLowerCase().includes(q) ||
          ep.controller_class?.toLowerCase().includes(q) ||
          ep.controller_method?.toLowerCase().includes(q)
        )
      : endpoints
  }, [endpoints, search])

  const httpColor = (m: string[]) =>
    m.includes('GET')    ? 'bg-sky-900/60 text-sky-300'    :
    m.includes('POST')   ? 'bg-violet-900/60 text-violet-300' :
    m.includes('PUT')    ? 'bg-amber-900/60 text-amber-300' :
    m.includes('DELETE') ? 'bg-red-900/60 text-red-300'    :
    'bg-slate-800 text-slate-400'

  return (
    <div className="w-68 shrink-0 border-r border-slate-700/50 flex flex-col bg-slate-900" style={{ width: 272 }}>
      <div className="p-3 border-b border-slate-700/50">
        <input
          id="flow-endpoint-search"
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="URL · 클래스 · 메소드 검색..."
          className="w-full bg-slate-800/60 border border-slate-700/40 rounded-lg px-2.5 py-1.5 text-xs text-slate-300 placeholder-slate-600 outline-none select-text"
        />
        {search && (
          <p className="text-[10px] text-slate-600 mt-1 pl-1">{filtered.length}개 결과</p>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {filtered.map((ep, i) => (
          <button
            key={i}
            id={`flow-ep-${i}`}
            onClick={() => onSelect(ep)}
            className={`w-full text-left px-2.5 py-2 rounded-lg border transition-all ${
              selected?.url === ep.url && selected?.controller_method === ep.controller_method
                ? 'bg-blue-900/40 border-blue-600/50 text-white'
                : 'border-transparent hover:bg-slate-800/60 text-slate-300'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className={`text-[9px] px-1 py-0.5 rounded font-bold shrink-0 ${httpColor(ep.http_methods)}`}>
                {ep.http_methods[0] ?? '?'}
              </span>
              {/* URL 텍스트 선택 가능 */}
              <span className="text-xs font-mono truncate select-text">{ep.url}</span>
            </div>
            {/* 클래스.메소드 선택 가능 */}
            <p className="text-[10px] text-slate-500 truncate mt-0.5 pl-0.5 select-text">
              {ep.controller_class}.{ep.controller_method}()
            </p>
            {/* 파일명 선택 가능 */}
            {ep.controller_file && (
              <p className="text-[9px] text-slate-600 truncate mt-0.5 pl-0.5 select-text">
                📁 {basename(ep.controller_file)}
              </p>
            )}
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="text-xs text-slate-600 p-3 text-center">검색 결과 없음</p>
        )}
      </div>
    </div>
  )
}

// ── 선택된 엔드포인트 정보 패널 ────────────────────────────────────────────────

function InfoPanel({ ep }: { ep: Endpoint }) {
  const jspRefs = ep.jsp_refs ?? []
  const firstRef = jspRefs[0] as { file?: string; source_type?: string } | undefined
  const sourceType = firstRef?.source_type ?? 'JSP'

  return (
    <div
      className="absolute bottom-3 left-3 z-10 rounded-xl border border-slate-700/60 p-3 text-[10px] space-y-1 max-w-[300px]"
      style={{ background: 'rgba(15,23,42,0.92)' }}
    >
      <p className="font-bold text-white text-xs mb-1.5">{ep.url}</p>

      {/* 소스 파일 */}
      {firstRef?.file && (
        <div className="flex gap-2">
          <span className="text-slate-500 shrink-0">{sourceType === 'WEBSQUARE' ? 'WebSquare' : 'JSP'}</span>
          <span className="text-purple-300 truncate select-text cursor-text">{basename(firstRef.file)}</span>
        </div>
      )}

      {/* Controller */}
      <div className="flex gap-2">
        <span className="text-slate-500 shrink-0">Controller</span>
        <span className="text-blue-300 select-text cursor-text">
          {ep.controller_class}.{ep.controller_method}()
        </span>
      </div>
      {ep.controller_file && (
        <div className="flex gap-2">
          <span className="text-slate-500 shrink-0">파일</span>
          <span className="text-blue-400/70 truncate select-text cursor-text">{basename(ep.controller_file)}</span>
        </div>
      )}

      {/* Services */}
      {ep.services.length > 0 && (
        <div className="pt-1 border-t border-slate-700/40 space-y-0.5">
          {ep.services.map((svc, i) => {
            const firstSql = (svc.sql_patterns[0] ?? {}) as Record<string, unknown>
            const sqlFile = firstSql.source_file as string | undefined
            return (
              <div key={i}>
                <div className="flex gap-2">
                  <span className="text-slate-500 shrink-0">Service</span>
                  <span className="text-violet-300 select-text cursor-text">
                    {svc.bean_name}.{svc.method_name}()
                  </span>
                </div>
                {sqlFile && (
                  <div className="flex gap-2 ml-0">
                    <span className="text-slate-500 shrink-0">MyBatis</span>
                    <span className="text-emerald-400/80 truncate select-text cursor-text">{basename(sqlFile)}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── 메인 FlowView ─────────────────────────────────────────────────────────────

interface Props {
  result: AnalysisResult
}

export default function FlowView({ result }: Props) {
  const endpoints = result.chain.endpoints ?? []
  const [selectedEp, setSelectedEp] = useState<Endpoint | null>(
    endpoints.length > 0 ? endpoints[0] : null
  )

  const { initialNodes, initialEdges } = useMemo(() => {
    if (!selectedEp) return { initialNodes: [], initialEdges: [] }
    const { nodes, edges } = buildGraph(selectedEp)
    return { initialNodes: nodes, initialEdges: edges }
  }, [selectedEp])

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  const handleSelect = useCallback((ep: Endpoint) => {
    setSelectedEp(ep)
    const { nodes: n, edges: e } = buildGraph(ep)
    setNodes(n)
    setEdges(e)
  }, [setNodes, setEdges])

  const onConnect = useCallback(
    (params: Connection) => setEdges(eds => addEdge(params, eds)),
    [setEdges],
  )

  if (endpoints.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-slate-600 flex-col gap-3">
        <span className="text-4xl opacity-30">⚡</span>
        <p className="text-sm">분석 결과에 엔드포인트가 없습니다.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full">
      <EndpointSelector endpoints={endpoints} selected={selectedEp} onSelect={handleSelect} />

      <div className="flex-1 relative bg-slate-950">
        {/* 범례 */}
        <div className="absolute top-3 right-3 z-10 flex gap-2 bg-slate-900/90 border border-slate-700/50 rounded-lg px-3 py-2 select-none">
          {[
            { color: '#fb923c', label: 'JSP' },
            { color: '#c084fc', label: 'WebSquare XML' },
            { color: '#60a5fa', label: 'Controller' },
            { color: '#a78bfa', label: 'Service' },
            { color: '#34d399', label: 'MyBatis XML' },
          ].map(item => (
            <div key={item.label} className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-sm" style={{ background: item.color }} />
              <span className="text-[10px] text-slate-400">{item.label}</span>
            </div>
          ))}
        </div>

        {/* 흐름 방향 안내 */}
        <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 bg-slate-900/80 border border-slate-700/40 rounded-lg px-3 py-1.5 select-none">
          <span className="text-[10px] text-slate-500">JSP/WebSquare</span>
          <span className="text-slate-600">→</span>
          <span className="text-[10px] text-blue-400">Controller</span>
          <span className="text-slate-600">→</span>
          <span className="text-[10px] text-violet-400">Service</span>
          <span className="text-slate-600">→</span>
          <span className="text-[10px] text-emerald-400">MyBatis XML</span>
        </div>

        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.3 }}
          minZoom={0.25}
          maxZoom={2.5}
          colorMode="dark"
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
          <Controls className="!bg-slate-800 !border-slate-700" />
          <MiniMap
            className="!bg-slate-900 !border-slate-700"
            nodeColor={n =>
              n.type === 'jsp'        ? (n.data?.sourceType === 'WEBSQUARE' ? '#c084fc' : '#fb923c') :
              n.type === 'controller' ? '#60a5fa' :
              n.type === 'service'    ? '#a78bfa' :
              n.type === 'mybatis'    ? '#34d399' : '#64748b'
            }
          />
        </ReactFlow>

        {/* 엔드포인트 정보 패널 (좌하단) */}
        {selectedEp && <InfoPanel ep={selectedEp} />}
      </div>
    </div>
  )
}

// ── 단일 엔드포인트 플로우 캔버스 (외부 export) ───────────────────────────────
// EndpointDetail·EndpointPopup 의 플로우 차트 탭에서 사용
export function EndpointFlowCanvas({ ep }: { ep: Endpoint }) {
  const { nodes: initN, edges: initE } = useMemo(() => buildGraph(ep), [ep])
  const [nodes, setNodes, onNodesChange] = useNodesState(initN)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initE)

  // ep prop 변경 시 그래프 재구성 (key prop 없이도 안전)
  useEffect(() => {
    const { nodes: n, edges: e } = buildGraph(ep)
    setNodes(n)
    setEdges(e)
  }, [ep, setNodes, setEdges])

  const onConnect = useCallback(
    (params: Connection) => setEdges(eds => addEdge(params, eds)),
    [setEdges],
  )

  return (
    <div className="w-full h-full relative bg-slate-950">
      {/* 범례 */}
      <div className="absolute top-2 right-2 z-10 flex flex-wrap gap-1.5 bg-slate-900/90 border border-slate-700/50 rounded-lg px-2 py-1.5 select-none pointer-events-none">
        {[
          { color: '#fb923c', label: 'JSP' },
          { color: '#c084fc', label: 'WebSquare' },
          { color: '#60a5fa', label: 'Controller' },
          { color: '#a78bfa', label: 'Service' },
          { color: '#34d399', label: 'MyBatis' },
        ].map(item => (
          <div key={item.label} className="flex items-center gap-1">
            <div className="w-2 h-2 rounded-sm" style={{ background: item.color }} />
            <span className="text-[9px] text-slate-400">{item.label}</span>
          </div>
        ))}
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        minZoom={0.2}
        maxZoom={2.5}
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
        <Controls className="!bg-slate-800 !border-slate-700" />
        <MiniMap
          className="!bg-slate-900 !border-slate-700"
          nodeColor={n =>
            n.type === 'jsp'        ? (n.data?.sourceType === 'WEBSQUARE' ? '#c084fc' : '#fb923c') :
            n.type === 'controller' ? '#60a5fa' :
            n.type === 'service'    ? '#a78bfa' :
            n.type === 'mybatis'    ? '#34d399' : '#64748b'
          }
        />
      </ReactFlow>

      <InfoPanel ep={ep} />
    </div>
  )
}
