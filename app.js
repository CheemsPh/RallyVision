const $ = (id) => document.getElementById(id);
const video = $('video');
const stage = $('videoStage');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const speedChart = $('speedChart');
const chartCtx = speedChart.getContext('2d');

let currentFileUrl = null;
let currentVideoFile = null;
let rafId = null;
let lastDrawTime = 0;
let lastFrameClock = 0;
let fpsEstimate = 30;
let backendReady = false;
let analysisBusy = false;
let manualMode = false;
let calibrationMode = false;
let calibrationPoints = [];
let calibration = null; // meters per source pixel
let showTrail = true;
let shuttlePoints = [];
let computedSegments = [];
let toastTimer = null;
let maxSpeedKmh = 0;
let maxSpeedPx = 0;
let lastMeasuredSpeed = null;
let totalDistancePx = 0;
let totalDistanceMeters = 0;
const TRACKNET_API = 'http://127.0.0.1:8000';

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function setSystemStatus(text, active = false) {
  $('systemStatus').textContent = text;
  document.querySelector('.status-dot').style.background = active ? '#8ce5a0' : '#667387';
}

function setDetectorStatus(text, active = false, warning = false) {
  $('modelState').innerHTML = `<span class="tiny-dot" style="background:${warning ? '#ffb45c' : active ? '#8ce5a0' : '#77869a'}"></span> ${text}`;
}

function resizeOverlay() {
  if (!video.videoWidth || !video.videoHeight) return;
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  $('videoResolution').textContent = `${video.videoWidth} × ${video.videoHeight}`;
  stage.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
  drawOverlay();
}

function resetAnalysis() {
  shuttlePoints = [];
  computedSegments = [];
  maxSpeedKmh = 0;
  maxSpeedPx = 0;
  lastMeasuredSpeed = null;
  totalDistancePx = 0;
  totalDistanceMeters = 0;
  calibration = null;
  calibrationMode = false;
  manualMode = false;
  calibrationPoints = [];
  stage.classList.remove('calibrate-mode', 'shuttle-mode');
  $('calibrationState').textContent = 'Chưa hiệu chuẩn · Hiển thị px/s';
  $('manualState').textContent = 'Chế độ thủ công đang tắt';
  $('manualModeBtn').textContent = '＋  ĐÁNH DẤU CẦU THỦ CÔNG';
  $('autoTrackBtn').innerHTML = '<span>◎</span> PHÂN TÍCH BẰNG TRACKNETV3';
  $('autoTrackBtn').disabled = !video.src || analysisBusy;
  $('manualModeBtn').disabled = !video.src;
  $('calibrateBtn').disabled = !video.src;
  $('exportBtn').disabled = !video.src;
  $('undoPointBtn').disabled = true;
  $('hudLeft').hidden = true;
  $('hudRight').hidden = true;
  $('metricShuttle').innerHTML = '-- <small>px/s</small>';
  $('metricShuttleCaption').textContent = 'Chưa có quỹ đạo cầu';
  $('metricMaxSpeed').innerHTML = '-- <small>px/s</small>';
  $('metricMaxSpeedCaption').textContent = 'Chưa có dữ liệu tốc độ';
  $('metricDetectionCount').textContent = '0';
  $('metricDistance').innerHTML = '-- <small>m</small>';
  $('metricDistanceCaption').textContent = 'Tổng quãng đường ước tính';
  $('hudDetectionCount').textContent = '0';
  $('hudShuttleSpeed').textContent = '--';
  $('detectionLog').innerHTML = '<tr><td colspan="4" class="log-empty">Chưa có điểm cầu nào.</td></tr>';
  $('chartEmpty').hidden = false;
  $('seekBar').value = '0';
  setDetectorStatus(backendReady ? 'TrackNetV3 đã sẵn sàng' : 'Backend TrackNetV3 chưa kết nối', backendReady, !backendReady);
  drawOverlay();
  drawSpeedChart();
}

$('videoInput').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('video/')) {
    toast('Vui lòng chọn một tệp video.');
    return;
  }
  currentVideoFile = file;
  if (currentFileUrl) URL.revokeObjectURL(currentFileUrl);
  currentFileUrl = URL.createObjectURL(file);
  video.src = currentFileUrl;
  video.load();
  $('fileMeta').textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
  $('videoTag').textContent = 'VIDEO LOADED';
  $('uploadCard').querySelector('strong').textContent = 'Đã chọn video';
  stage.classList.add('has-video');
  $('playBtn').disabled = false;
  $('backFrameBtn').disabled = false;
  $('forwardFrameBtn').disabled = false;
  $('seekBar').disabled = false;
  $('autoTrackBtn').disabled = false;
  $('calibrateBtn').disabled = false;
  $('manualModeBtn').disabled = false;
  $('exportBtn').disabled = false;
  $('emptyUploadBtn').textContent = '↑  CHỌN VIDEO KHÁC';
  video.pause();
  stopLoop();
  resetAnalysis();
  setSystemStatus('VIDEO READY');
});

$('emptyUploadBtn').addEventListener('click', () => $('videoInput').click());
video.addEventListener('loadedmetadata', () => {
  resizeOverlay();
  $('durationTime').textContent = fmtTime(video.duration);
  $('fpsLabel').textContent = `${fpsEstimate} FPS`;
});
video.addEventListener('play', () => {
  $('playBtn').textContent = 'Ⅱ';
  startLoop();
});
video.addEventListener('pause', () => {
  $('playBtn').textContent = '▶';
});
video.addEventListener('ended', () => {
  $('playBtn').textContent = '▶';
});
video.addEventListener('timeupdate', () => {
  $('currentTime').textContent = fmtTime(video.currentTime);
  updateCurrentSpeedDisplay();
  if (Number.isFinite(video.duration) && !$('seekBar').matches(':active')) {
    $('seekBar').value = String(video.currentTime / video.duration * 1000);
  }
});
video.addEventListener('seeked', drawOverlay);

$('playBtn').addEventListener('click', async () => {
  if (video.paused) {
    try { await video.play(); }
    catch { toast('Không thể phát video này.'); }
  } else video.pause();
});
$('seekBar').addEventListener('input', () => {
  if (Number.isFinite(video.duration)) video.currentTime = Number($('seekBar').value) / 1000 * video.duration;
});

function stepFrame(delta) {
  if (!video.videoWidth) return;
  video.pause();
  const fps = fpsEstimate || 30;
  video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta / fps));
}
$('backFrameBtn').addEventListener('click', () => stepFrame(-1));
$('forwardFrameBtn').addEventListener('click', () => stepFrame(1));
window.addEventListener('keydown', (event) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (event.key === ',' || event.key === '<') stepFrame(-1);
  if (event.key === '.' || event.key === '>') stepFrame(1);
  if (event.code === 'Space' && video.src) {
    event.preventDefault();
    $('playBtn').click();
  }
});

async function checkTrackNetBackend() {
  try {
    const response = await fetch(`${TRACKNET_API}/health`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const status = await response.json();
    backendReady = Boolean(status.ready);
    if (backendReady) {
      setDetectorStatus('TrackNetV3 + InpaintNet đã sẵn sàng', true);
    } else {
      const message = status.message || 'Thiếu mã nguồn hoặc checkpoint mô hình';
      setDetectorStatus(`Backend có kết nối nhưng chưa sẵn sàng: ${message}`, false, true);
    }
  } catch {
    backendReady = false;
    setDetectorStatus('Chưa kết nối Python backend · chạy run_tracknet_server.bat', false, true);
  }
  $('autoTrackBtn').disabled = !video.src || analysisBusy;
}

async function runTrackNetAnalysis() {
  if (!currentVideoFile || analysisBusy) return;
  analysisBusy = true;
  $('autoTrackBtn').disabled = true;
  $('autoTrackBtn').innerHTML = '<span>◌</span> ĐANG PHÂN TÍCH…';
  $('videoTag').textContent = 'TRACKNETV3 RUNNING';
  $('hudLeft').hidden = false;
  $('hudRight').hidden = false;
  setDetectorStatus('Đang gửi video tới mô hình TrackNetV3 trên máy này…', true);
  setSystemStatus('TRACKNETV3 ANALYZING', true);

  try {
    const form = new FormData();
    form.append('file', currentVideoFile, currentVideoFile.name);
    const response = await fetch(`${TRACKNET_API}/analyze`, { method: 'POST', body: form });
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error(`Backend trả về phản hồi không hợp lệ (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(payload.detail || payload.message || `Lỗi backend HTTP ${response.status}`);

    const fps = Number(payload.fps) > 0 ? Number(payload.fps) : fpsEstimate || 30;
    const points = (payload.points || [])
      .filter(p => Number(p.visibility) > 0 && Number(p.x) > 0 && Number(p.y) > 0)
      .map(p => ({
        x: Number(p.x),
        y: Number(p.y),
        time: Number(p.frame) / fps,
        frame: Number(p.frame),
        source: 'tracknet',
        confidence: null,
        area: 0
      }))
      .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.time))
      .sort((a, b) => a.time - b.time);

    shuttlePoints = points;
    fpsEstimate = fps;
    $('fpsLabel').textContent = `${fps.toFixed(2)} FPS`;
    $('metricDetectionCount').textContent = String(points.length);
    $('videoTag').textContent = 'TRACKNETV3 COMPLETE';
    $('hudLeft').hidden = false;
    $('hudRight').hidden = false;
    updateMeasurements();
    video.pause();
    video.currentTime = 0;
    updateCurrentSpeedDisplay();
    drawOverlay();

    if (points.length) {
      setDetectorStatus(`TrackNetV3 hoàn tất · ${points.length.toLocaleString('vi-VN')} vị trí cầu`, true);
      setSystemStatus('AI ANALYSIS COMPLETE', true);
      toast(`Đã phân tích xong: ${points.length} vị trí cầu. Nhấn Play để xem quỹ đạo.`);
    } else {
      setDetectorStatus('Mô hình không tìm được điểm cầu nào trong video này', false, true);
      setSystemStatus('NO SHUTTLE DETECTED');
      toast('Không tìm thấy cầu. Có thể cần tinh chỉnh hoặc huấn luyện thêm trên video của bạn.');
    }
  } catch (error) {
    console.error(error);
    const msg = error?.message || 'Không thể chạy TrackNetV3.';
    setDetectorStatus(msg, false, true);
    setSystemStatus('TRACKNETV3 ERROR');
    toast(msg.length > 120 ? `${msg.slice(0, 117)}…` : msg);
  } finally {
    analysisBusy = false;
    $('autoTrackBtn').disabled = !video.src;
    $('autoTrackBtn').innerHTML = '<span>◎</span> PHÂN TÍCH LẠI BẰNG TRACKNETV3';
  }
}

$('autoTrackBtn').addEventListener('click', runTrackNetAnalysis);

function startLoop() {
  if (rafId) return;
  const tick = (now) => {
    rafId = requestAnimationFrame(tick);
    if (!video.videoWidth || video.readyState < 2) return;
    if (now - lastDrawTime > 25) {
      drawOverlay();
      lastDrawTime = now;
    }
    if (video.currentTime !== lastFrameClock) {
      const dt = Math.abs(video.currentTime - lastFrameClock);
      if (dt > 0 && dt < 0.2) {
        fpsEstimate = Math.max(1, Math.round(1 / dt));
        if (!shuttlePoints.length) $('fpsLabel').textContent = `${fpsEstimate} FPS`;
      }
      lastFrameClock = video.currentTime;
    }
  };
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function addShuttlePoint(point) {
  const sameFrameIndex = shuttlePoints.findIndex(p => Math.abs(p.time - point.time) < 0.012);
  if (sameFrameIndex >= 0) {
    if (point.source === 'manual') shuttlePoints[sameFrameIndex] = point;
    else if (shuttlePoints[sameFrameIndex].source === 'manual') return;
    else shuttlePoints[sameFrameIndex] = point;
  } else {
    shuttlePoints.push(point);
  }
  shuttlePoints.sort((a, b) => a.time - b.time);
  if (shuttlePoints.length > 2400) shuttlePoints.splice(0, shuttlePoints.length - 2400);
  updateMeasurements();
  drawOverlay();
}

function getSegmentMeasurements() {
  const segments = [];
  for (let i = 1; i < shuttlePoints.length; i++) {
    const a = shuttlePoints[i - 1];
    const b = shuttlePoints[i];
    const dt = b.time - a.time;
    if (dt <= 0.001 || dt > 0.45) continue;
    const px = Math.hypot(b.x - a.x, b.y - a.y);
    const pxPerSec = px / dt;
    const kmh = calibration ? pxPerSec * calibration * 3.6 : null;
    if (kmh !== null && kmh > 650) continue; // likely a false detection jump, not a shuttle speed
    segments.push({ time: b.time, pxPerSec, kmh, distancePx: px, distanceMeters: calibration ? px * calibration : null });
  }
  return segments;
}

function updateMeasurements() {
  const segments = getSegmentMeasurements();
  computedSegments = segments;
  $('chartUnit').textContent = calibration ? 'KM/H' : 'PX/S';
  const latest = segments[segments.length - 1] || null;
  maxSpeedKmh = 0;
  maxSpeedPx = 0;
  totalDistancePx = 0;
  totalDistanceMeters = 0;
  for (const s of segments) {
    maxSpeedPx = Math.max(maxSpeedPx, s.pxPerSec);
    if (s.kmh !== null) maxSpeedKmh = Math.max(maxSpeedKmh, s.kmh);
    totalDistancePx += s.distancePx;
    if (s.distanceMeters !== null) totalDistanceMeters += s.distanceMeters;
  }
  lastMeasuredSpeed = latest;
  $('metricDetectionCount').textContent = String(shuttlePoints.length);
  $('hudDetectionCount').textContent = String(shuttlePoints.length);
  $('undoPointBtn').disabled = shuttlePoints.length === 0;
  if (latest) {
    const value = latest.kmh !== null ? latest.kmh : latest.pxPerSec;
    const unit = latest.kmh !== null ? 'km/h' : 'px/s';
    $('metricShuttle').innerHTML = `${value.toFixed(1)} <small>${unit}</small>`;
    $('metricShuttleCaption').textContent = `Frame ${fmtTime(latest.time)} · ${latest.kmh !== null ? 'đã hiệu chuẩn' : 'chưa hiệu chuẩn'}`;
    $('hudShuttleSpeed').textContent = value.toFixed(1);
    $('hudSpeedUnit').textContent = latest.kmh !== null ? 'KM/H · EST.' : 'PX/S';
  } else {
    $('metricShuttle').innerHTML = `-- <small>${calibration ? 'km/h' : 'px/s'}</small>`;
    $('metricShuttleCaption').textContent = 'Cần ít nhất 2 vị trí cầu khác thời điểm';
    $('hudShuttleSpeed').textContent = '--';
    $('hudSpeedUnit').textContent = calibration ? 'KM/H · EST.' : 'PX/S';
  }
  if (calibration) {
    $('metricMaxSpeed').innerHTML = `${maxSpeedKmh ? maxSpeedKmh.toFixed(1) : '--'} <small>km/h</small>`;
    $('metricMaxSpeedCaption').textContent = maxSpeedKmh ? 'Cao nhất trong các đoạn đã đo' : 'Chưa có đoạn tốc độ hợp lệ';
    $('metricDistance').innerHTML = `${totalDistanceMeters.toFixed(2)} <small>m</small>`;
    $('metricDistanceCaption').textContent = 'Quãng đường 2D ước tính';
  } else {
    $('metricMaxSpeed').innerHTML = `${maxSpeedPx ? maxSpeedPx.toFixed(0) : '--'} <small>px/s</small>`;
    $('metricMaxSpeedCaption').textContent = 'Cần hiệu chuẩn để đổi sang km/h';
    $('metricDistance').innerHTML = `${(totalDistancePx / 1000).toFixed(2)} <small>kpx</small>`;
    $('metricDistanceCaption').textContent = 'Quãng đường trong ảnh';
  }
  renderDetectionLog(segments);
  drawSpeedChart(segments);
  updateCurrentSpeedDisplay();
}

function updateCurrentSpeedDisplay() {
  let current = null;
  for (let i = computedSegments.length - 1; i >= 0; i--) {
    if (computedSegments[i].time <= video.currentTime + 0.04) { current = computedSegments[i]; break; }
  }
  if (!current) {
    $('metricShuttle').innerHTML = `-- <small>${calibration ? 'km/h' : 'px/s'}</small>`;
    $('metricShuttleCaption').textContent = 'Chưa có tốc độ tại thời điểm này';
    $('hudShuttleSpeed').textContent = '--';
    $('hudSpeedUnit').textContent = calibration ? 'KM/H · EST.' : 'PX/S';
    return;
  }
  const value = current.kmh !== null ? current.kmh : current.pxPerSec;
  const unit = current.kmh !== null ? 'km/h' : 'px/s';
  $('metricShuttle').innerHTML = `${value.toFixed(1)} <small>${unit}</small>`;
  $('metricShuttleCaption').textContent = `Tại ${fmtTime(current.time)} · ${current.kmh !== null ? 'đã hiệu chuẩn' : 'chưa hiệu chuẩn'}`;
  $('hudShuttleSpeed').textContent = value.toFixed(1);
  $('hudSpeedUnit').textContent = current.kmh !== null ? 'KM/H · EST.' : 'PX/S';
}

function renderDetectionLog(segments) {
  const recent = shuttlePoints.slice(-8).reverse();
  if (!recent.length) {
    $('detectionLog').innerHTML = '<tr><td colspan="4" class="log-empty">Chưa có điểm cầu nào.</td></tr>';
    return;
  }
  $('detectionLog').innerHTML = recent.map(point => {
    const segment = segments.find(s => Math.abs(s.time - point.time) < 0.0001);
    const speedText = segment ? (segment.kmh !== null ? `${segment.kmh.toFixed(1)} km/h` : `${segment.pxPerSec.toFixed(0)} px/s`) : '—';
    const sourceLabel = point.source === 'manual' ? 'MANUAL' : 'TRACKNET';
    return `<tr><td>${fmtTime(point.time)}</td><td>${Math.round(point.x)}, ${Math.round(point.y)}</td><td><span class="source-pill ${point.source}">${sourceLabel}</span></td><td>${speedText}</td></tr>`;
  }).join('');
}

function drawSpeedChart(segments = getSegmentMeasurements()) {
  const w = speedChart.width;
  const h = speedChart.height;
  chartCtx.clearRect(0, 0, w, h);
  chartCtx.fillStyle = '#0a1422';
  chartCtx.fillRect(0, 0, w, h);
  const left = 48, right = 14, top = 16, bottom = 30;
  const chartW = w - left - right;
  const chartH = h - top - bottom;
  chartCtx.strokeStyle = 'rgba(130,149,170,.16)';
  chartCtx.lineWidth = 1;
  chartCtx.font = '11px "DM Mono", monospace';
  chartCtx.fillStyle = '#71839a';
  for (let i = 0; i <= 4; i++) {
    const y = top + chartH * i / 4;
    chartCtx.beginPath(); chartCtx.moveTo(left, y); chartCtx.lineTo(w - right, y); chartCtx.stroke();
    chartCtx.textAlign = 'right';
    const maxVal = calibration ? Math.max(20, maxSpeedKmh * 1.15) : Math.max(500, maxSpeedPx * 1.15);
    chartCtx.fillText((maxVal * (1 - i / 4)).toFixed(0), left - 8, y + 4);
  }
  chartCtx.textAlign = 'left';
  chartCtx.fillStyle = '#71839a';
  chartCtx.fillText('SPEED', 8, 11);
  chartCtx.textAlign = 'right';
  chartCtx.fillText('TIME →', w - right, h - 7);
  if (!segments.length) {
    $('chartEmpty').hidden = false;
    return;
  }
  $('chartEmpty').hidden = true;
  const times = segments.map(s => s.time);
  const minT = Math.min(...times), maxT = Math.max(...times);
  const timeSpan = Math.max(0.1, maxT - minT);
  const maxVal = calibration ? Math.max(20, maxSpeedKmh * 1.15) : Math.max(500, maxSpeedPx * 1.15);
  chartCtx.beginPath();
  segments.forEach((s, i) => {
    const x = left + ((s.time - minT) / timeSpan) * chartW;
    const val = s.kmh !== null ? s.kmh : s.pxPerSec;
    const y = top + chartH - clamp(val / maxVal, 0, 1) * chartH;
    if (i === 0) chartCtx.moveTo(x, y); else chartCtx.lineTo(x, y);
  });
  chartCtx.strokeStyle = '#d9ff5a';
  chartCtx.lineWidth = 2.5;
  chartCtx.shadowColor = '#d9ff5a';
  chartCtx.shadowBlur = 8;
  chartCtx.stroke();
  chartCtx.shadowBlur = 0;
  if (segments.length) {
    const s = segments[segments.length - 1];
    const val = s.kmh !== null ? s.kmh : s.pxPerSec;
    const x = left + ((s.time - minT) / timeSpan) * chartW;
    const y = top + chartH - clamp(val / maxVal, 0, 1) * chartH;
    chartCtx.beginPath(); chartCtx.arc(x, y, 4, 0, Math.PI * 2);
    chartCtx.fillStyle = '#fff'; chartCtx.fill();
  }
}

function drawOverlay() {
  if (!overlay.width || !overlay.height) return;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const visibleHistory = shuttlePoints.filter(p => p.time <= video.currentTime + 0.02);
  const trajectoryPoints = visibleHistory.filter(p => p.source === 'tracknet');
  if (showTrail && trajectoryPoints.length > 1) {
    ctx.save();
    ctx.beginPath();
    let previous = null;
    for (const p of trajectoryPoints) {
      const gap = previous ? p.time - previous.time : Infinity;
      const jump = previous ? Math.hypot(p.x - previous.x, p.y - previous.y) : Infinity;
      // Break across long visibility gaps or physically implausible jumps.
      if (!previous || gap > 0.22 || jump > Math.hypot(overlay.width, overlay.height) * 0.23) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
      previous = p;
    }
    ctx.strokeStyle = '#d9ff5a';
    ctx.lineWidth = Math.max(2, overlay.width / 520);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.88;
    ctx.shadowColor = '#d9ff5a';
    ctx.shadowBlur = 9;
    ctx.stroke();
    ctx.restore();
  }

  // Render only actual model detections and user-corrected points, not predicted placeholders.
  const visiblePoints = visibleHistory.slice(-38);
  visiblePoints.forEach((p, index) => {
    const isLatest = index === visiblePoints.length - 1;
    const radius = isLatest ? Math.max(9, overlay.width / 95) : Math.max(2.5, overlay.width / 430);
    const color = p.source === 'manual' ? '#52d9e8' : '#fff36a';
    ctx.save();
    ctx.globalAlpha = isLatest ? 1 : 0.16 + index / visiblePoints.length * 0.40;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = isLatest ? 3 : 1.5;
    ctx.shadowColor = color;
    ctx.shadowBlur = isLatest ? 12 : 3;
    ctx.stroke();
    if (isLatest) {
      ctx.beginPath(); ctx.moveTo(p.x - radius * 1.6, p.y); ctx.lineTo(p.x + radius * 1.6, p.y);
      ctx.moveTo(p.x, p.y - radius * 1.6); ctx.lineTo(p.x, p.y + radius * 1.6);
      ctx.stroke();
      const label = p.source === 'manual' ? 'SHUTTLE · MANUAL' : 'SHUTTLE · TRACKNETV3';
      ctx.font = `bold ${Math.max(11, overlay.width / 95)}px "DM Mono", monospace`;
      const labelW = ctx.measureText(label).width + 14;
      const lx = clamp(p.x + radius + 8, 4, overlay.width - labelW - 4);
      const ly = clamp(p.y - radius - 25, 4, overlay.height - 24);
      ctx.fillStyle = 'rgba(5,12,20,.88)';
      ctx.fillRect(lx, ly, labelW, 21);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 7, ly + 14);
    }
    ctx.restore();
  });

  // Calibration endpoints and ruler.
  if (calibrationPoints.length) {
    ctx.save();
    ctx.fillStyle = '#d9ff5a'; ctx.strokeStyle = '#d9ff5a'; ctx.lineWidth = 2;
    calibrationPoints.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), p.x, p.y + 4); ctx.fillStyle = '#d9ff5a';
    });
    if (calibrationPoints.length === 2) {
      ctx.beginPath(); ctx.moveTo(calibrationPoints[0].x, calibrationPoints[0].y); ctx.lineTo(calibrationPoints[1].x, calibrationPoints[1].y); ctx.stroke();
    }
    ctx.restore();
  }
}

$('calibrateBtn').addEventListener('click', () => {
  if (!video.videoWidth) return;
  if (calibrationMode) {
    calibrationMode = false;
    stage.classList.remove('calibrate-mode');
    $('calibrateBtn').textContent = '⌖  CHỌN 2 ĐIỂM TRÊN SÂN';
    $('stageHint').hidden = true;
    return;
  }
  manualMode = false;
  stage.classList.remove('shuttle-mode');
  $('manualModeBtn').textContent = '＋  ĐÁNH DẤU CẦU THỦ CÔNG';
  $('manualState').textContent = 'Chế độ thủ công đang tắt';
  calibrationMode = true;
  calibrationPoints = [];
  stage.classList.add('calibrate-mode');
  $('calibrateBtn').textContent = 'ĐANG CHỌN ĐIỂM · NHẤN ĐỂ HỦY';
  $('stageHint').textContent = '⌖ Nhấp điểm thứ nhất và thứ hai trên sân';
  $('stageHint').hidden = false;
  drawOverlay();
});

$('manualModeBtn').addEventListener('click', () => {
  if (!video.videoWidth) return;
  manualMode = !manualMode;
  calibrationMode = false;
  stage.classList.remove('calibrate-mode');
  $('calibrateBtn').textContent = calibration ? '✓  HIỆU CHUẨN LẠI' : '⌖  CHỌN 2 ĐIỂM TRÊN SÂN';
  if (manualMode) {
    stage.classList.add('shuttle-mode');
    $('manualModeBtn').textContent = '✓  ĐANG ĐÁNH DẤU · NHẤN ĐỂ TẮT';
    $('manualState').textContent = 'Nhấp vào tâm quả cầu trên video';
    $('stageHint').textContent = '● Nhấp đúng vào vị trí quả cầu';
    $('stageHint').hidden = false;
  } else {
    stage.classList.remove('shuttle-mode');
    $('manualModeBtn').textContent = '＋  ĐÁNH DẤU CẦU THỦ CÔNG';
    $('manualState').textContent = 'Chế độ thủ công đang tắt';
    $('stageHint').hidden = true;
  }
});

overlay.addEventListener('click', (event) => {
  if (!calibrationMode && !manualMode) return;
  const rect = overlay.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * overlay.width;
  const y = (event.clientY - rect.top) / rect.height * overlay.height;
  if (calibrationMode) {
    calibrationPoints.push({ x, y });
    if (calibrationPoints.length === 2) {
      const px = Math.hypot(calibrationPoints[1].x - calibrationPoints[0].x, calibrationPoints[1].y - calibrationPoints[0].y);
      const meters = Number($('calibrationMeters').value);
      if (!meters || meters <= 0 || px < 5) {
        calibrationPoints = [];
        toast('Nhập khoảng cách hợp lệ và chọn lại hai điểm.');
      } else {
        calibration = meters / px;
        calibrationMode = false;
        stage.classList.remove('calibrate-mode');
        $('calibrateBtn').textContent = '✓  HIỆU CHUẨN LẠI';
        $('stageHint').hidden = true;
        $('calibrationState').textContent = `Đã hiệu chuẩn · ${calibration.toFixed(5)} m/px · ${meters} m`;
        toast('Đã hiệu chuẩn. Tốc độ sẽ hiển thị theo km/h.');
        updateMeasurements();
      }
    }
  } else if (manualMode) {
    addShuttlePoint({ x, y, time: video.currentTime, source: 'manual', confidence: 1, area: 0 });
    $('manualState').textContent = `Đã đánh dấu tại ${fmtTime(video.currentTime)}`;
  }
  drawOverlay();
});

$('undoPointBtn').addEventListener('click', () => {
  if (!shuttlePoints.length) return;
  shuttlePoints.pop();
  // Rebuild measurement state from the remaining points.
  updateMeasurements();
  drawOverlay();
  toast('Đã hoàn tác điểm cầu cuối.');
});

$('trailToggle').addEventListener('click', () => {
  showTrail = !showTrail;
  $('trailToggle').classList.toggle('on', showTrail);
  drawOverlay();
});

$('exportBtn').addEventListener('click', () => {
  const segments = getSegmentMeasurements();
  const rows = [['time_seconds', 'x_px', 'y_px', 'source', 'manual_confidence', 'speed_kmh', 'speed_px_s', 'segment_distance_m']];
  shuttlePoints.forEach(point => {
    const segment = segments.find(s => Math.abs(s.time - point.time) < 0.0001);
    rows.push([
      point.time.toFixed(4), point.x.toFixed(1), point.y.toFixed(1), point.source,
      point.source === 'manual' ? '1.00' : '',
      segment?.kmh !== null && segment?.kmh !== undefined ? segment.kmh.toFixed(2) : '',
      segment ? segment.pxPerSec.toFixed(2) : '',
      segment?.distanceMeters !== null && segment?.distanceMeters !== undefined ? segment.distanceMeters.toFixed(3) : ''
    ]);
  });
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'rallyvision-shuttle-tracking.csv'; a.click();
  URL.revokeObjectURL(url);
});

$('resetBtn').addEventListener('click', () => {
  video.pause();
  stopLoop();
  resetAnalysis();
  $('videoTag').textContent = video.src ? 'VIDEO LOADED' : 'NO SIGNAL';
  setSystemStatus(video.src ? 'VIDEO READY' : 'CHƯA CÓ VIDEO');
  toast('Đã xóa dữ liệu tracking cầu.');
});

checkTrackNetBackend();

window.addEventListener('resize', drawOverlay);
