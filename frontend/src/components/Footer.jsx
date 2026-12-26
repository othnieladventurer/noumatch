import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaAndroid, FaArrowRight, FaArrowUp, FaDownload, FaInstagram, FaTiktok } from "react-icons/fa";
import BrandLogo from "./BrandLogo";
import "../styles/footer-redesign.css";

const APK_URL = "https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/noumatch-1.0.0.apk";

export default function Footer() {
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 320);
    handleScroll();
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <>
      {showScrollTop && <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="nm-scroll-top" aria-label="Retour en haut"><FaArrowUp aria-hidden="true" /></button>}
      <footer className="nm-footer">
        <div className="nm-footer-shell">
          <div className="nm-footer-lead">
            <div className="nm-footer-brand">
              <Link to="/" className="nm-footer-brand__mark" aria-label="Noumatch, accueil"><BrandLogo variant="mark" height={45} /></Link>
              <Link to="/" className="nm-footer-brand__name">NouMatch</Link>
              <p>Des rencontres sincères, à votre rythme. Découvrez des personnes en Haïti et laissez les conversations commencer.</p>
              <span className="nm-footer-available"><span /> Disponible sur Android</span>
            </div>
            <div className="nm-footer-app">
              <span className="nm-footer-kicker">L’application est disponible</span>
              <h2>La suite de votre histoire<br /><em>commence sur mobile.</em></h2>
              <a href={APK_URL} download="noumatch-1.0.0.apk" className="nm-footer-download"><FaDownload aria-hidden="true" /> Télécharger pour Android <FaArrowRight aria-hidden="true" /></a>
              <small><FaAndroid aria-hidden="true" /> Version 1.0.0 · APK · Android 7 et plus</small>
            </div>
          </div>

          <nav className="nm-footer-nav" aria-label="Navigation de pied de page">
            <div><h3>Découvrir</h3><ul><li><Link to="/">Accueil</Link></li><li><Link to="/application-mobile">L’application mobile</Link></li><li><a href="/#features">Comment ça marche</a></li><li><a href="/#faq">Questions fréquentes</a></li></ul></div>
            <div><h3>Guides</h3><ul><li><Link to="/guides">Tous les guides</Link></li><li><Link to="/rencontres-port-au-prince">Rencontrer à Port-au-Prince</Link></li><li><Link to="/securite-rencontres-en-ligne">Sécurité en ligne</Link></li><li><Link to="/application-rencontre-haiti">Choisir une application</Link></li></ul></div>
            <div><h3>Assistance</h3><ul><li><a href="/application-mobile#installation">Installer sur Android</a></li><li><a href="mailto:support@noumatch.com">support@noumatch.com</a></li><li><Link to="/waitlist">Liste d’attente iPhone</Link></li></ul></div>
            <div><h3>Informations</h3><ul><li><Link to="/privacy">Confidentialité</Link></li><li><Link to="/terms">Conditions d’utilisation</Link></li></ul></div>
          </nav>

          <div className="nm-footer-bottom">
            <span>© {new Date().getFullYear()} NouMatch · Un produit d’InstructSphere LLC</span>
            <div className="nm-footer-socials"><a href="https://www.instagram.com/noumatchhaiti?igsh=eDM0eHp4aDhwcDFh" target="_blank" rel="noopener noreferrer" aria-label="Noumatch sur Instagram"><FaInstagram aria-hidden="true" /></a><a href="https://www.tiktok.com/@noumatch?_r=1&_t=ZS-959uNIGwKGo" target="_blank" rel="noopener noreferrer" aria-label="Noumatch sur TikTok"><FaTiktok aria-hidden="true" /></a></div>
          </div>
        </div>
      </footer>
    </>
  );
}
