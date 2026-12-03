import { useSettings } from './useSettings'
import { Row, Opts, Switch } from './controls'
import RequestBox from './RequestBox'

const LANGS = {
  cpp: { name: 'C++', icon: 'code', blurb: 'From zero, or a quick revise of the essentials' },
  rust: { name: 'Rust', icon: 'deployed_code', blurb: 'Taught from zero, compared with C++' },
}

// "What you're learning": the tracks in the drawer's track menu, per language. Everything applies at once.
export default function LearningSection() {
  const [settings, update] = useSettings()
  const tracks = settings.tracks.filter(t => LANGS[t.id])
  const setTrack = (id, patch) => update({ tracks: settings.tracks.map(t => (t.id === id ? { ...t, ...patch } : t)) })
  // Moves within the listed tracks (the same list the arrows are disabled against); unknown entries keep their slots.
  function move(id, d) {
    const i = tracks.findIndex(t => t.id === id), j = i + d
    if (j < 0 || j >= tracks.length) return
    const moved = [...tracks]
    ;[moved[i], moved[j]] = [moved[j], moved[i]]
    let k = 0
    update({ tracks: settings.tracks.map(t => (LANGS[t.id] ? moved[k++] : t)) })
  }
  return (
    <>
      <div className="card st-pad">
        <h3>What you're learning</h3>
        <p className="st-sub st-small st-lead">These are the tracks in the drawer's track menu. Hide what you do not use, set the mode C++ opens in, and put your main language first. Nothing is locked.</p>
        {tracks.map((t, i) => {
          const L = LANGS[t.id]
          return (
            <div key={t.id} className={`st-lang${t.show ? '' : ' off'}`}>
              <div className="st-lh">
                <span className="st-ic"><span className="ms">{L.icon}</span></span>
                <div className="st-grow"><b>{L.name}</b><br /><span className="st-sub st-small">{L.blurb}</span></div>
                <span className="st-mv">
                  <button aria-label={`Move ${L.name} up`} disabled={i === 0} onClick={() => move(t.id, -1)}><span className="ms">arrow_upward</span></button>
                  <button aria-label={`Move ${L.name} down`} disabled={i === tracks.length - 1} onClick={() => move(t.id, 1)}><span className="ms">arrow_downward</span></button>
                </span>
              </div>
              <Row title="Show in the track menu" desc={t.show ? 'Listed in the drawer menu.' : 'Hidden from the menu.'}>
                <Switch label={`Show ${L.name}`} on={t.show} onChange={show => setTrack(t.id, { show })} />
              </Row>
              {t.id === 'cpp' && (
                <Row title="Opens in" desc="The mode you land on when you pick C++.">
                  <Opts label="C++ opens in" value={t.opens === 'revise' ? 'revise' : 'learn'} onPick={opens => setTrack('cpp', { opens })}
                    options={[['learn', 'Learn'], ['revise', 'Revise']]} />
                </Row>
              )}
            </div>
          )
        })}
      </div>
      <div className="card st-pad">
        <h3>Something else</h3>
        <p className="st-sub st-small st-lead">Not here yet? Tell us and we may add it.</p>
        <RequestBox goals={settings.goals} />
      </div>
    </>
  )
}
