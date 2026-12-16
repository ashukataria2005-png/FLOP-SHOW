import React, { useState } from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { useApp } from '../../context/AppContext';
import { Building2, CheckCircle2, Clock, Mail, MapPin, Phone, Send } from 'lucide-react';

interface ContactPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const ContactPage: React.FC<ContactPageProps> = ({ onNavigate }) => {
  const { supportEmail, supportPhone, businessAddress } = useApp();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('Billing & Payment Support');
  const [message, setMessage] = useState('');
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !email.trim() || !message.trim()) {
      setError('Please fill in your name, email address, and message.');
      return;
    }
    const generatedId = `FS-${Date.now().toString(36).toUpperCase()}`;
    setTicketId(generatedId);
    setName('');
    setEmail('');
    setMessage('');
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 14px',
    borderRadius: '9px',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    color: '#FFFFFF',
    fontSize: '13.5px',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
  };

  return (
    <LegalPageLayout
      title="Contact Us"
      subtitle="Reach Flopshow Customer Support & Grievance Desk"
      activePath="/contact"
      onNavigate={onNavigate}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Business Details */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              padding: '18px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 14px' }}>
              Registered Business Information
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13.5px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <Building2 size={17} color="#F5A623" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#FFFFFF' }}>Registered Business Name</div>
                  <div style={{ color: '#D1D5DB' }}>Flopshow (Sole Proprietorship)</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <MapPin size={17} color="#F5A623" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#FFFFFF' }}>Operating Address</div>
                  <div style={{ color: '#D1D5DB' }}>{businessAddress || 'Rohtak, Haryana, India'}</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <Mail size={17} color="#F5A623" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#FFFFFF' }}>Support &amp; Grievance Email</div>
                  <a
                    href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
                    style={{ color: '#F5A623', textDecoration: 'none', fontWeight: 600 }}
                  >
                    {supportEmail || 'support@flopshow.tv'}
                  </a>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <Phone size={17} color="#F5A623" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#FFFFFF' }}>Support Phone</div>
                  <div style={{ color: '#D1D5DB' }}>{supportPhone || '+91 98120 00000'}</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <Clock size={17} color="#F5A623" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#FFFFFF' }}>Customer Support Hours</div>
                  <div style={{ color: '#D1D5DB' }}>Monday to Saturday, 10:00 AM – 6:00 PM IST</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Support & Grievance Form */}
        <div
          style={{
            padding: '18px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 12px' }}>
            Send a Support / Grievance Inquiry
          </h2>

          {ticketId && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                backgroundColor: 'rgba(34, 197, 94, 0.1)',
                border: '1px solid rgba(34, 197, 94, 0.35)',
                color: '#DCFCE7',
                fontSize: '13px',
                marginBottom: '14px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              }}
            >
              <CheckCircle2 size={18} color="#22C55E" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Inquiry Received ({ticketId})</strong>
                <div>
                  Thank you for contacting Flopshow. Our support team will respond to your email within 24–48 business
                  hours.
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#FCA5A5',
                fontSize: '13px',
                marginBottom: '12px',
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
                Full Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                required
                style={inputStyle}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
                Email or Registered Phone
              </label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                style={inputStyle}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
                Inquiry Category
              </label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                style={{ ...inputStyle, backgroundColor: '#16161F' }}
              >
                <option value="Billing & Payment Support">Billing &amp; Payment Support</option>
                <option value="Refund / Cancellation Request">Refund / Cancellation Request</option>
                <option value="Account & Subscription Access">Account &amp; Subscription Access</option>
                <option value="Technical / Playback Issue">Technical / Playback Issue</option>
                <option value="Grievance Redressal">Grievance Redressal</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
                Message
              </label>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your question or include your payment reference ID..."
                required
                style={{ ...inputStyle, resize: 'vertical' }}
              />
            </div>

            <button
              type="submit"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '11px 16px',
                borderRadius: '9px',
                border: 'none',
                backgroundColor: '#F5A623',
                color: '#0E0E12',
                fontSize: '13.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Send size={15} />
              <span>Submit Support Inquiry</span>
            </button>
          </form>
        </div>
      </div>
    </LegalPageLayout>
  );
};
