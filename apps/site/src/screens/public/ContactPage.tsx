import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Mail, MessageCircle } from 'lucide-react';
import { SOLUTION_NAMES, SUPPORT_CONTACT } from '../../brand';

const CHANNELS = [
  { label: 'WhatsApp', icon: MessageCircle, address: SUPPORT_CONTACT.whatsappLabel, href: SUPPORT_CONTACT.whatsappUrl },
  { label: 'E-mail', icon: Mail, address: SUPPORT_CONTACT.email, href: `mailto:${SUPPORT_CONTACT.email}` },
];

export function ContactPage() {
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');

  function openDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const subject = String(fields.get('subject'));
    const message = String(fields.get('message')).trim();
    if (!message) {
      event.currentTarget.querySelector('textarea')?.focus();
      return;
    }

    if (channel === 'email') {
      window.location.href = `mailto:${SUPPORT_CONTACT.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
      return;
    }

    window.open(`${SUPPORT_CONTACT.whatsappUrl}?text=${encodeURIComponent(subject + '\n\n' + message)}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <section className="public-wrap public-contact">
      <div>
        <p className="public-byline">Contato</p>
        <h1>Vamos conversar.</h1>
        <p className="public-lead">Tem uma dúvida sobre os sistemas ou precisa de ajuda com a sua conta? A equipe responde em até {SUPPORT_CONTACT.responseTime}.</p>
        {CHANNELS.map(({ label, icon: Icon, address, href }) => (
          <a className="public-contact-method" key={label} href={href} {...(label === 'WhatsApp' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            <span className="public-icon"><Icon size={20} aria-hidden="true" /></span>
            <span><strong>{label} <ArrowUpRight size={14} aria-hidden="true" /></strong><small>{address}</small></span>
          </a>
        ))}
      </div>
      <form className="public-contact-form" onSubmit={openDraft}>
        <h2>Escreva para a equipe</h2>
        <label htmlFor="contact-subject">Assunto</label>
        <select id="contact-subject" name="subject">
          <option>{SOLUTION_NAMES.finance}</option>
          <option>{SOLUTION_NAMES.tenders}</option>
          <option>Parcerias e outros assuntos</option>
        </select>
        <label htmlFor="contact-message">Sua mensagem</label>
        <textarea id="contact-message" name="message" rows={5} required />
        <label htmlFor="contact-channel">Continuar por</label>
        <select id="contact-channel" value={channel} onChange={(event) => setChannel(event.currentTarget.value === 'email' ? 'email' : 'whatsapp')}>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">E-mail</option>
        </select>
        <button type="submit" className="public-cta">
          {channel === 'email' ? 'Abrir e-mail' : 'Abrir WhatsApp'} <ArrowUpRight size={17} aria-hidden="true" />
        </button>
        <small>Você revisa e envia a mensagem no aplicativo escolhido.</small>
      </form>
    </section>
  );
}
