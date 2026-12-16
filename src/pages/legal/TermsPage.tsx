import React from 'react';
import { LegalPageLayout } from './LegalPageLayout';
import { useApp } from '../../context/AppContext';

interface TermsPageProps {
  onNavigate: (tab: string, param?: string) => void;
}

export const TermsPage: React.FC<TermsPageProps> = ({ onNavigate }) => {
  const { supportEmail, businessAddress } = useApp();

  return (
    <LegalPageLayout
      title="Terms & Conditions"
      subtitle="Effective Date: December 2026 — Governing the use of Flopshow Digital Streaming Services"
      activePath="/terms"
      onNavigate={onNavigate}
    >
      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          1. Acceptance of Terms
        </h2>
        <p style={{ margin: 0 }}>
          By accessing or using <strong>Flopshow</strong> (operated as a Sole Proprietorship in{' '}
          <strong>{businessAddress || 'Rohtak, Haryana, India'}</strong>), creating an account, or purchasing a
          membership, Watch Pass, or wallet credit, you agree to be bound by these Terms &amp; Conditions.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          2. Account Usage &amp; Personal License
        </h2>
        <p style={{ margin: 0 }}>
          Flopshow grants you a limited, non-exclusive, non-transferable, revocable license to access and stream
          available digital content strictly for <strong>personal, non-commercial viewing</strong>. You are responsible
          for maintaining the confidentiality of your account credentials and all activities under your account.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          3. Subscriptions, Watch Passes &amp; Billing
        </h2>
        <ul style={{ margin: 0, paddingLeft: '20px' }}>
          <li>
            All plan prices are listed in Indian Rupees (<strong>INR ₹</strong>) and are activated digitally upon
            successful payment confirmation.
          </li>
          <li>
            Subscription validity and device limits correspond to the specific VIP Plan or Watch Pass selected at
            checkout.
          </li>
          <li>
            Wallet credits added to your Flopshow account are usable exclusively for eligible on-platform unlocks and
            passes.
          </li>
        </ul>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          4. Acceptable Use &amp; Intellectual Property
        </h2>
        <p style={{ margin: 0 }}>
          You agree not to copy, record, redistribute, rebroadcast, scrape, reverse-engineer, or bypass access controls
          on any content or software provided by Flopshow. All platform branding, UI designs, and trademarks remain the
          intellectual property of Flopshow or its respective licensors.
        </p>
      </section>

      <section style={{ marginBottom: '20px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          5. Governing Law &amp; Jurisdiction
        </h2>
        <p style={{ margin: 0 }}>
          These Terms &amp; Conditions shall be governed by and construed in accordance with the laws of India. Any
          disputes arising out of or relating to these Terms or the use of Flopshow shall be subject to the exclusive
          jurisdiction of the competent <strong>Courts of Rohtak, Haryana, India</strong>.
        </p>
      </section>

      <section>
        <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', marginTop: 0, marginBottom: '8px' }}>
          6. Contact
        </h2>
        <p style={{ margin: 0 }}>
          For questions regarding these Terms, please contact{' '}
          <a
            href={`mailto:${supportEmail || 'support@flopshow.tv'}`}
            style={{ color: '#F5A623', fontWeight: 600, textDecoration: 'none' }}
          >
            {supportEmail || 'support@flopshow.tv'}
          </a>
          .
        </p>
      </section>
    </LegalPageLayout>
  );
};
