import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'path';
import fs from 'fs/promises';
import { compressImage, type CompressionOptions } from './compressor';

import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow: BrowserWindow | null = null;
const sessionTempFiles = new Set<string>();

async function trackTempFile(filePath: string) {
  sessionTempFiles.add(filePath);
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 600,
    height: 800,
    minWidth: 400,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    vibrancy: process.platform === 'darwin' ? 'under-window' : undefined,
    visualEffectState: 'active',
    backgroundColor: process.platform === 'darwin' ? '#00000000' : '#ffffff',
  });

  const indexPath = path.join(__dirname, 'renderer/index.html');
  mainWindow.loadFile(indexPath);
  
  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', async () => {
  for (const filePath of sessionTempFiles) {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore errors during final cleanup
    }
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

const SUPPORTED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];

async function getAllFiles(filePaths: string[]): Promise<{ name: string, path: string, size: number }[]> {
  const allFiles: { name: string, path: string, size: number }[] = [];

  async function scan(filePath: string) {
    const stats = await fs.stat(filePath);
    if (stats.isDirectory()) {
      const children = await fs.readdir(filePath);
      await Promise.all(children.map(child => scan(path.join(filePath, child))));
    } else {
      const ext = path.extname(filePath).toLowerCase();
      if (SUPPORTED_EXTENSIONS.includes(ext)) {
        allFiles.push({
          name: path.basename(filePath),
          path: filePath,
          size: stats.size,
        });
      }
    }
  }

  await Promise.all(filePaths.map(scan));
  return allFiles;
}

// IPC Handlers
ipcMain.handle('select-files', async () => {
  console.log('IPC: select-files called');
  try {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile', 'openDirectory', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'] }],
    });
    
    console.log('Dialog result:', result.canceled ? 'canceled' : `${result.filePaths.length} files`);
    if (result.canceled) return [];
    const files = await getAllFiles(result.filePaths);
    console.log('Detected files:', files.length);
    return files;
  } catch (error) {
    console.error('Select files error:', error);
    return [];
  }
});

ipcMain.handle('scan-folder', async (event, folderPath: string) => {
  try {
    return await getAllFiles([folderPath]);
  } catch (error) {
    console.error('Scan folder error:', error);
    return [];
  }
});

ipcMain.handle('compress-file', async (event, { filePath, options }: { filePath: string, options: CompressionOptions }) => {
  try {
    const buffer = await fs.readFile(filePath);
    const { buffer: processedBuffer, format } = await compressImage(buffer, options);
    
    // Save to temp file
    const tempDir = app.getPath('temp');
    const tempFileName = `micropng-preview-${Date.now()}.${format}`;
    const tempPath = path.join(tempDir, tempFileName);
    
    await fs.writeFile(tempPath, processedBuffer);
    await trackTempFile(tempPath);
    
    return { 
      success: true, 
      tempPath, 
      originalSize: buffer.length,
      compressedSize: processedBuffer.length,
      format 
    };
  } catch (error: any) {
    console.error('Compression IPC error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-file', async (event, { tempPath, originalPath }: { tempPath: string, originalPath: string }) => {
  try {
    const originalName = path.basename(originalPath, path.extname(originalPath));
    const format = path.extname(tempPath).slice(1);
    const defaultPath = path.join(path.dirname(originalPath), `${originalName}-compressed.${format}`);
    
    const saveResult = await dialog.showSaveDialog({
      defaultPath,
      filters: [{ name: 'Images', extensions: [format] }],
    });
    
    if (saveResult.canceled || !saveResult.filePath) return { success: false, error: 'Cancelled' };
    
    await fs.copyFile(tempPath, saveResult.filePath);
    
    return { success: true, savedPath: saveResult.filePath };
  } catch (error: any) {
      console.error('Save IPC error:', error);
      return { success: false, error: error.message };
  }
});

ipcMain.handle('compress-batch', async (event, { files, options }: { files: {path: string, name: string}[], options: CompressionOptions }) => {
  const results: any[] = [];
  const tempDir = app.getPath('temp');
  const CONCURRENCY_LIMIT = 4; // Safe default for most machines
  
  // Use a simple pool to limit concurrency
  const queue = [...files];
  const workers = Array(Math.min(CONCURRENCY_LIMIT, files.length)).fill(null).map(async (_, workerId) => {
    while (queue.length > 0) {
      const file = queue.shift()!;
      try {
        const buffer = await fs.readFile(file.path);
        const { buffer: processedBuffer, format } = await compressImage(buffer, options);
        
        const tempFileName = `micropng-batch-${Date.now()}-${workerId}-${results.length}.${format}`;
        const tempPath = path.join(tempDir, tempFileName);
        
        await fs.writeFile(tempPath, processedBuffer);
        await trackTempFile(tempPath);
        
        results.push({ 
          name: file.name, 
          success: true, 
          tempPath,
          originalPath: file.path,
          originalSize: buffer.length,
          compressedSize: processedBuffer.length,
          format 
        });
      } catch (error: any) {
        results.push({ name: file.name, success: false, error: error.message });
      }
    }
  });

  await Promise.all(workers);
  return { success: true, results };
});

ipcMain.handle('clear-temp-files', async () => {
  for (const filePath of sessionTempFiles) {
    try {
      await fs.unlink(filePath);
    } catch (err) {
      console.warn(`Failed to delete temp file ${filePath}:`, err);
    }
  }
  sessionTempFiles.clear();
  return { success: true };
});

ipcMain.handle('save-batch', async (event, { items }: { items: { tempPath: string, originalPath: string }[] }) => {
  try {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Export Directory'
    });

    if (result.canceled || result.filePaths.length === 0) return { success: false, error: 'Cancelled' };
    
    const outputDir = result.filePaths[0]!;

    for (const item of items) {
      const fileName = path.basename(item.originalPath, path.extname(item.originalPath));
      const format = path.extname(item.tempPath).slice(1);
      const outputPath = path.join(outputDir, `${fileName}-compressed.${format}`);
      await fs.copyFile(item.tempPath, outputPath);
    }

    return { success: true, count: items.length, directory: outputDir };
  } catch (error: any) {
    console.error('Batch Save IPC error:', error);
    return { success: false, error: error.message };
  }
});
