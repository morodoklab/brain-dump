import { BaseApp } from '@zeppos/zml/base-app'
import { LocalStorage } from '@zos/storage'
import { readdirSync, rmSync } from '@zos/fs'
import { parsePendingList } from './shared/pending.js'

function basename(path) {
  if (typeof path !== 'string') return ''
  const parts = path.split('/')
  return parts[parts.length - 1]
}

function listDataFiles() {
  const roots = ['data://', '']
  for (let index = 0; index < roots.length; index += 1) {
    try {
      const names = readdirSync({ path: roots[index] })
      if (names && names.length >= 0) return names
    } catch (error) {
      // Try the next root form.
    }
  }
  return []
}

function cleanupOrphanRecordings() {
  try {
    const storage = new LocalStorage()
    const pending = parsePendingList(storage.getItem('pendingNotes', []))
    const keep = {}
    for (let index = 0; index < pending.length; index += 1) {
      const path = pending[index].path
      keep[path] = true
      keep[basename(path)] = true
    }
    const names = listDataFiles()
    for (let index = 0; index < names.length; index += 1) {
      const name = names[index]
      if (typeof name !== 'string' || !/\.opus$/i.test(name)) continue
      const full =
        name.indexOf('://') >= 0 ? name : 'data://' + name.replace(/^\/+/, '')
      if (keep[full] || keep[basename(full)]) continue
      try {
        rmSync({ path: full })
      } catch (error) {
        // Leave files that cannot be removed for the next launch.
      }
    }
  } catch (error) {
    // Cleanup is best effort.
  }
}

App(
  BaseApp({
    globalData: {},
    onCreate() {
      cleanupOrphanRecordings()
    },
    onDestroy() {}
  })
)
