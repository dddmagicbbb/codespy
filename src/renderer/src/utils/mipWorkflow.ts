// MiPlatform 메뉴 기준 화면 연계 workflow 계산
// - 지정한 메뉴의 화면에서 시작해 Open / Dialog 연계를 따라 도달하는 화면을 단계별로 모은다.
// - 같은 workflow 안에서 한 화면이 C/U/D 한 테이블을 다른 화면이 R 하면 데이터 연계로 본다.
import type { MipResult, MipScreen, MipLink } from '../App'

export interface MenuPick {
  menu_id:   string
  menu_name: string
  screen_id: string   // 화면을 찾지 못하면 ''
}

export interface ParsedMenuList {
  picks:      MenuPick[]
  unresolved: string[]  // 해석하지 못한 입력 줄
}

export type NodeRole = 'start' | 'linked' | 'outside'

export interface WfNode {
  screen:    MipScreen
  role:      NodeRole     // start: 지정 메뉴 화면 / linked: 메뉴 없는 화면(팝업 등) / outside: 지정하지 않은 메뉴 화면
  depth:     number
  start_ids: string[]     // 이 화면에 도달한 시작 화면
}

export interface WfNavEdge {
  from:    string
  to:      string
  link:    MipLink
}

export interface WfDataEdge {
  from:   string   // 쓰는 화면
  to:     string   // 읽는 화면
  table:  string
  write:  string   // 쓰는 화면의 C/U/D
}

export interface WfStep {
  depth:  number
  screen: MipScreen
  role:   NodeRole
  via:    WfNavEdge | null
}

export interface Workflow {
  nodes:     WfNode[]
  navEdges:  WfNavEdge[]
  dataEdges: WfDataEdge[]
  chains:    { pick: MenuPick; steps: WfStep[] }[]
  tables:    { table: string; ops: Record<string, string> }[]   // 테이블별 화면 CRUD
  missing:   MenuPick[]                                       // 화면 파일을 찾지 못한 메뉴
}

const norm = (s: string) => s.trim().toLowerCase()

/** 메뉴 ID 와 연결된 화면 ID */
export function menuPicks(mip: MipResult): MenuPick[] {
  return mip.menus.map(m => ({
    menu_id:   m.menu_id,
    menu_name: m.menu_name,
    screen_id: mip.screens.find(s => s.menu_id === m.menu_id)?.screen_id ?? '',
  }))
}

/**
 * 붙여넣은 메뉴 목록을 해석한다. 한 줄에 하나, 탭·콤마로 나뉜 열 중 하나라도
 * 메뉴 ID / 메뉴명 / 화면 ID / 화면 URL(CUS::CUS0010.xml) 과 맞으면 인정한다.
 */
export function parseMenuList(text: string, mip: MipResult): ParsedMenuList {
  const all = menuPicks(mip)
  const picks: MenuPick[] = []
  const unresolved: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const tokens = line.split(/[\t,;|]/).map(norm).filter(Boolean)
    let hit: MenuPick | undefined
    for (const t of tokens) {
      hit = all.find(p => norm(p.menu_id) === t)
        ?? mip.screens
          .filter(s => norm(s.screen_id) === t || norm(s.screen_url) === t || norm(s.file_name) === t)
          .map(s => all.find(p => p.screen_id === s.screen_id)
            ?? { menu_id: s.menu_id, menu_name: s.menu_name || s.title, screen_id: s.screen_id })[0]
        ?? all.find(p => p.menu_name && norm(p.menu_name) === t)
      if (hit) break
    }
    if (hit) {
      if (!picks.some(p => p.menu_id === hit!.menu_id && p.screen_id === hit!.screen_id)) picks.push(hit)
    } else {
      unresolved.push(line.trim())
    }
  }
  return { picks, unresolved }
}

/** 지정한 메뉴에서 시작하는 workflow 를 계산한다. followOutside=false 면 지정 외 메뉴 화면에서 멈춘다. */
export function buildWorkflow(mip: MipResult, picks: MenuPick[], followOutside: boolean): Workflow {
  const byId = new Map(mip.screens.map(s => [s.screen_id, s]))
  const selectedMenus = new Set(picks.map(p => p.menu_id).filter(Boolean))
  const startIds = new Set(picks.map(p => p.screen_id).filter(Boolean))

  const roleOf = (s: MipScreen): NodeRole =>
    startIds.has(s.screen_id) ? 'start'
      : s.menu_id && !selectedMenus.has(s.menu_id) ? 'outside'
      : 'linked'

  const nodes = new Map<string, WfNode>()
  const navEdges: WfNavEdge[] = []
  const navKeys = new Set<string>()
  const chains: Workflow['chains'] = []

  for (const pick of picks) {
    const start = byId.get(pick.screen_id)
    if (!start) continue
    const steps: WfStep[] = []
    const seen = new Set<string>([start.screen_id])
    const queue: { s: MipScreen; depth: number; via: WfNavEdge | null }[] = [{ s: start, depth: 0, via: null }]
    while (queue.length > 0) {
      const { s, depth, via } = queue.shift()!
      const role = depth === 0 ? 'start' : roleOf(s)
      steps.push({ depth, screen: s, role, via })

      const node = nodes.get(s.screen_id)
      if (node) {
        node.depth = Math.min(node.depth, depth)
        if (!node.start_ids.includes(start.screen_id)) node.start_ids.push(start.screen_id)
      } else {
        nodes.set(s.screen_id, { screen: s, role: roleOf(s), depth, start_ids: [start.screen_id] })
      }
      // 다른 지정 메뉴 화면은 자기 흐름에서 따로 펼치므로 멈추고, 지정 외 메뉴 화면은 옵션이 켜져 있을 때만 따라간다
      if (depth > 0 && (role === 'start' || (role === 'outside' && !followOutside))) continue

      for (const link of s.links) {
        const target = link.target_screen ? byId.get(link.target_screen) : undefined
        if (!target) continue
        const edge = { from: s.screen_id, to: target.screen_id, link }
        const key = `${s.screen_id}>${target.screen_id}>${link.trigger?.comp_id ?? ''}.${link.trigger?.event ?? ''}>${link.method}`
        if (!navKeys.has(key)) { navKeys.add(key); navEdges.push(edge) }
        if (seen.has(target.screen_id)) continue
        seen.add(target.screen_id)
        queue.push({ s: target, depth: depth + 1, via: edge })
      }
    }
    chains.push({ pick, steps })
  }

  // 데이터 연계: 같은 workflow 안에서 쓰는 화면 → 읽는 화면
  const wfScreens = [...nodes.values()].map(n => n.screen)
  const dataEdges: WfDataEdge[] = []
  const tableOps = new Map<string, Record<string, string>>()
  for (const s of wfScreens) {
    for (const [t, ops] of Object.entries(s.crud)) {
      if (!tableOps.has(t)) tableOps.set(t, {})
      tableOps.get(t)![s.screen_id] = ops
    }
  }
  for (const [table, ops] of tableOps) {
    for (const [writer, wops] of Object.entries(ops)) {
      const write = wops.replace(/R/g, '')
      if (!write) continue
      for (const [reader, rops] of Object.entries(ops)) {
        if (reader !== writer && rops.includes('R')) dataEdges.push({ from: writer, to: reader, table, write })
      }
    }
  }

  return {
    nodes:    [...nodes.values()],
    navEdges,
    dataEdges,
    chains,
    tables:   [...tableOps.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([table, ops]) => ({ table, ops })),
    missing:  picks.filter(p => !byId.has(p.screen_id)),
  }
}

export function triggerText(link: MipLink): string {
  const t = link.trigger ? `${link.trigger.comp_id}.${link.trigger.event}` : link.path[0] ?? ''
  return `${t} → ${link.path.join(' → ')}`
}
