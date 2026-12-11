/**
 * SorteoPro Gala — Main Application Controller
 * Coordinates Excel/CSV & Manual participant management, CSPRNG draws,
 * HTML5 Canvas LotteryDrum, Web Audio synthesis, Confetti, Elimination Mode,
 * and Winners History with CSV/TXT export.
 */
(function (global) {
  'use strict';

  const LIST_PAGE_SIZE = 150;

  const state = {
    sourceMode: 'excel', // 'excel' | 'manual'
    activeTab: 'participants', // 'participants' | 'history'
    rawEntries: [], // Cleaned strings from current source (preserves duplicates until processed)
    activeParticipants: [], // [{ id, name }] currently inside the drum
    frequencyMap: new Map(), // lowercase name -> count in activeParticipants
    duplicatesRemovedCount: 0,
    removedWinnerKeys: new Set(), // Lowercase keys removed via Elimination Mode
    removedWinnerCount: 0,
    winnersHistory: [], // [{ order, name, ticketNumber, timestamp, probabilityPercent, totalPool, drawId }]

    excel: {
      workbook: null,
      sheetNames: [],
      selectedSheet: '',
      fileName: '',
      rows: [],
      columns: [],
      selectedColIndex: 0,
      hasHeader: true,
    },

    settings: {
      deduplicate: true,
      eliminationMode: true,
      spinDuration: 5,
      soundEnabled: true,
    },

    searchQuery: '',
    visibleListLimit: LIST_PAGE_SIZE,
    isDrawing: false,
    drum: null,
    nextParticipantId: 1,
  };

  // Cached DOM references
  const dom = {};

  function cacheDom() {
    const ids = [
      'drumCanvas',
      'stageStatusDot',
      'stageStatusText',
      'stageCountBadge',
      'stageOddsBadge',
      'spinBtn',
      'spinBtnIcon',
      'spinBtnLabel',
      'eliminationToggle',
      'soundToggleBtn',
      'soundIconOn',
      'soundIconOff',
      'soundToggleLabel',
      'fullscreenBtn',
      'tabParticipantsBtn',
      'tabHistoryBtn',
      'tabParticipantsCount',
      'tabHistoryCount',
      'panelParticipants',
      'panelHistory',
      'sourceExcelBtn',
      'sourceManualBtn',
      'loadSampleBtn',
      'excelSection',
      'manualSection',
      'dropZone',
      'fileInput',
      'excelConfigBox',
      'excelFileName',
      'clearExcelBtn',
      'sheetSelectWrap',
      'sheetSelect',
      'columnSelect',
      'hasHeaderCheckbox',
      'manualTextarea',
      'applyManualBtn',
      'deduplicateToggle',
      'dedupBadge',
      'dedupSubtitle',
      'searchInput',
      'quickAddToggleBtn',
      'quickAddForm',
      'quickAddInput',
      'listSummaryText',
      'restoreRemovedBtn',
      'clearAllParticipantsBtn',
      'participantsListContainer',
      'copyHistoryBtn',
      'exportCsvBtn',
      'exportTxtBtn',
      'clearHistoryBtn',
      'historyListContainer',
      'winnerModal',
      'winnerModalTitle',
      'winnerBallNumber',
      'winnerNameBox',
      'winnerNameDisplay',
      'winnerMetaTime',
      'winnerMetaOdds',
      'winnerMetaRemoved',
      'replayConfettiBtn',
      'closeWinnerModalBtn',
      'toastContainer',
    ];

    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });
    dom.durationBtns = Array.from(document.querySelectorAll('.duration-btn'));
  }

  /* ========================================================================
     INITIALIZATION
     ======================================================================== */

  function init() {
    cacheDom();

    // Initialize 60 FPS Canvas Lottery Drum
    state.drum = new global.LotteryDrum(dom.drumCanvas, {
      onPhaseChange: handleDrumPhaseChange,
      onRevealComplete: handleWinnerRevealed,
    });

    bindEvents();
    renderAll();
  }

  /* ========================================================================
     EVENT BINDINGS
     ======================================================================== */

  function bindEvents() {
    // Primary Spin Button
    dom.spinBtn.addEventListener('click', handleStartDraw);

    // Duration selector buttons (3s, 5s, 8s)
    dom.durationBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.isDrawing) return;
        const dur = Number(btn.dataset.duration);
        if (![3, 5, 8].includes(dur)) return;
        state.settings.spinDuration = dur;
        global.AudioEngine.playClick();
        updateDurationButtons();
      });
    });

    // Elimination Mode Toggle
    dom.eliminationToggle.addEventListener('change', (e) => {
      if (state.isDrawing) {
        e.target.checked = state.settings.eliminationMode;
        return;
      }
      state.settings.eliminationMode = e.target.checked;
      global.AudioEngine.playClick();
      showToast(
        state.settings.eliminationMode
          ? 'Modo Eliminación activado: los ganadores no se repetirán.'
          : 'Modo Eliminación desactivado: los ganadores permanecen en el bombo.',
        'info'
      );
    });

    // Sound Toggle
    dom.soundToggleBtn.addEventListener('click', () => {
      state.settings.soundEnabled = !state.settings.soundEnabled;
      global.AudioEngine.setEnabled(state.settings.soundEnabled);
      if (state.settings.soundEnabled) {
        global.AudioEngine.playClick();
      }
      updateSoundUI();
    });

    // Fullscreen Toggle
    dom.fullscreenBtn.addEventListener('click', toggleFullscreen);

    // Main Panel Tabs (Participants / History)
    dom.tabParticipantsBtn.addEventListener('click', () => switchMainTab('participants'));
    dom.tabHistoryBtn.addEventListener('click', () => switchMainTab('history'));

    // Source Mode Switch (Excel vs Manual)
    dom.sourceExcelBtn.addEventListener('click', () => switchSourceMode('excel'));
    dom.sourceManualBtn.addEventListener('click', () => switchSourceMode('manual'));

    // Load Sample Data Button
    dom.loadSampleBtn.addEventListener('click', handleLoadSampleData);

    // Drag & Drop + File Input
    dom.dropZone.addEventListener('click', () => {
      if (state.isDrawing) {
        showToast('Espera a que finalice el sorteo actual para cambiar el archivo.', 'warning');
        return;
      }
      dom.fileInput.click();
    });

    dom.dropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dom.dropZone.click();
      }
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dom.dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.isDrawing) {
          dom.dropZone.classList.add('drag-active');
        }
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dom.dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dom.dropZone.classList.remove('drag-active');
      });
    });

    dom.dropZone.addEventListener('drop', (e) => {
      if (state.isDrawing) {
        showToast('No puedes cambiar el archivo mientras el bombo está girando.', 'warning');
        return;
      }
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length > 0) {
        handleFileSelected(files[0]);
      }
    });

    dom.fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        handleFileSelected(file);
      }
      // Reset input so re-uploading the same file triggers change
      e.target.value = '';
    });

    // Excel Config Controls
    dom.clearExcelBtn.addEventListener('click', () => {
      if (state.isDrawing) return;
      dom.fileInput.click();
    });

    dom.sheetSelect.addEventListener('change', (e) => {
      if (state.isDrawing) return;
      loadExcelSheet(e.target.value);
    });

    dom.columnSelect.addEventListener('change', (e) => {
      if (state.isDrawing) return;
      state.excel.selectedColIndex = Number(e.target.value);
      applyCurrentExcelColumn();
    });

    dom.hasHeaderCheckbox.addEventListener('change', (e) => {
      if (state.isDrawing) {
        e.target.checked = state.excel.hasHeader;
        return;
      }
      state.excel.hasHeader = e.target.checked;
      rebuildExcelColumnLabels();
      applyCurrentExcelColumn();
    });

    // Manual Input
    dom.applyManualBtn.addEventListener('click', handleApplyManualList);

    // Deduplication Toggle
    dom.deduplicateToggle.addEventListener('change', (e) => {
      if (state.isDrawing) {
        e.target.checked = state.settings.deduplicate;
        return;
      }
      state.settings.deduplicate = e.target.checked;
      global.AudioEngine.playClick();
      rebuildActiveParticipants();
      renderAll();
    });

    // Search Input
    dom.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      state.visibleListLimit = LIST_PAGE_SIZE;
      renderParticipantsList();
    });

    // Quick Add Participant
    dom.quickAddToggleBtn.addEventListener('click', () => {
      if (state.isDrawing) return;
      dom.quickAddForm.classList.toggle('hidden');
      if (!dom.quickAddForm.classList.contains('hidden')) {
        dom.quickAddInput.focus();
      }
    });

    dom.quickAddForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.isDrawing) return;
      const cleaned = global.ExcelParser.sanitizeText(dom.quickAddInput.value);
      if (!cleaned) {
        showToast('Escribe un nombre válido para añadir.', 'warning');
        return;
      }

      const key = cleaned.toLowerCase();
      if (state.settings.deduplicate && state.activeParticipants.some((p) => p.name.toLowerCase() === key)) {
        showToast(`"${cleaned}" ya está en la lista (duplicados desactivados).`, 'warning');
        return;
      }

      // If previously eliminated, allow re-adding cleanly
      state.removedWinnerKeys.delete(key);
      state.rawEntries.push(cleaned);
      dom.quickAddInput.value = '';
      global.AudioEngine.playClick();
      rebuildActiveParticipants();
      renderAll();
      showToast(`"${cleaned}" añadido al bombo.`, 'success');
    });

    // Restore Removed Winners
    dom.restoreRemovedBtn.addEventListener('click', () => {
      if (state.isDrawing) return;
      state.removedWinnerKeys.clear();
      global.AudioEngine.playClick();
      rebuildActiveParticipants();
      renderAll();
      showToast('Participantes retirados restaurados al bombo.', 'success');
    });

    // Clear All Participants
    dom.clearAllParticipantsBtn.addEventListener('click', () => {
      if (state.isDrawing) return;
      state.rawEntries = [];
      state.removedWinnerKeys.clear();
      resetExcelState();
      dom.manualTextarea.value = '';
      global.AudioEngine.playClick();
      rebuildActiveParticipants();
      renderAll();
      showToast('Lista de participantes vaciada.', 'info');
    });

    // History Actions
    dom.copyHistoryBtn.addEventListener('click', handleCopyHistory);
    dom.exportCsvBtn.addEventListener('click', handleExportCsv);
    dom.exportTxtBtn.addEventListener('click', handleExportTxt);
    dom.clearHistoryBtn.addEventListener('click', () => {
      if (state.winnersHistory.length === 0) return;
      state.winnersHistory = [];
      global.AudioEngine.playClick();
      renderHistory();
      showToast('Historial de ganadores limpiado.', 'info');
    });

    // Winner Modal Actions
    dom.closeWinnerModalBtn.addEventListener('click', closeWinnerModal);
    dom.replayConfettiBtn.addEventListener('click', () => {
      global.AudioEngine.playClick();
      launchCelebrationConfetti();
    });

    dom.winnerModal.addEventListener('click', (e) => {
      if (e.target === dom.winnerModal) {
        closeWinnerModal();
      }
    });

    // Keyboard Shortcuts (Space to Spin, Escape to close modal)
    global.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      const isTyping = ['input', 'textarea', 'select'].includes(tag);

      if (e.key === 'Escape' && !dom.winnerModal.classList.contains('hidden')) {
        closeWinnerModal();
        return;
      }

      if (e.code === 'Space' && !isTyping && dom.winnerModal.classList.contains('hidden')) {
        e.preventDefault();
        if (!state.isDrawing) {
          handleStartDraw();
        }
      }
    });
  }

  /* ========================================================================
     EXCEL / CSV & MANUAL PARTICIPANT LOADING
     ======================================================================== */

  async function handleFileSelected(file) {
    try {
      const { workbook, sheetNames, fileName } = await global.ExcelParser.readWorkbook(file);

      state.excel.workbook = workbook;
      state.excel.sheetNames = sheetNames;
      state.excel.fileName = fileName;

      // Populate sheet dropdown if multiple sheets exist
      dom.sheetSelect.innerHTML = '';
      sheetNames.forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        dom.sheetSelect.appendChild(opt);
      });

      dom.sheetSelectWrap.classList.toggle('hidden', sheetNames.length <= 1);
      dom.excelFileName.textContent = fileName;
      dom.excelConfigBox.classList.remove('hidden');

      loadExcelSheet(sheetNames[0]);
    } catch (err) {
      global.AudioEngine.playError();
      showToast(err.message || 'No se pudo leer el archivo seleccionado.', 'error');
    }
  }

  function loadExcelSheet(sheetName) {
    try {
      const analysis = global.ExcelParser.analyzeSheet(state.excel.workbook, sheetName);
      state.excel.selectedSheet = sheetName;
      state.excel.rows = analysis.rows;
      state.excel.columns = analysis.columns;
      state.excel.hasHeader = analysis.hasHeader;
      state.excel.selectedColIndex = analysis.recommendedColIndex;

      if (analysis.rows.length === 0 || analysis.columns.length === 0) {
        state.rawEntries = [];
        state.removedWinnerKeys.clear();
        rebuildActiveParticipants();
        renderAll();
        global.AudioEngine.playError();
        showToast('La hoja seleccionada está vacía o no contiene datos válidos.', 'error');
        return;
      }

      dom.hasHeaderCheckbox.checked = state.excel.hasHeader;
      populateColumnDropdown();
      applyCurrentExcelColumn(true);
    } catch (err) {
      global.AudioEngine.playError();
      showToast(err.message || 'Error al analizar la hoja del archivo.', 'error');
    }
  }

  function populateColumnDropdown() {
    dom.columnSelect.innerHTML = '';
    state.excel.columns.forEach((col) => {
      const opt = document.createElement('option');
      opt.value = String(col.index);
      opt.textContent = `${col.label} (${col.nonEmptyCount})`;
      if (col.index === state.excel.selectedColIndex) {
        opt.selected = true;
      }
      dom.columnSelect.appendChild(opt);
    });
  }

  function rebuildExcelColumnLabels() {
    if (!state.excel.rows.length) return;
    const rows = state.excel.rows;
    const hasHeader = state.excel.hasHeader;
    const dataStart = hasHeader && rows.length > 1 ? 1 : 0;

    state.excel.columns.forEach((col) => {
      let count = 0;
      let sample = '';
      for (let r = dataStart; r < rows.length; r++) {
        const v = global.ExcelParser.sanitizeText(rows[r][col.index]);
        if (v) {
          count++;
          if (!sample) sample = v;
        }
      }
      col.nonEmptyCount = count;
      col.label =
        hasHeader && col.header
          ? `${col.letter}: ${col.header}`
          : sample
            ? `Columna ${col.letter} (ej: ${sample.slice(0, 22)}${sample.length > 22 ? '…' : ''})`
            : `Columna ${col.letter}`;
    });

    populateColumnDropdown();
  }

  function applyCurrentExcelColumn(showSuccessToast = false) {
    const entries = global.ExcelParser.extractColumnEntries(
      state.excel.rows,
      state.excel.selectedColIndex,
      state.excel.hasHeader
    );

    if (entries.length === 0) {
      state.rawEntries = [];
      state.removedWinnerKeys.clear();
      rebuildActiveParticipants();
      renderAll();
      global.AudioEngine.playError();
      showToast('La columna seleccionada no contiene nombres válidos.', 'warning');
      return;
    }

    state.rawEntries = entries;
    state.removedWinnerKeys.clear();
    state.visibleListLimit = LIST_PAGE_SIZE;
    rebuildActiveParticipants();
    renderAll();

    if (showSuccessToast) {
      global.AudioEngine.playClick();
      const dupMsg =
        state.duplicatesRemovedCount > 0
          ? ` (${state.duplicatesRemovedCount} duplicados eliminados)`
          : '';
      showToast(
        `${state.activeParticipants.length} participantes cargados desde "${state.excel.fileName}"${dupMsg}.`,
        'success'
      );
    }
  }

  function resetExcelState() {
    state.excel = {
      workbook: null,
      sheetNames: [],
      selectedSheet: '',
      fileName: '',
      rows: [],
      columns: [],
      selectedColIndex: 0,
      hasHeader: true,
    };
    dom.excelConfigBox.classList.add('hidden');
  }

  function handleApplyManualList() {
    if (state.isDrawing) return;
    const entries = global.ExcelParser.parseManualText(dom.manualTextarea.value);
    if (entries.length === 0) {
      global.AudioEngine.playError();
      showToast('Escribe o pega al menos 2 nombres (uno por línea).', 'warning');
      return;
    }

    resetExcelState();
    state.rawEntries = entries;
    state.removedWinnerKeys.clear();
    state.visibleListLimit = LIST_PAGE_SIZE;
    global.AudioEngine.playClick();
    rebuildActiveParticipants();
    renderAll();

    const dupMsg =
      state.duplicatesRemovedCount > 0
        ? ` (${state.duplicatesRemovedCount} duplicados omitidos)`
        : '';
    showToast(`${state.activeParticipants.length} participantes cargados${dupMsg}.`, 'success');
  }

  function handleLoadSampleData() {
    if (state.isDrawing) {
      showToast('Espera a que termine el giro actual.', 'warning');
      return;
    }

    const samples = global.ExcelParser.getSampleParticipants();
    resetExcelState();
    state.rawEntries = samples;
    state.removedWinnerKeys.clear();
    state.visibleListLimit = LIST_PAGE_SIZE;
    dom.manualTextarea.value = samples.join('\n');

    global.AudioEngine.playClick();
    rebuildActiveParticipants();
    renderAll();
    switchMainTab('participants');

    const dupNote =
      state.duplicatesRemovedCount > 0
        ? ` (${state.duplicatesRemovedCount} duplicado filtrado automáticamente)`
        : '';
    showToast(
      `Datos de prueba cargados: ${state.activeParticipants.length} participantes listos${dupNote}.`,
      'success'
    );
  }

  function rebuildActiveParticipants() {
    const processed = global.ExcelParser.processEntries(
      state.rawEntries,
      state.settings.deduplicate
    );

    state.duplicatesRemovedCount = processed.duplicatesRemoved;
    state.frequencyMap = new Map();
    state.activeParticipants = [];
    let removedCount = 0;

    for (const name of processed.entries) {
      const key = name.toLowerCase();
      if (state.removedWinnerKeys.has(key)) {
        removedCount++;
        continue;
      }
      state.activeParticipants.push({
        id: state.nextParticipantId++,
        name,
      });
      state.frequencyMap.set(key, (state.frequencyMap.get(key) || 0) + 1);
    }

    state.removedWinnerCount = removedCount;

    if (state.drum) {
      state.drum.setParticipantCount(state.activeParticipants.length);
    }
  }

  function removeSingleParticipant(participantId) {
    if (state.isDrawing) return;
    const target = state.activeParticipants.find((p) => p.id === participantId);
    if (!target) return;

    const targetKey = target.name.toLowerCase();
    if (state.settings.deduplicate) {
      // Remove all matching raw occurrences so it doesn't reappear unexpectedly
      state.rawEntries = state.rawEntries.filter(
        (entry) => global.ExcelParser.sanitizeText(entry).toLowerCase() !== targetKey
      );
    } else {
      // Remove a single occurrence (ticket)
      const idx = state.rawEntries.findIndex(
        (entry) => global.ExcelParser.sanitizeText(entry).toLowerCase() === targetKey
      );
      if (idx !== -1) state.rawEntries.splice(idx, 1);
    }

    global.AudioEngine.playClick();
    rebuildActiveParticipants();
    renderAll();
  }

  /* ========================================================================
     DRAW EXECUTION (CSPRNG + DRUM CHOREOGRAPHY)
     ======================================================================== */

  function handleStartDraw() {
    if (state.isDrawing) return;

    const total = state.activeParticipants.length;
    if (total === 0) {
      global.AudioEngine.playError();
      showToast('El bombo está vacío. Sube un Excel/CSV o pulsa "Cargar datos de prueba".', 'warning');
      return;
    }

    if (total < 2) {
      global.AudioEngine.playError();
      showToast('Se necesitan al menos 2 participantes en el bombo para iniciar el sorteo.', 'warning');
      return;
    }

    // Unlock Web Audio context directly on user click gesture
    global.AudioEngine.init();

    // Cryptographically secure impartial winner selection (rejection sampling, 1/N exact)
    let drawResult;
    try {
      drawResult = global.CryptoRNG.pickWinner(state.activeParticipants);
    } catch (err) {
      global.AudioEngine.playError();
      showToast(err.message || 'Error en el generador criptográfico.', 'error');
      return;
    }

    state.isDrawing = true;
    setControlsLocked(true);

    const started = state.drum.startDraw(drawResult, state.settings.spinDuration);
    if (!started) {
      state.isDrawing = false;
      setControlsLocked(false);
    }
  }

  function handleDrumPhaseChange(phase) {
    switch (phase) {
      case 'MIXING':
        setStageStatus('Mezclando bolas a alta velocidad...', 'bg-cyan-400 animate-ping');
        dom.spinBtnLabel.textContent = 'MEZCLANDO BOLAS...';
        dom.spinBtnIcon.classList.add('animate-spin');
        break;
      case 'EXTRACTING':
        setStageStatus('Abriendo compuerta · Extrayendo bola ganadora...', 'bg-amber-400 animate-pulse');
        dom.spinBtnLabel.textContent = 'EXTRAYENDO BOLA...';
        dom.spinBtnIcon.classList.remove('animate-spin');
        break;
      case 'REVEALING':
        setStageStatus('¡Bola extraída! Revelando ganador...', 'bg-emerald-400 animate-pulse');
        dom.spinBtnLabel.textContent = '¡REVELANDO GANADOR!';
        break;
      case 'SHOWN':
        setStageStatus('¡Ganador oficial seleccionado!', 'bg-emerald-400');
        break;
      default:
        updateStageIdleStatus();
        dom.spinBtnLabel.textContent = '¡GIRAR BOMBO / SORTEAR!';
        dom.spinBtnIcon.classList.remove('animate-spin');
        break;
    }
  }

  function handleWinnerRevealed(result) {
    const now = new Date();
    const timestamp = now.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const winnerOrder = state.winnersHistory.length + 1;
    const winnerName = result.winner.name;
    const ticketNumber = result.index + 1;

    const record = {
      order: winnerOrder,
      name: winnerName,
      ticketNumber,
      timestamp,
      totalPool: result.total,
      probabilityPercent: result.probabilityPercent,
      drawId: result.drawId,
      removedFromPool: false,
    };

    // Apply Elimination Mode if enabled
    if (state.settings.eliminationMode) {
      state.removedWinnerKeys.add(winnerName.toLowerCase());
      record.removedFromPool = true;
      rebuildActiveParticipants();
    }

    state.winnersHistory.unshift(record);
    renderAll();

    // Show modal, fire confetti, and play synthesized gala fanfare!
    openWinnerModal(record);
    global.AudioEngine.playWinnerFanfare();
    launchCelebrationConfetti();
  }

  /* ========================================================================
     WINNER MODAL & DYNAMIC LONG-NAME FONT FITTING
     ======================================================================== */

  function openWinnerModal(record) {
    dom.winnerModalTitle.textContent = `GANADOR #${record.order}`;
    dom.winnerBallNumber.textContent = `#${record.ticketNumber}`;
    dom.winnerNameDisplay.textContent = record.name;
    dom.winnerMetaTime.textContent = `🕒 ${record.timestamp}`;
    dom.winnerMetaOdds.textContent = `CSPRNG 1/${record.totalPool} (${record.probabilityPercent}%) · #${record.drawId}`;
    dom.winnerMetaRemoved.classList.toggle('hidden', !record.removedFromPool);

    dom.winnerModal.classList.remove('hidden');
    dom.winnerModal.classList.add('flex');

    // Fit winner name font size dynamically after layout paint so very long names NEVER overflow or clip
    global.requestAnimationFrame(() => {
      fitWinnerNameFontSize(record.name);
      dom.closeWinnerModalBtn.focus();
    });
  }

  function fitWinnerNameFontSize(name) {
    const el = dom.winnerNameDisplay;
    const len = name.length;

    // Smart starting size based on character length & viewport width
    const isMobile = global.innerWidth < 640;
    let fontSize;
    if (len <= 14) fontSize = isMobile ? 34 : 44;
    else if (len <= 24) fontSize = isMobile ? 28 : 36;
    else if (len <= 40) fontSize = isMobile ? 23 : 30;
    else if (len <= 65) fontSize = isMobile ? 19 : 24;
    else fontSize = isMobile ? 16 : 20;

    el.style.fontSize = `${fontSize}px`;
    el.style.overflowWrap = 'anywhere';

    // Iteratively shrink if the rendered box exceeds comfortable vertical height (180px)
    const maxHeight = isMobile ? 150 : 185;
    while (el.scrollHeight > maxHeight && fontSize > 14) {
      fontSize -= 1.5;
      el.style.fontSize = `${fontSize}px`;
    }
  }

  function closeWinnerModal() {
    dom.winnerModal.classList.add('hidden');
    dom.winnerModal.classList.remove('flex');
    state.isDrawing = false;
    setControlsLocked(false);
    state.drum.resetToIdle();
    state.drum.setParticipantCount(state.activeParticipants.length);
    renderStageCounters();
  }

  function launchCelebrationConfetti() {
    if (typeof global.confetti !== 'function') return;

    const galaColors = ['#fbbf24', '#fde68a', '#f59e0b', '#38bdf8', '#a855f7', '#ffffff'];

    // Center burst
    global.confetti({
      particleCount: 85,
      spread: 75,
      origin: { y: 0.56 },
      colors: galaColors,
      zIndex: 70,
    });

    // Side gala cannons staggered smoothly
    setTimeout(() => {
      if (typeof global.confetti !== 'function') return;
      global.confetti({
        particleCount: 55,
        angle: 60,
        spread: 60,
        origin: { x: 0.04, y: 0.65 },
        colors: galaColors,
        zIndex: 70,
      });
      global.confetti({
        particleCount: 55,
        angle: 120,
        spread: 60,
        origin: { x: 0.96, y: 0.65 },
        colors: galaColors,
        zIndex: 70,
      });
    }, 220);

    setTimeout(() => {
      if (typeof global.confetti !== 'function') return;
      global.confetti({
        particleCount: 45,
        spread: 100,
        startVelocity: 32,
        origin: { y: 0.35 },
        colors: ['#fde68a', '#fbbf24', '#ffffff'],
        zIndex: 70,
      });
    }, 520);
  }

  /* ========================================================================
     UI RENDERING & STATE SYNCHRONIZATION
     ======================================================================== */

  function renderAll() {
    renderStageCounters();
    updateStageIdleStatus();
    updateDurationButtons();
    updateSoundUI();
    renderDedupInfo();
    renderParticipantsList();
    renderHistory();
  }

  function setControlsLocked(locked) {
    dom.spinBtn.disabled = locked;
    dom.deduplicateToggle.disabled = locked;
    dom.eliminationToggle.disabled = locked;
    dom.loadSampleBtn.disabled = locked;
    dom.applyManualBtn.disabled = locked;
    dom.columnSelect.disabled = locked;
    dom.sheetSelect.disabled = locked;
    dom.hasHeaderCheckbox.disabled = locked;
    dom.clearAllParticipantsBtn.disabled = locked;
    dom.restoreRemovedBtn.disabled = locked;
    dom.durationBtns.forEach((b) => {
      b.disabled = locked;
    });
  }

  function setStageStatus(text, dotClass) {
    dom.stageStatusText.textContent = text;
    dom.stageStatusDot.className = `w-2 h-2 rounded-full ${dotClass}`;
  }

  function updateStageIdleStatus() {
    if (state.isDrawing) return;
    const count = state.activeParticipants.length;
    if (count === 0) {
      setStageStatus('Carga participantes para comenzar', 'bg-slate-500');
    } else if (count === 1) {
      setStageStatus('Añade al menos 1 participante más', 'bg-amber-400');
    } else {
      setStageStatus('Listo para sortear · CSPRNG activo', 'bg-emerald-400');
    }
  }

  function renderStageCounters() {
    const count = state.activeParticipants.length;
    dom.stageCountBadge.textContent = String(count);
    dom.tabParticipantsCount.textContent = String(count);

    if (count >= 2) {
      const pct = 100 / count;
      const pctStr = pct >= 10 ? pct.toFixed(1) : pct >= 1 ? pct.toFixed(2) : pct.toFixed(3);
      dom.stageOddsBadge.textContent = `1/${count} (${pctStr}%)`;
    } else {
      dom.stageOddsBadge.textContent = 'Prob. —';
    }
  }

  function updateDurationButtons() {
    dom.durationBtns.forEach((btn) => {
      const active = Number(btn.dataset.duration) === state.settings.spinDuration;
      if (active) {
        btn.className =
          'duration-btn px-3 py-1 rounded-lg text-xs font-semibold transition bg-amber-500 text-slate-950 shadow';
      } else {
        btn.className =
          'duration-btn px-3 py-1 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-white';
      }
    });
  }

  function updateSoundUI() {
    dom.soundIconOn.classList.toggle('hidden', !state.settings.soundEnabled);
    dom.soundIconOff.classList.toggle('hidden', state.settings.soundEnabled);
    dom.soundToggleLabel.textContent = state.settings.soundEnabled ? 'Sonido' : 'Silencio';
  }

  function renderDedupInfo() {
    if (state.settings.deduplicate) {
      dom.dedupSubtitle.textContent = 'Activo: cada persona entra una sola vez al bombo';
      if (state.duplicatesRemovedCount > 0) {
        dom.dedupBadge.textContent = `${state.duplicatesRemovedCount} omitidos`;
        dom.dedupBadge.classList.remove('hidden');
      } else {
        dom.dedupBadge.classList.add('hidden');
      }
    } else {
      dom.dedupSubtitle.textContent = 'Desactivado: permite múltiples participaciones (papeletas)';
      const uniqueCount = state.frequencyMap.size;
      const extraTickets = state.activeParticipants.length - uniqueCount;
      if (extraTickets > 0) {
        dom.dedupBadge.textContent = `${uniqueCount} únicos · ${state.activeParticipants.length} papeletas`;
        dom.dedupBadge.classList.remove('hidden');
      } else {
        dom.dedupBadge.classList.add('hidden');
      }
    }
  }

  function renderParticipantsList() {
    const container = dom.participantsListContainer;
    const total = state.activeParticipants.length;

    // Update summary & action buttons
    dom.clearAllParticipantsBtn.classList.toggle('hidden', total === 0 && state.removedWinnerCount === 0);
    if (state.removedWinnerCount > 0) {
      dom.restoreRemovedBtn.textContent = `Restaurar retirados (${state.removedWinnerCount})`;
      dom.restoreRemovedBtn.classList.remove('hidden');
    } else {
      dom.restoreRemovedBtn.classList.add('hidden');
    }

    const filtered = state.searchQuery
      ? state.activeParticipants.filter((p) =>
          p.name.toLowerCase().includes(state.searchQuery)
        )
      : state.activeParticipants;

    if (state.searchQuery) {
      dom.listSummaryText.textContent = `Mostrando ${filtered.length} de ${total} participantes`;
    } else {
      dom.listSummaryText.textContent =
        total === 1 ? '1 participante en bombo' : `${total} participantes en bombo`;
    }

    container.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'p-6 text-center text-xs text-slate-500';
      empty.textContent =
        total === 0
          ? 'No hay participantes todavía. Sube un archivo Excel/CSV, pega una lista o carga datos de prueba.'
          : 'No se encontraron participantes que coincidan con tu búsqueda.';
      container.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    const displaySlice = filtered.slice(0, state.visibleListLimit);

    displaySlice.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className =
        'flex items-center justify-between gap-2.5 px-3 py-2 hover:bg-slate-900/70 transition group';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-2.5 min-w-0';

      const numBadge = document.createElement('span');
      numBadge.className =
        'text-[10px] font-mono text-slate-500 w-6 text-right flex-shrink-0';
      numBadge.textContent = `${idx + 1}.`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'text-xs text-slate-200 break-words leading-snug';
      nameSpan.textContent = p.name;

      left.appendChild(numBadge);
      left.appendChild(nameSpan);

      // Show ticket multiplier pill if duplicates are enabled and count > 1
      if (!state.settings.deduplicate) {
        const freq = state.frequencyMap.get(p.name.toLowerCase()) || 1;
        if (freq > 1) {
          const pill = document.createElement('span');
          pill.className =
            'px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25 text-[10px] font-semibold flex-shrink-0';
          pill.textContent = `×${freq}`;
          pill.title = `${freq} participaciones en el bombo`;
          left.appendChild(pill);
        }
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className =
        'w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition flex-shrink-0';
      delBtn.title = `Eliminar a ${p.name}`;
      delBtn.setAttribute('aria-label', `Eliminar a ${p.name}`);
      delBtn.innerHTML =
        '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      delBtn.addEventListener('click', () => removeSingleParticipant(p.id));

      row.appendChild(left);
      row.appendChild(delBtn);
      frag.appendChild(row);
    });

    if (filtered.length > state.visibleListLimit) {
      const moreWrap = document.createElement('div');
      moreWrap.className = 'p-2.5 text-center';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className =
        'px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 transition';
      moreBtn.textContent = `Mostrar más (${filtered.length - state.visibleListLimit} restantes)`;
      moreBtn.addEventListener('click', () => {
        state.visibleListLimit += LIST_PAGE_SIZE;
        renderParticipantsList();
      });
      moreWrap.appendChild(moreBtn);
      frag.appendChild(moreWrap);
    }

    container.appendChild(frag);
  }

  function renderHistory() {
    const count = state.winnersHistory.length;
    dom.tabHistoryCount.textContent = String(count);
    dom.tabHistoryCount.className =
      count > 0
        ? 'px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-300 font-bold'
        : 'px-2 py-0.5 rounded-full text-[11px] bg-slate-800 text-slate-400 font-bold';

    const hasHistory = count > 0;
    dom.copyHistoryBtn.disabled = !hasHistory;
    dom.exportCsvBtn.disabled = !hasHistory;
    dom.exportTxtBtn.disabled = !hasHistory;
    dom.clearHistoryBtn.disabled = !hasHistory;

    const container = dom.historyListContainer;
    container.innerHTML = '';

    if (!hasHistory) {
      const empty = document.createElement('div');
      empty.className =
        'p-8 text-center rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-2';
      empty.innerHTML = `
        <div class="w-11 h-11 mx-auto rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400/60 text-lg">🏆</div>
        <p class="text-xs font-semibold text-slate-300">Aún no hay ganadores registrados</p>
        <p class="text-[11px] text-slate-500">Cada ganador que salga del bombo quedará registrado aquí con su hora exacta.</p>
      `;
      container.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    state.winnersHistory.forEach((item) => {
      const card = document.createElement('div');
      card.className =
        'p-3.5 rounded-2xl bg-slate-950/75 border border-amber-500/20 hover:border-amber-400/40 transition flex items-start gap-3';

      const rankBadge = document.createElement('div');
      const medalColors =
        item.order === 1
          ? 'from-amber-300 to-amber-600 text-slate-950'
          : item.order === 2
            ? 'from-slate-200 to-slate-400 text-slate-950'
            : item.order === 3
              ? 'from-orange-300 to-amber-700 text-slate-950'
              : 'from-slate-700 to-slate-800 text-amber-300';
      rankBadge.className = `w-9 h-9 rounded-xl bg-gradient-to-br ${medalColors} font-display font-extrabold text-xs flex items-center justify-center flex-shrink-0 shadow`;
      rankBadge.textContent = `${item.order}º`;

      const body = document.createElement('div');
      body.className = 'min-w-0 flex-1';

      const nameEl = document.createElement('div');
      nameEl.className = 'text-sm font-bold text-slate-100 break-words leading-snug';
      nameEl.textContent = item.name;

      const metaEl = document.createElement('div');
      metaEl.className = 'mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-400';
      metaEl.innerHTML = `
        <span>🕒 ${item.timestamp}</span>
        <span class="font-mono text-emerald-400/90">1/${item.totalPool}</span>
        <span class="font-mono text-slate-500">#${item.drawId}</span>
      `;

      body.appendChild(nameEl);
      body.appendChild(metaEl);

      card.appendChild(rankBadge);
      card.appendChild(body);
      frag.appendChild(card);
    });

    container.appendChild(frag);
  }

  /* ========================================================================
     TABS, EXPORTS, FULLSCREEN & TOASTS
     ======================================================================== */

  function switchMainTab(tab) {
    state.activeTab = tab;
    const isParticipants = tab === 'participants';

    dom.panelParticipants.classList.toggle('hidden', !isParticipants);
    dom.panelHistory.classList.toggle('hidden', isParticipants);

    dom.tabParticipantsBtn.className = isParticipants
      ? 'py-2.5 px-3 rounded-2xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition bg-slate-800/90 text-amber-300 border border-amber-400/25 shadow-sm'
      : 'py-2.5 px-3 rounded-2xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition text-slate-400 hover:text-slate-200 border border-transparent';

    dom.tabHistoryBtn.className = !isParticipants
      ? 'py-2.5 px-3 rounded-2xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition bg-slate-800/90 text-amber-300 border border-amber-400/25 shadow-sm'
      : 'py-2.5 px-3 rounded-2xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition text-slate-400 hover:text-slate-200 border border-transparent';
  }

  function switchSourceMode(mode) {
    state.sourceMode = mode;
    const isExcel = mode === 'excel';

    dom.excelSection.classList.toggle('hidden', !isExcel);
    dom.manualSection.classList.toggle('hidden', isExcel);

    dom.sourceExcelBtn.className = isExcel
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold transition bg-amber-500/20 text-amber-300 border border-amber-500/30'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-slate-200 border border-transparent';

    dom.sourceManualBtn.className = !isExcel
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold transition bg-amber-500/20 text-amber-300 border border-amber-500/30'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-slate-200 border border-transparent';
  }

  async function handleCopyHistory() {
    if (state.winnersHistory.length === 0) return;
    const chronological = state.winnersHistory.slice().reverse();
    const lines = [
      '🏆 RESULTADOS DEL SORTEO (SorteoPro CSPRNG)',
      '-------------------------------------------',
      ...chronological.map(
        (w) => `${w.order}º Premio: ${w.name} | Hora: ${w.timestamp} | Prob: 1/${w.totalPool} | ID: #${w.drawId}`
      ),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      global.AudioEngine.playClick();
      showToast('Resultados copiados al portapapeles.', 'success');
    } catch (_) {
      showToast('No se pudo copiar automáticamente. Usa Exportar TXT o CSV.', 'warning');
    }
  }

  function handleExportCsv() {
    if (state.winnersHistory.length === 0) return;
    const chronological = state.winnersHistory.slice().reverse();
    const escapeCsv = (val) => `"${String(val).replace(/"/g, '""')}"`;

    const rows = [
      ['Premio', 'Ganador', 'Hora', 'Participantes_En_Bombo', 'Probabilidad_%', 'ID_CSPRNG'],
      ...chronological.map((w) => [
        `${w.order}º`,
        w.name,
        w.timestamp,
        w.totalPool,
        `${w.probabilityPercent}%`,
        w.drawId,
      ]),
    ];

    // Include UTF-8 BOM so Microsoft Excel opens Spanish accents cleanly
    const csvContent = '\uFEFF' + rows.map((r) => r.map(escapeCsv).join(',')).join('\r\n');
    triggerDownload(csvContent, `ganadores-sorteo-${getFileDateStamp()}.csv`, 'text/csv;charset=utf-8;');
    global.AudioEngine.playClick();
    showToast('Archivo CSV de ganadores descargado.', 'success');
  }

  function handleExportTxt() {
    if (state.winnersHistory.length === 0) return;
    const chronological = state.winnersHistory.slice().reverse();
    const lines = [
      '====================================================',
      '   ACTA DE RESULTADOS — SORTEOPRO GALA (CSPRNG)',
      `   Fecha: ${new Date().toLocaleDateString('es-ES')}`,
      '====================================================',
      '',
      ...chronological.map(
        (w) =>
          `${String(w.order).padStart(2, '0')}º GANADOR: ${w.name}\n` +
          `    Hora: ${w.timestamp} | Bola #${w.ticketNumber} | Probabilidad: 1/${w.totalPool} (${w.probabilityPercent}%) | ID: #${w.drawId}\n`
      ),
    ];

    triggerDownload(lines.join('\n'), `ganadores-sorteo-${getFileDateStamp()}.txt`, 'text/plain;charset=utf-8;');
    global.AudioEngine.playClick();
    showToast('Archivo TXT de ganadores descargado.', 'success');
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getFileDateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        showToast('Tu navegador no permitió activar pantalla completa.', 'info');
      });
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  function showToast(message, type = 'info') {
    const styles = {
      success: 'bg-emerald-950/95 border-emerald-400/45 text-emerald-100',
      warning: 'bg-amber-950/95 border-amber-400/45 text-amber-100',
      error: 'bg-rose-950/95 border-rose-400/45 text-rose-100',
      info: 'bg-slate-900/95 border-cyan-400/40 text-slate-100',
    };

    const icons = {
      success: '✓',
      warning: '⚠',
      error: '✕',
      info: 'ℹ',
    };

    const toast = document.createElement('div');
    toast.className = `toast-item pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl text-xs sm:text-sm font-medium ${styles[type] || styles.info}`;
    toast.innerHTML = `
      <span class="font-bold text-sm leading-5 flex-shrink-0">${icons[type] || icons.info}</span>
      <span class="leading-snug">${escapeHtml(message)}</span>
    `;

    dom.toastContainer.appendChild(toast);

    // Limit stacked toasts cleanly
    while (dom.toastContainer.children.length > 3) {
      dom.toastContainer.removeChild(dom.toastContainer.firstChild);
    }

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      setTimeout(() => {
        if (toast.parentElement) toast.parentElement.removeChild(toast);
      }, 260);
    }, 3800);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
