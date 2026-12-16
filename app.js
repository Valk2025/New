"use strict";

const stage = document.querySelector("#stage");
const canvas = document.querySelector("#panorama");
const flatCanvas = document.querySelector("#flat-panorama");
const flatContext = flatCanvas.getContext("2d");
const mediaHotspotCanvas = document.querySelector("#media-hotspot-canvas");
const mediaHotspotContext = mediaHotspotCanvas.getContext("2d");
const video = document.querySelector("#source-video");
const viewerCard = document.querySelector(".viewer-card");
const fileInput = document.querySelector("#file-input");
const photoInput = document.querySelector("#photo-input");
const emptyState = document.querySelector("#empty-state");
const loadingState = document.querySelector("#loading-state");
const loadingMessage = document.querySelector("#loading-message");
const errorMessage = document.querySelector("#error-message");
const hotspotLayer = document.querySelector("#hotspot-layer");
const placeHint = document.querySelector("#place-hint");
const playButton = document.querySelector("#play-toggle");
const muteButton = document.querySelector("#mute-toggle");
const seekBar = document.querySelector("#seek-bar");
const currentTimeLabel = document.querySelector("#current-time");
const durationLabel = document.querySelector("#duration");
const mediaName = document.querySelector("#media-name");
const resetButton = document.querySelector("#reset-view");
const addHotspotButton = document.querySelector("#add-hotspot");
const addMediaHotspotButton = document.querySelector("#add-media-hotspot");
const hotspotEditButton = document.querySelector("#hotspot-edit-toggle");
const hotspotEditLabel = document.querySelector("#hotspot-edit-label");
const flatViewButton = document.querySelector("#flat-view-toggle");
const returnSceneButton = document.querySelector("#return-scene");
const zoomInButton = document.querySelector("#zoom-in");
const zoomOutButton = document.querySelector("#zoom-out");
const sceneLibrary = document.querySelector("#scene-library");
const sceneList = document.querySelector("#scene-list");
const sceneCount = document.querySelector("#scene-count");
const persistenceStatus = document.querySelector("#persistence-status");
const hotspotEditor = document.querySelector("#hotspot-editor");
const hotspotTarget = document.querySelector("#hotspot-target");
const mediaHotspotEditor = document.querySelector("#media-hotspot-editor");
const mediaHotspotTarget = document.querySelector("#media-hotspot-target");
const mediaHotspotBehavior = document.querySelector("#media-hotspot-behavior");
const placementMessage = document.querySelector("#placement-message");
const exportButton = document.querySelector("#export-tour");
const urlForm = document.querySelector("#url-form");
const urlInput = document.querySelector("#video-url");
const gl = canvas.getContext("webgl", {
  alpha: false,
  antialias: true,
  powerPreference: "high-performance",
});

const view = {
  yaw: 0,
  pitch: 0,
  fieldOfView: Math.PI / 3,
  dragging: false,
  pointerX: 0,
  pointerY: 0,
  seeking: false,
  textureUploadFailed: false,
  lastTextureTime: -1,
  lastTextureSource: null,
  currentImage: null,
  currentScene: null,
  pendingVideoRestore: null,
  placingHotspot: false,
  placingMediaHotspot: false,
  mediaHotspotPoints: [],
  editHotspots: false,
  flatHotspotView: false,
  draggingMediaHotspotCorner: null,
  pendingFrameCaptures: [],
  textureCanvas: null,
  textureContext: null,
  textureUploadValidated: false,
  textureWrapMode: null,
};
const scenes = [];
const mediaPanelVideos = new Map();
const mediaPanelErrors = new Set();
const mediaPanelPlayAttempts = new Set();
const sceneHistory = [];
let nextSceneId = 1;
let persistenceSaveTimer = null;
let persistenceDatabase = null;
let persistenceDatabasePromise = null;
let persistenceSavePromise = Promise.resolve();
let lastPlaybackSaveAt = 0;

const PERSISTENCE_DB_NAME = "orbit-360-tour";
const PERSISTENCE_STORE_NAME = "project";
const PERSISTENCE_STATE_KEY = "saved-tour";

function openPersistenceDatabase() {
  if (persistenceDatabase) {
    return Promise.resolve(persistenceDatabase);
  }
  if (persistenceDatabasePromise) {
    return persistenceDatabasePromise;
  }
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  let opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(PERSISTENCE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PERSISTENCE_STORE_NAME)) {
        request.result.createObjectStore(PERSISTENCE_STORE_NAME);
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      persistenceDatabase = database;
      database.onversionchange = () => {
        database.close();
        if (persistenceDatabase === database) {
          persistenceDatabase = null;
          persistenceDatabasePromise = null;
        }
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error || new Error("Could not open project storage."));
  });
  persistenceDatabasePromise = opening;
  opening.catch(() => {
    if (persistenceDatabasePromise === opening) {
      persistenceDatabasePromise = null;
    }
  });
  return opening;
}

async function saveProjectImmediately() {
  const save = persistenceSavePromise.catch(() => {}).then(async () => {
    const activeScene = view.currentScene;
    const activeFrame = activeScene ? getCurrentFrame(activeScene) : null;
    if (activeScene?.type === "video" &&
      (view.pendingVideoRestore || video.readyState < HTMLMediaElement.HAVE_METADATA ||
        video.seeking)) {
      activeFrame.currentTime = activeScene.frame?.currentTime ?? null;
      activeFrame.playing = activeScene.frame?.playing ?? false;
    }
    if (activeScene) {
      activeScene.frame = activeFrame;
    }
    const savedScenes = scenes.map((scene) => ({
      id: scene.id,
      name: scene.name,
      type: scene.type,
      isRemote: Boolean(scene.isRemote),
      source: scene.isRemote ? scene.source : null,
      blob: !scene.isRemote ? (scene.file || null) : null,
      hotspots: scene.hotspots,
      frame: scene.frame || (scene === view.currentScene ? getCurrentFrame(scene) : null),
    }));
    const state = {
      scenes: savedScenes,
      activeSceneId: view.currentScene?.id || null,
      view: {
        yaw: view.yaw,
        pitch: view.pitch,
        fieldOfView: view.fieldOfView,
      },
      currentTime: activeScene?.type === "video" ? activeFrame.currentTime : null,
      nextSceneId,
    };
    const database = await openPersistenceDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(PERSISTENCE_STORE_NAME, "readwrite");
      transaction.objectStore(PERSISTENCE_STORE_NAME).put(state, PERSISTENCE_STATE_KEY);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Could not save the project."));
      transaction.onabort = () => reject(transaction.error || new Error("Project save was aborted."));
    });
  });
  persistenceSavePromise = save;
  try {
    await save;
    persistenceStatus.hidden = true;
    persistenceStatus.textContent = "";
  } catch (error) {
    console.error("The project could not be saved.", error);
    persistenceStatus.textContent =
      "Project changes could not be saved in this browser. Export a tour ZIP to keep a copy.";
    persistenceStatus.hidden = false;
  }
}

function saveProject() {
  window.clearTimeout(persistenceSaveTimer);
  persistenceSaveTimer = window.setTimeout(() => {
    persistenceSaveTimer = null;
    void saveProjectImmediately();
  }, 150);
}

const vertexShaderSource = `
  attribute vec2 position;
  varying vec2 screenPosition;
  void main() {
    screenPosition = position;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentShaderSource = `
  precision mediump float;
  varying vec2 screenPosition;
  uniform sampler2D videoTexture;
  uniform vec2 viewport;
  uniform float yaw;
  uniform float pitch;
  uniform float halfFovTangent;
  const float PI = 3.1415926535897932384626433832795;

  void main() {
    vec2 screen = screenPosition * vec2(viewport.x / viewport.y, 1.0);
    vec3 cameraRay = normalize(vec3(
      screen.x * halfFovTangent,
      screen.y * halfFovTangent,
      1.0
    ));

    float cosPitch = cos(pitch);
    float sinPitch = sin(pitch);
    float cosYaw = cos(yaw);
    float sinYaw = sin(yaw);

    vec3 right = vec3(cosYaw, 0.0, -sinYaw);
    vec3 up = vec3(-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch);
    vec3 forward = vec3(sinYaw * cosPitch, sinPitch, cosYaw * cosPitch);
    vec3 direction = normalize(
      right * cameraRay.x + up * cameraRay.y + forward * cameraRay.z
    );

    vec2 uv = vec2(
      atan(direction.x, direction.z) / (2.0 * PI) + 0.5,
      asin(clamp(direction.y, -1.0, 1.0)) / PI + 0.5
    );
    gl_FragColor = texture2D(videoTexture, uv);
  }
`;

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  loadingState.hidden = true;
}

function clearError() {
  errorMessage.textContent = "";
  errorMessage.hidden = true;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function setPlaybackState() {
  const playing = !video.paused && !video.ended;
  playButton.classList.toggle("is-playing", playing);
  playButton.setAttribute("aria-label", playing ? "Pause video" : "Play video");
  playButton.title = playing ? "Pause" : "Play";
}

function setMuteState() {
  const muted = video.muted || video.volume === 0;
  muteButton.classList.toggle("is-muted", muted);
  muteButton.setAttribute("aria-label", muted ? "Unmute video" : "Mute video");
  muteButton.title = muted ? "Unmute" : "Mute";
}

function clearPendingVideoRestore() {
  if (view.pendingVideoRestore) {
    video.removeEventListener("loadedmetadata", view.pendingVideoRestore);
    view.pendingVideoRestore = null;
  }
}

function getCurrentFrame(scene = view.currentScene) {
  return {
    yaw: view.yaw,
    pitch: view.pitch,
    fieldOfView: view.fieldOfView,
    currentTime: scene?.type === "video" && Number.isFinite(video.currentTime)
      ? video.currentTime
      : null,
    playing: scene?.type === "video" ? !video.paused && !video.ended : null,
  };
}

function captureViewerFrame() {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !canvas.clientWidth) {
    return Promise.reject(new Error("The 360° viewer has no current frame to capture."));
  }
  return new Promise((resolve, reject) => {
    view.pendingFrameCaptures.push({ resolve, reject });
  });
}

function completeViewerFrameCaptures() {
  if (!view.pendingFrameCaptures.length) {
    return;
  }
  const requests = view.pendingFrameCaptures.splice(0);
  for (const request of requests) {
    try {
      const previewCanvas = document.createElement("canvas");
      previewCanvas.width = 160;
      previewCanvas.height = Math.max(
        1,
        Math.round(160 * canvas.height / canvas.width),
      );
      const context = previewCanvas.getContext("2d");
      if (!context) {
        throw new Error("A preview canvas could not be created.");
      }
      context.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
      request.resolve(previewCanvas.toDataURL("image/jpeg", 0.78));
    } catch (error) {
      request.reject(error);
    }
  }
}

function applyFrame(frame) {
  if (!frame) {
    return;
  }
  view.yaw = Number.isFinite(frame.yaw) ? frame.yaw : 0;
  view.pitch = Number.isFinite(frame.pitch) ? frame.pitch : 0;
  view.fieldOfView = Number.isFinite(frame.fieldOfView)
    ? frame.fieldOfView
    : Math.PI / 3;
}

function setLoadedState() {
  if (view.currentImage) {
    return;
  }
  const hasVideo = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (!hasVideo) {
    return;
  }

  clearError();
  emptyState.hidden = true;
  loadingState.hidden = true;
  canvas.style.visibility = "visible";
  stage.classList.add("has-media");
  playButton.disabled = false;
  muteButton.disabled = false;
  seekBar.disabled = !Number.isFinite(video.duration) || video.duration <= 0;
  resetButton.hidden = false;
  zoomInButton.hidden = false;
  zoomOutButton.hidden = false;
  mediaName.textContent = video.dataset.name || "360° VIDEO";
  durationLabel.textContent = formatTime(video.duration);
  setPlaybackState();
  setMuteState();
}

function showPhotoScene(scene, frame = null) {
  clearPendingVideoRestore();
  video.pause();
  clearError();
  view.currentImage = scene.image;
  view.currentScene = scene;
  view.textureUploadFailed = false;
  view.lastTextureSource = null;
  view.lastTextureTime = -1;
  view.textureUploadValidated = false;
  applyFrame(frame);
  view.placingHotspot = false;
  view.placingMediaHotspot = false;
  view.mediaHotspotPoints = [];
  setFlatHotspotView(false);

  loadingState.hidden = true;
  emptyState.hidden = true;
  placeHint.hidden = true;
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = true;
  canvas.style.visibility = "visible";
  stage.classList.add("has-media");
  stage.classList.remove("is-placing");
  viewerCard.classList.add("image-mode");
  playButton.disabled = true;
  muteButton.disabled = true;
  seekBar.disabled = true;
  resetButton.hidden = false;
  zoomInButton.hidden = false;
  zoomOutButton.hidden = false;
  mediaName.textContent = scene.name;
  renderSceneLibrary();
  renderHotspots();
  saveProject();
}

function showVideoScene(scene, autoplay = false, resumeTime = null, frame = null) {
  clearPendingVideoRestore();
  video.pause();
  clearError();
  view.currentImage = null;
  view.currentScene = scene;
  view.textureUploadFailed = false;
  view.lastTextureSource = null;
  view.lastTextureTime = -1;
  view.textureUploadValidated = false;
  applyFrame(frame);
  view.placingHotspot = false;
  view.placingMediaHotspot = false;
  view.mediaHotspotPoints = [];
  setFlatHotspotView(false);

  loadingMessage.textContent = "Preparing your video…";
  loadingState.hidden = false;
  emptyState.hidden = true;
  placeHint.hidden = true;
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = true;
  canvas.style.visibility = "hidden";
  stage.classList.remove("is-placing");
  viewerCard.classList.remove("image-mode");
  playButton.disabled = true;
  muteButton.disabled = true;
  seekBar.disabled = true;
  seekBar.value = "0";
  currentTimeLabel.textContent = "0:00";
  durationLabel.textContent = "0:00";

  video.removeAttribute("crossorigin");
  if (scene.isRemote) {
    video.crossOrigin = "anonymous";
  }
  if (autoplay || Number.isFinite(resumeTime)) {
    const restoreVideo = () => {
      view.pendingVideoRestore = null;
      if (Number.isFinite(resumeTime)) {
        video.currentTime = Number.isFinite(video.duration)
          ? Math.min(resumeTime, video.duration)
          : resumeTime;
        currentTimeLabel.textContent = formatTime(video.currentTime);
        if (Number.isFinite(video.duration) && video.duration > 0) {
          seekBar.value = String(Math.round(
            video.currentTime / video.duration * Number(seekBar.max),
          ));
          updateSeekTrack();
        }
      }
      if (autoplay) {
        togglePlayback();
      }
      saveProject();
    };
    view.pendingVideoRestore = restoreVideo;
    video.addEventListener("loadedmetadata", restoreVideo, { once: true });
  }
  video.dataset.name = scene.name;
  video.src = scene.source;
  video.load();
  renderSceneLibrary();
  renderHotspots();
  saveProject();
}

function openScene(scene, autoplay = false, resumeTime = null, frame = null) {
  if (scene.type === "video") {
    showVideoScene(scene, autoplay, resumeTime, frame);
  } else {
    showPhotoScene(scene, frame);
  }
}

function navigateToScene(scene, autoplay = false) {
  if (view.currentScene && view.currentScene.id !== scene.id) {
    const wasPlaying = view.currentScene.type === "video" &&
      !video.paused && !video.ended;
    const currentFrame = getCurrentFrame(view.currentScene);
    view.currentScene.frame = currentFrame;
    if (view.currentScene.type === "video") {
      video.pause();
    }
    sceneHistory.push({
      sceneId: view.currentScene.id,
      frame: currentFrame,
      currentTime: currentFrame.currentTime,
      wasPlaying,
    });
  }
  const targetFrame = scene.frame || null;
  openScene(
    scene,
    autoplay,
    targetFrame?.currentTime ?? null,
    targetFrame,
  );
  updateReturnSceneButton();
}

function updateReturnSceneButton() {
  returnSceneButton.hidden = !view.currentScene ||
    !sceneHistory.some((entry) => scenes.some((scene) => scene.id === entry.sceneId));
}

function returnToPreviousScene() {
  while (sceneHistory.length) {
    const previousState = sceneHistory.pop();
    const previousScene = scenes.find((scene) => scene.id === previousState.sceneId);
    if (previousScene) {
      const returnTime = previousState.frame?.currentTime ??
        previousState.currentTime;
      openScene(
        previousScene,
        previousScene.type === "video" && previousState.wasPlaying,
        returnTime,
        previousState.frame,
      );
      break;
    }
  }
  updateReturnSceneButton();
}

function deleteScene(scene) {
  const sceneIndex = scenes.indexOf(scene);
  if (sceneIndex === -1) {
    return;
  }

  const wasCurrentScene = view.currentScene === scene;
  if (wasCurrentScene) {
    clearPendingVideoRestore();
  }
  scenes.splice(sceneIndex, 1);
  for (let index = sceneHistory.length - 1; index >= 0; index--) {
    if (sceneHistory[index].sceneId === scene.id) {
      sceneHistory.splice(index, 1);
    }
  }
  for (const remainingScene of scenes) {
    remainingScene.hotspots = remainingScene.hotspots.filter(
      (hotspot) => hotspot.targetId !== scene.id,
    );
  }

  const panelVideo = mediaPanelVideos.get(scene.id);
  if (panelVideo) {
    panelVideo.pause();
    mediaPanelVideos.delete(scene.id);
  }
  mediaPanelErrors.delete(scene.id);
  mediaPanelPlayAttempts.delete(scene.id);
  if (scene.objectUrl) {
    URL.revokeObjectURL(scene.objectUrl);
  }

  if (wasCurrentScene) {
    view.currentScene = null;
    view.currentImage = null;
    hotspotLayer.replaceChildren();
    video.pause();
    video.removeAttribute("src");
    video.load();
    resetButton.hidden = true;
    zoomInButton.hidden = true;
    zoomOutButton.hidden = true;
    addHotspotButton.hidden = true;
    playButton.disabled = true;
    muteButton.disabled = true;
    seekBar.disabled = true;
    mediaName.textContent = "NO VIDEO LOADED";
    canvas.style.visibility = "hidden";
    stage.classList.remove("has-media");
    viewerCard.classList.remove("image-mode");
    emptyState.hidden = false;
  }

  if (wasCurrentScene && scenes.length) {
    const nextScene = scenes[Math.min(sceneIndex, scenes.length - 1)];
    openScene(nextScene);
  } else if (wasCurrentScene) {
    clearError();
    renderSceneLibrary();
  } else {
    renderSceneLibrary();
    renderHotspots();
  }
  saveProject();
}

function updateHotspotEditButton() {
  const isEditing = view.editHotspots;
  const label = isEditing ? "Lock hotspots" : "Edit hotspots";
  hotspotEditButton.setAttribute("aria-pressed", String(isEditing));
  hotspotEditButton.setAttribute("aria-label", label);
  hotspotEditButton.title = label;
  hotspotEditLabel.textContent = label;
}

function updateFlatViewButton() {
  const isEditingHotspots = !hotspotEditor.hidden ||
    !mediaHotspotEditor.hidden ||
    view.placingHotspot ||
    view.placingMediaHotspot ||
    view.editHotspots;
  flatViewButton.hidden = !view.currentScene || !isEditingHotspots;
  if (flatViewButton.hidden) {
    setFlatHotspotView(false);
  }
}

function setFlatHotspotView(isFlat) {
  view.flatHotspotView = isFlat;
  stage.classList.toggle("is-flat-view", isFlat);
  const label = isFlat ? "Switch to 360° view" : "Switch to 2D view";
  flatViewButton.setAttribute("aria-pressed", String(isFlat));
  flatViewButton.setAttribute("aria-label", label);
  flatViewButton.title = label;
  flatViewButton.textContent = isFlat ? "360° view" : "2D view";
  updateHotspotPositions();
}

function renderSceneLibrary() {
  sceneLibrary.hidden = scenes.length === 0;
  sceneCount.textContent = scenes.length ? `(${scenes.length})` : "";
  sceneList.replaceChildren();
  exportButton.disabled = scenes.length === 0;
  const hasMediaHotspots = Boolean(view.currentScene?.hotspots.some(
    (hotspot) => hotspot.points?.length === 4,
  ));
  if (!hasMediaHotspots) {
    view.editHotspots = false;
  }
  hotspotEditButton.hidden = !hasMediaHotspots ||
    document.body.classList.contains("standalone-tour");
  updateHotspotEditButton();
  updateFlatViewButton();

  for (const scene of scenes) {
    const card = document.createElement("div");
    card.className = "scene-card";
    card.setAttribute("role", "listitem");
    card.setAttribute(
      "aria-current",
      scene === view.currentScene ? "true" : "false",
    );
    card.setAttribute("aria-label", `Scene ${scene.name}`);

    const openButton = document.createElement("button");
    openButton.className = "scene-card-open";
    openButton.type = "button";
    openButton.setAttribute("aria-label", `Open scene ${scene.name}`);

    let thumbnail;
    if (scene.type === "video") {
      thumbnail = document.createElement("span");
      thumbnail.className = "scene-card-video";
      thumbnail.textContent = "▶ VIDEO";
      thumbnail.setAttribute("aria-hidden", "true");
    } else {
      thumbnail = document.createElement("img");
      thumbnail.src = scene.image.src;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
    }

    const details = document.createElement("span");
    details.className = "scene-card-details";
    const name = document.createElement("span");
    name.className = "scene-card-name";
    name.textContent = scene.name;
    const hotspotCount = document.createElement("span");
    hotspotCount.className = "scene-card-hotspots";
    hotspotCount.textContent = `${scene.hotspots.length} ${
      scene.hotspots.length === 1 ? "hotspot" : "hotspots"
    }`;
    details.append(name, hotspotCount);
    openButton.append(thumbnail, details);
    openButton.addEventListener("click", () => {
      sceneHistory.length = 0;
      openScene(scene);
      updateReturnSceneButton();
    });

    const deleteButton = document.createElement("button");
    deleteButton.className = "scene-card-delete";
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", `Delete ${scene.name} from tour`);
    deleteButton.title = "Delete from tour";
    deleteButton.textContent = "×";
    deleteButton.addEventListener("click", () => deleteScene(scene));

    card.append(openButton, deleteButton);
    sceneList.append(card);
  }

  const previousTarget = hotspotTarget.value;
  hotspotTarget.replaceChildren();
  const targets = scenes.filter((scene) => scene !== view.currentScene);
  for (const scene of targets) {
    const option = document.createElement("option");
    option.value = String(scene.id);
    option.textContent = `${scene.type === "video" ? "Video: " : ""}${scene.name}`;
    hotspotTarget.append(option);
  }
  if (targets.some((scene) => String(scene.id) === previousTarget)) {
    hotspotTarget.value = previousTarget;
  }

  const previousMediaTarget = mediaHotspotTarget.value;
  mediaHotspotTarget.replaceChildren();
  for (const scene of scenes) {
    const option = document.createElement("option");
    option.value = String(scene.id);
    option.textContent = `${scene.type === "video" ? "Video: " : "Photo: "}${scene.name}`;
    mediaHotspotTarget.append(option);
  }
  if (scenes.some((scene) => String(scene.id) === previousMediaTarget)) {
    mediaHotspotTarget.value = previousMediaTarget;
  }

  addHotspotButton.hidden = !view.currentScene;
  addMediaHotspotButton.hidden = !view.currentScene;
  updateReturnSceneButton();
  if (addHotspotButton.hidden) {
    hotspotEditor.hidden = true;
    mediaHotspotEditor.hidden = true;
  }
}

function renderHotspots() {
  hotspotLayer.replaceChildren();
  if (!view.currentScene) {
    return;
  }

  for (const [hotspotIndex, hotspot] of view.currentScene.hotspots.entries()) {
    const frameDetails = Number.isFinite(hotspot.frame?.currentTime)
      ? `${formatTime(hotspot.frame.currentTime)} · ${
        hotspot.frame.playing ? "Playing" : "Paused"
      }`
      : "";
    if (hotspot.points?.length === 4) {
      if (view.editHotspots && !document.body.classList.contains("standalone-tour")) {
        hotspot.points.forEach((point, cornerIndex) => {
          const handle = document.createElement("button");
          handle.className = "media-hotspot-corner";
          handle.type = "button";
          handle.dataset.hotspotIndex = String(hotspotIndex);
          handle.dataset.cornerIndex = String(cornerIndex);
          handle.textContent = String(cornerIndex + 1);
          handle.setAttribute("aria-label", `Move media panel corner ${cornerIndex + 1}`);
          handle.title = `Drag corner ${cornerIndex + 1}`;
          handle.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            view.draggingMediaHotspotCorner = {
              hotspot,
              cornerIndex,
              pointerId: event.pointerId,
            };
            stage.setPointerCapture(event.pointerId);
          });
          hotspotLayer.append(handle);
        });
      }
      if (hotspot.behavior === "link") {
        const targetScene = scenes.find((scene) => scene.id === hotspot.targetId);
        if (targetScene) {
          const button = document.createElement("button");
          button.className = "media-link-hotspot";
          button.type = "button";
          button.hidden = true;
          button.dataset.points = JSON.stringify(hotspot.points);
          button.setAttribute(
            "aria-label",
            `Open scene ${targetScene.name}${frameDetails ? `, captured at ${frameDetails}` : ""}`,
          );
          button.title = `Open scene ${targetScene.name}${frameDetails ? ` · ${frameDetails}` : ""}`;
          button.addEventListener("click", () => navigateToScene(
            targetScene,
            targetScene.type === "video",
          ));
          hotspotLayer.append(button);
        }
      }
      continue;
    }

    const targetScene = scenes.find((scene) => scene.id === hotspot.targetId);
    if (!targetScene) {
      continue;
    }

    const button = document.createElement("button");
    button.className = "hotspot";
    button.type = "button";
    button.dataset.yaw = String(hotspot.yaw);
    button.dataset.pitch = String(hotspot.pitch);
    button.setAttribute(
      "aria-label",
      `Navigate to ${targetScene.name}${frameDetails ? `, captured at ${frameDetails}` : ""}`,
    );
    button.title = `Go to ${targetScene.name}${frameDetails ? ` · ${frameDetails}` : ""}`;

    const marker = document.createElement("span");
    marker.className = "hotspot-marker";
    marker.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "hotspot-label";
    const nameLabel = document.createElement("span");
    nameLabel.className = "hotspot-name";
    nameLabel.textContent = targetScene.name;
    if (hotspot.frame?.preview) {
      const preview = document.createElement("img");
      preview.className = "hotspot-preview";
      preview.src = hotspot.frame.preview;
      preview.alt = "";
      preview.setAttribute("aria-hidden", "true");
      label.append(preview);
    }
    label.append(nameLabel);
    if (frameDetails) {
      const frameLabel = document.createElement("span");
      frameLabel.className = "hotspot-frame";
      frameLabel.textContent = frameDetails;
      label.append(frameLabel);
    }
    button.append(marker, label);
    button.addEventListener("click", () => navigateToScene(targetScene, true));
    hotspotLayer.append(button);
  }
  updateHotspotPositions();
}

function projectDirection(yaw, pitch, width, height) {
  if (view.flatHotspotView) {
    return {
      x: (yaw / (2 * Math.PI) + 0.5) * width,
      y: (0.5 - pitch / Math.PI) * height,
      cameraZ: 1,
      visible: true,
    };
  }

  const aspect = width / height;
  const halfFovTangent = Math.tan(view.fieldOfView / 2);
  const worldX = Math.sin(yaw) * Math.cos(pitch);
  const worldY = Math.sin(pitch);
  const worldZ = Math.cos(yaw) * Math.cos(pitch);
  const cosYaw = Math.cos(view.yaw);
  const sinYaw = Math.sin(view.yaw);
  const cosPitch = Math.cos(view.pitch);
  const sinPitch = Math.sin(view.pitch);
  const cameraX = worldX * cosYaw - worldZ * sinYaw;
  const cameraY = -worldX * sinYaw * sinPitch + worldY * cosPitch -
    worldZ * cosYaw * sinPitch;
  const cameraZ = worldX * sinYaw * cosPitch + worldY * sinPitch +
    worldZ * cosYaw * cosPitch;

  if (cameraZ <= 0) {
    return { x: 0, y: 0, cameraZ };
  }

  const screenX = cameraX / (cameraZ * halfFovTangent * aspect);
  const screenY = cameraY / (cameraZ * halfFovTangent);
  return {
    x: (screenX + 1) * width / 2,
    y: (1 - screenY) * height / 2,
    cameraZ,
    visible: Math.abs(screenX) <= 1 && Math.abs(screenY) <= 1,
  };
}

function projectPanoramaOffset(yaw, pitch, tangent, angularOffset, width, height) {
  const cosPitch = Math.cos(pitch);
  const direction = {
    x: Math.sin(yaw) * cosPitch + tangent.x * angularOffset,
    y: Math.sin(pitch) + tangent.y * angularOffset,
    z: Math.cos(yaw) * cosPitch + tangent.z * angularOffset,
  };
  const length = Math.hypot(direction.x, direction.y, direction.z);
  const offsetYaw = Math.atan2(direction.x / length, direction.z / length);
  const offsetPitch = Math.asin(Math.max(-1, Math.min(1, direction.y / length)));
  return projectDirection(offsetYaw, offsetPitch, width, height);
}

function updateHotspotPositions() {
  if (!view.currentScene) {
    return;
  }

  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) {
    return;
  }

  for (const button of hotspotLayer.children) {
    if (button.classList.contains("media-hotspot-corner")) {
      const hotspotIndex = Number(button.dataset.hotspotIndex);
      const cornerIndex = Number(button.dataset.cornerIndex);
      const hotspot = view.currentScene.hotspots[hotspotIndex];
      const direction = hotspot?.points?.[cornerIndex];
      if (!direction) {
        button.hidden = true;
        continue;
      }
      const point = projectDirection(direction.yaw, direction.pitch, width, height);
      button.hidden = !point.visible;
      button.style.left = `${point.x}px`;
      button.style.top = `${point.y}px`;
      continue;
    }

    if (button.classList.contains("media-link-hotspot")) {
      const points = JSON.parse(button.dataset.points).map((point) =>
        projectDirection(point.yaw, point.pitch, width, height));
      if (points.some((point) => point.cameraZ <= 0)) {
        button.hidden = true;
        continue;
      }
      const left = Math.min(...points.map((point) => point.x));
      const top = Math.min(...points.map((point) => point.y));
      const buttonWidth = Math.max(...points.map((point) => point.x)) - left;
      const buttonHeight = Math.max(...points.map((point) => point.y)) - top;
      if (!buttonWidth || !buttonHeight) {
        button.hidden = true;
        continue;
      }
      button.hidden = false;
      button.style.left = `${left}px`;
      button.style.top = `${top}px`;
      button.style.width = `${buttonWidth}px`;
      button.style.height = `${buttonHeight}px`;
      button.style.clipPath = `polygon(${points.map((point) =>
        `${(point.x - left) / buttonWidth * 100}% ${(point.y - top) / buttonHeight * 100}%`
      ).join(", ")})`;
      continue;
    }

    const yaw = Number(button.dataset.yaw);
    const pitch = Number(button.dataset.pitch);
    const point = projectDirection(yaw, pitch, width, height);
    button.hidden = !point.visible;
    button.style.left = `${point.x}px`;
    button.style.top = `${point.y}px`;

    if (view.flatHotspotView) {
      button.style.transform = "translate(-50%, -50%)";
      continue;
    }

    const angularPixelSize = 2 * Math.tan(view.fieldOfView / 2) / height;
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const sinPitch = Math.sin(pitch);
    const cosPitch = Math.cos(pitch);
    const rightPoint = projectPanoramaOffset(yaw, pitch, {
      x: cosYaw,
      y: 0,
      z: -sinYaw,
    }, angularPixelSize, width, height);
    const downPoint = projectPanoramaOffset(yaw, pitch, {
      x: -sinYaw * sinPitch,
      y: cosPitch,
      z: -cosYaw * sinPitch,
    }, -angularPixelSize, width, height);
    const a = rightPoint.x - point.x;
    const b = rightPoint.y - point.y;
    const c = downPoint.x - point.x;
    const d = downPoint.y - point.y;
    button.style.transform = `translate(-50%, -50%) matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`;
  }
}

function getMediaPanelSource(scene, playWithinPanel) {
  if (scene.type === "image") {
    return scene.image;
  }

  let panelVideo = mediaPanelVideos.get(scene.id);
  if (!panelVideo) {
    panelVideo = document.createElement("video");
    panelVideo.muted = true;
    panelVideo.loop = true;
    panelVideo.playsInline = true;
    panelVideo.preload = "auto";
    if (scene.isRemote) {
      panelVideo.crossOrigin = "anonymous";
    }
    panelVideo.src = scene.objectUrl || scene.source;
    panelVideo.addEventListener("error", () => {
      console.error(
        `Media hotspot video "${scene.name}" could not be loaded.`,
        panelVideo.error,
      );
      if (view.currentScene?.hotspots.some((hotspot) =>
        hotspot.points && hotspot.targetId === scene.id
      )) {
        showError(`The media panel video "${scene.name}" could not be loaded.`);
      }
    });
    mediaPanelVideos.set(scene.id, panelVideo);
    panelVideo.load();
  }

  if (playWithinPanel && panelVideo.paused && !mediaPanelPlayAttempts.has(scene.id)) {
    mediaPanelPlayAttempts.add(scene.id);
    panelVideo.play().catch((error) => {
      console.error(
        `Media hotspot video "${scene.name}" could not start.`,
        error,
      );
      if (view.currentScene?.hotspots.some((hotspot) =>
        hotspot.points && hotspot.targetId === scene.id
      )) {
        showError(`The media panel video "${scene.name}" could not start.`);
      }
    });
  }
  return panelVideo;
}

function drawTexturedTriangle(context, source, sourceWidth, sourceHeight, sourcePoints, targetPoints) {
  const [sourceA, sourceB, sourceC] = sourcePoints;
  const [targetA, targetB, targetC] = targetPoints;
  const deltaX1 = sourceB.x - sourceA.x;
  const deltaY1 = sourceB.y - sourceA.y;
  const deltaX2 = sourceC.x - sourceA.x;
  const deltaY2 = sourceC.y - sourceA.y;
  const determinant = deltaX1 * deltaY2 - deltaX2 * deltaY1;
  if (Math.abs(determinant) < 0.001) {
    return;
  }

  const a = ((targetB.x - targetA.x) * deltaY2 -
    (targetC.x - targetA.x) * deltaY1) / determinant;
  const c = (deltaX1 * (targetC.x - targetA.x) -
    deltaX2 * (targetB.x - targetA.x)) / determinant;
  const b = ((targetB.y - targetA.y) * deltaY2 -
    (targetC.y - targetA.y) * deltaY1) / determinant;
  const d = (deltaX1 * (targetC.y - targetA.y) -
    deltaX2 * (targetB.y - targetA.y)) / determinant;
  const e = targetA.x - a * sourceA.x - c * sourceA.y;
  const f = targetA.y - b * sourceA.x - d * sourceA.y;

  context.save();
  context.beginPath();
  context.moveTo(targetA.x, targetA.y);
  context.lineTo(targetB.x, targetB.y);
  context.lineTo(targetC.x, targetC.y);
  context.closePath();
  context.clip();
  context.transform(a, b, c, d, e, f);
  context.drawImage(source, 0, 0, sourceWidth, sourceHeight);
  context.restore();
}

function drawMediaHotspots(pixelRatio) {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height || !mediaHotspotContext) {
    return;
  }

  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
  const pixelHeight = Math.max(1, Math.round(height * pixelRatio));
  if (mediaHotspotCanvas.width !== pixelWidth || mediaHotspotCanvas.height !== pixelHeight) {
    mediaHotspotCanvas.width = pixelWidth;
    mediaHotspotCanvas.height = pixelHeight;
  }

  const context = mediaHotspotContext;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const activePanelIds = new Set();
  for (const hotspot of view.currentScene?.hotspots || []) {
    if (hotspot.points?.length !== 4) {
      continue;
    }
    const targetScene = scenes.find((scene) => scene.id === hotspot.targetId);
    if (!targetScene) {
      continue;
    }
    const playWithinPanel = hotspot.behavior !== "link";
    if (playWithinPanel) {
      activePanelIds.add(targetScene.id);
    }

    const points = hotspot.points.map((point) =>
      projectDirection(point.yaw, point.pitch, width, height));
    if (points.some((point) => point.cameraZ <= 0)) {
      continue;
    }

    const target = getMediaPanelSource(targetScene, playWithinPanel);
    const sourceWidth = targetScene.type === "image" ? target.naturalWidth : target.videoWidth;
    const sourceHeight = targetScene.type === "image" ? target.naturalHeight : target.videoHeight;
    if (!sourceWidth || !sourceHeight) {
      continue;
    }

    try {
      const sourceCorners = [
        { x: 0, y: 0 },
        { x: sourceWidth, y: 0 },
        { x: sourceWidth, y: sourceHeight },
        { x: 0, y: sourceHeight },
      ];
      drawTexturedTriangle(
        context,
        target,
        sourceWidth,
        sourceHeight,
        [sourceCorners[0], sourceCorners[1], sourceCorners[2]],
        [points[0], points[1], points[2]],
      );
      drawTexturedTriangle(
        context,
        target,
        sourceWidth,
        sourceHeight,
        [sourceCorners[0], sourceCorners[2], sourceCorners[3]],
        [points[0], points[2], points[3]],
      );
      context.beginPath();
      points.forEach((point, index) => {
        if (index === 0) {
          context.moveTo(point.x, point.y);
        } else {
          context.lineTo(point.x, point.y);
        }
      });
      context.closePath();
      context.strokeStyle = "rgba(211, 243, 107, .8)";
      context.lineWidth = 1.5;
      context.stroke();
      if (hotspot.behavior === "link") {
        const centerX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
        const centerY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
        const label = "Open scene";
        context.save();
        context.beginPath();
        points.forEach((point, index) => {
          if (index === 0) {
            context.moveTo(point.x, point.y);
          } else {
            context.lineTo(point.x, point.y);
          }
        });
        context.closePath();
        context.clip();
        context.font = "11px sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        const labelWidth = context.measureText(label).width + 14;
        context.fillStyle = "rgba(10, 12, 10, .78)";
        context.fillRect(centerX - labelWidth / 2, centerY - 12, labelWidth, 24);
        context.fillStyle = "#f0f3e9";
        context.fillText(label, centerX, centerY);
        context.restore();
      }
    } catch (error) {
      if (!mediaPanelErrors.has(targetScene.id)) {
        mediaPanelErrors.add(targetScene.id);
        console.error(`Media hotspot "${targetScene.name}" could not be drawn.`, error);
        showError(
          `The media panel "${targetScene.name}" cannot be displayed. Check that the media allows cross-origin access.`,
        );
      }
    }
  }

  for (const [sceneId, panelVideo] of mediaPanelVideos) {
    if (!activePanelIds.has(sceneId)) {
      if (!panelVideo.paused) {
        panelVideo.pause();
      }
      mediaPanelPlayAttempts.delete(sceneId);
    }
  }

  if (view.placingMediaHotspot && view.mediaHotspotPoints.length) {
    const points = view.mediaHotspotPoints.map((point) =>
      projectDirection(point.yaw, point.pitch, width, height));
    context.beginPath();
    points.forEach((point, index) => {
      if (index === 0) {
        context.moveTo(point.x, point.y);
      } else {
        context.lineTo(point.x, point.y);
      }
    });
    if (points.length > 1) {
      context.strokeStyle = "rgba(211, 243, 107, .95)";
      context.lineWidth = 2;
      context.setLineDash([6, 4]);
      context.stroke();
      context.setLineDash([]);
    }
    points.forEach((point, index) => {
      context.beginPath();
      context.arc(point.x, point.y, 5, 0, Math.PI * 2);
      context.fillStyle = "#d3f36b";
      context.fill();
      context.fillStyle = "#171b13";
      context.font = "10px sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(String(index + 1), point.x, point.y);
    });
  }
}

function compileShader(type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("Unable to create a WebGL shader.");
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const detail = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Unable to compile the 360° viewer shader: ${detail || "unknown shader error"}`);
  }
  return shader;
}

function createViewer() {
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const texture = gl.createTexture();
  if (!program || !buffer || !texture) {
    throw new Error("Your browser could not allocate the graphics resources for the 360° viewer.");
  }

  const vertexShader = compileShader(gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = compileShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const detail = gl.getProgramInfoLog(program);
    throw new Error(`Unable to initialize the 360° viewer: ${detail || "unknown program error"}`);
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const positionLocation = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 255]),
  );

  gl.uniform1i(gl.getUniformLocation(program, "videoTexture"), 0);

  return {
    program,
    texture,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    viewport: gl.getUniformLocation(program, "viewport"),
    yaw: gl.getUniformLocation(program, "yaw"),
    pitch: gl.getUniformLocation(program, "pitch"),
    halfFovTangent: gl.getUniformLocation(program, "halfFovTangent"),
  };
}

let viewer;

function getTextureSource(source) {
  const sourceWidth = source === video ? video.videoWidth : source.naturalWidth;
  const sourceHeight = source === video ? video.videoHeight : source.naturalHeight;
  const largestDimension = Math.max(sourceWidth, sourceHeight);
  if (largestDimension <= viewer.maxTextureSize) {
    return source;
  }

  if (!view.textureCanvas) {
    view.textureCanvas = document.createElement("canvas");
    view.textureContext = view.textureCanvas.getContext("2d");
    if (!view.textureContext) {
      throw new Error("Unable to create a canvas for resizing high-resolution media.");
    }
  }

  const scale = viewer.maxTextureSize / largestDimension;
  const width = Math.max(1, Math.floor(sourceWidth * scale));
  const height = Math.max(1, Math.floor(sourceHeight * scale));
  if (view.textureCanvas.width !== width || view.textureCanvas.height !== height) {
    view.textureCanvas.width = width;
    view.textureCanvas.height = height;
  }
  view.textureContext.drawImage(
    source,
    0,
    0,
    width,
    height,
  );
  return view.textureCanvas;
}

function getTextureWidth(source) {
  return source === video ? video.videoWidth : source.naturalWidth || source.width;
}

function getTextureHeight(source) {
  return source === video ? video.videoHeight : source.naturalHeight || source.height;
}

function isPowerOfTwo(value) {
  return value > 0 && (value & (value - 1)) === 0;
}

function drawFrame() {
  if (!gl || !viewer) {
    return;
  }

  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
  const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (flatCanvas.width !== width || flatCanvas.height !== height) {
    flatCanvas.width = width;
    flatCanvas.height = height;
  }

  gl.viewport(0, 0, width, height);
  gl.useProgram(viewer.program);
  gl.uniform2f(viewer.viewport, width, height);
  gl.uniform1f(viewer.yaw, view.yaw);
  gl.uniform1f(viewer.pitch, view.pitch);
  gl.uniform1f(viewer.halfFovTangent, Math.tan(view.fieldOfView / 2));

  const textureSource = view.currentImage || video;
  const textureReady = view.currentImage
    ? view.currentImage.complete && view.currentImage.naturalWidth > 0
    : video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (textureReady) {
    flatContext.drawImage(textureSource, 0, 0, width, height);
  } else {
    flatContext.clearRect(0, 0, width, height);
  }
  const textureChanged = textureSource !== view.lastTextureSource ||
    (!view.currentImage && video.currentTime !== view.lastTextureTime);
  if (textureReady && textureChanged && !view.textureUploadFailed) {
    try {
      gl.bindTexture(gl.TEXTURE_2D, viewer.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      const uploadSource = getTextureSource(textureSource);
      const wrapMode = isPowerOfTwo(getTextureWidth(uploadSource)) &&
          isPowerOfTwo(getTextureHeight(uploadSource))
        ? gl.REPEAT
        : gl.CLAMP_TO_EDGE;
      if (view.textureWrapMode !== wrapMode) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
        view.textureWrapMode = wrapMode;
      }
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        uploadSource,
      );
      if (!view.textureUploadValidated) {
        const uploadError = gl.getError();
        if (uploadError !== gl.NO_ERROR) {
          throw new Error(`WebGL texture upload failed (${uploadError}).`);
        }
        view.textureUploadValidated = true;
      }
      view.lastTextureSource = textureSource;
      view.lastTextureTime = video.currentTime;
    } catch (error) {
      view.textureUploadFailed = true;
      console.error("Could not upload the 360° media texture.", error);
      showError(view.currentImage
        ? "This image could not be displayed by the 360° viewer. Try a smaller, browser-supported photo."
        : "This video host may not allow cross-origin playback. Try a local file or a link from a server that allows cross-origin video.");
    }
  }

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  completeViewerFrameCaptures();
  drawMediaHotspots(pixelRatio);
  updateHotspotPositions();
  window.requestAnimationFrame(drawFrame);
}

function setSource(source, name, isRemote) {
  let objectUrl = null;
  const localFile = !isRemote && source instanceof File ? source : null;
  if (localFile) {
    objectUrl = URL.createObjectURL(localFile);
    source = objectUrl;
  }

  const scene = {
    id: nextSceneId++,
    name,
    type: "video",
    source,
    isRemote,
    objectUrl,
    file: localFile,
    hotspots: [],
  };
  scenes.push(scene);
  sceneHistory.length = 0;
  stage.classList.remove("is-dragging");
  stage.classList.remove("has-media");
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = true;
  view.dragging = false;
  renderSceneLibrary();
  showVideoScene(scene);
}

function loadFile(file) {
  if (!file) {
    return;
  }
  if (file.type.startsWith("image/")) {
    void addPhotoFiles([file]);
    return;
  }
  setSource(file, file.name, false);
}

async function addPhotoFiles(files) {
  const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
  if (!imageFiles.length) {
    showError("Choose image files to add 360° photo scenes.");
    return;
  }

  const loadedScenes = await Promise.all(imageFiles.map((file) =>
    new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        resolve({
          id: nextSceneId++,
          name: file.name,
          type: "image",
          image,
          objectUrl,
          file,
          hotspots: [],
        });
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      image.src = objectUrl;
    })
  ));
  const validScenes = loadedScenes.filter((scene) => scene !== null);
  if (!validScenes.length) {
    showError("The selected photos could not be opened. Choose browser-supported image files.");
    return;
  }

  const isFirstBatch = scenes.length === 0;
  scenes.push(...validScenes);
  renderSceneLibrary();
  if (isFirstBatch && !video.currentSrc) {
    showPhotoScene(validScenes[0]);
  }
  saveProject();
  if (validScenes.length !== imageFiles.length) {
    showError("Some photos could not be opened. The supported scenes have been added.");
  }
}

function loadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    showError("Enter a complete video URL, including https://.");
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    showError("Video links must use http:// or https://.");
    return;
  }

  const name = url.pathname.split("/").pop() || url.hostname;
  setSource(url.href, name, true);
}

const crc32Table = new Uint32Array(256);
for (let index = 0; index < crc32Table.length; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  crc32Table[index] = value >>> 0;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crc >>> 8) ^ crc32Table[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createStoredZip(entries) {
  if (entries.length > 0xffff) {
    throw new Error("The exported tour contains too many files for the ZIP format.");
  }
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = entry.data;
    if (name.length > 0xffff || data.length > 0xffffffff || localOffset > 0xffffffff) {
      throw new Error("The exported tour exceeds the ZIP format size limits.");
    }
    const checksum = crc32(data);
    const localHeader = new Uint8Array(30 + name.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localHeader.set(name, 30);
    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(name, 46);
    centralParts.push(centralHeader);
    localOffset += localHeader.length + data.length;
    if (localOffset > 0xffffffff) {
      throw new Error("The exported tour exceeds the ZIP format size limits.");
    }
  }

  const centralDirectory = new Uint8Array(
    centralParts.reduce((size, part) => size + part.length, 0),
  );
  if (centralDirectory.length > 0xffffffff ||
    localOffset + centralDirectory.length > 0xffffffff) {
    throw new Error("The exported tour exceeds the ZIP format size limits.");
  }
  let centralOffset = 0;
  for (const part of centralParts) {
    centralDirectory.set(part, centralOffset);
    centralOffset += part.length;
  }

  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralDirectory.length, true);
  endView.setUint32(16, localOffset, true);

  return new Blob([...localParts, centralDirectory, endRecord], {
    type: "application/zip",
  });
}

async function exportStandaloneTour() {
  if (!scenes.length) {
    showError("Add at least one 360° scene before exporting.");
    return;
  }

  const originalLabel = exportButton.textContent;
  exportButton.disabled = true;
  exportButton.textContent = "Preparing…";
  clearError();

  try {
    const exportedScenes = [];
    const archiveEntries = [];
    for (const scene of scenes) {
      try {
        const source = scene.objectUrl || scene.source;
        const response = await fetch(source);
        if (!response.ok) {
          throw new Error(`Media request failed (${response.status}).`);
        }
        const blob = await response.blob();
        const safeName = scene.name
          .replace(/\\/g, "/")
          .split("/")
          .pop()
          .replace(/[^\w.-]+/g, "-")
          .replace(/^-+|-+$/g, "") || `scene-${scene.id}`;
        const mediaPath = `media/${scene.id}-${safeName}`;
        archiveEntries.push({
          name: mediaPath,
          data: new Uint8Array(await blob.arrayBuffer()),
        });
        exportedScenes.push({
          id: scene.id,
          name: scene.name,
          type: scene.type,
          mimeType: blob.type || (scene.type === "image" ? "image/jpeg" : "video/mp4"),
          mediaPath,
          hotspots: scene.hotspots,
          frame: scene.frame || (scene === view.currentScene ? getCurrentFrame(scene) : null),
        });
      } catch (error) {
        throw new Error(
          `Could not include "${scene.name}". Remote media must allow cross-origin access; try adding it from a local file instead. ${error instanceof Error ? error.message : ""}`,
        );
      }
    }

    const stylesheetLink = document.querySelector('link[rel="stylesheet"]');
    const appScript = document.querySelector('script[src*="app.js"]');
    if (!stylesheetLink || !appScript) {
      throw new Error("The viewer files could not be found for export.");
    }

    const [stylesheetResponse, appResponse] = await Promise.all([
      fetch(stylesheetLink.href),
      fetch(appScript.src),
    ]);
    if (!stylesheetResponse.ok || !appResponse.ok) {
      throw new Error("The viewer files could not be loaded for export.");
    }
    const [stylesheet, appSource] = await Promise.all([
      stylesheetResponse.text(),
      appResponse.text(),
    ]);

    const standaloneDocument = document.documentElement.cloneNode(true);
    standaloneDocument.body.classList.add("standalone-tour");
    standaloneDocument.querySelector('link[rel="stylesheet"]').remove();
    const embeddedStylesheet = document.createElement("style");
    embeddedStylesheet.textContent = stylesheet;
    embeddedStylesheet.textContent += `
      .standalone-tour .source-row,
      .standalone-tour .url-row,
      .standalone-tour #photo-input,
      .standalone-tour .scene-library-head .source-actions,
      .standalone-tour #add-hotspot,
      .standalone-tour #add-media-hotspot,
      .standalone-tour #hotspot-editor,
      .standalone-tour #media-hotspot-editor,
      .standalone-tour .scene-card-delete,
      .standalone-tour #scene-help { display: none !important; }
    `;
    standaloneDocument.head.append(embeddedStylesheet);

    for (const script of standaloneDocument.querySelectorAll("script[src]")) {
      script.remove();
    }
    const exportedVideo = standaloneDocument.querySelector("#source-video");
    exportedVideo.removeAttribute("src");
    exportedVideo.removeAttribute("crossorigin");

    const payload = {
      activeSceneId: view.currentScene?.id ?? scenes[0].id,
      activeFrame: getCurrentFrame(view.currentScene),
      scenes: exportedScenes,
    };
    const dataScript = document.createElement("script");
    dataScript.id = "standalone-data";
    dataScript.type = "application/json";
    dataScript.textContent = JSON.stringify(payload).replace(/</g, "\\u003c");
    standaloneDocument.body.append(dataScript);

    const standaloneScript = document.createElement("script");
    standaloneScript.textContent = appSource.replace(/<\/script/gi, "<\\/script");
    standaloneDocument.body.append(standaloneScript);

    const baseName = (view.currentScene?.name || "orbit-tour")
      .replace(/\.[^.]+$/, "")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "orbit-tour";
    const html = new Blob(
      [`<!doctype html>\n${standaloneDocument.outerHTML}`],
      { type: "text/html;charset=utf-8" },
    );
    archiveEntries.unshift({
      name: `${baseName}-tour.html`,
      data: new Uint8Array(await html.arrayBuffer()),
    });
    const file = createStoredZip(archiveEntries);
    const downloadUrl = URL.createObjectURL(file);
    const downloadLink = document.createElement("a");
    downloadLink.href = downloadUrl;
    downloadLink.download = `${baseName}-tour.zip`;
    downloadLink.style.display = "none";
    document.body.append(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
  } catch (error) {
    console.error("The standalone tour could not be exported.", error);
    showError(error instanceof Error
      ? `Export failed. ${error.message}`
      : "Export failed. Check that all media can be accessed and try again.");
  } finally {
    exportButton.textContent = originalLabel;
    exportButton.disabled = scenes.length === 0;
  }
}

async function loadStandaloneTour() {
  const dataScript = document.querySelector("#standalone-data");
  if (!dataScript) {
    return;
  }

  try {
    const payload = JSON.parse(dataScript.textContent);
    if (!Array.isArray(payload.scenes) || payload.scenes.length === 0) {
      throw new Error("The tour does not contain any scenes.");
    }

    for (const exportedScene of payload.scenes) {
      const objectUrl = exportedScene.data
        ? URL.createObjectURL(new Blob([
          Uint8Array.from(atob(exportedScene.data), (character) =>
            character.charCodeAt(0)),
        ], { type: exportedScene.mimeType }))
        : null;
      const source = objectUrl || exportedScene.mediaPath;
      if (!source) {
        throw new Error(`"${exportedScene.name}" has no media file.`);
      }
      const scene = {
        id: exportedScene.id,
        name: exportedScene.name,
        type: exportedScene.type,
        source,
        isRemote: false,
        objectUrl,
        hotspots: exportedScene.hotspots,
        frame: exportedScene.frame || null,
      };

      if (scene.type === "image") {
        scene.image = new Image();
        try {
          await new Promise((resolve, reject) => {
            scene.image.onload = resolve;
            scene.image.onerror = () => reject(new Error(`Could not load "${scene.name}".`));
            scene.image.src = source;
          });
        } catch (error) {
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
          }
          throw error;
        }
      } else if (scene.type !== "video") {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
        throw new Error(`"${scene.name}" has an unsupported scene type.`);
      }

      scenes.push(scene);
    }

    nextSceneId = scenes.reduce((maximum, scene) => Math.max(maximum, scene.id), 0) + 1;
    dataScript.remove();
    renderSceneLibrary();
    const activeScene = scenes.find((scene) => scene.id === payload.activeSceneId) || scenes[0];
    const activeFrame = payload.activeFrame || activeScene.frame;
    openScene(
      activeScene,
      false,
      activeFrame?.currentTime ?? null,
      activeFrame,
    );
  } catch (error) {
    console.error("The standalone tour could not be loaded.", error);
    showError("This standalone tour could not be loaded. The file may be incomplete or damaged.");
  }
}

async function loadPersistedProject() {
  try {
    const database = await openPersistenceDatabase();
    const state = await new Promise((resolve, reject) => {
      const request = database.transaction(PERSISTENCE_STORE_NAME, "readonly")
        .objectStore(PERSISTENCE_STORE_NAME)
        .get(PERSISTENCE_STATE_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("Could not read the saved project."));
    });
    if (!state || !Array.isArray(state.scenes) || state.scenes.length === 0) {
      return;
    }

    for (const savedScene of state.scenes) {
      let source = null;
      let objectUrl = null;
      if (savedScene.isRemote) {
        source = savedScene.source;
      } else if (savedScene.blob instanceof Blob) {
        objectUrl = URL.createObjectURL(savedScene.blob);
        source = objectUrl;
      }
      if (!source) {
        continue;
      }

      const scene = {
        id: savedScene.id,
        name: savedScene.name,
        type: savedScene.type,
        source,
        isRemote: Boolean(savedScene.isRemote),
        objectUrl,
        file: savedScene.blob instanceof Blob ? savedScene.blob : null,
        hotspots: Array.isArray(savedScene.hotspots) ? savedScene.hotspots : [],
        frame: savedScene.frame || null,
      };

      if (scene.type === "image") {
        scene.image = new Image();
        await new Promise((resolve, reject) => {
          scene.image.onload = resolve;
          scene.image.onerror = () => reject(new Error(`Could not restore "${scene.name}".`));
          scene.image.src = source;
        });
      } else if (scene.type !== "video") {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
        continue;
      }
      scenes.push(scene);
    }

    if (!scenes.length) {
      return;
    }
    nextSceneId = Number.isInteger(state.nextSceneId)
      ? state.nextSceneId
      : scenes.reduce((maximum, scene) => Math.max(maximum, scene.id), 0) + 1;
    renderSceneLibrary();
    const activeScene = scenes.find((scene) => scene.id === state.activeSceneId) || scenes[0];
    const activeFrame = activeScene.frame || state.view;
    openScene(
      activeScene,
      false,
      activeFrame?.currentTime ?? (Number.isFinite(state.currentTime) ? state.currentTime : null),
      activeFrame,
    );
  } catch (error) {
    console.error("The saved project could not be restored.", error);
  }
}

function togglePlayback() {
  if (view.currentImage || !video.src) {
    return;
  }
  if (video.paused || video.ended) {
    video.play().catch((error) => {
      console.error("Video playback could not start.", error);
      showError("Playback could not start. Check that the video is supported and try again.");
    });
  } else {
    video.pause();
  }
}

function setSeekPosition(value) {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    return;
  }

  const progress = Number(value) / Number(seekBar.max);
  video.currentTime = progress * duration;
  currentTimeLabel.textContent = formatTime(video.currentTime);
  updateSeekTrack();
}

function updateVideoMetadata() {
  if (view.currentImage) {
    return;
  }

  playButton.disabled = false;
  muteButton.disabled = false;
  seekBar.disabled = !Number.isFinite(video.duration) || video.duration <= 0;
  durationLabel.textContent = formatTime(video.duration);
  loadingMessage.textContent = "Tap play to start the video…";
}

function updateSeekTrack() {
  const progress = Number(seekBar.value) / Number(seekBar.max) * 100;
  seekBar.style.background = `linear-gradient(to right, var(--lime) 0%, var(--lime) ${progress}%, #3b413b ${progress}%, #3b413b 100%)`;
}

function stopHotspotPlacement() {
  view.placingHotspot = false;
  view.placingMediaHotspot = false;
  view.mediaHotspotPoints = [];
  stage.classList.remove("is-placing");
  placeHint.hidden = true;
  placementMessage.textContent = "Click or tap the view to place this hotspot";
  updateFlatViewButton();
}

function screenPointToDirection(clientX, clientY) {
  const bounds = stage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) {
    return null;
  }
  if (view.flatHotspotView) {
    return {
      yaw: ((clientX - bounds.left) / bounds.width - 0.5) * 2 * Math.PI,
      pitch: (0.5 - (clientY - bounds.top) / bounds.height) * Math.PI,
    };
  }

  const screenX = ((clientX - bounds.left) / bounds.width * 2 - 1) *
    (bounds.width / bounds.height);
  const screenY = 1 - (clientY - bounds.top) / bounds.height * 2;
  const halfFovTangent = Math.tan(view.fieldOfView / 2);
  const cameraX = screenX * halfFovTangent;
  const cameraY = screenY * halfFovTangent;
  const cameraZ = 1;
  const cosYaw = Math.cos(view.yaw);
  const sinYaw = Math.sin(view.yaw);
  const cosPitch = Math.cos(view.pitch);
  const sinPitch = Math.sin(view.pitch);
  const worldX = cosYaw * cameraX - sinYaw * sinPitch * cameraY +
    sinYaw * cosPitch * cameraZ;
  const worldY = cosPitch * cameraY + sinPitch * cameraZ;
  const worldZ = -sinYaw * cameraX - cosYaw * sinPitch * cameraY +
    cosYaw * cosPitch * cameraZ;
  const magnitude = Math.hypot(worldX, worldY, worldZ);

  return {
    yaw: Math.atan2(worldX, worldZ),
    pitch: Math.asin(Math.max(-1, Math.min(1, worldY / magnitude))),
  };
}

function isValidMediaHotspot(points) {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const projectedPoints = points.map((point) =>
    projectDirection(point.yaw, point.pitch, width, height));
  if (projectedPoints.some((point) => point.cameraZ <= 0)) {
    return false;
  }

  const crossProducts = projectedPoints.map((point, index) => {
    const next = projectedPoints[(index + 1) % projectedPoints.length];
    const afterNext = projectedPoints[(index + 2) % projectedPoints.length];
    return (next.x - point.x) * (afterNext.y - next.y) -
      (next.y - point.y) * (afterNext.x - next.x);
  });
  const isClockwise = crossProducts.every((cross) => cross > 0);
  const twiceArea = Math.abs(projectedPoints.reduce((area, point, index) => {
    const next = projectedPoints[(index + 1) % projectedPoints.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0));
  return isClockwise && twiceArea >= 200;
}

async function placeHotspotAt(event) {
  const sourceScene = view.currentScene;
  if (!sourceScene) {
    stopHotspotPlacement();
    return;
  }

  const targetScene = scenes.find((scene) => scene.id === Number(hotspotTarget.value));
  if (!targetScene) {
    showError("Choose a destination scene before placing a hotspot.");
    stopHotspotPlacement();
    return;
  }

  const direction = screenPointToDirection(event.clientX, event.clientY);
  if (!direction) {
    stopHotspotPlacement();
    return;
  }

  const frame = getCurrentFrame(sourceScene);
  stopHotspotPlacement();
  if (sourceScene.type === "video") {
    try {
      frame.preview = await captureViewerFrame();
      frame.currentTime = Number.isFinite(view.lastTextureTime) && view.lastTextureTime >= 0
        ? view.lastTextureTime
        : video.currentTime;
      frame.playing = !video.paused && !video.ended;
    } catch (error) {
      console.error("The hotspot 360° frame could not be captured.", error);
      showError("The current 360° view could not be captured for this hotspot.");
      return;
    }
  }
  sourceScene.hotspots.push({
    ...direction,
    targetId: targetScene.id,
    frame,
  });
  clearError();
  renderSceneLibrary();
  renderHotspots();
  saveProject();
}

function placeMediaHotspotPoint(event) {
  if (!view.currentScene) {
    stopHotspotPlacement();
    return;
  }

  const direction = screenPointToDirection(event.clientX, event.clientY);
  if (!direction) {
    stopHotspotPlacement();
    return;
  }
  view.mediaHotspotPoints.push(direction);
  if (view.mediaHotspotPoints.length < 4) {
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
    const nextCorner = corners[view.mediaHotspotPoints.length];
    placementMessage.textContent = `Click ${nextCorner} corner (${view.mediaHotspotPoints.length + 1} of 4)`;
    return;
  }

  if (!isValidMediaHotspot(view.mediaHotspotPoints)) {
    showError(
      "Those points do not form an ordered four-corner panel. Start again from the top-left corner.",
    );
    view.mediaHotspotPoints = [];
    placementMessage.textContent = "Click the top-left corner";
    return;
  }

  const targetScene = scenes.find((scene) => scene.id === Number(mediaHotspotTarget.value));
  if (!targetScene) {
    showError("Choose image or video media for the panel.");
    stopHotspotPlacement();
    return;
  }
  const behavior = mediaHotspotBehavior.value;
  if (behavior === "link" && targetScene === view.currentScene) {
    showError("Choose a different scene for a linked hotspot.");
    view.mediaHotspotPoints = [];
    placementMessage.textContent = "Click the top-left corner";
    return;
  }

  view.currentScene.hotspots.push({
    type: "media",
    behavior,
    points: view.mediaHotspotPoints,
    targetId: targetScene.id,
    frame: getCurrentFrame(view.currentScene),
  });
  clearError();
  stopHotspotPlacement();
  renderSceneLibrary();
  renderHotspots();
  saveProject();
}

document.querySelector("#browse-button").addEventListener("click", () => fileInput.click());
document.querySelector("#empty-browse").addEventListener("click", () => fileInput.click());
document.querySelector("#add-photos").addEventListener("click", () => photoInput.click());
document.querySelector("#empty-add-photos").addEventListener("click", () => photoInput.click());
document.querySelector("#add-more-photos").addEventListener("click", () => photoInput.click());
document.querySelector("#add-more-videos").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  loadFile(fileInput.files?.[0]);
  fileInput.value = "";
});
photoInput.addEventListener("change", () => {
  void addPhotoFiles(photoInput.files || []);
  photoInput.value = "";
});
addHotspotButton.addEventListener("click", () => {
  if (!scenes.some((scene) => scene !== view.currentScene)) {
    showError("Add another 360° scene first, then choose it as the destination.");
    return;
  }
  clearError();
  mediaHotspotEditor.hidden = true;
  hotspotEditor.hidden = false;
  updateFlatViewButton();
  hotspotTarget.focus();
});
addMediaHotspotButton.addEventListener("click", () => {
  clearError();
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = false;
  updateFlatViewButton();
  mediaHotspotTarget.focus();
});
hotspotEditButton.addEventListener("click", () => {
  view.editHotspots = !view.editHotspots;
  updateHotspotEditButton();
  updateFlatViewButton();
  renderHotspots();
});
flatViewButton.addEventListener("click", () => {
  setFlatHotspotView(!view.flatHotspotView);
});
document.querySelector("#place-hotspot").addEventListener("click", () => {
  if (!hotspotTarget.value) {
    showError("Add another 360° scene first, then choose it as the destination.");
    return;
  }
  clearError();
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = true;
  view.placingMediaHotspot = false;
  view.mediaHotspotPoints = [];
  view.placingHotspot = true;
  placementMessage.textContent = "Click or tap the view to place this hotspot";
  stage.classList.add("is-placing");
  placeHint.hidden = false;
  updateFlatViewButton();
  stage.focus();
});
document.querySelector("#place-media-hotspot").addEventListener("click", () => {
  const targetScene = scenes.find((scene) => scene.id === Number(mediaHotspotTarget.value));
  if (!targetScene) {
    showError("Add image or video media to the tour before drawing a panel.");
    return;
  }
  if (mediaHotspotBehavior.value === "link" && targetScene === view.currentScene) {
    showError("Choose a different scene for a linked hotspot.");
    return;
  }
  clearError();
  hotspotEditor.hidden = true;
  mediaHotspotEditor.hidden = true;
  view.placingHotspot = false;
  view.placingMediaHotspot = true;
  view.mediaHotspotPoints = [];
  placementMessage.textContent = "Click the top-left corner";
  placeHint.hidden = false;
  stage.classList.add("is-placing");
  updateFlatViewButton();
  stage.focus();
});
document.querySelector("#cancel-hotspot").addEventListener("click", () => {
  hotspotEditor.hidden = true;
  stopHotspotPlacement();
});
document.querySelector("#cancel-media-hotspot").addEventListener("click", () => {
  mediaHotspotEditor.hidden = true;
  stopHotspotPlacement();
});
document.querySelector("#cancel-placement").addEventListener("click", stopHotspotPlacement);
returnSceneButton.addEventListener("click", returnToPreviousScene);

urlForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (urlInput.value.trim()) {
    loadUrl(urlInput.value.trim());
  } else {
    showError("Paste a direct video URL to load it.");
    urlInput.focus();
  }
});

exportButton.addEventListener("click", () => {
  void exportStandaloneTour();
});
playButton.addEventListener("click", togglePlayback);
video.addEventListener("loadedmetadata", updateVideoMetadata);
video.addEventListener("loadeddata", setLoadedState);
video.addEventListener("durationchange", () => {
  if (!view.currentImage && Number.isFinite(video.duration) && video.duration > 0) {
    durationLabel.textContent = formatTime(video.duration);
    seekBar.disabled = false;
  }
});
video.addEventListener("timeupdate", () => {
  if (!view.seeking && Number.isFinite(video.duration) && video.duration > 0) {
    seekBar.value = String(Math.round(video.currentTime / video.duration * Number(seekBar.max)));
    currentTimeLabel.textContent = formatTime(video.currentTime);
    updateSeekTrack();
    const now = Date.now();
    if (now - lastPlaybackSaveAt >= 2000) {
      lastPlaybackSaveAt = now;
      saveProject();
    }
  }
});
video.addEventListener("play", setPlaybackState);
video.addEventListener("pause", () => {
  setPlaybackState();
  saveProject();
});
video.addEventListener("seeked", saveProject);
video.addEventListener("ended", () => {
  setPlaybackState();
  saveProject();
  if (window.SCORM?.setLessonComplete) {
    window.SCORM.setLessonComplete();
  }
});
video.addEventListener("volumechange", setMuteState);
video.addEventListener("waiting", () => {
  if (video.currentSrc) {
    loadingMessage.textContent = "Buffering video…";
    loadingState.hidden = false;
  }
});
video.addEventListener("playing", () => {
  loadingState.hidden = true;
});
video.addEventListener("canplay", () => {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    setLoadedState();
  }
});
video.addEventListener("error", () => {
  loadingState.hidden = true;
  const mediaError = video.error;
  if (mediaError?.code === MediaError.MEDIA_ERR_ABORTED) {
    return;
  }

  const message = mediaError?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
    ? "This video could not be played. Check that the link points directly to a video file and that your browser supports its format."
    : "The video could not be loaded. Check the link or choose a different file.";
  showError(message);
});

seekBar.addEventListener("input", () => {
  view.seeking = true;
  setSeekPosition(seekBar.value);
});
seekBar.addEventListener("change", () => {
  view.seeking = false;
  saveProject();
});

muteButton.addEventListener("click", () => {
  video.muted = !video.muted;
});

resetButton.addEventListener("click", () => {
  view.yaw = 0;
  view.pitch = 0;
  view.fieldOfView = Math.PI / 3;
  saveProject();
});

zoomInButton.addEventListener("click", () => {
  view.fieldOfView = Math.max(20 * Math.PI / 180, view.fieldOfView - 10 * Math.PI / 180);
  saveProject();
});

zoomOutButton.addEventListener("click", () => {
  view.fieldOfView = Math.min(100 * Math.PI / 180, view.fieldOfView + 10 * Math.PI / 180);
  saveProject();
});

document.querySelector("#fullscreen-toggle").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.querySelector(".viewer-card").requestFullscreen();
    }
  } catch (error) {
    console.error("Fullscreen could not be changed.", error);
    showError("Fullscreen is unavailable in this browser.");
  }
});

window.addEventListener("pagehide", () => {
  const hasPendingSave = persistenceSaveTimer !== null;
  window.clearTimeout(persistenceSaveTimer);
  persistenceSaveTimer = null;
  for (const panelVideo of mediaPanelVideos.values()) {
    panelVideo.pause();
  }
  if (hasPendingSave) {
    void saveProjectImmediately();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && persistenceSaveTimer !== null) {
    window.clearTimeout(persistenceSaveTimer);
    persistenceSaveTimer = null;
    void saveProjectImmediately();
  }
});

stage.addEventListener("pointerdown", (event) => {
  if (event.target.closest("button, .stage-topline, .place-hint")) {
    return;
  }
  if (view.placingHotspot) {
    event.preventDefault();
    void placeHotspotAt(event);
    return;
  }
  if (view.placingMediaHotspot) {
    event.preventDefault();
    placeMediaHotspotPoint(event);
    return;
  }
  view.dragging = true;
  view.pointerX = event.clientX;
  view.pointerY = event.clientY;
  stage.classList.add("is-dragging");
  stage.setPointerCapture(event.pointerId);
});

stage.addEventListener("pointermove", (event) => {
  const cornerDrag = view.draggingMediaHotspotCorner;
  if (cornerDrag?.pointerId === event.pointerId) {
    const bounds = stage.getBoundingClientRect();
    const clientX = Math.max(bounds.left, Math.min(bounds.right, event.clientX));
    const clientY = Math.max(bounds.top, Math.min(bounds.bottom, event.clientY));
    const direction = screenPointToDirection(clientX, clientY);
    if (direction) {
      const points = cornerDrag.hotspot.points.slice();
      points[cornerDrag.cornerIndex] = direction;
      if (isValidMediaHotspot(points)) {
        cornerDrag.hotspot.points = points;
        updateHotspotPositions();
        saveProject();
      }
    }
    return;
  }

  if (!view.dragging) {
    return;
  }

  const sensitivity = 0.004;
  view.yaw += (event.clientX - view.pointerX) * sensitivity;
  view.pitch += (event.clientY - view.pointerY) * sensitivity;
  view.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, view.pitch));
  view.pointerX = event.clientX;
  view.pointerY = event.clientY;
});

function stopDragging(event) {
  view.dragging = false;
  stage.classList.remove("is-dragging");
  if (view.draggingMediaHotspotCorner &&
    (!event || event.pointerId === view.draggingMediaHotspotCorner.pointerId)) {
    view.draggingMediaHotspotCorner = null;
    saveProject();
  }
}

stage.addEventListener("pointerup", stopDragging);
stage.addEventListener("pointerup", () => saveProject());
stage.addEventListener("pointercancel", stopDragging);
stage.addEventListener("lostpointercapture", stopDragging);
stage.addEventListener("wheel", (event) => {
  event.preventDefault();
  view.fieldOfView = Math.max(
    20 * Math.PI / 180,
    Math.min(100 * Math.PI / 180, view.fieldOfView + event.deltaY * 0.001),
  );
  saveProject();
}, { passive: false });

stage.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (view.placingHotspot || view.placingMediaHotspot)) {
    stopHotspotPlacement();
    event.preventDefault();
    return;
  }
  if (event.target.closest("button, input, select, textarea")) {
    return;
  }

  const angle = 0.08;
  if (event.key === "ArrowLeft") {
    view.yaw -= angle;
  } else if (event.key === "ArrowRight") {
    view.yaw += angle;
  } else if (event.key === "ArrowUp") {
    view.pitch = Math.min(Math.PI / 2 - 0.05, view.pitch + angle);
  } else if (event.key === "ArrowDown") {
    view.pitch = Math.max(-Math.PI / 2 + 0.05, view.pitch - angle);
  } else if (event.key === " " && !event.target.closest("button")) {
    event.preventDefault();
    togglePlayback();
  } else {
    return;
  }

  saveProject();
  event.preventDefault();
});

for (const eventName of ["dragenter", "dragover"]) {
  stage.addEventListener(eventName, (event) => {
    event.preventDefault();
    stage.classList.add("is-over");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  stage.addEventListener(eventName, (event) => {
    event.preventDefault();
    stage.classList.remove("is-over");
  });
}
stage.addEventListener("drop", (event) => {
  const files = Array.from(event.dataTransfer?.files || []);
  if (files.length && files.every((file) => file.type.startsWith("image/"))) {
    void addPhotoFiles(files);
  } else if (files[0]) {
    loadFile(files[0]);
  }
});

if (gl) {
  try {
    viewer = createViewer();
    drawFrame();
    if (document.querySelector("#standalone-data")) {
      void loadStandaloneTour();
    } else {
      void loadPersistedProject();
    }
  } catch (error) {
    console.error("The 360° viewer could not be initialized.", error);
    showError("Your browser could not start the 360° viewer. Try updating your browser or enabling WebGL.");
  }
} else {
  showError("WebGL is unavailable. Try enabling hardware acceleration or using another browser.");
}
