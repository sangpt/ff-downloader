import os
import re
import time
import uuid
import json
import urllib.parse
import threading
import requests
import subprocess
import socket
from flask import Flask, request, jsonify, render_template

# Save original getaddrinfo
original_getaddrinfo = socket.getaddrinfo
_resolved_ips_cache = {}
_in_resolve = False

def resolve_doh(domain):
    global _in_resolve
    if _in_resolve:
        return []
    _in_resolve = True
    try:
        # Try resolving via Cloudflare DoH first
        url = f"https://cloudflare-dns.com/dns-query?name={domain}&type=A"
        headers = {"Accept": "application/dns-json"}
        r = requests.get(url, headers=headers, timeout=3)
        if r.status_code == 200:
            data = r.json()
            ips = [ans["data"] for ans in data.get("Answer", []) if ans.get("type") == 1]
            if ips:
                return ips
    except Exception:
        pass
        
    try:
        # Try resolving via Google DoH as fallback
        url = f"https://dns.google/resolve?name={domain}&type=A"
        r = requests.get(url, timeout=3)
        if r.status_code == 200:
            data = r.json()
            ips = [ans["data"] for ans in data.get("Answer", []) if ans.get("type") == 1]
            if ips:
                return ips
    except Exception:
        pass
    finally:
        _in_resolve = False
        
    # Hardcoded fallbacks if both DoH APIs fail
    fallback_ips = {
        'pastabillites.to': ['104.26.0.106', '104.26.1.106', '172.67.69.110'],
        'dl.fuckingfast.co': ['104.26.0.106', '104.26.1.106', '172.67.69.110'],
        'fuckingfast.co': ['104.18.2.176', '104.18.3.176']
    }
    return fallback_ips.get(domain, [])

def custom_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    target_hosts = ['dl.fuckingfast.co', 'pastabillites.to', 'fuckingfast.co']
    if host in target_hosts:
        if host not in _resolved_ips_cache:
            domain_to_resolve = 'pastabillites.to' if host in ['dl.fuckingfast.co', 'pastabillites.to'] else host
            ips = resolve_doh(domain_to_resolve)
            if ips:
                _resolved_ips_cache[host] = ips
            else:
                if host in ['dl.fuckingfast.co', 'pastabillites.to']:
                    _resolved_ips_cache[host] = ['104.26.0.106', '104.26.1.106', '172.67.69.110']
                else:
                    _resolved_ips_cache[host] = ['104.18.2.176', '104.18.3.176']
        
        ips = _resolved_ips_cache[host]
        results = []
        for ip in ips:
            results.append((socket.AF_INET, socket.SOCK_STREAM, 6, '', (ip, port)))
        return results
        
    return original_getaddrinfo(host, port, family, type, proto, flags)

socket.getaddrinfo = custom_getaddrinfo


app = Flask(__name__)

SETTINGS_FILE = "settings.json"
TASKS_FILE = "tasks.json"

# Default settings
settings = {
    "save_dir": os.path.abspath("./downloads"),
    "max_concurrent": 5
}

# Load settings
if os.path.exists(SETTINGS_FILE):
    try:
        with open(SETTINGS_FILE, 'r') as f:
            settings.update(json.load(f))
    except:
        pass

# Ensure download dir exists
os.makedirs(settings["save_dir"], exist_ok=True)

tasks = {} 
manager_running = True

# Load tasks
if os.path.exists(TASKS_FILE):
    try:
        with open(TASKS_FILE, 'r') as f:
            tasks = json.load(f)
            # Reset active tasks
            for t_id, task in tasks.items():
                if task['status'] == 'downloading':
                    task['status'] = 'paused'
                task['speed_bytes_sec'] = 0
                task['cancel_flag'] = False
                task['target_status'] = None
    except:
        pass

def save_state():
    try:
        with open(TASKS_FILE, 'w') as f:
            json.dump(tasks, f)
        with open(SETTINGS_FILE, 'w') as f:
            json.dump(settings, f)
    except Exception as e:
        print("Failed to save state:", e)

def format_size(size_bytes):
    if size_bytes == 0:
        return "0 B"
    for unit in ['B', 'KB', 'MB', 'GB', 'TB']:
        if size_bytes < 1024.0:
            return f"{size_bytes:.1f} {unit}"
        size_bytes /= 1024.0

def download_worker(task_id):
    task = tasks[task_id]
    task['status'] = 'downloading'
    task['cancel_flag'] = False
    task['target_status'] = None
    task['error_msg'] = ""
    save_state()
    
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://fuckingfast.co/'
    }
    
    try:
        # Step 1: Fetch original URL
        resp = requests.get(task['original_url'], headers=headers, timeout=10)
        resp.raise_for_status()
        
        # Extract link
        match = re.search(r'window\.open\("([^"]+)"\)', resp.text)
        if not match:
            raise Exception("Could not find direct download link. Link might be invalid or deleted.")
            
        direct_link = match.group(1)
        
        resume_mode = False
        save_path = ""
        
        # Determine if we should resume
        if task.get('filename') and task.get('downloaded_bytes', 0) > 0:
            save_path = os.path.join(settings['save_dir'], task['filename'])
            if os.path.exists(save_path):
                file_size = os.path.getsize(save_path)
                if file_size == task['downloaded_bytes']:
                    headers['Range'] = f"bytes={task['downloaded_bytes']}-"
                    resume_mode = True
                else:
                    task['downloaded_bytes'] = 0
            else:
                task['downloaded_bytes'] = 0

        # Step 2: Download the file
        with requests.get(direct_link, headers=headers, stream=True, timeout=10) as r:
            r.raise_for_status()
            
            if resume_mode and r.status_code != 206:
                resume_mode = False
                task['downloaded_bytes'] = 0
                
            if not resume_mode:
                cd = r.headers.get('content-disposition')
                filename = 'downloaded_file'
                if cd:
                    fname_match = re.findall("filename\*?=(?:UTF-8'')?([^;]+)", cd)
                    if fname_match:
                        filename = urllib.parse.unquote(fname_match[0].strip('\"\''))
                else:
                    filename = direct_link.split('/')[-1].split('?')[0]
                    if not filename:
                        filename = f"download_{task_id}"
                
                task['filename'] = filename
                total_size = int(r.headers.get('content-length', 0))
                task['total_bytes'] = total_size
                
                save_path = os.path.join(settings['save_dir'], filename)
                
                base, ext = os.path.splitext(save_path)
                counter = 1
                while os.path.exists(save_path):
                    save_path = f"{base}_{counter}{ext}"
                    task['filename'] = os.path.basename(save_path)
                    counter += 1
            
            start_time = time.time()
            last_time = start_time
            last_downloaded = task['downloaded_bytes']
            
            mode = 'ab' if resume_mode else 'wb'
            
            with open(save_path, mode) as f:
                for chunk in r.iter_content(chunk_size=65536):
                    if task.get('cancel_flag'):
                        break
                    
                    if chunk:
                        f.write(chunk)
                        task['downloaded_bytes'] += len(chunk)
                        if task['total_bytes'] > 0:
                            task['progress_percent'] = (task['downloaded_bytes'] / task['total_bytes']) * 100
                            
                        current_time = time.time()
                        if current_time - last_time >= 0.5:
                            duration = current_time - last_time
                            bytes_diff = task['downloaded_bytes'] - last_downloaded
                            task['speed_bytes_sec'] = bytes_diff / duration
                            last_time = current_time
                            last_downloaded = task['downloaded_bytes']
                            save_state()
                            
        task['speed_bytes_sec'] = 0
        if task.get('cancel_flag'):
            task['status'] = task.get('target_status') or 'paused'
        else:
            task['status'] = 'completed'
            task['progress_percent'] = 100
            
    except Exception as e:
        task['status'] = 'error'
        task['error_msg'] = str(e)
        task['speed_bytes_sec'] = 0
    finally:
        task['cancel_flag'] = False
        save_state()

def download_manager():
    while manager_running:
        try:
            downloading_count = sum(1 for t in tasks.values() if t['status'] == 'downloading')
            if downloading_count < int(settings['max_concurrent']):
                pending = [t for t in tasks.values() if t['status'] == 'pending']
                if pending:
                    t = pending[0]
                    threading.Thread(target=download_worker, args=(t['id'],), daemon=True).start()
        except Exception as e:
            print("Manager Error:", e)
        time.sleep(1)

threading.Thread(target=download_manager, daemon=True).start()

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/settings', methods=['GET', 'POST'])
def api_settings():
    if request.method == 'POST':
        data = request.json
        if 'save_dir' in data:
            new_dir = os.path.abspath(data['save_dir'])
            os.makedirs(new_dir, exist_ok=True)
            settings['save_dir'] = new_dir
        if 'max_concurrent' in data:
            settings['max_concurrent'] = max(1, int(data['max_concurrent']))
        save_state()
        return jsonify({"success": True, "settings": settings})
    return jsonify(settings)

@app.route('/api/add', methods=['POST'])
def api_add():
    data = request.json
    urls = data.get('urls', [])
    added = 0
    for url in urls:
        url = url.strip()
        if not url:
            continue
        task_id = str(uuid.uuid4())
        tasks[task_id] = {
            "id": task_id,
            "original_url": url,
            "filename": "Getting file info...",
            "total_bytes": 0,
            "downloaded_bytes": 0,
            "speed_bytes_sec": 0,
            "status": "pending",
            "error_msg": "",
            "progress_percent": 0
        }
        added += 1
    save_state()
    return jsonify({"success": True, "added": added})

@app.route('/api/tasks', methods=['GET'])
def api_tasks():
    task_list = list(tasks.values())
    return jsonify(task_list)

@app.route('/api/task/<task_id>/action', methods=['POST'])
def api_task_action(task_id):
    if task_id not in tasks:
        return jsonify({"success": False, "error": "Not found"}), 404
        
    action = request.json.get('action')
    task = tasks[task_id]
    
    if action == 'pause':
        if task['status'] == 'downloading':
            task['cancel_flag'] = True
            task['target_status'] = 'paused'
        elif task['status'] == 'pending':
            task['status'] = 'paused'
            
    elif action == 'stop':
        if task['status'] == 'downloading':
            task['cancel_flag'] = True
            task['target_status'] = 'stopped'
        else:
            task['status'] = 'stopped'
            
    elif action == 'resume':
        if task['status'] in ['paused', 'stopped', 'error']:
            task['status'] = 'pending'
            task['error_msg'] = ""
            
    elif action == 'retry':
        if task['status'] in ['error', 'stopped', 'completed', 'paused']:
            if task.get('filename'):
                path = os.path.join(settings['save_dir'], task['filename'])
                if os.path.exists(path):
                    try:
                        os.remove(path)
                    except:
                        pass
            task['downloaded_bytes'] = 0
            task['progress_percent'] = 0
            task['speed_bytes_sec'] = 0
            task['status'] = 'pending'
            task['error_msg'] = ""
            
    save_state()
    return jsonify({"success": True})

@app.route('/api/task/<task_id>/open_folder', methods=['POST'])
def api_open_folder(task_id):
    if task_id in tasks:
        task = tasks[task_id]
        if task.get('filename'):
            path = os.path.join(settings['save_dir'], task['filename'])
            path = os.path.normpath(path)
            if os.path.exists(path):
                subprocess.Popen(f'explorer /select,"{path}"')
            else:
                folder = os.path.normpath(settings['save_dir'])
                subprocess.Popen(f'explorer "{folder}"')
        else:
            folder = os.path.normpath(settings['save_dir'])
            subprocess.Popen(f'explorer "{folder}"')
        return jsonify({"success": True})
    return jsonify({"success": False, "error": "Not found"}), 404

@app.route('/api/tasks/<task_id>', methods=['DELETE'])
def api_delete_task(task_id):
    if task_id in tasks:
        task = tasks[task_id]
        if task['status'] == 'downloading':
            task['cancel_flag'] = True
            
        data = request.json or {}
        if data.get('delete_file') and task.get('filename'):
            path = os.path.join(settings['save_dir'], task['filename'])
            if os.path.exists(path):
                try:
                    os.remove(path)
                except:
                    pass
                    
        del tasks[task_id]
        save_state()
        return jsonify({"success": True})
    return jsonify({"success": False, "error": "Not found"}), 404

@app.route('/api/tasks/clear', methods=['POST'])
def api_clear_tasks():
    data = request.json or {}
    delete_files = data.get('delete_files', False)
    
    for task_id in list(tasks.keys()):
        task = tasks[task_id]
        if task['status'] == 'downloading':
            task['cancel_flag'] = True
            
        if delete_files and task.get('filename'):
            path = os.path.join(settings['save_dir'], task['filename'])
            if os.path.exists(path):
                try:
                    os.remove(path)
                except:
                    pass
        del tasks[task_id]
        
    save_state()
    return jsonify({"success": True})

if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=False)
