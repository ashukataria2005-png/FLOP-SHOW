import React from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { Film, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';

interface AboutPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigate }) => {
  return (
    <LegalPageLayout
      title="About Flopshow"
      subtitle="Digital Video-on-Demand & Curated Entertainment Platform — Operated in India"
      activePath="/about"
      onNavigate={onNavigate}
    >
      <section style={{ marginBottom: '24px' }}>
        <h2 style={{ fontSize: '19px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '10px' }}>
          Who We Are
        </h2>
        <p style={{ margin: '0 0 12px' }}>
          <strong>Flopshow</strong> (operated as a Sole Proprietorship based in <strong>Rohtak, Haryana, India</strong>) is an
          online digital entertainment and video-on-demand (VOD) streaming platform built for Indian and global audiences.
          We deliver a fast, clean, and reliable viewing experience across web browsers and our official Android application.
        </p>
        <p style={{ margin: 0 }}>
          Our platform offers flexible digital access options tailored to how viewers watch — including recurring VIP
          memberships, short-term Watch Passes, single-title rentals/unlocks, and instant in-app wallet credits.
        </p>
      </section>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
          marginBottom: '24px',
        }}
      >
        {[
          {
            icon: <Film size={18} color="#F5A623" />,
            title: 'Curated VOD Library',
            desc: 'Movies, web series, and regional Indian & international titles organized for instant discovery.',
          },
          {
            icon: <Sparkles size={18} color="#F5A623" />,
            title: 'Flexible INR Plans',
            desc: 'Choose VIP subscriptions, 24h–15d Watch Passes, single-title unlocks, or wallet top-ups in ₹.',
          },
          {
            icon: <Smartphone size={18} color="#F5A623" />,
            title: 'Web & Mobile Ready',
            desc: 'Stream seamlessly across desktop browsers, mobile web, and our dedicated Android app.',
          },
          {
            icon: <ShieldCheck size={18} color="#F5A623" />,
            title: 'Secure Payments',
            desc: 'All transactions are processed securely through PCI-DSS compliant payment gateways with instant activation.',
          },
        ].map((card) => (
          <div
            key={card.title}
            style={{
              padding: '16px',
              borderRadius: '12px',
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              {card.icon}
              <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#FFFFFF', margin: 0 }}>{card.title}</h3>
            </div>
            <p style={{ fontSize: '13px', color: '#9CA3AF', margin: 0, lineHeight: 1.55 }}>{card.desc}</p>
          </div>
        ))}
      </section>

      <section
        style={{
          padding: '16px 18px',
          borderRadius: '12px',
          backgroundColor: 'rgba(245, 166, 35, 0.07)',
          border: '1px solid rgba(245, 166, 35, 0.25)',
        }}
      >
        <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#F5A623', marginTop: 0, marginBottom: '6px' }}>
          Business Entity Details
        </h2>
        <p style={{ margin: 0, fontSize: '13.5px', color: '#E5E7EB' }}>
          <strong>Legal / Trade Name:</strong> Flopshow (Sole Proprietorship)
          <br />
          <strong>Operating Location:</strong> Rohtak, Haryana, India
          <br />
          <strong>Service Category:</strong> Digital Streaming, Video-on-Demand &amp; Entertainment Memberships
        </p>
      </section>
    </LegalPageLayout>
  );
};
