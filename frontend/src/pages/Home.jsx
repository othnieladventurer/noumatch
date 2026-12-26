import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaCheck, FaComments, FaDownload, FaHeart, FaShieldAlt } from "react-icons/fa";
import heroPhoto from "../assets/marketing/homepage-street-hero-v2.webp";
import profilePhoto from "../assets/marketing/spirit-profiles.jpg";
import profileMoment from "../assets/marketing/homepage-profile-v2.webp";
import discoverMoment from "../assets/marketing/homepage-discover.webp";
import chatMoment from "../assets/marketing/homepage-chat.webp";
import safetyPhoto from "../assets/marketing/homepage-safety.webp";
import { HOME_FAQ_ITEMS } from "../lib/seo";
import "../styles/home-mobile.css";

const APK_URL = "https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/noumatch-1.0.0.apk";

const benefits = [
  { icon: <FaHeart aria-hidden="true" />, title: "Des profils à découvrir", text: "Photos, présentation et centres d’intérêt : prenez le temps de trouver des personnes qui vous correspondent." },
  { icon: <FaComments aria-hidden="true" />, title: "Des échanges après un match", text: "La conversation commence quand l’intérêt est partagé. Un premier pas plus naturel." },
  { icon: <FaShieldAlt aria-hidden="true" />, title: "Une expérience plus sereine", text: "Vérification de l’email, blocage et signalement vous aident à garder le contrôle." },
];

const steps = [
  { n: "01", title: "Téléchargez l’application", text: "Téléchargez Noumatch directement depuis ce site." },
  { n: "02", title: "Installez-la sur Android", text: "Ouvrez le fichier téléchargé. Si Android le demande, autorisez l’installation depuis votre navigateur." },
  { n: "03", title: "Créez votre profil", text: "Présentez-vous, découvrez des profils et commencez à faire des rencontres." },
];

const moments = [
  { image: profileMoment, alt: "Un jeune homme sourit pendant qu’on prend sa photo pour son profil", label: "01 / Se présenter", title: "Montrez qui vous êtes", text: "Quelques photos et une présentation sincère donnent envie de commencer la conversation." },
  { image: discoverMoment, alt: "Une personne découvre des profils sur son téléphone", label: "02 / Découvrir", title: "Prenez le temps de choisir", text: "Explorez des profils et des centres d’intérêt à votre rythme, où que vous soyez." },
  { image: chatMoment, alt: "Une personne échange depuis son téléphone en marchant", label: "03 / Échanger", title: "Laissez la discussion commencer", text: "Quand l’intérêt est mutuel, le match ouvre un nouvel espace pour apprendre à se connaître." },
];

function DownloadLink({ className = "" }) {
  return <a className={`nm-home-download ${className}`} href={APK_URL} download="noumatch-1.0.0.apk"><FaDownload aria-hidden="true" /><span>Télécharger pour Android</span><FaArrowRight aria-hidden="true" /></a>;
}

export default function Home() {
  const pageRef = useRef(null);

  useEffect(() => {
    const page = pageRef.current;
    if (!page || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;

    const revealItems = page.querySelectorAll("[data-reveal]");
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -5% 0px" });
    page.classList.add("nm-home--motion");
    revealItems.forEach((item) => observer.observe(item));

    const hero = page.querySelector(".nm-home-hero");
    let frame = 0;
    const updateParallax = () => {
      frame = 0;
      hero.style.setProperty("--hero-shift", `${Math.min(70, Math.max(0, window.scrollY) * 0.1)}px`);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateParallax);
    };
    updateParallax();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      hero.style.removeProperty("--hero-shift");
      page.classList.remove("nm-home--motion");
    };
  }, []);

  return (
    <div className="nm-home" ref={pageRef}>
      <section className="nm-home-hero" aria-labelledby="nm-home-title">
        <img className="nm-home-hero__background" src={heroPhoto} alt="" fetchPriority="high" />
        <div className="nm-home-hero__shade" />
        <div className="nm-home-shell nm-home-hero__grid">
          <div className="nm-home-hero__copy" data-reveal="hero">
            <span className="nm-home-kicker"><span className="nm-home-live-dot" /> L’application de rencontres en Haïti</span>
            <h1 id="nm-home-title">Une rencontre peut tout changer. <em>À vous de commencer.</em></h1>
            <p>Des profils à découvrir, des matchs à partager, des conversations à faire grandir. Noumatch est maintenant disponible sur Android.</p>
            <div className="nm-home-hero__actions"><DownloadLink /><a href="#comment-ca-marche" className="nm-home-quiet-link">Découvrir comment ça marche <FaArrowRight aria-hidden="true" /></a></div>
          </div>
          <div className="nm-home-hero__editorial" aria-hidden="true"><span>Noumatch</span><span>Des liens qui commencent ici.</span></div>
        </div>
      </section>

      <div className="nm-home-band" data-reveal="band"><div className="nm-home-shell"><span>Des rencontres à votre rythme</span><span className="nm-home-band__star">✳</span><span>Des échanges qui comptent</span><span className="nm-home-band__star">✳</span><span>Une application pensée pour Haïti</span></div></div>

      <section className="nm-home-benefits" id="who" aria-labelledby="nm-home-benefits-title">
        <div className="nm-home-shell">
          <div className="nm-home-heading" data-reveal="rise"><span className="nm-home-eyebrow">Pourquoi Noumatch</span><h2 id="nm-home-benefits-title">Une belle rencontre commence par <em>une vraie connexion.</em></h2><p>Tout ce qu’il vous faut pour découvrir, choisir et échanger, au même endroit.</p></div>
          <div className="nm-home-benefits__grid">{benefits.map((item, index) => <article className="nm-home-benefit" data-reveal="cascade" style={{ "--reveal-index": index }} key={item.title}><span className="nm-home-benefit__number">0{index + 1}</span><span className="nm-home-benefit__icon">{item.icon}</span><h3>{item.title}</h3><p>{item.text}</p></article>)}</div>
        </div>
      </section>

      <section className="nm-home-moments" aria-labelledby="nm-home-moments-title">
        <div className="nm-home-shell">
          <div className="nm-home-moments__heading" data-reveal="fade"><div><span className="nm-home-eyebrow">Dans l’application</span><h2 id="nm-home-moments-title">De la découverte <em>à la conversation.</em></h2></div><p>Chaque étape est pensée pour vous laisser avancer à votre façon.</p></div>
          <div className="nm-home-moments__grid">{moments.map((moment, index) => <article className="nm-home-moment" data-reveal="photo" style={{ "--reveal-index": index }} key={moment.label}><div className="nm-home-moment__photo"><img src={moment.image} alt={moment.alt} loading="lazy" /></div><div className="nm-home-moment__body"><span>{moment.label}</span><h3>{moment.title}</h3><p>{moment.text}</p></div></article>)}</div>
        </div>
      </section>

      <section className="nm-home-story" id="noumatchesprit" aria-labelledby="nm-home-story-title">
        <div className="nm-home-shell nm-home-story__grid">
          <div className="nm-home-story__image" data-reveal="slide-left"><img src={profilePhoto} alt="Personnes en conversation" loading="lazy" /></div>
          <div className="nm-home-story__copy" data-reveal="slide-right"><span className="nm-home-eyebrow">L’esprit Noumatch</span><h2 id="nm-home-story-title">Moins de pression.<br /><em>Plus de sincérité.</em></h2><p>Noumatch est un espace pour faire connaissance à votre façon. Un profil raconte un peu de vous. Un match ouvre la conversation. La suite vous appartient.</p><ul><li><FaCheck aria-hidden="true" /> Découvrez les profils à votre rythme</li><li><FaCheck aria-hidden="true" /> Discutez après un intérêt mutuel</li><li><FaCheck aria-hidden="true" /> Bloquez ou signalez si nécessaire</li></ul><a href="#comment-ca-marche" className="nm-home-story__link">Voir les étapes <FaArrowRight aria-hidden="true" /></a></div>
        </div>
      </section>

      <section className="nm-home-steps" id="features" aria-labelledby="nm-home-steps-title">
        <div id="comment-ca-marche" className="nm-home-anchor" />
        <div className="nm-home-shell">
          <div className="nm-home-heading nm-home-heading--center" data-reveal="rise"><span className="nm-home-eyebrow">Comment ça marche</span><h2 id="nm-home-steps-title">Trois étapes, et <em>c’est parti.</em></h2><p>L’application Android est disponible en téléchargement direct.</p></div>
          <ol className="nm-home-steps__grid">{steps.map((step, index) => <li key={step.n} data-reveal="step" style={{ "--reveal-index": index }}><span>{step.n}</span><h3>{step.title}</h3><p>{step.text}</p></li>)}</ol>
          <div className="nm-home-steps__action"><DownloadLink /><Link to="/application-mobile">Voir les détails d’installation <FaArrowRight aria-hidden="true" /></Link></div>
        </div>
      </section>

      <section className="nm-home-safety" aria-labelledby="nm-home-safety-title"><div className="nm-home-shell nm-home-safety__grid"><div className="nm-home-safety__copy" data-reveal="slide-left"><span className="nm-home-eyebrow">Rencontrer en confiance</span><h2 id="nm-home-safety-title">Votre rythme.<br /><em>Vos limites.</em></h2><p>Une bonne rencontre commence aussi par la liberté de choisir. Noumatch vous donne des moyens simples de garder le contrôle de vos échanges.</p><div className="nm-home-safety__items"><div><FaCheck aria-hidden="true" /><span>La conversation s’ouvre après un match mutuel.</span></div><div><FaCheck aria-hidden="true" /><span>Vous pouvez bloquer ou signaler un comportement gênant.</span></div><div><FaCheck aria-hidden="true" /><span>La vérification de l’email fait partie du parcours d’inscription.</span></div></div><Link to="/securite-rencontres-en-ligne">Lire nos conseils de sécurité <FaArrowRight aria-hidden="true" /></Link></div><div className="nm-home-safety__image" data-reveal="zoom"><img src={safetyPhoto} alt="Une personne profite d’un moment calme dans un café" loading="lazy" /></div></div></section>

      <section className="nm-home-guides" aria-labelledby="nm-home-guides-title"><div className="nm-home-shell"><div className="nm-home-moments__heading" data-reveal="rise"><div><span className="nm-home-eyebrow">Pour aller plus loin</span><h2 id="nm-home-guides-title">Des conseils pour des rencontres <em>qui vous ressemblent.</em></h2></div><Link to="/guides">Tous les guides <FaArrowRight aria-hidden="true" /></Link></div><div className="nm-home-guides__grid"><Link to="/rencontres-port-au-prince" data-reveal="tilt" style={{ "--reveal-index": 0 }}><span>01 / Rencontres</span><h3>Rencontrer à Port-au-Prince</h3><p>Des idées et des repères pour passer du premier message au premier rendez-vous.</p><FaArrowRight aria-hidden="true" /></Link><Link to="/securite-rencontres-en-ligne" data-reveal="tilt" style={{ "--reveal-index": 1 }}><span>02 / Sécurité</span><h3>Faire connaissance en ligne sereinement</h3><p>Les bons réflexes pour protéger vos informations et votre tranquillité.</p><FaArrowRight aria-hidden="true" /></Link><Link to="/application-rencontre-haiti" data-reveal="tilt" style={{ "--reveal-index": 2 }}><span>03 / Application</span><h3>Choisir une application de rencontre</h3><p>Comprendre les fonctionnalités qui comptent pour vous.</p><FaArrowRight aria-hidden="true" /></Link></div></div></section>

      <section className="nm-home-faq" id="faq" aria-labelledby="nm-home-faq-title"><div className="nm-home-shell nm-home-faq__grid"><div data-reveal="slide-left"><span className="nm-home-eyebrow">Questions fréquentes</span><h2 id="nm-home-faq-title">L’essentiel,<br /><em>avant de commencer.</em></h2><p>Une question sur le téléchargement ? Écrivez-nous à <a href="mailto:support@noumatch.com">support@noumatch.com</a>.</p></div><div className="nm-home-faq__list" data-reveal="fade">{HOME_FAQ_ITEMS.map((item, index) => <details key={item.q} open={index === 0}><summary>{item.q}<span aria-hidden="true">+</span></summary><p>{item.a}{item.q.includes("iPhone") && <> <Link to="/waitlist">Rejoindre la liste d’attente.</Link></>}</p></details>)}</div></div></section>

      <section className="nm-home-final" id="download" aria-labelledby="nm-home-final-title"><div className="nm-home-shell nm-home-final__inner" data-reveal="rise"><div><span className="nm-home-eyebrow">Noumatch sur Android</span><h2 id="nm-home-final-title">Votre prochaine rencontre<br /><em>commence ici.</em></h2><p>Téléchargez l’application et emportez Noumatch partout avec vous.</p></div><div className="nm-home-final__action"><DownloadLink /></div></div></section>
    </div>
  );
}
