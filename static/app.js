function formatSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

document.addEventListener('DOMContentLoaded', () => {
    const addBtn = document.getElementById('add-btn');
    const linksInput = document.getElementById('links-input');
    const downloadsList = document.getElementById('downloads-list');
    const statsBadge = document.getElementById('stats-badge');
    
    const settingsBtn = document.getElementById('settings-btn');
    const closeSettings = document.getElementById('close-settings');
    const saveSettingsBtn = document.getElementById('save-settings');
    const settingsModal = document.getElementById('settings-modal');
    
    const deleteModal = document.getElementById('delete-modal');
    const closeDelete = document.getElementById('close-delete');
    const cancelDelete = document.getElementById('cancel-delete');
    const confirmDelete = document.getElementById('confirm-delete');
    const deleteFromDisk = document.getElementById('delete-from-disk');
    
    let currentDeleteId = null;
    
    const saveDirInput = document.getElementById('save-dir');
    const maxConcurrentInput = document.getElementById('max-concurrent');

    let currentFilter = 'all';
    let currentPage = 1;
    let perPage = 25;
    let currentSort = 'default';
    let lastTasksList = [];

    // Sorting and Paging Controls
    const sortSelect = document.getElementById('sort-select');
    const perPageSelect = document.getElementById('per-page-select');
    const prevPageBtn = document.getElementById('prev-page-btn');
    const nextPageBtn = document.getElementById('next-page-btn');
    const pageInfo = document.getElementById('page-info');

    // Clear All Controls
    const clearAllBtn = document.getElementById('clear-all-btn');
    const clearAllModal = document.getElementById('clear-all-modal');
    const closeClearAll = document.getElementById('close-clear-all');
    const cancelClearAll = document.getElementById('cancel-clear-all');
    const confirmClearAll = document.getElementById('confirm-clear-all');
    const clearAllFromDisk = document.getElementById('clear-all-from-disk');

    // Setup Filters
    const filterBtns = document.querySelectorAll('.filter-btn');
    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            if (e.target.id === 'clear-all-btn') return; // Don't filter when clicking clear all
            filterBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            currentFilter = e.target.dataset.filter;
            currentPage = 1; // Reset to page 1 on filter change
            renderTasks(lastTasksList);
        });
    });

    // Sort Event
    sortSelect.addEventListener('change', (e) => {
        currentSort = e.target.value;
        currentPage = 1;
        renderTasks(lastTasksList);
    });

    // Per Page Event
    perPageSelect.addEventListener('change', (e) => {
        perPage = parseInt(e.target.value);
        currentPage = 1;
        renderTasks(lastTasksList);
    });

    // Page Navigation Events
    prevPageBtn.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            renderTasks(lastTasksList);
        }
    });

    nextPageBtn.addEventListener('click', () => {
        const filteredTasks = lastTasksList.filter(t => currentFilter === 'all' || t.status === currentFilter);
        const totalPages = Math.ceil(filteredTasks.length / perPage) || 1;
        if (currentPage < totalPages) {
            currentPage++;
            renderTasks(lastTasksList);
        }
    });

    // Clear All Logic
    function hideClearAllModal() {
        clearAllModal.classList.remove('show');
    }
    clearAllBtn.addEventListener('click', () => {
        clearAllFromDisk.checked = false;
        clearAllModal.classList.add('show');
    });
    closeClearAll.addEventListener('click', hideClearAllModal);
    cancelClearAll.addEventListener('click', hideClearAllModal);
    confirmClearAll.addEventListener('click', () => {
        const deleteFiles = clearAllFromDisk.checked;
        fetch('/api/tasks/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ delete_files: deleteFiles })
        }).then(() => {
            hideClearAllModal();
            pollTasks();
        });
    });

    // Fetch Initial Settings
    fetch('/api/settings')
        .then(res => res.json())
        .then(data => {
            saveDirInput.value = data.save_dir;
            maxConcurrentInput.value = data.max_concurrent;
        });

    // Settings Modal Logic
    settingsBtn.addEventListener('click', () => {
        settingsModal.classList.add('show');
    });

    closeSettings.addEventListener('click', () => {
        settingsModal.classList.remove('show');
    });

    saveSettingsBtn.addEventListener('click', () => {
        const payload = {
            save_dir: saveDirInput.value,
            max_concurrent: parseInt(maxConcurrentInput.value)
        };
        fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(res => res.json())
          .then(data => {
              if (data.success) {
                  settingsModal.classList.remove('show');
              }
          });
    });

    // Add Links Logic
    addBtn.addEventListener('click', () => {
        const text = linksInput.value;
        const urls = text.split('\n').map(s => s.trim()).filter(s => s.length > 0);
        
        if (urls.length === 0) return;
        
        addBtn.disabled = true;
        addBtn.textContent = 'Adding...';

        fetch('/api/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls })
        }).then(res => res.json())
          .then(data => {
              if (data.success) {
                  linksInput.value = '';
              }
          }).finally(() => {
              addBtn.disabled = false;
              addBtn.textContent = 'Download';
              pollTasks();
          });
    });

    // Delete Modal Logic
    function hideDeleteModal() {
        deleteModal.classList.remove('show');
        currentDeleteId = null;
    }
    closeDelete.addEventListener('click', hideDeleteModal);
    cancelDelete.addEventListener('click', hideDeleteModal);
    
    confirmDelete.addEventListener('click', () => {
        if (!currentDeleteId) return;
        const deleteFile = deleteFromDisk.checked;
        fetch(`/api/tasks/${currentDeleteId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ delete_file: deleteFile })
        }).then(() => {
            hideDeleteModal();
            pollTasks();
        });
    });

    window.promptDelete = function(taskId) {
        currentDeleteId = taskId;
        deleteFromDisk.checked = false;
        deleteModal.classList.add('show');
    };

    window.openFolder = function(taskId) {
        fetch(`/api/task/${taskId}/open_folder`, { method: 'POST' });
    };

    // Actions Logic
    window.taskAction = function(taskId, action) {
        fetch(`/api/task/${taskId}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action })
        }).then(() => pollTasks());
    };

    // Polling Tasks Logic
    let isPolling = false;

    function renderTasks(tasks) {
        lastTasksList = tasks;

        // Update stats
        const activeCount = tasks.filter(t => t.status === 'downloading').length;
        statsBadge.textContent = `${activeCount} Active`;

        // Apply filter
        const filteredTasks = tasks.filter(t => currentFilter === 'all' || t.status === currentFilter);

        // Apply sort
        const sortedTasks = [...filteredTasks];
        if (currentSort === 'default') {
            // Newest first (reverse insertion order)
            sortedTasks.reverse();
        } else if (currentSort === 'name-asc') {
            sortedTasks.sort((a, b) => {
                const nameA = (a.filename || '').toLowerCase();
                const nameB = (b.filename || '').toLowerCase();
                return nameA.localeCompare(nameB);
            });
        } else if (currentSort === 'name-desc') {
            sortedTasks.sort((a, b) => {
                const nameA = (a.filename || '').toLowerCase();
                const nameB = (b.filename || '').toLowerCase();
                return nameB.localeCompare(nameA);
            });
        }

        // Apply pagination
        const totalTasks = sortedTasks.length;
        const totalPages = Math.ceil(totalTasks / perPage) || 1;

        if (currentPage > totalPages) {
            currentPage = totalPages;
        }
        if (currentPage < 1) {
            currentPage = 1;
        }

        const startIndex = (currentPage - 1) * perPage;
        const endIndex = startIndex + perPage;
        const paginatedTasks = sortedTasks.slice(startIndex, endIndex);

        // Update pagination UI
        pageInfo.textContent = `Page ${currentPage} / ${totalPages}`;
        prevPageBtn.disabled = currentPage === 1;
        nextPageBtn.disabled = currentPage === totalPages;

        const visibleIds = paginatedTasks.map(t => t.id);
        
        // Remove elements that shouldn't be rendered on this page
        Array.from(downloadsList.children).forEach(child => {
            if (!visibleIds.includes(child.dataset.id)) {
                child.remove();
            }
        });

        // Render or update elements in the correct order
        paginatedTasks.forEach((task, index) => {
            let el = document.getElementById(`task-${task.id}`);
            if (!el) {
                el = document.createElement('div');
                el.className = 'task-item';
                el.id = `task-${task.id}`;
                el.dataset.id = task.id;
                el.dataset.status = ''; // Initialize status tracker
                
                el.innerHTML = `
                    <div class="task-header">
                        <div class="task-name-group">
                            <div class="task-name" title="${task.original_url}">Loading...</div>
                        </div>
                        <div style="display: flex; gap: 10px; align-items: center;">
                            <div class="task-actions"></div>
                            <div class="task-status">PENDING</div>
                        </div>
                    </div>
                    <div class="progress-container">
                        <div class="progress-bar" style="width: 0%"></div>
                    </div>
                    <div class="task-details">
                        <span class="task-size">0 B / 0 B</span>
                        <span class="task-speed">0 B/s</span>
                    </div>
                    <div class="error-msg"></div>
                `;
            }

            // Update details only if they changed
            const nameEl = el.querySelector('.task-name');
            if (nameEl.textContent !== task.filename) {
                nameEl.textContent = task.filename;
            }
            
            const statusEl = el.querySelector('.task-status');
            const expectedStatusText = task.status.toUpperCase();
            if (statusEl.textContent !== expectedStatusText) {
                statusEl.textContent = expectedStatusText;
                statusEl.className = `task-status status-${task.status}`;
            }
            
            const pBar = el.querySelector('.progress-bar');
            const expectedWidth = `${task.progress_percent}%`;
            if (pBar.style.width !== expectedWidth) {
                pBar.style.width = expectedWidth;
            }
            
            const isDownloading = task.status === 'downloading';
            if (pBar.classList.contains('striped') !== isDownloading) {
                if (isDownloading) {
                    pBar.classList.add('striped');
                } else {
                    pBar.classList.remove('striped');
                }
            }

            const sizeStr = `${formatSize(task.downloaded_bytes)} / ${formatSize(task.total_bytes)}`;
            const sizeEl = el.querySelector('.task-size');
            if (sizeEl.textContent !== sizeStr) {
                sizeEl.textContent = sizeStr;
            }
            
            const speedEl = el.querySelector('.task-speed');
            if (isDownloading) {
                const expectedSpeed = `${formatSize(task.speed_bytes_sec)}/s`;
                if (speedEl.textContent !== expectedSpeed) {
                    speedEl.textContent = expectedSpeed;
                }
                if (speedEl.style.display !== 'block') {
                    speedEl.style.display = 'block';
                }
            } else {
                if (speedEl.style.display !== 'none') {
                    speedEl.style.display = 'none';
                }
            }

            if (task.status === 'error') {
                if (!el.classList.contains('has-error')) {
                    el.classList.add('has-error');
                }
                const errorEl = el.querySelector('.error-msg');
                if (errorEl.textContent !== task.error_msg) {
                    errorEl.textContent = task.error_msg;
                }
            } else {
                if (el.classList.contains('has-error')) {
                    el.classList.remove('has-error');
                }
            }

            // Only update actions if status changed or actions haven't been rendered yet
            if (el.dataset.status !== task.status) {
                el.dataset.status = task.status;
                
                const actionsContainer = el.querySelector('.task-actions');
                let actionsHtml = '';
                
                const pauseIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
                const playIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
                const stopIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>`;
                const retryIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>`;
                const folderIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;
                const deleteIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

                if (task.status === 'downloading' || task.status === 'pending') {
                    actionsHtml += `<button class="task-action-btn" title="Pause" onclick="taskAction('${task.id}', 'pause')">${pauseIcon}</button>`;
                    actionsHtml += `<button class="task-action-btn" title="Stop" onclick="taskAction('${task.id}', 'stop')">${stopIcon}</button>`;
                } else if (task.status === 'paused' || task.status === 'stopped') {
                    actionsHtml += `<button class="task-action-btn" title="Resume" onclick="taskAction('${task.id}', 'resume')">${playIcon}</button>`;
                    actionsHtml += `<button class="task-action-btn" title="Retry/Restart" onclick="taskAction('${task.id}', 'retry')">${retryIcon}</button>`;
                } else if (task.status === 'error' || task.status === 'completed') {
                    actionsHtml += `<button class="task-action-btn" title="Retry" onclick="taskAction('${task.id}', 'retry')">${retryIcon}</button>`;
                }
                
                actionsHtml += `<button class="task-action-btn" title="Open Folder" onclick="openFolder('${task.id}')">${folderIcon}</button>`;
                actionsHtml += `<button class="task-action-btn" style="color: var(--error);" title="Delete" onclick="promptDelete('${task.id}')">${deleteIcon}</button>`;

                actionsContainer.innerHTML = actionsHtml;
            }

            // Only append or move if it is not at the correct index
            if (downloadsList.children[index] !== el) {
                if (downloadsList.children[index]) {
                    downloadsList.insertBefore(el, downloadsList.children[index]);
                } else {
                    downloadsList.appendChild(el);
                }
            }
        });
    }

    function pollTasks() {
        if (isPolling) return;
        isPolling = true;
        fetch('/api/tasks')
            .then(res => res.json())
            .then(tasks => {
                renderTasks(tasks);
                // Check if we need to continue polling actively
                const needsPolling = tasks.some(t => t.status === 'pending' || t.status === 'downloading');
                if (needsPolling || currentFilter !== 'all') { // Always poll to keep UI fresh if filtering
                    setTimeout(() => {
                        isPolling = false;
                        pollTasks();
                    }, 1000); // Poll every 1s
                } else {
                    isPolling = false;
                }
            })
            .catch(() => {
                isPolling = false;
            });
    }

    // Start initial poll
    pollTasks();
    // And occasionally poll just in case
    setInterval(() => {
        if (!isPolling) pollTasks();
    }, 5000);
});
