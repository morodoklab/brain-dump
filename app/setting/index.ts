import { parseConfig, parseNotes, sortNotesNewestFirst } from '../shared/notes.js'
import { formatNoteTime } from '../utils/format.js'

const styles = {
  page: {
    padding: '16px',
    paddingBottom: '32px',
    background: '#f4f4f6'
  },
  card: {
    background: '#ffffff',
    borderRadius: '12px',
    padding: '14px',
    marginBottom: '12px'
  },
  pageTitle: {
    fontSize: '20px',
    fontWeight: '700',
    color: '#1c1c1e',
    marginBottom: '12px'
  },
  cardTitle: {
    fontSize: '17px',
    fontWeight: '700',
    color: '#1c1c1e',
    marginBottom: '4px'
  },
  cardHint: {
    fontSize: '13px',
    color: '#3a3a40',
    lineHeight: '18px',
    marginBottom: '10px'
  },
  inputLabel: {
    fontSize: '12px',
    color: '#6b6b73',
    marginBottom: '4px'
  },
  input: {
    height: '38px',
    width: '100%',
    background: '#f7f7f9',
    borderStyle: 'solid',
    borderColor: '#dcdce2',
    borderWidth: '1px',
    borderRadius: '8px',
    padding: '0 10px'
  },
  warning: {
    fontSize: '13px',
    color: '#b3261e',
    marginTop: '8px'
  },
  saved: {
    fontSize: '13px',
    color: '#1b7f3b',
    marginTop: '8px'
  },
  saveButton: {
    height: '42px',
    borderRadius: '10px',
    background: '#2f6fed',
    color: '#ffffff',
    marginTop: '12px'
  },
  noteCard: {
    background: '#f7f7f9',
    borderRadius: '10px',
    padding: '12px',
    marginBottom: '10px'
  },
  noteTitle: {
    fontSize: '16px',
    fontWeight: '700',
    color: '#1c1c1e',
    lineHeight: '22px',
    marginBottom: '4px'
  },
  noteDate: {
    fontSize: '12px',
    color: '#6b6b73',
    marginBottom: '6px'
  },
  noteSummary: {
    fontSize: '14px',
    color: '#3a3a40',
    lineHeight: '20px'
  },
  emptyNotes: {
    fontSize: '14px',
    color: '#6b6b73',
    lineHeight: '20px'
  }
}

AppSettingsPage({
  build(props: any) {
    const storage = props && props.settingsStorage ? props.settingsStorage : null
    const rawConfig = storage ? storage.getItem('config') : null
    const config = parseConfig(rawConfig)
    const savedFlag = storage ? storage.getItem('configSaved') : null
    const saved = savedFlag === '1' || savedFlag === 1 || savedFlag === true
    const notes = sortNotesNewestFirst(parseNotes(storage ? storage.getItem('notes') : null, 100))

    const configChildren: unknown[] = [
      Text({ style: styles.cardTitle }, 'Groq API key'),
      Text({ style: styles.cardHint }, 'Required. Use your own Groq API key.'),
      TextInput({
        label: 'Groq API key',
        settingsKey: 'groqKeyDraft',
        labelStyle: styles.inputLabel,
        subStyle: styles.input
      })
    ]
    if (!config) {
      configChildren.push(
        Text({ style: styles.warning }, 'No Groq API key saved yet. Add one to enable uploads.')
      )
    } else if (saved) {
      configChildren.push(Text({ style: styles.saved }, 'Saved. Uploads use your key.'))
    }
    configChildren.push(
      Button({
        label: 'Save key',
        style: styles.saveButton,
        onClick: () => {
          if (!storage) return
          const raw = storage.getItem('groqKeyDraft')
          const key = typeof raw === 'string' ? raw.trim() : ''
          storage.setItem('config', JSON.stringify({ groqApiKey: key }))
          storage.setItem('configSaved', key ? '1' : '0')
        }
      })
    )

    const notesChildren: unknown[] = [Text({ style: styles.cardTitle }, 'Notes')]
    if (notes.length === 0) {
      notesChildren.push(
        Text({ style: styles.emptyNotes }, 'No notes yet. Record one on your watch.')
      )
    } else {
      for (let index = 0; index < notes.length; index += 1) {
        const note = notes[index]
        notesChildren.push(
          View({ style: styles.noteCard }, [
            Text({ style: styles.noteTitle }, note.title || 'Untitled note'),
            Text({ style: styles.noteDate }, formatNoteTime(note.recordedAt) || ' '),
            Text({ style: styles.noteSummary }, note.summary || ' ')
          ])
        )
      }
    }

    return View({ style: styles.page }, [
      Text({ style: styles.pageTitle }, 'Brain Dump'),
      View({ style: styles.card }, configChildren),
      View({ style: styles.card }, notesChildren)
    ])
  }
})
