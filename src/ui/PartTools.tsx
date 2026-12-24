import { clearPatternTrack, getPart, pastePart } from '../model/project'
import { useStore, useStoreApi } from '../state/store'

/** Copy, Paste and Clear for what the selected track plays in the selected pattern. */
export function PartTools({ patternId, trackId }: { patternId: string; trackId: string }) {
  const store = useStoreApi()
  const kind = useStore((s) => s.project.tracks.find((t) => t.id === trackId)?.kind)
  const clipboard = useStore((s) => s.ui.clipboard)
  const canPaste = clipboard !== null && clipboard.kind === kind

  return (
    <div className="part-tools">
      <button
        title="Copy what this track plays in this pattern"
        onClick={() => {
          const part = getPart(store.getState().project, patternId, trackId)
          if (part) store.setUi({ clipboard: part })
        }}
      >
        Copy
      </button>
      <button
        disabled={!canPaste}
        title={
          clipboard !== null && !canPaste
            ? `The copied part is for a ${clipboard.kind === 'drums' ? 'drum' : 'synth'} track`
            : 'Replace this part with the copied one'
        }
        onClick={() => {
          if (clipboard) store.edit((p) => pastePart(p, patternId, trackId, clipboard))
        }}
      >
        Paste
      </button>
      <button onClick={() => store.edit((p) => clearPatternTrack(p, patternId, trackId))}>
        Clear
      </button>
    </div>
  )
}
