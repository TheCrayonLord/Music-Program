import {
  MAX_BACKUP_BYTES,
  MAX_BACKUP_SAMPLE_BYTES,
  backupFromText,
  projectToFile,
} from '../storage/backup'
import { loadSample, saveSample } from '../storage/samples'
import type { StoredSample } from '../storage/samples'
import { useCallback, useEffect, useRef, useState } from 'react'
import { askConfirm, askText } from './dialogs'
import {
  canShareFile,
  downloadFile,
  renderMp3File,
  renderWavFile,
  shareFile,
} from '../audio/exportFile'
import type { ExportFormat } from '../audio/exportFile'
import { createProject, newId, projectSampleIds, renameProject } from '../model/project'
import type { Project } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { deleteProject, listProjects, loadProject, saveProject } from '../storage/db'
import type { ProjectSummary } from '../storage/db'
import { usePlayback } from './playback'

function when(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function Projects() {
  const store = useStoreApi()
  const current = useStore((s) => s.project)
  const { stop, busy, setBusy } = usePlayback()
  const [saved, setSaved] = useState<ProjectSummary[] | null>(null)
  const [status, setStatus] = useState('')
  /** A rendered song waiting for the tap that sends it to the share sheet. */
  const [ready, setReady] = useState<File | null>(null)
  const [exporting, setExporting] = useState<ExportFormat>('wav')
  // One storage action at a time: a second tap while one is running is ignored, so Open,
  // New, Rename, Duplicate and Delete can never interleave.
  const working = useRef(false)
  const [locked, setLocked] = useState(false)
  const refreshSeq = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const exclusive = async (action: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setLocked(true)
    setStatus('')
    // A file made earlier may no longer match the projects once this is done.
    setReady(null)
    try {
      await action()
    } finally {
      working.current = false
      setLocked(false)
    }
  }

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    await store.flush()
    let list = await listProjects()
    // Closed in the meantime: nothing to show, and nothing more to write.
    if (!mounted.current) return
    const open = store.getState().project
    if (!list.some((p) => p.id === open.id)) {
      // A project that has never been edited has never been saved; store it now so that
      // leaving it, duplicating it or reloading the page all find it.
      await saveProject(open).catch(() => {})
      list = await listProjects()
    }
    // A newer refresh has started; let it have the last word.
    if (seq === refreshSeq.current) setSaved(list)
  }, [store])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // The open project is always listed, even before its first save reaches storage.
  const rows: ProjectSummary[] = [
    { id: current.id, name: current.name, updatedAt: current.updatedAt },
    ...(saved ?? []).filter((p) => p.id !== current.id),
  ].sort((a, b) => b.updatedAt - a.updatedAt)

  const close = () => store.setUi({ screen: 'main' })

  /** Saves the open project before leaving it; asks before abandoning work that cannot be saved. */
  const leaveCurrent = async (): Promise<boolean> => {
    stop()
    if (await store.flush()) return true
    return askConfirm({
      message:
        "This project couldn't be saved on this device. Leave it anyway and lose the unsaved changes?",
      action: 'Leave',
    })
  }

  const open = async (id: string) => {
    if (id === current.id) return close()
    const project = await loadProject(id)
    if (!project) {
      setStatus('That project is no longer on this device.')
      return refresh()
    }
    if (!(await leaveCurrent())) return
    store.open(project)
    close()
  }

  const createNew = async () => {
    if (!(await leaveCurrent())) return
    const project = createProject()
    store.open(project)
    // Store it straight away so it shows up in the list even before the first edit.
    await saveProject(project).catch(() => {})
    close()
  }

  const rename = async (row: ProjectSummary) => {
    const name = await askText({ title: 'Project name', value: row.name })
    if (name === null) return
    if (row.id === current.id) {
      store.edit((p) => renameProject(p, name))
    } else {
      const project = await loadProject(row.id)
      if (project) {
        await saveProject(renameProject(project, name)).catch(() =>
          setStatus(`Couldn't rename "${row.name}" — this device refused to save it.`),
        )
      }
    }
    await refresh()
  }

  const duplicate = async (row: ProjectSummary) => {
    const source = row.id === current.id ? current : await loadProject(row.id)
    if (!source) return refresh()
    const copy: Project = {
      ...structuredClone(source),
      id: newId(),
      name: `${source.name.slice(0, 55)} copy`,
      updatedAt: Date.now(),
    }
    try {
      await saveProject(copy)
    } catch {
      setStatus("Couldn't save the copy on this device.")
    }
    await refresh()
  }

  const remove = async (row: ProjectSummary) => {
    const sure = await askConfirm({
      message: `Delete "${row.name}"? This cannot be undone.`,
      action: 'Delete',
    })
    if (!sure) return
    if (row.id === current.id) {
      stop()
      // Switch away first so a pending autosave cannot write the deleted project back.
      const others = (await listProjects()).filter((p) => p.id !== row.id)
      let next: Project | null = null
      for (const other of others) {
        next = await loadProject(other.id)
        if (next) break
      }
      store.open(next ?? createProject())
    }
    await deleteProject(row.id).catch(() => setStatus("Couldn't delete that project."))
    await refresh()
  }

  const runExport = async (format: ExportFormat) => {
    setExporting(format)
    stop()
    setBusy(true)
    setStatus('')
    setReady(null)
    try {
      const project = store.getState().project
      const file = await (format === 'mp3' ? renderMp3File(project) : renderWavFile(project))
      if (canShareFile(file)) {
        // Sharing needs a fresh tap, and the one that started the render is too old by now.
        setReady(file)
        setStatus('Your song is ready.')
      } else {
        downloadFile(file)
        setStatus('Exported.')
      }
    } catch (err) {
      setStatus(`Export failed: ${err instanceof Error ? err.message : 'unknown error'}`)
    } finally {
      setBusy(false)
    }
  }

  const backUp = async () => {
    const project = store.getState().project
    // The audio of imported sounds goes into the file too.
    const samples = (await Promise.all(projectSampleIds(project).map(loadSample))).filter(
      (sample): sample is StoredSample => sample !== null,
    )
    const audioBytes = samples.reduce((sum, sample) => sum + sample.bytes.byteLength, 0)
    if (audioBytes > MAX_BACKUP_SAMPLE_BYTES) {
      setStatus(
        'This project has too many imported sounds to fit in one backup file. Remove a few of the larger ones and try again.',
      )
      return
    }
    const file = projectToFile(project, samples)
    const lost = projectSampleIds(project).length - samples.length
    const note =
      lost === 0
        ? ''
        : ` ${lost} imported sound${lost === 1 ? ' is' : 's are'} not on this device and could not be included.`
    if (canShareFile(file)) {
      // Sharing needs a fresh tap: gathering the sounds may have used this one up.
      setReady(file)
      setStatus(`Your backup is ready.${note}`)
    } else {
      downloadFile(file)
      setStatus(`Backup saved to your downloads.${note}`)
    }
  }

  const restore = async (file: File) => {
    if (file.size > MAX_BACKUP_BYTES) {
      setStatus(`"${file.name}" is too large to be a Beat Maker project file.`)
      return
    }
    const backup = backupFromText(await file.text().catch(() => ''))
    if (!backup) {
      setStatus(`"${file.name}" isn't a Beat Maker project file.`)
      return
    }
    if (!(await leaveCurrent())) return
    const { project, samples, missing } = backup
    try {
      for (const sample of samples) await saveSample(sample)
      await saveProject(project)
    } catch {
      setStatus("Couldn't save the restored project on this device.")
      return
    }
    store.open(project)
    await refresh()
    setStatus(
      `Restored "${project.name}" as a new project.` +
        (missing > 0
          ? ` ${missing} sound${missing === 1 ? ' was' : 's were'} not in the file and could not be restored.`
          : ''),
    )
  }

  const shareReady = async () => {
    if (!ready) return
    const outcome = await shareFile(ready)
    if (outcome === 'shared') setStatus('Shared.')
    if (outcome === 'downloaded') setStatus('Saved to your downloads.')
  }

  const off = busy || locked

  return (
    <section className="projects" aria-label="Projects">
      <div className="projects-head">
        <h2>Projects</h2>
        <button aria-label="Close projects" disabled={busy} onClick={close}>
          ✕
        </button>
      </div>
      <div className="projects-actions">
        <button className="primary" disabled={off} onClick={() => void runExport('mp3')}>
          {busy && exporting === 'mp3' ? 'Rendering…' : 'Export MP3'}
        </button>
        <button disabled={off} onClick={() => void runExport('wav')}>
          {busy && exporting === 'wav' ? 'Rendering…' : 'Export WAV'}
        </button>
        {ready && (
          <button
            className="primary"
            aria-label={`Share or save ${ready.name}`}
            onClick={() => void shareReady()}
          >
            Share / save file
          </button>
        )}
        <button disabled={off} onClick={() => void exclusive(createNew)}>
          New project
        </button>
        <button disabled={off} onClick={() => void exclusive(backUp)}>
          Back up to file
        </button>
        <label className={off ? 'file-button disabled' : 'file-button'}>
          Restore from file
          <input
            type="file"
            accept=".json,application/json"
            disabled={off}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void exclusive(() => restore(file))
            }}
          />
        </label>
      </div>
      <p className="projects-status" role="status">
        {status}
      </p>
      <ul className="project-rows" aria-label="Saved projects">
        {rows.map((row) => (
          <li key={row.id} data-name={row.name} className={row.id === current.id ? 'open' : ''}>
            <button
              className="project-open"
              aria-label={`Open ${row.name}`}
              disabled={off}
              onClick={() => void exclusive(() => open(row.id))}
            >
              <span className="project-title">{row.name}</span>
              <span className="project-when">
                {row.id === current.id ? 'Open now · ' : ''}
                {when(row.updatedAt)}
              </span>
            </button>
            <button
              aria-label={`Rename ${row.name}`}
              disabled={off}
              onClick={() => void exclusive(() => rename(row))}
            >
              ✎
            </button>
            <button
              aria-label={`Duplicate ${row.name}`}
              disabled={off}
              onClick={() => void exclusive(() => duplicate(row))}
            >
              ⧉
            </button>
            <button
              className="danger"
              aria-label={`Delete ${row.name}`}
              disabled={off}
              onClick={() => void exclusive(() => remove(row))}
            >
              🗑
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
