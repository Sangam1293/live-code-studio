(() => {
  'use strict';

  // DOM References
  const appEl = document.getElementById('app');
  const codeCanvas = document.getElementById('codeCanvas');
  const codeCtx = codeCanvas.getContext('2d', { willReadFrequently: false });
  const sourceVideo = document.getElementById('sourceVideo');
  const sourceImage = document.getElementById('sourceImage');

  const statusText = document.getElementById('statusText');
  const btnDemo = document.getElementById('btnDemo');
  const btnWebcam = document.getElementById('btnWebcam');
  const pillVideo = document.getElementById('pillVideo');
  const pillImage = document.getElementById('pillImage');
  const videoInput = document.getElementById('videoInput');
  const imageInput = document.getElementById('imageInput');
  const anyMediaInput = document.getElementById('anyMediaInput');
  const uploadCta = document.getElementById('uploadCta');
  const ctaWebcamBtn = document.getElementById('ctaWebcamBtn');
  const ctaCloseBtn = document.getElementById('ctaCloseBtn');

  const btnPlayPause = document.getElementById('btnPlayPause');
  const playPauseIcon = document.getElementById('playPauseIcon');
  const playPauseLabel = document.getElementById('playPauseLabel');
  const btnRecord = document.getElementById('btnRecord');
  const recordLabel = document.getElementById('recordLabel');
  const btnSnapshot = document.getElementById('btnSnapshot');
  const btnHideUI = document.getElementById('btnHideUI');
  const restoreUIBtn = document.getElementById('restoreUIBtn');
  const btnFullscreen = document.getElementById('btnFullscreen');

  const videoTransport = document.getElementById('videoTransport');
  const seekBar = document.getElementById('seekBar');
  const currentTimeLabel = document.getElementById('currentTimeLabel');
  const durationLabel = document.getElementById('durationLabel');
  const chkLoop = document.getElementById('chkLoop');

  const codeModeSelect = document.getElementById('codeMode');
  const customTextGroup = document.getElementById('customTextGroup');
  const customTextInput = document.getElementById('customTextInput');
  const colorModeSelect = document.getElementById('colorMode');

  const densitySlider = document.getElementById('densitySlider');
  const densityVal = document.getElementById('densityVal');
  const brightnessSlider = document.getElementById('brightnessSlider');
  const brightnessVal = document.getElementById('brightnessVal');
  const contrastSlider = document.getElementById('contrastSlider');
  const contrastVal = document.getElementById('contrastVal');
  const bgTintSlider = document.getElementById('bgTintSlider');
  const bgTintVal = document.getElementById('bgTintVal');
  const paletteStrip = document.getElementById('paletteStrip');
  const readoutDot = document.getElementById('readoutDot');
  const readoutText = document.getElementById('readoutText');

  const chkDimGrid = document.getElementById('chkDimGrid');
  const chkAnimateChars = document.getElementById('chkAnimateChars');
  const chkMirror = document.getElementById('chkMirror');

  const dropOverlay = document.getElementById('dropOverlay');
  const toastEl = document.getElementById('toast');
  const presetChips = document.querySelectorAll('.preset-chip');
  const exportModal = document.getElementById('exportModal');
  const exportTitle = document.getElementById('exportTitle');
  const exportPreview = document.getElementById('exportPreview');
  const exportHint = document.getElementById('exportHint');
  const exportShareBtn = document.getElementById('exportShareBtn');
  const exportDownloadBtn = document.getElementById('exportDownloadBtn');
  const exportCloseBtn = document.getElementById('exportCloseBtn');

  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // Offscreen canvases for fast sampling & demo generation
  const sampleCanvas = document.createElement('canvas');
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  const demoCanvas = document.createElement('canvas');
  demoCanvas.width = 640;
  demoCanvas.height = 480;
  const demoCtx = demoCanvas.getContext('2d');

  // Character sets
  const ASCII_RAMP = ' .:-=+*#%@MW8B$';
  const CODE_SNIPPET =
    'const render=(frame)=>{let px=ctx.getImageData(0,0,w,h);for(let i=0;i<px.length;i+=4){drawGlyph(px[i],px[i+1],px[i+2]);}return true;}function liveCode(stream){if(!active)return;requestAnimationFrame(loop);}';
  const MATRIX_CHARS = '.:;+=*#%01{}[]()<>/\\$?@&';

  // State
  let sourceType = 'demo'; // 'demo' | 'webcam' | 'video' | 'image'
  let isPaused = false;
  let webcamStream = null;
  let activeObjectUrl = null;
  let isSeeking = false;

  // Grid & Glyph Atlas Cache
  let cols = Number(densitySlider.value);
  let rows = 60;
  let cellW = 8;
  let cellH = 14;
  let glyphCacheKey = '';
  let glyphMasks = new Map(); // char -> Uint8Array(cellW * cellH)
  let outputImageData = null;

  // FPS tracking
  let fpsCounter = 0;
  let lastFpsTime = performance.now();
  let currentFps = 60;
  let animTick = 0;
  let lastPaletteTime = 0;
  let latestSrcData = null;
  let hoverCell = null;

  // Recorder state
  let mediaRecorder = null;
  let recordedChunks = [];
  let recordStartTime = 0;
  let recordTimerInterval = null;

  // Toast helper
  let toastTimeout = null;
  function showToast(msg, duration = 3200) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, duration);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function setActiveSourcePill(type) {
    [btnDemo, btnWebcam, pillVideo, pillImage].forEach((b) => b.classList.remove('active'));
    if (type === 'demo') btnDemo.classList.add('active');
    if (type === 'webcam') btnWebcam.classList.add('active');
    if (type === 'video') pillVideo.classList.add('active');
    if (type === 'image') pillImage.classList.add('active');
    if (type !== 'demo') uploadCta.classList.add('hidden');
    videoTransport.classList.toggle('hidden', type !== 'video');
  }

  function stopWebcam() {
    if (webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop());
      webcamStream = null;
    }
  }

  function revokeActiveUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  }

  // Build crisp pre-rasterized alpha masks for characters
  function getUniqueCharsForMode() {
    const mode = codeModeSelect.value;
    if (mode === 'ascii') return ASCII_RAMP;
    if (mode === 'binary') return ' .01';
    if (mode === 'matrix') return MATRIX_CHARS;
    if (mode === 'code') return CODE_SNIPPET + ' .';
    if (mode === 'custom') {
      const txt = customTextInput.value || 'CODE ';
      return txt + ' .';
    }
    return ASCII_RAMP;
  }

  function ensureGlyphAtlas() {
    const mode = codeModeSelect.value;
    const customTxt = mode === 'custom' ? customTextInput.value : '';
    const key = `${cellW}x${cellH}|${mode}|${customTxt}`;
    if (key === glyphCacheKey) return;

    glyphCacheKey = key;
    glyphMasks.clear();

    const off = document.createElement('canvas');
    off.width = cellW;
    off.height = cellH;
    const octx = off.getContext('2d', { willReadFrequently: true });
    const fontSize = Math.max(7, Math.floor(cellH * 0.88));

    octx.font = `700 ${fontSize}px Consolas, "JetBrains Mono", "Fira Code", monospace`;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillStyle = '#ffffff';

    const chars = new Set(getUniqueCharsForMode().split(''));
    chars.add(' ');
    chars.add('.');
    chars.add(':');

    for (const ch of chars) {
      octx.clearRect(0, 0, cellW, cellH);
      octx.fillText(ch, cellW * 0.5, cellH * 0.54);
      const data = octx.getImageData(0, 0, cellW, cellH).data;
      const mask = new Uint8Array(cellW * cellH);
      for (let i = 0; i < mask.length; i++) {
        mask[i] = data[i * 4 + 3];
      }
      glyphMasks.set(ch, mask);
    }
  }

  function getSourceDimensions() {
    if (sourceType === 'webcam' || sourceType === 'video') {
      return {
        w: sourceVideo.videoWidth || 640,
        h: sourceVideo.videoHeight || 480,
      };
    }
    if (sourceType === 'image') {
      return {
        w: sourceImage.naturalWidth || 640,
        h: sourceImage.naturalHeight || 480,
      };
    }
    return { w: demoCanvas.width, h: demoCanvas.height };
  }

  function updateGridDimensions() {
    cols = Number(densitySlider.value);
    const { w, h } = getSourceDimensions();
    const aspect = h / Math.max(1, w);

    // Keep output crisp (~1100-1300px wide for landscape, ~900px for portrait)
    const targetWidth = aspect > 1.15 ? 880 : 1220;
    cellW = Math.max(5, Math.round(targetWidth / cols));
    cellH = Math.max(8, Math.round(cellW * 1.65));

    const canvasW = cols * cellW;
    rows = Math.max(12, Math.round((canvasW * aspect) / cellH));
    const canvasH = rows * cellH;

    if (codeCanvas.width !== canvasW || codeCanvas.height !== canvasH) {
      codeCanvas.width = canvasW;
      codeCanvas.height = canvasH;
      outputImageData = codeCtx.createImageData(canvasW, canvasH);
    }

    if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
    }

    ensureGlyphAtlas();
  }

  // Stylized animated portrait demo so it looks awesome immediately on launch
  function drawDemoFrame(t) {
    const w = demoCanvas.width;
    const h = demoCanvas.height;
    const ctx = demoCtx;

    // Deep dark background with subtle moving nebula glow
    ctx.fillStyle = '#06070c';
    ctx.fillRect(0, 0, w, h);

    const glowX = w * 0.5 + Math.sin(t * 0.7) * 35;
    const glowY = h * 0.45 + Math.cos(t * 0.5) * 18;
    const bgGrad = ctx.createRadialGradient(glowX, glowY, 20, w * 0.5, h * 0.5, 320);
    bgGrad.addColorStop(0, 'rgba(120, 65, 45, 0.45)');
    bgGrad.addColorStop(0.55, 'rgba(45, 25, 65, 0.25)');
    bgGrad.addColorStop(1, 'rgba(6, 7, 12, 1)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    const swayX = Math.sin(t * 1.1) * 10;
    const swayY = Math.cos(t * 0.9) * 6;
    ctx.translate(w * 0.5 + swayX, h * 0.52 + swayY);

    // Hair / Silhouette
    const hairGrad = ctx.createLinearGradient(-150, -200, 150, 220);
    hairGrad.addColorStop(0, '#59293a');
    hairGrad.addColorStop(0.5, '#3b1824');
    hairGrad.addColorStop(1, '#240f19');
    ctx.fillStyle = hairGrad;
    ctx.beginPath();
    ctx.ellipse(0, 10, 162, 205, 0, 0, Math.PI * 2);
    ctx.fill();

    // Neck & Shoulders
    const neckGrad = ctx.createLinearGradient(-60, 110, 60, 230);
    neckGrad.addColorStop(0, '#e3aa7d');
    neckGrad.addColorStop(1, '#9e5d3b');
    ctx.fillStyle = neckGrad;
    ctx.beginPath();
    ctx.roundRect(-48, 108, 96, 130, 30);
    ctx.fill();

    // Face contour with warm studio key light
    const faceGrad = ctx.createRadialGradient(-25, -28, 18, 0, -5, 138);
    faceGrad.addColorStop(0, '#ffe8cf');
    faceGrad.addColorStop(0.45, '#f2be90');
    faceGrad.addColorStop(0.85, '#c4794d');
    faceGrad.addColorStop(1, '#7a3f28');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.ellipse(0, -10, 106, 136, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hair part & highlights
    ctx.fillStyle = 'rgba(255, 220, 195, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, -148, 22, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyebrows
    ctx.strokeStyle = '#381e18';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-64, -48);
    ctx.quadraticCurveTo(-40, -58, -16, -46);
    ctx.moveTo(16, -46);
    ctx.quadraticCurveTo(40, -58, 64, -48);
    ctx.stroke();

    // Blinking eyes
    const blinkCycle = (t * 0.45) % 1;
    const eyeOpen = blinkCycle > 0.94 ? 0.15 : 1.0;

    [-40, 40].forEach((ex) => {
      ctx.save();
      ctx.translate(ex, -20);
      ctx.scale(1, eyeOpen);

      // Sclera
      ctx.fillStyle = '#f8f2ee';
      ctx.beginPath();
      ctx.ellipse(0, 0, 21, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iris
      ctx.fillStyle = '#3c2119';
      ctx.beginPath();
      ctx.arc(Math.sin(t * 1.4) * 2.5, 0, 9.5, 0, Math.PI * 2);
      ctx.fill();

      // Specular catchlight
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(Math.sin(t * 1.4) * 2.5 - 3, -3, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Upper lash line
      ctx.strokeStyle = '#24110e';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(0, -1, 22, 12, 0, Math.PI, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    });

    // Nose shading & bridge highlight
    ctx.strokeStyle = 'rgba(130, 68, 42, 0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(4, -18);
    ctx.lineTo(10, 24);
    ctx.quadraticCurveTo(0, 32, -12, 26);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 245, 232, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-2, -16);
    ctx.lineTo(2, 18);
    ctx.stroke();

    // Smile / Lips
    const smileWave = Math.sin(t * 1.3) * 2.5;
    ctx.fillStyle = '#9e2a35';
    ctx.beginPath();
    ctx.moveTo(-36, 56);
    ctx.quadraticCurveTo(0, 44, 36, 56);
    ctx.quadraticCurveTo(0, 82 + smileWave, -36, 56);
    ctx.fill();

    // Teeth highlight
    ctx.fillStyle = '#f9ece8';
    ctx.beginPath();
    ctx.ellipse(0, 58, 22, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cheek blush
    ctx.fillStyle = 'rgba(220, 105, 85, 0.22)';
    ctx.beginPath();
    ctx.ellipse(-56, 22, 24, 15, 0, 0, Math.PI * 2);
    ctx.ellipse(56, 22, 24, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Pick character for a cell based on brightness & selected Code Pattern
  function pickCharacter(lumaNorm, col, row, tick) {
    const mode = codeModeSelect.value;

    if (mode === 'ascii') {
      const idx = Math.min(ASCII_RAMP.length - 1, Math.max(0, Math.floor(lumaNorm * (ASCII_RAMP.length - 1))));
      return ASCII_RAMP[idx];
    }

    if (mode === 'binary') {
      if (lumaNorm < 0.08) return chkDimGrid.checked ? '.' : ' ';
      const shift = chkAnimateChars.checked ? Math.floor(tick / 4) : 0;
      return ((col + row + shift) & 1) === 0 ? '1' : '0';
    }

    if (mode === 'matrix') {
      const streamOffset = chkAnimateChars.checked ? Math.floor(tick * 0.35 + col * 1.7) : 0;
      if (lumaNorm < 0.08) return chkDimGrid.checked ? '.' : ' ';
      const idx = Math.floor((lumaNorm * 0.7 + ((row + streamOffset) % 7) / 22) * (MATRIX_CHARS.length - 1));
      return MATRIX_CHARS[Math.min(MATRIX_CHARS.length - 1, Math.max(0, idx))];
    }

    if (mode === 'code') {
      if (lumaNorm < 0.06 && !chkDimGrid.checked) return ' ';
      const offset = chkAnimateChars.checked ? Math.floor(tick * 0.25) : 0;
      const linearIdx = (row * cols + col + offset) % CODE_SNIPPET.length;
      const ch = CODE_SNIPPET[linearIdx];
      return ch === ' ' ? '.' : ch;
    }

    // custom text
    const txt = customTextInput.value || 'CODE ';
    if (lumaNorm < 0.06 && !chkDimGrid.checked) return ' ';
    const offset = chkAnimateChars.checked ? Math.floor(tick * 0.25) : 0;
    const ch = txt[(row * cols + col + offset) % txt.length];
    return ch === ' ' ? '.' : ch;
  }

  // Map RGB according to color mode, brightness, and contrast
  function transformColor(r, g, b, lumaNorm, colorMode) {
    if (colorMode === 'true' || colorMode === 'actual') {
      return [r, g, b];
    }

    if (colorMode === 'vibrant') {
      // Boost saturation slightly around luma for glowing Reel-style color
      const avg = (r + g + b) / 3;
      const sat = 1.28;
      return [
        Math.min(255, Math.max(0, Math.round(avg + (r - avg) * sat))),
        Math.min(255, Math.max(0, Math.round(avg + (g - avg) * sat))),
        Math.min(255, Math.max(0, Math.round(avg + (b - avg) * sat))),
      ];
    }

    const v = Math.min(255, Math.max(0, Math.round(lumaNorm * 255)));
    if (colorMode === 'matrix') {
      return [Math.round(v * 0.2), Math.min(255, Math.round(v * 1.1)), Math.round(v * 0.38)];
    }
    if (colorMode === 'cyan') {
      return [Math.round(v * 0.18), Math.min(255, Math.round(v * 0.92)), Math.min(255, Math.round(v * 1.15))];
    }
    if (colorMode === 'amber') {
      return [Math.min(255, Math.round(v * 1.15)), Math.round(v * 0.72), Math.round(v * 0.16)];
    }
    // monochrome
    return [v, v, v];
  }

  // Core 60 FPS Render Pipeline
  function renderFrame() {
    requestAnimationFrame(renderFrame);

    const now = performance.now();
    fpsCounter++;
    if (now - lastFpsTime >= 500) {
      currentFps = Math.round((fpsCounter * 1000) / (now - lastFpsTime));
      fpsCounter = 0;
      lastFpsTime = now;
      const labelMap = {
        demo: 'Demo Loop',
        webcam: 'Live Webcam',
        video: 'Video File',
        image: 'Image Mode',
      };
      statusText.textContent = `${labelMap[sourceType]} • ${cols}×${rows} • ${currentFps} FPS`;
    }

    if (!isPaused) {
      animTick++;
    }

    // Determine active drawable source
    let drawable = null;
    if (sourceType === 'demo') {
      if (!isPaused) {
        drawDemoFrame(now * 0.0015);
      }
      drawable = demoCanvas;
    } else if (sourceType === 'webcam' || sourceType === 'video') {
      if (sourceVideo.readyState >= 2) {
        drawable = sourceVideo;
      }
      if (sourceType === 'video' && !isSeeking && sourceVideo.duration) {
        seekBar.value = Math.round((sourceVideo.currentTime / sourceVideo.duration) * 1000);
        currentTimeLabel.textContent = formatTime(sourceVideo.currentTime);
      }
    } else if (sourceType === 'image') {
      if (sourceImage.complete && sourceImage.naturalWidth > 0) {
        drawable = sourceImage;
      }
    }

    if (!drawable) return;

    updateGridDimensions();

    // Sample down to grid resolution (cols x rows)
    sampleCtx.save();
    sampleCtx.clearRect(0, 0, cols, rows);
    if (chkMirror.checked) {
      sampleCtx.translate(cols, 0);
      sampleCtx.scale(-1, 1);
    }
    sampleCtx.drawImage(drawable, 0, 0, cols, rows);
    sampleCtx.restore();

    const srcData = sampleCtx.getImageData(0, 0, cols, rows).data;
    latestSrcData = srcData;
    const outData = outputImageData.data;
    const canvasW = codeCanvas.width;
    const canvasH = codeCanvas.height;

    if (now - lastPaletteTime >= 350) {
      lastPaletteTime = now;
      updateLivePalette(srcData);
    }

    // Background fill (#06070b)
    const bgR = 6;
    const bgG = 7;
    const bgB = 11;
    const totalBytes = canvasW * canvasH * 4;
    for (let p = 0; p < totalBytes; p += 4) {
      outData[p] = bgR;
      outData[p + 1] = bgG;
      outData[p + 2] = bgB;
      outData[p + 3] = 255;
    }

    const brightness = Number(brightnessSlider.value);
    const contrast = Number(contrastSlider.value);
    const dimGrid = chkDimGrid.checked;
    const colorMode = colorModeSelect.value;
    const bgTint = Number(bgTintSlider.value) / 100;

    const fallbackMask = glyphMasks.get('.') || glyphMasks.values().next().value;

    for (let row = 0; row < rows; row++) {
      const baseCellY = row * cellH;
      for (let col = 0; col < cols; col++) {
        const sIdx = (row * cols + col) * 4;
        const rawR = srcData[sIdx];
        const rawG = srcData[sIdx + 1];
        const rawB = srcData[sIdx + 2];

        // Apply brightness & contrast (in Actual Color mode at 1.0/1.0 this stays exact 1:1)
        let r = ((rawR / 255 - 0.5) * contrast + 0.5) * brightness * 255;
        let g = ((rawG / 255 - 0.5) * contrast + 0.5) * brightness * 255;
        let b = ((rawB / 255 - 0.5) * contrast + 0.5) * brightness * 255;

        r = r < 0 ? 0 : r > 255 ? 255 : r;
        g = g < 0 ? 0 : g > 255 ? 255 : g;
        b = b < 0 ? 0 : b > 255 ? 255 : b;

        let luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

        // Keep faint background grid visible in dark areas if enabled (like the screenshot)
        if (dimGrid && luma < 0.11) {
          const floorBoost = 24;
          r = Math.max(r, floorBoost);
          g = Math.max(g, floorBoost + 2);
          b = Math.max(b, floorBoost + 6);
          luma = Math.max(luma, 0.11);
        }

        const [tr, tg, tb] = transformColor(Math.round(r), Math.round(g), Math.round(b), luma, colorMode);
        const ch = pickCharacter(luma, col, row, animTick);
        const mask = ch === ' ' ? null : (glyphMasks.get(ch) || fallbackMask);
        const baseCellX = col * cellW;

        if (bgTint > 0) {
          const cellBgR = Math.round(bgR * (1 - bgTint) + tr * bgTint);
          const cellBgG = Math.round(bgG * (1 - bgTint) + tg * bgTint);
          const cellBgB = Math.round(bgB * (1 - bgTint) + tb * bgTint);

          for (let gy = 0; gy < cellH; gy++) {
            const outRowOffset = ((baseCellY + gy) * canvasW + baseCellX) * 4;
            const maskRowOffset = gy * cellW;
            for (let gx = 0; gx < cellW; gx++) {
              const alpha = mask ? mask[maskRowOffset + gx] : 0;
              const oIdx = outRowOffset + gx * 4;
              if (alpha === 0) {
                outData[oIdx] = cellBgR;
                outData[oIdx + 1] = cellBgG;
                outData[oIdx + 2] = cellBgB;
              } else if (alpha === 255) {
                outData[oIdx] = tr;
                outData[oIdx + 1] = tg;
                outData[oIdx + 2] = tb;
              } else {
                const inv = 255 - alpha;
                outData[oIdx] = (cellBgR * inv + tr * alpha) >> 8;
                outData[oIdx + 1] = (cellBgG * inv + tg * alpha) >> 8;
                outData[oIdx + 2] = (cellBgB * inv + tb * alpha) >> 8;
              }
            }
          }
        } else {
          if (!mask) continue;

          // Blit glyph mask into output canvas buffer
          for (let gy = 0; gy < cellH; gy++) {
            const outRowOffset = ((baseCellY + gy) * canvasW + baseCellX) * 4;
            const maskRowOffset = gy * cellW;
            for (let gx = 0; gx < cellW; gx++) {
              const alpha = mask[maskRowOffset + gx];
              if (alpha === 0) continue;

              const oIdx = outRowOffset + gx * 4;
              if (alpha === 255) {
                outData[oIdx] = tr;
                outData[oIdx + 1] = tg;
                outData[oIdx + 2] = tb;
              } else {
                const inv = 255 - alpha;
                outData[oIdx] = (bgR * inv + tr * alpha) >> 8;
                outData[oIdx + 1] = (bgG * inv + tg * alpha) >> 8;
                outData[oIdx + 2] = (bgB * inv + tb * alpha) >> 8;
              }
            }
          }
        }
      }
    }

    codeCtx.putImageData(outputImageData, 0, 0);
  }

  function rgbToHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  }

  function updateLivePalette(srcData) {
    const total = cols * rows;
    if (!total) return;

    // Sample candidate points across the frame and pick 5 visually distinct colors
    const picked = [];
    const step = Math.max(1, Math.floor(total / 40));
    for (let i = 0; i < total && picked.length < 5; i += step) {
      const idx = i * 4;
      const r = srcData[idx];
      const g = srcData[idx + 1];
      const b = srcData[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma < 22 && picked.length > 0) continue;

      const distinct = picked.every(
        ([pr, pg, pb]) => Math.abs(pr - r) + Math.abs(pg - g) + Math.abs(pb - b) > 75
      );
      if (distinct || picked.length === 0) {
        picked.push([r, g, b]);
      }
    }

    while (picked.length < 5) {
      const idx = Math.floor((picked.length / 5) * total) * 4;
      picked.push([srcData[idx] || 0, srcData[idx + 1] || 0, srcData[idx + 2] || 0]);
    }

    if (paletteStrip.children.length !== 5) {
      paletteStrip.innerHTML = '';
      for (let i = 0; i < 5; i++) {
        const btn = document.createElement('button');
        btn.className = 'palette-swatch';
        btn.type = 'button';
        btn.addEventListener('click', () => {
          const hex = btn.dataset.hex;
          if (!hex) return;
          navigator.clipboard?.writeText(hex).catch(() => {});
          showToast(`Copied color ${hex}`);
        });
        paletteStrip.appendChild(btn);
      }
    }

    picked.forEach(([r, g, b], i) => {
      const hex = rgbToHex(r, g, b);
      const sw = paletteStrip.children[i];
      sw.style.background = hex;
      sw.dataset.hex = hex;
      sw.title = `${hex} • rgb(${r}, ${g}, ${b}) — click to copy`;
    });

    // Refresh center or hovered pixel readout
    const cx = hoverCell ? hoverCell.col : Math.floor(cols / 2);
    const cy = hoverCell ? hoverCell.row : Math.floor(rows / 2);
    const rIdx = (Math.min(rows - 1, cy) * cols + Math.min(cols - 1, cx)) * 4;
    if (rIdx >= 0 && rIdx + 2 < srcData.length) {
      const rr = srcData[rIdx];
      const gg = srcData[rIdx + 1];
      const bb = srcData[rIdx + 2];
      const hex = rgbToHex(rr, gg, bb);
      readoutDot.style.background = hex;
      readoutText.textContent = `${hex} • rgb(${rr}, ${gg}, ${bb})`;
    }
  }

  // Source switching handlers
  function switchToDemo() {
    stopWebcam();
    revokeActiveUrl();
    sourceVideo.pause();
    sourceVideo.srcObject = null;
    sourceVideo.removeAttribute('src');
    sourceType = 'demo';
    chkMirror.checked = false;
    isPaused = false;
    updatePlayPauseUI();
    setActiveSourcePill('demo');
  }

  async function switchToWebcam() {
    try {
      stopWebcam();
      revokeActiveUrl();
      sourceVideo.srcObject = null;
      sourceVideo.removeAttribute('src');

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });

      webcamStream = stream;
      sourceVideo.srcObject = stream;
      await sourceVideo.play();

      sourceType = 'webcam';
      chkMirror.checked = true;
      isPaused = false;
      updatePlayPauseUI();
      setActiveSourcePill('webcam');
      showToast('Webcam connected — live code mode active!');
    } catch (err) {
      showToast('Could not access webcam. Allow camera permission or upload a video.');
      console.error(err);
    }
  }

  function loadVideoFile(file) {
    if (!file) return;
    stopWebcam();
    revokeActiveUrl();

    activeObjectUrl = URL.createObjectURL(file);
    sourceVideo.srcObject = null;
    sourceVideo.src = activeObjectUrl;
    sourceVideo.loop = chkLoop.checked;
    sourceVideo.muted = true;
    sourceVideo.playsInline = true;

    const startLoadedVideo = () => {
      durationLabel.textContent = formatTime(sourceVideo.duration);
      sourceVideo.play().catch(() => {});
      sourceType = 'video';
      chkMirror.checked = false;
      isPaused = false;
      updatePlayPauseUI();
      setActiveSourcePill('video');
      showToast(`Loaded video: ${file.name}`);
    };

    sourceVideo.onloadedmetadata = startLoadedVideo;
    sourceVideo.oncanplay = () => {
      if (sourceType !== 'video') startLoadedVideo();
    };
    sourceVideo.load();
  }

  function loadImageFile(file) {
    if (!file) return;
    stopWebcam();
    revokeActiveUrl();
    sourceVideo.pause();
    sourceVideo.srcObject = null;

    activeObjectUrl = URL.createObjectURL(file);
    sourceImage.onload = () => {
      sourceType = 'image';
      chkMirror.checked = false;
      isPaused = false;
      updatePlayPauseUI();
      setActiveSourcePill('image');
      showToast(`Loaded image: ${file.name}`);
    };
    sourceImage.src = activeObjectUrl;
  }

  function updatePlayPauseUI() {
    playPauseIcon.textContent = isPaused ? '▶' : '⏸';
    playPauseLabel.textContent = isPaused ? 'Play' : 'Pause';
  }

  function togglePlayPause() {
    isPaused = !isPaused;
    if (sourceType === 'video' || sourceType === 'webcam') {
      if (isPaused) sourceVideo.pause();
      else sourceVideo.play().catch(() => {});
    }
    updatePlayPauseUI();
  }

  // Export Modal & iOS-compatible saving
  let activeExportUrl = null;
  let activeExportFile = null;

  function closeExportModal() {
    exportModal.classList.add('hidden');
    exportPreview.innerHTML = '';
    if (activeExportUrl) {
      URL.revokeObjectURL(activeExportUrl);
      activeExportUrl = null;
    }
    activeExportFile = null;
  }

  function triggerAnchorDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 250);
  }

  function openExportModal({ blob, filename, kind }) {
    closeExportModal();
    activeExportUrl = URL.createObjectURL(blob);
    try {
      activeExportFile = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    } catch (_) {
      activeExportFile = null;
    }

    exportTitle.textContent = kind === 'video' ? 'Code Video Ready' : 'Snapshot Ready';
    exportDownloadBtn.href = activeExportUrl;
    exportDownloadBtn.download = filename;

    if (kind === 'video') {
      const vid = document.createElement('video');
      vid.src = activeExportUrl;
      vid.controls = true;
      vid.playsInline = true;
      vid.loop = true;
      vid.muted = true;
      vid.autoplay = true;
      exportPreview.appendChild(vid);
      exportHint.textContent = isIOS
        ? 'On iPhone/iPad: tap "Share / Save to Photos" → Save Video.'
        : 'Preview your recorded code video below or download it.';
    } else {
      const img = document.createElement('img');
      img.src = activeExportUrl;
      img.alt = 'Code snapshot preview';
      exportPreview.appendChild(img);
      exportHint.textContent = isIOS
        ? 'On iPhone/iPad: tap "Share / Save to Photos" → Save Image, or press & hold the image.'
        : 'Preview your code snapshot or download it.';
    }

    const canNativeShare =
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function' &&
      navigator.canShare({ files: [activeExportFile] });
    exportShareBtn.classList.toggle('hidden', !canNativeShare);

    exportModal.classList.remove('hidden');
  }

  exportShareBtn.addEventListener('click', async () => {
    if (!activeExportFile || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({
        files: [activeExportFile],
        title: 'Live Code Studio',
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showToast('Share failed — use Download or press & hold the preview.');
      }
    }
  });

  exportCloseBtn.addEventListener('click', closeExportModal);
  exportModal.addEventListener('click', (e) => {
    if (e.target === exportModal) closeExportModal();
  });

  // Recording (.mp4 on iOS Safari, .webm / .mp4 elsewhere)
  function toggleRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try {
        if (typeof mediaRecorder.requestData === 'function') {
          mediaRecorder.requestData();
        }
      } catch (_) {}
      mediaRecorder.stop();
      return;
    }

    if (typeof codeCanvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      showToast('Video recording is not supported in this browser. Try Snapshot instead.');
      return;
    }

    // Ensure at least one fresh frame is painted before capturing
    const stream = codeCanvas.captureStream(isIOS ? 24 : 30);
    const mimeCandidates = isIOS
      ? [
          'video/mp4;codecs=avc1',
          'video/mp4',
          'video/webm;codecs=vp8',
          'video/webm',
        ]
      : [
          'video/webm;codecs=vp9',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4;codecs=avc1',
          'video/mp4',
        ];
    const mimeType = mimeCandidates.find((m) => {
      try {
        return typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m);
      } catch (_) {
        return false;
      }
    }) || '';

    recordedChunks = [];
    const optionTries = [];
    if (mimeType) {
      if (!isIOS) optionTries.push({ mimeType, videoBitsPerSecond: 6_000_000 });
      optionTries.push({ mimeType });
    }
    optionTries.push({});

    mediaRecorder = null;
    for (const opts of optionTries) {
      try {
        mediaRecorder = Object.keys(opts).length ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
        break;
      } catch (_) {
        mediaRecorder = null;
      }
    }

    if (!mediaRecorder) {
      showToast('Unable to start recording on this device.');
      return;
    }

    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
    };

    mediaRecorder.onerror = () => {
      clearInterval(recordTimerInterval);
      btnRecord.classList.remove('recording');
      recordLabel.textContent = 'Record';
      showToast('Recording stopped due to browser error.');
    };

    mediaRecorder.onstop = () => {
      clearInterval(recordTimerInterval);
      btnRecord.classList.remove('recording');
      recordLabel.textContent = 'Record';
      stream.getTracks().forEach((t) => t.stop());

      if (!recordedChunks.length) {
        showToast('No video frames captured — try recording a bit longer.');
        return;
      }

      const detectedType = recordedChunks[0]?.type || mediaRecorder.mimeType || mimeType || (isIOS ? 'video/mp4' : 'video/webm');
      const isMp4 = detectedType.includes('mp4');
      const ext = isMp4 ? 'mp4' : 'webm';
      const filename = `live-code-video-${Date.now()}.${ext}`;
      const blob = new Blob(recordedChunks, { type: detectedType });

      if (isIOS) {
        openExportModal({ blob, filename, kind: 'video' });
        showToast('Video ready — tap Share / Save to Photos!');
      } else {
        const url = URL.createObjectURL(blob);
        triggerAnchorDownload(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        showToast(`Code video saved (.${ext})!`);
      }
    };

    try {
      // iOS Safari MP4 MediaRecorder works most reliably without short timeslices
      if (isIOS) mediaRecorder.start();
      else mediaRecorder.start(250);
    } catch (e) {
      showToast('Unable to start video recording on this browser.');
      return;
    }

    recordStartTime = Date.now();
    btnRecord.classList.add('recording');
    recordLabel.textContent = 'Stop 0:00';
    recordTimerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartTime) / 1000);
      recordLabel.textContent = `Stop ${formatTime(elapsed)}`;
    }, 500);
    showToast('Recording started — tap Stop when finished.');
  }

  function takeSnapshot() {
    const filename = `live-code-frame-${Date.now()}.png`;
    const handleBlob = (blob) => {
      if (!blob) {
        showToast('Could not capture snapshot.');
        return;
      }
      if (isIOS) {
        openExportModal({ blob, filename, kind: 'image' });
        showToast('Snapshot ready — tap Share / Save to Photos!');
      } else {
        const url = URL.createObjectURL(blob);
        triggerAnchorDownload(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast('Snapshot saved (.png)!');
      }
    };

    if (typeof codeCanvas.toBlob === 'function') {
      codeCanvas.toBlob(handleBlob, 'image/png');
    } else {
      const dataUrl = codeCanvas.toDataURL('image/png');
      fetch(dataUrl)
        .then((r) => r.blob())
        .then(handleBlob)
        .catch(() => showToast('Could not capture snapshot.'));
    }
  }

  function toggleCinemaMode() {
    const active = appEl.classList.toggle('cinema-mode');
    restoreUIBtn.classList.toggle('hidden', !active);
  }

  function toggleFullscreen() {
    if (document.fullscreenEnabled && typeof appEl.requestFullscreen === 'function') {
      if (!document.fullscreenElement) {
        appEl.requestFullscreen().catch(() => toggleCinemaMode());
      } else {
        document.exitFullscreen().catch(() => {});
      }
    } else {
      toggleCinemaMode();
    }
  }

  // Event Listeners
  btnDemo.addEventListener('click', switchToDemo);
  btnWebcam.addEventListener('click', switchToWebcam);

  videoInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadVideoFile(file);
    videoInput.value = '';
  });

  imageInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadImageFile(file);
    imageInput.value = '';
  });

  anyMediaInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('video/')) loadVideoFile(file);
    else if (file.type.startsWith('image/')) loadImageFile(file);
    else showToast('Please choose a video or image file.');
    anyMediaInput.value = '';
  });

  ctaWebcamBtn.addEventListener('click', switchToWebcam);
  ctaCloseBtn.addEventListener('click', () => {
    uploadCta.classList.add('hidden');
  });

  btnPlayPause.addEventListener('click', togglePlayPause);
  btnRecord.addEventListener('click', toggleRecording);
  btnSnapshot.addEventListener('click', takeSnapshot);
  btnHideUI.addEventListener('click', toggleCinemaMode);
  restoreUIBtn.addEventListener('click', toggleCinemaMode);
  btnFullscreen.addEventListener('click', toggleFullscreen);

  codeModeSelect.addEventListener('change', () => {
    customTextGroup.classList.toggle('hidden', codeModeSelect.value !== 'custom');
    ensureGlyphAtlas();
  });

  customTextInput.addEventListener('input', ensureGlyphAtlas);

  densitySlider.addEventListener('input', () => {
    densityVal.textContent = `${densitySlider.value} cols`;
  });

  brightnessSlider.addEventListener('input', () => {
    brightnessVal.textContent = Number(brightnessSlider.value).toFixed(2);
  });

  contrastSlider.addEventListener('input', () => {
    contrastVal.textContent = Number(contrastSlider.value).toFixed(2);
  });

  bgTintSlider.addEventListener('input', () => {
    bgTintVal.textContent = `${bgTintSlider.value}%`;
  });

  function inspectPixelAtClientXY(clientX, clientY) {
    if (!latestSrcData) return;
    const rect = codeCanvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    const col = Math.min(cols - 1, Math.max(0, Math.floor(nx * cols)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(ny * rows)));
    hoverCell = { col, row };
    const idx = (row * cols + col) * 4;
    if (idx + 2 < latestSrcData.length) {
      const r = latestSrcData[idx];
      const g = latestSrcData[idx + 1];
      const b = latestSrcData[idx + 2];
      const hex = rgbToHex(r, g, b);
      readoutDot.style.background = hex;
      readoutText.textContent = `${hex} • rgb(${r}, ${g}, ${b})`;
    }
  }

  codeCanvas.addEventListener('mousemove', (e) => {
    inspectPixelAtClientXY(e.clientX, e.clientY);
  });

  codeCanvas.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches?.[0];
      if (t) inspectPixelAtClientXY(t.clientX, t.clientY);
    },
    { passive: true }
  );

  codeCanvas.addEventListener('mouseleave', () => {
    hoverCell = null;
  });

  chkLoop.addEventListener('change', () => {
    sourceVideo.loop = chkLoop.checked;
  });

  seekBar.addEventListener('input', () => {
    isSeeking = true;
    if (sourceVideo.duration) {
      const target = (Number(seekBar.value) / 1000) * sourceVideo.duration;
      currentTimeLabel.textContent = formatTime(target);
    }
  });

  seekBar.addEventListener('change', () => {
    if (sourceVideo.duration) {
      sourceVideo.currentTime = (Number(seekBar.value) / 1000) * sourceVideo.duration;
    }
    isSeeking = false;
  });

  // Drag and drop anywhere on page
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.remove('hidden');
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add('hidden');
  });

  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add('hidden');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (file.type.startsWith('video/')) loadVideoFile(file);
    else if (file.type.startsWith('image/')) loadImageFile(file);
    else showToast('Please drop a video or image file.');
  });

  // Quick Presets
  const PRESETS = {
    reel: { code: 'ascii', color: 'vibrant', density: 135, brightness: 1.15, contrast: 1.25, bgTint: 0, dim: true, anim: true },
    actual: { code: 'ascii', color: 'actual', density: 145, brightness: 1.0, contrast: 1.0, bgTint: 26, dim: false, anim: false },
    source: { code: 'code', color: 'actual', density: 145, brightness: 1.05, contrast: 1.05, bgTint: 22, dim: true, anim: true },
    matrix: { code: 'matrix', color: 'matrix', density: 125, brightness: 1.2, contrast: 1.35, bgTint: 0, dim: true, anim: true },
    amber: { code: 'ascii', color: 'amber', density: 130, brightness: 1.15, contrast: 1.3, bgTint: 0, dim: true, anim: false },
    neon: { code: 'ascii', color: 'cyan', density: 140, brightness: 1.25, contrast: 1.4, bgTint: 0, dim: true, anim: true },
  };

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    codeModeSelect.value = p.code;
    colorModeSelect.value = p.color;
    densitySlider.value = p.density;
    densityVal.textContent = `${p.density} cols`;
    brightnessSlider.value = p.brightness;
    brightnessVal.textContent = p.brightness.toFixed(2);
    contrastSlider.value = p.contrast;
    contrastVal.textContent = p.contrast.toFixed(2);
    bgTintSlider.value = p.bgTint;
    bgTintVal.textContent = `${p.bgTint}%`;
    chkDimGrid.checked = p.dim;
    chkAnimateChars.checked = p.anim;
    customTextGroup.classList.toggle('hidden', p.code !== 'custom');
    ensureGlyphAtlas();

    presetChips.forEach((c) => c.classList.toggle('active', c.dataset.preset === name));
  }

  presetChips.forEach((chip) => {
    chip.addEventListener('click', () => applyPreset(chip.dataset.preset));
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    if (e.key === 'h' || e.key === 'H') toggleCinemaMode();
    else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
    else if (e.key === ' ') {
      e.preventDefault();
      togglePlayPause();
    }
  });

  // Kick off render loop
  drawDemoFrame(0);
  updateGridDimensions();
  requestAnimationFrame(renderFrame);
})();
