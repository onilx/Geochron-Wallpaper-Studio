const cities = [
  ['Los Angeles', 'America/Los_Angeles'],
  ['New York', 'America/New_York'],
  ['London', 'Europe/London'],
  ['Tokyo', 'Asia/Tokyo'],
  ['Sydney', 'Australia/Sydney'],
];

export function drawWallpaper(canvas, date) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser does not support canvas rendering.');
  const width = canvas.width;
  const height = canvas.height;
  ctx.save();
  ctx.scale(width / 1920, height / 1080);
  ctx.fillStyle = '#0b1422';
  ctx.fillRect(0, 0, 1920, 1080);

  ctx.fillStyle = '#5dddc7';
  ctx.font = '24px sans-serif';
  ctx.fillText('G E O C H R O N   /   W O R L D   C L O C K', 100, 90);
  ctx.fillStyle = '#e7edf5';
  ctx.font = 'bold 112px sans-serif';
  ctx.fillText(new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }).format(date), 100, 230);
  ctx.fillStyle = '#aabbd0';
  ctx.font = '28px sans-serif';
  ctx.fillText(new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date), 104, 285);
  ctx.fillText(`UTC ${date.toISOString().slice(11, 16)}  ·  Local ${Intl.DateTimeFormat().resolvedOptions().timeZone}`, 104, 332);

  // Approximate solar declination and subsolar longitude for a daylight chart.
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000;
  const declination = 23.44 * Math.sin(2 * Math.PI * (day - 80) / 365.2422) * Math.PI / 180;
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60;
  const sunLongitude = (12 - utcHours) * 15;
  const map = { x: 100, y: 400, width: 1720, height: 420 };
  for (let y = 0; y < map.height; y += 6) {
    const latitude = (90 - y / map.height * 180) * Math.PI / 180;
    for (let x = 0; x < map.width; x += 6) {
      const longitude = x / map.width * 360 - 180;
      const light = Math.sin(latitude) * Math.sin(declination)
        + Math.cos(latitude) * Math.cos(declination) * Math.cos((longitude - sunLongitude) * Math.PI / 180);
      const daylight = Math.max(0, Math.min(1, (light + 0.12) / 0.3));
      ctx.fillStyle = `rgb(${Math.round(15 + daylight * 16)}, ${Math.round(30 + daylight * 75)}, ${Math.round(50 + daylight * 62)})`;
      ctx.fillRect(map.x + x, map.y + y, Math.min(6, map.width - x), Math.min(6, map.height - y));
    }
  }
  ctx.strokeStyle = '#aabbd044';
  ctx.lineWidth = 1;
  for (let longitude = -180; longitude <= 180; longitude += 30) {
    const x = map.x + (longitude + 180) / 360 * map.width;
    ctx.beginPath();
    ctx.moveTo(x, map.y);
    ctx.lineTo(x, map.y + map.height);
    ctx.stroke();
  }
  for (let latitude = -90; latitude <= 90; latitude += 30) {
    const y = map.y + (90 - latitude) / 180 * map.height;
    ctx.beginPath();
    ctx.moveTo(map.x, y);
    ctx.lineTo(map.x + map.width, y);
    ctx.stroke();
  }
  ctx.font = '20px sans-serif';
  ctx.fillStyle = '#aabbd0';
  ctx.fillText('180° W', 100, 855);
  ctx.fillText('0° · PRIME MERIDIAN', 855, 855);
  ctx.fillText('180° E', 1735, 855);
  ctx.fillText('SOLAR DAYLIGHT / NIGHT · APPROXIMATE', 100, 380);

  cities.forEach(([name, timeZone], index) => {
    const x = 100 + index * 350;
    ctx.fillStyle = '#aabbd0';
    ctx.font = '24px sans-serif';
    ctx.fillText(name.toUpperCase(), x, 935);
    ctx.fillStyle = '#e7edf5';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date), x, 995);
  });
  ctx.restore();
}
