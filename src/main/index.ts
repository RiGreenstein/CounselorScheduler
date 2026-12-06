// Electron main process: one window, a folder picker, and file access limited to the chosen school folder.
import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron'
import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const configPath = () => path.join(app.getPath('userData'), 'config.json')
const devUrl = process.env['ELECTRON_RENDERER_URL']

function loadConfig(): { folder?: string } {
  try {
    return JSON.parse(readFileSync(configPath(), 'utf8'))
  } catch {
    return {}
  }
}

/** Folders the user picked. The renderer can only touch files inside these. */
const allowed = new Set<string>()

function inside(folder: string, rel: string): string {
  if (!allowed.has(folder)) throw new Error('Folder was not chosen by the user')
  const full = path.resolve(folder, rel)
  if (full !== folder && !full.startsWith(folder + path.sep)) throw new Error('Path leaves the school folder')
  return full
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#f3f5f8',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => {
    if (!devUrl || !url.startsWith(devUrl)) e.preventDefault()
  })
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  // Student data never leaves this computer: block every request that is not the app's own files.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const url = details.url
    const local =
      url.startsWith('file:') || url.startsWith('devtools:') || url.startsWith('blob:') || url.startsWith('data:') ||
      (devUrl !== undefined && (url.startsWith(devUrl) || url.startsWith(devUrl.replace('http', 'ws'))))
    cb({ cancel: !local })
  })

  const saved = loadConfig().folder
  if (saved && existsSync(saved)) allowed.add(saved)

  ipcMain.handle('lastFolder', () => (saved && allowed.has(saved) ? saved : null))

  ipcMain.handle('pickFolder', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose the shared school folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return null
    const folder = path.resolve(res.filePaths[0])
    allowed.add(folder)
    writeFileSync(configPath(), JSON.stringify({ folder }))
    return folder
  })

  ipcMain.handle('readText', async (_e, folder: string, rel: string) => {
    try {
      return await readFile(inside(folder, rel), 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  })

  ipcMain.handle('writeText', async (_e, folder: string, rel: string, text: string) => {
    const full = inside(folder, rel)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, text, 'utf8')
  })

  ipcMain.handle('appendLine', async (_e, folder: string, rel: string, line: string) => {
    const full = inside(folder, rel)
    await mkdir(path.dirname(full), { recursive: true })
    await appendFile(full, line + '\n', 'utf8')
  })

  ipcMain.handle('listDir', async (_e, folder: string, rel: string) => {
    try {
      return await readdir(inside(folder, rel))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
  })

  ipcMain.handle('saveFile', async (_e, defaultName: string, text: string) => {
    const res = await dialog.showSaveDialog({ defaultPath: defaultName })
    if (res.canceled || !res.filePath) return false
    await writeFile(res.filePath, text, 'utf8')
    return true
  })

  ipcMain.handle('showFolder', (_e, folder: string) => shell.openPath(inside(folder, '.')))

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
