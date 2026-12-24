const STORAGE_KEY = "orbital-grid-fictional-game-v2";

const demoObjects = [
  {
    id: "demo-aurora",
    name: "AURORA-7",
    speed: 28,
    status: "В полёте",
    startLat: 13,
    startLng: 18,
    endLat: 42,
    endLng: 78,
    launchedAt: Date.now() - 38 * 60 * 1000
  },
  {
    id: "demo-nova",
    name: "NOVA-K",
    speed: 16,
    status: "Подготовка",
    startLat: 47,
    startLng: 24,
    endLat: 17,
    endLng: 74,
    launchedAt: null
  },
  {
    id: "demo-echo",
    name: "ECHO-3",
    speed: 22,
    status: "Доставлена",
    startLat: 20,
    startLng: 8,
    endLat: 32,
    endLng: 48,
    launchedAt: Date.now() - 200 * 60 * 1000
  }
];

let objects = loadObjects();
let routeLayers = [];
let flightMarkers = new Map();
let pickMode = null;
let pickStep = "start";
let pickMarkers = [];

const map = L.map("map", {
  crs: L.CRS.Simple,
  center: [30, 50],
  zoom: 0,
  zoomControl: false,
  minZoom: -2,
  maxZoom: 3
});

L.imageOverlay("world.svg", [[0, 0], [60, 100]], { interactive: false }).addTo(map);
map.fitBounds([[0, 0], [60, 100]]);

L.control.zoom({ position: "bottomright" }).addTo(map);

const statusColors = {
  "В полёте": "#57d3d0",
  "Подготовка": "#e8b86b",
  "Доставлена": "#83c897"
};

function loadObjects() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved.map(item => ({
      ...item,
      launchedAt: item.launchedAt ?? (item.status === "В полёте" ? Date.now() : null)
    })) : structuredClone(demoObjects);
  } catch {
    return structuredClone(demoObjects);
  }
}

function saveObjects() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(objects));
}

function interpolate(start, end, progress) {
  return [
    start[0] + (end[0] - start[0]) * progress,
    start[1] + (end[1] - start[1]) * progress
  ];
}

function getGameDistance(item) {
  const coordinates = [item.startLat, item.startLng, item.endLat, item.endLng].map(Number);
  if (!coordinates.every(Number.isFinite)) return 0;
  return Math.hypot(coordinates[2] - coordinates[0], coordinates[3] - coordinates[1]);
}

function getFlightDurationMs(item) {
  const speed = Number(item.speed);
  if (!Number.isFinite(speed) || speed <= 0) return 0;
  return getGameDistance(item) / speed * 3_600_000;
}

function getProgress(item, now = Date.now()) {
  if (item.status === "Доставлена") return 1;
  if (item.status === "Подготовка" || !item.launchedAt) return 0;
  const duration = getFlightDurationMs(item);
  if (duration <= 0) return 1;
  return Math.max(0, Math.min(1, (now - Number(item.launchedAt)) / duration));
}

function formatDuration(milliseconds) {
  const totalMinutes = Math.max(0, Math.round(milliseconds / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours && minutes) return `${hours} ч ${minutes} мин`;
  if (hours) return `${hours} ч`;
  return `${minutes} мин`;
}

function renderMap() {
  routeLayers.forEach(layer => map.removeLayer(layer));
  routeLayers = [];
  flightMarkers = new Map();

  objects.forEach(item => {
    const start = [Number(item.startLat), Number(item.startLng)];
    const end = [Number(item.endLat), Number(item.endLng)];
    const color = statusColors[item.status] || statusColors["В полёте"];

    const routePath = Array.from({ length: 65 }, (_, index) =>
      interpolate(start, end, index / 64)
    );
    const route = L.polyline(routePath, {
      color,
      weight: 1.2,
      opacity: 0.55,
      dashArray: "5 8"
    }).addTo(map);

    route.bindTooltip(
      `${escapeHtml(item.name)}<br>${Number(item.speed).toLocaleString("ru-RU")} ед./ч<br>${Math.round(getGameDistance(item)).toLocaleString("ru-RU")} игровых ед. · ${formatDuration(getFlightDurationMs(item))}`,
      {
        permanent: false,
        direction: "top",
        className: "route-tooltip"
      }
    );
    routeLayers.push(route);

    const position = interpolate(start, end, getProgress(item));
    const marker = L.marker(position, {
      icon: L.divIcon({
        className: "rocket-marker",
        html: "",
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      })
    }).addTo(map);
    marker._icon.style.color = color;
    marker.bindPopup(`
      <div style="min-width:180px">
        <strong>${escapeHtml(item.name)}</strong><br>
        <span style="color:#899da7">Статус:</span> ${escapeHtml(item.status)}<br>
        <span style="color:#899da7">Скорость игры:</span> ${Number(item.speed).toLocaleString("ru-RU")} ед./ч
      </div>
    `);
    routeLayers.push(marker);
    flightMarkers.set(item.id, marker);
  });
}

function updateFlightMarkers() {
  const now = Date.now();
  objects.forEach(item => {
    const marker = flightMarkers.get(item.id);
    if (!marker) return;
    const start = [Number(item.startLat), Number(item.startLng)];
    const end = [Number(item.endLat), Number(item.endLng)];
    marker.setLatLng(interpolate(start, end, getProgress(item, now)));
  });
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value);
  return element.innerHTML;
}

function renderList() {
  const list = document.getElementById("rocketList");
  if (!objects.length) {
    list.innerHTML = '<p style="color:#7f94a1;font-size:11px">Объектов пока нет</p>';
    return;
  }

  list.innerHTML = objects.map(item => `
    <div class="rocket-item" data-id="${item.id}">
      <i class="status-dot" style="background:${statusColors[item.status]}"></i>
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <small>${Number(item.speed).toLocaleString("ru-RU")} ед./ч · ${escapeHtml(item.status)}</small>
        <small>${Math.round(getGameDistance(item)).toLocaleString("ru-RU")} игровых ед.</small>
        <span class="flight-time" data-flight-time="${escapeHtml(item.id)}"></span>
      </div>
      <div class="item-actions">
        <button type="button" data-action="edit" title="Редактировать">✎</button>
        <button type="button" data-action="delete" title="Удалить маршрут">×</button>
      </div>
    </div>
  `).join("");
}

function resetForm() {
  document.getElementById("rocketForm").reset();
  document.getElementById("rocketId").value = "";
  document.getElementById("speed").value = "20";
  document.getElementById("status").value = "В полёте";
  document.getElementById("deleteCurrentRoute").hidden = true;
  updatePointLabels();
}

function openPanel() {
  document.getElementById("adminPanel").classList.add("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "false");
}

function closePanel() {
  document.getElementById("adminPanel").classList.remove("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "true");
  stopPickMode();
}

function startPickMode() {
  if (pickMode) {
    stopPickMode();
    return;
  }
  pickMode = true;
  pickStep = "start";
  pickMarkers.forEach(marker => map.removeLayer(marker));
  pickMarkers = [];
  for (const id of ["startLat", "startLng", "endLat", "endLng"]) {
    document.getElementById(id).value = "";
  }
  updatePointLabels();
  document.getElementById("adminPanel").classList.remove("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "true");
  document.getElementById("pickBanner").hidden = false;
  document.getElementById("pickBannerText").textContent = "На карте выберите точку пуска";
  document.getElementById("pickMode").textContent = "Отменить выбор";
}

function stopPickMode() {
  const wasPicking = Boolean(pickMode);
  pickMode = null;
  document.getElementById("pickBanner").hidden = true;
  document.getElementById("pickMode").textContent = "Выбрать на карте";
  if (wasPicking) {
    document.getElementById("adminPanel").classList.add("open");
    document.getElementById("adminPanel").setAttribute("aria-hidden", "false");
  }
}

function updatePointLabels() {
  const startLat = document.getElementById("startLat").value;
  const startLng = document.getElementById("startLng").value;
  const endLat = document.getElementById("endLat").value;
  const endLng = document.getElementById("endLng").value;
  document.getElementById("startPointStatus").textContent =
    startLat && startLng ? `X ${Number(startLng).toFixed(1)} · Y ${Number(startLat).toFixed(1)}` : "Не выбрана";
  document.getElementById("endPointStatus").textContent =
    endLat && endLng ? `X ${Number(endLng).toFixed(1)} · Y ${Number(endLat).toFixed(1)}` : "Не выбрана";
  const preview = document.getElementById("flightDuration");
  const speed = Number(document.getElementById("speed").value);
  if (startLat && startLng && endLat && endLng && speed > 0) {
    const route = {
      startLat: Number(startLat),
      startLng: Number(startLng),
      endLat: Number(endLat),
      endLng: Number(endLng),
      speed
    };
    preview.textContent = `${Math.round(getGameDistance(route)).toLocaleString("ru-RU")} игровых ед. · ${formatDuration(getFlightDurationMs(route))}`;
  } else {
    preview.textContent = "Выберите обе точки";
  }
}

function formatElapsed(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days ? `${days}д ` : ""}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function refreshFlightTimes() {
  const now = Date.now();
  objects.forEach(item => {
    const output = document.querySelector(`[data-flight-time="${CSS.escape(item.id)}"]`);
    if (!output) return;
    if (!item.launchedAt) {
      output.textContent = "Запуск ещё не начат";
      return;
    }

    const launchTime = Number(item.launchedAt);
    const arrivalTime = launchTime + getFlightDurationMs(item);
    const arrivalLabel = new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
    }).format(new Date(arrivalTime));

    if (item.status === "Доставлена") {
      output.textContent = `В пути: ${formatElapsed(arrivalTime - launchTime)} · Прибыл: ${arrivalLabel}`;
    } else if (item.status === "Подготовка") {
      output.textContent = "Запуск ещё не начат";
    } else if (now >= arrivalTime) {
      output.textContent = `С запуска: ${formatElapsed(now - launchTime)} · Время прибытия прошло`;
    } else {
      output.textContent = `С запуска: ${formatElapsed(now - launchTime)} · Прибытие: ${arrivalLabel}`;
    }
  });
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 1800);
}

document.getElementById("adminToggle").addEventListener("click", openPanel);
document.getElementById("panelClose").addEventListener("click", closePanel);
document.getElementById("pickMode").addEventListener("click", startPickMode);
document.getElementById("cancelPick").addEventListener("click", stopPickMode);
document.getElementById("speed").addEventListener("input", updatePointLabels);
document.getElementById("deleteCurrentRoute").addEventListener("click", () => {
  const id = document.getElementById("rocketId").value;
  if (!id) return;
  objects = objects.filter(object => object.id !== id);
  saveObjects();
  renderMap();
  renderList();
  refreshFlightTimes();
  resetForm();
  showToast("Маршрут удалён");
});

document.getElementById("rocketForm").addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("rocketId").value;
  const previousItem = objects.find(object => object.id === id);
  const status = document.getElementById("status").value;
  const startLat = document.getElementById("startLat").value;
  const startLng = document.getElementById("startLng").value;
  const endLat = document.getElementById("endLat").value;
  const endLng = document.getElementById("endLng").value;
  if (![startLat, startLng, endLat, endLng].every(value => value !== "")) {
    showToast("Сначала выберите на карте точки пуска и цели");
    return;
  }
  const launchedAt = status === "Подготовка"
    ? null
    : previousItem?.status !== "Подготовка" && previousItem?.launchedAt
      ? previousItem.launchedAt
      : Date.now();
  const item = {
    id: id || `object-${Date.now()}`,
    name: document.getElementById("name").value.trim(),
    speed: Number(document.getElementById("speed").value),
    status,
    startLat: Number(startLat),
    startLng: Number(startLng),
    endLat: Number(endLat),
    endLng: Number(endLng),
    launchedAt
  };

  if (id) {
    objects = objects.map(object => object.id === id ? item : object);
  } else {
    objects.push(item);
  }
  saveObjects();
  renderMap();
  renderList();
  refreshFlightTimes();
  resetForm();
  showToast(id ? "Объект обновлён" : "Объект добавлен");
});

document.getElementById("rocketList").addEventListener("click", event => {
  const button = event.target.closest("button");
  const row = event.target.closest(".rocket-item");
  if (!row) return;
  const item = objects.find(object => object.id === row.dataset.id);
  if (!item) return;

  if (!button) {
    map.flyTo([
      (Number(item.startLat) + Number(item.endLat)) / 2,
      (Number(item.startLng) + Number(item.endLng)) / 2
    ], 4);
    return;
  }

  if (button.dataset.action === "delete") {
    objects = objects.filter(object => object.id !== item.id);
    saveObjects();
    renderMap();
    renderList();
    refreshFlightTimes();
    showToast("Маршрут удалён");
  }

  if (button.dataset.action === "edit") {
    document.getElementById("rocketId").value = item.id;
    document.getElementById("name").value = item.name;
    document.getElementById("speed").value = item.speed;
    document.getElementById("status").value = item.status;
    document.getElementById("startLat").value = item.startLat;
    document.getElementById("startLng").value = item.startLng;
    document.getElementById("endLat").value = item.endLat;
    document.getElementById("endLng").value = item.endLng;
    document.getElementById("deleteCurrentRoute").hidden = false;
    updatePointLabels();
    openPanel();
  }
});

document.getElementById("resetDemo").addEventListener("click", () => {
  objects = structuredClone(demoObjects);
  saveObjects();
  resetForm();
  renderMap();
  renderList();
  refreshFlightTimes();
  showToast("Демо-сцена восстановлена");
});

map.on("click", event => {
  if (!pickMode) return;
  const lat = event.latlng.lat.toFixed(4);
  const lng = event.latlng.lng.toFixed(4);
  const pointMarker = L.marker(event.latlng, {
    icon: L.divIcon({
      className: `pick-marker ${pickStep}`,
      iconSize: [12, 12],
      iconAnchor: [6, 6]
    })
  }).addTo(map);
  pickMarkers.push(pointMarker);
  if (pickStep === "start") {
    document.getElementById("startLat").value = lat;
    document.getElementById("startLng").value = lng;
    updatePointLabels();
    pickStep = "end";
    document.getElementById("pickBannerText").textContent = "Теперь выберите точку цели";
  } else {
    document.getElementById("endLat").value = lat;
    document.getElementById("endLng").value = lng;
    updatePointLabels();
    stopPickMode();
  }
});

setInterval(() => {
  refreshFlightTimes();
  updateFlightMarkers();
}, 1000);
renderMap();
renderList();
refreshFlightTimes();
