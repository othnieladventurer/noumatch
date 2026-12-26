import { Link } from "react-router-dom";
import { FaAndroid, FaApple, FaArrowRight, FaCheck, FaComments, FaDownload, FaHeart, FaLock, FaShieldAlt } from "react-icons/fa";
import heroPhoto from "../assets/noumatch-mobile-hero.webp";
import "../styles/application-mobile.css";

const APK_URL = "https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/noumatch-1.0.0.apk";

const features = [
  { icon: <FaHeart aria-hidden="true" />, number: "01", title: "Découvrez à votre rythme", text: "Parcourez des profils, des photos et des centres d’intérêt pour trouver des personnes qui vous correspondent." },
  { icon: <FaComments aria-hidden="true" />, number: "02", title: "Échangez après un match", text: "La conversation s’ouvre quand l’intérêt est mutuel. Un début de rencontre plus simple et plus naturel." },
  { icon: <FaShieldAlt aria-hidden="true" />, number: "03", title: "Gardez le contrôle", text: "Vous pouvez bloquer ou signaler un profil. La vérification de l’email aide à protéger la communauté." },
];

const steps = [
  { number: "1", title: "Téléchargez", text: "Appuyez sur le bouton Android pour obtenir le fichier APK officiel de Noumatch." },
  { number: "2", title: "Ouvrez le fichier", text: "Une fois le téléchargement terminé, ouvrez noumatch-1.0.0.apk sur votre téléphone." },
  { number: "3", title: "Installez et rencontrez", text: "Autorisez l’installation depuis votre navigateur si Android le demande, puis ouvrez Noumatch." },
];

function DownloadButton({ light = false }) {
  return (
    <a className={`nm-app-download${light ? " nm-app-download--light" : ""}`} href={APK_URL} download="noumatch-1.0.0.apk">
      <span className="nm-app-download__icon"><FaDownload aria-hidden="true" /></span>
      <span><strong>Télécharger pour Android</strong><small>Version 1.0.0 · APK · 50,6 Mo</small></span>
      <FaArrowRight className="nm-app-download__arrow" aria-hidden="true" />
    </a>
  );
}

export default function ApplicationMobile() {
  return (
    <div className="nm-app">
      <section className="nm-app-hero" aria-labelledby="nm-app-title">
        <div className="nm-app-shell nm-app-hero__grid">
          <div className="nm-app-hero__content">
            <div className="nm-app-eyebrow"><span className="nm-app-status-dot" /> L’application Noumatch est disponible</div>
            <h1 id="nm-app-title">Les belles rencontres <em>vous suivent partout.</em></h1>
            <p className="nm-app-hero__lead">Découvrez Noumatch sur Android. Faites des rencontres en Haïti, retrouvez vos matchs et échangez où que vous soyez.</p>
            <div className="nm-app-hero__actions"><DownloadButton /><a className="nm-app-text-link" href="#installation">Comment installer l’application <FaArrowRight aria-hidden="true" /></a></div>
            <div className="nm-app-hero__meta" aria-label="Informations sur l’application"><span><FaAndroid aria-hidden="true" /> Android 7 et plus</span><span><FaCheck aria-hidden="true" /> Téléchargement direct</span></div>
          </div>
          <div className="nm-app-hero__visual">
            <div className="nm-app-photo-wrap"><img src={heroPhoto} alt="Deux personnes souriantes profitent d’un moment ensemble sur une terrasse en Haïti" fetchPriority="high" /></div>
            <div className="nm-app-photo-stamp"><FaHeart aria-hidden="true" /><span>Une rencontre<br />à la fois.</span></div>
          </div>
        </div>
      </section>

      <section className="nm-app-intro" aria-label="Disponibilité de l’application">
        <div className="nm-app-shell nm-app-intro__inner">
          <p>Fait pour se rencontrer.<br /><strong>Pensé pour vous accompagner.</strong></p>
          <div className="nm-app-platform"><FaAndroid aria-hidden="true" /><span><strong>Android</strong><small>Disponible maintenant</small></span><span className="nm-app-platform__live">Disponible</span></div>
          <div className="nm-app-platform nm-app-platform--soon"><FaApple aria-hidden="true" /><span><strong>iPhone</strong><small>En préparation</small></span><Link to="/waitlist">Être informé <FaArrowRight aria-hidden="true" /></Link></div>
        </div>
      </section>

      <section className="nm-app-features" aria-labelledby="nm-app-features-title">
        <div className="nm-app-shell">
          <div className="nm-app-section-heading"><span className="nm-app-kicker">L’expérience Noumatch</span><h2 id="nm-app-features-title">Tout commence par <em>une vraie connexion.</em></h2><p>Les essentiels de Noumatch, dans votre poche.</p></div>
          <div className="nm-app-features__grid">{features.map((feature) => <article className="nm-app-feature" key={feature.number}><div className="nm-app-feature__top"><span className="nm-app-feature__icon">{feature.icon}</span><span className="nm-app-feature__number">{feature.number}</span></div><h3>{feature.title}</h3><p>{feature.text}</p></article>)}</div>
        </div>
      </section>

      <section className="nm-app-install" id="installation" aria-labelledby="nm-app-install-title">
        <div className="nm-app-shell nm-app-install__grid">
          <div className="nm-app-install__content"><span className="nm-app-kicker">Installation</span><h2 id="nm-app-install-title">Sur votre téléphone <em>en trois étapes.</em></h2><p>Le téléchargement se fait directement depuis Noumatch. Le fichier APK s’installe sur les téléphones Android 7 et plus.</p><div className="nm-app-install__notice"><FaLock aria-hidden="true" /><span>Android peut demander d’autoriser l’installation depuis votre navigateur. Accordez cette autorisation uniquement pour installer le fichier que vous venez de télécharger.</span></div></div>
          <ol className="nm-app-steps">{steps.map((step) => <li key={step.number}><span className="nm-app-steps__number">{step.number}</span><div><h3>{step.title}</h3><p>{step.text}</p></div></li>)}</ol>
        </div>
      </section>

      <section className="nm-app-final" aria-labelledby="nm-app-final-title"><div className="nm-app-shell nm-app-final__inner"><div><span className="nm-app-kicker">Prêt à commencer ?</span><h2 id="nm-app-final-title">Votre prochaine rencontre<br /><em>commence ici.</em></h2><p>Téléchargez Noumatch pour Android et emportez l’expérience avec vous.</p></div><DownloadButton light /></div></section>
      <div className="nm-app-bottom"><div className="nm-app-shell"><span>Vous utilisez un iPhone ?</span> <Link to="/waitlist">Rejoignez la liste d’attente <FaArrowRight aria-hidden="true" /></Link></div></div>
    </div>
  );
}
