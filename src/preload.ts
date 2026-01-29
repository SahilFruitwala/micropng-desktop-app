import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  selectFiles: () => ipcRenderer.invoke('select-files'),
  compressFile: (data: { filePath: string, options: any }) => ipcRenderer.invoke('compress-file', data),
  compressBatch: (data: { files: any[], options: any }) => ipcRenderer.invoke('compress-batch', data),
  saveFile: (data: { tempPath: string, originalPath: string }) => ipcRenderer.invoke('save-file', data),
  saveBatch: (data: { items: any[] }) => ipcRenderer.invoke('save-batch', data),
  scanFolder: (folderPath: string) => ipcRenderer.invoke('scan-folder', folderPath),
  clearTempFiles: () => ipcRenderer.invoke('clear-temp-files'),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
});
