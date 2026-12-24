import { contextBridge, ipcRenderer, webUtils } from 'electron'

/** Arayüzün dış dünyayla tek bağı. Dosya yolu yalnız kullanıcının bıraktığı gerçek dosyadan alınır. */
contextBridge.exposeInMainWorld('trio', {
  call: (channel: string, input?: unknown) => ipcRenderer.invoke('trio', channel, input),
  on: (listener: (event: unknown) => void) => {
    const handler = (_: unknown, event: unknown) => listener(event)
    ipcRenderer.on('trio:event', handler)
    return () => { ipcRenderer.off('trio:event', handler) }
  },
  drop: (files: File[], projectId: string | null) => ipcRenderer.invoke('trio:drop', files.map(f => webUtils.getPathForFile(f)).filter(Boolean), projectId)
})
