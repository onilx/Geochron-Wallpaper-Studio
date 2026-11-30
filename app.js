const DAY_IMAGE_URL = "world.200411.3x5400x2700.jpg";
const NIGHT_IMAGE_URL = "BlackMarble_2016_01deg.jpg";
const MAX_FRAMES = 1440;
const SETTINGS_KEY = "geochron-wallpaper-settings";
const EXPORT_IN_PROGRESS_KEY = "geochron-export-in-progress";
const CRC32_TABLE = createCrc32Table();

const elements = {
  canvas: document.querySelector("#mapCanvas"),
  loadingOverlay: document.querySelector("#loadingOverlay"),
  previewCaption: document.querySelector("#previewCaption"),
  form: document.querySelector("#generatorForm"),
  startTime: document.querySelector("#startTime"),
  durationHours: document.querySelector("#durationHours"),
  intervalMinutes: document.querySelector("#intervalMinutes"),
  resolution: document.querySelector("#resolution"),
  format: document.querySelector("#format"),
  twilight: document.querySelector("#twilight"),
  showTimestamp: document.querySelector("#showTimestamp"),
  frameCount: document.querySelector("#frameCount"),
  sequenceSpan: document.querySelector("#sequenceSpan"),
  nowButton: document.querySelector("#nowButton"),
  generateButton: document.querySelector("#generateButton"),
  downloadLink: document.querySelector("#downloadLink"),
  cancelButton: document.querySelector("#cancelButton"),
  progressRegion: document.querySelector("#progressRegion"),
  progressLabel: document.querySelector("#progressLabel"),
  progressPercent: document.querySelector("#progressPercent"),
  progressBar: document.querySelector("#progressBar"),
  statusMessage: document.querySelector("#statusMessage"),
};

const previewContext = elements.canvas.getContext("2d", { alpha: false });
const sourceCanvas = document.createElement("canvas");
const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
const renderCanvas = document.createElement("canvas");
const renderContext = renderCanvas.getContext("2d", { alpha: false });
const moonCanvas = document.createElement("canvas");
const moonContext = moonCanvas.getContext("2d");

let dayImage;
let nightImage;
let previewSources;
let generationCancelled = false;
let previewRequest = 0;
let downloadUrl = "";

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener("error", () => reject(new Error(`Could not load ${url}.`)), { once: true });
    image.src = url;
  });
}

function toLocalDateTimeValue(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function roundToMinute(date) {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  return rounded;
}

function saveSettings() {
  const settings = {
    startTime: elements.startTime.value,
    durationHours: elements.durationHours.value,
    intervalMinutes: elements.intervalMinutes.value,
    resolution: elements.resolution.value,
    format: elements.format.value,
    twilight: elements.twilight.value,
    showTimestamp: elements.showTimestamp.checked,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function restoreSettings() {
  const saved = localStorage.getItem(SETTINGS_KEY);
  if (!saved) {
    return false;
  }

  try {
    const settings = JSON.parse(saved);
    elements.startTime.value = settings.startTime || "";
    elements.durationHours.value = settings.durationHours || "10";
    elements.intervalMinutes.value = settings.intervalMinutes || "1";
    elements.resolution.value = settings.resolution || "1920x1080";
    elements.format.value = settings.format || "jpeg";
    elements.twilight.value = settings.twilight || "6";
    elements.showTimestamp.checked = settings.showTimestamp !== false;
    return Boolean(elements.startTime.value);
  } catch {
    localStorage.removeItem(SETTINGS_KEY);
    return false;
  }
}

function normalizeDegrees(degrees) {
  return ((degrees % 360) + 360) % 360;
}

function createCrc32Table() {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
}

function crc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum = CRC32_TABLE[(checksum ^ byte) & 0xff] ^ (checksum >>> 8);
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function zipDateTime(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

function createZipHeader(size) {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

class ZipBuilder {
  constructor() {
    this.fileParts = [];
    this.directoryParts = [];
    this.offset = 0;
    this.directorySize = 0;
    this.fileCount = 0;
  }

  async addFile(filename, blob, modifiedAt) {
    const filenameBytes = new TextEncoder().encode(filename);
    const fileBytes = new Uint8Array(await blob.arrayBuffer());
    const checksum = crc32(fileBytes);
    const timestamp = zipDateTime(modifiedAt);
    const localOffset = this.offset;
    const local = createZipHeader(30);

    local.view.setUint32(0, 0x04034b50, true);
    local.view.setUint16(4, 20, true);
    local.view.setUint16(6, 0x0800, true);
    local.view.setUint16(8, 0, true);
    local.view.setUint16(10, timestamp.time, true);
    local.view.setUint16(12, timestamp.date, true);
    local.view.setUint32(14, checksum, true);
    local.view.setUint32(18, blob.size, true);
    local.view.setUint32(22, blob.size, true);
    local.view.setUint16(26, filenameBytes.length, true);
    local.view.setUint16(28, 0, true);
    this.fileParts.push(local.bytes, filenameBytes, blob);
    this.offset += local.bytes.length + filenameBytes.length + blob.size;

    const central = createZipHeader(46);
    central.view.setUint32(0, 0x02014b50, true);
    central.view.setUint16(4, 20, true);
    central.view.setUint16(6, 20, true);
    central.view.setUint16(8, 0x0800, true);
    central.view.setUint16(10, 0, true);
    central.view.setUint16(12, timestamp.time, true);
    central.view.setUint16(14, timestamp.date, true);
    central.view.setUint32(16, checksum, true);
    central.view.setUint32(20, blob.size, true);
    central.view.setUint32(24, blob.size, true);
    central.view.setUint16(28, filenameBytes.length, true);
    central.view.setUint16(30, 0, true);
    central.view.setUint16(32, 0, true);
    central.view.setUint16(34, 0, true);
    central.view.setUint16(36, 0, true);
    central.view.setUint32(38, 0, true);
    central.view.setUint32(42, localOffset, true);
    this.directoryParts.push(central.bytes, filenameBytes);
    this.directorySize += central.bytes.length + filenameBytes.length;
    this.fileCount += 1;
  }

  build() {
    const end = createZipHeader(22);
    end.view.setUint32(0, 0x06054b50, true);
    end.view.setUint16(4, 0, true);
    end.view.setUint16(6, 0, true);
    end.view.setUint16(8, this.fileCount, true);
    end.view.setUint16(10, this.fileCount, true);
    end.view.setUint32(12, this.directorySize, true);
    end.view.setUint32(16, this.offset, true);
    end.view.setUint16(20, 0, true);
    return new Blob(
      [...this.fileParts, ...this.directoryParts, end.bytes],
      { type: "application/zip" },
    );
  }
}

function normalizeLongitude(degrees) {
  return ((degrees + 540) % 360) - 180;
}

function astronomyContext(date) {
  const julianDate = date.getTime() / 86_400_000 + 2_440_587.5;
  const daysSinceJ2000 = julianDate - 2_451_545;
  const centuriesSinceJ2000 = daysSinceJ2000 / 36_525;
  const obliquity = (
    23.439291 -
    0.0130042 * centuriesSinceJ2000 -
    0.00000016 * centuriesSinceJ2000 ** 2 +
    0.000000504 * centuriesSinceJ2000 ** 3
  ) * Math.PI / 180;
  const siderealTime = normalizeDegrees(
    280.46061837 +
    360.98564736629 * daysSinceJ2000 +
    0.000387933 * centuriesSinceJ2000 ** 2 -
    centuriesSinceJ2000 ** 3 / 38_710_000
  );

  return { daysSinceJ2000, obliquity, siderealTime };
}

function equatorialPosition(eclipticLongitude, eclipticLatitude, obliquity, siderealTime) {
  const rightAscension = Math.atan2(
    Math.sin(eclipticLongitude) * Math.cos(obliquity) -
      Math.tan(eclipticLatitude) * Math.sin(obliquity),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(
    Math.sin(eclipticLatitude) * Math.cos(obliquity) +
      Math.cos(eclipticLatitude) * Math.sin(obliquity) * Math.sin(eclipticLongitude),
  );

  return {
    declination,
    rightAscension,
    eclipticLongitude,
    longitude: normalizeLongitude(rightAscension * 180 / Math.PI - siderealTime),
  };
}

function solarPosition(date) {
  const radians = Math.PI / 180;
  const { daysSinceJ2000, obliquity, siderealTime } = astronomyContext(date);
  const meanLongitude = normalizeDegrees(280.46 + 0.9856474 * daysSinceJ2000);
  const meanAnomaly = normalizeDegrees(357.528 + 0.9856003 * daysSinceJ2000) * radians;
  const eclipticLongitude = (
    meanLongitude +
    1.915 * Math.sin(meanAnomaly) +
    0.02 * Math.sin(2 * meanAnomaly)
  ) * radians;

  return equatorialPosition(eclipticLongitude, 0, obliquity, siderealTime);
}

function lunarPosition(date) {
  const radians = Math.PI / 180;
  const { daysSinceJ2000, obliquity, siderealTime } = astronomyContext(date);
  const meanLongitude = normalizeDegrees(218.3164477 + 13.17639648 * daysSinceJ2000) * radians;
  const meanAnomaly = normalizeDegrees(134.9633964 + 13.06499295 * daysSinceJ2000) * radians;
  const solarAnomaly = normalizeDegrees(357.5291092 + 0.98560028 * daysSinceJ2000) * radians;
  const elongation = normalizeDegrees(297.8501921 + 12.19074912 * daysSinceJ2000) * radians;
  const latitudeArgument = normalizeDegrees(93.272095 + 13.22935024 * daysSinceJ2000) * radians;

  const longitude = meanLongitude + radians * (
    6.289 * Math.sin(meanAnomaly) +
    1.274 * Math.sin(2 * elongation - meanAnomaly) +
    0.658 * Math.sin(2 * elongation) +
    0.214 * Math.sin(2 * meanAnomaly) -
    0.186 * Math.sin(solarAnomaly) -
    0.059 * Math.sin(2 * elongation - 2 * meanAnomaly) -
    0.057 * Math.sin(2 * elongation - solarAnomaly - meanAnomaly) +
    0.053 * Math.sin(2 * elongation + meanAnomaly) +
    0.046 * Math.sin(2 * elongation - solarAnomaly) +
    0.041 * Math.sin(solarAnomaly - meanAnomaly) -
    0.035 * Math.sin(elongation) -
    0.031 * Math.sin(solarAnomaly + meanAnomaly) -
    0.015 * Math.sin(2 * latitudeArgument - 2 * elongation) +
    0.011 * Math.sin(meanAnomaly - 4 * elongation)
  );
  const latitude = radians * (
    5.128 * Math.sin(latitudeArgument) +
    0.280 * Math.sin(meanAnomaly + latitudeArgument) +
    0.277 * Math.sin(meanAnomaly - latitudeArgument) +
    0.173 * Math.sin(2 * elongation - latitudeArgument) +
    0.055 * Math.sin(2 * elongation + latitudeArgument - meanAnomaly) +
    0.046 * Math.sin(2 * elongation - latitudeArgument - meanAnomaly) +
    0.033 * Math.sin(2 * elongation + latitudeArgument) +
    0.017 * Math.sin(2 * meanAnomaly + latitudeArgument)
  );

  return equatorialPosition(longitude, latitude, obliquity, siderealTime);
}

function smoothstep(edge0, edge1, value) {
  const amount = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return amount * amount * (3 - 2 * amount);
}

function createMapLayout(width, height) {
  const mapHeight = Math.min(height, Math.round(width / 2));
  return {
    x: 0,
    y: Math.floor((height - mapHeight) / 2),
    width,
    height: mapHeight,
  };
}

function prepareSourceData(width, height) {
  sourceCanvas.width = width;
  sourceCanvas.height = height;

  sourceContext.drawImage(dayImage, 0, 0, width, height);
  const day = sourceContext.getImageData(0, 0, width, height);

  sourceContext.clearRect(0, 0, width, height);
  sourceContext.drawImage(nightImage, 0, 0, width, height);
  const night = sourceContext.getImageData(0, 0, width, height);
  const output = sourceContext.createImageData(width, height);

  const sinLatitude = new Float32Array(height);
  const cosLatitude = new Float32Array(height);
  for (let y = 0; y < height; y += 1) {
    const latitude = (90 - ((y + 0.5) / height) * 180) * Math.PI / 180;
    sinLatitude[y] = Math.sin(latitude);
    cosLatitude[y] = Math.cos(latitude);
  }

  const sinLongitude = new Float32Array(width);
  const cosLongitude = new Float32Array(width);
  for (let x = 0; x < width; x += 1) {
    const longitude = (-180 + ((x + 0.5) / width) * 360) * Math.PI / 180;
    sinLongitude[x] = Math.sin(longitude);
    cosLongitude[x] = Math.cos(longitude);
  }

  return { day, night, output, sinLatitude, cosLatitude, sinLongitude, cosLongitude };
}

function blendMapFrame(date, sources, twilightDegrees) {
  const sun = solarPosition(date);
  const sunLongitude = sun.longitude * Math.PI / 180;
  const sinDeclination = Math.sin(sun.declination);
  const cosDeclination = Math.cos(sun.declination);
  const sinSunLongitude = Math.sin(sunLongitude);
  const cosSunLongitude = Math.cos(sunLongitude);
  const lowerEdge = Math.sin(-twilightDegrees * Math.PI / 180);
  const upperEdge = Math.sin(twilightDegrees * 0.35 * Math.PI / 180);
  const dayPixels = sources.day.data;
  const nightPixels = sources.night.data;
  const outputPixels = sources.output.data;
  const width = sources.output.width;

  for (let y = 0; y < sources.output.height; y += 1) {
    const latitudeTerm = sources.sinLatitude[y] * sinDeclination;
    const longitudeScale = sources.cosLatitude[y] * cosDeclination;
    let pixelIndex = y * width * 4;

    for (let x = 0; x < width; x += 1) {
      const longitudeDifference = (
        sources.cosLongitude[x] * cosSunLongitude +
        sources.sinLongitude[x] * sinSunLongitude
      );
      const solarAltitudeSine = latitudeTerm + longitudeScale * longitudeDifference;
      const daylight = smoothstep(lowerEdge, upperEdge, solarAltitudeSine);
      const night = 1 - daylight;

      outputPixels[pixelIndex] = nightPixels[pixelIndex] * night + dayPixels[pixelIndex] * daylight;
      outputPixels[pixelIndex + 1] = nightPixels[pixelIndex + 1] * night + dayPixels[pixelIndex + 1] * daylight;
      outputPixels[pixelIndex + 2] = nightPixels[pixelIndex + 2] * night + dayPixels[pixelIndex + 2] * daylight;
      outputPixels[pixelIndex + 3] = 255;
      pixelIndex += 4;
    }
  }

  return sun;
}

function formatUtc(date) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date).replace(",", "") + " UTC";
}

function formatZenithCoordinates(position) {
  const latitude = position.declination * 180 / Math.PI;
  return `${Math.abs(latitude).toFixed(1)}°${latitude >= 0 ? "N" : "S"}  ` +
    `${Math.abs(position.longitude).toFixed(1)}°${position.longitude >= 0 ? "E" : "W"}`;
}

function lunarPhase(sun, moon) {
  const rightAscensionDifference = sun.rightAscension - moon.rightAscension;
  const cosineElongation = Math.max(-1, Math.min(1,
    Math.sin(sun.declination) * Math.sin(moon.declination) +
    Math.cos(sun.declination) * Math.cos(moon.declination) *
      Math.cos(rightAscensionDifference),
  ));
  const elongation = Math.acos(cosineElongation);
  const illuminatedFraction = (1 - cosineElongation) / 2;
  const cycleAngle = normalizeDegrees(
    (moon.eclipticLongitude - sun.eclipticLongitude) * 180 / Math.PI,
  );
  const brightLimbAngle = Math.atan2(
    Math.cos(sun.declination) * Math.sin(rightAscensionDifference),
    Math.sin(sun.declination) * Math.cos(moon.declination) -
      Math.cos(sun.declination) * Math.sin(moon.declination) *
        Math.cos(rightAscensionDifference),
  );

  let name;
  if (cycleAngle < 11.25 || cycleAngle >= 348.75) {
    name = "New Moon";
  } else if (cycleAngle < 78.75) {
    name = "Waxing Crescent";
  } else if (cycleAngle < 101.25) {
    name = "First Quarter";
  } else if (cycleAngle < 168.75) {
    name = "Waxing Gibbous";
  } else if (cycleAngle < 191.25) {
    name = "Full Moon";
  } else if (cycleAngle < 258.75) {
    name = "Waning Gibbous";
  } else if (cycleAngle < 281.25) {
    name = "Last Quarter";
  } else {
    name = "Waning Crescent";
  }

  return { name, illuminatedFraction, elongation, brightLimbAngle };
}

function drawLunarDisc(context, radius, phase) {
  const renderRadius = Math.max(16, Math.ceil(radius * 2));
  const size = renderRadius * 2 + 4;
  moonCanvas.width = size;
  moonCanvas.height = size;
  const image = moonContext.createImageData(size, size);
  const pixels = image.data;
  const center = size / 2;
  const projectedSun = {
    x: Math.sin(phase.elongation) * Math.sin(phase.brightLimbAngle),
    y: -Math.sin(phase.elongation) * Math.cos(phase.brightLimbAngle),
    z: -Math.cos(phase.elongation),
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const normalizedX = (x + 0.5 - center) / renderRadius;
      const normalizedY = (y + 0.5 - center) / renderRadius;
      const distanceSquared = normalizedX ** 2 + normalizedY ** 2;
      if (distanceSquared > 1) {
        continue;
      }

      const surfaceZ = Math.sqrt(1 - distanceSquared);
      const sunlight = Math.max(0,
        normalizedX * projectedSun.x +
        normalizedY * projectedSun.y +
        surfaceZ * projectedSun.z,
      );
      const edgeFade = Math.min(1, (1 - Math.sqrt(distanceSquared)) * renderRadius);
      const earthshine = 20 + 18 * surfaceZ;
      const brightness = Math.min(238, earthshine + 210 * Math.sqrt(sunlight));
      const pixelIndex = (y * size + x) * 4;
      pixels[pixelIndex] = brightness * 0.93;
      pixels[pixelIndex + 1] = brightness * 0.96;
      pixels[pixelIndex + 2] = brightness;
      pixels[pixelIndex + 3] = 255 * edgeFade;
    }
  }

  moonContext.putImageData(image, 0, 0);
  context.drawImage(moonCanvas, -radius, -radius, radius * 2, radius * 2);
}

function drawZenithMarker(context, canvas, layout, position, type, phase) {
  const latitude = position.declination * 180 / Math.PI;
  const markerX = layout.x + ((position.longitude + 180) / 360) * layout.width;
  const markerY = layout.y + ((90 - latitude) / 180) * layout.height;
  const radius = Math.max(14, canvas.width / 90);
  const color = type === "sun" ? "#ffd95a" : "#dceaff";

  for (const x of [markerX - layout.width, markerX, markerX + layout.width]) {
    if (x < layout.x - radius * 8 || x > layout.x + layout.width + radius * 8) {
      continue;
    }

    context.save();
    context.translate(x, markerY);
    context.lineCap = "round";
    context.lineWidth = Math.max(1.5, radius * 0.16);
    context.strokeStyle = "rgba(2, 8, 14, 0.9)";
    context.fillStyle = color;
    context.shadowColor = "rgba(0, 0, 0, 0.85)";
    context.shadowBlur = radius * 0.65;

    if (type === "sun") {
      for (let ray = 0; ray < 8; ray += 1) {
        const angle = ray * Math.PI / 4;
        context.beginPath();
        context.moveTo(Math.cos(angle) * radius * 1.35, Math.sin(angle) * radius * 1.35);
        context.lineTo(Math.cos(angle) * radius * 1.8, Math.sin(angle) * radius * 1.8);
        context.strokeStyle = color;
        context.stroke();
      }
      context.beginPath();
      context.arc(0, 0, radius, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(53, 34, 0, 0.85)";
      context.stroke();
    } else {
      drawLunarDisc(context, radius, phase);
      context.beginPath();
      context.arc(0, 0, radius, 0, Math.PI * 2);
      context.strokeStyle = "rgba(220, 234, 255, 0.75)";
      context.stroke();
    }

    context.restore();
  }
}

function paintFrame(context, canvas, date, sources, layout, showTimestamp, twilightDegrees) {
  const sun = blendMapFrame(date, sources, twilightDegrees);
  const moon = lunarPosition(date);
  const phase = lunarPhase(sun, moon);
  context.fillStyle = "#010408";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.putImageData(sources.output, layout.x, layout.y);
  drawZenithMarker(context, canvas, layout, sun, "sun", phase);
  drawZenithMarker(context, canvas, layout, moon, "moon", phase);

  if (showTimestamp) {
    const preferredFontSize = Math.max(12, Math.round(canvas.width / 96));
    const padding = Math.round(preferredFontSize * 0.8);
    const items = [
      formatUtc(date),
      `Moon: ${phase.name} · ${(phase.illuminatedFraction * 100).toFixed(1)}% illuminated`,
      `Zenith — Sun ${formatZenithCoordinates(sun)} · Moon ${formatZenithCoordinates(moon)}`,
    ];
    const columnWidth = canvas.width / 3;
    context.font = `500 ${preferredFontSize}px "Segoe UI", sans-serif`;
    const widestItem = Math.max(...items.map((item) => context.measureText(item).width));
    const availableWidth = columnWidth - padding * 2;
    const fontSize = Math.max(
      9,
      Math.min(preferredFontSize, preferredFontSize * availableWidth / widestItem),
    );
    const barHeight = Math.round(fontSize * 2.5);
    const baseline = canvas.height - (barHeight - fontSize) / 2;
    context.fillStyle = "rgba(0, 7, 13, 0.78)";
    context.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);
    context.font = `500 ${fontSize}px "Segoe UI", sans-serif`;
    items.forEach((item, index) => {
      context.textAlign = index === 0 ? "left" : index === 1 ? "center" : "right";
      context.fillStyle = index === 1 ? "#dceaff" : "rgba(238, 247, 255, 0.92)";
      const x = index === 0
        ? padding
        : index === 1
          ? canvas.width / 2
          : canvas.width - padding;
      context.fillText(item, x, baseline);
    });
    context.textAlign = "start";
  }

  return { sun, moon, phase };
}

function requestPreview() {
  const requestId = ++previewRequest;
  window.requestAnimationFrame(() => {
    if (!previewSources || requestId !== previewRequest) {
      return;
    }
    const date = new Date(elements.startTime.value);
    if (Number.isNaN(date.getTime())) {
      return;
    }
    const layout = createMapLayout(elements.canvas.width, elements.canvas.height);
    const { sun, moon, phase } = paintFrame(
      previewContext,
      elements.canvas,
      date,
      previewSources,
      layout,
      elements.showTimestamp.checked,
      Number(elements.twilight.value),
    );
    elements.previewCaption.textContent =
      `${formatUtc(date)} · Sun zenith ${formatZenithCoordinates(sun)} · ` +
      `Moon zenith ${formatZenithCoordinates(moon)} · ${phase.name}, ` +
      `${(phase.illuminatedFraction * 100).toFixed(1)}% illuminated`;
  });
}

function getSequenceSettings() {
  const start = new Date(elements.startTime.value);
  const durationHours = Number(elements.durationHours.value);
  const intervalMinutes = Number(elements.intervalMinutes.value);
  const [width, height] = elements.resolution.value.split("x").map(Number);
  const frameCount = Math.ceil((durationHours * 60) / intervalMinutes);

  if (
    Number.isNaN(start.getTime()) ||
    !Number.isFinite(durationHours) ||
    !Number.isFinite(intervalMinutes) ||
    durationHours <= 0 ||
    intervalMinutes <= 0
  ) {
    throw new Error("Enter a valid start time, duration, and frame interval.");
  }
  if (frameCount > MAX_FRAMES) {
    throw new Error(`This sequence would create ${frameCount} frames. The maximum is ${MAX_FRAMES}.`);
  }

  return {
    start,
    durationHours,
    intervalMinutes,
    width,
    height,
    frameCount,
    format: elements.format.value,
    twilightDegrees: Number(elements.twilight.value),
    showTimestamp: elements.showTimestamp.checked,
  };
}

function updateSummary() {
  try {
    const settings = getSequenceSettings();
    elements.frameCount.textContent = settings.frameCount.toLocaleString();
    elements.sequenceSpan.textContent =
      `${settings.durationHours.toLocaleString()} ${settings.durationHours === 1 ? "hour" : "hours"}`;
    elements.generateButton.disabled = false;
  } catch (error) {
    elements.frameCount.textContent = "—";
    elements.sequenceSpan.textContent = "—";
    elements.generateButton.disabled = true;
    setStatus(error.message, true);
  }
}

function setStatus(message, isError = false) {
  elements.statusMessage.textContent = message;
  elements.statusMessage.classList.toggle("error", isError);
}

function setGenerating(isGenerating) {
  for (const control of elements.form.querySelectorAll("input, select, button")) {
    control.disabled = isGenerating;
  }
  elements.cancelButton.hidden = !isGenerating;
  elements.cancelButton.disabled = false;
  elements.progressRegion.hidden = !isGenerating;
}

function updateProgress(completed, total) {
  const percent = Math.round((completed / total) * 100);
  elements.progressLabel.textContent = `Writing frame ${completed.toLocaleString()} of ${total.toLocaleString()}`;
  elements.progressPercent.textContent = `${percent}%`;
  elements.progressBar.value = percent;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("The browser could not encode this frame."));
      }
    }, type, quality);
  });
}

function fileTimestamp(date) {
  return date.toISOString().replace(/[-:]/g, "").slice(0, 13);
}

function clearDownload() {
  if (downloadUrl) {
    URL.revokeObjectURL(downloadUrl);
    downloadUrl = "";
  }
  elements.downloadLink.hidden = true;
  elements.downloadLink.removeAttribute("download");
  elements.downloadLink.href = "#";
}

function prepareDownload(blob, filename) {
  clearDownload();
  downloadUrl = URL.createObjectURL(blob);
  elements.downloadLink.href = downloadUrl;
  elements.downloadLink.download = filename;
  elements.downloadLink.textContent = `Download ${filename}`;
  elements.downloadLink.hidden = false;
}

async function generateSequence(event) {
  event?.preventDefault();
  setStatus("");
  clearDownload();
  saveSettings();

  let settings;
  try {
    settings = getSequenceSettings();
  } catch (error) {
    setStatus(error.message, true);
    return;
  }

  generationCancelled = false;
  sessionStorage.setItem(EXPORT_IN_PROGRESS_KEY, "true");
  setGenerating(true);
  updateProgress(0, settings.frameCount);

  let currentFilename = "";
  try {
    const folderName = `geochron-${fileTimestamp(settings.start)}`;
    elements.progressLabel.textContent = "Preparing source imagery…";
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    const layout = createMapLayout(settings.width, settings.height);
    const sources = prepareSourceData(layout.width, layout.height);
    const zip = new ZipBuilder();
    renderCanvas.width = settings.width;
    renderCanvas.height = settings.height;

    for (let index = 0; index < settings.frameCount; index += 1) {
      if (generationCancelled) {
        setStatus(`Generation stopped after ${index.toLocaleString()} frames. Completed files remain in ${folderName}.`);
        return;
      }

      const date = new Date(
        settings.start.getTime() + index * settings.intervalMinutes * 60_000,
      );
      elements.progressLabel.textContent =
        `Rendering frame ${(index + 1).toLocaleString()} of ${settings.frameCount.toLocaleString()}`;
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      paintFrame(
        renderContext,
        renderCanvas,
        date,
        sources,
        layout,
        settings.showTimestamp,
        settings.twilightDegrees,
      );

      const mimeType = settings.format === "png" ? "image/png" : "image/jpeg";
      const extension = settings.format === "png" ? "png" : "jpg";
      const blob = await canvasToBlob(renderCanvas, mimeType, 0.92);
      currentFilename = `earth-${String(index + 1).padStart(4, "0")}-${fileTimestamp(date)}.${extension}`;
      elements.progressLabel.textContent =
        `Packing frame ${(index + 1).toLocaleString()} of ${settings.frameCount.toLocaleString()}`;
      await zip.addFile(currentFilename, blob, date);
      updateProgress(index + 1, settings.frameCount);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    elements.progressLabel.textContent = "ZIP ready to download";
    const zipFilename = `${folderName}.zip`;
    prepareDownload(zip.build(), zipFilename);
    setStatus(
      `Finished packing ${settings.frameCount.toLocaleString()} wallpapers. Click Download ZIP, then extract ${zipFilename} before selecting it for your slideshow.`,
    );
  } catch (error) {
    const fileContext = currentFilename ? ` while packing ${currentFilename}` : "";
    setStatus(`Generation failed${fileContext}: ${error.message}`, true);
  } finally {
    sessionStorage.removeItem(EXPORT_IN_PROGRESS_KEY);
    setGenerating(false);
    updateSummary();
  }
}

async function initialize() {
  if (!restoreSettings()) {
    elements.startTime.value = toLocalDateTimeValue(roundToMinute(new Date()));
    saveSettings();
  }
  updateSummary();
  if (sessionStorage.getItem(EXPORT_IN_PROGRESS_KEY)) {
    sessionStorage.removeItem(EXPORT_IN_PROGRESS_KEY);
    setStatus(
      "The previous export was interrupted by a page reload. Your settings were restored; start the ZIP generation again.",
      true,
    );
  }

  try {
    [dayImage, nightImage] = await Promise.all([
      loadImage(DAY_IMAGE_URL),
      loadImage(NIGHT_IMAGE_URL),
    ]);
    const layout = createMapLayout(elements.canvas.width, elements.canvas.height);
    previewSources = prepareSourceData(layout.width, layout.height);
    elements.loadingOverlay.hidden = true;
    requestPreview();
  } catch (error) {
    elements.loadingOverlay.textContent = error.message;
    setStatus("Start a local web server in this folder so the browser can load the source imagery.", true);
  }
}

elements.form.addEventListener("submit", (event) => event.preventDefault());
elements.generateButton.addEventListener("click", generateSequence);
elements.cancelButton.addEventListener("click", () => {
  generationCancelled = true;
  elements.cancelButton.disabled = true;
  elements.progressLabel.textContent = "Stopping after the current frame…";
});
elements.nowButton.addEventListener("click", () => {
  setStatus("");
  elements.startTime.value = toLocalDateTimeValue(roundToMinute(new Date()));
  saveSettings();
  updateSummary();
  requestPreview();
});

for (const input of [
  elements.startTime,
  elements.durationHours,
  elements.intervalMinutes,
  elements.resolution,
  elements.format,
  elements.twilight,
  elements.showTimestamp,
]) {
  input.addEventListener("input", () => {
    setStatus("");
    saveSettings();
    updateSummary();
    requestPreview();
  });
}

window.addEventListener("pagehide", saveSettings);

initialize();
