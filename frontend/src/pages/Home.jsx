import { Link } from "react-router-dom";
import { FaAndroid, FaArrowRight, FaCheck, FaComments, FaDownload, FaHeart, FaLock, FaShieldAlt } from "react-icons/fa";
import heroPhoto from "../assets/noumatch-mobile-hero.webp";
import profilePhoto from "../assets/marketing/spirit-profiles.jpg";
import { HOME_FAQ_ITEMS } from "../lib/seo";
import "../styles/home-mobile.css";

const APK_URL = "https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/noumatch-1.0.0.apk";

const benefits = [
  { icon: <FaHeart aria-hidden="true" />, title: "Des profils à découvrir", text: "Photos, présentation et centres d’intérêt : prenez le temps de trouver des personnes qui vous correspondent." },
  { icon: <FaComments aria-hidden="true" />, title: "Des échanges après un match", text: "La conversation commence quand l’intérêt est partagé. Un premier pas plus naturel." },
  { icon: <FaShieldAlt aria-hidden="true" />, title: "Une expérience plus sereine", text: "Vérification de l’email, blocage et signalement vous aident à garder le contrôle." },
];

const steps = [
  { n: "01", title: "Téléchargez l’application", text: "Obtenez le fichier APK officiel directement depuis Noumatch." },
  { n: "02", title: "Installez-la sur Android", text: "Ouvrez le fichier téléchargé. Si Android le demande, autorisez l’installation depuis votre navigateur." },
  { n: "03", title: "Créez votre profil", text: "Présentez-vous, découvrez des profils et commencez à faire des rencontres." },
];

function DownloadLink({ className = "" }) {
  return <a className={`nm-home-download ${className}`} href={APK_URL} download="noumatch-1.0.0.apk"><FaDownload aria-hidden="true" /><span>Télécharger pour Android</span><FaArrowRight aria-hidden="true" /></a>;
}

export default function Home() {
  return (
    <div className="nm-home">
      <section className="nm-home-hero" aria-labelledby="nm-home-title">
        <div className="nm-home-shell nm-home-hero__grid">
          <div className="nm-home-hero__copy">
            <span className="nm-home-kicker"><span className="nm-home-live-dot" /> Noumatch est disponible sur Android</span>
            <h1 id="nm-home-title">L’application de rencontres qui vous rapproche <em>pour de vrai.</em></h1>
            <p>Découvrez des personnes en Haïti, créez des matchs et prenez le temps de faire connaissance. Toute l’expérience Noumatch est maintenant sur votre téléphone.</p>
            <div className="nm-home-hero__actions"><DownloadLink /><a href="#comment-ca-marche" className="nm-home-quiet-link">Découvrir comment ça marche <FaArrowRight aria-hidden="true" /></a></div>
            <div className="nm-home-hero__details"><span><FaAndroid aria-hidden="true" /> Android 7+</span><span><FaCheck aria-hidden="true" /> Version 1.0.0</span><span>APK · 50,6 Mo</span></div>
          </div>
          <div className="nm-home-hero__visual">
            <div className="nm-home-hero__photo"><img src={heroPhoto} alt="Deux personnes souriantes sur une terrasse en Haïti" fetchPriority="high" /></div>
            <div className="nm-home-hero__note"><span className="nm-home-hero__note-icon"><FaHeart aria-hidden="true" /></span><span>Une rencontre peut<br />tout changer.</span></div>
          </div>
        </div>
      </section>

      <div className="nm-home-band"><div className="nm-home-shell"><span>Des rencontres à votre rythme</span><span className="nm-home-band__star">✳</span><span>Des échanges qui comptent</span><span className="nm-home-band__star">✳</span><span>Une application pensée pour Haïti</span></div></div>

      <section className="nm-home-benefits" id="who" aria-labelledby="nm-home-benefits-title">
        <div className="nm-home-shell">
          <div className="nm-home-heading"><span className="nm-home-eyebrow">Pourquoi Noumatch</span><h2 id="nm-home-benefits-title">Une belle rencontre commence par <em>une vraie connexion.</em></h2><p>Tout ce qu’il vous faut pour découvrir, choisir et échanger, au même endroit.</p></div>
          <div className="nm-home-benefits__grid">{benefits.map((item, index) => <article className="nm-home-benefit" key={item.title}><span className="nm-home-benefit__number">0{index + 1}</span><span className="nm-home-benefit__icon">{item.icon}</span><h3>{item.title}</h3><p>{item.text}</p></article>)}</div>
        </div>
      </section>

      <section className="nm-home-story" id="noumatchesprit" aria-labelledby="nm-home-story-title">
        <div className="nm-home-shell nm-home-story__grid">
          <div className="nm-home-story__image"><img src={profilePhoto} alt="Personnes en conversation" loading="lazy" /></div>
          <div className="nm-home-story__copy"><span className="nm-home-eyebrow">L’esprit Noumatch</span><h2 id="nm-home-story-title">Moins de pression.<br /><em>Plus de sincérité.</em></h2><p>Noumatch est un espace pour faire connaissance à votre façon. Un profil raconte un peu de vous. Un match ouvre la conversation. La suite vous appartient.</p><ul><li><FaCheck aria-hidden="true" /> Découvrez les profils à votre rythme</li><li><FaCheck aria-hidden="true" /> Discutez après un intérêt mutuel</li><li><FaCheck aria-hidden="true" /> Bloquez ou signalez si nécessaire</li></ul><a href="#comment-ca-marche" className="nm-home-story__link">Voir les étapes <FaArrowRight aria-hidden="true" /></a></div>
        </div>
      </section>

      <section className="nm-home-steps" id="features" aria-labelledby="nm-home-steps-title">
        <div id="comment-ca-marche" className="nm-home-anchor" />
        <div className="nm-home-shell">
          <div className="nm-home-heading nm-home-heading--center"><span className="nm-home-eyebrow">Comment ça marche</span><h2 id="nm-home-steps-title">Trois étapes, et <em>c’est parti.</em></h2><p>L’application Android est disponible en téléchargement direct.</p></div>
          <ol className="nm-home-steps__grid">{steps.map((step) => <li key={step.n}><span>{step.n}</span><h3>{step.title}</h3><p>{step.text}</p></li>)}</ol>
          <div className="nm-home-steps__action"><DownloadLink /><Link to="/application-mobile">Voir les détails d’installation <FaArrowRight aria-hidden="true" /></Link></div>
        </div>
      </section>

      <section className="nm-home-faq" id="faq" aria-labelledby="nm-home-faq-title"><div className="nm-home-shell nm-home-faq__grid"><div><span className="nm-home-eyebrow">Questions fréquentes</span><h2 id="nm-home-faq-title">L’essentiel,<br /><em>avant de commencer.</em></h2><p>Une question sur le téléchargement ? Écrivez-nous à <a href="mailto:support@noumatch.com">support@noumatch.com</a>.</p></div><div className="nm-home-faq__list">{HOME_FAQ_ITEMS.map((item, index) => <details key={item.q} open={index === 0}><summary>{item.q}<span aria-hidden="true">+</span></summary><p>{item.a}{item.q.includes("iPhone") && <> <Link to="/waitlist">Rejoindre la liste d’attente.</Link></>}</p></details>)}</div></div></section>

      <section className="nm-home-final" id="download" aria-labelledby="nm-home-final-title"><div className="nm-home-shell nm-home-final__inner"><div><span className="nm-home-eyebrow">Noumatch sur Android</span><h2 id="nm-home-final-title">Votre prochaine rencontre<br /><em>commence ici.</em></h2><p>Téléchargez l’application et emportez Noumatch partout avec vous.</p></div><div className="nm-home-final__action"><DownloadLink /><small><FaLock aria-hidden="true" /> APK officiel · Android 7 et plus</small></div></div></section>
    </div>
  );
}
