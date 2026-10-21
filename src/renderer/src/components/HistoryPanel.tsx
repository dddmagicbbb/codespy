import { useState, useEffect } from 'react'

interface Props {
  onLoad: (entry: HistoryEntry) => void
  onReanalyze: (sourceDir: string) => void
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso)
    return d.toLocaleDateString('ko-KR', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function FolderIcon() {
  return (
    <svg className="w-5 h-5 text-blue-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v8.25" />
    </svg>
  )
}

export default function HistoryPanel({ onLoad, onReanalyze }: Props) {
  const [entries, setEntries]     = useState<HistoryEntry[]>([])
  const [loading, setLoading]     = useState(true)
  const [removing, setRemoving]   = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    const list = await window.electronAPI.historyGetAll()
    setEntries(list)
    setLoading(false)
  }

  useEffect(() => { refresh() }, [])

  const handleRemove = async (source_dir: string) => {
    setRemoving(source_dir)
    await window.electronAPI.historyRemove(source_dir)
    await refresh()
    setRemoving(null)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-slate-500 text-sm">
        <span className="w-4 h-4 border-2 border-slate-600 border-t-blue-400 rounded-full animate-spin mr-2" />
        이력 로드 중...
      </div>
    )
  }

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-8">
        <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center">
          <svg className="w-8 h-8 text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round"
              d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div>
          <p className="text-slate-300 font-medium">분석 이력이 없습니다</p>
          <p className="text-slate-500 text-sm mt-1">설정 탭에서 프로젝트를 분석하면 여기에 기록됩니다.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-semibold text-white">분석 이력</h2>
            <p className="text-xs text-slate-400 mt-0.5">이전에 분석한 프로젝트를 재분석 없이 즉시 조회합니다.</p>
          </div>
          <span className="text-xs text-slate-500 bg-slate-800 px-2.5 py-1 rounded-full border border-slate-700">
            {entries.length}개 프로젝트
          </span>
        </div>

        <div className="space-y-3">
          {entries.map((entry) => (
            <HistoryCard
              key={entry.source_dir}
              entry={entry}
              removing={removing === entry.source_dir}
              onLoad={() => onLoad(entry)}
              onReanalyze={() => onReanalyze(entry.source_dir)}
              onRemove={() => handleRemove(entry.source_dir)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function HistoryCard({
  entry, removing, onLoad, onReanalyze, onRemove
}: {
  entry: HistoryEntry
  removing: boolean
  onLoad: () => void
  onReanalyze: () => void
  onRemove: () => void
}) {
  const { summary } = entry

  return (
    <div className="bg-slate-800 border border-slate-700 rounded-xl p-4 hover:border-slate-600 transition-colors">
      <div className="flex items-start gap-3">
        <FolderIcon />

        {/* 프로젝트 정보 */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-semibold text-white text-sm truncate">{entry.folder_name}</span>
            <span className="text-[10px] text-slate-500 shrink-0">{formatDate(entry.analyzed_at)}</span>
          </div>
          <p className="text-xs text-slate-500 truncate mb-3" title={entry.source_dir}>
            {entry.source_dir}
          </p>

          {/* 통계 배지 */}
          <div className="flex flex-wrap gap-2">
            <StatBadge color="blue" label="엔드포인트" value={summary.total_endpoints} />
            <StatBadge color="emerald" label="테이블" value={summary.unique_tables} />
            {entry.mybatis_sql_count > 0 && (
              <StatBadge color="violet" label="MyBatis SQL" value={entry.mybatis_sql_count} />
            )}
            {entry.websquare_url_count > 0 && (
              <StatBadge color="amber" label="WebSquare URL" value={entry.websquare_url_count} />
            )}
            {entry.jsp_url_count > 0 && (
              <StatBadge color="slate" label="JSP URL" value={entry.jsp_url_count} />
            )}
          </div>
        </div>

        {/* 액션 버튼 */}
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          <button
            onClick={onLoad}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors"
            title="캐시에서 즉시 조회"
          >
            조회
          </button>
          <button
            onClick={onReanalyze}
            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium rounded-lg transition-colors"
            title="이 폴더를 다시 분석"
          >
            재분석
          </button>
          <button
            onClick={onRemove}
            disabled={removing}
            className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-slate-700 rounded-lg transition-colors disabled:opacity-40"
            title="이력에서 삭제"
          >
            {removing
              ? <span className="w-3.5 h-3.5 border border-slate-500 border-t-transparent rounded-full animate-spin block" />
              : <TrashIcon />
            }
          </button>
        </div>
      </div>
    </div>
  )
}

function StatBadge({ color, label, value }: { color: string; label: string; value: number }) {
  const colors: Record<string, string> = {
    blue:    'bg-blue-900/40 text-blue-300 border-blue-700/40',
    emerald: 'bg-emerald-900/40 text-emerald-300 border-emerald-700/40',
    violet:  'bg-violet-900/40 text-violet-300 border-violet-700/40',
    amber:   'bg-amber-900/40 text-amber-300 border-amber-700/40',
    slate:   'bg-slate-700/60 text-slate-300 border-slate-600/40',
  }
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] border ${colors[color] ?? colors.slate}`}>
      <strong>{value.toLocaleString()}</strong> {label}
    </span>
  )
}

function TrashIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
    </svg>
  )
}
