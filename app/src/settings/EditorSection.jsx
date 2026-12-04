import { useSettings } from './useSettings'
import { Row, Opts, Switch } from './controls'

const SIZES = [12, 13.5, 15, 17]
const ACCEPT = {
  enter: 'Enter accepts the highlighted suggestion; Tab also accepts one when the list is open.',
  tab: 'Tab accepts a suggestion; Enter always starts a new line.',
}

// The four editor rows, shared by Settings and onboarding's "Editor basics" step.
export function EditorRows() {
  const [s, update] = useSettings()
  return (
    <>
      <Row title="Theme" desc="Follow your device, or pick one.">
        <Opts label="Theme" value={s.theme} onPick={theme => update({ theme })}
          options={[['light', 'Light'], ['dark', 'Dark'], ['system', 'System', true]]} />
      </Row>
      <Row title="Text size" desc="How large code appears in lessons and problems.">
        <Opts label="Text size" value={s.fontSize} onPick={fontSize => update({ fontSize })}
          options={SIZES.map(n => [n, String(n), n === 13.5])} />
      </Row>
      <Row title="Autocomplete in lessons" desc="Suggests names as you type. On is recommended; turn it off if you want to recall syntax yourself.">
        <Switch label="Autocomplete in lessons" on={s.autocomplete} onChange={autocomplete => update({ autocomplete })} />
      </Row>
      <Row title="Accept a suggestion with" desc={ACCEPT[s.acceptKey]}>
        <Opts label="Accept a suggestion with" value={s.acceptKey} onPick={acceptKey => update({ acceptKey })}
          options={[['enter', 'Enter', true], ['tab', 'Tab']]} />
      </Row>
    </>
  )
}

export default function EditorSection() {
  return (
    <div className="card st-pad">
      <h3>Editor</h3>
      <EditorRows />
    </div>
  )
}
