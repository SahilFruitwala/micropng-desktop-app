const { electronAPI } = window as any;
console.log('Renderer: electronAPI initialized:', !!electronAPI);
if (!electronAPI) {
    console.error('CRITICAL: electronAPI is not defined. Preload script may have failed to load.');
}

const dropZone = document.getElementById('drop-zone')!;
const selectBtn = document.getElementById('select-btn')!;
const fileList = document.getElementById('file-list')!;
const fileListSection = document.getElementById('file-list-section')!;
const optionsSection = document.getElementById('options-section')!;
const clearBtn = document.getElementById('clear-btn')!;
const compressBtn = document.getElementById('compress-btn') as HTMLButtonElement;
const statusMsg = document.getElementById('status-message')!;
const fileCountEl = document.getElementById('file-count')!;
const header = document.querySelector('header')!;

const saveBtn = document.getElementById('save-btn')!;

// Comparison Elements
const comparisonSection = document.getElementById('comparison-section')!;
const originalPreview = document.getElementById('original-preview') as HTMLImageElement;
const compressedPreview = document.getElementById('compressed-preview') as HTMLImageElement;
const compressedWrapper = document.getElementById('compressed-wrapper')!;
const compareSlider = document.getElementById('compare-slider') as HTMLInputElement;
const originalSizeEl = document.getElementById('original-size')!;
const compressedSizeEl = document.getElementById('compressed-size')!;
const savingsEl = document.getElementById('savings')!;
const backBtn = document.getElementById('back-btn') as HTMLButtonElement;

// Batch Results Elements
const batchResultsSection = document.getElementById('batch-results-section')!;
const resultsList = document.getElementById('results-list')!;
const batchSummaryTitle = document.getElementById('batch-summary-title')!;
const batchSavingsBadge = document.getElementById('batch-savings-badge')!;
const batchResetBtn = document.getElementById('batch-reset-btn') as HTMLButtonElement;
const batchSaveBtn = document.getElementById('batch-save-btn') as HTMLButtonElement;
const selectAllCheckbox = document.getElementById('select-all-results') as HTMLInputElement;

const resetPreviewBtn = document.getElementById('reset-preview-btn') as HTMLButtonElement;

let batchResults: any[] = [];

// Inputs
const formatInput = document.getElementById('format') as HTMLSelectElement;
const levelInput = document.getElementById('level') as HTMLSelectElement;
const targetSizeInput = document.getElementById('target-size') as HTMLInputElement;
const speedInput = document.getElementById('speed') as HTMLSelectElement;

let selectedFiles: any[] = [];
let currentTempResult: any = null;
let navigationContext: 'main' | 'batch' = 'main';

function updateUI() {
    if (selectedFiles.length > 0) {
        fileListSection.classList.remove('hidden');
        optionsSection.classList.remove('hidden');
        dropZone.classList.add('hidden');
        fileCountEl.textContent = selectedFiles.length.toString();
        
        fileList.innerHTML = '';
        selectedFiles.forEach(file => {
            const li = document.createElement('li');
            li.className = 'file-item';
            li.innerHTML = `
                <div class="file-info">
                    <span class="file-name">${file.name}</span>
                    <span class="file-size">${(file.size / 1024).toFixed(1)} KB</span>
                </div>
            `;
            fileList.appendChild(li);
        });
    } else {
        fileListSection.classList.add('hidden');
        optionsSection.classList.add('hidden');
        dropZone.classList.remove('hidden');
        comparisonSection.classList.add('hidden');
    }
}

function resetApp() {
    selectedFiles = [];
    batchResults = [];
    currentTempResult = null;
    
    fileListSection.classList.add('hidden');
    optionsSection.classList.add('hidden');
    comparisonSection.classList.add('hidden');
    batchResultsSection.classList.add('hidden');
    
    dropZone.classList.remove('hidden');
    compressBtn.classList.remove('hidden');
    
    statusMsg.innerText = '';
    statusMsg.className = 'status';
    
    updateUI();
    header.classList.remove('compact');
    (electronAPI as any).clearTempFiles().catch(console.error);
}

async function handleFiles(files: any[]) {
    console.log('Handling files:', files);
    selectedFiles = [...selectedFiles, ...files];
    updateUI();
}

function showComparison(result: any, originalFile: any, context: 'main' | 'batch' = 'main') {
    fileListSection.classList.add('hidden');
    optionsSection.classList.add('hidden');
    batchResultsSection.classList.add('hidden'); // Ensure batch results are hidden
    comparisonSection.classList.remove('hidden');
    compressBtn.classList.add('hidden'); // Hide main compress button
    header.classList.add('compact');
    
    navigationContext = context;

    if (resetPreviewBtn) {
        if (context === 'batch') {
            resetPreviewBtn.classList.add('hidden');
        } else {
            resetPreviewBtn.classList.remove('hidden');
        }
    }

    // Load images
    originalPreview.src = `file://${originalFile.path}`;
    compressedPreview.src = `file://${result.tempPath}`;
    
    // Store result for saving
    currentTempResult = {
        tempPath: result.tempPath,
        originalPath: originalFile.path
    };

    // Update stats
    const origMB = (result.originalSize / 1024 / 1024).toFixed(2);
    const compMB = (result.compressedSize / 1024 / 1024).toFixed(2);
    const reduction = ((1 - (result.compressedSize / result.originalSize)) * 100).toFixed(1);

    originalSizeEl.textContent = `${origMB} MB`;
    compressedSizeEl.textContent = `${compMB} MB`;
    savingsEl.textContent = `${reduction}%`;
}

function showBatchResults(results: any[]) {
    fileListSection.classList.add('hidden');
    optionsSection.classList.add('hidden');
    comparisonSection.classList.add('hidden');
    batchResultsSection.classList.remove('hidden');
    compressBtn.classList.add('hidden');
    header.classList.add('compact');

    batchResults = results;
    resultsList.innerHTML = '';
    
    let totalOriginal = 0;
    let totalCompressed = 0;

    const fragment = document.createDocumentFragment();

    results.forEach((res, index) => {
        if (!res.success) return;
        
        totalOriginal += res.originalSize;
        totalCompressed += res.compressedSize;

        const li = document.createElement('li');
        li.className = 'result-item';
        
        const origKB = (res.originalSize / 1024).toFixed(1);
        const compKB = (res.compressedSize / 1024).toFixed(1);
        const reduction = ((1 - (res.compressedSize / res.originalSize)) * 100).toFixed(0);

        li.innerHTML = `
            <input type="checkbox" class="result-checkbox" data-index="${index}" checked>
            <div class="result-info">
                <span class="result-name">${res.name}</span>
                <span class="result-meta">${origKB} KB → ${compKB} KB (${reduction}% smaller)</span>
            </div>
            <div class="result-actions">
                <button class="preview-link" data-index="${index}">Preview</button>
            </div>
        `;
        
        const checkbox = li.querySelector('.result-checkbox') as HTMLInputElement;
        checkbox.addEventListener('change', () => {
            // If any checkbox is unchecked, uncheck selectAll
            if (!checkbox.checked) {
                selectAllCheckbox.checked = false;
            } else {
                // If all are checked, check selectAll
                const allChecked = Array.from(document.querySelectorAll('.result-checkbox'))
                    .every((cb: any) => cb.checked);
                selectAllCheckbox.checked = allChecked;
            }
        });

        li.querySelector('.preview-link')?.addEventListener('click', () => {
            const originalFile = { name: res.name, path: res.originalPath };
            showComparison(res, originalFile, 'batch');
        });

        fragment.appendChild(li);
    });

    resultsList.appendChild(fragment);

    const totalReduction = ((1 - (totalCompressed / totalOriginal)) * 100).toFixed(1);
    batchSummaryTitle.textContent = `${results.filter(r => r.success).length} Files Compressed`;
    batchSavingsBadge.textContent = `${totalReduction}% Saved`;
}

const sliderHandle = document.getElementById('slider-handle')!;

// Slider Logic
if (compareSlider) {
    compareSlider.addEventListener('input', (e: Event) => {
        const value = (e.target as HTMLInputElement).value;
        const percentage = value;
        
        // Update clip-path
        compressedWrapper.style.clipPath = `inset(0 0 0 ${percentage}%)`;
        
        // Update handle position
        if (sliderHandle) {
            sliderHandle.style.left = `${percentage}%`;
        }
    });
}

if (backBtn) {
    backBtn.addEventListener('click', () => {
        comparisonSection.classList.add('hidden');
        
        if (navigationContext === 'batch') {
            batchResultsSection.classList.remove('hidden');
        } else {
            fileListSection.classList.remove('hidden');
            optionsSection.classList.remove('hidden');
            compressBtn.classList.remove('hidden');
        }
        
        currentTempResult = null;
        statusMsg.innerText = '';
        statusMsg.className = 'status';
    });
}

if (selectAllCheckbox) {
    selectAllCheckbox.addEventListener('change', () => {
        const checkboxes = document.querySelectorAll('.result-checkbox');
        checkboxes.forEach((cb: any) => cb.checked = selectAllCheckbox.checked);
    });
}

if (batchResetBtn) {
    batchResetBtn.addEventListener('click', () => {
        resetApp();
    });
}

if (resetPreviewBtn) {
    resetPreviewBtn.addEventListener('click', () => {
        resetApp();
    });
}

if (batchSaveBtn) {
    batchSaveBtn.addEventListener('click', async () => {
        const selectedIndices = Array.from(document.querySelectorAll('.result-checkbox:checked'))
            .map((cb: any) => parseInt(cb.dataset.index));

        const items = batchResults
            .filter((r, idx) => r.success && selectedIndices.includes(idx))
            .map(r => ({
                tempPath: r.tempPath,
                originalPath: r.originalPath
            }));

        if (items.length === 0) {
            statusMsg.className = 'status error';
            statusMsg.innerText = 'Please select at least one image to save.';
            return;
        }

        batchSaveBtn.innerText = 'Saving...';
        batchSaveBtn.disabled = true;

        try {
            const result = await electronAPI.saveBatch({ items });
            if (result.success) {
                statusMsg.className = 'status success';
                statusMsg.innerText = `Saved ${result.count} files to ${result.directory}`;
            } else if (result.error !== 'Cancelled') {
                statusMsg.className = 'status error';
                statusMsg.innerText = `Error: ${result.error}`;
            }
        } catch (error: any) {
            statusMsg.className = 'status error';
            statusMsg.innerText = `Batch save error: ${error.message}`;
        } finally {
            batchSaveBtn.innerText = 'Save All to Folder';
            batchSaveBtn.disabled = false;
        }
    });
}

if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
        if (!currentTempResult) return;
        
        saveBtn.innerText = 'Saving...';
        (saveBtn as HTMLButtonElement).disabled = true;

        try {
            const result = await electronAPI.saveFile(currentTempResult);
            if (result.success) {
                statusMsg.className = 'status success';
                statusMsg.innerText = `Saved to ${result.savedPath}`;
            } else if (result.error !== 'Cancelled') {
                statusMsg.className = 'status error';
                statusMsg.innerText = `Error: ${result.error}`;
            }
        } catch (error: any) {
             statusMsg.className = 'status error';
             statusMsg.innerText = `Save error: ${error.message}`;
        } finally {
            saveBtn.innerText = 'Save Image';
            (saveBtn as HTMLButtonElement).disabled = false;
        }
    });
}

if (selectBtn) {
    selectBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const files = await electronAPI.selectFiles();
        if (files.length > 0) {
            handleFiles(files);
        }
    });
}

if (dropZone) {
    dropZone.addEventListener('click', async () => {
        const files = await electronAPI.selectFiles();
        if (files.length > 0) {
            handleFiles(files);
        }
    });

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', async (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        try {
            const droppedItems = Array.from(e.dataTransfer?.files || []);
            const allDetectedFiles = [];

            for (const item of droppedItems) {
                const itemPath = electronAPI.getPathForFile(item);
                const scannedFiles = await electronAPI.scanFolder(itemPath);
                allDetectedFiles.push(...scannedFiles);
            }

            if (allDetectedFiles.length > 0) {
                handleFiles(allDetectedFiles);
            }
        } catch (err) {
            console.error('Error in drop handler:', err);
        }
    });
}

if (clearBtn) {
    clearBtn.addEventListener('click', () => {
        resetApp();
    });
}

if (compressBtn) {
    compressBtn.addEventListener('click', async () => {
        if (selectedFiles.length === 0) return;

        compressBtn.disabled = true;
        compressBtn.innerText = 'Processing...';
        statusMsg.className = 'status';
        statusMsg.innerText = 'Compressing...';

        const options = {
            format: formatInput.value || undefined,
            level: levelInput.value as any,
            targetSize: targetSizeInput.value ? parseInt(targetSizeInput.value) * 1024 : undefined,
            speed: speedInput.value as any
        };

        try {
            // Support single file preview for now
            // Batch mode can come later or just save directly?
            // User requested "show result", implying single file preview mostly.
            // If multiple files, maybe standard batch save is better, or preview first one?
            // Let's stick to single file preview if 1 file, batch save otherwise (as before).
            
            if (selectedFiles.length === 1) {
                const result = await electronAPI.compressFile({
                    filePath: selectedFiles[0].path,
                    options
                });

                if (result.success) {
                    statusMsg.className = 'status';
                    statusMsg.innerText = ''; // Clear status as we go to preview
                    showComparison(result, selectedFiles[0], 'main');
                } else {
                    statusMsg.className = 'status error';
                    statusMsg.innerText = `Error: ${result.error}`;
                }
            } else {
                 statusMsg.innerText = 'Batch processing...';
                 const result = await electronAPI.compressBatch({
                    files: selectedFiles,
                    options
                });

                if (result.success) {
                    statusMsg.className = 'status';
                    statusMsg.innerText = ''; // Clear status as we go to results
                    showBatchResults(result.results);
                } else if (result.error !== 'Cancelled') {
                    statusMsg.className = 'status error';
                    statusMsg.innerText = `Error: ${result.error}`;
                } else {
                    statusMsg.innerText = '';
                }
            }
        } catch (err: any) {
            statusMsg.className = 'status error';
            statusMsg.innerText = `Critical error: ${err.message}`;
        } finally {
            compressBtn.disabled = false;
            compressBtn.innerText = 'Compress & Preview'; // Changed text
        }
    });
}
