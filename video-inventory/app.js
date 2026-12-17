(() => {
  "use strict";

  const STORAGE_KEY = "framebase-video-inventory";
  const ACTIVITY_KEY = "framebase-video-activity";
  const JSON_DB_NAME = "framebase-json-file";
  const JSON_STORE_NAME = "handles";
  const JSON_HANDLE_KEY = "inventory";
  const VIDEO_DB_NAME = "framebase-local-videos";
  const VIDEO_STORE_NAME = "videos";
  const seedVideos = [
    {
      id: "seed-1",
      title: "2026-10-14 — Episode 1",
      category: "Master",
      genre: "SX",
      strikeCount: 12,
      status: "Available",
      owner: "Creative team",
      location: "NAS / Campaigns / 2026",
      duration: 87,
      recordedOn: "2026-10-14",
      source: "/media/autumn-campaign-master.mp4",
      tags: ["campaign", "4K", "master"],
      notes: "Approved master. Final color grade and audio mix.",
      updatedAt: "2026-12-15T10:20:00Z"
    },
    {
      id: "seed-2",
      title: "2026-12-03 — Episode 1",
      category: "Sub-edit",
      genre: "SPK",
      strikeCount: 4,
      status: "In review",
      owner: "Editorial",
      location: "Cloud / Interviews",
      duration: 254,
      recordedOn: "2026-12-03",
      source: "https://video.example/studio-mina",
      tags: ["interview", "portrait"],
      notes: "Awaiting legal review for release.",
      updatedAt: "2026-12-16T14:15:00Z"
    },
    {
      id: "seed-3",
      title: "2026-09-22 — Episode 1",
      category: "Master",
      genre: "STRP",
      strikeCount: 28,
      status: "Available",
      owner: "Operations",
      location: "NAS / Training",
      duration: 612,
      recordedOn: "2026-09-22",
      source: "/media/warehouse-walkthrough.mp4",
      tags: ["training", "safety"],
      notes: "Use for onboarding and annual safety refreshers.",
      updatedAt: "2026-12-10T09:05:00Z"
    },
    {
      id: "seed-4",
      title: "2025-11-18 — Episode 1",
      category: "Sub-edit",
      genre: "HSPK",
      strikeCount: 0,
      status: "Archived",
      owner: "Events",
      location: "Archive / 2025",
      duration: 3482,
      recordedOn: "2025-11-18",
      source: "/archive/launch-keynote-2025.mp4",
      tags: ["keynote", "archive"],
      notes: "Retained for reference. Superseded by 2026 cut.",
      updatedAt: "2026-11-20T08:40:00Z"
    }
  ];

  const elements = {
    list: document.querySelector("#inventory-list"),
    empty: document.querySelector("#empty-state"),
    search: document.querySelector("#search-input"),
    status: document.querySelector("#status-filter"),
    sort: document.querySelector("#sort-select"),
    resultCount: document.querySelector("#result-count"),
    totalCount: document.querySelector("#total-count"),
    strikeTotal: document.querySelector("#strike-total"),
    masterCount: document.querySelector("#master-count"),
    runtimeTotal: document.querySelector("#runtime-total"),
    dialog: document.querySelector("#video-dialog"),
    form: document.querySelector("#video-form"),
    dialogTitle: document.querySelector("#dialog-title"),
    deleteButton: document.querySelector("#delete-button"),
    toast: document.querySelector("#toast"),
    activityList: document.querySelector("#activity-list"),
    fileDetails: document.querySelector("#file-details"),
    masterField: document.querySelector("#master-field"),
    masterSelect: document.querySelector("#master-video"),
    masterList: document.querySelector("#master-list"),
    masterResultCount: document.querySelector("#master-result-count"),
    thumbnailPreview: document.querySelector("#thumbnail-preview"),
    thumbnailImage: document.querySelector("#thumbnail-image"),
    thumbnailControls: document.querySelector("#thumbnail-controls"),
    thumbnailSeek: document.querySelector("#thumbnail-seek"),
    thumbnailTime: document.querySelector("#thumbnail-time"),
    captureThumbnail: document.querySelector("#capture-thumbnail"),
    screenshotGallery: document.querySelector("#screenshot-gallery"),
    localVideoContainer: document.querySelector("#local-video-container"),
    localVideoPlayer: document.querySelector("#local-video-player")
  };

  let videos = loadVideos();
  let activity = loadActivity();
  let toastTimer;
  let thumbnailCaptureFrame = null;
  let thumbnailObjectUrl = null;
  let screenshotGallery = [];
  let localVideoLoadToken = 0;
  let jsonFileHandle = null;
  let jsonWriteQueue = Promise.resolve();
  let jsonHandlePromise = loadStoredJsonHandle().then((handle) => {
    jsonFileHandle = handle;
    return handle;
  });

  function loadVideos() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(saved)
        ? saved.map((video) => ({
          ...video,
          category: ["Master", "Sub-edit", "Camera angle"].includes(video.category) ? video.category : "Master"
        }))
        : seedVideos;
    } catch {
      return seedVideos;
    }
  }

  function loadActivity() {
    try {
      const saved = JSON.parse(localStorage.getItem(ACTIVITY_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  function saveVideos() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(videos));
    queueJsonSave();
  }

  function saveActivity() {
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(activity.slice(0, 30)));
  }

  function openJsonHandleDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB is unavailable"));
        return;
      }
      const request = indexedDB.open(JSON_DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(JSON_STORE_NAME);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("JSON file database is blocked"));
      request.onsuccess = () => resolve(request.result);
    });
  }

  async function loadStoredJsonHandle() {
    try {
      const database = await openJsonHandleDatabase();
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(JSON_STORE_NAME, "readonly");
        const request = transaction.objectStore(JSON_STORE_NAME).get(JSON_HANDLE_KEY);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result || null);
        transaction.oncomplete = () => database.close();
      });
    } catch {
      return null;
    }
  }

  async function storeJsonHandle(handle) {
    const database = await openJsonHandleDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(JSON_STORE_NAME, "readwrite");
      transaction.objectStore(JSON_STORE_NAME).put(handle, JSON_HANDLE_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
    });
  }

  function openVideoDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB is unavailable"));
        return;
      }
      const request = indexedDB.open(VIDEO_DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(VIDEO_STORE_NAME);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Local video database is blocked"));
      request.onsuccess = () => resolve(request.result);
    });
  }

  async function storeLocalVideo(id, file) {
    const database = await openVideoDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(VIDEO_STORE_NAME, "readwrite");
      transaction.objectStore(VIDEO_STORE_NAME).put(file, id);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
    });
  }

  async function loadLocalVideo(id) {
    const database = await openVideoDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(VIDEO_STORE_NAME, "readonly");
      const request = transaction.objectStore(VIDEO_STORE_NAME).get(id);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result || null);
      transaction.oncomplete = () => database.close();
    });
  }

  async function deleteLocalVideo(id) {
    const database = await openVideoDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(VIDEO_STORE_NAME, "readwrite");
      transaction.objectStore(VIDEO_STORE_NAME).delete(id);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
    });
  }

  async function writeJsonInventory(handle) {
    const writable = await handle.createWritable();
    try {
      await writable.write(JSON.stringify(videos, null, 2));
      await writable.close();
    } catch (error) {
      await writable.abort();
      throw error;
    }
  }

  function queueJsonSave() {
    jsonWriteQueue = jsonWriteQueue
      .then(async () => {
        const handle = await jsonHandlePromise;
        if (!handle) return;
        const permission = await handle.queryPermission({ mode: "readwrite" });
        if (permission !== "granted") {
          throw new Error("JSON file permission is required");
        }
        await writeJsonInventory(handle);
      })
      .catch((error) => {
        showToast(`JSON save failed: ${error.message}`);
      });
  }

  async function connectJsonFile() {
    if (!window.showSaveFilePicker) {
      showToast("Automatic JSON saving requires a supported Chromium browser");
      return;
    }

    try {
      let handle = await jsonHandlePromise;
      if (!handle) {
        handle = await window.showSaveFilePicker({
          suggestedName: "framebase-video-inventory.json",
          types: [{
            description: "Framebase video inventory",
            accept: { "application/json": [".json"] }
          }]
        });
      }

      let permission = await handle.queryPermission({ mode: "readwrite" });
      if (permission !== "granted") {
        permission = await handle.requestPermission({ mode: "readwrite" });
      }
      if (permission !== "granted") {
        throw new Error("JSON file permission was not granted");
      }

      jsonFileHandle = handle;
      jsonHandlePromise = Promise.resolve(handle);
      await storeJsonHandle(handle);
      await writeJsonInventory(handle);
      document.querySelector("#json-save-button").textContent = "JSON connected";
      showToast("JSON file connected and updated");
    } catch (error) {
      if (error.name !== "AbortError") {
        showToast(`JSON connection failed: ${error.message}`);
      }
    }
  }

  function formatDuration(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const secs = value % 60;
    if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return `${minutes}:${String(secs).padStart(2, "0")}`;
  }

  function formatRuntime(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes >= 60) return `${(minutes / 60).toFixed(1)}h`;
    return `${minutes}m`;
  }

  function escapeHTML(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function statusClass(status) {
    if (status === "In review") return "review";
    if (status === "Archived") return "archived";
    return "";
  }

  function filteredVideos() {
    const query = elements.search.value.trim().toLowerCase();
    const status = elements.status.value;
    const mainInventory = videos.filter((video) =>
      !["Sub-edit", "Camera angle"].includes(video.category) || !video.masterId
    );
    let result = mainInventory.filter((video) => {
      const searchable = [video.title, video.category, video.genre, video.strikeCount, video.owner, video.location, ...(video.tags || [])]
        .join(" ")
        .toLowerCase();
      return (!query || searchable.includes(query)) && (status === "all" || video.status === status);
    });

    if (elements.sort.value === "title") {
      result.sort((a, b) => a.title.localeCompare(b.title));
    } else if (elements.sort.value === "duration") {
      result.sort((a, b) => b.duration - a.duration);
    } else {
      result.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    }
    return result;
  }

  function render() {
    const result = filteredVideos();
    elements.list.innerHTML = result.map((video) => `
      <article class="inventory-row" role="listitem" tabindex="0" data-id="${escapeHTML(video.id)}">
        <div class="video-cell">
          <span class="video-thumb" aria-hidden="true">${video.thumbnail
            ? `<img src="${escapeHTML(video.thumbnail)}" alt="">`
            : "▶"}</span>
          <div>
            <div class="video-title">${escapeHTML(video.title)}</div>
            <div class="video-meta">${escapeHTML([video.genre, ...(video.tags || [])].filter(Boolean).join(" · ") || "No genre or tags")}</div>
          </div>
        </div>
        <div class="category">${escapeHTML(video.category)}<br><span class="video-meta">${escapeHTML(video.genre || "No genre")} · ${video.strikeCount ?? 0} strikes</span></div>
        <div><span class="status ${statusClass(video.status)}">${escapeHTML(video.status)}</span></div>
        <div><span class="cell-label">Runtime</span><br>${formatDuration(video.duration)}</div>
        <div><span class="cell-label">Updated</span><br>${relativeDate(video.updatedAt)}</div>
        <button class="row-menu" type="button" aria-label="Edit ${escapeHTML(video.title)}">···</button>
      </article>
    `).join("");

    elements.empty.hidden = result.length > 0;
    elements.list.hidden = result.length === 0;
    elements.resultCount.textContent = `${result.length} ${result.length === 1 ? "video" : "videos"}`;
    updateSummary();
  }

  function relativeDate(dateString) {
    const date = new Date(dateString);
    const days = Math.floor((Date.now() - date.getTime()) / 86400000);
    if (days <= 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function updateSummary() {
    const masterVideos = videos.filter((video) => video.category === "Master");
    const linkedVideos = videos.filter((video) =>
      ["Sub-edit", "Camera angle"].includes(video.category)
    );
    elements.totalCount.textContent = videos.length;
    elements.strikeTotal.textContent = masterVideos.reduce((sum, video) => sum + Number(video.strikeCount || 0), 0);
    elements.masterCount.textContent = masterVideos.length;
    elements.runtimeTotal.textContent = formatRuntime(linkedVideos.reduce((sum, video) => sum + Number(video.duration || 0), 0));
  }

  function populateMasterOptions(selectedId = "") {
    const availableMasters = videos.filter((video) =>
      video.category === "Master" && video.status === "Available"
    );
    elements.masterSelect.innerHTML = '<option value="">No master selected</option>' + availableMasters
      .map((video) => `<option value="${escapeHTML(video.id)}">${escapeHTML(video.title)}</option>`)
      .join("");
    elements.masterSelect.value = availableMasters.some((video) => video.id === selectedId)
      ? selectedId
      : "";
  }

  function syncCategoryFields() {
    const isLinkedVideo = ["Sub-edit", "Camera angle"].includes(document.querySelector("#category").value);
    elements.masterField.hidden = !isLinkedVideo;
    if (isLinkedVideo) {
      const source = document.querySelector("#source").value.trim();
      const selectedFile = document.querySelector("#video-file").files[0];
      const filename = selectedFile?.name || source.split(/[\\/]/).pop();
      if (filename) document.querySelector("#title").value = inferFromFilename(filename).title;
    } else {
      const date = document.querySelector("#recorded-on").value;
      if (date) document.querySelector("#title").value = titleForDate(date, document.querySelector("#video-id").value);
    }
  }

  function openDialog(video = null, preset = null) {
    releaseThumbnailSource();
    const loadToken = localVideoLoadToken;
    elements.form.reset();
    document.querySelector("#video-id").value = video?.id || "";
    const creationDate = video?.recordedOn || new Date().toISOString().slice(0, 10);
    document.querySelector("#title").value = video?.title || titleForDate(creationDate, video?.id);
    document.querySelector("#category").value = video?.category || preset?.category || "Master";
    document.querySelector("#genre").value = video?.genre || "";
    document.querySelector("#strike-count").value = video?.strikeCount ?? "";
    document.querySelector("#status").value = video?.status || "Available";
    document.querySelector("#owner").value = video?.owner || "";
    document.querySelector("#location").value = video?.location || "";
    document.querySelector("#duration").value = video?.duration || "";
    document.querySelector("#recorded-on").value = creationDate;
    document.querySelector("#source").value = video?.source || "";
    document.querySelector("#tags").value = (video?.tags || []).join(", ");
    document.querySelector("#notes").value = video?.notes || "";
    document.querySelector("#video-file").value = "";
    renderFileDetails(video);
    renderThumbnail(video?.thumbnail);
    screenshotGallery = Array.isArray(video?.screenshots) ? video.screenshots : [];
    renderScreenshotGallery();
    thumbnailCaptureFrame = null;
    elements.thumbnailControls.hidden = true;
    elements.dialogTitle.textContent = video ? "Edit video" : "Add video";
    elements.deleteButton.hidden = !video;
    populateMasterOptions(video?.masterId || preset?.masterId);
    syncCategoryFields();
    elements.dialog.showModal();
    setTimeout(() => document.querySelector("#title").focus(), 0);
    if (video?.id) {
      loadLocalVideo(video.id)
        .then((file) => {
          if (file && loadToken === localVideoLoadToken) {
            setLocalVideoSource(file);
          }
        })
        .catch((error) => {
          if (loadToken === localVideoLoadToken) {
            showToast(`Local video could not be loaded: ${error.message}`);
          }
        });
    }
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2200);
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
    if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
    return `${(value / 1024 ** 3).toFixed(2)} GB`;
  }

  function renderFileDetails(video = null) {
    if (!video?.fileSize && !video?.fileType && !video?.dimensions) {
      elements.fileDetails.hidden = true;
      elements.fileDetails.innerHTML = "";
      return;
    }

    elements.fileDetails.dataset.dimensions = video.dimensions || "";
    elements.fileDetails.hidden = false;
    elements.fileDetails.innerHTML = `
      <div>File size<strong>${escapeHTML(formatBytes(video.fileSize))}</strong></div>
      <div>File type<strong>${escapeHTML(video.fileType || "Unknown")}</strong></div>
      <div>Dimensions<strong>${escapeHTML(video.dimensions || "Unknown")}</strong></div>
      <div>Modified<strong>${escapeHTML(video.modifiedAt ? new Date(video.modifiedAt).toLocaleDateString() : "Unknown")}</strong></div>
    `;
  }

  function renderThumbnail(dataUrl = "") {
    elements.thumbnailPreview.dataset.dataUrl = dataUrl || "";
    elements.thumbnailPreview.hidden = !dataUrl;
    elements.thumbnailImage.src = dataUrl || "";
    syncScreenshotSelection();
  }

  function renderThumbnailControls(duration) {
    elements.thumbnailPreview.hidden = false;
    elements.thumbnailControls.hidden = false;
    elements.thumbnailSeek.max = String(Math.max(1, Math.ceil(duration)));
    elements.thumbnailSeek.value = String(Math.min(1, duration / 2));
    elements.thumbnailTime.textContent = formatDuration(Number(elements.thumbnailSeek.value));
  }

  function renderScreenshotGallery() {
    elements.screenshotGallery.replaceChildren();
    screenshotGallery.forEach((screenshot, index) => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      const image = document.createElement("img");
      const time = document.createElement("span");
      label.className = "screenshot-item";
      checkbox.type = "checkbox";
      checkbox.setAttribute("aria-label", `Use screenshot ${index + 1} as inventory thumbnail`);
      checkbox.dataset.dataUrl = screenshot.dataUrl;
      image.src = screenshot.dataUrl;
      image.alt = `Screenshot ${index + 1}`;
      time.textContent = formatDuration(screenshot.time);
      label.append(checkbox, image, time);
      checkbox.addEventListener("change", () => {
        elements.screenshotGallery.querySelectorAll("input[type='checkbox']").forEach((item) => {
          if (item !== checkbox) item.checked = false;
        });
        renderThumbnail(checkbox.checked ? screenshot.dataUrl : "");
      });
      elements.screenshotGallery.append(label);
    });
    elements.screenshotGallery.hidden = screenshotGallery.length === 0;
    syncScreenshotSelection();
  }

  function syncScreenshotSelection() {
    const selected = elements.thumbnailPreview.dataset.dataUrl || "";
    elements.screenshotGallery.querySelectorAll("input[type='checkbox']").forEach((checkbox) => {
      checkbox.checked = checkbox.dataset.dataUrl === selected;
    });
  }

  function releaseThumbnailSource() {
    localVideoLoadToken += 1;
    elements.localVideoPlayer.pause();
    elements.localVideoPlayer.removeAttribute("src");
    elements.localVideoPlayer.load();
    elements.localVideoContainer.hidden = true;
    if (thumbnailObjectUrl) URL.revokeObjectURL(thumbnailObjectUrl);
    thumbnailObjectUrl = null;
    thumbnailCaptureFrame = null;
  }

  function setLocalVideoSource(file) {
    if (thumbnailObjectUrl) URL.revokeObjectURL(thumbnailObjectUrl);
    thumbnailObjectUrl = URL.createObjectURL(file);
    elements.localVideoPlayer.src = thumbnailObjectUrl;
    elements.localVideoPlayer.load();
    elements.localVideoContainer.hidden = false;
  }

  function inferFromFilename(filename) {
    const basename = filename.replace(/\.[^.]+$/, "");
    const genreMatch = basename.match(/(?:^|[^A-Za-z0-9])(SX|SPK|STRP|HSPK)(?=$|[^A-Za-z0-9])/i);
    const strikeMatch = basename.match(/(?:strike(?:s)?(?:[_ -]?count)?[_ -]?|(?:^|[_ -]))(\d+)(?:[_ -]?strikes?)?(?=$|[_ -])/i);
    return {
      title: basename.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(),
      genre: genreMatch ? genreMatch[1].toUpperCase() : "",
      strikeCount: strikeMatch ? Number(strikeMatch[1]) : ""
    };
  }

  function nextEpisodeNumber(date, excludedId = "") {
    const prefix = `${date} — Episode `;
    const episodeNumbers = videos
      .filter((video) => video.id !== excludedId)
      .map((video) => video.title)
      .filter((title) => title.startsWith(prefix))
      .map((title) => Number(title.slice(prefix.length)))
      .filter(Number.isFinite);
    return episodeNumbers.length ? Math.max(...episodeNumbers) + 1 : 1;
  }

  function titleForDate(date, excludedId = "") {
    return `${date} — Episode ${nextEpisodeNumber(date, excludedId)}`;
  }

  function extractFileDetails(file) {
    releaseThumbnailSource();
    const inferred = inferFromFilename(file.name);
    const creationDate = new Date(file.lastModified).toISOString().slice(0, 10);
    const excludedId = document.querySelector("#video-id").value;
    const isSubEdit = document.querySelector("#category").value === "Sub-edit";
    document.querySelector("#title").value = isSubEdit
      ? inferred.title
      : titleForDate(creationDate, excludedId);
    document.querySelector("#genre").value = inferred.genre;
    document.querySelector("#strike-count").value = inferred.strikeCount;
    document.querySelector("#source").value = file.name;
    document.querySelector("#recorded-on").value = creationDate;

    const details = {
      fileSize: file.size,
      fileType: file.type || file.name.split(".").pop()?.toUpperCase() || "Unknown",
      modifiedAt: new Date(file.lastModified).toISOString()
    };
    renderFileDetails(details);
    renderThumbnail();
    screenshotGallery = [];
    renderScreenshotGallery();
    thumbnailCaptureFrame = null;
    elements.thumbnailControls.hidden = true;

    const video = document.createElement("video");
    setLocalVideoSource(file);
    const objectUrl = thumbnailObjectUrl;
    let metadataApplied = false;
    let thumbnailRequested = false;
    let pendingAction = null;
    let galleryStarted = false;
    let galleryQueue = [];

    const applyMetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return false;
      document.querySelector("#duration").value = Math.round(video.duration);
      details.dimensions = `${video.videoWidth}×${video.videoHeight}`;
      renderFileDetails(details);
      renderThumbnailControls(video.duration);
      startGallery();
      if (!metadataApplied) {
        metadataApplied = true;
        showToast("File details extracted");
      }
      return true;
    };

    const seekForThumbnail = () => {
      if (thumbnailRequested || !Number.isFinite(video.duration) || video.duration <= 0) return;
      thumbnailRequested = true;
      pendingAction = "thumbnail";
      video.currentTime = Math.min(1, video.duration / 2);
    };

    const captureFrame = (time, addToGallery = true) => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      thumbnailRequested = true;
      pendingAction = addToGallery ? "capture" : "preview";
      const target = Math.min(Math.max(0, time), video.duration);
      if (Math.abs(video.currentTime - target) < .01) {
        extractThumbnail();
        if (addToGallery) captureScreenshot();
      } else {
        video.currentTime = target;
      }
    };
    thumbnailCaptureFrame = captureFrame;

    const extractThumbnail = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      try {
        const canvas = document.createElement("canvas");
        const width = Math.min(320, video.videoWidth);
        const height = Math.round(width * video.videoHeight / video.videoWidth);
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable");
        context.drawImage(video, 0, 0, width, height);
        renderThumbnail(canvas.toDataURL("image/jpeg", .82));
      } catch (error) {
        showToast(`Thumbnail extraction failed: ${error.message}`);
      }
    };

    const captureScreenshot = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      try {
        const canvas = document.createElement("canvas");
        const width = Math.min(320, video.videoWidth);
        const height = Math.round(width * video.videoHeight / video.videoWidth);
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable");
        context.drawImage(video, 0, 0, width, height);
        screenshotGallery.push({
          dataUrl: canvas.toDataURL("image/jpeg", .82),
          time: Number(video.currentTime.toFixed(1))
        });
        renderScreenshotGallery();
      } catch (error) {
        showToast(`Screenshot extraction failed: ${error.message}`);
      }
    };

    const seekNextGalleryFrame = () => {
      if (!galleryQueue.length) {
        pendingAction = null;
        return;
      }
      pendingAction = "gallery";
      video.currentTime = galleryQueue.shift();
    };

    const startGallery = () => {
      if (galleryStarted || !Number.isFinite(video.duration)) return;
      galleryStarted = true;
      galleryQueue = [.1, .3, .5, .7, .9].map((ratio) => Math.min(video.duration, video.duration * ratio));
    };

    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (applyMetadata()) {
        seekForThumbnail();
        return;
      }
      video.currentTime = Number.MAX_SAFE_INTEGER;
    };
    video.ondurationchange = () => {
      if (applyMetadata()) seekForThumbnail();
    };
    video.onseeked = () => {
      if (pendingAction === "thumbnail") {
        extractThumbnail();
        seekNextGalleryFrame();
      } else if (pendingAction === "capture") {
        extractThumbnail();
        captureScreenshot();
      } else if (pendingAction === "preview") {
        extractThumbnail();
      } else if (pendingAction === "gallery") {
        captureScreenshot();
        seekNextGalleryFrame();
      }
    };
    video.oncanplay = () => {
      if (!thumbnailRequested) seekForThumbnail();
      if (thumbnailRequested && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) extractThumbnail();
    };
    video.onerror = () => {
      releaseThumbnailSource();
      showToast("File selected; video metadata could not be read");
    };
    video.src = objectUrl;
  }

  function addActivity(action, title) {
    activity.unshift({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      action,
      title,
      timestamp: new Date().toISOString()
    });
    saveActivity();
    renderActivity();
  }

  function renderActivity() {
    if (!activity.length) {
      elements.activityList.innerHTML = '<div class="empty-state"><p>No inventory changes yet.</p></div>';
      return;
    }
    elements.activityList.innerHTML = activity.map((item) => `
      <article class="activity-item">
        <span class="activity-icon" aria-hidden="true">${item.action === "Deleted" ? "×" : "✓"}</span>
        <div><strong>${escapeHTML(item.action)} · ${escapeHTML(item.title)}</strong><p>Inventory record updated</p></div>
        <time datetime="${escapeHTML(item.timestamp)}">${relativeDate(item.timestamp)}</time>
      </article>
    `).join("");
  }

  function exportCSV() {
    const headers = ["Title", "Category", "Genre", "Strike count", "Status", "Owner", "Location", "Duration seconds", "Recorded on", "Source", "File size", "File type", "Dimensions", "Tags", "Notes"];
    const rows = videos.map((video) => [
      video.title, video.category, video.genre, video.strikeCount, video.status, video.owner, video.location,
      video.duration, video.recordedOn, video.source, video.fileSize, video.fileType, video.dimensions,
      (video.tags || []).join(", "), video.notes
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "framebase-video-inventory.csv";
    link.click();
    URL.revokeObjectURL(url);
    showToast("CSV exported");
  }

  function renderMasterView() {
    const masters = videos.filter((video) => video.category === "Master");
    elements.masterResultCount.textContent = `${masters.length} ${masters.length === 1 ? "master video" : "master videos"}`;
    if (!masters.length) {
      elements.masterList.innerHTML = '<div class="master-empty"><h3>No master videos yet</h3><p>Add a video with the Master main category.</p></div>';
      return;
    }
    elements.masterList.innerHTML = masters.map((master) => {
      const subEdits = videos.filter((video) => video.category === "Sub-edit" && video.masterId === master.id);
      const cameraAngles = videos.filter((video) => video.category === "Camera angle" && video.masterId === master.id);
      return `
        <article class="master-card">
          <div class="master-card-head">
            <div>
              <h3>${escapeHTML(master.title)}</h3>
              <p class="master-card-meta">${escapeHTML(master.status)} · ${formatDuration(master.duration)} · ${cameraAngles.length} camera angle${cameraAngles.length === 1 ? "" : "s"} · ${subEdits.length} sub-edit${subEdits.length === 1 ? "" : "s"}</p>
            </div>
            <button class="button button-secondary add-camera-angle" type="button" data-master-id="${escapeHTML(master.id)}">
              Add camera angle
            </button>
          </div>
          ${cameraAngles.length ? `
            <div class="camera-angle-list">
              ${cameraAngles.map((video) => `
                <div class="camera-angle-item">
                  <strong>${escapeHTML(video.title)}</strong>
                  <span>${escapeHTML(video.source || "No source file")}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}
          <div class="sub-edit-list">
            ${subEdits.length ? subEdits.map((video) => `
              <div class="sub-edit-item">
                <strong>${escapeHTML(video.title)}</strong>
                <span>${escapeHTML(video.source || "No source file")}</span>
              </div>
            `).join("") : '<div class="sub-edit-item"><strong>No sub-edits assigned</strong><span>Choose this master from a sub-edit record.</span></div>'}
          </div>
        </article>
      `;
    }).join("");
  }

  document.querySelector("#add-button").addEventListener("click", () => openDialog());
  document.querySelector("#empty-add-button").addEventListener("click", () => openDialog());
  document.querySelector("#close-dialog").addEventListener("click", () => {
    elements.dialog.close();
    releaseThumbnailSource();
  });
  document.querySelector("#cancel-dialog").addEventListener("click", () => {
    elements.dialog.close();
    releaseThumbnailSource();
  });
  document.querySelector("#json-save-button").addEventListener("click", connectJsonFile);
  document.querySelector("#export-button").addEventListener("click", exportCSV);
  document.querySelector("#video-file").addEventListener("change", (event) => {
    if (event.target.files[0]) extractFileDetails(event.target.files[0]);
  });
  document.querySelector("#play-local-video").addEventListener("click", () => {
    document.querySelector("#video-file").click();
  });
  elements.thumbnailSeek.addEventListener("input", () => {
    const time = Number(elements.thumbnailSeek.value);
    elements.thumbnailTime.textContent = formatDuration(time);
    if (thumbnailCaptureFrame) thumbnailCaptureFrame(time, false);
  });
  elements.captureThumbnail.addEventListener("click", () => {
    if (!thumbnailCaptureFrame) {
      showToast("Select a video file first");
      return;
    }
    thumbnailCaptureFrame(Number(elements.thumbnailSeek.value));
  });
  document.querySelector("#category").addEventListener("change", syncCategoryFields);
  document.querySelector("#source").addEventListener("input", () => {
    if (["Sub-edit", "Camera angle"].includes(document.querySelector("#category").value)) {
      const filename = document.querySelector("#source").value.trim().split(/[\\/]/).pop();
      if (filename) document.querySelector("#title").value = inferFromFilename(filename).title;
    }
  });
  document.querySelector("#recorded-on").addEventListener("change", (event) => {
    if (event.target.value && document.querySelector("#category").value === "Master") {
      const excludedId = document.querySelector("#video-id").value;
      document.querySelector("#title").value = titleForDate(event.target.value, excludedId);
    }
  });
  elements.search.addEventListener("input", render);
  elements.status.addEventListener("change", render);
  elements.sort.addEventListener("change", render);

  elements.list.addEventListener("click", (event) => {
    const row = event.target.closest(".inventory-row");
    if (row) openDialog(videos.find((video) => video.id === row.dataset.id));
  });
  elements.list.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches(".inventory-row")) {
      event.preventDefault();
      openDialog(videos.find((video) => video.id === event.target.dataset.id));
    }
  });

  elements.masterList.addEventListener("click", (event) => {
    const button = event.target.closest(".add-camera-angle");
    if (!button) return;
    openDialog(null, { category: "Camera angle", masterId: button.dataset.masterId });
  });

  elements.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = document.querySelector("#video-id").value;
    const existing = videos.find((video) => video.id === id);
    const selectedFile = document.querySelector("#video-file").files[0];
    const record = {
      id: id || (crypto.randomUUID ? crypto.randomUUID() : `video-${Date.now()}`),
      title: document.querySelector("#title").value.trim(),
      category: document.querySelector("#category").value.trim(),
      masterId: ["Sub-edit", "Camera angle"].includes(document.querySelector("#category").value)
        ? document.querySelector("#master-video").value || null
        : null,
      genre: document.querySelector("#genre").value,
      strikeCount: document.querySelector("#strike-count").value === "" ? null : Number(document.querySelector("#strike-count").value),
      status: document.querySelector("#status").value,
      owner: document.querySelector("#owner").value.trim(),
      location: document.querySelector("#location").value.trim(),
      duration: Number(document.querySelector("#duration").value),
      recordedOn: document.querySelector("#recorded-on").value,
      source: document.querySelector("#source").value.trim(),
      tags: document.querySelector("#tags").value.split(",").map((tag) => tag.trim()).filter(Boolean),
      notes: document.querySelector("#notes").value.trim(),
      fileSize: selectedFile?.size ?? existing?.fileSize,
      fileType: selectedFile?.type || selectedFile?.name.split(".").pop()?.toUpperCase() || existing?.fileType,
      dimensions: elements.fileDetails.dataset.dimensions,
      modifiedAt: selectedFile ? new Date(selectedFile.lastModified).toISOString() : existing?.modifiedAt,
      thumbnail: elements.thumbnailPreview.dataset.dataUrl || existing?.thumbnail,
      screenshots: screenshotGallery,
      updatedAt: new Date().toISOString()
    };

    if (id) {
      const index = videos.findIndex((video) => video.id === id);
      videos[index] = record;
      addActivity("Updated", record.title);
      showToast("Video updated");
    } else {
      videos.unshift(record);
      addActivity("Added", record.title);
      showToast("Video added");
    }
    if (selectedFile) {
      try {
        await storeLocalVideo(record.id, selectedFile);
      } catch (error) {
        showToast(`Video saved, but local playback storage failed: ${error.message}`);
      }
    }
    saveVideos();
    render();
    renderMasterView();
    elements.dialog.close();
    releaseThumbnailSource();
  });

  elements.deleteButton.addEventListener("click", async () => {
    const id = document.querySelector("#video-id").value;
    const video = videos.find((item) => item.id === id);
    if (!video || !window.confirm(`Delete "${video.title}" from the inventory?`)) return;
    videos = videos.filter((item) => item.id !== id);
    try {
      await deleteLocalVideo(id);
    } catch (error) {
      showToast(`Video deleted, but local playback data could not be removed: ${error.message}`);
    }
    saveVideos();
    addActivity("Deleted", video.title);
    render();
    renderMasterView();
    elements.dialog.close();
    releaseThumbnailSource();
    showToast("Video deleted");
  });

  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("is-active"));
      button.classList.add("is-active");
      const view = button.dataset.view;
      document.querySelector("#inventory-view").hidden = view !== "inventory";
      document.querySelector("#activity-view").hidden = view !== "activity";
      document.querySelector("#master-view").hidden = view !== "masters";
      if (view === "activity") renderActivity();
      if (view === "masters") renderMasterView();
    });
  });

  render();
  renderActivity();
  renderMasterView();
})();
