import React, { useEffect, useMemo, useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import "./buscador.css";

const TSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSwwMLRraqh9x8PINrFGorIvqQKotKX0VEb04y9MF9Z0NcrCjydvwEzU2-IM-JSH8mrHO85HPPIEsTL/pub?gid=1067790915&single=true&output=tsv";

type Row = {
  Directiva: string;
  Titulo: string;
  Estado: string;
  Paises: string;
  Fecha_1: string;
  Fecha_2: string;
  Fecha_3: string;
  Fecha_4: string;
};

type Props = {
  tsvUrl?: string;
  title?: string;
};

const HEADERS: string[] = [
  "", // columna pequeña para el botón +
  "Estado",
  "Normativa",
  "Titulo",
  "Fechas de transposición",
];

const HEADERS_MOBILE: string[] = [
  "", // columna pequeña para el botón + en móvil
  "Estado",
  "Normativa",
  "Fechas de transposición",
];

const PAGE_SIZE = 10;

function parseTSV(text: string): Row[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.length > 0);
  if (!lines.length) return [];

  const splitTSVLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQ = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (ch === "\t" && !inQ) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };

  const header = splitTSVLine(lines[0]).map((h) => h.trim());
  const rows: Row[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitTSVLine(lines[i]).map((c) => c.trim());
    const rec: any = {};
    header.forEach((h, idx) => (rec[h] = cols[idx] ?? ""));

    rows.push({
      Directiva: rec["Directiva"] ?? rec["DIRECTIVA"] ?? "",
      Titulo: rec["Titulo"] ?? rec["TITULO"] ?? rec["Título"] ?? "",
      Estado: rec["Estado"] ?? rec["ESTADO"] ?? "",
      Paises: rec["Paises"] ?? rec["PAISES"] ?? rec["Países"] ?? rec["PAIS"] ?? rec["Pais"] ?? "",
      Fecha_1: rec["Fecha_1"] ?? rec["FECHA_1"] ?? "",
      Fecha_2: rec["Fecha_2"] ?? rec["FECHA_2"] ?? "",
      Fecha_3: rec["Fecha_3"] ?? rec["FECHA_3"] ?? "",
      Fecha_4: rec["Fecha_4"] ?? rec["FECHA_4"] ?? "",
    });
  }
  return rows;
}

const DirectivesSearch: React.FC<Props> = ({
  tsvUrl,
  title = "Buscador de directivas",
}) => {
  const [raw, setRaw] = useState<Row[]>([]);
  const [query, setQuery] = useState("");
  const [estado, setEstado] = useState<string>("__ALL__");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  // Detectar móvil
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();

    if (mq.addEventListener) {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    } else {
      mq.addListener(update);
      return () => mq.removeListener(update);
    }
  }, []);

  // Debounce de la búsqueda
  useEffect(() => {
    const t = setTimeout(
      () => setDebouncedQ(query.trim().toLowerCase()),
      220
    );
    return () => clearTimeout(t);
  }, [query]);

  // Carga del TSV
  useEffect(() => {
    const url = tsvUrl || TSV_URL;
    if (!url) {
      setErr("Falta la URL del TSV.");
      return;
    }
    setLoading(true);
    setErr(null);
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
        return r.text();
      })
      .then((txt) => setRaw(parseTSV(txt)))
      .catch((e) => setErr(e.message || "Error al cargar datos"))
      .finally(() => setLoading(false));
  }, [tsvUrl]);

  // Estados únicos para el filtro
  const estados = useMemo(() => {
    const s = new Set<string>();
    raw.forEach((r) => r.Estado && s.add(r.Estado));
    return ["__ALL__", ...Array.from(s).sort()];
  }, [raw]);

  // Filtrado por estado + texto
  const filtered = useMemo(() => {
    let r = raw;
    if (estado !== "__ALL__")
      r = r.filter(
        (x) => (x.Estado || "").toLowerCase() === estado.toLowerCase()
      );
    if (debouncedQ) {
      r = r.filter(
        (x) =>
          (x.Directiva || "").toLowerCase().includes(debouncedQ) ||
          (x.Titulo || "").toLowerCase().includes(debouncedQ)
      );
    }
    return r;
  }, [raw, debouncedQ, estado]);

  // Reset paginación al cambiar filtros
  useEffect(() => {
    setPage(1);
    setExpandedId(null);
  }, [debouncedQ, estado]);

  // Paginación
  const total = filtered.length;
  const maxPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = (page - 1) * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const pageRows = filtered.slice(start, end);

  const goFirst = () => setPage(1);
  const goPrev = () => setPage((p) => Math.max(1, p - 1));
  const goNext = () => setPage((p) => Math.min(maxPage, p + 1));
  const goLast = () => setPage(maxPage);

  // Expandir/colapsar fila
  const toggleExpand = (rowId: string) => {
    setExpandedId((cur) => (cur === rowId ? null : rowId));
  };

  const onRowKeyDown = (e: React.KeyboardEvent, rowId: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleExpand(rowId);
    }
  };

  // Fechas unificadas en una sola columna
  const joinFechas = (r: Row) => {
    const vals = [r.Fecha_1, r.Fecha_2, r.Fecha_3, r.Fecha_4]
      .map((v) => (v || "").trim())
      .filter(Boolean);
    return vals.length ? vals.join(", ") : "—";
  };

  // Función para descargar CSV con formato correcto para Excel
  const downloadCSV = () => {
    // Preparar datos con los filtros aplicados
    const csvData = filtered.map((r) => {
      const nombrePais = r.Paises || r.Estado || "";
      const fechas = [r.Fecha_1, r.Fecha_2, r.Fecha_3, r.Fecha_4]
        .map((f) => (f || "").trim())
        .filter(Boolean)
        .join(", ");
      
      return [
        nombrePais,
        r.Directiva || "",
        r.Titulo || "",
        fechas || "",
      ];
    });

    // Encabezados
    const headers = ["País", "Directiva", "Título", "Fechas de transposición"];
    
    // Función para escapar campos CSV (punto y coma como separador)
    const escapeCSV = (field: string) => {
      if (field.includes(";") || field.includes('"') || field.includes("\n")) {
        return `"${field.replace(/"/g, '""')}"`;
      }
      return field;
    };

    // Construir CSV con punto y coma como separador
    const csvContent = [
      headers.map(escapeCSV).join(";"),
      ...csvData.map(row => row.map(escapeCSV).join(";"))
    ].join("\n");

    // Agregar BOM para UTF-8 (necesario para Excel)
    const BOM = "\uFEFF";
    const blob = new Blob([BOM + csvContent], { type: "text/csv;charset=utf-8;" });

    // Descargar
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `directivas_ue_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Función para generar PDF de los datos filtrados
  const downloadPDF = async () => {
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
      pdf.text("Buscador de Directivas UE", pageWidth / 2, yPosition, {
        align: "center",
      });
      yPosition += 10;

      // Subtítulo con información de filtros
      pdf.setFontSize(11);
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(100, 100, 100);
      const fechaActual = new Date().toLocaleDateString("es-ES", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      pdf.text(`Informe generado el ${fechaActual}`, pageWidth / 2, yPosition, {
        align: "center",
      });
      yPosition += 8;

      // Información de filtros aplicados
      let filtrosTexto = "Filtros aplicados: ";
      if (estado !== "__ALL__") {
        // Encontrar el nombre del país correspondiente al estado seleccionado
        const paisSeleccionado = raw.find(r => r.Estado === estado)?.Paises || estado;
        filtrosTexto += `País: ${paisSeleccionado}`;
      }
      if (debouncedQ) {
        filtrosTexto += `${estado !== "__ALL__" ? ", " : ""}Búsqueda: "${debouncedQ}"`;
      }
      if (estado === "__ALL__" && !debouncedQ) {
        filtrosTexto += "Ninguno (mostrando todos los datos)";
      }

      pdf.setFontSize(10);
      pdf.text(filtrosTexto, pageWidth / 2, yPosition, { align: "center" });
      yPosition += 8;

      // Resumen de resultados
      pdf.setFontSize(10);
      pdf.setFont("helvetica", "bold");
      pdf.text(
        `Total de registros: ${filtered.length}`,
        pageWidth / 2,
        yPosition,
        { align: "center" }
      );
      yPosition += 12;

      // Preparar datos para la tabla usando el campo Paises
      const tableData = filtered.map((r) => {
        const nombrePais = r.Paises || r.Estado || "—";
        const fechas = [r.Fecha_1, r.Fecha_2, r.Fecha_3, r.Fecha_4]
          .map((f) => (f || "").trim())
          .filter(Boolean)
          .join(", ");
        return [
          nombrePais,
          r.Directiva || "—",
          r.Titulo || "—",
          fechas || "—",
        ];
      });

      // Generar tabla
      autoTable(pdf, {
        startY: yPosition,
        head: [["País", "Directiva", "Título", "Fechas de transposición"]],
        body: tableData,
        theme: "striped",
        headStyles: {
          fillColor: [15, 44, 89],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 9,
          halign: "center",
        },
        bodyStyles: {
          textColor: [50, 50, 50],
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: [249, 250, 251],
        },
        columnStyles: {
          0: { cellWidth: 35, halign: "left" },
          1: { cellWidth: 35, halign: "center" },
          2: { cellWidth: 80, halign: "left" },
          3: { cellWidth: 30, halign: "center" },
        },
        margin: { left: 10, right: 10 },
        styles: {
          cellPadding: 2,
          lineWidth: 0.1,
          lineColor: [229, 231, 235],
        },
      });

      // Nota al pie
      const finalY = (pdf as any).lastAutoTable.finalY || yPosition + 50;
      if (finalY < pageHeight - 30) {
        pdf.setFontSize(8);
        pdf.setTextColor(150, 150, 150);
        pdf.setFont("helvetica", "italic");
        pdf.text(
          "Algunas directivas podrán presentar más de una fecha límite porque su entrada en vigor sea escalonada.",
          pageWidth / 2,
          finalY + 10,
          { align: "center", maxWidth: pageWidth - 40 }
        );
      }

      // Pie de página en todas las páginas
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
        pdf.text("Fuente: ICAM y Newtral", 10, pageHeight - 10);
      }

      // Guardar PDF
      const fileName = `directivas_ue_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`;
      pdf.save(fileName);
    } catch (error) {
      console.error("Error generando PDF:", error);
      alert("Error al generar el PDF. Por favor, inténtelo de nuevo.");
    }
  };

  return (
    <section className="w-full max-w-5xl mx-auto px-6 my-10">
      <div className="search-card">
        <div className="search-card__header">
          <h2 className="search-title">{title}</h2>
        </div>

        <div className="search-controls">
          <input
            type="search"
            placeholder="Buscar por Directiva o Título…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input"
          />
          <select
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            className="select"
          >
            {estados.map((opt) => (
              <option key={opt} value={opt}>
                {opt === "__ALL__" ? "Todos los estados" : opt}
              </option>
            ))}
          </select>
          {(query || estado !== "__ALL__") && (
            <button
              onClick={() => {
                setQuery("");
                setEstado("__ALL__");
              }}
              className="btn btn--ghost"
              title="Limpiar filtros"
            >
              Limpiar
            </button>
          )}
          <button
            onClick={downloadCSV}
            className="btn btn--download"
            title="Descargar datos en CSV"
          >
            📥 CSV
          </button>
          <button
            onClick={downloadPDF}
            className="btn btn--pdf"
            title="Descargar informe en PDF"
          >
            📄 PDF
          </button>
        </div>

        <div className="counter">
          {total > 0 ? (
            <>
              Mostrando <strong>{start + 1}</strong>–
              <strong>{end}</strong> de <strong>{total}</strong>
            </>
          ) : (
            <>Sin resultados</>
          )}
        </div>

        {loading && (
          <div className="status status-loading">Cargando datos…</div>
        )}
        {err && <div className="status status-error">{err}</div>}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr className="thead-desktop">
                {HEADERS.map((h, idx) => (
                  <th key={`${h}-${idx}`}>{h}</th>
                ))}
              </tr>
              <tr className="thead-mobile">
                {HEADERS_MOBILE.map((h, idx) => (
                  <th key={`${h}-${idx}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, i) => {
                const rowId = `${r.Directiva || "row"}__${start + i}`;
                const isOpen = expandedId === rowId;
                return (
                  <React.Fragment key={rowId}>
                    <tr
                      className={`table-row ${isOpen ? "is-expanded" : ""}`}
                      onClick={() => toggleExpand(rowId)}
                      onKeyDown={(e) => onRowKeyDown(e, rowId)}
                      tabIndex={0}
                      role="button"
                      aria-expanded={isOpen}
                      title={isOpen ? "Ocultar detalles" : "Ver detalles"}
                    >
                      {/* Columna estrecha con el botón + / − */}
                      <td className="cell cell-toggle">
                        <button
                          className="btn btn--ghost btn--tiny"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpand(rowId);
                          }}
                          onKeyDown={(e) => e.stopPropagation()}
                          aria-label={
                            isOpen
                              ? "Ocultar detalles"
                              : "Mostrar más detalles"
                          }
                        >
                          {isOpen ? "−" : "+"}
                        </button>
                      </td>

                      {/* Estado */}
                      <td className="cell">{r.Estado}</td>

                      {/* Directiva */}
                      <td className="cell">{r.Directiva}</td>

                      {/* Título solo en desktop/tablet */}
                      <td className="cell col-title hide-mobile">
                        <span className="ellipsis">{r.Titulo}</span>
                      </td>

                      {/* Fechas: una sola columna con todas unidas por comas */}
                      <td className="cell whitespace-nowrap hide-mobile">
                        {joinFechas(r)}
                      </td>
                      <td className="cell show-mobile">{joinFechas(r)}</td>
                    </tr>

                    {isOpen && (
                      <tr className="expand-row">
                        <td
                          colSpan={
                            isMobile ? HEADERS_MOBILE.length : HEADERS.length
                          }
                        >
                          <div className="expand-panel">
                            <div className="expand-grid">
                              <div>
                                <div className="expand-label">Directiva</div>
                                <div className="expand-value">
                                  {r.Directiva || "—"}
                                </div>
                              </div>
                              <div>
                                <div className="expand-label">Estado</div>
                                <div className="expand-value">
                                  {r.Estado || "—"}
                                </div>
                              </div>
                              <div className="col-span-2">
                                <div className="expand-label">Título</div>
                                <div className="expand-value">
                                  {r.Titulo || "—"}
                                </div>
                              </div>
                              <div>
                                <div className="expand-label">1ª Fecha</div>
                                <div className="expand-value">
                                  {r.Fecha_1 || "—"}
                                </div>
                              </div>
                              <div>
                                <div className="expand-label">2ª Fecha</div>
                                <div className="expand-value">
                                  {r.Fecha_2 || "—"}
                                </div>
                              </div>
                              <div>
                                <div className="expand-label">3ª Fecha</div>
                                <div className="expand-value">
                                  {r.Fecha_3 || "—"}
                                </div>
                              </div>
                              <div>
                                <div className="expand-label">4ª Fecha</div>
                                <div className="expand-value">
                                  {r.Fecha_4 || "—"}
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={
                      isMobile ? HEADERS_MOBILE.length : HEADERS.length
                    }
                    className="cell cell--empty"
                  >
                    No hay directivas que coincidan con los filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <>
            <div className="pager">
              <div className="pager__info">
                Página <strong>{page}</strong> de <strong>{maxPage}</strong>
              </div>
              <div className="pager__buttons">
                <button
                  onClick={goFirst}
                  disabled={page === 1}
                  className="btn btn--ghost"
                  title="Primera"
                >
                  «
                </button>
                <button
                  onClick={goPrev}
                  disabled={page === 1}
                  className="btn btn--ghost"
                  title="Anterior"
                >
                  Anterior
                </button>
                <button
                  onClick={goNext}
                  disabled={page === maxPage}
                  className="btn btn--ghost"
                  title="Siguiente"
                >
                  Siguiente
                </button>
                <button
                  onClick={goLast}
                  disabled={page === maxPage}
                  className="btn btn--ghost"
                  title="Última"
                >
                  »
                </button>
              </div>
            </div>

            {/* Pie de página del buscador */}
            <div className="search-footer">
            Algunas directivas podrán presentar más de una fecha límite porque su entrada en vigor sea escalonada.
            <br />
            Datos proporcionados por la Comisión Europea.
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default DirectivesSearch;