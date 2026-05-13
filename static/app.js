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

    // Setup Filters
    const filterBtns = document.querySelectorAll('.filter-btn');
    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            filterBtns.forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            currentFilter = e.target.dataset.filter;
            // Immediate re-render isn't strictly necessary since it polls every second,
            // but we can just trigger a poll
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
        // Update stats
        const activeCount = tasks.filter(t => t.status === 'downloading').length;
        statsBadge.textContent = `${activeCount} Active`;

        // Apply filter
        const filteredTasks = tasks.filter(t => currentFilter === 'all' || t.status === currentFilter);

        const currentIds = filteredTasks.map(t => t.id);
        
        // Remove old elements that shouldn't be rendered
        Array.from(downloadsList.children).forEach(child => {
            if (!currentIds.includes(child.dataset.id)) {
                child.remove();
            }
        });

        filteredTasks.forEach(task => {
            let el = document.getElementById(`task-${task.id}`);
            if (!el) {
                el = document.createElement('div');
                el.className = 'task-item';
                el.id = `task-${task.id}`;
                el.dataset.id = task.id;
                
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
                downloadsList.prepend(el); // add new to top
            }

            // Update details
            el.querySelector('.task-name').textContent = task.filename;
            
            const statusEl = el.querySelector('.task-status');
            statusEl.textContent = task.status.toUpperCase();
            statusEl.className = `task-status status-${task.status}`;
            
            const pBar = el.querySelector('.progress-bar');
            pBar.style.width = `${task.progress_percent}%`;
            if (task.status === 'downloading') {
                pBar.classList.add('striped');
            } else {
                pBar.classList.remove('striped');
            }

            const sizeStr = `${formatSize(task.downloaded_bytes)} / ${formatSize(task.total_bytes)}`;
            el.querySelector('.task-size').textContent = sizeStr;
            
            // Hide speed if not downloading
            const speedEl = el.querySelector('.task-speed');
            if (task.status === 'downloading') {
                speedEl.textContent = `${formatSize(task.speed_bytes_sec)}/s`;
                speedEl.style.display = 'block';
            } else {
                speedEl.style.display = 'none';
            }

            if (task.status === 'error') {
                el.classList.add('has-error');
                el.querySelector('.error-msg').textContent = task.error_msg;
            } else {
                el.classList.remove('has-error');
            }

            // Render Actions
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
            
            // Add Open Folder and Delete buttons for all
            actionsHtml += `<button class="task-action-btn" title="Open Folder" onclick="openFolder('${task.id}')">${folderIcon}</button>`;
            actionsHtml += `<button class="task-action-btn" style="color: var(--error);" title="Delete" onclick="promptDelete('${task.id}')">${deleteIcon}</button>`;

            actionsContainer.innerHTML = actionsHtml;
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
