import { ART } from './art'
import { Brand, Group, Item } from '../workbench/DrawerParts'
import AccountRow from '../workbench/AccountRow'
import { TrackRow } from '../workbench/TrackMenu'

// The lesson list for a track. `track`/`path`/`onTrackPick` drive the track row under the Foundations | Problems switch
// (`path` is the C++ Learn | Revise choice). Optional extras: `stageArt(stage)` for a custom stage icon, `markOf(lesson)` for a per-kind marker, `legend`, `className`.
export default function Drawer({
  stages, total, doneCount, againList, isDone, isDue, currentId, inRedo, justDone, open, onToggleGroup, onPick, onMin, onTheme, onMode,
  track = 'cpp', path, onTrackPick, stageArt, markOf, legend, className = '', emptyText = 'No lessons yet',
}) {
  const inAgainNow = inRedo && againList.some(a => a.id === currentId)
  return (
    <aside className={`drawer ${className}`.trim()}>
      <Brand mode="foundations" onMode={onMode} onMin={onMin} onTheme={onTheme} />
      {onTrackPick && <TrackRow track={track} path={path} progress={{ done: doneCount, total }} onPick={onTrackPick} />}
      <nav className="nav">
        {againList.length > 0 && (
          <Group id="again" open={open.again} name="Write again" count={againList.length} onToggle={onToggleGroup}
            art={<span className="art ic"><span className="ms">replay</span></span>}>
            {againList.map(l => (
              <Item key={l.id} title={l.title} again done mark={markOf?.(l)} onPick={() => onPick(l.id, true)} current={inAgainNow && l.id === currentId} />
            ))}
          </Group>
        )}
        {stages.map(s => {
          const done = s.lessons.filter(l => isDone(l.id)).length
          return (
            <Group key={s.id} id={s.id} open={open[s.id]} name={s.name} count={`${done}/${s.lessons.length}`}
              onToggle={onToggleGroup} art={stageArt ? stageArt(s) : <span className="art">{ART[s.art]}</span>}>
              {s.lessons.length === 0 && <div className="item dim"><span className="ttl">{emptyText}</span></div>}
              {s.lessons.map(l => (
                <Item key={l.id} title={l.title} done={isDone(l.id)} due={isDue(l.id)} current={!inAgainNow && l.id === currentId}
                  justDone={justDone === l.id} mark={markOf?.(l)} onPick={() => onPick(l.id, false)} />
              ))}
            </Group>
          )
        })}
      </nav>
      {legend}
      <AccountRow />
    </aside>
  )
}
