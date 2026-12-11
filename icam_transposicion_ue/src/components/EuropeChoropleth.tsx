// @ts-nocheck
import React, { useEffect, useMemo, useRef, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import { scaleQuantize } from "d3-scale";
import { format } from "d3-format";
import { csvParse } from "d3-dsv";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

type Props = {
  data?: Record<string, number>;
  dataUrl?: string;
  isoField?: string;
  valueField?: string;
  nameField?: string;
  geographyUrl?: string;
  title?: string;
  height?: number;
  colors?: string[];
  labels?: Record<string, string>;
};

const DEFAULT_COLORS = ["#A8C5E8","#7BA5D9","#5085C9","#2D63B0","#1A4A8A","#0F2C59"];
const fmt = (v?: number) => (v == null || Number.isNaN(v) ? "—" : format(",.0f")(v));
const getISO3 = (p: any) => (p?.ISO3_CODE || p?.ISO_A3 || p?.ADM0_A3 || p?.iso_a3 || p?.ISO3 || "").toString().toUpperCase();
const getName = (p: any) => (p?.NAME || p?.NAME_LONG || p?.name || "").toString();

const LEGEND_W = 260;
const LEGEND_H = 12;
const LEGEND_CARD_PAD = 10;
const LEGEND_TITLE_GAP = 2;
export const LEGEND_MARGIN_TOP = 25;
const LEGEND_TITLE_MARGIN_TOP = 12;
const LEGEND_TITLE_MARGIN_BOTTOM = 5;

const ZBTN_W = 36;
const ZBTN_H = 32;
const ZBTN_GAP = 8;

const PAN_GAIN_MIN = 1;
const PAN_GAIN_MAX = 3;
const PAN_GAIN_CURVE = 0.7;
const panGain = (s: number) =>
  Math.min(PAN_GAIN_MAX, Math.max(PAN_GAIN_MIN, Math.pow(Math.max(s, 1), PAN_GAIN_CURVE)));

export default function EuropeChoropleth({
  data,
  dataUrl,
  isoField = "ISO3",
  valueField = "DIRECTIVAS",
  nameField = "PAISES",
  geographyUrl,
  title = "Directivas pendientes UE - Mapa",
  height = 520,
  colors = DEFAULT_COLORS,
  labels = {},
}: Props) {
  const [features, setFeatures] = useState<any[]>([]);
  const [remoteData, setRemoteData] = useState<Record<string, number>>({});
  const [remoteLabels, setRemoteLabels] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const isMobile = size.w <= 640;

  const tipGroupRef = useRef<SVGGElement | null>(null);
  const tipNameRef = useRef<HTMLDivElement | null>(null);
  const tipValueRef = useRef<HTMLSpanElement | null>(null);
  const currentISORef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingPosRef = useRef<{ x: number; y: number } | null>(null);

  const mapGroupRef = useRef<SVGGElement | null>(null);
  const zScaleRef = useRef(1);
  const zTranslateRef = useRef({ x: 0, y: 0 });
  const isPanningRef = useRef(false);
  const panLastRef = useRef<{ x: number; y: number } | null>(null);
  const panRafRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const href = geographyUrl ?? new URL("../data/europe.geojson", import.meta.url).toString();
        const res = await fetch(href);
        const topoOrGeo = await res.json();
        const fc = topoOrGeo?.type === "Topology"
          ? (feature as any)(topoOrGeo, topoOrGeo.objects[Object.keys(topoOrGeo.objects)[0]])
          : topoOrGeo;
        if (alive && fc?.features) setFeatures(fc.features);
      } catch (err) {
        console.error(err);
      }
    })();
    return () => { alive = false; };
  }, [geographyUrl]);

  useEffect(() => {
    let alive = true;
    setLoadError(null);
    if (!dataUrl) { setRemoteData({}); setRemoteLabels({}); return; }

    (async () => {
      try {
        const res = await fetch(dataUrl, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const rows = csvParse(text);
        const valMap: Record<string, number> = {};
        const nameMap: Record<string, string> = {};

        const headers = new Set(rows.columns.map(c => (c || "").toString()));
        const isoCandidates = [isoField, "ISO3", "iso_a3", "ADM0_A3", "Country Code", "CODE", "ISO"];
        const valCandidates = [valueField, "DIRECTIVAS", "value", "Value", "valor", "count", "n"];
        const nameCandidates = [nameField, "PAISES", "PAIS", "Pais", "Country", "NAME", "name"];

        const pick = (cands: string[]) =>
          cands.find(c => headers.has(c)) ||
          cands.find(c => headers.has(c.toUpperCase())) ||
          cands.find(c => headers.has(c.toLowerCase()));

        const isoCol = pick(isoCandidates) || isoField;
        const valCol = pick(valCandidates) || valueField;
        const nameCol = pick(nameCandidates) || nameField;

        rows.forEach((r: any) => {
          const iso = (r[isoCol] ?? "").toString().trim().toUpperCase();
          const raw = r[valCol];
          const num = Number(String(raw).replace(/[\s,]+/g, ""));
          if (iso && Number.isFinite(num)) valMap[iso] = num;

          const nm = (r[nameCol] ?? "").toString().trim();
          if (iso && nm) nameMap[iso] = nm;
        });

        if (alive) {
          setRemoteData(valMap);
          setRemoteLabels(nameMap);
        }
      } catch (err: any) {
        console.error(err);
        if (alive) setLoadError(err?.message || "Error al cargar CSV");
      }
    })();

    return () => { alive = false; };
  }, [dataUrl, isoField, valueField, nameField]);

  const effectiveData: Record<string, number> = useMemo(
    () => (data && Object.keys(data).length ? data : remoteData),
    [data, remoteData]
  );

  const effectiveLabels: Record<string, string> = useMemo(
    () => ({ ...remoteLabels, ...(labels || {}) }),
    [remoteLabels, labels]
  );

  const values = useMemo(() => Object.values(effectiveData).filter((v) => Number.isFinite(v)) as number[], [effectiveData]);
  const domain: [number, number] = values.length ? [Math.min(...values), Math.max(...values)] : [0, 0];
  const colorScale = useMemo(() => scaleQuantize<string>().domain(domain).range(colors), [domain[0], domain[1], colors]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ro = new ResizeObserver(() => {
      const w = svg.clientWidth;
      setSize({ w, h: height });
      svg.setAttribute("viewBox", `0 0 ${w} ${height}`);
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [height]);

  const RIGHT_SHIFT = 20;
  const projection = useMemo(
    () => geoMercator().center([15, 55]).scale(380).translate([size.w / 2 + RIGHT_SHIFT, height / 2]),
    [size.w, height]
  );
  const path = useMemo(() => geoPath(projection), [projection]);

  const scheduleTooltipMove = (x: number, y: number) => {
    pendingPosRef.current = { x, y };
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const pos = pendingPosRef.current;
        if (!pos || !tipGroupRef.current) return;
        tipGroupRef.current.setAttribute("transform", `translate(${pos.x},${pos.y})`);
      });
    }
  };
  const clampPos = (x: number, y: number) => {
    const TW = 240, TH = 110, PAD = 8;
    const { w, h } = size;
    const cx = Math.max(PAD, Math.min(x + 12, w - TW - PAD));
    const cy = Math.max(PAD, Math.min(y - TH / 2, h - TH - PAD));
    return { x: cx, y: cy };
  };

  const onPointerMoveTooltip = (e: React.PointerEvent, f: any) => {
    if (isPanningRef.current) return;
    const iso = getISO3(f.properties);
    if (iso !== currentISORef.current) {
      currentISORef.current = iso;
      const val = effectiveData[iso];
      if (tipNameRef.current) tipNameRef.current.textContent = effectiveLabels[iso] || getName(f.properties) || iso;
      if (tipValueRef.current) tipValueRef.current.textContent = fmt(val);
    }
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    const { x, y } = clampPos(rawX, rawY);
    scheduleTooltipMove(x, y);
  };

  const onPointerEnterTooltip = (e: React.PointerEvent, f: any) => {
    if (isPanningRef.current || !tipGroupRef.current) return;
    const iso = getISO3(f.properties);
    currentISORef.current = iso;
    const val = effectiveData[iso];
    if (tipNameRef.current) tipNameRef.current.textContent = effectiveLabels[iso] || getName(f.properties) || iso;
    if (tipValueRef.current) tipValueRef.current.textContent = fmt(val);
    tipGroupRef.current.style.display = "block";
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    const { x, y } = clampPos(rawX, rawY);
    scheduleTooltipMove(x, y);
  };

  const onPointerLeaveTooltip = () => {
    if (tipGroupRef.current) tipGroupRef.current.style.display = "none";
    currentISORef.current = null;
  };

  const applyTransform = () => {
    if (!mapGroupRef.current) return;
    const { x, y } = zTranslateRef.current, s = zScaleRef.current;
    mapGroupRef.current.setAttribute("transform", `translate(${x},${y}) scale(${s})`);
  };

  const disableHitTest = () => { if (mapGroupRef.current) mapGroupRef.current.style.pointerEvents = "none"; };
  const enableHitTest = () => { if (mapGroupRef.current) mapGroupRef.current.style.pointerEvents = "auto"; };

  const zoomTo = (nextScale: number) => {
    const cx = size.w / 2, cy = height / 2;
    const s0 = zScaleRef.current, s1 = Math.min(6, Math.max(0.8, nextScale));
    if (s1 === s0) return;
    disableHitTest();
    const { x: tx0, y: ty0 } = zTranslateRef.current;
    const tx1 = cx - (s1 / s0) * (cx - tx0), ty1 = cy - (s1 / s0) * (cy - ty0);
    zScaleRef.current = s1; zTranslateRef.current = { x: tx1, y: ty1 };
    applyTransform();
    if (tipGroupRef.current) tipGroupRef.current.style.display = "none"; currentISORef.current = null;
    requestAnimationFrame(enableHitTest);
  };
  const zoomIn = () => zoomTo(zScaleRef.current * 1.25);
  const zoomOut = () => zoomTo(zScaleRef.current / 1.25);
  const zoomReset = () => {
    disableHitTest();
    zScaleRef.current = 1; zTranslateRef.current = { x: 0, y: 0 }; applyTransform();
    if (tipGroupRef.current) tipGroupRef.current.style.display = "none"; currentISORef.current = null;
    requestAnimationFrame(enableHitTest);
  };

  const onPointerDownPan = (e: React.PointerEvent) => {
    if (!svgRef.current) return;
    isPanningRef.current = true;
    panLastRef.current = { x: e.clientX, y: e.clientY };
    svgRef.current.style.cursor = "grabbing";
    disableHitTest();
    if (tipGroupRef.current) tipGroupRef.current.style.display = "none";
    currentISORef.current = null;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const onPointerMovePan = (e: React.PointerEvent) => {
    if (!isPanningRef.current || !panLastRef.current) return;
    const dx = e.clientX - panLastRef.current.x, dy = e.clientY - panLastRef.current.y;
    panLastRef.current = { x: e.clientX, y: e.clientY };
    const s = zScaleRef.current || 1;
    const g = panGain(s);
    zTranslateRef.current = {
      x: zTranslateRef.current.x + (dx / s) * g,
      y: zTranslateRef.current.y + (dy / s) * g
    };
    if (panRafRef.current == null) {
      panRafRef.current = requestAnimationFrame(() => {
        panRafRef.current = null;
        applyTransform();
      });
    }
  };

  const endPan = (e?: React.PointerEvent) => {
    if (!svgRef.current) return;
    isPanningRef.current = false;
    panLastRef.current = null;
    svgRef.current.style.cursor = "default";
    requestAnimationFrame(enableHitTest);
    if (e) (e.target as Element).releasePointerCapture?.(e.pointerId);
  };

  const legendMetrics = useMemo(() => {
    const x0 = (size.w - LEGEND_W) / 2;
    const y0 = LEGEND_MARGIN_TOP;
    const cardW = LEGEND_W + LEGEND_CARD_PAD * 2;
    const cardH = LEGEND_H + 28 + LEGEND_TITLE_MARGIN_TOP + LEGEND_TITLE_MARGIN_BOTTOM;
    return { x0, y0, cardW, cardH };
  }, [size.w]);

  const Legend = () => {
    const { x0, y0 } = legendMetrics;
    const ramps = colorScale.range();
    const step = LEGEND_W / ramps.length;
    const minLabel = fmt(domain[0]);
    const maxLabel = fmt(domain[1]);

    const titleY = y0 - LEGEND_TITLE_GAP - LEGEND_TITLE_MARGIN_BOTTOM;
    const cardX = x0 - LEGEND_CARD_PAD;
    const cardY = y0 - LEGEND_CARD_PAD - LEGEND_TITLE_MARGIN_TOP;
    const cardW = LEGEND_W + LEGEND_CARD_PAD * 2;
    const cardH = LEGEND_H + 28 + LEGEND_TITLE_MARGIN_TOP + LEGEND_TITLE_MARGIN_BOTTOM;

    return (
      <g aria-label="Leyenda de colores" pointerEvents="none">
        <rect x={cardX} y={cardY} width={cardW} height={cardH} rx={10} ry={10} fill="#fff" stroke="#e5e7eb" />
        <text x={x0 + LEGEND_W / 2} y={titleY} textAnchor="middle" fontSize="10" fill="#6B7280" style={{ letterSpacing: "0.06em" }}>
          Directivas pendientes de transponer
        </text>
        {ramps.map((c, i) => (<rect key={i} x={x0 + i * step} y={y0} width={step} height={LEGEND_H} fill={c} />))}
        <rect x={x0} y={y0} width={LEGEND_W} height={LEGEND_H} fill="none" stroke="#e5e7eb" />
        <text x={x0} y={y0 + LEGEND_H + 14} fontSize="11" fill="#374151">{minLabel}</text>
        <text x={x0 + LEGEND_W} y={y0 + LEGEND_H + 14} fontSize="11" fill="#374151" textAnchor="end">{maxLabel}</text>
      </g>
    );
  };

  // Función para generar PDF del mapa
  const downloadMapPDF = async () => {
    try {
      // Crear el PDF
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      let yPosition = 20;

      // Título del documento
      pdf.setFontSize(18);
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(15, 44, 89); // Color ICAM
      pdf.text("Directivas pendientes de transponer", pageWidth / 2, yPosition, {
        align: "center",
      });
      yPosition += 10;

      // Subtítulo
      pdf.setFontSize(11);
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(100, 100, 100);
      const fechaActual = new Date().toLocaleDateString("es-ES", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      pdf.text(
        `Estados miembros de la Unión Europea - ${fechaActual}`,
        pageWidth / 2,
        yPosition,
        { align: "center" }
      );
      yPosition += 15;

      // Preparar datos para la tabla
      const tableData: any[] = [];
      
      // Obtener datos ordenados
      Object.keys(effectiveData)
        .sort((a, b) => (effectiveData[b] || 0) - (effectiveData[a] || 0))
        .forEach((iso) => {
          const nombre = effectiveLabels[iso] || iso;
          const valor = effectiveData[iso];
          if (Number.isFinite(valor)) {
            tableData.push([nombre, valor.toString()]);
          }
        });

      // Título de la tabla
      pdf.setFontSize(14);
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(15, 44, 89);
      pdf.text("Directivas pendientes por país", 20, yPosition);
      yPosition += 8;

      // Generar tabla
      autoTable(pdf, {
        startY: yPosition,
        head: [["País", "Directivas pendientes"]],
        body: tableData,
        theme: "striped",
        headStyles: {
          fillColor: [15, 44, 89],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          halign: "center",
        },
        bodyStyles: {
          textColor: [50, 50, 50],
        },
        alternateRowStyles: {
          fillColor: [249, 250, 251],
        },
        columnStyles: {
          0: { cellWidth: 120, halign: "left" },
          1: { cellWidth: 50, halign: "center" },
        },
        margin: { left: 20, right: 20 },
      });

      // Pie de página en la última página
      const totalPages = (pdf as any).internal.pages.length - 1;
      for (let i = 1; i <= totalPages; i++) {
        pdf.setPage(i);
        pdf.setFontSize(9);
        pdf.setTextColor(150, 150, 150);
        pdf.text(
          `Página ${i} de ${totalPages}`,
          pageWidth / 2,
          pageHeight - 10,
          { align: "center" }
        );
        pdf.text("Fuente: ICAM y Newtral", 20, pageHeight - 10);
      }

      // Guardar PDF
      const fileName = `directivas_ue_mapa_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`;
      pdf.save(fileName);
    } catch (error) {
      console.error("Error generando PDF:", error);
      alert("Error al generar el PDF. Por favor, inténtelo de nuevo.");
    }
  };

  // Función para descargar CSV del mapa con formato correcto para Excel
  const downloadMapCSV = async () => {
    try {
      if (!dataUrl) {
        alert("No hay datos disponibles para descargar");
        return;
      }

      // Cargar datos frescos desde la URL
      const res = await fetch(dataUrl, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const rows = csvParse(text);
      
      // Procesar datos
      const valMap: Record<string, number> = {};
      const nameMap: Record<string, string> = {};

      const headers = new Set(rows.columns.map(c => (c || "").toString()));
      const isoCandidates = [isoField, "ISO3", "iso_a3", "ADM0_A3", "Country Code", "CODE", "ISO"];
      const valCandidates = [valueField, "DIRECTIVAS", "value", "Value", "valor", "count", "n"];
      const nameCandidates = [nameField, "PAISES", "PAIS", "Pais", "Country", "NAME", "name"];

      const pick = (cands: string[]) =>
        cands.find(c => headers.has(c)) ||
        cands.find(c => headers.has(c.toUpperCase())) ||
        cands.find(c => headers.has(c.toLowerCase()));

      const isoCol = pick(isoCandidates) || isoField;
      const valCol = pick(valCandidates) || valueField;
      const nameCol = pick(nameCandidates) || nameField;

      rows.forEach((r: any) => {
        const iso = (r[isoCol] ?? "").toString().trim().toUpperCase();
        const raw = r[valCol];
        const num = Number(String(raw).replace(/[\s,]+/g, ""));
        if (iso && Number.isFinite(num)) valMap[iso] = num;

        const nm = (r[nameCol] ?? "").toString().trim();
        if (iso && nm) nameMap[iso] = nm;
      });

      // Combinar con labels proporcionados
      const finalLabels = { ...nameMap, ...(labels || {}) };

      // Preparar datos ordenados
      const csvData: string[][] = [];
      
      Object.keys(valMap)
        .sort((a, b) => (valMap[b] || 0) - (valMap[a] || 0))
        .forEach((iso) => {
          const nombre = finalLabels[iso] || iso;
          const valor = valMap[iso];
          if (Number.isFinite(valor)) {
            csvData.push([nombre, valor.toString()]);
          }
        });

      if (csvData.length === 0) {
        alert("No hay datos disponibles para descargar");
        return;
      }

      // Encabezados
      const headersRow = ["País", "Directivas pendientes"];
      
      // Función para escapar campos CSV (punto y coma como separador)
      const escapeCSV = (field: string) => {
        if (field.includes(";") || field.includes('"') || field.includes("\n")) {
          return `"${field.replace(/"/g, '""')}"`;
        }
        return field;
      };

      // Construir CSV con punto y coma como separador
      const csvContent = [
        headersRow.map(escapeCSV).join(";"),
        ...csvData.map(row => row.map(escapeCSV).join(";"))
      ].join("\n");

      // Agregar BOM para UTF-8 (necesario para Excel)
      const BOM = "\uFEFF";
      const blob = new Blob([BOM + csvContent], { type: "text/csv;charset=utf-8;" });

      // Descargar
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `directivas_mapa_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error descargando CSV:", error);
      alert("Error al generar el CSV. Por favor, inténtelo de nuevo.");
    }
  };

  const ZoomButtons = () => {
    const totalW = ZBTN_W * 3 + ZBTN_GAP * 2;
    const x0 = isMobile ? (size.w - totalW) / 2 : size.w - totalW - 12;
    const y0 = isMobile
      ? legendMetrics.y0 + LEGEND_H + 28 + LEGEND_TITLE_MARGIN_TOP + LEGEND_TITLE_MARGIN_BOTTOM + 8
      : LEGEND_MARGIN_TOP;
  
    const Btn = (x: number, label: string, onClick: () => void, aria: string) => (
      <g onClick={onClick} style={{ cursor: "pointer" }} pointerEvents="all" role="button" tabIndex={0} aria-label={aria}
         onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClick()}>
        <rect x={x} y={y0} width={ZBTN_W} height={ZBTN_H} rx={8} ry={8} fill="#ffffff" stroke="#0F2C59" />
        <text x={x + ZBTN_W / 2} y={y0 + ZBTN_H / 2 + 4} textAnchor="middle" fontSize="16" fill="#111827">{label}</text>
      </g>
    );
  
    // Botones de descarga
    // En desktop: debajo de los botones de zoom, apilados verticalmente
    // En móvil: esquina superior izquierda, apilados verticalmente
    const downloadStartY = isMobile ? LEGEND_MARGIN_TOP + 75 : y0 + ZBTN_H + 30;
    const downloadBtnX = isMobile ? 12 : x0;
    const downloadBtnW = isMobile ? 70 : totalW;
    const downloadBtnH = 32;
    const downloadGap = 8;
  
    return (
      <>
        <g aria-label="Controles de zoom" pointerEvents="all">
          <rect x={x0 - 10} y={y0 - 10} width={totalW + 20} height={ZBTN_H + 20} rx={10} ry={10} fill="#fff" stroke="#e5e7eb" />
          {Btn(x0 + 0 * (ZBTN_W + ZBTN_GAP), "+", zoomIn, "Acercar")}
          {Btn(x0 + 1 * (ZBTN_W + ZBTN_GAP), "−", zoomOut, "Alejar")}
          {Btn(x0 + 2 * (ZBTN_W + ZBTN_GAP), "↺", zoomReset, "Restablecer vista")}
        </g>
        
        {/* Botones de descarga CSV y PDF */}
        {dataUrl && (
          <g aria-label="Controles de descarga">
            {/* Botón CSV */}
            <g 
              onClick={downloadMapCSV} 
              style={{ cursor: "pointer" }} 
              pointerEvents="all" 
              role="button" 
              tabIndex={0} 
              aria-label="Descargar datos del mapa en CSV"
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && downloadMapCSV()}
            >
              <rect 
                x={downloadBtnX - 10} 
                y={downloadStartY - 10} 
                width={downloadBtnW + 20} 
                height={downloadBtnH} 
                rx={10} 
                ry={10} 
                fill="#0F2C59" 
                stroke="#0F2C59"
              />
              <text 
                x={downloadBtnX + downloadBtnW / 2} 
                y={downloadStartY + 10} 
                textAnchor="middle" 
                fontSize="12" 
                fill="#ffffff"
                fontWeight="500"
              >
                📥 CSV
              </text>
            </g>

            {/* Botón PDF */}
            <g 
              onClick={downloadMapPDF} 
              style={{ cursor: "pointer" }} 
              pointerEvents="all" 
              role="button" 
              tabIndex={0} 
              aria-label="Descargar informe del mapa en PDF"
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && downloadMapPDF()}
            >
              <rect 
                x={downloadBtnX - 10} 
                y={downloadStartY + downloadBtnH + downloadGap - 10} 
                width={downloadBtnW + 20} 
                height={downloadBtnH} 
                rx={10} 
                ry={10} 
                fill="#DC2626" 
                stroke="#DC2626"
              />
              <text 
                x={downloadBtnX + downloadBtnW / 2} 
                y={downloadStartY + downloadBtnH + downloadGap + 10} 
                textAnchor="middle" 
                fontSize="12" 
                fill="#ffffff"
                fontWeight="500"
              >
                📄 PDF
              </text>
            </g>
          </g>
        )}
      </>
    );
  };

  return (
    <figure className="w-full max-w-5xl mx-auto my-12" aria-label={title}>
      {loadError && (
        <figcaption style={{ color: "#991B1B", background: "#FEE2E2", padding: "8px 12px", borderRadius: 8, marginBottom: 8 }}>
          Error cargando CSV: {loadError}
        </figcaption>
      )}
      <svg
        ref={svgRef}
        role="img"
        width="100%"
        height={height}
        style={{ display: "block", touchAction: "none" }}
        onPointerDown={onPointerDownPan}
        onPointerMove={onPointerMovePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onPointerLeave={(e) => { endPan(e); onPointerLeaveTooltip(); }}
      >
        <g ref={mapGroupRef} shapeRendering="optimizeSpeed">
          {features.map((f, idx) => {
            const iso3 = getISO3(f.properties);
            const val = effectiveData[iso3];
            const hasValue = Number.isFinite(val);
            const fill = hasValue ? colorScale(val as number) : "#EEE";
            return (
              <path
                key={idx}
                d={path(f) || undefined}
                fill={fill}
                stroke="#fff"
                strokeWidth={0.6}
                vectorEffect="non-scaling-stroke"
                shapeRendering="optimizeSpeed"
                onPointerMove={hasValue ? (e) => onPointerMoveTooltip(e, f) : undefined}
                onPointerEnter={hasValue ? (e) => onPointerEnterTooltip(e, f) : onPointerLeaveTooltip}
                onPointerLeave={hasValue ? onPointerLeaveTooltip : undefined}
                style={{ cursor: isPanningRef.current ? "grabbing" : "grab" }}
              />
            );
          })}
        </g>

        <Legend />
        <ZoomButtons />

        <g ref={tipGroupRef} style={{ display: "none" }} pointerEvents="none">
          <rect x={0} y={0} rx={12} ry={12} width={240} height={110} fill="#ffffff" stroke="#E5E7EB" />
          <path d="M20,110 l8,8 l8,-8" fill="#ffffff" stroke="#E5E7EB" />
          <foreignObject x={10} y={10} width={220} height={95}>
            <div xmlns="http://www.w3.org/1999/xhtml" style={{ textAlign: "center", fontFamily: "sans-serif", color: "#374151", lineHeight: "1.35" }}>
              <div style={{ textAlign: "center" }}>
                <div ref={tipNameRef} style={{ fontWeight: 700, fontSize: "1rem", lineHeight: 1.2, letterSpacing: "0.2px" }} />
                <div style={{ height: "3px", background: "#e6e6e6", borderRadius: "2px", margin: "4px auto 6px", width: "60%" }} />
              </div>
              <div style={{ fontSize: "0.95rem", lineHeight: "1.35" }}>
                Tiene{" "}
                <span ref={tipValueRef} style={{ display: "inline-block", padding: "2px 6px", margin: "0 2px", background: "#0F2C59", color: "#fff", borderRadius: "6px", boxShadow: "0 1px 3px rgba(0,0,0,0.1)", fontWeight: 700, fontVariantNumeric: "tabular-nums" }} />                {" "}directivas pendientes de transponer.
              </div>
            </div>
          </foreignObject>
        </g>
      </svg>
    </figure>
  );
}