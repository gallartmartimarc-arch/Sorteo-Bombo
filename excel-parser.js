/**
 * ExcelParser — Client-side Excel (.xlsx, .xls) & CSV loader using SheetJS
 * Features smart text-column auto-detection, UTF-8 / Windows-1252 fallback for CSV,
 * whitespace sanitization, and configurable deduplication.
 */
(function (global) {
  'use strict';

  const ALLOWED_EXTENSIONS = ['xlsx', 'xls', 'csv'];

  const NAME_HEADER_KEYWORDS = [
    'nombre',
    'nombres',
    'participante',
    'participantes',
    'name',
    'full name',
    'fullname',
    'persona',
    'personas',
    'cliente',
    'clientes',
    'jugador',
    'jugadores',
    'alumno',
    'alumnos',
    'empleado',
    'empleados',
    'usuario',
    'usuarios',
    'ganador',
    'asistente',
    'invitado',
  ];

  const GENERIC_HEADER_KEYWORDS = [
    ...NAME_HEADER_KEYWORDS,
    'id',
    'nº',
    'no',
    'num',
    'numero',
    'número',
    'email',
    'correo',
    'mail',
    'telefono',
    'teléfono',
    'ciudad',
    'pais',
    'país',
    'departamento',
    'equipo',
    'papeleta',
    'ticket',
    'fecha',
    'apellido',
    'apellidos',
  ];

  const SAMPLE_PARTICIPANTS = [
    'Sofía Martínez Gómez',
    'Alejandro Rodríguez López',
    'Valentina García Fernández',
    'Mateo Sánchez Ruiz',
    'Lucía Hernández Díaz',
    'Diego Torres Moreno',
    'Camila Ramírez Navarro',
    'Sebastián Morales Ortega',
    'María de los Ángeles Fernández-Villaverde y Castellanos',
    'Nicolás Castro Delgado',
    'Isabella Vargas Romero',
    'Emiliano Mendoza Gil',
    'Paula Jiménez Serrano',
    'Daniel Herrera Blanco',
    'Martina Suárez Molina',
    'Lucas Ortega Ramos',
    'Elena Domínguez Iglesias',
    'Gabriel Vázquez Medina',
    'Adriana Peña Cortés',
    'Hugo Flores Garrido',
    'Clara Lozano Castillo',
    'Javier Prieto Santos',
    'Aitana Rubio Méndez',
    'Bruno Cabrera Núñez',
    'Sofía Martínez Gómez', // Duplicado intencional para probar el filtro
    'Noa León Guerrero',
    'Marco Vega Cano',
    'Carlota Ibáñez Pascual',
    'Francisco Javier Maximiliano de la Santísima Trinidad',
    'Valeria Campos Herrera',
  ];

  function getFileExtension(fileName) {
    if (!fileName || typeof fileName !== 'string') return '';
    const parts = fileName.toLowerCase().split('.');
    return parts.length > 1 ? parts.pop() : '';
  }

  function sanitizeText(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isPureNumeric(str) {
    if (!str) return false;
    return /^[+-]?(\d+([.,]\d+)?)$/.test(str.trim());
  }

  function excelColumnLetter(index) {
    let letter = '';
    let n = index;
    while (n >= 0) {
      letter = String.fromCharCode((n % 26) + 65) + letter;
      n = Math.floor(n / 26) - 1;
    }
    return letter;
  }

  /**
   * Reads a File object (.xlsx, .xls, .csv) into a SheetJS Workbook.
   */
  async function readWorkbook(file) {
    if (!global.XLSX) {
      throw new Error(
        'La librería SheetJS (XLSX) no se ha cargado correctamente. Comprueba tu conexión a internet.'
      );
    }

    if (!file) {
      throw new Error('No se ha seleccionado ningún archivo.');
    }

    const ext = getFileExtension(file.name);
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new Error(
        `Formato no soportado (.${ext || 'desconocido'}). Usa archivos .xlsx, .xls o .csv.`
      );
    }

    if (file.size === 0) {
      throw new Error('El archivo seleccionado está vacío.');
    }

    const buffer = await file.arrayBuffer();

    let workbook;
    if (ext === 'csv') {
      // Try UTF-8 first; if replacement character appears, fallback to Windows-1252 (common in Spanish Excel)
      let text = new TextDecoder('utf-8').decode(buffer);
      if (text.includes('\uFFFD')) {
        try {
          text = new TextDecoder('windows-1252').decode(buffer);
        } catch (_) {
          // Keep UTF-8 text if windows-1252 decoder is unavailable
        }
      }
      // Strip UTF-8 BOM if present
      text = text.replace(/^\uFEFF/, '');
      workbook = global.XLSX.read(text, { type: 'string', raw: false });
    } else {
      workbook = global.XLSX.read(new Uint8Array(buffer), {
        type: 'array',
        raw: false,
      });
    }

    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('El archivo no contiene hojas válidas.');
    }

    return {
      workbook,
      sheetNames: workbook.SheetNames,
      fileName: file.name,
    };
  }

  /**
   * Extracts 2D rows and analyzes columns for a given sheet in a workbook.
   */
  function analyzeSheet(workbook, sheetName) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) {
      throw new Error(`No se encontró la hoja "${sheetName}".`);
    }

    const rawRows = global.XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    // Filter completely empty rows
    const rows = rawRows.filter(
      (row) => Array.isArray(row) && row.some((cell) => sanitizeText(cell) !== '')
    );

    if (rows.length === 0) {
      return {
        rows: [],
        hasHeader: false,
        columns: [],
        recommendedColIndex: 0,
      };
    }

    const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
    const hasHeader = detectHeaderRow(rows, maxCols);

    const columns = [];
    let bestColIndex = 0;
    let bestScore = -Infinity;

    const dataStart = hasHeader && rows.length > 1 ? 1 : 0;

    for (let col = 0; col < maxCols; col++) {
      const headerCell = sanitizeText(rows[0][col]);
      let nonEmptyCount = 0;
      let textCount = 0;
      let numericCount = 0;
      let sampleValue = '';

      for (let r = dataStart; r < rows.length; r++) {
        const val = sanitizeText(rows[r][col]);
        if (val !== '') {
          nonEmptyCount++;
          if (!sampleValue) sampleValue = val;
          if (isPureNumeric(val)) {
            numericCount++;
          } else {
            textCount++;
          }
        }
      }

      // Skip columns that have literally zero data anywhere
      if (nonEmptyCount === 0 && headerCell === '') continue;

      const colLetter = excelColumnLetter(col);
      const displayLabel =
        hasHeader && headerCell
          ? `${colLetter}: ${headerCell}`
          : sampleValue
            ? `Columna ${colLetter} (ej: ${sampleValue.slice(0, 22)}${sampleValue.length > 22 ? '…' : ''})`
            : `Columna ${colLetter}`;

      // Score column for smart auto-detection (prefers first text / name column)
      let score = 0;
      const lowerHeader = headerCell.toLowerCase();

      if (hasHeader && NAME_HEADER_KEYWORDS.some((kw) => lowerHeader === kw || lowerHeader.includes(kw))) {
        score += 1000;
      }

      if (textCount > 0) {
        score += 300;
        const textRatio = textCount / Math.max(1, nonEmptyCount);
        score += textRatio * 120;
      } else if (numericCount > 0) {
        score += 10;
      }

      // Slight preference for earlier columns when tied ("first column with text by default")
      score -= col * 8;

      if (score > bestScore) {
        bestScore = score;
        bestColIndex = col;
      }

      columns.push({
        index: col,
        letter: colLetter,
        header: headerCell,
        label: displayLabel,
        nonEmptyCount,
        textCount,
        sampleValue,
      });
    }

    if (columns.length === 0) {
      return {
        rows: [],
        hasHeader: false,
        columns: [],
        recommendedColIndex: 0,
      };
    }

    return {
      rows,
      hasHeader,
      columns,
      recommendedColIndex: bestColIndex,
    };
  }

  function detectHeaderRow(rows, maxCols) {
    if (rows.length < 2) return false;
    const firstRow = rows[0];
    const secondRow = rows[1];

    let keywordHits = 0;
    let typeMismatch = 0;
    let firstRowNonEmpty = 0;

    for (let c = 0; c < maxCols; c++) {
      const h = sanitizeText(firstRow[c]);
      const d = sanitizeText(secondRow[c]);
      if (!h) continue;
      firstRowNonEmpty++;

      const lower = h.toLowerCase();
      if (GENERIC_HEADER_KEYWORDS.some((kw) => lower === kw || lower.includes(kw))) {
        keywordHits++;
      }

      // Header is non-numeric text while row below is numeric (e.g. "ID" / "1")
      if (!isPureNumeric(h) && isPureNumeric(d)) {
        typeMismatch++;
      }
    }

    if (keywordHits > 0) return true;
    if (typeMismatch > 0 && firstRowNonEmpty > 1) return true;
    return false;
  }

  /**
   * Extracts clean participant names from a specific column in parsed rows.
   */
  function extractColumnEntries(rows, colIndex, hasHeader) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const startRow = hasHeader && rows.length > 1 ? 1 : 0;
    const entries = [];
    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      const cleaned = sanitizeText(row[colIndex]);
      if (cleaned !== '') {
        entries.push(cleaned);
      }
    }
    return entries;
  }

  /**
   * Parses manual pasted text (one name per line).
   */
  function parseManualText(text) {
    if (!text || typeof text !== 'string') return [];
    return text
      .split(/\r?\n/)
      .map((line) => sanitizeText(line))
      .filter((line) => line !== '');
  }

  /**
   * Applies cleaning and optional deduplication to a list of raw entries.
   * Returns active entries list plus stats.
   */
  function processEntries(rawEntries, deduplicate = true) {
    const cleaned = [];
    const seen = new Set();
    let duplicatesRemoved = 0;
    const frequencyMap = new Map();

    for (const raw of rawEntries) {
      const name = sanitizeText(raw);
      if (!name) continue;
      const key = name.toLowerCase();

      if (deduplicate) {
        if (seen.has(key)) {
          duplicatesRemoved++;
          continue;
        }
        seen.add(key);
        cleaned.push(name);
        frequencyMap.set(key, 1);
      } else {
        cleaned.push(name);
        frequencyMap.set(key, (frequencyMap.get(key) || 0) + 1);
      }
    }

    return {
      entries: cleaned,
      totalCount: cleaned.length,
      uniqueCount: frequencyMap.size,
      duplicatesRemoved,
      frequencyMap,
    };
  }

  function getSampleParticipants() {
    return SAMPLE_PARTICIPANTS.slice();
  }

  global.ExcelParser = {
    readWorkbook,
    analyzeSheet,
    extractColumnEntries,
    parseManualText,
    processEntries,
    sanitizeText,
    getSampleParticipants,
  };
})(window);
