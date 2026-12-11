import logo from "../assets/ICAM_NUEVO.png";
import "./LoadingScreen.css";

export default function LoadingScreen() {
  return (
    <div className="loading-overlay">
      <div className="loading-content">
        <img
          src={logo}
          alt="Ilustre Colegio de la Abogacía de Madrid"
          className="loading-logo"
        />
        <div className="spinner" aria-hidden="true" />
        <div className="loading-text">Cargando datos…</div>
      </div>
    </div>
  );
}