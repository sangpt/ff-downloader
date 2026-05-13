# FuckingFast Downloader

An advanced, locally-hosted web application for managing batch file downloads. FuckingFast Downloader provides state persistence, comprehensive task control, and enhanced UI/UX for managing bulk downloads efficiently.

## Features

- **Batch Downloads**: Add multiple URLs at once to download concurrently.
- **Task Management**: Full control over downloads with Pause, Resume, Stop, and Retry actions.
- **State Persistence**: Downloads and app settings survive restarts. You can resume paused or interrupted downloads automatically.
- **File Recovery & Resume**: Supports HTTP Range requests to resume partially downloaded files.
- **Concurrency Control**: Configure the maximum number of simultaneous downloads.
- **Direct Folder Access**: Open the local download location or specific downloaded files directly from the UI.
- **Secure File Deletion**: Delete tasks and optionally clean up the associated files from disk.

## Prerequisites

- Python 3.x
- `pip` (Python package installer)

## Installation

1. Clone this repository or download the source code.
2. Install the required Python packages:

   ```bash
   pip install flask requests
   ```

## Usage

1. Start the Flask application:

   ```bash
   python app.py
   ```

2. Open your web browser and navigate to:

   ```
   http://127.0.0.1:5000
   ```

3. **Settings**: Adjust your save directory and maximum concurrent downloads via the settings panel in the UI.

## Configuration

Settings are saved automatically to `settings.json` and active tasks to `tasks.json`. These files are generated on first run and should not be manually edited while the server is running.
