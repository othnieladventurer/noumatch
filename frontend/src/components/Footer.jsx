import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FaArrowUp, FaInstagram, FaTiktok } from "react-icons/fa";
import "../styles/footer-redesign.css";

export default function Footer() {
  const { pathname } = useLocation();
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 320);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <>
      {showScrollTop && (
        <button onClick={scrollToTop} className="nm-scroll-top" aria-label="Retour en haut">
          <FaArrowUp />
        </button>
      )}

      <footer className="nm-footer">
        <div className="container">
          {pathname !== "/" && <div className="nm-footer-cta">
            <div>
              <h4>Noumatch est disponible sur Android</h4>
              <p>Téléchargez l’application dès maintenant. La version iPhone est en préparation.</p>
            </div>
            <div className="nm-footer-cta-actions">
              <Link to="/application-mobile" className="btn btn-danger">Télécharger l'application</Link>
              <Link to="/waitlist" className="btn btn-outline-light">Liste d’attente iPhone</Link>
            </div>
          </div>}

          <div className="row g-4 mt-1">
            <div className="col-lg-4">
              <h5>NouMatch</h5>
              <p className="nm-footer-muted">
                Des connexions sincères et respectueuses. Découvrez Noumatch
                sur Android et faites des rencontres à votre rythme.
              </p>
            </div>

            <div className="col-lg-4">
              <h6>Navigation</h6>
              <ul className="nm-footer-list">
                <li><Link to="/application-mobile">L'application mobile</Link></li>
                <li><Link to="/guides">Guides de rencontres</Link></li>
                <li><Link to="/rencontres-port-au-prince">Rencontrer à Port-au-Prince</Link></li>
                <li><Link to="/securite-rencontres-en-ligne">Sécurité en ligne</Link></li>
                <li><Link to="/privacy">Politique de confidentialité</Link></li>
                <li><Link to="/terms">Conditions d'utilisation</Link></li>
                <li><a href="mailto:support@noumatch.com">Contact</a></li>
                <li><Link to="/#faq">FAQ</Link></li>
              </ul>
            </div>

            <div className="col-lg-4">
              <h6>Suivez-nous</h6>
              <div className="nm-footer-socials">
                <a
                  href="https://www.instagram.com/noumatchhaiti?igsh=eDM0eHp4aDhwcDFh"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                >
                  <FaInstagram />
                </a>
                <a
                  href="https://www.tiktok.com/@noumatch?_r=1&_t=ZS-959uNIGwKGo"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                >
                  <FaTiktok />
                </a>
              </div>
              <p className="nm-footer-muted mt-3 mb-0">
                Rejoignez notre communauté et restez informé des nouveautés.
              </p>
            </div>
          </div>

          <div className="nm-footer-bottom">
            © {new Date().getFullYear()} InstructSphere LLC. NouMatch est un produit d'InstructSphere LLC. Tous droits réservés.
          </div>
        </div>
      </footer>
    </>
  );
}
