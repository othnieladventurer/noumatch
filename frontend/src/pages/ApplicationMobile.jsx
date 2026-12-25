import { Link } from "react-router-dom";
import {
  FaAndroid,
  FaApple,
  FaArrowRight,
  FaComments,
  FaDownload,
  FaHeart,
  FaInstagram,
  FaShieldAlt,
} from "react-icons/fa";
import appPreview from "../assets/apptease.png";
import "../styles/application-mobile.css";

const APK_URL =
  "https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/noumatch-1.0.0.apk";

const highlights = [
  {
    icon: <FaHeart />,
    title: "Des profils près de vous",
    copy: "Photos, bio et centres d’intérêt : découvrez des personnes en Haïti qui vous ressemblent, directement depuis votre téléphone.",
  },
  {
    icon: <FaComments />,
    title: "La discussion après le match",
    copy: "Quand l’intérêt est mutuel, le Noumatch débloque la conversation. Pas de messages non désirés, que de vraies rencontres.",
  },
  {
    icon: <FaShieldAlt />,
    title: "La sécurité au premier plan",
    copy: "Vérification email, blocage et signalement restent au cœur de l’expérience, sur mobile comme partout ailleurs.",
  },
];

export default function ApplicationMobile() {
  return (
    <div className="nm-app">
      <section className="nm-app-hero">
        <div className="container">
          <div className="row align-items-center g-5">
            <div className="col-lg-6">
              <span className="nm-app-pill">
                <span className="nm-app-pill__dot" />
                Application mobile
              </span>

              <h1>
                Noumatch, l’application mobile{" "}
                <span className="nm-app-accent">est disponible sur Android.</span>
              </h1>

              <p className="nm-app-lead">
                Téléchargez l’application Noumatch sur votre téléphone Android :
                profils, matchs et conversations vous suivent partout, dans une
                expérience plus rapide et plus simple. Sur iPhone, l’application
                arrive bientôt sur l’App Store.
              </p>

              <div className="nm-app-platforms">
                <span className="nm-app-platform">
                  <FaApple aria-hidden="true" />
                  iPhone
                  <em>Bientôt</em>
                </span>
                <span className="nm-app-platform">
                  <FaAndroid aria-hidden="true" />
                  Android
                  <em>Disponible</em>
                </span>
              </div>

              <div className="nm-app-actions">
                <a
                  href={APK_URL}
                  download="noumatch-1.0.0.apk"
                  className="nm-app-btn nm-app-btn--primary"
                >
                  <FaDownload aria-hidden="true" />
                  Télécharger pour Android
                </a>
                <Link to="/waitlist" className="nm-app-btn nm-app-btn--ghost">
                  Liste d’attente iPhone
                  <FaArrowRight aria-hidden="true" />
                </Link>
              </div>

              <p className="nm-app-note">
                Version 1.0.0, fichier APK. Si Android bloque l’installation,
                autorisez les installations depuis votre navigateur dans les
                réglages du téléphone.
              </p>
            </div>

            <div className="col-lg-6">
              <div className="nm-app-visual">
                <div className="nm-app-visual__frame">
                  <img
                    src={appPreview}
                    alt="Aperçu de l’application mobile Noumatch avec deux profils à découvrir"
                    loading="eager"
                    decoding="async"
                  />
                </div>

                <div className="nm-app-visual__badge">
                  <span>Aperçu de l’app</span>
                  <small>Version Android disponible</small>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="apercu" className="nm-app-section">
        <div className="container">
          <div className="nm-app-heading">
            <span className="nm-app-tag">Ce qui vous attend</span>
            <h2>La même expérience Noumatch, en mieux</h2>
            <p>
              L’application mobile reprend l’essentiel de Noumatch et le pense
              pour un usage au quotidien : rapide à ouvrir, agréable à parcourir
              et simple à utiliser.
            </p>
          </div>

          <div className="nm-app-cards">
            {highlights.map((item) => (
              <article key={item.title} className="nm-app-card">
                <div className="nm-app-card__icon">{item.icon}</div>
                <h3>{item.title}</h3>
                <p>{item.copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="nm-app-cta">
        <div className="container">
          <div className="nm-app-cta__inner">
            <h2>Téléchargez Noumatch dès maintenant</h2>
            <p>
              L’application est disponible sur Android. Laissez-nous votre email
              si vous êtes sur iPhone : nous vous préviendrons dès que
              l’application sera sur l’App Store.
            </p>

            <div className="nm-app-cta__actions">
              <a
                href={APK_URL}
                download="noumatch-1.0.0.apk"
                className="nm-app-btn nm-app-btn--light"
              >
                <FaAndroid aria-hidden="true" />
                Télécharger pour Android
              </a>
              <Link to="/waitlist" className="nm-app-btn nm-app-btn--outline">
                Rejoindre la liste d’attente
              </Link>
              <a
                href="https://www.instagram.com/noumatchhaiti?igsh=eDM0eHp4aDhwcDFh"
                target="_blank"
                rel="noopener noreferrer"
                className="nm-app-btn nm-app-btn--outline"
              >
                <FaInstagram aria-hidden="true" />
                Suivre sur Instagram
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
