import { Link, useSearchParams } from "react-router-dom";
import { FaAndroid, FaArrowRight, FaCheck, FaDownload, FaLock, FaRotate } from "react-icons/fa6";
import {
  ANDROID_RELEASE_SIZE_HINT,
  APP_MIN_ANDROID,
  APP_RELEASE_DATE,
  APP_RELEASE_NOTES,
  APP_VERSION,
  APK_FILE_NAME,
  APK_URL,
} from "../config/mobileRelease";
import "../styles/app-release.css";

const isNewer = (installed, latest) => {
  const a = String(installed || "").split(".").map((n) => parseInt(n, 10) || 0);
  const b = String(latest || "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (y > x) return true;
    if (y < x) return false;
  }
  return false;
};

const isSameVersion = (installed, latest) =>
  String(installed || "").trim().replace(/^v/i, "") === String(latest);

export default function AppRelease({ mode = "download" }) {
  const isUpdate = mode === "update";
  const [searchParams] = useSearchParams();
  const installed = (searchParams.get("version") || "").trim();
  const upToDate = installed && isSameVersion(installed, APP_VERSION);
  const updateAvailable = installed && isNewer(installed, APP_VERSION);

  return (
    <div className="nm-rel">
      <section className="nm-rel-hero">
        <div className="nm-rel-shell">
          <span className="nm-rel-kicker">
            {isUpdate ? <FaRotate aria-hidden="true" /> : <FaAndroid aria-hidden="true" />}
            {isUpdate ? "Mise à jour Android" : "Téléchargement Android"}
          </span>
          <h1>
            {isUpdate ? (
              <>Mettre à jour <em>Noumatch.</em></>
            ) : (
              <>Télécharger <em>Noumatch pour Android.</em></>
            )}
          </h1>
          <p className="nm-rel-lead">
            {isUpdate
              ? "Installez la dernière version de Noumatch sans perdre votre compte, vos matchs ni vos conversations."
              : "Le fichier APK officiel de Noumatch, toujours dans sa dernière version."}
          </p>

          {isUpdate && installed && (
            <div className={`nm-rel-status${upToDate ? " is-ok" : " is-new"}`} role="status">
              {upToDate ? (
                <>
                  <FaCheck aria-hidden="true" />
                  <span>
                    Votre application est à jour (version {APP_VERSION}).
                  </span>
                </>
              ) : updateAvailable ? (
                <>
                  <FaDownload aria-hidden="true" />
                  <span>
                    Une nouvelle version est disponible : {APP_VERSION} (vous avez la {installed}).
                  </span>
                </>
              ) : (
                <>
                  <FaDownload aria-hidden="true" />
                  <span>
                    Dernière version disponible : {APP_VERSION}. Vous avez indiqué la version {installed}.
                  </span>
                </>
              )}
            </div>
          )}

          <a className="nm-rel-btn" href={APK_URL} download={APK_FILE_NAME}>
            <FaDownload aria-hidden="true" />
            <span>
              <strong>{isUpdate ? "Télécharger la mise à jour" : "Télécharger pour Android"}</strong>
              <small>{APK_FILE_NAME}</small>
            </span>
            <FaArrowRight aria-hidden="true" />
          </a>

          <dl className="nm-rel-facts">
            <div><dt>Version</dt><dd>{APP_VERSION}</dd></div>
            <div><dt>Date</dt><dd>{APP_RELEASE_DATE}</dd></div>
            <div><dt>Compatibilité</dt><dd>{APP_MIN_ANDROID}</dd></div>
            <div><dt>Fichier</dt><dd>{ANDROID_RELEASE_SIZE_HINT}</dd></div>
          </dl>
        </div>
      </section>

      <section className="nm-rel-steps">
        <div className="nm-rel-shell">
          <h2>{isUpdate ? "Comment mettre à jour" : "Comment installer"}</h2>
          <ol>
            <li>
              <strong>Téléchargez le fichier</strong>
              <span>Appuyez sur le bouton ci-dessus pour obtenir {APK_FILE_NAME}.</span>
            </li>
            <li>
              <strong>Ouvrez le fichier téléchargé</strong>
              <span>Android peut demander d’autoriser l’installation depuis votre navigateur. Accordez cette autorisation uniquement pour ce fichier.</span>
            </li>
            <li>
              <strong>{isUpdate ? "Installez par-dessus l’ancienne version" : "Installez et connectez-vous"}</strong>
              <span>
                {isUpdate
                  ? "L’installation remplace l’ancienne application. Votre compte et vos conversations sont conservés."
                  : "Ouvrez Noumatch, connectez-vous et commencez à faire des rencontres."}
              </span>
            </li>
          </ol>
          <p className="nm-rel-notes">
            <FaLock aria-hidden="true" /> {APP_RELEASE_NOTES}
          </p>
          <p className="nm-rel-links">
            <Link to="/application-mobile">En savoir plus sur l’application</Link>
            <Link to="/">{isUpdate ? "Retour à l’accueil" : "Découvrir Noumatch"}</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
