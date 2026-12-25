const STORAGE_KEY = "orbital-grid-fictional-game-v2";

const demoObjects = [
  {
    id: "demo-aurora",
    name: "AURORA-7",
    speed: 800,
    status: "В полёте",
    startLat: 55.7558,
    startLng: 37.6173,
    endLat: 59.3293,
    endLng: 18.0686,
    launchedAt: Date.now() - 24 * 60 * 1000
  },
  {
    id: "demo-nova",
    name: "NOVA-K",
    speed: 650,
    status: "Подготовка",
    startLat: 34.0522,
    startLng: -118.2437,
    endLat: 37.7749,
    endLng: -122.4194,
    launchedAt: null
  },
  {
    id: "demo-echo",
    name: "ECHO-3",
    speed: 900,
    status: "Доставлена",
    startLat: 35.6762,
    startLng: 139.6503,
    endLat: 31.2304,
    endLng: 121.4737,
    launchedAt: Date.now() - 50 * 60 * 1000
  }
];

let objects = loadObjects();
let routeLayers = [];
let routeById = new Map();
let flightMarkers = new Map();
let selectedRouteId = null;
let draftPoints = [];
let pickMode = null;
let pointsBeforePicking = [];
let pickMarkers = [];
let pickRouteLine = null;
let satelliteMode = false;

const map = L.map("map", {
  center: [35, 10],
  zoom: 2,
  zoomControl: false,
  minZoom: 2,
  maxZoom: 18
});

const streetMapLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
});
const satelliteLayer = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {
    maxZoom: 19,
    attribution: 'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics, and the GIS User Community'
  }
);
const satelliteLabelsLayer = L.tileLayer(
  "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
  {
    maxZoom: 19,
    attribution: 'Labels &copy; Esri, HERE, Garmin, FAO, NOAA, USGS, EPA, and NPS',
    pane: "overlayPane"
  }
);
streetMapLayer.addTo(map);
L.control.layers({
  "Карта — OpenStreetMap": streetMapLayer,
  "Спутник — Esri": satelliteLayer
}, null, { position: "topright" }).addTo(map);
map.on("baselayerchange", event => {
  satelliteMode = event.layer === satelliteLayer;
  if (satelliteMode) satelliteLabelsLayer.addTo(map);
  else map.removeLayer(satelliteLabelsLayer);
  updateRouteStyles();
  updatePickRouteLine();
});
L.control.zoom({ position: "bottomright" }).addTo(map);

const statusColors = {
  "В полёте": "#57d3d0",
  "Подготовка": "#e8b86b",
  "Доставлена": "#83c897"
};

function loadObjects() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(saved)) {
      const initialObjects = demoObjects.map(normalizeObject);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initialObjects));
      return initialObjects;
    }
    let needsSave = false;
    const loadedObjects = saved.map(item => {
      const normalized = normalizeObject(item);
      if (
        normalized.launchedAt !== item.launchedAt ||
        JSON.stringify(normalized.routePoints) !== JSON.stringify(item.routePoints)
      ) {
        needsSave = true;
      }
      return normalized;
    });
    if (needsSave) localStorage.setItem(STORAGE_KEY, JSON.stringify(loadedObjects));
    return loadedObjects;
  } catch {
    return demoObjects.map(normalizeObject);
  }
}

function normalizeObject(item) {
  const routePoints = Array.isArray(item.routePoints) && item.routePoints.length >= 2 &&
    item.routePoints.every(point =>
      Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))
    )
    ? item.routePoints.map(point => ({ lat: Number(point.lat), lng: Number(point.lng) }))
    : [
      { lat: Number(item.startLat), lng: Number(item.startLng) },
      { lat: Number(item.endLat), lng: Number(item.endLng) }
    ];
  const firstPoint = routePoints[0];
  const lastPoint = routePoints[routePoints.length - 1];
  return {
    ...item,
    routePoints,
    startLat: firstPoint.lat,
    startLng: firstPoint.lng,
    endLat: lastPoint.lat,
    endLng: lastPoint.lng,
    launchedAt: item.launchedAt ?? (item.status === "В полёте" ? Date.now() : null)
  };
}

function saveObjects() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(objects));
  } catch {
    showToast("Не удалось сохранить данные в браузере");
  }
}

function getRoutePoints(item) {
  if (Array.isArray(item.routePoints) && item.routePoints.length >= 2) {
    return item.routePoints;
  }
  return [
    { lat: Number(item.startLat), lng: Number(item.startLng) },
    { lat: Number(item.endLat), lng: Number(item.endLng) }
  ];
}

function distanceBetweenPoints(start, end) {
  const radians = Math.PI / 180;
  const lat1 = start.lat * radians;
  const lat2 = end.lat * radians;
  const deltaLat = (end.lat - start.lat) * radians;
  const deltaLng = (end.lng - start.lng) * radians;
  const a = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getGameDistance(item) {
  const points = getRoutePoints(item);
  return points.slice(1).reduce((distance, point, index) =>
    distance + distanceBetweenPoints(points[index], point), 0
  );
}

function interpolate(start, end, progress) {
  const longitudeDelta = ((end.lng - start.lng + 540) % 360) - 180;
  const longitude = ((start.lng + longitudeDelta * progress + 540) % 360) - 180;
  return [
    start.lat + (end.lat - start.lat) * progress,
    longitude
  ];
}

function getPositionAtProgress(item, progress) {
  const points = getRoutePoints(item);
  const distances = points.slice(1).map((point, index) =>
    distanceBetweenPoints(points[index], point)
  );
  const totalDistance = distances.reduce((sum, distance) => sum + distance, 0);
  if (totalDistance <= 0) return [points[0].lat, points[0].lng];

  let remainingDistance = totalDistance * progress;
  for (let index = 0; index < distances.length; index += 1) {
    const segmentDistance = distances[index];
    if (remainingDistance <= segmentDistance || index === distances.length - 1) {
      const segmentProgress = segmentDistance > 0 ? remainingDistance / segmentDistance : 0;
      return interpolate(points[index], points[index + 1], segmentProgress);
    }
    remainingDistance -= segmentDistance;
  }
  return [points[points.length - 1].lat, points[points.length - 1].lng];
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

function getRouteColor() {
  return satelliteMode ? "#ffffff" : "#111820";
}

function updateRouteStyles() {
  const color = getRouteColor();
  routeById.forEach(route => {
    route.eachLayer(layer => {
      if (layer.setStyle) layer.setStyle({ color, fillColor: color });
    });
  });
}

function updatePickRouteLine() {
  if (pickRouteLine) map.removeLayer(pickRouteLine);
  pickRouteLine = null;
  if (!pickMode || draftPoints.length < 2) return;
  pickRouteLine = L.polyline(
    draftPoints.map(point => [point.lat, point.lng]),
    {
      color: getRouteColor(),
      weight: 3,
      opacity: 0.9,
      interactive: false
    }
  ).addTo(map);
}

function renderMap() {
  routeLayers.forEach(layer => map.removeLayer(layer));
  routeLayers = [];
  routeById = new Map();
  flightMarkers = new Map();
  if (!objects.some(item => item.id === selectedRouteId)) selectedRouteId = null;

  objects.forEach(item => {
    const points = getRoutePoints(item);
    const color = getRouteColor();
    const route = L.featureGroup();
    points.slice(1).forEach((point, index) => {
      const segment = L.polyline([
        [points[index].lat, points[index].lng],
        [point.lat, point.lng]
      ], {
        color,
        weight: 3,
        opacity: 0.9
      });
      segment.on("click", () => selectRoute(item.id));
      segment.bindTooltip(
        `${escapeHtml(item.name)}<br>${Number(item.speed).toLocaleString("ru-RU")} км/ч<br>${Math.round(getGameDistance(item)).toLocaleString("ru-RU")} игровых км · ${formatDuration(getFlightDurationMs(item))}`,
        { direction: "top", className: "route-tooltip" }
      );
      route.addLayer(segment);
    });
    points.forEach((point, index) => {
      route.addLayer(L.circleMarker([point.lat, point.lng], {
        radius: 4,
        color,
        weight: 1,
        fillColor: "#080d13",
        fillOpacity: 1,
        interactive: false
      }));
    });
    routeById.set(item.id, route);
    if (item.id === selectedRouteId) route.addTo(map);
    routeLayers.push(route);

    const marker = L.marker(getPositionAtProgress(item, getProgress(item)), {
      icon: L.divIcon({
        className: "rocket-marker",
        html: "",
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      })
    }).addTo(map);
    marker._icon.style.color = color;
    marker.bindPopup(`
      <div style="min-width:180px">
        <strong>${escapeHtml(item.name)}</strong><br>
        <span style="color:#899da7">Статус:</span> ${escapeHtml(item.status)}<br>
        <span style="color:#899da7">Игровая скорость:</span> ${Number(item.speed).toLocaleString("ru-RU")} км/ч
      </div>
    `);
    marker.on("click", () => selectRoute(item.id));
    routeLayers.push(marker);
    flightMarkers.set(item.id, marker);
  });
  renderList();
  updateAirTargetCount();
}

function selectRoute(id) {
  selectedRouteId = selectedRouteId === id ? null : id;
  routeById.forEach((route, routeId) => {
    if (routeId === selectedRouteId) route.addTo(map);
    else map.removeLayer(route);
  });
  document.querySelectorAll(".rocket-item").forEach(row => {
    row.classList.toggle("selected", row.dataset.id === selectedRouteId);
  });
  if (selectedRouteId) {
    const route = routeById.get(selectedRouteId);
    if (route) map.fitBounds(route.getBounds(), { padding: [40, 40], maxZoom: 5 });
  }
}

function updateFlightMarkers() {
  const now = Date.now();
  objects.forEach(item => {
    const marker = flightMarkers.get(item.id);
    if (!marker) return;
    marker.setLatLng(getPositionAtProgress(item, getProgress(item, now)));
  });
}

function updateAirTargetCount() {
  const now = Date.now();
  const count = objects.filter(item =>
    item.status === "В полёте" && getProgress(item, now) < 1
  ).length;
  document.getElementById("airTargetCount").textContent = count.toLocaleString("ru-RU");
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
    <div class="rocket-item${item.id === selectedRouteId ? " selected" : ""}" data-id="${escapeHtml(item.id)}">
      <i class="status-dot" style="background:${statusColors[item.status] || statusColors["В полёте"]}"></i>
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <small>${Number(item.speed).toLocaleString("ru-RU")} км/ч · ${escapeHtml(item.status)}</small>
        <small>${Math.round(getGameDistance(item)).toLocaleString("ru-RU")} игровых км</small>
        <span class="flight-time" data-flight-time="${escapeHtml(item.id)}"></span>
      </div>
      <div class="item-actions">
        <button type="button" data-action="edit" title="Редактировать">✎</button>
        <button type="button" data-action="delete" title="Удалить маршрут">×</button>
      </div>
    </div>
  `).join("");
}

function renderRoutePoints() {
  const list = document.getElementById("routePointList");
  const startLat = document.getElementById("startLat");
  const startLng = document.getElementById("startLng");
  const endLat = document.getElementById("endLat");
  const endLng = document.getElementById("endLng");
  startLat.value = draftPoints[0]?.lat ?? "";
  startLng.value = draftPoints[0]?.lng ?? "";
  endLat.value = draftPoints.at(-1)?.lat ?? "";
  endLng.value = draftPoints.at(-1)?.lng ?? "";

  if (!draftPoints.length) {
    list.innerHTML = '<p class="empty-route">Маршрут пока пуст</p>';
  } else {
    list.innerHTML = draftPoints.map((point, index) => {
      const label = index === 0
        ? "СТАРТ"
        : index === draftPoints.length - 1
          ? "ФИНИШ"
          : `ТОЧКА ${index}`;
      return `
        <div class="route-point-row">
          <span class="route-point-index">${index + 1}</span>
          <span class="route-point-info">
            <strong>${label}</strong>
            <small>${point.lat.toFixed(4)}°, ${point.lng.toFixed(4)}°</small>
          </span>
          <button type="button" data-remove-point="${index}" aria-label="Удалить точку ${index + 1}" title="Удалить точку">×</button>
        </div>
      `;
    }).join("");
  }

  updatePointLabels();
}

function resetForm() {
  document.getElementById("rocketForm").reset();
  document.getElementById("rocketId").value = "";
  document.getElementById("speed").value = "800";
  document.getElementById("status").value = "В полёте";
  document.getElementById("deleteCurrentRoute").hidden = true;
  draftPoints = [];
  renderRoutePoints();
  updatePointLabels();
}

function openPanel() {
  document.getElementById("adminPanel").classList.add("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "false");
}

function closePanel() {
  if (pickMode) stopPickMode(true);
  document.getElementById("adminPanel").classList.remove("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "true");
}

function startPickMode() {
  if (pickMode) {
    stopPickMode(true);
    return;
  }
  pickMode = true;
  pointsBeforePicking = draftPoints.map(point => ({ ...point }));
  pickMarkers = [];
  document.getElementById("adminPanel").classList.remove("open");
  document.getElementById("adminPanel").setAttribute("aria-hidden", "true");
  document.getElementById("pickBanner").hidden = false;
  updatePickBanner();
  updatePickRouteLine();
}

function updatePickBanner() {
  const pointCount = draftPoints.length;
  document.getElementById("pickBannerText").textContent = pointCount
    ? `Добавлено точек: ${pointCount}. Выберите ещё или нажмите «Готово»`
    : "Выберите стартовую точку на карте";
  document.getElementById("donePick").disabled = pointCount < 2;
  document.getElementById("pickMode").textContent = "Выбор на карте…";
}

function stopPickMode(cancel = false) {
  const wasPicking = Boolean(pickMode);
  if (cancel) draftPoints = pointsBeforePicking.map(point => ({ ...point }));
  pickMode = null;
  if (pickRouteLine) map.removeLayer(pickRouteLine);
  pickRouteLine = null;
  pickMarkers.forEach(marker => map.removeLayer(marker));
  pickMarkers = [];
  pointsBeforePicking = [];
  document.getElementById("pickBanner").hidden = true;
  document.getElementById("pickMode").textContent = "Выбрать на карте";
  if (wasPicking) {
    renderRoutePoints();
    openPanel();
  }
}

function updatePointLabels() {
  const preview = document.getElementById("flightDuration");
  const speed = Number(document.getElementById("speed").value);
  if (draftPoints.length >= 2 && speed > 0) {
    const route = { routePoints: draftPoints, speed };
    preview.textContent = `${Math.round(getGameDistance(route)).toLocaleString("ru-RU")} игровых км · ${formatDuration(getFlightDurationMs(route))}`;
  } else if (draftPoints.length === 1) {
    preview.textContent = "Добавьте ещё хотя бы одну точку";
  } else {
    preview.textContent = "Добавьте минимум две точки";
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
document.getElementById("donePick").addEventListener("click", () => stopPickMode());
document.getElementById("cancelPick").addEventListener("click", () => stopPickMode(true));
document.getElementById("speed").addEventListener("input", updatePointLabels);
document.getElementById("routePointList").addEventListener("click", event => {
  const button = event.target.closest("[data-remove-point]");
  if (!button) return;
  draftPoints.splice(Number(button.dataset.removePoint), 1);
  renderRoutePoints();
});
document.getElementById("warningClose").addEventListener("click", () => {
  document.querySelector(".fiction-warning").hidden = true;
  document.getElementById("warningBadge").hidden = false;
});
document.getElementById("warningBadge").addEventListener("click", () => {
  document.querySelector(".fiction-warning").hidden = false;
  document.getElementById("warningBadge").hidden = true;
});

document.getElementById("deleteCurrentRoute").addEventListener("click", () => {
  const id = document.getElementById("rocketId").value;
  if (!id) return;
  objects = objects.filter(object => object.id !== id);
  if (selectedRouteId === id) selectedRouteId = null;
  saveObjects();
  renderMap();
  refreshFlightTimes();
  resetForm();
  showToast("Объект удалён");
});

document.getElementById("rocketForm").addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("rocketId").value;
  const previousItem = objects.find(object => object.id === id);
  const status = document.getElementById("status").value;
  if (draftPoints.length < 2) {
    showToast("Для маршрута выберите минимум две точки");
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
    routePoints: draftPoints.map(point => ({ ...point })),
    startLat: draftPoints[0].lat,
    startLng: draftPoints[0].lng,
    endLat: draftPoints.at(-1).lat,
    endLng: draftPoints.at(-1).lng,
    launchedAt
  };
  if (id) objects = objects.map(object => object.id === id ? item : object);
  else objects.push(item);
  saveObjects();
  renderMap();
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
    selectRoute(item.id);
    return;
  }
  if (button.dataset.action === "delete") {
    objects = objects.filter(object => object.id !== item.id);
    if (selectedRouteId === item.id) selectedRouteId = null;
    saveObjects();
    renderMap();
    refreshFlightTimes();
    showToast("Объект удалён");
  }
  if (button.dataset.action === "edit") {
    document.getElementById("rocketId").value = item.id;
    document.getElementById("name").value = item.name;
    document.getElementById("speed").value = item.speed;
    document.getElementById("status").value = item.status;
    draftPoints = getRoutePoints(item).map(point => ({ ...point }));
    document.getElementById("deleteCurrentRoute").hidden = false;
    renderRoutePoints();
    openPanel();
  }
});

document.getElementById("resetDemo").addEventListener("click", () => {
  objects = demoObjects.map(normalizeObject);
  selectedRouteId = null;
  saveObjects();
  resetForm();
  renderMap();
  refreshFlightTimes();
  showToast("Демо-сцена восстановлена");
});

map.on("click", event => {
  if (!pickMode) return;
  const lat = event.latlng.lat.toFixed(5);
  const lng = event.latlng.lng.toFixed(5);
  const pointMarker = L.marker(event.latlng, {
    icon: L.divIcon({
      className: `pick-marker ${draftPoints.length === 0 ? "start" : "waypoint"}`,
      iconSize: [12, 12],
      iconAnchor: [6, 6]
    })
  }).addTo(map);
  pickMarkers.push(pointMarker);
  draftPoints.push({ lat: Number(lat), lng: Number(lng) });
  updatePickRouteLine();
  updatePointLabels();
  updatePickBanner();
});

setInterval(() => {
  refreshFlightTimes();
  updateFlightMarkers();
  updateAirTargetCount();
}, 1000);

renderMap();
refreshFlightTimes();
