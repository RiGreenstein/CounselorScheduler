import { contextBridge, ipcRenderer } from 'electron'

const api = {
  lastFolder: (): Promise<string | null> => ipcRenderer.invoke('lastFolder'),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('pickFolder'),
  readText: (folder: string, rel: string): Promise<string | null> => ipcRenderer.invoke('readText', folder, rel),
  writeText: (folder: string, rel: string, text: string): Promise<void> => ipcRenderer.invoke('writeText', folder, rel, text),
  appendLine: (folder: string, rel: string, line: string): Promise<void> => ipcRenderer.invoke('appendLine', folder, rel, line),
  listDir: (folder: string, rel: string): Promise<string[]> => ipcRenderer.invoke('listDir', folder, rel),
  saveFile: (defaultName: string, text: string): Promise<boolean> => ipcRenderer.invoke('saveFile', defaultName, text),
  showFolder: (folder: string): Promise<string> => ipcRenderer.invoke('showFolder', folder)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
