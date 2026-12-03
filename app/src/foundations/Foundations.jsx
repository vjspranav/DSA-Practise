import { STAGES, LESSONS } from '../data/foundations'
import Workbench from './Workbench'
import Track from '../workbench/Track'
import './foundations.css'

// The C++ track. `store` is the shared state from App: lessons, plus the theme / collapsed drawer / open groups
// both modes use. `onPick` applies a track row choice; `path` is the Learn | Revise choice.
export default function Foundations({ store, onMode, onPick, path }) {
  return (
    <Track
      prefs={store} store={store} stages={STAGES} lessons={LESSONS} Workbench={Workbench} onMode={onMode}
      drawerProps={{ track: 'cpp', path, onTrackPick: onPick }}
    />
  )
}
