import { useEffect, useState } from "react";
import { dsvFormat } from "d3-dsv";
import icamLogo from "./assets/ICAM_NUEVO.png";
import newtralLogo from "./assets/powered_by_newtral.png";
import EuropeChoropleth from "./components/EuropeChoropleth";
import DirectivesSearch from "./components/DirectivesSearch";
import LoadingScreen from "./components/LoadingScreen";

// Rutas a datos
const europeGeoHref = new URL("./data/europe.geojson", import.meta.url).toString();
const csvHref = new URL("./data/directivas.csv", import.meta.url).toString();

// URL para el texto de actualización
const actualizacionUrl = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSwwMLRraqh9x8PINrFGorIvqQKotKX0VEb04y9MF9Z0NcrCjydvwEzU2-IM-JSH8mrHO85HPPIEsTL/pub?gid=2061387664&single=true&output=csv";

export default function App() {
  const [loading, setLoading] = useState(true);
  const [, setDataMapa] = useState<Record<string, number>>({});
  const [labelsES, setLabelsES] = useState<Record<string, string>>({});
  const [textoActualizacion, setTextoActualizacion] = useState("");

  useEffect(() => {
    (async () => {
      // Cargar datos del mapa
      const text = await (await fetch(csvHref)).text();
      const parse = dsvFormat(";").parse;
      const rows = parse(text);

      const data: Record<string, number> = {};
      const labels: Record<string, string> = {};

      rows.forEach((r: any) => {
        const iso = String(r.ISO3 ?? r.ISO ?? r.iso ?? "").trim().toUpperCase();
        if (!iso) return;

        const nombre = (r.PAISES ?? r.PAIS ?? r.Country ?? "").toString().trim();
        const numStr = String(r.DIRECTIVAS ?? r.directivas ?? r.Value ?? "")
          .replace(/\./g, "")
          .replace(",", ".");
        const valor = Number(numStr);

        if (Number.isFinite(valor)) data[iso] = valor;
        if (nombre) labels[iso] = nombre;
      });

      setDataMapa(data);
      setLabelsES(labels);

      // Cargar texto de actualización desde Google Sheet
      try {
        const actualizacionText = await (await fetch(actualizacionUrl)).text();
        // El CSV solo contiene el texto en la primera línea, sin encabezados
        const textoLimpio = actualizacionText.trim().replace(/^["']|["']$/g, '');
        if (textoLimpio) {
          setTextoActualizacion(textoLimpio);
        }
      } catch (e) {
        console.error("Error cargando texto de actualización", e);
      }

      // Simular un pequeño delay para mostrar el loading
      setTimeout(() => setLoading(false), 800);
    })().catch((e) => {
      console.error("Error cargando CSV", e);
      setLoading(false);
    });
  }, []);

  // Mostrar LoadingScreen mientras carga
  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <main className="min-h-screen bg-white text-gray-900 font-sans">
      {/* === LOGOS === */}
      <header className="app-header">
        <img src={icamLogo} alt="ICAM" className="logo left" />
        <img src={newtralLogo} alt="Newtral" className="logo right" />
      </header>

      {/* === TITULAR Y SUBTÍTULO === */}
      <div className="header-titulo">
        <h1 className="main-title">
          Directivas pendientes de transponer por los Estados miembros de la Unión Europea
        </h1>
        <h2 className="actualizacion-datos">
          {textoActualizacion || "Cargando fecha de actualización..."}
        </h2>
      </div>

      {/* === MAPA AL 100% === */}
      <section className="mapa-full">
        <EuropeChoropleth
          dataUrl="https://docs.google.com/spreadsheets/d/e/2PACX-1vSwwMLRraqh9x8PINrFGorIvqQKotKX0VEb04y9MF9Z0NcrCjydvwEzU2-IM-JSH8mrHO85HPPIEsTL/pub?gid=8168435&single=true&output=csv"
          isoField="ISO3"
          valueField="DIRECTIVAS"
          labels={labelsES}
          geographyUrl={europeGeoHref}
          title="Directivas pendientes UE - Mapa"
        />
      </section>

      {/* === TEXTO EXPLICATIVO === */}
      <section className="texto-explicativo">
        <div className="max-w-3xl mx-auto px-6 py-12 leading-relaxed text-lg text-gray-800 text-justify">
          <p>
            <span className="country">España</span>{" "}
            encabeza la lista de países europeos con más directivas y decisiones pendientes de aplicar a la normativa nacional,
            acumula un total de{" "}
            <span className="underline-icam">84</span>, seguida de{" "}
            <span className="country">Portugal y Chipre</span>, ambas con{" "}
            <span className="underline-icam">77</span>.
          </p>
          <p>
            Mientras que{" "}
            <span className="country">España</span>{" "}
            encabeza la lista y es el país que más normas europeas tiene pendientes de trasladar a la legislación nacional, otros como{" "}
            <span className="country">Bélgica</span>{" "}
            y
            <span className="country">Austria</span>{" "}
            cierran la lista y se sitúan como los países que menos directivas europeas tiene pendientes de transponer a su legislación, ambas con{" "}
            <span className="underline-icam">50</span>{"."}
          </p>
          <p>
            <span className="highlight-icam">Sanciones.</span> Cuando la fecha límite de transposición de cada directiva se ha cumplido, la Comisión Europea inicia un procedimiento en el que puede enviar avisos a los Estados miembros para recordar su responsabilidad de aplicar la normativa o, incluso, imponer sanciones.
          </p>
          <p>
            <span className="highlight-icam">Caducadas.</span>{" "}
            <span className="country">España</span>, con{" "}
            <span className="underline-icam">38</span>,
            es el país de la Unión Europea con más directivas pendientes de transponer caducadas cuya fecha límite ya ha pasado, seguida de{" "}
            <span className="country">Dinamarca</span>, con{" "}
            <span className="underline-icam">32</span> directivas caducadas.
          </p>
          <ul>
            <li>
              <span className="country">República Checa</span>{" "}y{" "}
              <span className="country">Lituania</span>{" "}ambas con{" "}
              <span className="underline-icam">5</span>, son los Estados con menos directivas caducadas en la UE.
            </li>
          </ul>
        </div>
      </section>

      {/* === BUSCADOR === */}
      <DirectivesSearch
        tsvUrl={import.meta.env.VITE_DIRECTIVAS_CSV_URL}
        title="Buscador de directivas"
      />


      <div className="logo-container bg-gray-50 border-t mt-20 py-8">
        <img src={newtralLogo} alt="Logo" className="logo-footer" />
      </div>
    </main>
  );
}