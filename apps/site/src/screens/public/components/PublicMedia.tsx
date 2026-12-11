import { useEffect, useId, useRef, useState } from 'react';
import { Maximize2, Pause, Play, X } from 'lucide-react';
import { SOLUTION_NAMES, type SiteSolution } from '../../../brand';

export const PUBLIC_MEDIA = '/media/site/v5/';

interface PublicFilmProps {
  name: 'institucional' | 'financas' | 'licitacoes';
  label: string;
}

export function PublicFilm({ name, label }: PublicFilmProps) {
  const player = useRef<HTMLVideoElement>(null);
  const [showVideo, setShowVideo] = useState(false);
  const [playing, setPlaying] = useState(false);
  const poster = PUBLIC_MEDIA + name + (name === 'institucional' ? '-poster.webp' : '-poster.jpg');
  const format = player.current?.canPlayType('video/webm; codecs="vp9"') ? 'webm' : 'mp4';

  useEffect(() => {
    const video = player.current;
    if (!video || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setShowVideo(true);
      observer.disconnect();
    });
    const observe = () => observer.observe(video);
    if (document.readyState === 'complete') observe();
    else window.addEventListener('load', observe, { once: true });
    return () => {
      window.removeEventListener('load', observe);
      observer.disconnect();
    };
  }, []);

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    if (!showVideo) setShowVideo(true);
    else if (video.paused) void video.play().catch(() => {});
    else video.pause();
  }

  return (
    <figure className="public-film">
      <video ref={player} poster={poster} aria-label={label} preload="none" autoPlay={showVideo} muted loop playsInline
        src={showVideo ? `${PUBLIC_MEDIA}${name}.${format}?v=1080p` : undefined}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <button type="button" className="public-film-toggle" onClick={togglePlayback}
        aria-label={playing ? 'Pausar vídeo' : 'Reproduzir vídeo'}>
        {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      </button>
    </figure>
  );
}

const SCREENSHOTS = {
  finance: [
    { label: 'Lançamentos', file: 'entries.jpg', alt: 'Lista de lançamentos com entradas, saídas e saldo do mês.' },
    { label: 'Calendário', file: 'calendar.jpg', alt: 'Calendário mensal de receitas e despesas.' },
    { label: 'Relatórios', file: 'reports.jpg', alt: 'Relatório financeiro com receitas, despesas e saldo do período.' },
  ],
  tenders: [
    { label: 'Editais', file: 'editais.jpg', alt: 'Busca de editais com filtros e lista de resultados.' },
    { label: 'Contratos', file: 'contratos.jpg', alt: 'Consulta de contratos com vigência, histórico e filtros de vencimento.' },
  ],
} as const;

export function PublicGallery({ solution }: { solution: SiteSolution }) {
  const [screenIndex, setScreenIndex] = useState(0);
  const [enlarged, setEnlarged] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const screens = SCREENSHOTS[solution];
  const screen = screens[screenIndex]!;

  return (
    <details className="public-screen-details">
      <summary>Ver telas do {solution === 'finance' ? 'Finanças' : 'Licitações'}</summary>
      <figure className="public-gallery">
        <button className="public-screenshot" type="button" aria-label={`Ampliar captura de ${screen.label}`}
          onClick={() => { dialog.current?.showModal(); setEnlarged(true); }}>
          <img src={PUBLIC_MEDIA + screen.file} alt={screen.alt} loading="lazy" decoding="async" />
          <Maximize2 size={19} aria-hidden="true" />
        </button>
        <figcaption>
          <div className="public-screen-options" role="group" aria-label={SOLUTION_NAMES[solution]}>
            {screens.map(({ label }, index) => (
              <button key={label} type="button" aria-pressed={index === screenIndex}
                onClick={() => setScreenIndex(index)}>{label}</button>
            ))}
          </div>
          <small>{solution === 'finance' ? 'Telas com dados demonstrativos.' : 'Capturas do Rastreador de Licitações.'}</small>
        </figcaption>
      </figure>
      <dialog className="public-gallery-dialog" ref={dialog} aria-labelledby={headingId} onClose={() => setEnlarged(false)}
        onClick={(event) => { if (event.currentTarget === event.target) dialog.current?.close(); }}>
        <div className="public-gallery-dialog-inner">
          <div>
            <h3 id={headingId}>{screen.label}</h3>
            <button type="button" aria-label="Fechar captura" onClick={() => dialog.current?.close()}><X size={23} /></button>
          </div>
          {enlarged && <img src={PUBLIC_MEDIA + screen.file} alt={screen.alt} />}
        </div>
      </dialog>
    </details>
  );
}
